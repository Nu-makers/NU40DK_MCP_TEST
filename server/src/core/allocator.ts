/**
 * 핀 배정기 (pin allocator)
 *
 * "이 센서에 어떤 핀을 쓰면 되나요?"에 답하는 공용 로직.
 * - pinmap.json의 status:"free" 핀만 추천한다 (매 호출마다 pinmap()을 다시 읽으므로 지식 파일 수정이 바로 반영됨).
 * - I2C는 Wire 버스(SDA/SCL)를 여러 장치가 함께 쓴다.
 * - SPI는 MOSI/MISO/SCK를 함께 쓰고, 장치마다 CS 핀을 하나씩 새로 배정한다.
 * - UART는 버스(Serial1 → Serial2 …) 하나를 장치 하나가 쓴다.
 * 사용처: find_pins, sensor_guide (그리고 확장 도구 누구나)
 */
import { pinmap, resolvePin } from "./knowledge.js";
import type { BoardPin, PinStatus } from "./types.js";

export type PinRole =
  | "digital"
  | "pwm"
  | "analog"
  | "i2c"
  | "spi"
  | "uart"
  | "onewire"
  | "pulse" // TRIG + ECHO (초음파 등)
  | "quadrature" // A + B (로터리 엔코더)
  | "interrupt";

export const PIN_ROLES: PinRole[] = ["digital", "pwm", "analog", "i2c", "spi", "uart", "onewire", "pulse", "quadrature", "interrupt"];

export interface AllocRequest {
  role: PinRole;
  /** 표시용 이름 (예: 모듈 핀 "DO") */
  label?: string;
}

export interface AllocatedPin {
  /** 이 핀이 맡는 신호 이름: SIG, AO, SDA, SCL, MOSI, MISO, SCK, CS, RX, TX, TRIG, ECHO, A, B, INT, DQ */
  signal: string;
  pin: number;
  name: string;
  analog: string | null;
  header: string | null;
  /** 다른 장치와 함께 쓰는 버스 핀인지 (I2C SDA/SCL, SPI MOSI/MISO/SCK) */
  shared: boolean;
  why: string;
}

export interface AllocationGroup {
  role: PinRole;
  label?: string;
  pins: AllocatedPin[];
  ok: boolean;
  warnings: string[];
  /** UART일 때 사용할 객체 이름 (Serial1, Serial2), I2C일 때 Wire */
  bus?: string;
}

export interface AllocationResult {
  ok: boolean;
  groups: AllocationGroup[];
  warnings: string[];
  /** 배정 후 사용 중인 GPIO (Arduino 번호) */
  used: number[];
}

/** 디지털 핀 추천 순서 (헤더 끝쪽 자유 핀 → 학생이 찾기 쉬운 순서). 17·19~23은 QSPI Flash 미실장이라 자유 핀 */
const DIGITAL_PREFERENCE = [42, 43, 40, 41, 35, 36, 32, 37, 38, 39, 7, 6, 8, 5, 17, 19, 20, 21, 22, 23];
/** 아날로그 추천 순서: A1(3), A2(4), A3(5), A4(28), A5(29), A6(30), A7(31). A0(2)는 배터리 측정 전용 */
const ANALOG_PREFERENCE = [3, 4, 5, 28, 29, 30, 31];

/* ---------------- 핀 표시 도우미 (다른 도구에서도 사용) ---------------- */

export const STATUS_MARK: Record<PinStatus, string> = {
  free: "✅ 자유 사용",
  caution: "⚠️ 주의",
  onboard: "💡 온보드 장치 연결",
  reserved: "⛔ 사용 금지",
};

export function statusMark(s: PinStatus | string): string {
  return (STATUS_MARK as Record<string, string>)[s] ?? s;
}

const HEADER_WORDS: Record<string, string> = {
  left: "왼쪽 헤더",
  right: "오른쪽 헤더",
  swd: "SWD 보조 헤더",
  qwiic: "Qwiic 커넥터",
};

/**
 * 핀의 헤더 위치를 말로: "왼쪽 헤더 위에서 12번째".
 * headers 배열에서 이름이 나오는 모든 자리(GND·3V3처럼 여러 곳)를 찾는다.
 */
