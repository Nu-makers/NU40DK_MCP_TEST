/**
 * ② 보드 지식 도구: board_info, get_pin_info, find_pins, search_docs, read_doc, troubleshoot
 *
 * 모든 결과는 knowledge/ 파일을 호출할 때마다 다시 읽어 만든다 (지식 파일을 고치면 바로 반영).
 */
import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { allocate, avoidSummary, digitalCandidates, analogCandidates, pinLabel, pinPositions, pinPositionShort, statusMark, type PinRole } from "../../core/allocator.js";
import { allKnowledgeRoots, listDocs, manifest, pinmap, readDoc, resolvePin, searchDocs, searchSensors, tokenize } from "../../core/knowledge.js";
import type { BoardPin } from "../../core/types.js";
import { clip, fail, mdTable, READ_ONLY, text } from "../../core/util.js";

/* ====================================================================== */
/* 공용 도우미 (다른 도구 파일에서도 import 해서 쓴다)                      */
/* ====================================================================== */

/** NUCODE nrf52 1.0.2 코어 규칙: Serial(USB)·업로드 포트 유지에 필요 (예제·인터페이스 문서와 동일) */
export const TINYUSB_TIP = "💡 NU40DK 스케치 맨 위에는 `#include <Adafruit_TinyUSB.h>`를 꼭 넣으세요 (빠지면 Serial 링크 오류, 업로드 후 COM 포트가 사라짐).";

/** 문서 ID → 리소스 URI */
export function docUri(id: string): string {
  return `nu40://docs/${id}`;
}

