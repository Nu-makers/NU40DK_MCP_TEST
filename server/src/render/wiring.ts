/**
 * 배선도 렌더러: WiringPlan → SVG (+ 배선 순서 표, 경고).
 *
 * 그림 규칙
 *  - 보드는 가운데, 모듈은 연결된 헤더 핀에 가까운 쪽(왼쪽/오른쪽, Qwiic이면 아래)에 둔다.
 *  - 선은 헤더 바깥에서 수평으로 들어오고(보드 몸체를 가로지르지 않음), 직각으로 꺾인다(모서리는 둥글게).
 *  - 선마다 단계 번호(①②…)를 양 끝에 붙인다. 보드 쪽에는 핀 이름 라벨, 모듈 쪽에는 모듈 핀 이름.
 *  - 선 색: 전원=빨강, GND=검정, SDA=파랑, SCL=노랑(Qwiic 케이블 색), 나머지 신호는 서로 다른 색. color 지정 시 그 색.
 *  - 레인(세로 통로) 순서는 교차 수가 최소가 되도록 국소 탐색으로 정한다.
 *
 * 보드 핀 표기: 숫자(Arduino 번호) 또는 이름("3V3","GND","P0.26","A0","SDA").
 * Qwiic 커넥터로 꽂을 때는 "QWIIC_SDA", "QWIIC_SCL", "QWIIC_3V3", "QWIIC_GND" (또는 "QWIIC1"~"QWIIC4").
 */
import type { BoardPin, PinmapFile, WiringPlan } from "../core/types.js";
import {
  boardGeometry,
  drawBoardBody,
  ellipsize,
  esc,
  f1,
  infoIcon,
  keyAlias,
  noEntryIcon,
  onboardShort,
  pinByHeaderName,
  svgDoc,
  svgText,
  textWidth,
  warnIcon,
  wrapText,
  type BoardGeom,
  type HeaderKind,
  type Spot,
} from "./board.js";

/* ------------------------------------------------------------------ */
/* 공개 타입                                                           */
/* ------------------------------------------------------------------ */

export interface WireStep {
  step: number;
  moduleId: string;
  moduleLabel: string;
  modulePin: string;
  boardPin: string; // "P1.10"
  boardLabel: string; // "P1.10 (SDA)"
  arduino: number | null;
  position: string; // "오른쪽 헤더 위에서 24번째"
  color: string;
  colorName: string;
  viaQwiic: boolean;
  note?: string;
  /** 실제로 꽂는 헤더 위치 (공식 보드 그림 표시용). GND처럼 여러 곳인 핀은 자동으로 고른 곳 */
  spot?: { kind: HeaderKind; index: number };
}

export interface WiringWarning {
  level: "error" | "warn" | "info";
  text: string;
}

export interface UnknownRef {
  module: string;
  module_pin: string;
  board_pin: string | number;
}

/** 카탈로그에서 가져온 모듈 정보 (render_wiring 도구가 넘김) */
export interface ModuleProfile {
  /** 모듈 핀 → 카탈로그 역할 (vcc, gnd, sda, scl, analog, other, nc, signal …) */
  roles?: Record<string, string>;
  i2cAddresses?: string[];
  addressSelect?: { pin: string; high: string; low: string; default: string; alt?: string };
  /** Qwiic 전원이 들어가는 모듈 핀 (예: NU-IMU '3.3V') */
  qwiicPowerPin?: string;
}
export type ModuleLookup = (m: WiringPlan["modules"][number]) => ModuleProfile | undefined;

/** 배선 검사에 쓰는 핀 역할 */
export type PinKind = "power" | "gnd" | "sda" | "scl" | "analog" | "signal" | "other" | "nc";
export interface ResolvedRole {
  kind: PinKind;
  /** 어디서 정했나: 계획(roles) / 카탈로그 / 핀 이름 추측 */
  source: "plan" | "catalog" | "name";
  /** 이름만으로는 확실하지 않음 (예: 'G' = GND? 초록?) */
  ambiguous?: boolean;
}

export interface I2cDevice {
  label: string;
  address?: string;
  /** 주소를 정한 근거 (예: 'SDO → 3V3', '카탈로그 기본값', '보드 장치') */
  how: string;
  onboard?: boolean;
}

export interface WiringResult {
  /** 그림만 (HTML 삽입용, 제목·표 제외) */
  diagramSvg: string;
  diagramWidth: number;
  diagramHeight: number;
  /** 제목 + 그림 + 범례 + 배선 순서 표 + 경고 (SVG/PNG 파일용) */
  fullSvg: string;
  width: number;
  height: number;
  steps: WireStep[];
  warnings: WiringWarning[];
  /** I2C 버스에 있는 장치와 주소 (보드 장치 포함) */
  i2c: I2cDevice[];
}

/* ------------------------------------------------------------------ */
/* 색                                                                  */
/* ------------------------------------------------------------------ */

const POWER_COLOR = "#dc2626";
const GND_COLOR = "#111827";
const SDA_COLOR = "#2563eb";
const SCL_COLOR = "#eab308";
const SIGNAL_PALETTE: [string, string][] = [
  ["#16a34a", "초록"],
  ["#ea580c", "주황"],
  ["#9333ea", "보라"],
  ["#0891b2", "청록"],
  ["#db2777", "분홍"],
  ["#a16207", "황토"],
  ["#65a30d", "연두"],
  ["#4f46e5", "남색"],
  ["#0d9488", "옥색"],
  ["#be123c", "자주"],
];
const MODULE_COLORS = ["#0f766e", "#7c3aed", "#b45309", "#be185d", "#1d4ed8", "#4d7c0f", "#9f1239", "#0369a1"];

const NAMED_COLORS: Record<string, [string, string]> = {
  red: [POWER_COLOR, "빨강"],
  빨강: [POWER_COLOR, "빨강"],
  빨간색: [POWER_COLOR, "빨강"],
  black: [GND_COLOR, "검정"],
  검정: [GND_COLOR, "검정"],
  검은색: [GND_COLOR, "검정"],
  검정색: [GND_COLOR, "검정"],
  blue: [SDA_COLOR, "파랑"],
  파랑: [SDA_COLOR, "파랑"],
  파란색: [SDA_COLOR, "파랑"],
  yellow: [SCL_COLOR, "노랑"],
  노랑: [SCL_COLOR, "노랑"],
  노란색: [SCL_COLOR, "노랑"],
  green: ["#16a34a", "초록"],
  초록: ["#16a34a", "초록"],
  초록색: ["#16a34a", "초록"],
  orange: ["#ea580c", "주황"],
  주황: ["#ea580c", "주황"],
  주황색: ["#ea580c", "주황"],
  purple: ["#9333ea", "보라"],
  보라: ["#9333ea", "보라"],
  보라색: ["#9333ea", "보라"],
  white: ["#f8fafc", "흰색"],
  흰색: ["#f8fafc", "흰색"],
  하양: ["#f8fafc", "흰색"],
  gray: ["#6b7280", "회색"],
  grey: ["#6b7280", "회색"],
  회색: ["#6b7280", "회색"],
  brown: ["#92400e", "갈색"],
  갈색: ["#92400e", "갈색"],
  pink: ["#db2777", "분홍"],
  분홍: ["#db2777", "분홍"],
  cyan: ["#0891b2", "청록"],
  청록: ["#0891b2", "청록"],
  하늘: ["#0ea5e9", "하늘"],
  하늘색: ["#0ea5e9", "하늘"],
};

function sanitizeColor(c: string | undefined): [string, string] | undefined {
  if (!c) return undefined;
  const t = c.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)) return [t, t];
  return NAMED_COLORS[t.toLowerCase()] ?? NAMED_COLORS[t];
}

function isLight(hex: string): boolean {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  let h = m[1];
  if (h.length === 3) h = h.replace(/(.)/g, "$1$1");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 165;
}

/* ------------------------------------------------------------------ */
/* 모듈 핀 이름 판별                                                   */
/* ------------------------------------------------------------------ */

const T = (s: string) => s.trim().toUpperCase().replace(/[\s_]+/g, "");
const isGroundName = (s: string) => /^(GND|G|VSS|0V|-|GROUND|COM-|V-)$/.test(T(s)) || /GND/.test(T(s));
const isPowerName = (s: string) =>
  /^(VCC|VDD|V\+|\+|5V|\+5V|3V3|3\.3V|\+3\.3V|3V|VIN|PWR|POWER|V|VBUS|VBAT|VS|VCC5V|VCC3V3)$/.test(T(s)) || /^(VCC|VDD)/.test(T(s));
/** 보드 → 모듈 방향 신호 (모듈 입력) */
const isBoardToModule = (s: string) => /^(TRIG|TRIGGER|PWM|SERVO|IN\d*|EN[AB]?|CTRL|RX|RXD|DI|DIN|SDI|MOSI|SCK|SCLK|CLK|CS|SS|CE|DC|RS|RST|RES|RESET|LAT|LATCH|STB|STEP|DIR)$/.test(T(s));
const isAnalogName = (s: string) => /^(A|AO|A0|AOUT|ANALOG|AIN|ANA|OUTA|AN|AOUT0)$/.test(T(s)) || /ANALOG|아날로그/.test(T(s));

/** 카탈로그·계획의 역할 이름 → 검사용 역할 */
function kindOf(role: string | undefined): PinKind | undefined {
  if (!role) return undefined;
  const r = role.trim().toLowerCase();
  if (r === "vcc" || r === "power" || r === "vin") return "power";
  if (r === "gnd" || r === "ground") return "gnd";
  if (r === "sda" || r === "scl" || r === "analog" || r === "other" || r === "nc") return r;
  return "signal";
}