export function pinPositions(p: BoardPin, max = 4): string[] {
  const pm = pinmap();
  const out: string[] = [];
  for (const h of pm.headers ?? []) {
    h.pins.forEach((n, i) => {
      if (n === p.name) {
        const word = HEADER_WORDS[h.id] ?? h.label ?? h.id;
        out.push(h.id === "left" || h.id === "right" ? `${word} 위에서 ${i + 1}번째` : `${word} ${i + 1}번째`);
      }
    });
  }
  if (!out.length && p.header) {
    const m = p.header.match(/^([LR])(\d+)$/i);
    if (m) out.push(`${m[1].toUpperCase() === "L" ? "왼쪽" : "오른쪽"} 헤더 위에서 ${m[2]}번째`);
    else out.push(p.header);
  }
  if (out.length > max) return [...out.slice(0, max), `외 ${out.length - max}곳`];
  return out;
}

/** 짧은 위치 표기 (표 안에 넣기 좋게) */
export function pinPositionShort(p: BoardPin): string {
  const pos = pinPositions(p, 2);
  return pos.length ? pos.join(", ") : "헤더에 없음";
}

/** 학생에게 보여 줄 핀 이름: "42 (P1.10)" / "A1 = 3 (P0.03)" */
export function pinLabel(p: BoardPin): string {
  if (p.arduino_pin === null) return p.name;
  if (p.analog) return `${p.analog} = ${p.arduino_pin} (${p.name})`;
  return `${p.arduino_pin} (${p.name})`;
}

/* ---------------- 배정 로직 ---------------- */

function isFreeGpio(p: BoardPin | undefined): p is BoardPin {
  return !!p && p.arduino_pin !== null && p.status === "free" && (p.functions ?? []).includes("GPIO");
}

/** 버스(I2C/SPI/UART) 기본 핀 번호: 일반 디지털 용도로는 맨 마지막에만 고른다 */
function busPinNumbers(): Set<number> {
  const b = pinmap().buses;
  const s = new Set<number>();
  for (const i of b?.i2c ?? []) [i.sda, i.scl].forEach((n) => s.add(n));
  for (const i of b?.spi ?? []) [i.mosi, i.miso, i.sck, i.ss].forEach((n) => s.add(n));
  for (const u of (b?.uart ?? []).slice(0, 1)) [u.rx, u.tx].forEach((n) => s.add(n));
  return s;
}

function byNumber(n: number): BoardPin | undefined {
  return pinmap().pins.find((p) => p.arduino_pin === n);
}

/** I2C 핀(SDA/SCL): 충전 IC·풀업이 항상 연결되어 있어 일반 디지털 용도로는 절대 주지 않는다 */
function i2cPinNumbers(): Set<number> {
  const s = new Set<number>();
  for (const i of pinmap().buses?.i2c ?? []) [i.sda, i.scl].forEach((n) => s.add(n));
  for (const p of pinmap().pins) if (p.arduino_pin !== null && (p.functions.includes("I2C_SDA") || p.functions.includes("I2C_SCL"))) s.add(p.arduino_pin);
  return s;
}

/** 디지털 후보 순서: 추천 목록 → 다른 자유 비ADC 핀 → 자유 ADC 핀 → SPI/UART 기본 핀 (I2C 핀은 제외) */
export function digitalCandidates(requirePwm = false): BoardPin[] {
  const i2c = i2cPinNumbers();
  const pins = pinmap()
    .pins.filter(isFreeGpio)
    .filter((p) => !i2c.has(p.arduino_pin!))
    .filter((p) => !requirePwm || p.functions.includes("PWM"));
  const bus = busPinNumbers();
  const seen = new Set<number>();
  const out: BoardPin[] = [];
  const push = (p: BoardPin | undefined) => {
    if (p && p.arduino_pin !== null && !seen.has(p.arduino_pin) && pins.includes(p)) {
      seen.add(p.arduino_pin);
      out.push(p);
    }
  };
  for (const n of DIGITAL_PREFERENCE) push(pins.find((p) => p.arduino_pin === n));
  const rest = [...pins].sort((a, b) => (a.arduino_pin ?? 0) - (b.arduino_pin ?? 0));
  for (const p of rest) if (!p.functions.includes("ADC") && !bus.has(p.arduino_pin!)) push(p);
  for (const p of rest) if (p.functions.includes("ADC") && !bus.has(p.arduino_pin!)) push(p);
  for (const p of rest) push(p);
  return out;
}