/** 마크다운을 짧게: 주석·빈 줄 정리 후 max 글자에서 자르기 (문단 경계 우선) */
export function brief(md: string, max = 1500): string {
  const cleaned = md
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^---\n[\s\S]*?\n---\n/, "") // front matter
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (cleaned.length <= max) return cleaned;
  const cut = cleaned.slice(0, max);
  const lastBreak = Math.max(cut.lastIndexOf("\n\n"), cut.lastIndexOf("\n#"));
  const kept = (lastBreak > max * 0.5 ? cut.slice(0, lastBreak) : cut).trim();
  // 코드 블록 중간에서 잘리면 ``` 를 닫아 준다 (안 닫으면 뒤의 안내 문장까지 전부 코드로 보임)
  const openFence = (kept.match(/^\s*```/gm) ?? []).length % 2 === 1;
  return kept + (openFence ? "\n// …(코드 일부 생략: 전체는 리소스로 읽기)\n```" : "") + "\n\n…(생략)";
}

/** 문서에서 제목(heading)이 키워드와 맞는 섹션만 뽑기 */
export function sectionsMatching(md: string, keywords: RegExp, max = 1500): string | undefined {
  const parts = md.split(/^(?=#{2,3}\s)/m);
  const hit = parts.filter((p) => {
    const h = p.match(/^#{2,3}\s+(.+)$/m);
    return h && keywords.test(h[1]);
  });
  if (!hit.length) return undefined;
  return brief(hit.join("\n"), max);
}

/** 한국어 조사 떼기: "충전은" → "충전" (검색 재시도용) */
export function stripParticles(q: string): string {
  return q
    .split(/\s+/)
    .map((w) => (w.length >= 3 ? w.replace(/(으로|에서|에게|하고|이랑|까지|부터|은|는|이|가|을|를|에|의|로|와|과|도|만|요)$/u, "") : w))
    .join(" ");
}

export interface DocHit {
  id: string;
  title: string;
  heading: string;
  score: number;
  excerpt: string;
}

/** searchDocs + 카테고리/폴더 필터 + 조사 제거 재시도. 지식 폴더가 비어 있어도 예외를 던지지 않음 */
export function findDocs(query: string, opts: { category?: string; limit?: number } = {}): DocHit[] {
  const limit = Math.max(1, Math.min(opts.limit ?? 5, 15));
  let cat = opts.category?.trim().toLowerCase().replace(/\\/g, "/");
  let prefix: string | undefined;
  const alias: Record<string, string> = {
    datasheet: "board/datasheet/",
    데이터시트: "board/datasheet/",
    interfaces: "sensors/interfaces/",
    interface: "sensors/interfaces/",
    위키: "wiki/",
    manual: "wiki/",
    매뉴얼: "wiki/",
    연동: "connect/",
    센서: "sensors/",
    보드: "board/",
  };
  if (cat && alias[cat]) cat = alias[cat];
  if (cat === "all" || cat === "") cat = undefined;
  if (cat && (cat.includes("/") || cat === "troubleshooting" || cat === "setup")) {
    prefix = cat === "troubleshooting" || cat === "setup" ? cat : cat.replace(/\/?$/, "/");
    cat = undefined;
  }
  const run = (q: string): DocHit[] => {
    try {
      const raw = searchDocs(q, prefix ? 200 : limit * 3, cat);
      const toks = tokenize(stripParticles(q));
      // 제목(heading)에 검색어가 들어간 섹션을 조금 더 위로
      const boosted = (prefix ? raw.filter((r) => r.id.startsWith(prefix!)) : raw)
        .map((r) => ({ ...r, score: r.score + toks.filter((t) => r.heading.toLowerCase().includes(t)).length * 10 }))
        .sort((a, b) => b.score - a.score);
      return boosted.slice(0, limit);
    } catch {
      return [];
    }
  };
  let hits = run(query);
  if (!hits.length) {
    const q2 = stripParticles(query);
    if (q2 !== query) hits = run(q2);
  }
  return hits;
}

/** 위키 스냅샷 등 front matter의 source: URL (출처 표시용) */
export function sourceUrl(id: string): string | undefined {
  const md = readKnowledge(id);
  const fm = md?.match(/^---\n([\s\S]*?)\n---/);
  return fm?.[1].match(/^source:\s*(\S+)/m)?.[1];
}

/** 지식 파일 읽기 (없으면 undefined) */
export function readKnowledge(id: string): string | undefined {
  try {
    return readDoc(id);
  } catch {
    return undefined;
  }
}

/* ---------------- 핀 설명 ---------------- */

const FUNC_KO: Record<string, string> = {
  GPIO: "디지털 입출력",
  ADC: "아날로그 입력",
  PWM: "PWM(analogWrite)",
  I2C_SDA: "I2C SDA",
  I2C_SCL: "I2C SCL",
  SPI_MOSI: "SPI MOSI",
  SPI_MISO: "SPI MISO",
  SPI_SCK: "SPI SCK",
  SPI_SS: "SPI CS(SS)",
  UART_TX: "UART TX",
  UART_RX: "UART RX",
  NFC: "NFC 겸용(안테나 없음)",
  QSPI: "QSPI Flash",
  SWD: "SWD 디버그",
  RESET: "리셋",
  LED: "온보드 LED",
  BUTTON: "온보드 버튼",
  VBAT_SENSE: "배터리 전압 측정",
  QWIIC: "Qwiic 커넥터",
  POWER: "전원",
  GND: "접지(GND)",
};

export function functionsKo(p: BoardPin): string {
  return (p.functions ?? []).map((f) => (f === "ADC" && p.analog ? `아날로그 입력(${p.analog})` : FUNC_KO[f] ?? f)).join(", ");
}

/** 핀 하나에 맞는 2줄 코드 예시 */
export function pinCodeExample(p: BoardPin): string | undefined {
  if (p.arduino_pin === null) return undefined;
  if (p.status === "reserved") return undefined;
  const n = p.arduino_pin;
  const f = p.functions ?? [];
  const alias = (re: RegExp) => p.aliases.find((a) => re.test(a));
  if (f.includes("LED")) {
    const name = alias(/^PIN_LED\d$/) ?? String(n);
    // NU40DK 온보드 LED는 active-low: LOW = 켜짐, HIGH = 꺼짐
    return `pinMode(${name}, OUTPUT);\ndigitalWrite(${name}, LOW);  // LOW = 켜짐, HIGH = 꺼짐 (거꾸로 동작하는 LED)`;
  }
  if (f.includes("BUTTON")) {
    const name = alias(/^PIN_BUTTON\d$/) ?? String(n);
    return `pinMode(${name}, INPUT_PULLUP);\nbool pressed = (digitalRead(${name}) == LOW);  // 누르면 LOW`;
  }
  if (f.includes("I2C_SDA") || f.includes("I2C_SCL")) return `#include <Wire.h>\nWire.begin();  // SDA=26, SCL=27 (Qwiic 커넥터와 같은 선)`;
  if (f.includes("SPI_MOSI") || f.includes("SPI_MISO") || f.includes("SPI_SCK")) return `#include <SPI.h>\nSPI.begin();  // MOSI/MISO/SCK 기본 핀 사용`;
  if (f.includes("ADC") && p.analog) return `int value = analogRead(${p.analog});  // 0~1023 (기본 기준 3.6V: 1023≈3.6V, 3.3V≈938)\nSerial.println(value);`;
  if (f.includes("UART_RX") || f.includes("UART_TX")) {
    const s = pinmap().buses?.uart?.find((u) => u.rx === n || u.tx === n)?.serial ?? "Serial1";
    return `${s}.begin(9600);  // 모듈 TX→보드 RX, 모듈 RX→보드 TX\nif (${s}.available()) Serial.write(${s}.read());`;
  }
  return `pinMode(${n}, OUTPUT);\ndigitalWrite(${n}, HIGH);  // 3.3V 출력 (입력은 pinMode(${n}, INPUT))`;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}

/** 모르는 핀 이름 → 비슷한 핀 후보 */
export function suggestPins(ref: string, max = 5): BoardPin[] {
  const q = ref.trim().toUpperCase().replace(/\s+/g, "");
  const num = q.match(/\d+/)?.[0];
  const scored = pinmap().pins.map((p) => {
    const names = [p.name, p.mcu_pin ?? "", p.header ?? "", ...p.aliases].filter(Boolean).map((s) => s.toUpperCase());
    let best = 99;
    for (const nm of names) best = Math.min(best, levenshtein(q, nm));
    let score = 10 - best;
    if (num && (String(p.arduino_pin) === num || names.some((nm) => nm.endsWith(num)))) score += 3;
    if (names.some((nm) => nm.includes(q) || (q.length >= 2 && q.includes(nm) && nm.length >= 2))) score += 4;
    return { p, score };
  });
  return scored
    .filter((s) => s.score > 6)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((s) => s.p);
}

/* ---------------- 문제 해결 (troubleshooting.md) ---------------- */

export interface TroubleEntry {
  title: string;
  patterns: RegExp[];
  badPatterns: string[];
  fields: Record<string, string>;
  body: string;
  source: string;
}

const PATTERN_LINE = /^\s*(?:[-*]\s*)?(?:\*\*)?(?:패턴|오류\s*패턴|pattern|patterns)(?:\*\*)?\s*[:：](?:\*\*)?\s*(.*)$/i;
const FIELD_LINE = /^\s*(?:[-*]\s*)?(?:\*\*)?(증상|원인|해결\s*방법|해결방법|해결|확인|참고|예방|설명)(?:\*\*)?\s*[:：](?:\*\*)?\s*(.*)$/;
const FIELD_HEAD = /^\s*#{3,5}\s*(증상|원인|해결\s*방법|해결방법|해결|확인|참고|예방|설명)\s*$/;

/**
 * troubleshooting.md 파싱.
 * 형식: `## 제목` 섹션마다 `패턴: \`정규식1\` | \`정규식2\`` 한 줄 + 증상/원인/해결.
 * 잘못된 정규식은 건너뛰고 badPatterns에 모은다.
 */
export function parseTroubleshooting(md: string, source = "troubleshooting.md"): TroubleEntry[] {
  const out: TroubleEntry[] = [];
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let cur: { title: string; lines: string[] } | undefined;
  const flush = () => {
    if (!cur) return;
    const patterns: RegExp[] = [];
    const bad: string[] = [];
    const fields: Record<string, string> = {};
    const bodyLines: string[] = [];
    let field: string | undefined;
    for (const ln of cur.lines) {
      const pm = ln.match(PATTERN_LINE);
      if (pm) {
        const spans = [...pm[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
        const srcs = spans.length ? spans : pm[1].split(/\s+\|\s+/).map((s) => s.trim()).filter(Boolean);
        for (const s of srcs) {
          try {
            patterns.push(new RegExp(s, "i"));
          } catch {
            bad.push(s);
          }
        }
        field = undefined;
        continue;
      }
      const fm = ln.match(FIELD_LINE) ?? ln.match(FIELD_HEAD);
      if (fm) {
        field = fm[1].replace(/\s+/g, "").replace("해결방법", "해결");
        const rest = (fm[2] ?? "").trim();
        fields[field] = fields[field] ? fields[field] + "\n" + rest : rest;
        bodyLines.push(ln);
        continue;
      }
      if (field && ln.trim() !== "") fields[field] = (fields[field] ? fields[field] + "\n" : "") + ln.replace(/^\s{0,4}/, "");
      bodyLines.push(ln);
    }
    for (const k of Object.keys(fields)) fields[k] = fields[k].trim();
    out.push({ title: cur.title, patterns, badPatterns: bad, fields, body: bodyLines.join("\n").trim(), source });
    cur = undefined;
  };
  for (const ln of lines) {
    const h = ln.match(/^##(?!#)\s+(.+?)\s*#*\s*$/);
    if (h) {
      flush();
      cur = { title: h[1].trim(), lines: [] };
    } else if (cur) cur.lines.push(ln);
  }
  flush();
  return out;
}

/** 지식 파일이 없거나 맞는 항목이 없을 때 쓰는 기본 규칙 (일반 Arduino 지식) */
const BUILTIN_TROUBLE: { title: string; re: RegExp; 원인: string; 해결: string }[] = [
  {
    title: "포트를 다른 프로그램이 쓰고 있음",
    re: /access is denied|액세스가 거부|port busy|resource busy|could not open port|permissionerror|port is already open/i,
    원인: "Arduino IDE 시리얼 모니터 같은 다른 프로그램이 USB 포트를 잡고 있어요.",
    해결: "Arduino IDE의 시리얼 모니터(또는 다른 터미널)를 닫고 다시 upload 하세요.",
  },
  {
    title: "라이브러리가 설치되지 않음",
    re: /fatal error: .*\.h: No such file or directory|\.h: No such file/i,
    원인: "#include 한 라이브러리가 컴퓨터에 설치되어 있지 않아요.",
    해결: "nu40://libraries 의 허용 목록에서 이름을 찾아 install_library로 설치한 뒤 다시 compile 하세요.",
  },
  {
    title: "선언되지 않은 이름",
    re: /was not declared in this scope|not declared/i,
    원인: "변수·함수 이름에 오타가 있거나, 선언(또는 #include)을 빠뜨렸어요.",
    해결: "오류에 나온 이름의 철자(대소문자 포함)를 확인하고, 필요한 #include 와 변수 선언을 추가하세요.",
  },
  {
    title: "문법 오류 (세미콜론·괄호)",
    re: /expected '[;)}\]]'|expected .* before|expected unqualified-id/i,
    원인: "문장 끝 ; 이나 괄호 짝이 맞지 않아요.",
    해결: "오류 줄과 바로 윗줄의 ; { } ( ) 짝을 확인하세요.",
  },
  {
    title: "보드를 찾지 못함 (업로드 실패)",
    re: /no device found|failed to upload|timed out waiting|no upload port|port .*not found|cannot find .*port|dfu/i,
    원인: "USB 연결이 끊겼거나 보드가 업로드 대기(부트로더) 상태가 아니에요.",
    해결: "데이터용 USB 케이블인지 확인 → 다른 USB 포트에 꽂기 → RESET 버튼을 빠르게 두 번 눌러 부트로더 모드로 들어간 뒤 list_boards로 포트를 다시 찾고 upload 하세요.",
  },
  {
    title: "함수 정의를 찾지 못함 (링크 오류)",
    re: /undefined reference to/i,
    원인: "선언만 있고 실제 정의가 없거나, 필요한 라이브러리가 빠졌어요. NU40DK에서는 `Serial`/`Adafruit_USBD_CDC` 오류의 대부분이 TinyUSB include 누락이에요.",
    해결: "먼저 코드 첫 줄에 `#include <Adafruit_TinyUSB.h>`가 있는지 확인하세요. 그래도 나면 오류에 나온 함수 이름을 보고 라이브러리 설치·#include, 함수 정의를 점검하세요.",
  },
  {
    title: "같은 이름을 두 번 정의",
    re: /multiple definition of|redefinition of/i,
    원인: "같은 함수·변수를 두 번 만들었어요 (setup/loop가 두 개인 경우 포함).",
    해결: "스케치 폴더 안 다른 .ino 파일과 중복된 함수를 찾아 하나만 남기세요.",
  },
  {
    title: "메모리 초과",
    re: /region .* overflowed|will not fit in region|section .* will not fit/i,
    원인: "프로그램이나 변수가 보드 메모리보다 커요.",
    해결: "큰 배열·문자열을 줄이고 쓰지 않는 라이브러리를 빼세요.",
  },
];

export function loadTroubleshooting(): TroubleEntry[] {
  const out: TroubleEntry[] = [];
  let roots: string[] = [];
  try {
    roots = allKnowledgeRoots();
  } catch {
    roots = [];
  }
  for (const root of roots) {
    const files = [path.join(root, "troubleshooting.md")];
    const dir = path.join(root, "troubleshooting");
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(".md")) files.push(path.join(dir, f));
    for (const f of files) {
      try {
        if (fs.existsSync(f)) out.push(...parseTroubleshooting(fs.readFileSync(f, "utf8"), path.relative(root, f).split(path.sep).join("/")));
      } catch {
        /* 읽기 실패는 건너뜀 */
      }
    }
  }
  return out;
}

export interface TroubleMatch {
  entry: TroubleEntry;
  score: number;
  matched: string[];
}

export function matchTroubleshooting(errorText: string, entries: TroubleEntry[]): TroubleMatch[] {
  const t = errorText.slice(0, 8000);
  const res: TroubleMatch[] = [];
  for (const e of entries) {
    let score = 0;
    const matched: string[] = [];
    for (const re of e.patterns) {
      const m = t.match(re);
      if (m) {
        score += 10 + Math.min(m[0].length, 40);
        matched.push(m[0]);
      }
    }
    if (score > 0) res.push({ entry: e, score, matched });
  }
  return res.sort((a, b) => b.score - a.score);
}

/* ---------------- board_info ---------------- */

const TOPICS = ["overview", "power", "onboard", "features", "pinmap", "all"] as const;
type Topic = (typeof TOPICS)[number];

/** pinmap.json만으로 만드는 핵심 요약 (문서가 없어도 동작) */
export function quickFacts(): string {
  const pm = pinmap();
  const short = (s: string | null, d: string) => (s ?? d).split(/\s*[(–-]\s*/)[0].trim() || d;
  const leds = pm.pins.filter((p) => p.functions.includes("LED")).map((p) => `${short(p.onboard_use, "LED")}=${p.arduino_pin}`);
  const btns = pm.pins.filter((p) => p.functions.includes("BUTTON")).map((p) => `${short(p.onboard_use, "버튼")}=${p.arduino_pin}`);
  const analog = pm.pins.filter((p) => p.analog && p.status === "free").map((p) => `${p.analog}(${p.arduino_pin})`);
  const free = pm.pins.filter((p) => p.status === "free" && p.arduino_pin !== null).length;
  const i2c = pm.buses?.i2c?.[0];
  const spi = pm.buses?.spi?.[0];
  const uart = pm.buses?.uart?.[0];
  return [
    `- 보드: ${pm.board} · 칩 nRF52840 · 보드 설정(FQBN) \`${pm.fqbn}\` · 로직 전압 ${pm.logic_voltage}V`,
    `- 자유롭게 쓸 수 있는 GPIO ${free}개 · 아날로그 입력: ${analog.join(", ") || "-"}`,
    `- 온보드 LED: ${leds.join(", ") || "-"} · 버튼: ${btns.join(", ") || "-"}`,
    i2c ? `- I2C(Wire): SDA=${i2c.sda}, SCL=${i2c.scl}${i2c.qwiic ? " (Qwiic 커넥터와 공유)" : ""}` : "",
    spi ? `- SPI: MOSI=${spi.mosi}, MISO=${spi.miso}, SCK=${spi.sck}, CS=${spi.ss}` : "",
    uart ? `- UART(${uart.serial}): RX=${uart.rx}, TX=${uart.tx}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** pinmap.json → 마크다운 표 (pinmap.md가 없을 때 사용) */
export function generatedPinTable(): string {
  const pm = pinmap();
  const rows = pm.pins.map((p) => [p.arduino_pin ?? "-", p.name, p.analog ?? "", pinPositionShort(p), functionsKo(p), statusMark(p.status), p.restrictions ?? p.onboard_use ?? ""]);
  return mdTable(["Arduino", "이름", "아날로그", "위치(USB 위쪽 기준)", "기능", "상태", "제한/메모"], rows);
}

function boardTopic(topic: Topic): string {
  const m = manifest();
  let pmVer = "?";
  try {
    pmVer = pinmap().version;
  } catch {
    /* ignore */
  }
  const head = `> 지식 베이스 버전 ${m.version}${m.updated ? ` (${m.updated})` : ""} · 핀맵 ${pmVer}`;
  const docOr = (id: string, max: number) => {
    const md = readKnowledge(id);
    return md ? brief(md, max) + `\n\n📖 전체: \`nu40://docs/${id}\`` : undefined;
  };
  const sec: string[] = [head];
  switch (topic) {
    case "overview": {
      sec.push("## NU40DK 핵심 정보", quickFacts());
      sec.push(docOr("board/overview.md", 1500) ?? "💡 board/overview.md 문서가 아직 없어 핀맵에서 만든 요약만 보여 줘요.");
      break;
    }
    case "power":
      sec.push(
        docOr("board/power.md", 1800) ??
          "⚠️ board/power.md 문서가 아직 없습니다. 기본 규칙: 센서 전원은 3V3 핀, 5V가 꼭 필요한 모듈만 VBUS(USB 5V) 사용, GPIO에는 3.3V보다 높은 전압을 넣지 마세요.",
      );
      break;
    case "onboard": {
      const pm = pinmap();
      const rows = pm.pins.filter((p) => p.onboard_use && p.arduino_pin !== null).map((p) => [p.onboard_use, p.arduino_pin, p.aliases.filter((a) => /^PIN_|LED_/.test(a)).join(", "), pinPositionShort(p)]);
      sec.push("## 온보드 장치", mdTable(["장치", "Arduino", "코드 이름", "위치"], rows));
      const d = docOr("board/onboard.md", 1200);
      if (d) sec.push(d);
      break;
    }
    case "features": {
      const d = docOr("board/features.md", 1800);
      if (d) sec.push(d);
      else {
        const ov = readKnowledge("board/overview.md");
        const part = ov && sectionsMatching(ov, /기능|특징|사양|스펙|feature|spec|무선|BLE|메모리/i, 1500);
        sec.push(part ?? "💡 기능 문서가 아직 없어요. nRF52840: Bluetooth LE 5, USB, 1MB Flash / 256KB RAM, ADC·PWM·I2C·SPI·UART.");
        const ds = listDocsSafe().filter((d2) => d2.id.startsWith("board/datasheet/"));
        if (ds.length) sec.push("**데이터시트 섹션**: " + ds.map((d2) => `\`nu40://board/datasheet/${path.basename(d2.id, ".md")}\``).join(", "));
      }
      break;
    }
    case "pinmap": {
      const md = readKnowledge("board/pinmap.md");
      sec.push("## 핀맵 요약", quickFacts(), avoidSummary());
      sec.push(md ? brief(md, 1200) + "\n\n📖 전체 표: `nu40://board/pinmap`" : "📖 전체 표: `nu40://board/pinmap` (JSON: `nu40://board/pinmap.json`)");
      sec.push("💡 그림으로 보려면 render_pinout 도구를 쓰세요.");
      break;
    }
    case "all": {
      sec.push("## NU40DK 핵심 정보", quickFacts(), avoidSummary());
      for (const [id, label] of [
        ["board/overview.md", "개요"],
        ["board/power.md", "전원"],
        ["board/onboard.md", "온보드 장치"],
      ] as const) {
        const md = readKnowledge(id);
        if (md) sec.push(`## ${label}`, brief(md, 600), `📖 \`nu40://docs/${id}\``);
      }
      sec.push("💡 자세히: board_info(topic=overview|power|onboard|features|pinmap), 검색은 search_docs");
      break;
    }
  }
  return sec.join("\n\n");
}

function listDocsSafe() {
  try {
    return listDocs();
  } catch {
    return [];
  }
}

/* ---------------- get_pin_info ---------------- */

export function pinInfoText(ref: string | number): { ok: boolean; text: string } {
  const p = resolvePin(ref);
  if (!p) {
    const sug = suggestPins(String(ref));
    return {
      ok: false,
      text: [
        `⚠️ '${ref}' 라는 핀을 NU40DK에서 찾지 못했어요.`,
        sug.length ? `혹시 이 핀인가요? ${sug.map((s) => `**${pinLabel(s)}**`).join(", ")}` : "",
        "💡 이렇게 물어볼 수 있어요: Arduino 번호(42), 포트 이름(P1.10), 아날로그 이름(A1), 버스 이름(SDA, MOSI, TX), 헤더 위치(L12, R7), 3V3, GND",
        "💡 Arduino Uno 예제의 핀 번호(D2, D13 등)는 NU40DK에서 위치가 달라요. find_pins로 새 핀을 추천받으세요.",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }
  const lines: string[] = [];
  lines.push(`## ${p.arduino_pin !== null ? `핀 ${p.arduino_pin} (${p.name})` : p.name}`);
  const pos = pinPositions(p);
  lines.push(`- 위치: ${pos.length ? pos.join(", ") : "헤더에 나와 있지 않음"} (USB 커넥터를 위로 둔 기준)`);
  if (p.arduino_pin !== null) {
    const others = p.aliases.filter((a) => a !== p.name);
    lines.push(`- Arduino 번호: **${p.arduino_pin}**${p.analog ? ` · 아날로그 이름 **${p.analog}**` : ""}${others.length ? ` · 코드에서 쓰는 다른 이름: ${others.join(", ")}` : ""}`);
    lines.push(`- 칩 포트: ${p.mcu_pin ?? "-"}`);
  } else if (p.aliases.length) lines.push(`- 다른 이름: ${p.aliases.join(", ")}`);
  lines.push(`- 기능: ${functionsKo(p) || "-"}`);
  lines.push(`- 상태: ${statusMark(p.status)}${p.onboard_use ? ` (연결: ${p.onboard_use})` : ""}`);
  if (p.restrictions) lines.push(`- 제한: ${p.restrictions}`);
  if (p.voltage_max) lines.push(`- 최대 전압: ${p.voltage_max}V${p.voltage_max <= 3.6 ? " (5V 신호 직접 연결 ⛔)" : ""}`);
  if (p.notes) lines.push(`- 메모: ${p.notes}`);
  const code = pinCodeExample(p);
  if (code) lines.push("", "**코드 예시**", "```cpp", code, "```", TINYUSB_TIP);
  else if (p.status === "reserved") lines.push("", "⛔ 이 핀은 코드에서 쓰지 마세요. 다른 핀은 find_pins로 추천받을 수 있어요.");
  else if (p.functions.includes("POWER")) {
    if (/VBUS|VIN|VBAT/i.test(p.name)) lines.push("", "⚠️ 이 전원 핀은 3.3V보다 높을 수 있어요. 센서 전원용으로만 쓰고 GPIO 신호선에는 절대 연결하지 마세요. 전류 한계는 board_info(topic=power) 참고.");
    else lines.push("", "💡 센서·모듈의 VCC(+)를 여기에 연결하세요. 전류 한계는 board_info(topic=power) 참고.");
  } else if (p.functions.includes("GND")) lines.push("", "💡 모든 모듈의 GND(-)를 여기에 연결하세요. 외부 전원을 쓸 때도 GND는 꼭 공통으로!");
  if (p.status === "caution" || p.status === "onboard") {
    const alt = digitalCandidates()[0];
    if (alt) lines.push(`💡 일반 용도라면 자유 핀 **${pinLabel(alt)}** 을 추천해요.`);
  }
  return { ok: true, text: lines.join("\n") };
}

/* ---------------- find_pins ---------------- */

const NEED_KO: Record<string, string> = {
  digital: "디지털 입출력",
  analog: "아날로그 입력",
  pwm: "PWM 출력",
  i2c: "I2C",
  spi: "SPI",
  uart: "UART(시리얼)",
  interrupt: "인터럽트 입력",
  onewire: "1-Wire",
};

function findPinsText(need: PinRole, count: number, exclude: (string | number)[]): string {
  const n = Math.max(1, Math.min(count, 12));
  const res = allocate(new Array(n).fill(need), exclude);
  const out: string[] = [`## ${NEED_KO[need] ?? need} 핀 추천${n > 1 ? ` (${n}개)` : ""}`];
  const rows: (string | number)[][] = [];
  res.groups.forEach((g, gi) => {
    for (const ap of g.pins) {
      const p = resolvePin(ap.pin)!;
      const dup = gi > 0 && ap.shared ? " (공유)" : "";
      rows.push([n > 1 && (need === "i2c" || need === "spi" || need === "uart") ? `장치${gi + 1} ${ap.signal}` : ap.signal, `**${ap.analog ? `${ap.analog} (=${ap.pin})` : ap.pin}**${dup}`, ap.name, pinPositionShort(p), ap.why]);
    }
  });
  if (rows.length) out.push(mdTable(["신호", "Arduino 핀", "포트", "위치", "이유"], rows));
  const warns = [...res.warnings, ...res.groups.flatMap((g) => g.warnings)];
  if (warns.length) out.push([...new Set(warns)].join("\n"));

  const first = res.groups[0]?.pins ?? [];
  const pinOf = (sig: string) => first.find((p) => p.signal === sig);
  switch (need) {
    case "i2c": {
      const bus = pinmap().buses?.i2c?.[0];
      out.push(
        "💡 I2C는 장치가 여러 개여도 **같은 SDA/SCL 두 선**을 함께 씁니다. 장치마다 주소가 달라야 해요 (주소 확인: i2c_lookup, 스캐너 예제 `i2c_scanner`).",
        "💡 보드의 충전 IC(BQ25186, 주소 **0x6A**)와 풀업 저항이 이미 이 선에 있어요. 스캐너에 0x6A가 보이면 정상이고, 센서 모듈의 풀업은 대부분 그대로 둬도 됩니다.",
        bus?.qwiic ? "🔌 **Qwiic 커넥터**가 같은 I2C 선(SDA 26 / SCL 27)에 연결되어 있어서, Qwiic 센서는 케이블만 꽂으면 됩니다(납땜·점퍼 불필요)." : "",
        "```cpp\n#include <Wire.h>\nWire.begin();  // 핀 번호를 적지 않아도 기본 SDA/SCL 사용\n```",
      );
      break;
    }
    case "spi":
      out.push("💡 MOSI/MISO/SCK는 모든 SPI 장치가 함께 쓰고, **CS 핀만 장치마다 따로** 연결합니다.", `\`\`\`cpp\n#include <SPI.h>\nconst int CS_PIN = ${pinOf("CS")?.pin ?? 44};\nSPI.begin();\npinMode(CS_PIN, OUTPUT);\ndigitalWrite(CS_PIN, HIGH);  // 평소에는 HIGH (선택 안 함)\n\`\`\``);
      break;
    case "uart": {
      const g = res.groups[0];
      if (g?.bus) out.push(`💡 선은 **엇갈려** 연결해요: 모듈 TX → 보드 RX(${pinOf("RX")?.pin}), 모듈 RX → 보드 TX(${pinOf("TX")?.pin}). USB 시리얼(Serial)과는 별개입니다.`, `\`\`\`cpp\n${g.bus}.begin(9600);  // 모듈 속도에 맞추기\nif (${g.bus}.available()) Serial.write(${g.bus}.read());\n\`\`\``);
      break;
    }
    case "analog": {
      const a = first[0];
      if (a) out.push(`\`\`\`cpp\nint value = analogRead(${a.analog ?? a.pin});  // 0~1023 (기본 기준 3.6V: 1023≈3.6V, 3.3V≈938)\n\`\`\``, "⚠️ 아날로그 핀에는 **3.3V보다 높은 전압을 넣지 마세요.** 5V 모듈이면 모듈 VCC를 3V3에 연결하거나 분압 저항을 쓰세요.");
      const more = analogCandidates().filter((p) => !res.used.includes(p.arduino_pin!)).slice(0, 4);
      if (more.length) out.push(`다른 후보: ${more.map((p) => `${p.analog}(${p.arduino_pin})`).join(", ")}`);
      break;
    }
    case "pwm": {
      const a = first[0];
      if (a) out.push(`\`\`\`cpp\npinMode(${a.pin}, OUTPUT);\nanalogWrite(${a.pin}, 128);  // 0~255 (128 = 50%)\n\`\`\``, "💡 nRF52840은 모든 GPIO에서 PWM을 쓸 수 있어요.");
      break;
    }
    case "interrupt": {
      const a = first[0];
      if (a) out.push(`\`\`\`cpp\nvoid onChange() { /* 짧게! */ }\npinMode(${a.pin}, INPUT_PULLUP);\nattachInterrupt(digitalPinToInterrupt(${a.pin}), onChange, FALLING);\n\`\`\``, "💡 모든 GPIO가 인터럽트를 지원하지만, 동시에 최대 8개까지만 쓸 수 있어요.");
      break;
    }
    case "onewire":
      out.push("💡 1-Wire(DS18B20 등)는 데이터 선 하나에 여러 센서를 연결할 수 있어요. 데이터 선과 3V3 사이에 4.7kΩ 풀업 저항이 필요합니다(모듈형은 대부분 내장).");
      break;
    default: {
      const a = first[0];
      if (a) out.push(`\`\`\`cpp\npinMode(${a.pin}, OUTPUT);   // 입력이면 INPUT 또는 INPUT_PULLUP\ndigitalWrite(${a.pin}, HIGH);\n\`\`\``);
      const more = digitalCandidates().filter((p) => !res.used.includes(p.arduino_pin!)).slice(0, 6);
      if (more.length) out.push(`다른 후보: ${more.map((p) => p.arduino_pin).join(", ")}`);
    }
  }
  out.push("**피해야 할 핀**\n" + avoidSummary());
  out.push(TINYUSB_TIP + "\n💡 배선을 그림으로 보여 주려면 render_wiring, 핀 하나 자세히는 get_pin_info.");
  return out.filter(Boolean).join("\n\n");
}

/* ====================================================================== */
/* 등록                                                                     */
/* ====================================================================== */

const pinRef = z.union([z.string(), z.number()]);

export function registerKnowledgeTools(server: McpServer): void {
  server.registerTool(
    "board_info",
    {
      title: "NU40DK 보드 정보",
      description:
        "NU40DK 보드 소개·전원·온보드 LED/버튼·기능·핀맵 요약을 지식 베이스(NUCODE 위키·매뉴얼·회로도)에서 읽어 짧게 알려 줍니다. 대화 시작, 보드 소개, '이 보드로 뭘 할 수 있어?', 전원·배터리 질문에 먼저 사용하세요.",
      inputSchema: {
        topic: z.enum(TOPICS).optional().describe("overview(기본)|power|onboard|features|pinmap|all"),
      },
      annotations: { title: "NU40DK 보드 정보", ...READ_ONLY },
    },
    async ({ topic }) => {
      try {
        return text(clip(boardTopic(topic ?? "overview"), 4000));
      } catch (e) {
        return fail(`⚠️ 보드 정보를 읽지 못했어요: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "get_pin_info",
    {
      title: "핀 하나 정보",
      description:
        "핀 하나의 Arduino 번호·포트·헤더 위치(왼쪽/오른쪽 헤더 몇 번째)·기능·사용 가능 여부(✅/⚠️/💡/⛔)·제한과 2줄 코드 예시를 알려 줍니다. 코드에 핀 번호를 쓰기 전, 학생이 '이 핀 써도 돼?'라고 물을 때, 다른 보드(Uno 등) 핀 이름을 받았을 때 사용하세요.",
      inputSchema: {
        pin: pinRef.describe("핀: 42, \"D13\", \"P1.10\", \"A1\", \"SDA\", \"LED_BUILTIN\", \"L12\", \"3V3\", \"GND\" 등"),
      },
      annotations: { title: "핀 하나 정보", ...READ_ONLY },
    },
    async ({ pin }) => {
      try {
        const r = pinInfoText(pin);
        return text(r.text);
      } catch (e) {
        return fail(`⚠️ 핀맵을 읽지 못했어요: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "find_pins",
    {
      title: "용도별 핀 추천",
      description:
        "'아날로그 핀 2개', 'I2C 핀', 'PWM 핀' 처럼 용도에 맞는 NU40DK 자유 핀을 추천하고 이유를 알려 줍니다(이미 쓰는 핀은 exclude로 제외). 센서·LED를 어디에 꽂을지 정할 때 사용하세요. 센서 이름을 알면 sensor_guide가 더 자세합니다.",
      inputSchema: {
        need: z.enum(["digital", "analog", "pwm", "i2c", "spi", "uart", "interrupt", "onewire"]).describe("필요한 기능"),
        count: z.number().int().min(1).max(12).optional().describe("필요한 개수 (I2C/SPI/UART는 장치 수). 기본 1"),
        exclude: z.array(pinRef).optional().describe("이미 쓰고 있는 핀 (예: [42, \"A1\"])"),
      },
      annotations: { title: "용도별 핀 추천", ...READ_ONLY },
    },
    async ({ need, count, exclude }) => {
      try {
        return text(findPinsText(need, count ?? 1, exclude ?? []));
      } catch (e) {
        return fail(`⚠️ 핀 추천 중 문제가 생겼어요: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "search_docs",
    {
      title: "NUCODE 문서 검색",
      description:
        "NUCODE 위키·NU40DK 매뉴얼·데이터시트·센서/연동 가이드·문제 해결 문서에서 관련 부분을 찾아 문서 ID와 리소스 URI(nu40://docs/<id>)를 돌려줍니다. 보드 사양·기능·사용법처럼 추측하면 안 되는 질문, 다른 도구로 답이 부족할 때 반드시 먼저 검색하세요. 전체 문서는 read_doc 또는 리소스로 읽으세요.",
      inputSchema: {
        query: z.string().min(1).describe("검색어 (한국어/영어). 예: '배터리 충전', 'BLE UART', 'ADC 해상도'"),
        category: z.string().optional().describe("범위: board | datasheet | wiki | connect | sensors | interfaces | troubleshooting | setup | general (생략 시 전체)"),
        limit: z.number().int().min(1).max(10).optional().describe("결과 개수 (기본 5)"),
      },
      annotations: { title: "NUCODE 문서 검색", ...READ_ONLY },
    },
    async ({ query, category, limit }) => {
      const hits = findDocs(query, { category, limit: limit ?? 5 });
      const out: string[] = [];
      if (!hits.length) {
        out.push(`⚠️ '${query}'에 맞는 문서를 찾지 못했어요${category ? ` (범위: ${category})` : ""}.`);
        out.push("💡 더 짧은 핵심 단어(예: '충전', 'I2C', 'BLE')로 다시 검색하거나 category를 빼 보세요.");
      } else {
        out.push(`## '${query}' 검색 결과 ${hits.length}건`);
        hits.forEach((h, i) => {
          const body = h.excerpt.replace(/\n…\(생략: 전체는 리소스로 읽기\)$/, "").replace(/^#{1,4}\s+.+\n?/, "");
          const src = sourceUrl(h.id);
          out.push(`### ${i + 1}. ${h.title}${h.heading && h.heading !== h.title ? ` › ${h.heading}` : ""}\n문서 \`${h.id}\` · 리소스 \`${docUri(h.id)}\`${src ? ` · 원문 ${src}` : ""}\n\n${brief(body, i === 0 ? 900 : 500)}`);
        });
        out.push("💡 더 읽으려면 read_doc(id) 또는 위 리소스 URI를 읽으세요. 답할 때 출처 문서 이름을 함께 말해 주세요.");
      }
      try {
        const s = searchSensors(query, 3).filter((x) => x.score >= 30);
        if (s.length) out.push(`🔎 관련 센서: ${s.map((x) => `${x.entry.name}(\`${x.entry.id}\`)`).join(", ")} → sensor_guide로 자세히`);
      } catch {
        /* 카탈로그 없음 */
      }
      return text(clip(out.join("\n\n"), 6000));
    },
  );

  server.registerTool(
    "read_doc",
    {
      title: "문서 읽기",
      description:
        "search_docs가 알려 준 문서 ID(예: board/power.md, wiki/nu40dk.md)의 내용을 읽습니다. 리소스(nu40://docs/...)를 직접 읽을 수 없는 AI 도구에서 사용하세요. section을 주면 그 제목의 부분만 돌려줍니다.",
      inputSchema: {
        id: z.string().min(1).describe("문서 ID (knowledge 폴더 기준 상대 경로, 예: board/power.md)"),
        section: z.string().optional().describe("읽을 제목(heading) 일부. 생략 시 문서 앞부분"),
      },
      annotations: { title: "문서 읽기", ...READ_ONLY },
    },
    async ({ id, section }) => {
      const clean = id.replace(/^nu40:\/\/docs\//, "").replace(/\\/g, "/").replace(/^\/+/, "");
      if (clean.split("/").includes("..")) return fail("⛔ 상위 폴더(..)는 읽을 수 없어요.");
      const tryIds = clean.endsWith(".md") ? [clean] : [clean + ".md", clean];
      let md: string | undefined;
      let used = clean;
      for (const t of tryIds) {
        md = readKnowledge(t);
        if (md !== undefined) {
          used = t;
          break;
        }
      }
      if (md === undefined) {
        const sug = listDocsSafe()
          .filter((d) => d.id.toLowerCase().includes(path.basename(clean, ".md").toLowerCase()))
          .slice(0, 5)
          .map((d) => d.id);
        return fail(`⚠️ 문서 '${clean}'을 찾지 못했어요.${sug.length ? ` 혹시: ${sug.join(", ")}` : " search_docs로 먼저 찾아보세요."}`);
      }
      let body = md;
      if (section) {
        const s = section.toLowerCase();
        const parts = md.split(/^(?=#{1,4}\s)/m).filter((p) => (p.match(/^#{1,4}\s+(.+)$/m)?.[1] ?? "").toLowerCase().includes(s));
        body = parts.length ? parts.join("\n") : `⚠️ '${section}' 제목을 찾지 못해 문서 앞부분을 보여 줘요.\n\n${md}`;
      }
      return text(`📄 \`${used}\` (리소스 \`${docUri(used)}\`)\n\n${clip(body, 6000)}`);
    },
  );

  server.registerTool(
    "troubleshoot",
    {
      title: "오류 해결 도우미",
      description:
        "컴파일·업로드·시리얼 오류 메시지(또는 '보드가 안 잡혀요' 같은 증상)를 넣으면 NU40DK 문제 해결 문서에서 맞는 항목을 찾아 증상·원인·해결을 학생 눈높이로 돌려줍니다. 오류가 나면 코드를 고치기 전에 먼저 호출하세요.",
      inputSchema: {
        error_text: z.string().min(1).describe("오류 메시지 원문 또는 증상 설명 (길면 핵심 부분만)"),
      },
      annotations: { title: "오류 해결 도우미", ...READ_ONLY },
    },
    async ({ error_text }) => {
      const entries = loadTroubleshooting();
      const matches = matchTroubleshooting(error_text, entries).slice(0, 3);
      const out: string[] = [];
      if (matches.length) {
        out.push(`## 이런 문제로 보여요 (${matches.length}건)`);
        for (const m of matches) {
          const f = m.entry.fields;
          const lines = [`### ${m.entry.title}`];
          if (f["증상"]) lines.push(`- **증상**: ${f["증상"]}`);
          if (f["원인"]) lines.push(`- **원인**: ${f["원인"]}`);
          if (f["해결"]) lines.push(`- **해결**:\n${f["해결"].split("\n").map((l) => "  " + l).join("\n")}`);
          if (f["확인"]) lines.push(`- **확인**: ${f["확인"]}`);
          if (!f["원인"] && !f["해결"]) lines.push(clip(m.entry.body, 800));
          lines.push(`<sub>근거: \`${m.entry.source}\` · 일치: \`${clip(m.matched[0], 60)}\`</sub>`);
          out.push(clip(lines.join("\n"), 1500));
        }
      } else {
        // 제목 키워드로 한 번 더 (증상만 말한 경우)
        const toks = tokenize(stripParticles(error_text));
        const byTitle = entries
          .map((e) => ({ e, s: toks.filter((t) => e.title.toLowerCase().includes(t) || (e.fields["증상"] ?? "").toLowerCase().includes(t)).length }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, 2);
        const builtin = BUILTIN_TROUBLE.filter((b) => b.re.test(error_text)).slice(0, 2);
        if (byTitle.length) {
          out.push("## 비슷한 문제 항목");
          for (const { e } of byTitle) {
            out.push(clip([`### ${e.title}`, e.fields["원인"] ? `- **원인**: ${e.fields["원인"]}` : "", e.fields["해결"] ? `- **해결**: ${e.fields["해결"]}` : clip(e.body, 600), `<sub>근거: \`${e.source}\`</sub>`].filter(Boolean).join("\n"), 1200));
          }
        }
        if (builtin.length) {
          out.push("## 일반적인 원인 (기본 규칙)");
          for (const b of builtin) out.push(`### ${b.title}\n- **원인**: ${b.원인}\n- **해결**: ${b.해결}`);
        }
        const docs = findDocs(error_text.slice(0, 200), { limit: 3 });
        if (docs.length) out.push("## 관련 문서", docs.map((d) => `- ${d.title} › ${d.heading} — \`${docUri(d.id)}\``).join("\n"));
        if (!out.length) {
          out.push(
            "⚠️ 문제 해결 문서에서 딱 맞는 항목을 찾지 못했어요.",
            "확인 순서:\n1. 오류 메시지의 **첫 번째 error 줄**(줄 번호 포함)을 찾아 그 줄부터 고치기\n2. 보드 설정이 `nucode:nrf52:nu40dk` 인지 확인\n3. 업로드 문제면 USB 케이블(데이터용)·포트(list_boards)·RESET 두 번 누르기(부트로더)\n4. 라이브러리 문제면 nu40://libraries 의 허용 목록 확인",
          );
        }
      }
      if (entries.length === 0) out.push("💡 (문제 해결 문서 knowledge/troubleshooting.md가 아직 없어 기본 규칙으로 답했어요.)");
      out.push("💡 학생에게는 원인 1문장 + 고칠 곳 1곳씩 차례로 설명하고, 고친 뒤 다시 compile 하세요.");
      return text(clip(out.join("\n\n"), 5000));
    },
  );
}