/** 모듈 핀 역할: ① 계획의 roles ② 카탈로그 ③ 핀 이름 추측 (짧은 이름은 '확실하지 않음' 표시) */
export function resolveModulePinRole(pinName: string, modulePins: string[], planRoles?: Record<string, string>, profile?: ModuleProfile): ResolvedRole {
  const find = (map?: Record<string, string>) => {
    if (!map) return undefined;
    const k = Object.keys(map).find((x) => T(x) === T(pinName));
    return k === undefined ? undefined : kindOf(map[k]);
  };
  const fromPlan = find(planRoles);
  if (fromPlan) return { kind: fromPlan, source: "plan" };
  if (profile?.qwiicPowerPin && T(profile.qwiicPowerPin) === T(pinName) && !find(profile.roles)?.match(/power|gnd/)) {
    // Qwiic 전원(3.3V)이 들어가는 핀: 카탈로그에선 '헤더로는 연결 안 함'이지만 Qwiic으로는 전원
    return { kind: "power", source: "catalog" };
  }
  const fromCat = find(profile?.roles);
  if (fromCat) return { kind: fromCat, source: "catalog" };
  const n = T(pinName);
  const has = (x: string) => modulePins.some((p) => T(p) === x);
  if (n === "G") {
    // R·G·B가 함께 있으면 'G'는 초록 LED 신호 (RGB LED 모듈)
    if (has("R") && has("B")) return { kind: "signal", source: "name" };
    return { kind: "gnd", source: "name", ambiguous: true };
  }
  if (/^(SDA|SDI2C)$/.test(n)) return { kind: "sda", source: "name" };
  if (/^(SCL|SCLI2C)$/.test(n)) return { kind: "scl", source: "name" };
  if (isGroundName(pinName)) return { kind: "gnd", source: "name" };
  if (isPowerName(pinName)) return { kind: "power", source: "name", ambiguous: n === "V" };
  if (isAnalogName(pinName)) return { kind: "analog", source: "name" };
  return { kind: "signal", source: "name" };
}

/* ------------------------------------------------------------------ */
/* 연결 해석                                                           */
/* ------------------------------------------------------------------ */

interface ModuleInfo {
  id: string;
  label: string;
  pins: string[];
  color: string;
  planRoles?: Record<string, string>;
  profile?: ModuleProfile;
  /** 계획에 적은 실제 I2C 주소 (예: SB1 납땜) */
  i2cAddress?: string;
  side: Frame;
  // 배치 결과 (y)
  top: number;
  w: number;
  h: number;
  desired: number;
}

/** 선이 들어오는 쪽: 왼쪽 헤더 / 오른쪽 헤더 */
type Frame = "left" | "right";

/** 선이 보드에서 출발하는 점 (헤더 핀, 또는 Qwiic 케이블 출구) */
interface Anchor {
  key: string;
  frame: Frame;
  /** 헤더 방향 좌표 (y) */
  u: number;
  /** 선이 시작하는 바깥쪽 거리 (헤더 핀은 0, Qwiic 케이블은 보드 가장자리) */
  startV: number;
  qwiic: boolean;
}

interface Wire {
  step: number;
  mod: ModuleInfo;
  pinIdx: number;
  modulePin: string;
  pin: BoardPin;
  viaQwiic: boolean;
  qwiicIndex?: number;
  role: "power" | "gnd" | "signal";
  color: string;
  colorName: string;
  note?: string;
  cands: Spot[];
  spot?: Spot;
  anchor?: Anchor;
  // 라우팅
  uB: number;
  uM: number;
  straight: boolean;
  pts: [number, number][];
}

const QWIIC_RE = /^\s*qwiic[\s_:.\-]*(.*)$/i;

export interface ResolveFn {
  (ref: string | number): BoardPin | undefined;
}

/** 보드 핀 참조 해석 (Qwiic 표기 포함). 실패하면 undefined */
export function resolveBoardRef(pm: PinmapFile, resolve: ResolveFn, ref: string | number): { pin: BoardPin; qwiicIndex?: number } | undefined {
  if (typeof ref === "string") {
    const m = QWIIC_RE.exec(ref);
    if (m) {
      const qh = (pm.headers ?? []).find((h) => /qwiic/i.test(h.id) || /qwiic/i.test(h.label));
      if (!qh) return undefined;
      const rest = m[1].trim();
      if (/^\d+$/.test(rest)) {
        const i = Number(rest) - 1;
        if (i < 0 || i >= qh.pins.length) return undefined;
        const p = pinByHeaderName(pm, qh.pins[i]);
        return p ? { pin: p, qwiicIndex: i } : undefined;
      }
      if (!rest) return undefined;
      const p = resolve(rest);
      if (!p) return undefined;
      const i = qh.pins.findIndex((nm) => pinByHeaderName(pm, nm)?.name === p.name);
      return i >= 0 ? { pin: p, qwiicIndex: i } : undefined;
    }
  }
  const p = resolve(ref);
  return p ? { pin: p } : undefined;
}

/** 해석할 수 없는 보드 핀 참조 목록 (render_wiring 오류 처리용) */
export function findUnknownRefs(plan: WiringPlan, pm: PinmapFile, resolve: ResolveFn): UnknownRef[] {
  return plan.connections
    .filter((c) => !resolveBoardRef(pm, resolve, c.board_pin))
    .map((c) => ({ module: c.module, module_pin: c.module_pin, board_pin: c.board_pin }));
}

function pinNum(p: BoardPin): string {
  return p.arduino_pin !== null && p.arduino_pin !== undefined ? `${p.arduino_pin}번` : "";
}

function pinRef(p: BoardPin): string {
  const n = pinNum(p);
  return n ? `${p.name}(${n})` : p.name;
}

/* ------------------------------------------------------------------ */
/* 메인                                                                */
/* ------------------------------------------------------------------ */

/** 모든 배선도에 붙는 안내: 핀 순서는 제품마다 다르고, 이 그림·검사는 '계획'을 본 것 */
export const STATIC_NOTE = "모듈 핀 순서는 제품마다 달라요 — 그림 위치가 아니라 모듈에 인쇄된 이름을 보고 꽂으세요 · 이 검사는 계획만 본 것이라 실제 꽂은 선은 눈(사진)으로 확인하세요";

const EDGE = 24; // 핀 중심 → 보드 가장자리
const LANE_GAP = 15;
const ROW = 28;
const TITLE_H = 36;
const PAD_B = 10;
const MOD_GAP = 26;
const FRAMES: Frame[] = ["left", "right"];