/** 아날로그 후보 순서: A1→A6 → 그 밖의 자유 ADC 핀 */
export function analogCandidates(): BoardPin[] {
  const pins = pinmap()
    .pins.filter(isFreeGpio)
    .filter((p) => p.functions.includes("ADC") && !p.functions.includes("VBAT_SENSE"));
  const out: BoardPin[] = [];
  for (const n of ANALOG_PREFERENCE) {
    const p = pins.find((x) => x.arduino_pin === n);
    if (p) out.push(p);
  }
  for (const p of [...pins].sort((a, b) => (a.arduino_pin ?? 0) - (b.arduino_pin ?? 0))) if (!out.includes(p)) out.push(p);
  return out;
}

/** "used" 목록(숫자/이름 섞임)을 Arduino 번호 집합으로 */
export function resolveUsed(used: (string | number)[] | undefined): { set: Set<number>; unknown: string[] } {
  const set = new Set<number>();
  const unknown: string[] = [];
  for (const u of used ?? []) {
    if (u === null || u === undefined || String(u).trim() === "") continue;
    let p: BoardPin | undefined;
    try {
      p = resolvePin(u);
    } catch {
      p = undefined;
    }
    if (p && p.arduino_pin !== null) set.add(p.arduino_pin);
    else if (!p) unknown.push(String(u));
  }
  return { set, unknown };
}

function mk(p: BoardPin, signal: string, why: string, shared = false): AllocatedPin {
  return { signal, pin: p.arduino_pin!, name: p.name, analog: p.analog, header: p.header, shared, why };
}

/**
 * 핀 배정.
 * @param requests 필요한 역할 목록 (예: ["digital", "analog", "i2c"] 또는 {role, label})
 * @param usedPins 이미 쓰는 핀 (숫자, "A1", "P1.10", "D13" 등)
 */
export function allocate(requests: (PinRole | AllocRequest)[], usedPins: (string | number)[] = []): AllocationResult {
  const reqs: AllocRequest[] = requests.map((r) => (typeof r === "string" ? { role: r } : r));
  const { set: used, unknown } = resolveUsed(usedPins);
  const userUsed = new Set(used);
  const warnings: string[] = [];
  if (unknown.length) warnings.push(`⚠️ 이미 쓰는 핀 중 알 수 없는 이름: ${unknown.join(", ")} (무시했어요)`);

  const pm = pinmap();
  const groups: AllocationGroup[] = reqs.map((r) => ({ role: r.role, label: r.label, pins: [], ok: true, warnings: [] }));
  let i2cGiven = false;
  let spiGiven = false;
  let uartIndex = 0;
  let interruptCount = 0;

  const take = (cands: BoardPin[]): BoardPin | undefined => {
    const p = cands.find((c) => !used.has(c.arduino_pin!));
    if (p) used.add(p.arduino_pin!);
    return p;
  };

  // 배정 순서: 고정 버스 → 아날로그(개수가 적음) → 나머지. 결과는 요청 순서대로 돌려준다.
  const priority: Record<PinRole, number> = { i2c: 0, spi: 1, uart: 2, analog: 3, pulse: 4, quadrature: 5, interrupt: 6, onewire: 7, pwm: 8, digital: 9 };
  const order = groups.map((_, i) => i).sort((a, b) => priority[groups[a].role] - priority[groups[b].role] || a - b);

  for (const gi of order) {
    const g = groups[gi];
    const fail = (msg: string) => {
      g.ok = false;
      g.warnings.push(msg);
    };
    switch (g.role) {
      case "i2c": {
        const bus = pm.buses?.i2c?.[0];
        const sda = bus && byNumber(bus.sda);
        const scl = bus && byNumber(bus.scl);
        if (!bus || !sda || !scl) {
          fail("⛔ pinmap에 I2C 버스 정보가 없습니다.");
          break;
        }
        g.bus = bus.wire || "Wire";
        const shared = i2cGiven || userUsed.has(bus.sda) || userUsed.has(bus.scl);
        const why = shared
          ? "I2C는 여러 장치가 같은 SDA/SCL 선을 함께 씁니다(주소로 구분). 이미 쓰는 I2C 선에 나란히 연결하세요."
          : `I2C(${g.bus}) 기본 핀${bus.qwiic ? " · Qwiic 커넥터와 같은 선이라 Qwiic 케이블로도 연결 가능" : ""}`;
        for (const [sig, p] of [["SDA", sda], ["SCL", scl]] as const) {
          // 'caution'(예: I2C 전용, 충전 IC가 같은 선에 있음)은 I2C로 쓰는 한 정상 → 설명만 덧붙임
          if (p.status === "reserved" || p.status === "onboard") g.warnings.push(`⚠️ ${sig} 핀(${p.name}) 상태가 '${p.status}'입니다: ${p.restrictions ?? ""}`);
          g.pins.push(mk(p, sig, p.status === "caution" && p.restrictions ? `${why} · 💡 ${p.restrictions}` : why, true));
          used.add(p.arduino_pin!);
        }
        if (shared && !i2cGiven && (userUsed.has(bus.sda) || userUsed.has(bus.scl)))
          g.warnings.push("💡 SDA/SCL이 이미 사용 중으로 표시되어 있어요. 다른 I2C 장치라면 함께 써도 되지만, 일반 디지털 핀으로 쓰고 있었다면 그 배선을 옮겨야 합니다.");
        i2cGiven = true;
        break;
      }
      case "spi": {
        const bus = pm.buses?.spi?.[0];
        const parts = bus ? ([["MOSI", bus.mosi], ["MISO", bus.miso], ["SCK", bus.sck]] as const) : [];
        if (!bus || parts.some(([, n]) => !byNumber(n))) {
          fail("⛔ pinmap에 SPI 버스 정보가 없습니다.");
          break;
        }
        for (const [sig, n] of parts) {
          const p = byNumber(n)!;
          if (p.status === "reserved" || p.status === "onboard") g.warnings.push(`⚠️ ${sig} 핀(${p.name}) 상태가 '${p.status}'입니다: ${p.restrictions ?? ""}`);
          g.pins.push(mk(p, sig, spiGiven || userUsed.has(n) ? "SPI 공용 선 (다른 SPI 장치와 함께 사용)" : "SPI 기본 핀 (여러 SPI 장치가 함께 사용)", true));
          used.add(n);
        }
        // CS: 기본 SS 핀 → 없으면 디지털 후보에서 새로 배정 (장치마다 하나씩)
        const ss = byNumber(bus.ss);
        let cs: BoardPin | undefined;
        if (isFreeGpio(ss) && !used.has(bus.ss)) {
          cs = ss;
          used.add(bus.ss);
        } else cs = take(digitalCandidates());
        if (!cs) fail("⛔ CS로 쓸 자유 핀이 남아 있지 않습니다.");
        else g.pins.push(mk(cs, "CS", cs.arduino_pin === bus.ss ? "SPI 기본 CS(SS) 핀" : "이 장치 전용 CS(칩 선택) 핀 — SPI 장치마다 CS는 따로 필요해요"));
        spiGiven = true;
        break;
      }
      case "uart": {
        const buses = pm.buses?.uart ?? [];
        let done = false;
        for (let k = uartIndex; k < buses.length; k++) {
          const u = buses[k];
          const rx = byNumber(u.rx);
          const tx = byNumber(u.tx);
          if (!isFreeGpio(rx) || !isFreeGpio(tx) || used.has(u.rx) || used.has(u.tx)) continue;
          g.bus = u.serial;
          const why = `${u.serial} 하드웨어 UART${k > 0 ? " (첫 번째 UART가 이미 사용 중이라 다음 UART 사용)" : ""}${u.notes ? ` · ${u.notes}` : ""}`;
          g.pins.push(mk(rx, "RX", why + " · 모듈 TX → 보드 RX"));
          g.pins.push(mk(tx, "TX", why + " · 모듈 RX → 보드 TX"));
          used.add(u.rx);
          used.add(u.tx);
          uartIndex = k + 1;
          done = true;
          break;
        }
        if (!done) fail("⛔ 남은 하드웨어 UART가 없습니다. 이미 UART 장치가 있다면 하나를 빼거나 강사에게 SoftwareSerial 사용을 확인하세요.");
        break;
      }
      case "analog": {
        const p = take(analogCandidates());
        if (!p) fail("⛔ 남은 아날로그 입력(ADC) 핀이 없습니다.");
        else g.pins.push(mk(p, "AO", `아날로그 입력 ${p.analog ?? "ADC"} — analogRead(${p.analog ?? p.arduino_pin})로 읽어요 (0~3.3V만)`));
        break;
      }
      case "pulse": {
        const trig = take(digitalCandidates());
        const echo = take(digitalCandidates());
        if (!trig || !echo) fail("⛔ TRIG/ECHO로 쓸 자유 핀이 부족합니다.");
        else {
          g.pins.push(mk(trig, "TRIG", "보드가 짧은 펄스를 내보내는 출력 핀"));
          g.pins.push(mk(echo, "ECHO", "돌아온 펄스 길이를 재는 입력 핀 (5V 모듈이면 분압 필요)"));
        }
        break;
      }
      case "quadrature": {
        const a = take(digitalCandidates());
        const b = take(digitalCandidates());
        if (!a || !b) fail("⛔ A/B 신호로 쓸 자유 핀이 부족합니다.");
        else {
          g.pins.push(mk(a, "A", "엔코더 A(CLK) — 인터럽트로 읽을 수 있는 일반 GPIO"));
          g.pins.push(mk(b, "B", "엔코더 B(DT) — A와 함께 읽어 회전 방향을 판단"));
          interruptCount += 2;
        }
        break;
      }
      case "interrupt": {
        const p = take(digitalCandidates());
        if (!p) fail("⛔ 남은 자유 핀이 없습니다.");
        else g.pins.push(mk(p, "INT", "nRF52840은 모든 GPIO에서 attachInterrupt 사용 가능"));
        interruptCount += 1;
        break;
      }
      case "onewire": {
        const p = take(digitalCandidates());
        if (!p) fail("⛔ 남은 자유 핀이 없습니다.");
        else g.pins.push(mk(p, "DQ", "1-Wire 데이터 핀 — DQ와 3V3 사이에 4.7kΩ 풀업 저항 필요(모듈에 있으면 생략)"));
        break;
      }
      case "pwm": {
        const p = take(digitalCandidates(true));
        if (!p) fail("⛔ 남은 PWM 가능 핀이 없습니다.");
        else g.pins.push(mk(p, "PWM", "nRF52840은 모든 GPIO에서 analogWrite(PWM) 가능"));
        break;
      }
      case "digital":
      default: {
        const p = take(digitalCandidates());
        if (!p) fail("⛔ 남은 자유 핀이 없습니다.");
        else g.pins.push(mk(p, "SIG", p.functions.includes("ADC") ? "자유 GPIO (아날로그 핀이지만 다른 자유 핀이 부족해 사용)" : "자유 GPIO — 다른 기능과 겹치지 않는 핀"));
        break;
      }
    }
  }
  if (interruptCount > 8) warnings.push("⚠️ 인터럽트(attachInterrupt)는 동시에 최대 8개 핀까지만 쓸 수 있어요.");

  const ok = groups.every((g) => g.ok);
  return { ok, groups, warnings, used: [...used].sort((a, b) => a - b) };
}