export function renderWiring(plan: WiringPlan, pm: PinmapFile, resolve: ResolveFn, lookup?: ModuleLookup): WiringResult {
  const G = boardGeometry(pm);
  const warnings: WiringWarning[] = [];

  /* ---------- 모듈 정리 ---------- */
  const modules: ModuleInfo[] = [];
  const modById = new Map<string, ModuleInfo>();
  const newModule = (id: string, label: string, pins: string[], color: string | undefined): ModuleInfo => {
    const col = sanitizeColor(color)?.[0] ?? MODULE_COLORS[modules.length % MODULE_COLORS.length];
    const mi: ModuleInfo = { id, label: label || id, pins, color: col, side: "right", top: 0, w: 0, h: 0, desired: 0 };
    modules.push(mi);
    modById.set(id, mi);
    return mi;
  };
  for (const m of plan.modules) {
    const mi = newModule(m.id, m.label, [...m.pins], m.color);
    mi.planRoles = m.roles;
    mi.i2cAddress = m.i2c_address;
    try {
      mi.profile = lookup?.(m);
    } catch {
      mi.profile = undefined;
    }
  }
  for (const c of plan.connections) {
    if (!modById.has(c.module)) {
      newModule(c.module, c.module, [], undefined);
      warnings.push({ level: "warn", text: `연결에 쓰인 "${c.module}" 모듈이 modules 목록에 없어요. 그림에는 이름 그대로 표시했어요.` });
    }
    const mi = modById.get(c.module)!;
    if (!mi.pins.some((p) => T(p) === T(c.module_pin))) {
      mi.pins.push(c.module_pin);
      if (plan.modules.some((m) => m.id === c.module)) warnings.push({ level: "info", text: `${mi.label}의 핀 목록에 "${c.module_pin}" 핀이 없어서 맨 아래에 추가했어요.` });
    }
  }

  /* ---------- 연결 해석 + 단계 순서 (모듈 순서 → 모듈 핀 순서) ---------- */
  const raw: { c: WiringPlan["connections"][number]; mod: ModuleInfo; pinIdx: number; pin: BoardPin; qwiicIndex?: number }[] = [];
  for (const c of plan.connections) {
    const r = resolveBoardRef(pm, resolve, c.board_pin);
    if (!r) continue; // 도구에서 미리 걸러냄
    const mod = modById.get(c.module)!;
    raw.push({ c, mod, pinIdx: mod.pins.findIndex((p) => T(p) === T(c.module_pin)), pin: r.pin, qwiicIndex: r.qwiicIndex });
  }
  raw.sort((a, b) => modules.indexOf(a.mod) - modules.indexOf(b.mod) || a.pinIdx - b.pinIdx);

  let paletteIdx = 0;
  const wires: Wire[] = raw.map((r, i) => {
    const role: Wire["role"] = r.pin.functions.includes("GND") ? "gnd" : r.pin.functions.includes("POWER") ? "power" : "signal";
    const mp = r.c.module_pin.trim();
    let color: [string, string] | undefined = sanitizeColor(r.c.color);
    if (!color) {
      if (role === "power") color = [POWER_COLOR, "빨강"];
      else if (role === "gnd") color = [GND_COLOR, "검정"];
      else if (/^SDA$/i.test(mp) || (r.pin.functions.includes("I2C_SDA") && /^(SDA|DIN|SDI)$/i.test(mp))) color = [SDA_COLOR, "파랑"];
      else if (/^SCL$/i.test(mp) || (r.pin.functions.includes("I2C_SCL") && /^(SCK|CLK)$/i.test(mp))) color = [SCL_COLOR, "노랑"];
      else color = SIGNAL_PALETTE[paletteIdx++ % SIGNAL_PALETTE.length];
    }
    // 이 핀이 놓인 물리 위치 후보
    let cands: Spot[];
    if (r.qwiicIndex !== undefined) cands = G.spots.filter((s) => s.kind === "qwiic" && s.index === r.qwiicIndex);
    else {
      cands = G.spots.filter((s) => (s.kind === "left" || s.kind === "right") && s.pin?.name === r.pin.name);
      if (!cands.length) cands = G.spots.filter((s) => s.kind === "qwiic" && s.pin?.name === r.pin.name);
    }
    return {
      step: i + 1,
      mod: r.mod,
      pinIdx: r.pinIdx,
      modulePin: r.c.module_pin,
      pin: r.pin,
      viaQwiic: r.qwiicIndex !== undefined,
      qwiicIndex: r.qwiicIndex,
      role,
      color: color[0],
      colorName: color[1],
      note: r.c.note,
      cands,
      uB: 0,
      uM: 0,
      straight: false,
      pts: [],
    };
  });
  for (const w of wires) {
    if (!w.cands.length) warnings.push({ level: "warn", text: `[${w.step}] ${pinRef(w.pin)} 핀은 보드 헤더에서 찾을 수 없어 그림에 선을 그리지 못했어요.` });
  }
  const placeable = wires.filter((w) => w.cands.length > 0);
  const qw = placeable.filter((w) => w.viaQwiic);
  if (qw.length) {
    warnings.push({
      level: "info",
      text: `${qw.map((w) => w.step).join(", ")}번은 Qwiic 케이블 하나를 보드의 Qwiic 커넥터에 꽂으면 한 번에 연결돼요 (케이블 색: 검정=GND, 빨강=3V3, 파랑=SDA, 노랑=SCL).`,
    });
  }

  /* ---------- 출발점(앵커) ---------- */
  const qwiicPort: Anchor | undefined = G.qwiic ? { key: "qwiic-port", frame: "right", u: G.qwiic.portY, startV: EDGE + 6, qwiic: true } : undefined;
  const anchorCache = new Map<string, Anchor>();
  const anchorOf = (s: Spot): Anchor => {
    if (s.kind === "qwiic" && qwiicPort) return qwiicPort;
    let a = anchorCache.get(s.key);
    if (!a) {
      a = { key: s.key, frame: s.kind === "left" ? "left" : "right", u: s.y, startV: 0, qwiic: false };
      anchorCache.set(s.key, a);
    }
    return a;
  };

  /* ---------- 모듈 쪽 결정 ---------- */
  for (const m of modules) {
    const score: Record<Frame, number> = { left: 0, right: 0 };
    for (const w of placeable) {
      if (w.mod !== m) continue;
      const frames = new Set(w.cands.map((s) => anchorOf(s).frame));
      if (frames.size !== 1) continue;
      score[[...frames][0]] += w.role === "signal" ? 3 : 1;
    }
    m.side = score.left > score.right ? "left" : "right";
  }

  /* ---------- 모듈 크기 ---------- */
  const destText = (w: Wire): string => {
    const p = w.pin;
    if (w.viaQwiic) return `Qwiic ${p.functions.includes("GND") || p.functions.includes("POWER") ? p.name : keyAlias(pm, p) ?? p.name}`;
    if (p.arduino_pin === null || p.arduino_pin === undefined) return `보드 ${p.name}`;
    return `보드 ${p.name} · ${p.arduino_pin}`;
  };
  const wiresOf = (m: ModuleInfo) => placeable.filter((w) => w.mod === m);
  const allWiresOf = (m: ModuleInfo) => wires.filter((w) => w.mod === m);
  for (const m of modules) {
    const mw = allWiresOf(m);
    const nameW = Math.max(30, ...m.pins.map((p) => textWidth(p, 14, true)));
    const destW = Math.max(
      60,
      ...m.pins.map((_p, j) => {
        const ws = mw.filter((w) => w.pinIdx === j);
        return ws.length ? textWidth(ws.map(destText).join(", "), 12) : textWidth("연결 안 함", 12);
      }),
    );
    const titleW = textWidth(m.label, 15, true) + 30;
    m.w = Math.max(16 + nameW + 14 + destW + 14, titleW, 160);
    m.h = TITLE_H + Math.max(1, m.pins.length) * ROW + PAD_B;
  }
  const rowOffset = (j: number) => TITLE_H + j * ROW + ROW / 2;

  /* ---------- 배치 (위치 선택 ↔ 모듈 배치 반복) ---------- */
  const chooseSpots = (first: boolean) => {
    const used = new Map<string, number>();
    for (const w of placeable) if (w.cands.length === 1) w.spot = w.cands[0];
    for (const w of placeable) if (w.spot && w.cands.length === 1) used.set(w.spot.key, (used.get(w.spot.key) ?? 0) + 1);
    for (const w of placeable) {
      if (w.cands.length === 1) continue;
      const m = w.mod;
      const same = w.cands.filter((s) => anchorOf(s).frame === m.side);
      const pool = same.length ? same : w.cands;
      const target = first ? G.firstY + (G.lastY - G.firstY) / 2 : m.top + rowOffset(Math.max(0, w.pinIdx));
      let best = pool[0];
      let bestCost = Infinity;
      for (const s of pool) {
        // 점퍼선은 핀 하나에 하나만 꽂을 수 있으므로 비어 있는 같은 이름의 핀(GND 등)을 강하게 선호
        const cost = Math.abs(anchorOf(s).u - target) + (used.get(s.key) ?? 0) * G.pitch * 40;
        if (cost < bestCost) {
          bestCost = cost;
          best = s;
        }
      }
      w.spot = best;
      used.set(best.key, (used.get(best.key) ?? 0) + 1);
    }
    for (const w of placeable) w.anchor = anchorOf(w.spot!);
  };
  const placeModules = (useAll: boolean) => {
    for (const fr of FRAMES) {
      const ms = modules.filter((m) => m.side === fr);
      for (const m of ms) {
        // 신호선이 곧게 가도록 신호선 기준으로 맞추고, 신호선이 없을 때만 전원·GND 기준
        const collect = (signalOnly: boolean) => {
          const diffs: number[] = [];
          for (const w of wiresOf(m)) {
            if (w.pinIdx < 0 || (signalOnly && w.role !== "signal")) continue;
            const s = useAll ? w.spot : w.cands.length === 1 ? w.cands[0] : undefined;
            if (!s) continue;
            const a = anchorOf(s);
            if (a.frame !== fr) continue;
            diffs.push(a.u - rowOffset(w.pinIdx));
          }
          return diffs;
        };
        let diffs = collect(true);
        if (!diffs.length) diffs = collect(false);
        diffs.sort((a, b) => a - b);
        m.desired = diffs.length ? diffs[Math.floor((diffs.length - 1) / 2)] : G.firstY + 4 * G.pitch;
      }
      // 겹침 없이 1차원 배치 (군집 평균 → 최소 이동)
      const sorted = [...ms].sort((a, b) => a.desired - b.desired);
      type Cl = { items: ModuleInfo[]; pos: number; len: number };
      const clusters: Cl[] = [];
      for (const m of sorted) {
        let cl: Cl = { items: [m], pos: m.desired, len: m.h };
        while (clusters.length) {
          const prev = clusters[clusters.length - 1];
          if (prev.pos + prev.len + MOD_GAP <= cl.pos) break;
          clusters.pop();
          const items = [...prev.items, ...cl.items];
          let off = 0;
          let s = 0;
          for (const it of items) {
            s += it.desired - off;
            off += it.h + MOD_GAP;
          }
          cl = { items, pos: s / items.length, len: off - MOD_GAP };
        }
        clusters.push(cl);
      }
      for (const cl of clusters) {
        let p = cl.pos;
        for (const it of cl.items) {
          it.top = p;
          p += it.h + MOD_GAP;
        }
      }
      // 헤더 격자에 맞추기 (곧은 선이 나오도록), 겹치면 아래로
      const base = G.firstY - TITLE_H - ROW / 2;
      let minTop = -Infinity;
      for (const m of [...ms].sort((a, b) => a.top - b.top)) {
        let t = base + Math.round((m.top - base) / G.pitch) * G.pitch;
        while (t < minTop) t += G.pitch;
        m.top = t;
        minTop = t + m.h + MOD_GAP;
      }
    }
  };
  chooseSpots(true);
  placeModules(false);
  for (let k = 0; k < 2; k++) {
    chooseSpots(false);
    placeModules(true);
  }
  chooseSpots(false);

  /* ---------- 라우팅 준비 ---------- */
  for (const w of placeable) {
    w.uB = w.anchor!.u;
    w.uM = w.mod.top + rowOffset(Math.max(0, w.pinIdx));
  }
  const anchorWires = new Map<string, Wire[]>();
  for (const w of placeable) {
    const k = w.anchor!.key;
    if (!anchorWires.has(k)) anchorWires.set(k, []);
    anchorWires.get(k)!.push(w);
  }
  for (const w of placeable) w.straight = w.mod.side === w.anchor!.frame && Math.abs(w.uB - w.uM) < 0.5 && anchorWires.get(w.anchor!.key)!.length === 1;

  // 보드 쪽 라벨(필) 폭
  const pillText = (ws: Wire[]) => {
    if (ws[0].anchor!.qwiic) return "Qwiic 케이블";
    const p = ws[0].pin;
    return p.arduino_pin === null || p.arduino_pin === undefined ? p.name : `${p.name} · ${p.arduino_pin}`;
  };
  const pillW = (ws: Wire[]) => 10 + ws.length * 21 + 4 + textWidth(pillText(ws), 13, true) + 10;
  const pillX0 = (a: Anchor) => a.startV + EDGE + 12 - (a.qwiic ? EDGE - 4 : 0);
  const laneBase: Record<Frame, number> = { left: 0, right: 0 };
  for (const ws of anchorWires.values()) {
    const a = ws[0].anchor!;
    laneBase[a.frame] = Math.max(laneBase[a.frame], pillX0(a) + pillW(ws) + 18);
  }
  for (const fr of FRAMES) laneBase[fr] = Math.max(laneBase[fr], EDGE + 40);

  // 레인 목록 (세로 통로)
  const lanes: Record<Frame, Wire[]> = { left: [], right: [] };
  for (const w of placeable) {
    if (w.straight) continue;
    lanes[w.anchor!.frame].push(w);
    if (w.mod.side !== w.anchor!.frame) lanes[w.mod.side].push(w);
  }
  for (const fr of FRAMES) lanes[fr].sort((a, b) => Math.abs(a.uM - a.uB) - Math.abs(b.uM - b.uB));
  const laneV = (fr: Frame, w: Wire) => laneBase[fr] + lanes[fr].indexOf(w) * LANE_GAP;
  const moduleV: Record<Frame, number> = { left: 0, right: 0 };
  for (const fr of FRAMES) moduleV[fr] = laneBase[fr] + Math.max(0, lanes[fr].length - 1) * LANE_GAP + (lanes[fr].length ? 46 : 30);

  const P = (fr: Frame, u: number, v: number): [number, number] => (fr === "right" ? [G.rightX + v, u] : [G.leftX - v, u]);
  const usbTop = G.usb.y;

  const routeAll = () => {
    // 같은 출발점의 선 여러 개: 위로 가는 선은 위쪽, 아래로 가는 선은 아래쪽으로 살짝 벌림
    const offs = new Map<Wire, number>();
    for (const ws of anchorWires.values()) {
      if (ws.length === 1) {
        offs.set(ws[0], 0);
        continue;
      }
      const key = (w: Wire) => {
        const lv = w.straight ? 0 : laneV(w.anchor!.frame, w);
        const tgt = w.mod.side === w.anchor!.frame ? w.uM : -1e6;
        const dir = Math.sign(tgt - w.uB);
        return dir < 0 ? lv : dir === 0 ? 5000 : 10000 + (100000 - lv);
      };
      const sorted = [...ws].sort((a, b) => key(a) - key(b));
      sorted.forEach((w, k) => offs.set(w, (k - (sorted.length - 1) / 2) * 5));
    }
    // 반대쪽 헤더로 가는 선은 보드 위(USB 위쪽)로 돌아간다
    const tops = placeable.filter((w) => !w.straight && w.mod.side !== w.anchor!.frame);
    tops.sort((a, b) => laneV(a.anchor!.frame, a) + laneV(a.mod.side, a) - (laneV(b.anchor!.frame, b) + laneV(b.mod.side, b)));
    const chanY = new Map<Wire, number>();
    tops.forEach((w, k) => chanY.set(w, usbTop - 24 - k * LANE_GAP));

    for (const w of placeable) {
      const a = w.anchor!;
      const Tf = a.frame;
      const Sf = w.mod.side;
      const uBo = w.uB + (offs.get(w) ?? 0);
      if (w.straight) {
        w.pts = [P(Tf, w.uB, a.startV), P(Sf, w.uM, moduleV[Sf])];
        continue;
      }
      const vT = laneV(Tf, w);
      if (Sf === Tf) {
        w.pts = [P(Tf, uBo, a.startV), P(Tf, uBo, vT), P(Tf, w.uM, vT), P(Tf, w.uM, moduleV[Tf])];
      } else {
        const yc = chanY.get(w)!;
        const vS = laneV(Sf, w);
        w.pts = [P(Tf, uBo, a.startV), P(Tf, uBo, vT), P(Tf, yc, vT), P(Sf, yc, vS), P(Sf, w.uM, vS), P(Sf, w.uM, moduleV[Sf])];
      }
    }
  };

  const boxOf = (m: ModuleInfo) =>
    m.side === "right" ? { x: G.rightX + moduleV.right, y: m.top, w: m.w, h: m.h } : { x: G.leftX - moduleV.left - m.w, y: m.top, w: m.w, h: m.h };

  /* ---------- 교차 최소화 (레인 순서 국소 탐색) ---------- */
  type Seg = { x1: number; y1: number; x2: number; y2: number; h: boolean };
  const segsOf = (pts: [number, number][]): Seg[] => {
    const out: Seg[] = [];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      if (Math.abs(ax - bx) < 0.01 && Math.abs(ay - by) < 0.01) continue;
      out.push({ x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by), h: Math.abs(ay - by) < 0.01 });
    }
    return out;
  };
  const ovl = (a1: number, a2: number, b1: number, b2: number) => Math.min(a2, b2) - Math.max(a1, b1);
  const pairCost = (A: Seg[], B: Seg[]) => {
    let c = 0;
    for (const a of A)
      for (const b of B) {
        if (a.h && !b.h) c += b.x1 > a.x1 + 0.5 && b.x1 < a.x2 - 0.5 && a.y1 > b.y1 + 0.5 && a.y1 < b.y2 - 0.5 ? 1 : 0;
        else if (!a.h && b.h) c += a.x1 > b.x1 + 0.5 && a.x1 < b.x2 - 0.5 && b.y1 > a.y1 + 0.5 && b.y1 < a.y2 - 0.5 ? 1 : 0;
        else if (a.h && b.h) {
          if (Math.abs(a.y1 - b.y1) < 3) {
            const o = ovl(a.x1, a.x2, b.x1, b.x2);
            // 겹침은 큰 벌점, 끝과 끝이 일직선으로 가까우면(한 선처럼 보임) 작은 벌점
            c += o > 2 ? 6 : o > -36 ? 1.5 : 0;
          }
        } else if (Math.abs(a.x1 - b.x1) < 3) {
          const o = ovl(a.y1, a.y2, b.y1, b.y2);
          c += o > 2 ? 6 : o > -36 ? 1.5 : 0;
        }
      }
    return c;
  };
  const boxHit = (S: Seg[], bx: { x: number; y: number; w: number; h: number }) => {
    let c = 0;
    for (const s of S) if (s.x2 > bx.x + 1 && s.x1 < bx.x + bx.w - 1 && s.y2 > bx.y + 1 && s.y1 < bx.y + bx.h - 1) c++;
    return c;
  };
  const totalCost = () => {
    routeAll();
    const segs = placeable.map((w) => segsOf(w.pts));
    let c = 0;
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) c += pairCost(segs[i], segs[j]);
      for (const m of modules) if (m !== placeable[i].mod) c += boxHit(segs[i], boxOf(m)) * 20;
      c += boxHit(segs[i].slice(1), { x: 0, y: 0, w: G.w, h: G.h }) * 20;
    }
    return c;
  };
  let best = totalCost();
  for (let iter = 0; iter < 8 && best > 0; iter++) {
    let improved = false;
    for (const fr of FRAMES) {
      const arr = lanes[fr];
      for (let i = 0; i < arr.length; i++)
        for (let j = i + 1; j < arr.length; j++) {
          [arr[i], arr[j]] = [arr[j], arr[i]];
          const c = totalCost();
          if (c < best) {
            best = c;
            improved = true;
          } else [arr[i], arr[j]] = [arr[j], arr[i]];
        }
    }
    if (!improved) break;
  }
  routeAll();

  /* ---------- 경고 ---------- */
  warnings.push(...computeWarnings(pm, wires, G, modules));
  const i2c = i2cCheck(pm, wires, modules, warnings);
  const rank = { error: 0, warn: 1, info: 2 } as const;
  warnings.sort((a, b) => rank[a.level] - rank[b.level]);

  /* ---------- 그리기 ---------- */
  const bb = { x0: 0, y0: G.usb.y, x1: G.w, y1: G.h };
  const grow = (x: number, y: number) => {
    bb.x0 = Math.min(bb.x0, x);
    bb.y0 = Math.min(bb.y0, y);
    bb.x1 = Math.max(bb.x1, x);
    bb.y1 = Math.max(bb.y1, y);
  };
  const parts: string[] = [];
  const connected = new Map<string, string[]>();
  for (const w of placeable) {
    const k = w.spot!.key;
    if (!connected.has(k)) connected.set(k, []);
    connected.get(k)!.push(w.color);
  }
  parts.push(drawBoardBody(pm, G, { mode: "wiring", connected }));

  // Qwiic 케이블 (커넥터 → 보드 오른쪽 가장자리)
  if (G.qwiic && qwiicPort && anchorWires.has(qwiicPort.key)) {
    const q = G.qwiic;
    const x0 = q.x + q.w - 4;
    const x1 = G.rightX + qwiicPort.startV + 2;
    const y = q.portY;
    parts.push(`<line x1="${f1(x0)}" y1="${f1(y)}" x2="${f1(x1)}" y2="${f1(y)}" stroke="#ffffff" stroke-width="12" stroke-linecap="round"/>`);
    parts.push(`<line x1="${f1(x0)}" y1="${f1(y)}" x2="${f1(x1)}" y2="${f1(y)}" stroke="#334155" stroke-width="9" stroke-linecap="round"/>`);
    const strands = [GND_COLOR, POWER_COLOR, SDA_COLOR, SCL_COLOR];
    strands.forEach((c, i) => parts.push(`<line x1="${f1(x0 + 3)}" y1="${f1(y - 3 + i * 2)}" x2="${f1(x1)}" y2="${f1(y - 3 + i * 2)}" stroke="${c}" stroke-width="1.6"/>`));
    parts.push(`<rect x="${f1(x0 - 10)}" y="${f1(y - 8)}" width="14" height="16" rx="2" fill="#e5e7eb" stroke="#475569" stroke-width="1.2"/>`);
  }

  // 모듈 상자
  for (const m of modules) {
    const b = boxOf(m);
    grow(b.x - 4, b.y - 4);
    grow(b.x + b.w + 6, b.y + b.h + 8);
    parts.push(drawModule(m, b, allWiresOf(m), destText));
  }

  // 선 (긴 선부터 그려서 짧은 선이 위에 오도록)
  const lenOf = (w: Wire) => w.pts.reduce((s, p, i) => (i ? s + Math.abs(p[0] - w.pts[i - 1][0]) + Math.abs(p[1] - w.pts[i - 1][1]) : 0), 0);
  for (const w of [...placeable].sort((a, b) => lenOf(b) - lenOf(a))) {
    for (const [x, y] of w.pts) grow(x, y);
    const d = roundedPath(w.pts, 8);
    const border = isLight(w.color) ? "#475569" : "#0f172a";
    parts.push(
      `<g class="wire" data-step="${w.step}"><title>${esc(`${w.step}. ${w.mod.label} ${w.modulePin} → ${pinRef(w.pin)}`)}</title>` +
        `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="${d}" fill="none" stroke="${border}" stroke-opacity="0.55" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="${d}" fill="none" stroke="${w.color}" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>` +
        `</g>`,
    );
  }
  // 보드 쪽 표시 + 라벨(필)
  for (const ws of anchorWires.values()) {
    const a = ws[0].anchor!;
    const s = ws[0].spot!;
    if (!a.qwiic) parts.push(`<circle cx="${f1(s.x)}" cy="${f1(s.y)}" r="5" fill="${ws.length === 1 ? ws[0].color : "#ffffff"}" stroke="#ffffff" stroke-width="2"/>`);
    const pw = pillW(ws);
    const [ax] = P(a.frame, a.u, pillX0(a));
    const x0 = a.frame === "right" ? ax : ax - pw;
    const y = a.u;
    const reserved = ws[0].pin.status === "reserved" && !a.qwiic;
    const bc = ws.length === 1 ? ws[0].color : "#334155";
    parts.push(
      `<g class="pill" data-steps="${ws.map((w) => w.step).join(" ")}"><rect x="${f1(x0)}" y="${f1(y - 12)}" width="${f1(pw)}" height="24" rx="12" fill="${reserved ? "#fef2f2" : "#ffffff"}" stroke="${reserved ? "#dc2626" : bc}" stroke-width="2"/>`,
    );
    let cx = x0 + 20;
    for (const w of ws) {
      parts.push(stepBadge(cx, y, w.step, w.color, 9.5));
      cx += 21;
    }
    parts.push(svgText(cx - 6, y, pillText(ws), { size: 13, bold: true, fill: reserved ? "#b91c1c" : "#0f172a" }) + `</g>`);
    if (reserved) parts.push(noEntryIcon(a.frame === "right" ? x0 + pw + 12 : x0 - 12, y, 8));
    grow(x0 - 24, y - 14);
    grow(x0 + pw + 24, y + 14);
  }
  // 모듈 쪽 단계 번호
  for (const w of placeable) {
    const [x, y] = P(w.mod.side, w.uM, moduleV[w.mod.side] - 17);
    parts.push(stepBadge(x, y, w.step, w.color));
  }

  // 여백
  const PADDING = 24;
  bb.x0 -= PADDING;
  bb.y0 -= PADDING;
  bb.x1 += PADDING;
  bb.y1 += PADDING;
  const dW = Math.ceil(bb.x1 - bb.x0);
  const dH = Math.ceil(bb.y1 - bb.y0);
  const body = `<g transform="translate(${f1(-bb.x0)},${f1(-bb.y0)})">\n${parts.join("\n")}\n</g>`;
  const diagramSvg = svgDoc(dW, dH, body, plan.title);

  /* ---------- 단계 데이터 ---------- */
  const steps: WireStep[] = wires.map((w) => {
    const k = keyAlias(pm, w.pin);
    return {
      step: w.step,
      moduleId: w.mod.id,
      moduleLabel: w.mod.label,
      modulePin: w.modulePin,
      boardPin: w.pin.name,
      boardLabel: k && k !== w.pin.name ? `${w.pin.name} (${k})` : w.pin.name,
      arduino: w.pin.arduino_pin ?? null,
      position: w.spot ? w.spot.posText : "헤더에 없음",
      color: w.color,
      colorName: w.colorName,
      viaQwiic: w.viaQwiic,
      note: w.note,
      spot: w.spot ? { kind: w.spot.kind, index: w.spot.index } : undefined,
    };
  });

  const full = composeFull(plan, pm, body, dW, dH, steps, warnings);
  return { diagramSvg, diagramWidth: dW, diagramHeight: dH, fullSvg: full.svg, width: full.width, height: full.height, steps, warnings, i2c };
}