/** 핀이 왜 자유 핀이 아닌지 짧은 이유 (pinmap 데이터에서 만듦) */
export function shortReason(p: BoardPin): string {
  const f = p.functions ?? [];
  if (f.includes("LED")) return (p.onboard_use ?? "LED").split(/\s|\(/)[0] || "LED";
  if (f.includes("BUTTON")) return "버튼";
  if (f.includes("VBAT_SENSE")) return "배터리 측정";
  if (f.includes("RESET")) return "리셋";
  if (f.includes("NFC")) return "NFC";
  if (f.includes("QSPI")) return "QSPI";
  if (f.includes("I2C_SDA") || f.includes("I2C_SCL")) return "I2C 전용";
  if (f.includes("SWD")) return "SWD";
  if (/크리스털|crystal|xtal/i.test(`${p.onboard_use ?? ""} ${p.restrictions ?? ""}`)) return "크리스털";
  return p.onboard_use ? p.onboard_use.split(/\s|\(/)[0] : "";
}

/** 사용 금지·주의 핀 요약 (find_pins / 안내문용) */
export function avoidSummary(): string {
  const pm = pinmap();
  const pick = (st: PinStatus) =>
    pm.pins
      .filter((p) => p.status === st && p.arduino_pin !== null)
      .map((p) => {
        const r = shortReason(p);
        return r ? `${p.arduino_pin}(${r})` : String(p.arduino_pin);
      })
      .join(", ");
  const lines: string[] = [];
  const r = pick("reserved");
  const o = pick("onboard");
  const c = pick("caution");
  if (r) lines.push(`⛔ 사용 금지: ${r}`);
  if (o) lines.push(`💡 온보드 장치 전용: ${o}`);
  if (c) lines.push(`⚠️ 주의: ${c}`);
  return lines.join("\n");
}