/* ------------------------------------------------------------------ */
/* 그리기 도우미                                                       */
/* ------------------------------------------------------------------ */

function stepBadge(x: number, y: number, n: number, color: string, r = 11): string {
  const light = isLight(color);
  return (
    `<circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${color}" stroke="${light ? "#475569" : "#ffffff"}" stroke-width="2"/>` +
    svgText(x, y + 0.5, String(n), { size: n >= 10 ? r * 1.0 : r * 1.15, bold: true, fill: light ? "#1f2937" : "#ffffff", anchor: "middle" })
  );
}

function roundedPath(pts: [number, number][], r: number): string {
  // 중복·일직선 점 제거
  const p: [number, number][] = [];
  for (const q of pts) {
    const last = p[p.length - 1];
    if (last && Math.abs(last[0] - q[0]) < 0.01 && Math.abs(last[1] - q[1]) < 0.01) continue;
    p.push(q);
  }
  for (let i = p.length - 2; i >= 1; i--) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    if ((Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - c[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - c[1]) < 0.01)) p.splice(i, 1);
  }
  if (p.length < 2) return "";
  let d = `M${f1(p[0][0])} ${f1(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [ax, ay] = p[i - 1];
    const [bx, by] = p[i];
    const [cx, cy] = p[i + 1];
    const l1 = Math.hypot(bx - ax, by - ay);
    const l2 = Math.hypot(cx - bx, cy - by);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const sx = bx - ((bx - ax) / l1) * rr;
    const sy = by - ((by - ay) / l1) * rr;
    const ex = bx + ((cx - bx) / l2) * rr;
    const ey = by + ((cy - by) / l2) * rr;
    d += ` L${f1(sx)} ${f1(sy)} Q${f1(bx)} ${f1(by)} ${f1(ex)} ${f1(ey)}`;
  }
  d += ` L${f1(p[p.length - 1][0])} ${f1(p[p.length - 1][1])}`;
  return d;
}

function drawModule(m: ModuleInfo, b: { x: number; y: number; w: number; h: number }, ws: Wire[], destText: (w: Wire) => string): string {
  const out: string[] = [];
  out.push(`<g class="module" data-module="${esc(m.id)}">`);
  out.push(`<rect x="${f1(b.x + 3)}" y="${f1(b.y + 4)}" width="${f1(b.w)}" height="${f1(b.h)}" rx="12" fill="#0f172a" opacity="0.12"/>`);
  out.push(`<rect x="${f1(b.x)}" y="${f1(b.y)}" width="${f1(b.w)}" height="${f1(b.h)}" rx="12" fill="#ffffff" stroke="${m.color}" stroke-width="2.5"/>`);
  out.push(
    `<path d="M${f1(b.x)} ${f1(b.y + 12)} A12 12 0 0 1 ${f1(b.x + 12)} ${f1(b.y)} H${f1(b.x + b.w - 12)} A12 12 0 0 1 ${f1(b.x + b.w)} ${f1(b.y + 12)} V${f1(b.y + TITLE_H)} H${f1(b.x)} Z" fill="${m.color}"/>`,
  );
  out.push(svgText(b.x + b.w / 2, b.y + TITLE_H / 2, ellipsize(m.label, 15, b.w - 20, true), { size: 15, bold: true, fill: "#ffffff", anchor: "middle" }));
  const facesLeft = m.side === "right"; // 오른쪽 모듈은 왼쪽 가장자리가 보드를 향함
  const edgeX = facesLeft ? b.x : b.x + b.w;
  const nameW = Math.max(30, ...m.pins.map((p) => textWidth(p, 14, true)));
  m.pins.forEach((pn, j) => {
    const y = b.y + TITLE_H + j * ROW + ROW / 2;
    if (j % 2 === 1) out.push(`<rect x="${f1(b.x + 2)}" y="${f1(y - ROW / 2)}" width="${f1(b.w - 4)}" height="${ROW}" fill="#f1f5f9"/>`);
    const pw = ws.filter((w) => w.pinIdx === j);
    const col = pw[0]?.color;
    const nameX = facesLeft ? edgeX + 14 : edgeX - 14;
    const destX = facesLeft ? nameX + nameW + 14 : nameX - nameW - 14;
    out.push(svgText(nameX, y, pn, { size: 14, bold: true, fill: col ? "#0f172a" : "#94a3b8", anchor: facesLeft ? "start" : "end" }));
    const dest = pw.length ? pw.map(destText).join(", ") : "연결 안 함";
    out.push(svgText(destX, y, dest, { size: 12, fill: pw.length ? "#475569" : "#94a3b8", anchor: facesLeft ? "start" : "end" }));
    out.push(
      col
        ? `<circle cx="${f1(edgeX)}" cy="${f1(y)}" r="6" fill="${col}" stroke="#ffffff" stroke-width="2"/>`
        : `<circle cx="${f1(edgeX)}" cy="${f1(y)}" r="5" fill="#ffffff" stroke="#94a3b8" stroke-width="2"/>`,
    );
  });
  out.push(`</g>`);
  return out.join("");
}


/* ------------------------------------------------------------------ */
/* 경고                                                                */
/* ------------------------------------------------------------------ */

function suggestPins(pm: PinmapFile, G: BoardGeom, used: Set<string>, near: Spot | undefined, needAdc: boolean, n = 3): string {
  const cands = pm.pins.filter(
    (p) =>
      p.functions.includes("GPIO") &&
      p.status === "free" &&
      !used.has(p.name) &&
      (needAdc ? p.functions.includes("ADC") : !p.functions.some((f) => /^(I2C|SPI|UART)/.test(f) || f === "ADC" || f === "QWIIC")),
  );
  const spotOf = (p: BoardPin) => G.spots.find((s) => (s.kind === "left" || s.kind === "right") && s.pin?.name === p.name);
  const scored = cands
    .map((p) => {
      const s = spotOf(p);
      if (!s) return null;
      const d = near ? (s.kind === near.kind ? Math.abs(s.index - near.index) : 100 + s.index) : s.index;
      return { p, d };
    })
    .filter((x): x is { p: BoardPin; d: number } => !!x)
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
  return scored.map(({ p }) => `${p.arduino_pin}번(${p.name})`).join(", ");
}

function computeWarnings(pm: PinmapFile, wires: Wire[], G: BoardGeom, modules: ModuleInfo[]): WiringWarning[] {
  const out: WiringWarning[] = [];
  const used = new Set(wires.map((w) => w.pin.name));
  const adcList = pm.pins
    .filter((p) => p.functions.includes("ADC") && p.status !== "reserved")
    .map((p) => `${p.analog ?? p.name}=${p.arduino_pin}번`)
    .join(", ");
  const i2c = pm.buses?.i2c?.[0];
  const isGpio = (p: BoardPin) => !p.functions.includes("POWER") && !p.functions.includes("GND");
  const isHighV = (p: BoardPin) => p.functions.includes("POWER") && ((p.voltage_max ?? 0) > 3.6 || /VBUS|VIN|5V/i.test(p.name));

  const roleOf = (w: Wire) => resolveModulePinRole(w.modulePin, w.mod.pins, w.mod.planRoles, w.mod.profile);
  for (const w of wires) {
    const p = w.pin;
    const tag = `[${w.step}] ${w.mod.label} ${w.modulePin} → ${pinRef(p)}`;
    const mp = w.modulePin;
    const role = roleOf(w);
    const guess = role.source === "name" ? " (핀 이름으로 추정한 역할 — 모듈에 인쇄된 표시를 확인하세요)" : "";
    // 사용 금지 핀
    if (p.status === "reserved") {
      const alt = suggestPins(pm, G, used, w.spot, isAnalogName(mp), 3);
      out.push({ level: "error", text: `${tag}: 사용 금지 핀이에요. ${p.restrictions ?? ""}${alt ? ` 대신 ${alt} 중 하나를 쓰세요.` : ""}` });
    } else if (p.status === "onboard") {
      const what = p.onboard_use ? onboardShort(p.onboard_use) : "온보드 장치";
      const alt = suggestPins(pm, G, used, w.spot, isAnalogName(mp), 2);
      out.push({ level: "warn", text: `${tag}: 이 핀에는 보드의 ${what}${josa(what, "이", "가")} 이미 연결되어 있어요. ${p.restrictions ?? ""}${alt ? ` 다른 장치는 ${alt}에 연결하세요.` : ""}` });
    } else if (p.status === "caution" && isGpio(p)) {
      const i2cRole = (p.functions.includes("I2C_SDA") && role.kind === "sda") || (p.functions.includes("I2C_SCL") && role.kind === "scl");
      const busPin = p.functions.some((f) => f === "I2C_SDA" || f === "I2C_SCL");
      if (i2cRole) {
        // I2C 모듈의 SDA/SCL을 26/27에 꽂는 것은 원래 용도 → 경고 없음
      } else if (busPin) {
        const alt = suggestPins(pm, G, used, w.spot, isAnalogName(mp), 3);
        out.push({ level: "warn", text: `${tag}: 이 핀은 I2C(${keyAlias(pm, p)}) 전용이에요. ${p.restrictions ?? ""}${alt ? ` ${mp} 신호는 ${alt} 중 하나에 연결하세요.` : ""}` });
      } else {
        out.push({ level: "info", text: `${tag}: ${p.restrictions ?? "주의가 필요한 핀이에요."}` });
      }
    }
    // 아날로그
    const wantsAnalog = role.kind === "analog" || /아날로그|analog/i.test(w.note ?? "");
    if (wantsAnalog && isGpio(p) && !p.functions.includes("ADC")) {
      const alt = suggestPins(pm, G, used, w.spot, true, 3);
      out.push({ level: "warn", text: `${tag}: 아날로그 신호인데 이 핀은 아날로그 입력(ADC)이 안 돼요. analogRead는 ${adcList} 에서만 됩니다.${alt ? ` 추천: ${alt}.` : ""}` });
    }
    // 전원/GND 뒤바뀜, 5V
    if (role.kind === "power") {
      if (p.functions.includes("GND")) out.push({ level: "error", text: `${tag}: 모듈의 전원 핀(${mp})이 GND에 연결됐어요. 전원이 거꾸로예요! 3V3(모듈이 5V용이면 VBUS)에 연결하세요.${guess}` });
      else if (isGpio(p)) out.push({ level: "error", text: `${tag}: 모듈의 전원 핀(${mp})을 신호 핀에 연결했어요. GPIO는 전원을 줄 수 없어요. 3V3에 연결하세요.${guess}` });
    }
    if (role.kind === "gnd") {
      if (p.functions.includes("POWER")) out.push({ level: "error", text: `${tag}: 모듈의 GND를 전원 핀에 연결했어요. 합선·고장 위험! 보드의 GND 핀에 연결하세요.${guess}` });
      else if (isGpio(p))
        out.push(
          role.ambiguous
            ? { level: "warn", text: `${tag}: '${mp}' 핀을 GND로 추정했어요. GND라면 보드 GND에, 초록 LED 같은 신호 핀이라면 지금 연결(GPIO)이 맞아요 → 모듈에 인쇄된 표시를 확인하세요. 카탈로그 센서라면 sensor_guide로 다시 만든 배선을 쓰면 정확해요.` }
            : { level: "warn", text: `${tag}: 모듈의 GND는 보드의 GND 핀에 연결해야 해요.${guess}` },
        );
    }
    if (role.kind === "nc") out.push({ level: "warn", text: `${tag}: 이 핀은 카탈로그에서 '연결하지 않음'으로 되어 있어요. 꼭 필요한 연결인지 확인하세요.` });
    if (isHighV(p) && role.kind !== "power" && role.kind !== "gnd") {
      out.push({ level: "error", text: `${tag}: ${p.name}(5V)가 모듈의 신호 핀으로 들어가요. 5V 전원 핀은 모듈의 VCC에만 연결하세요.` });
    }
    // I2C·UART 방향
    if (role.kind === "sda" && p.functions.includes("I2C_SCL")) out.push({ level: "warn", text: `${tag}: SDA와 SCL이 바뀌었어요. 모듈 SDA는 보드 SDA(${i2c?.sda ?? 26}번)에 연결하세요.` });
    if (role.kind === "scl" && p.functions.includes("I2C_SDA")) out.push({ level: "warn", text: `${tag}: SDA와 SCL이 바뀌었어요. 모듈 SCL은 보드 SCL(${i2c?.scl ?? 27}번)에 연결하세요.` });
    if ((role.kind === "sda" || role.kind === "scl") && isGpio(p) && !p.functions.includes("I2C_SDA") && !p.functions.includes("I2C_SCL") && i2c) {
      // Uno 습관(A4=SDA, A5=SCL)은 학생이 가장 자주 하는 실수 → check_wiring과 같은 기준으로 ⛔
      if (p.analog === "A4" || p.analog === "A5")
        out.push({ level: "error", text: `${tag}: Arduino Uno에서는 ${p.analog}가 I2C 핀이지만 NU40DK는 아니에요. 이대로면 센서를 찾지 못해요 → SDA는 ${i2c.sda}번, SCL은 ${i2c.scl}번(또는 Qwiic 커넥터)에 연결하세요.` });
      else out.push({ level: "warn", text: `${tag}: 기본 I2C(Wire) 핀은 SDA=${i2c.sda}번, SCL=${i2c.scl}번이에요. 다른 핀에 꽂으면 Wire 라이브러리가 센서를 찾지 못해요.` });
    }
    if (/^(TX|TXD)$/i.test(mp.trim()) && p.functions.includes("UART_TX")) out.push({ level: "warn", text: `${tag}: 모듈 TX는 보드의 RX에 연결해요 (서로 엇갈려 연결).` });
    if (/^(RX|RXD)$/i.test(mp.trim()) && p.functions.includes("UART_RX")) out.push({ level: "warn", text: `${tag}: 모듈 RX는 보드의 TX에 연결해요 (서로 엇갈려 연결).` });
  }

  // 모듈 단위: GND 없음, 5V 전원 모듈의 신호
  for (const m of modules) {
    const ws = wires.filter((w) => w.mod === m);
    if (!ws.length) continue;
    if (!ws.some((w) => w.pin.functions.includes("GND"))) out.push({ level: "warn", text: `${m.label}: GND 연결이 없어요. 모든 모듈은 GND를 보드 GND와 연결해야 동작해요.` });
    const hv = ws.find((w) => isHighV(w.pin) && roleOf(w).kind === "power");
    // 보드가 모듈로 보내는 신호(Trig, PWM, CS, MOSI …)는 3.3V라 안전. 모듈이 보드로 보내는 신호만 문제
    const sig = ws.filter((w) => isGpio(w.pin) && !isBoardToModule(w.modulePin));
    if (hv && sig.length) {
      out.push({
        level: "warn",
        text: `${m.label}: ${hv.pin.name}(5V)로 전원을 받아요. 모듈 신호가 5V로 나오면 GPIO(3.3V 전용)가 망가질 수 있어요. 3.3V에서 동작하는지 확인하거나 분압 저항/레벨 시프터를 쓰세요. (신호 ${sig.map((w) => w.step).join(", ")}번)`,
      });
    }
  }

  // 같은 신호 핀 중복
  const byPin = new Map<string, Wire[]>();
  for (const w of wires) {
    if (!isGpio(w.pin)) continue;
    if (!byPin.has(w.pin.name)) byPin.set(w.pin.name, []);
    byPin.get(w.pin.name)!.push(w);
  }
  for (const [name, ws] of byPin) {
    if (ws.length < 2) continue;
    const p = ws[0].pin;
    const busOk =
      (p.functions.includes("I2C_SDA") && ws.every((w) => roleOf(w).kind === "sda")) ||
      (p.functions.includes("I2C_SCL") && ws.every((w) => roleOf(w).kind === "scl")) ||
      (p.functions.some((f) => f === "SPI_MOSI" || f === "SPI_MISO" || f === "SPI_SCK") && ws.every((w) => /^(MOSI|MISO|SCK|SCLK|CLK|DIN|SDI|SDO|DO|DI)$/i.test(w.modulePin.trim())));
    const list = ws.map((w) => `${w.step}번(${w.mod.label} ${w.modulePin})`).join(", ");
    if (busOk) out.push({ level: "info", text: `${pinRef(p)} 핀을 여러 모듈이 함께 써요 (${list}). 버스라서 괜찮아요. 핀 하나에 선을 여러 개 꽂기 어려우면 브레드보드에서 나누세요.` });
    else out.push({ level: "warn", text: `같은 핀 ${pinRef(p)}에 선이 ${ws.length}개 연결돼요 (${list}). 신호 핀 하나에는 장치 하나만 연결하세요.` });
    void name;
  }
  // 같은 전원/GND 위치에 선 여러 개 → 브레드보드
  const bySpot = new Map<string, Wire[]>();
  for (const w of wires) {
    if (!w.spot || isGpio(w.pin)) continue;
    if (!bySpot.has(w.spot.key)) bySpot.set(w.spot.key, []);
    bySpot.get(w.spot.key)!.push(w);
  }
  for (const ws of bySpot.values()) {
    if (ws.length < 2) continue;
    const p = ws[0].pin;
    const rail = p.functions.includes("GND") ? "파란(-) 줄" : "빨간(+) 줄";
    out.push({
      level: "info",
      text: `${p.name} 핀 하나에 선 ${ws.length}개(${ws.map((w) => w.step).join(", ")}번)가 모여요. 보드 ${p.name} 핀을 브레드보드 ${rail}에 한 번 연결하고, 모듈들은 그 줄에서 연결하세요.`,
    });
  }
  return out;
}

const hexAddr = (s?: string) => {
  if (!s) return undefined;
  const m = /^\s*0x([0-9a-f]{1,2})\s*$/i.exec(s);
  return m ? `0x${m[1].toUpperCase().padStart(2, "0")}` : undefined;
};

/**
 * I2C 주소 검사: 버스(26/27·Qwiic)에 연결된 모듈의 실제 주소를 정하고(주소 선택 핀 배선 > 계획에 적은 주소 > 카탈로그 기본값)
 * 보드 장치(충전 IC 0x6A)·다른 모듈과 겹치는지 본다. 결과는 warnings에 더하고, 장치 목록을 돌려준다.
 */
function i2cCheck(pm: PinmapFile, wires: Wire[], modules: ModuleInfo[], out: WiringWarning[]): I2cDevice[] {
  const bus = pm.buses?.i2c?.[0];
  if (!bus) return [];
  const onBus = (w: Wire) => w.pin.functions.includes("I2C_SDA") || w.pin.functions.includes("I2C_SCL") || w.viaQwiic;
  const roleOf = (w: Wire) => resolveModulePinRole(w.modulePin, w.mod.pins, w.mod.planRoles, w.mod.profile);
  const devs: I2cDevice[] = (bus.devices ?? []).map((d) => ({ label: `보드 ${d.name}`, address: hexAddr(d.address), how: "보드에 늘 연결됨", onboard: true }));
  const found: (I2cDevice & { mod: ModuleInfo })[] = [];
  for (const m of modules) {
    const ws = wires.filter((w) => w.mod === m);
    if (!ws.some((w) => onBus(w) && (roleOf(w).kind === "sda" || roleOf(w).kind === "scl"))) continue;
    const sel = m.profile?.addressSelect;
    let address: string | undefined;
    let how = "";
    if (m.i2cAddress && hexAddr(m.i2cAddress)) {
      address = hexAddr(m.i2cAddress);
      how = "계획에 적은 주소";
    } else if (sel) {
      const sw = ws.find((w) => T(w.modulePin) === T(sel.pin));
      if (sw && sw.pin.functions.includes("POWER") && !isHighVolt(sw.pin)) {
        address = hexAddr(sel.high);
        how = `${sel.pin} → ${sw.pin.name}`;
      } else if (sw && sw.pin.functions.includes("GND")) {
        address = hexAddr(sel.low);
        how = `${sel.pin} → GND`;
      } else {
        address = hexAddr(sel.default);
        how = `${sel.pin} 연결 안 함 (기본값)`;
      }
    } else if (m.profile?.i2cAddresses?.length) {
      address = hexAddr(m.profile.i2cAddresses[0]);
      how = "카탈로그 기본값";
    } else how = "모름";
    found.push({ label: m.label, address, how, mod: m });
  }
  if (!found.length) return [];
  let problems = 0;
  for (const d of found) {
    const sel = d.mod.profile?.addressSelect;
    const clash = devs.find((x) => x.address && x.address === d.address);
    if (clash) {
      problems++;
      const fix = sel
        ? `${sel.pin}${josa(sel.pin, "을", "를")} 3V3에 연결해 ${hexAddr(sel.high)}로 바꾸세요${sel.alt ? ` (또는 ${sel.alt})` : ""}. 그 다음 코드도 ${hexAddr(sel.high)}로 여세요 — 코드의 주소만 바꾸면 모듈 주소는 그대로예요.`
        : "모듈의 주소 점퍼(SA0/SDO/ADDR)로 다른 주소로 바꾸고, 코드의 주소도 같이 바꾸세요.";
      out.push({ level: "error", text: `${d.label}: I2C 주소 ${d.address}(${d.how})가 ${clash.label}(${clash.address})와 겹쳐요. 이대로면 센서 대신 ${clash.label}와 통신하거나 값이 틀려요 → ${fix}` });
    }
  }
  for (let i = 0; i < found.length; i++)
    for (let j = i + 1; j < found.length; j++) {
      const a = found[i];
      const b = found[j];
      if (!a.address || a.address !== b.address) continue;
      problems++;
      const alt = (x: typeof a) => (x.mod.profile?.i2cAddresses ?? []).map(hexAddr).filter((v) => v && v !== x.address);
      const alts = [...alt(a).map((v) => `${a.label} ${v}`), ...alt(b).map((v) => `${b.label} ${v}`)];
      out.push({ level: "error", text: `${a.label}와 ${b.label}의 I2C 주소가 둘 다 ${a.address}예요. 한 버스에서 같은 주소는 쓸 수 없어요 → ${alts.length ? `주소 점퍼로 바꿀 수 있어요: ${alts.join(", ")}` : "주소를 바꿀 수 없는 모듈이면 둘 중 하나만 쓰세요"}.` });
    }
  const unknown = found.filter((d) => !d.address);
  if (unknown.length) out.push({ level: "info", text: `I2C 주소를 모르는 모듈: ${unknown.map((d) => d.label).join(", ")} → 예제 i2c_scanner를 올려 실제 주소를 확인하세요 (0x6A는 보드 충전 IC).` });
  const all = [...found.map(({ mod: _m, ...d }) => d), ...devs];
  if (!problems)
    out.push({
      level: "info",
      text: `I2C 버스(SDA ${bus.sda}번·SCL ${bus.scl}번${bus.qwiic ? "·Qwiic" : ""}) 공유: ${all.map((d) => `${d.label} ${d.address ?? "?"}${d.onboard ? "" : ` (${d.how})`}`).join(" · ")}${unknown.length ? "" : " — 주소가 모두 달라 함께 써도 돼요. 코드에서도 같은 주소로 여세요."}`,
    });
  return all;
}

function isHighVolt(p: BoardPin): boolean {
  return p.functions.includes("POWER") && ((p.voltage_max ?? 0) > 3.6 || /VBUS|VIN|5V/i.test(p.name));
}

/** 받침에 따라 조사 고르기 (이/가, 은/는 …). 숫자는 한국어 읽기 기준 */
export function josa(word: string, withFinal: string, withoutFinal: string): string {
  const ch = [...word.trim()].pop() ?? "";
  const c = ch.codePointAt(0) ?? 0;
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? withFinal : withoutFinal;
  if (/[0-9]/.test(ch)) return "013678".includes(ch) ? withFinal : withoutFinal;
  if (/[LMNRlmnr]/.test(ch)) return withFinal;
  return withoutFinal;
}

/* ------------------------------------------------------------------ */
/* 전체 SVG 구성                                                       */
/* ------------------------------------------------------------------ */

const TABLE_COLS: { key: string; title: string; w: number }[] = [
  { key: "step", title: "번호", w: 58 },
  { key: "module", title: "모듈 핀", w: 250 },
  { key: "board", title: "→ 보드 핀 이름", w: 170 },
  { key: "num", title: "Arduino 번호", w: 112 },
  { key: "pos", title: "헤더 위치", w: 330 },
  { key: "color", title: "선 색", w: 96 },
];

function composeFull(plan: WiringPlan, pm: PinmapFile, diagramBody: string, dW: number, dH: number, steps: WireStep[], warnings: WiringWarning[]) {
  const M = 32;
  const tableW = TABLE_COLS.reduce((s, c) => s + c.w, 0);
  const width = Math.ceil(Math.max(dW + 2 * M, tableW + 2 * M, 900));
  const parts: string[] = [];
  const title = plan.title?.trim() || "배선도";
  parts.push(svgText(M, 36, title, { size: 26, bold: true }));
  parts.push(svgText(M, 68, "① USB 케이블을 뽑고  ② 번호 순서대로 선을 연결하고  ③ 다 끝나면 아래 표로 한 번 더 확인한 뒤 USB를 꽂으세요.", { size: 14.5, fill: "#334155" }));
  let y = 92;
  if (warnings.some((w) => w.level === "error")) {
    parts.push(`<rect x="${M}" y="${y - 4}" width="${width - 2 * M}" height="32" rx="8" fill="#fef2f2" stroke="#fca5a5"/>`);
    parts.push(noEntryIcon(M + 20, y + 12, 9));
    parts.push(svgText(M + 38, y + 12, "빨간 경고가 있어요! 아래 '확인할 점'을 먼저 읽고 고친 다음 연결하세요.", { size: 14.5, bold: true, fill: "#b91c1c" }));
    y += 40;
  }
  // 그림
  const dx = Math.round((width - dW) / 2);
  parts.push(`<g transform="translate(${dx},${y})">${diagramBody}</g>`);
  y += dH + 8;

  // 선 색 범례
  const legend: [string, string][] = [
    [POWER_COLOR, "빨강 = 전원 (3V3·5V)"],
    [GND_COLOR, "검정 = GND"],
    [SDA_COLOR, "파랑 = SDA"],
    [SCL_COLOR, "노랑 = SCL"],
    ["#16a34a", "그 밖의 색 = 신호선"],
  ];
  let lx = M;
  const fit = (w: number) => {
    if (lx + w > width - M) {
      lx = M;
      y += 30;
    }
  };
  for (const [c, t] of legend) {
    fit(40 + textWidth(t, 13.5));
    parts.push(`<line x1="${lx}" y1="${y}" x2="${lx + 30}" y2="${y}" stroke="${isLight(c) ? "#475569" : "#0f172a"}" stroke-opacity="0.55" stroke-width="7" stroke-linecap="round"/>`);
    parts.push(`<line x1="${lx}" y1="${y}" x2="${lx + 30}" y2="${y}" stroke="${c}" stroke-width="4.6" stroke-linecap="round"/>`);
    parts.push(svgText(lx + 40, y, t, { size: 13.5, fill: "#1e293b" }));
    lx += 40 + textWidth(t, 13.5) + 30;
  }
  const stepNote = "= 연결 순서 (선 양쪽 끝에 같은 번호)";
  fit(26 + textWidth(stepNote, 13.5));
  parts.push(stepBadge(lx + 10, y, 1, "#475569", 10));
  parts.push(svgText(lx + 26, y, stepNote, { size: 13.5, fill: "#1e293b" }));
  y += 40;

  // 배선 순서 표
  parts.push(svgText(M, y, "배선 순서", { size: 20, bold: true }));
  y += 22;
  const rowH = 32;
  let x = M;
  parts.push(`<rect x="${M}" y="${y}" width="${tableW}" height="${rowH}" rx="6" fill="#1e293b"/>`);
  for (const c of TABLE_COLS) {
    parts.push(svgText(x + 10, y + rowH / 2, c.title, { size: 14, bold: true, fill: "#ffffff" }));
    x += c.w;
  }
  y += rowH;
  steps.forEach((s, i) => {
    if (i % 2 === 1) parts.push(`<rect x="${M}" y="${y}" width="${tableW}" height="${rowH}" fill="#f1f5f9"/>`);
    let cx = M;
    const cells: Record<string, string> = {
      module: `${s.moduleLabel} · ${s.modulePin}`,
      board: s.boardLabel,
      num: s.arduino === null ? "-" : String(s.arduino),
      pos: s.position,
      color: s.colorName,
    };
    for (const c of TABLE_COLS) {
      if (c.key === "step") parts.push(stepBadge(cx + 22, y + rowH / 2, s.step, s.color, 11));
      else if (c.key === "color") {
        parts.push(`<line x1="${cx + 10}" y1="${y + rowH / 2}" x2="${cx + 34}" y2="${y + rowH / 2}" stroke="${s.color}" stroke-width="6" stroke-linecap="round"/>`);
        parts.push(svgText(cx + 42, y + rowH / 2, ellipsize(cells.color, 13.5, c.w - 46), { size: 13.5, fill: "#0f172a" }));
      } else {
        const bold = c.key === "board" || c.key === "num";
        parts.push(svgText(cx + 10, y + rowH / 2, ellipsize(cells[c.key], 14, c.w - 18, bold), { size: 14, bold, fill: "#0f172a" }));
      }
      cx += c.w;
    }
    y += rowH;
  });
  parts.push(`<rect x="${M}" y="${y - rowH * (steps.length + 1)}" width="${tableW}" height="${rowH * (steps.length + 1)}" rx="6" fill="none" stroke="#cbd5e1"/>`);
  y += 30;

  // 확인할 점
  if (warnings.length) {
    parts.push(svgText(M, y, "확인할 점", { size: 20, bold: true }));
    y += 24;
    const maxW = width - 2 * M - 40;
    for (const w of warnings) {
      const lines = wrapText(w.text, 14, maxW);
      const h = lines.length * 21 + 12;
      const bg = w.level === "error" ? "#fef2f2" : w.level === "warn" ? "#fffbeb" : "#eff6ff";
      const bd = w.level === "error" ? "#fca5a5" : w.level === "warn" ? "#fcd34d" : "#bfdbfe";
      parts.push(`<rect x="${M}" y="${y}" width="${width - 2 * M}" height="${h}" rx="8" fill="${bg}" stroke="${bd}"/>`);
      const iy = y + 16;
      parts.push(w.level === "error" ? noEntryIcon(M + 18, iy, 9) : w.level === "warn" ? warnIcon(M + 18, iy, 9) : infoIcon(M + 18, iy, 9));
      lines.forEach((ln, i) => parts.push(svgText(M + 36, y + 16 + i * 21, ln, { size: 14, fill: w.level === "error" ? "#991b1b" : "#1e293b", bold: w.level === "error" })));
      y += h + 8;
    }
    y += 10;
  }
  // 메모
  if (plan.notes?.length) {
    parts.push(svgText(M, y, "메모", { size: 18, bold: true }));
    y += 24;
    for (const n of plan.notes) {
      for (const [i, ln] of wrapText(n, 14, width - 2 * M - 24).entries()) {
        parts.push(svgText(M + 16, y, (i === 0 ? "• " : "  ") + ln, { size: 14, fill: "#334155" }));
        y += 21;
      }
    }
    y += 8;
  }
  parts.push(svgText(M, y + 4, `${pm.board} 핀맵 v${pm.version} 기준 · GPIO는 3.3V 전용`, { size: 12, fill: "#64748b" }));
  parts.push(svgText(M, y + 24, STATIC_NOTE, { size: 12, fill: "#64748b" }));
  const height = Math.ceil(y + 44);
  return { svg: svgDoc(width, height, parts.join("\n"), title), width, height };
}
