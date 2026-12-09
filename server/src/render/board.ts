/**
 * NU40DK 보드 그림 (SVG 문자열 생성, 외부 의존성 없음).
 *
 * - 핀 목록은 하드코딩하지 않는다: pinmap.json 의 headers[] 순서(USB 위쪽 기준, 위→아래)와 pins[] 정보로 그린다.
 * - 같은 기하 정보(boardGeometry)를 핀맵(render_pinout)과 배선도(render_wiring)가 함께 쓴다.
 * - resvg(PNG 변환)와 브라우저 모두에서 같은 모습이 나오도록 SVG 표현 속성만 사용한다
 *   (CSS 클래스는 HTML 상호작용용으로만 덧붙인다).
 */
import type { BoardPin, HeaderLayout, PinmapFile } from "../core/types.js";

/* ------------------------------------------------------------------ */
/* 공통 유틸                                                           */
/* ------------------------------------------------------------------ */

export const FONT = "'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR','Noto Sans CJK KR','NanumGothic',sans-serif";

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 숫자를 SVG 좌표 문자열로 (소수 1자리) */
export function f1(v: number): string {
  return String(Math.round(v * 10) / 10);
}

/** 대략적인 글자 폭 (맑은 고딕 기준 실측값에 여유를 둔 값) */
export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if ((c >= 0xac00 && c <= 0xd7a3) || (c >= 0x3130 && c <= 0x318f) || (c >= 0x1100 && c <= 0x11ff)) w += 1.0;
    else if ((c >= 0x2e80 && c <= 0x9fff) || (c >= 0xff00 && c <= 0xffef)) w += 1.0;
    else if (c >= 0x2000) w += 0.95;
    else if (ch === " ") w += 0.3;
    else if (/[il.,:;'|!]/.test(ch)) w += 0.28;
    else if (/[jfrtI()\[\]]/.test(ch)) w += 0.38;
    else if (/[mwMW]/.test(ch)) w += 0.9;
    else if (/[A-Z]/.test(ch)) w += 0.67;
    else if (/[0-9]/.test(ch)) w += 0.57;
    else if (ch === "·") w += 0.35;
    else w += 0.54;
  }
  return w * size * (bold ? 1.06 : 1);
}

/** 글자 폭 기준 말줄임 */
export function ellipsize(s: string, size: number, maxW: number, bold = false): string {
  if (textWidth(s, size, bold) <= maxW) return s;
  const chars = [...s];
  while (chars.length > 1 && textWidth(chars.join("") + "…", size, bold) > maxW) chars.pop();
  return chars.join("") + "…";
}

/** 글자 폭 기준 줄바꿈 (공백 우선, 긴 단어는 글자 단위) */
export function wrapText(s: string, size: number, maxW: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of s.split(/\n/)) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      const cand = line + word;
      if (textWidth(cand, size, bold) <= maxW) {
        line = cand;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = word.trimStart();
      while (textWidth(line, size, bold) > maxW) {
        const chars = [...line];
        let cut = chars.length - 1;
        while (cut > 1 && textWidth(chars.slice(0, cut).join(""), size, bold) > maxW) cut--;
        out.push(chars.slice(0, cut).join(""));
        line = chars.slice(cut).join("");
      }
    }
    if (line.trim() || !out.length) out.push(line.trimEnd());
  }
  return out;
}

/**
 * SVG 글자에서 이모지 제거: PNG 변환 글꼴(맑은 고딕 등)에 없어서 네모(두부)로 보이기 때문.
 * 경고·금지 표시는 도형으로 따로 그린다. (화살표 →, 원 숫자 ①, 가운뎃점 · 은 유지)
 */
export function stripEmoji(s: string): string {
  return s
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** <text> 요소. 세로 중앙 정렬은 baseline 보정으로 처리 (resvg/브라우저 동일) */
export function svgText(
  x: number,
  y: number,
  s: string,
  o: { size?: number; bold?: boolean; fill?: string; anchor?: "start" | "middle" | "end"; opacity?: number; cls?: string; extra?: string } = {},
): string {
  const size = o.size ?? 13;
  const attrs = [
    `x="${f1(x)}"`,
    `y="${f1(y + size * 0.36)}"`,
    `font-size="${size}"`,
    o.bold ? `font-weight="700"` : "",
    `fill="${o.fill ?? "#0f172a"}"`,
    o.anchor && o.anchor !== "start" ? `text-anchor="${o.anchor}"` : "",
    o.opacity !== undefined ? `opacity="${o.opacity}"` : "",
    o.cls ? `class="${o.cls}"` : "",
    o.extra ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return `<text ${attrs}>${esc(stripEmoji(s))}</text>`;
}

/* ------------------------------------------------------------------ */
/* 핀 역할·색                                                          */
/* ------------------------------------------------------------------ */

export type Role = "power" | "gnd" | "i2c" | "spi" | "uart" | "adc" | "onboard" | "reserved" | "swd" | "digital";

export const ROLE_COLOR: Record<Role, string> = {
  power: "#dc2626",
  gnd: "#111827",
  i2c: "#2563eb",
  spi: "#7c3aed",
  uart: "#ea580c",
  adc: "#16a34a",
  onboard: "#6b7280",
  reserved: "#b91c1c",
  swd: "#475569",
  digital: "#ffffff",
};

export const ROLE_LABEL: Record<Role, string> = {
  power: "전원",
  gnd: "GND (접지, -)",
  i2c: "I2C (SDA·SCL)",
  spi: "SPI",
  uart: "UART (시리얼 TX·RX)",
  adc: "아날로그 입력 (A0~A7)",
  onboard: "온보드 LED·버튼",
  reserved: "사용 금지",
  swd: "디버거(SWD)",
  digital: "디지털 (일반 GPIO)",
};

export const CAUTION_COLOR = "#d97706";
export const HIGHLIGHT_COLOR = "#facc15";

export function pinRole(p: BoardPin | undefined): Role {
  if (!p) return "digital";
  const f = p.functions;
  if (f.includes("GND")) return "gnd";
  if (f.includes("POWER")) return "power";
  if (p.status === "reserved") return f.includes("SWD") ? "swd" : "reserved";
  if (p.status === "onboard" || f.includes("LED") || f.includes("BUTTON")) return "onboard";
  if (f.includes("I2C_SDA") || f.includes("I2C_SCL")) return "i2c";
  if (f.some((x) => x.startsWith("SPI_"))) return "spi";
  if (f.includes("UART_TX") || f.includes("UART_RX")) return "uart";
  if (f.includes("ADC")) return "adc";
  return "digital";
}

export type FilterKey = "all" | "digital" | "analog" | "i2c" | "spi" | "uart" | "power" | "onboard" | "reserved";

export const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "digital", label: "디지털" },
  { key: "analog", label: "아날로그" },
  { key: "i2c", label: "I2C" },
  { key: "spi", label: "SPI" },
  { key: "uart", label: "UART" },
  { key: "power", label: "전원" },
  { key: "onboard", label: "온보드" },
  { key: "reserved", label: "사용 금지" },
];

/** 필터 칩 분류 */
export function pinCats(p: BoardPin | undefined): FilterKey[] {
  if (!p) return [];
  const f = p.functions;
  const cats: FilterKey[] = [];
  if (f.includes("GPIO") && p.status !== "reserved") cats.push("digital");
  if (f.includes("ADC")) cats.push("analog");
  if (f.includes("I2C_SDA") || f.includes("I2C_SCL") || f.includes("QWIIC")) cats.push("i2c");
  if (f.some((x) => x.startsWith("SPI_"))) cats.push("spi");
  if (f.includes("UART_TX") || f.includes("UART_RX")) cats.push("uart");
  if (f.includes("POWER") || f.includes("GND")) cats.push("power");
  if (p.status === "onboard" || f.includes("LED") || f.includes("BUTTON")) cats.push("onboard");
  if (p.status === "reserved") cats.push("reserved");
  return cats;
}

export const STATUS_KO: Record<string, string> = {
  free: "자유롭게 사용 가능",
  caution: "주의해서 사용",
  onboard: "온보드 장치 연결됨",
  reserved: "사용 금지",
};

export const FUNC_KO: Record<string, string> = {
  GPIO: "디지털 입출력",
  ADC: "아날로그 입력",
  PWM: "PWM",
  I2C_SDA: "I2C SDA",
  I2C_SCL: "I2C SCL",
  SPI_MOSI: "SPI MOSI",
  SPI_MISO: "SPI MISO",
  SPI_SCK: "SPI SCK",
  SPI_SS: "SPI SS(CS)",
  UART_TX: "UART TX",
  UART_RX: "UART RX",
  NFC: "NFC",
  QSPI: "QSPI Flash",
  SWD: "디버거(SWD)",
  RESET: "RESET",
  LED: "온보드 LED",
  BUTTON: "온보드 버튼",
  VBAT_SENSE: "배터리 전압 측정",
  QWIIC: "Qwiic",
  POWER: "전원",
  GND: "GND",
};

/* ------------------------------------------------------------------ */
/* 태그 (핀 이름 옆 라벨)                                              */
/* ------------------------------------------------------------------ */

export type TagKind = "name" | "num" | Role | "caution" | "qwiic" | "note";

export interface Tag {
  text: string;
  kind: TagKind;
}

export const TAG_STYLE: Record<TagKind, { fill: string; stroke: string; color: string }> = {
  name: { fill: "#ffffff", stroke: "#334155", color: "#0f172a" },
  num: { fill: "#0f172a", stroke: "#0f172a", color: "#ffffff" },
  power: { fill: ROLE_COLOR.power, stroke: ROLE_COLOR.power, color: "#ffffff" },
  gnd: { fill: ROLE_COLOR.gnd, stroke: ROLE_COLOR.gnd, color: "#ffffff" },
  i2c: { fill: ROLE_COLOR.i2c, stroke: ROLE_COLOR.i2c, color: "#ffffff" },
  spi: { fill: ROLE_COLOR.spi, stroke: ROLE_COLOR.spi, color: "#ffffff" },
  uart: { fill: ROLE_COLOR.uart, stroke: ROLE_COLOR.uart, color: "#ffffff" },
  adc: { fill: ROLE_COLOR.adc, stroke: ROLE_COLOR.adc, color: "#ffffff" },
  onboard: { fill: ROLE_COLOR.onboard, stroke: ROLE_COLOR.onboard, color: "#ffffff" },
  reserved: { fill: ROLE_COLOR.reserved, stroke: ROLE_COLOR.reserved, color: "#ffffff" },
  swd: { fill: ROLE_COLOR.swd, stroke: ROLE_COLOR.swd, color: "#ffffff" },
  digital: { fill: "#ffffff", stroke: "#334155", color: "#0f172a" },
  caution: { fill: "#fffbeb", stroke: CAUTION_COLOR, color: "#92400e" },
  qwiic: { fill: "#e0f2fe", stroke: "#0284c7", color: "#075985" },
  note: { fill: "#f1f5f9", stroke: "#cbd5e1", color: "#334155" },
};

/** UART 핀 라벨: 첫 번째 시리얼은 TX/RX, 나머지는 TX2/RX2 … */
function uartTag(pm: PinmapFile, p: BoardPin, dir: "TX" | "RX"): string {
  const list = pm.buses?.uart ?? [];
  const i = list.findIndex((u) => (dir === "TX" ? u.tx : u.rx) === p.arduino_pin);
  if (i <= 0) return dir;
  const m = /(\d+)$/.exec(list[i].serial ?? "");
  return dir + (m ? m[1] : String(i + 1));
}

/** 짧은 기능 이름 (SDA, A0, TX, LED1 …). 없으면 null */
export function keyAlias(pm: PinmapFile, p: BoardPin): string | null {
  const f = p.functions;
  if (f.includes("I2C_SDA")) return "SDA";
  if (f.includes("I2C_SCL")) return "SCL";
  if (f.includes("SPI_MOSI")) return "MOSI";
  if (f.includes("SPI_MISO")) return "MISO";
  if (f.includes("SPI_SCK")) return "SCK";
  if (f.includes("SPI_SS")) return "SS";
  if (f.includes("UART_TX")) return uartTag(pm, p, "TX");
  if (f.includes("UART_RX")) return uartTag(pm, p, "RX");
  if (p.analog) return p.analog;
  if (p.onboard_use && (f.includes("LED") || f.includes("BUTTON"))) return onboardShort(p.onboard_use);
  if (f.includes("RESET")) return "RESET";
  return null;
}

/** 온보드 장치 설명을 짧게: "LED1 (초록 D7) – LOW에서 켜짐" → "LED1", "버튼 S1 (누르면 GND)" → "버튼 S1" */
export function onboardShort(s: string): string {
  let m = /^\s*(LED\s*\d+)/i.exec(s);
  if (m) return m[1].replace(/\s+/g, "").toUpperCase();
  m = /^\s*Button\s*(\d+)/i.exec(s);
  if (m) return `버튼${m[1]}`;
  m = /^\s*버튼\s*([A-Za-z]*\d+)/.exec(s);
  if (m) return `버튼 ${m[1].toUpperCase()}`;
  const cut = s.split(/\s*[(\[]|\s[–—-]\s/)[0].trim();
  return [...cut].length > 12 ? [...cut].slice(0, 11).join("") + "…" : cut;
}

/** 전원 핀 설명 (짧게). 모르는 이름은 전압으로 */
const POWER_SHORT: Record<string, string> = {
  VBUS: "USB 5V",
  "3V3": "3.3V 출력",
  VIN: "외부 전원 입력",
  VBAT: "배터리 +",
};

function powerShort(p: BoardPin): string {
  return POWER_SHORT[p.name.toUpperCase()] ?? (p.voltage_max ? `${p.voltage_max}V` : "전원");
}

/** 온보드 LED 색 (설명에 색 이름이 있으면) */
export function ledColor(p: BoardPin): string {
  const s = `${p.onboard_use ?? ""} ${p.notes ?? ""}`;
  if (/초록|green/i.test(s)) return "#22c55e";
  if (/빨강|빨간|red/i.test(s)) return "#ef4444";
  if (/파랑|파란|blue/i.test(s)) return "#3b82f6";
  if (/노랑|노란|yellow/i.test(s)) return "#facc15";
  return "#fde68a";
}

/** "P0.26 · 26 · SDA" 형태의 친숙한 이름 */
export function friendlyName(pm: PinmapFile, p: BoardPin): string {
  const parts = [p.name];
  if (p.arduino_pin !== null && p.arduino_pin !== undefined) parts.push(String(p.arduino_pin));
  const k = keyAlias(pm, p);
  if (k) parts.push(k);
  return parts.join(" · ");
}

/** 핀맵용 기능 태그 (이름·번호 태그 제외) */
export function functionTags(pm: PinmapFile, p: BoardPin): Tag[] {
  const f = p.functions;
  const tags: Tag[] = [];
  if (f.includes("POWER")) tags.push({ text: powerShort(p), kind: "note" });
  if (p.analog) tags.push({ text: p.analog, kind: "adc" });
  if (f.includes("I2C_SDA")) tags.push({ text: "SDA", kind: "i2c" });
  if (f.includes("I2C_SCL")) tags.push({ text: "SCL", kind: "i2c" });
  if (f.includes("SPI_MOSI")) tags.push({ text: "MOSI", kind: "spi" });
  if (f.includes("SPI_MISO")) tags.push({ text: "MISO", kind: "spi" });
  if (f.includes("SPI_SCK")) tags.push({ text: "SCK", kind: "spi" });
  if (f.includes("SPI_SS")) tags.push({ text: "SS", kind: "spi" });
  if (f.includes("UART_TX")) tags.push({ text: uartTag(pm, p, "TX"), kind: "uart" });
  if (f.includes("UART_RX")) tags.push({ text: uartTag(pm, p, "RX"), kind: "uart" });
  const onboardTag = p.status === "onboard" || f.includes("LED") || f.includes("BUTTON");
  if (onboardTag) {
    const t = f.includes("VBAT_SENSE") ? "배터리 측정" : p.onboard_use ? onboardShort(p.onboard_use) : "온보드";
    tags.push({ text: t, kind: "onboard" });
  }
  if (f.includes("QWIIC")) tags.push({ text: "Qwiic", kind: "qwiic" });
  if (f.includes("NFC")) tags.push({ text: "NFC", kind: "caution" });
  if (f.includes("QSPI")) tags.push({ text: "QSPI", kind: "caution" });
  if (f.includes("VBAT_SENSE") && !onboardTag) tags.push({ text: "배터리 측정", kind: "caution" });
  if (f.includes("RESET")) tags.push({ text: "RESET", kind: "reserved" });
  if (f.includes("SWD")) tags.push({ text: "디버거", kind: "swd" });
  if (p.status === "reserved") tags.push({ text: "사용 금지", kind: "reserved" });
  else if (p.status === "caution" && !f.includes("POWER")) tags.push({ text: "주의", kind: "caution" });
  return tags;
}

const TAG_H = 21;
const TAG_FONT = 12.5;

export function tagWidth(t: Tag, minW = 0): number {
  return Math.max(minW, Math.ceil(textWidth(t.text, TAG_FONT, true) + 14));
}

/** 태그 하나 그리기. x는 왼쪽 끝, y는 세로 중앙 */
export function drawTag(t: Tag, x: number, y: number, w: number): string {
  const st = TAG_STYLE[t.kind];
  const sw = t.kind === "caution" || t.kind === "name" || t.kind === "digital" || t.kind === "qwiic" ? 1.6 : 1;
  return (
    `<rect x="${f1(x)}" y="${f1(y - TAG_H / 2)}" width="${f1(w)}" height="${TAG_H}" rx="5" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>` +
    svgText(x + w / 2, y, t.text, { size: TAG_FONT, bold: true, fill: st.color, anchor: "middle" })
  );
}

/** ⛔ 금지 아이콘 (이모지 대신 도형: PNG 변환에서도 보이도록) */
export function noEntryIcon(cx: number, cy: number, r = 9): string {
  return (
    `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${r}" fill="#dc2626" stroke="#ffffff" stroke-width="1.5"/>` +
    `<rect x="${f1(cx - r * 0.62)}" y="${f1(cy - r * 0.2)}" width="${f1(r * 1.24)}" height="${f1(r * 0.4)}" rx="1" fill="#ffffff"/>`
  );
}

/** ⚠ 경고 아이콘 (삼각형) */
export function warnIcon(cx: number, cy: number, r = 9, fill = "#f59e0b"): string {
  const h = r * 1.8;
  return (
    `<path d="M${f1(cx)} ${f1(cy - h / 2)} L${f1(cx + r)} ${f1(cy + h / 2)} L${f1(cx - r)} ${f1(cy + h / 2)} Z" fill="${fill}" stroke="#ffffff" stroke-width="1" stroke-linejoin="round"/>` +
    svgText(cx, cy + 1.5, "!", { size: r * 1.25, bold: true, fill: "#ffffff", anchor: "middle" })
  );
}

/** ℹ 안내 아이콘 */
export function infoIcon(cx: number, cy: number, r = 9): string {
  return `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${r}" fill="#2563eb"/>` + svgText(cx, cy, "i", { size: r * 1.3, bold: true, fill: "#ffffff", anchor: "middle" });
}

/* ------------------------------------------------------------------ */
/* 헤더 위치                                                           */
/* ------------------------------------------------------------------ */

export type HeaderKind = "left" | "right" | "qwiic" | "swd" | "other";

export function headerKind(h: HeaderLayout): HeaderKind {
  // id를 먼저 본다 (라벨에는 "왼쪽→오른쪽" 같은 설명이 섞일 수 있음)
  const id = h.id.toLowerCase();
  if (id === "left" || id === "l") return "left";
  if (id === "right" || id === "r") return "right";
  if (id.includes("qwiic")) return "qwiic";
  if (id.includes("swd")) return "swd";
  const lb = (h.label ?? "").toLowerCase();
  if (lb.includes("qwiic")) return "qwiic";
  if (lb.includes("swd")) return "swd";
  if (lb.startsWith("왼쪽")) return "left";
  if (lb.startsWith("오른쪽")) return "right";
  return "other";
}

export function findHeader(pm: PinmapFile, kind: HeaderKind): HeaderLayout | undefined {
  return (pm.headers ?? []).find((h) => headerKind(h) === kind);
}

const normName = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "");

/** 헤더에 적힌 이름 → BoardPin (이름 → MCU 이름 → 별칭 순) */
export function pinByHeaderName(pm: PinmapFile, name: string): BoardPin | undefined {
  const n = normName(name);
  return (
    pm.pins.find((p) => normName(p.name) === n) ||
    pm.pins.find((p) => p.mcu_pin && normName(p.mcu_pin) === n) ||
    pm.pins.find((p) => p.aliases.some((a) => normName(a) === n))
  );
}

export function headerPosText(kind: HeaderKind, label: string, index: number, total: number): string {
  const k = index + 1;
  const fromBottom = total - index;
  const tail = k > total / 2 && total > 6 ? ` (아래에서 ${fromBottom}번째)` : "";
  switch (kind) {
    case "left":
      return `왼쪽 헤더 위에서 ${k}번째${tail}`;
    case "right":
      return `오른쪽 헤더 위에서 ${k}번째${tail}`;
    case "qwiic":
      return `Qwiic 커넥터 ${k}번 핀`;
    case "swd":
      return `SWD 헤더 ${k}번 핀`;
    default:
      return `${label} ${k}번 핀`;
  }
}

export interface PinPosition {
  headerId: string;
  kind: HeaderKind;
  index: number;
  total: number;
  text: string;
}

/** 보드 핀 하나가 놓인 모든 물리 위치 (GND처럼 여러 곳일 수 있음) */
export function pinPositions(pm: PinmapFile, p: BoardPin): PinPosition[] {
  const out: PinPosition[] = [];
  for (const h of pm.headers ?? []) {
    const kind = headerKind(h);
    h.pins.forEach((nm, i) => {
      const bp = pinByHeaderName(pm, nm);
      if (bp && bp.name === p.name) out.push({ headerId: h.id, kind, index: i, total: h.pins.length, text: headerPosText(kind, h.label, i, h.pins.length) });
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 보드 기하                                                           */
/* ------------------------------------------------------------------ */

export interface Spot {
  key: string; // "<headerId>:<index>"
  headerId: string;
  kind: HeaderKind;
  index: number;
  total: number;
  name: string; // 헤더에 적힌 이름
  pin?: BoardPin;
  x: number;
  y: number;
  posText: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardGeom {
  w: number;
  h: number;
  pitch: number;
  firstY: number;
  lastY: number;
  leftX: number;
  rightX: number;
  cx: number;
  spots: Spot[];
  usb: Rect;
  title: { x: number; y: number };
  batt: Rect;
  pwr: { x: number; y: number };
  /** Qwiic 커넥터 몸체. portY = 케이블이 나가는 높이 (오른쪽 헤더 핀 사이) */
  qwiic?: Rect & { portY: number; labelY: number; captionY: number };
  buttons: { x: number; y: number; pin: BoardPin }[];
  leds: { x: number; y: number; pin: BoardPin; color: string }[];
  ledTitleY: number;
  reset?: { x: number; y: number; pin: BoardPin };
  debug: Rect;
  module: Rect;
  swd?: { x: number; y: number; titleY: number; pitch: number };
}

export const BOARD_W = 400;
export const PITCH = 28;

/**
 * 보드 기하. 헤더 핀 위치는 pinmap.json headers[] 순서 그대로이고,
 * 보드 위 부품(USB-C, 배터리 커넥터, Qwiic, 버튼 S1~S4, LED, 디버그 커넥터, RESET, 모듈, SWD)은
 * 공개 핀아웃 그림(knowledge/board/pinout.png)의 대략적인 위치를 따른다.
 */
export function boardGeometry(pm: PinmapFile): BoardGeom {
  const left = findHeader(pm, "left");
  const right = findHeader(pm, "right");
  const qwiicH = findHeader(pm, "qwiic");
  const swdH = findHeader(pm, "swd");
  const w = BOARD_W;
  const leftX = 24;
  const rightX = w - 24;
  const cx = w / 2;
  const firstY = 64;
  const len = Math.max(left?.pins.length ?? 0, right?.pins.length ?? 0, 31);
  const lastY = firstY + (len - 1) * PITCH;
  const row = (r: number) => firstY + r * PITCH;

  const byName = (a: BoardPin, b: BoardPin) => (a.onboard_use ?? a.name).localeCompare(b.onboard_use ?? b.name, "en", { numeric: true });
  const btnPins = pm.pins.filter((p) => p.functions.includes("BUTTON")).sort(byName);
  const ledPins = pm.pins.filter((p) => p.functions.includes("LED")).sort(byName);
  const resetPin = pm.pins.find((p) => p.functions.includes("RESET"));

  const colX = cx - 64; // 왼쪽 부품 열 (버튼·PWR·RESET)
  const buttons = btnPins.map((pin, i) => ({ pin, x: colX, y: row(12.3 + i * 1.85) }));
  // LED는 사진처럼 가로 한 줄, 번호가 큰 LED가 왼쪽
  const ledStep = 26;
  const leds = [...ledPins].reverse().map((pin, i) => ({ pin, x: cx + 4 + i * ledStep, y: row(14.9), color: ledColor(pin) }));

  const qw = (qwiicH?.pins.length ?? 4) * 22 + 12;
  const qwiic = qwiicH ? { x: cx - 2, y: row(11.5) - 12, w: qw, h: 24, portY: row(11.5), labelY: row(11.5) - 25, captionY: row(11.5) + 25 } : undefined;
  const module = { x: cx - 48, y: row(24.2), w: 140, h: row(30.55) - row(24.2) };
  const swd = swdH ? { x: cx - 82, y: row(25.9), titleY: row(25.1), pitch: 15 } : undefined;
  const h = Math.max(lastY + 40, module.y + module.h + 22);

  const spots: Spot[] = [];
  const addHeader = (hd: HeaderLayout | undefined, pos: (i: number) => { x: number; y: number }) => {
    if (!hd) return;
    const kind = headerKind(hd);
    hd.pins.forEach((nm, i) => {
      const p = pos(i);
      spots.push({
        key: `${hd.id}:${i}`,
        headerId: hd.id,
        kind,
        index: i,
        total: hd.pins.length,
        name: nm,
        pin: pinByHeaderName(pm, nm),
        x: p.x,
        y: p.y,
        posText: headerPosText(kind, hd.label, i, hd.pins.length),
      });
    });
  };
  addHeader(left, (i) => ({ x: leftX, y: row(i) }));
  addHeader(right, (i) => ({ x: rightX, y: row(i) }));
  if (swdH && swd) addHeader(swdH, (i) => ({ x: swd.x, y: swd.y + i * swd.pitch }));
  if (qwiicH && qwiic) addHeader(qwiicH, (i) => ({ x: qwiic.x + 17 + i * 22, y: qwiic.portY }));

  return {
    w,
    h,
    pitch: PITCH,
    firstY,
    lastY,
    leftX,
    rightX,
    cx,
    spots,
    usb: { x: cx - 40, y: -18, w: 80, h: 36 },
    title: { x: cx + 20, y: row(2.2) },
    batt: { x: cx + 16, y: row(6.6), w: 60, h: 40 },
    pwr: { x: colX, y: row(9.9) },
    qwiic,
    buttons,
    leds,
    ledTitleY: row(14.0),
    reset: resetPin ? { x: colX, y: row(22.9), pin: resetPin } : undefined,
    debug: { x: cx - 58, y: row(19.55), w: 116, h: 48 },
    module,
    swd,
  };
}

/* ------------------------------------------------------------------ */
/* 보드 몸체 그리기                                                    */
/* ------------------------------------------------------------------ */

export interface DrawBoardOpts {
  mode: "pinout" | "wiring";
  /** 강조할 핀 이름 (BoardPin.name) */
  highlight?: Set<string>;
  /** 강조할 물리 위치 (Spot.key) — 배선도에서 실제로 꽂는 위치 */
  highlightKeys?: Set<string>;
  /** 정적 그림에서 강조/필터에 해당하지 않는 핀을 흐리게 */
  dimKeys?: Set<string>;
  /** 배선도: 위치별 연결된 선 색 */
  connected?: Map<string, string[]>;
}

const BOARD_FILL = "#1b1d21";
const BOARD_EDGE = "#000000";
const PAD = "#d4a72c";
const SILK = "#f1f5f9";
const SILK_DIM = "#9ca3af";

/** 헤더 핀 하나: 금색 패드 + 역할 색 가운데 + 상태 표시 */
export function drawPinDot(s: Spot, opts: { r?: number; highlight?: boolean; ring?: string } = {}): string {
  const r = opts.r ?? 10;
  const ri = r * 0.62;
  const role = pinRole(s.pin);
  const fill = ROLE_COLOR[role];
  const X = f1(s.x);
  const Y = f1(s.y);
  let out = "";
  if (opts.highlight) {
    out += `<circle cx="${X}" cy="${Y}" r="${r + 9}" fill="${HIGHLIGHT_COLOR}" opacity="0.5"/>`;
    out += `<circle cx="${X}" cy="${Y}" r="${r + 4.5}" fill="none" stroke="${HIGHLIGHT_COLOR}" stroke-width="3.5"/>`;
  }
  if (opts.ring) out += `<circle cx="${X}" cy="${Y}" r="${r + 3.5}" fill="none" stroke="${opts.ring}" stroke-width="3"/>`;
  if (s.pin?.status === "caution" && role !== "power") {
    out += `<circle cx="${X}" cy="${Y}" r="${r + 3.5}" fill="none" stroke="#fb923c" stroke-width="2.6" stroke-dasharray="4 2.5"/>`;
  }
  out += `<circle cx="${X}" cy="${Y}" r="${r}" fill="${PAD}" stroke="#8a6d1d" stroke-width="1"/>`;
  if (role === "reserved") {
    out += `<circle cx="${X}" cy="${Y}" r="${ri}" fill="#fee2e2"/>`;
    const d = ri * 0.62;
    out += `<path d="M${f1(s.x - d)} ${f1(s.y - d)} L${f1(s.x + d)} ${f1(s.y + d)} M${f1(s.x + d)} ${f1(s.y - d)} L${f1(s.x - d)} ${f1(s.y + d)}" stroke="#b91c1c" stroke-width="2.4" stroke-linecap="round"/>`;
    return out;
  }
  out += `<circle cx="${X}" cy="${Y}" r="${ri}" fill="${fill}" stroke="${role === "gnd" ? "#e5e7eb" : "none"}" stroke-width="1"/>`;
  if (role === "digital") out += `<circle cx="${X}" cy="${Y}" r="${ri * 0.42}" fill="#475569"/>`;
  return out;
}

/** 배선도용 실크 라벨: "P0.26 ·26" */
function silkLabel(s: Spot): string {
  const p = s.pin;
  if (!p) return s.name;
  if (p.arduino_pin === null || p.arduino_pin === undefined) return p.name;
  return `${p.name} ·${p.arduino_pin}`;
}

function tactile(x: number, y: number, size: number, cap: string): string {
  const hs = size / 2;
  return (
    `<rect x="${f1(x - hs)}" y="${f1(y - hs)}" width="${size}" height="${size}" rx="4" fill="#cbd5e1" stroke="#64748b" stroke-width="1.2"/>` +
    `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(hs * 0.62)}" fill="#94a3b8" stroke="#475569" stroke-width="1"/>` +
    svgText(x, y, cap, { size: 9.5, bold: true, fill: "#1e293b", anchor: "middle" })
  );
}

/** 보드 몸체 + 헤더 + 부품. 좌표는 보드 왼쪽 위 (0,0) 기준 */
export function drawBoardBody(pm: PinmapFile, g: BoardGeom, opts: DrawBoardOpts): string {
  const parts: string[] = [];
  const { w, h, cx } = g;
  const wiring = opts.mode === "wiring";
  // 그림자 + 기판
  parts.push(`<rect x="5" y="7" width="${w}" height="${h}" rx="16" fill="#0f172a" opacity="0.18"/>`);
  parts.push(`<rect x="0" y="0" width="${w}" height="${h}" rx="16" fill="${BOARD_FILL}" stroke="${BOARD_EDGE}" stroke-width="2"/>`);

  // USB-C
  const u = g.usb;
  parts.push(`<rect x="${f1(u.x)}" y="${f1(u.y)}" width="${u.w}" height="${u.h}" rx="8" fill="#d1d5db" stroke="#6b7280" stroke-width="2"/>`);
  parts.push(`<rect x="${f1(u.x + 14)}" y="${f1(u.y + 8)}" width="${u.w - 28}" height="10" rx="5" fill="#374151"/>`);
  parts.push(svgText(cx, u.y + u.h - 8, "USB-C", { size: 10.5, bold: true, fill: "#111827", anchor: "middle" }));

  // 로고
  parts.push(svgText(g.title.x, g.title.y - 18, "NUCODE", { size: 12, bold: true, fill: SILK_DIM, anchor: "middle" }));
  parts.push(svgText(g.title.x, g.title.y + 2, pm.board || "NU40DK", { size: 19, bold: true, fill: "#ffffff", anchor: "middle" }));

  // 배터리 커넥터
  const b = g.batt;
  parts.push(`<rect x="${f1(b.x)}" y="${f1(b.y)}" width="${b.w}" height="${b.h}" rx="3" fill="#f3f4f6" stroke="#9ca3af" stroke-width="1.5"/>`);
  parts.push(`<rect x="${f1(b.x + 8)}" y="${f1(b.y + 6)}" width="${b.w - 16}" height="${b.h - 16}" rx="2" fill="#e5e7eb" stroke="#cbd5e1"/>`);
  parts.push(svgText(b.x + b.w / 2, b.y + b.h + 13, "배터리 커넥터", { size: 10.5, bold: true, fill: SILK_DIM, anchor: "middle" }));

  // PWR LED
  parts.push(`<rect x="${f1(g.pwr.x - 6)}" y="${f1(g.pwr.y - 11)}" width="12" height="22" rx="2" fill="#e5e7eb"/>`);
  parts.push(`<rect x="${f1(g.pwr.x - 6)}" y="${f1(g.pwr.y - 5)}" width="12" height="10" fill="#ef4444"/>`);
  parts.push(svgText(g.pwr.x + 12, g.pwr.y, "PWR", { size: 10, bold: true, fill: SILK_DIM }));

  // 버튼 S1~S4
  for (const bt of g.buttons) {
    const hl = opts.highlight?.has(bt.pin.name);
    if (hl) parts.push(`<rect x="${f1(bt.x - 30)}" y="${f1(bt.y - 19)}" width="60" height="52" rx="8" fill="${HIGHLIGHT_COLOR}" opacity="0.55"/>`);
    const short = onboardShort(bt.pin.onboard_use ?? bt.pin.name).replace(/^버튼\s*/, "");
    parts.push(tactile(bt.x, bt.y, 26, short));
    parts.push(svgText(bt.x, bt.y + 23, `${short} · ${bt.pin.arduino_pin ?? ""}`, { size: 11, bold: true, fill: SILK, anchor: "middle" }));
  }
  // LED
  if (g.leds.length) {
    parts.push(svgText(g.leds[0].x + ((g.leds.length - 1) * 26) / 2, g.ledTitleY, "LED", { size: 10.5, bold: true, fill: SILK_DIM, anchor: "middle" }));
    for (const l of g.leds) {
      const hl = opts.highlight?.has(l.pin.name);
      if (hl) parts.push(`<rect x="${f1(l.x - 13)}" y="${f1(l.y - 14)}" width="26" height="58" rx="6" fill="${HIGHLIGHT_COLOR}" opacity="0.6"/>`);
      parts.push(`<rect x="${f1(l.x - 6)}" y="${f1(l.y - 10)}" width="12" height="20" rx="2" fill="#e5e7eb"/>`);
      parts.push(`<rect x="${f1(l.x - 6)}" y="${f1(l.y - 4)}" width="12" height="8" fill="${l.color}"/>`);
      parts.push(svgText(l.x, l.y + 19, onboardShort(l.pin.onboard_use ?? l.pin.name), { size: 9.5, bold: true, fill: SILK, anchor: "middle" }));
      parts.push(svgText(l.x, l.y + 32, String(l.pin.arduino_pin ?? ""), { size: 10.5, bold: true, fill: SILK, anchor: "middle" }));
    }
  }
  // 디버그 커넥터
  const d = g.debug;
  parts.push(`<rect x="${f1(d.x)}" y="${f1(d.y)}" width="${d.w}" height="${d.h}" rx="3" fill="#111827" stroke="#4b5563" stroke-width="1.5"/>`);
  parts.push(`<rect x="${f1(d.x + 10)}" y="${f1(d.y + 9)}" width="${d.w - 20}" height="${d.h - 18}" rx="2" fill="#030712" stroke="#374151"/>`);
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 2; j++) parts.push(`<rect x="${f1(d.x + 30 + i * 14)}" y="${f1(d.y + 17 + j * 11)}" width="5" height="5" fill="${PAD}"/>`);
  parts.push(svgText(d.x + d.w / 2, d.y + d.h + 13, "디버그 커넥터", { size: 10.5, bold: true, fill: SILK_DIM, anchor: "middle" }));
  // RESET (S5)
  if (g.reset) {
    const r = g.reset;
    const hl = opts.highlight?.has(r.pin.name);
    if (hl) parts.push(`<rect x="${f1(r.x - 30)}" y="${f1(r.y - 19)}" width="60" height="52" rx="8" fill="${HIGHLIGHT_COLOR}" opacity="0.55"/>`);
    parts.push(tactile(r.x, r.y, 26, "S5"));
    parts.push(svgText(r.x, r.y + 23, "RESET", { size: 11, bold: true, fill: "#fca5a5", anchor: "middle" }));
  }
  // nRF52840 모듈 (금속 캔 + 안테나)
  const m = g.module;
  parts.push(`<rect x="${f1(m.x)}" y="${f1(m.y)}" width="${m.w}" height="${m.h}" rx="5" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>`);
  parts.push(`<rect x="${f1(m.x + 6)}" y="${f1(m.y + 6)}" width="${m.w - 12}" height="${f1(m.h * 0.66)}" rx="4" fill="#e5e7eb" stroke="#cbd5e1"/>`);
  parts.push(svgText(m.x + m.w / 2, m.y + m.h * 0.3, "nRF52840", { size: 15, bold: true, fill: "#111827", anchor: "middle" }));
  parts.push(svgText(m.x + m.w / 2, m.y + m.h * 0.3 + 20, "모듈", { size: 11, fill: "#475569", anchor: "middle" }));
  parts.push(`<rect x="${f1(m.x + 6)}" y="${f1(m.y + m.h * 0.66 + 12)}" width="${m.w - 12}" height="${f1(m.h * 0.34 - 18)}" rx="3" fill="#f1f5f9"/>`);
  parts.push(svgText(m.x + m.w / 2, m.y + m.h * 0.83 + 2, "안테나 (가리지 마세요)", { size: 9.5, fill: "#64748b", anchor: "middle" }));

  // SWD 보조 헤더 (1.27 mm)
  if (g.swd) {
    const ss = g.spots.filter((s) => s.kind === "swd");
    parts.push(svgText(g.swd.x, g.swd.titleY, "SWD", { size: 10, bold: true, fill: SILK_DIM, anchor: "middle" }));
    for (const s of ss) {
      const role = pinRole(s.pin);
      const dim = opts.dimKeys?.has(s.key);
      parts.push(
        `<g class="pin" data-pin="${esc(s.pin?.name ?? s.name)}" data-key="${esc(s.key)}" data-pos="${esc(s.posText)}" data-cats="${esc(pinCats(s.pin).join(" "))}"${dim ? ` opacity="0.3"` : ""}>` +
          `<title>${esc(`${s.pin ? friendlyName(pm, s.pin) : s.name} — ${s.posText} (1.27mm, 디버거 전용)`)}</title>` +
          `<circle cx="${f1(s.x)}" cy="${f1(s.y)}" r="5" fill="${PAD}"/><circle cx="${f1(s.x)}" cy="${f1(s.y)}" r="2.6" fill="${role === "digital" ? "#ffffff" : ROLE_COLOR[role]}"/>` +
          (wiring ? "" : svgText(s.x - 10, s.y, s.pin?.name === "3V3" ? "3V3" : s.name.replace(/^P0\.18$/, "RST"), { size: 9, fill: SILK, anchor: "end" })) +
          `</g>`,
      );
    }
  }

  // Qwiic 커넥터
  if (g.qwiic) {
    const q = g.qwiic;
    const ss = g.spots.filter((s) => s.kind === "qwiic");
    parts.push(`<rect x="${f1(q.x)}" y="${f1(q.y)}" width="${f1(q.w)}" height="${q.h}" rx="3" fill="#f8fafc" stroke="#9ca3af" stroke-width="1.5"/>`);
    parts.push(svgText(q.x + q.w / 2, q.captionY + 2, "Qwiic (I2C)", { size: 11, bold: true, fill: "#7dd3fc", anchor: "middle" }));
    for (const s of ss) {
      const role = pinRole(s.pin);
      const hl = (s.pin && opts.highlight?.has(s.pin.name)) || opts.highlightKeys?.has(s.key);
      const conn = opts.connected?.get(s.key);
      const dim = opts.dimKeys?.has(s.key);
      const lb = s.pin ? (s.pin.functions.includes("GND") || s.pin.functions.includes("POWER") ? s.pin.name : keyAlias(pm, s.pin) ?? s.pin.name) : s.name;
      parts.push(
        `<g class="pin" data-pin="${esc(s.pin?.name ?? s.name)}" data-key="${esc(s.key)}" data-pos="${esc(s.posText)}" data-cats="${esc(pinCats(s.pin).join(" "))}"${dim ? ` opacity="0.3"` : ""}>` +
          `<title>${esc(`${s.pin ? friendlyName(pm, s.pin) : s.name} — ${s.posText}`)}</title>` +
          (hl ? `<rect x="${f1(s.x - 11)}" y="${f1(s.y - 11)}" width="22" height="22" rx="4" fill="${HIGHLIGHT_COLOR}" opacity="0.85"/>` : "") +
          `<rect x="${f1(s.x - 6)}" y="${f1(s.y - 6)}" width="12" height="12" rx="2" fill="${role === "digital" ? "#e2e8f0" : ROLE_COLOR[role]}" stroke="${conn ? "#0f172a" : "#ffffff"}" stroke-width="${conn ? 2 : 1}"/>` +
          svgText(s.x, q.labelY, lb, { size: 9.5, bold: true, fill: SILK, anchor: "middle" }) +
          `</g>`,
      );
    }
  }

  // 헤더 핀
  for (const s of g.spots) {
    if (s.kind !== "left" && s.kind !== "right") continue;
    const dim = opts.dimKeys?.has(s.key);
    const hl = (s.pin && opts.highlight?.has(s.pin.name)) || opts.highlightKeys?.has(s.key);
    const conn = opts.connected?.get(s.key);
    const dot = drawPinDot(s, { highlight: !!hl && !wiring, ring: conn ? "#ffffff" : hl ? HIGHLIGHT_COLOR : undefined });
    const inward = s.kind === "left" ? 1 : -1;
    let label: string;
    if (!wiring) {
      label = svgText(s.x + inward * 19, s.y, String(s.index + 1), { size: 10, fill: "#7dd3fc", anchor: s.kind === "left" ? "start" : "end" });
    } else {
      const role = pinRole(s.pin);
      const col = role === "reserved" || role === "swd" ? "#fca5a5" : conn ? "#ffffff" : SILK_DIM;
      label = svgText(s.x + inward * 19, s.y, silkLabel(s), { size: 11, bold: !!conn, fill: col, anchor: s.kind === "left" ? "start" : "end" });
    }
    const tip = s.pin ? `${friendlyName(pm, s.pin)} — ${s.posText}` : `${s.name} — ${s.posText}`;
    parts.push(
      `<g class="pin" data-pin="${esc(s.pin?.name ?? s.name)}" data-key="${esc(s.key)}" data-pos="${esc(s.posText)}" data-cats="${esc(pinCats(s.pin).join(" "))}"${dim ? ` opacity="0.3"` : ""}><title>${esc(tip)}</title>${dot}${label}</g>`,
    );
  }
  return parts.join("\n");
}


/* ------------------------------------------------------------------ */
/* 핀맵 SVG (render_pinout)                                           */
/* ------------------------------------------------------------------ */

export interface PinoutOpts {
  title?: string;
  /** 강조할 핀 이름 (BoardPin.name) */
  highlight?: string[];
  filter?: FilterKey;
  /** HTML 삽입용: 정적 흐림 처리 없이 그리고 JS가 상태를 바꾼다 */
  interactive?: boolean;
}

export interface SvgResult {
  svg: string;
  width: number;
  height: number;
}

const NAME_W = 58;
const NUM_W = 34;
const TAG_GAP = 4;

function rowLayout(pm: PinmapFile, s: Spot): { tags: Tag[]; widths: number[]; total: number } {
  const p = s.pin;
  const tags: Tag[] = [];
  const widths: number[] = [];
  if (!p) {
    tags.push({ text: s.name, kind: "name" });
    widths.push(Math.max(NAME_W, tagWidth(tags[0])));
  } else {
    const role = pinRole(p);
    const nameKind: TagKind = role === "power" ? "power" : role === "gnd" ? "gnd" : "name";
    tags.push({ text: p.name, kind: nameKind });
    widths.push(Math.max(NAME_W, tagWidth(tags[0])));
    if (p.arduino_pin !== null && p.arduino_pin !== undefined) {
      tags.push({ text: String(p.arduino_pin), kind: "num" });
      widths.push(NUM_W);
    }
    for (const t of functionTags(pm, p)) {
      tags.push(t);
      widths.push(tagWidth(t));
    }
  }
  const total = widths.reduce((a, b) => a + b, 0) + TAG_GAP * (widths.length - 1);
  return { tags, widths, total };
}

export function renderPinoutSvg(pm: PinmapFile, opts: PinoutOpts = {}): SvgResult {
  const g = boardGeometry(pm);
  const hlNames = new Set(opts.highlight ?? []);
  const filter = opts.filter && opts.filter !== "all" ? opts.filter : undefined;

  // 정적 흐림: 필터 > 강조 순
  const dimKeys = new Set<string>();
  if (!opts.interactive) {
    for (const s of g.spots) {
      if (filter) {
        if (!pinCats(s.pin).includes(filter)) dimKeys.add(s.key);
      } else if (hlNames.size) {
        if (!s.pin || !hlNames.has(s.pin.name)) dimKeys.add(s.key);
      }
    }
  }

  const leftSpots = g.spots.filter((s) => s.kind === "left");
  const rightSpots = g.spots.filter((s) => s.kind === "right");
  const rows = new Map<string, ReturnType<typeof rowLayout>>();
  for (const s of [...leftSpots, ...rightSpots]) rows.set(s.key, rowLayout(pm, s));
  const maxL = Math.max(120, ...leftSpots.map((s) => rows.get(s.key)!.total));
  const maxR = Math.max(120, ...rightSpots.map((s) => rows.get(s.key)!.total));
  const LEAD = 18; // 보드 가장자리 → 첫 태그
  const ICON = 26; // 금지 아이콘 자리
  const MARGIN = 28;
  const boardX = MARGIN + ICON + maxL + LEAD;
  const T0 = opts.interactive ? -40 : 0; // HTML에 넣을 때는 큰 제목을 생략 (페이지 제목과 중복)
  const boardY = 150 + T0;
  const width = Math.ceil(boardX + g.w + LEAD + maxR + ICON + MARGIN);

  const parts: string[] = [];
  // 제목
  const title = opts.title?.trim() || `${pm.board || "NU40DK"} 핀맵`;
  if (!opts.interactive) parts.push(svgText(MARGIN, 34, title, { size: 26, bold: true, fill: "#0f172a" }));
  parts.push(
    svgText(MARGIN, 66 + T0, "USB-C가 위쪽을 보게 보드를 놓고 보세요.  흰 칸 = 칩 핀 이름,  검은 칸 = 코드에서 쓰는 번호,  파란 작은 숫자 = 위에서 몇 번째 핀", {
      size: 14,
      fill: "#334155",
    }),
  );
  const sub2 = filter
    ? `지금 표시: ${FILTERS.find((f) => f.key === filter)?.label ?? filter} 핀만 진하게`
    : hlNames.size
      ? `노란색으로 표시한 핀: ${[...hlNames].join(", ")}`
      : "색깔 = 핀의 역할 (아래 범례 참고).  빨간 X 핀은 쓰지 마세요.";
  parts.push(svgText(MARGIN, 92 + T0, sub2, { size: 14, bold: true, fill: hlNames.size || filter ? "#a16207" : "#334155" }));

  // 헤더 위 라벨
  const lt = svgText(boardX + g.leftX, boardY - 28, "왼쪽 헤더", { size: 13, bold: true, fill: "#334155", anchor: "middle" });
  const rt = svgText(boardX + g.rightX, boardY - 28, "오른쪽 헤더", { size: 13, bold: true, fill: "#334155", anchor: "middle" });
  parts.push(lt, rt);

  // 보드
  parts.push(`<g transform="translate(${f1(boardX)},${f1(boardY)})">`);
  parts.push(drawBoardBody(pm, g, { mode: "pinout", highlight: hlNames, dimKeys }));
  parts.push(`</g>`);

  // 라벨 행
  for (const s of [...leftSpots, ...rightSpots]) {
    const row = rows.get(s.key)!;
    const y = boardY + s.y;
    const isLeft = s.kind === "left";
    const pinX = boardX + s.x;
    const edgeX = isLeft ? boardX : boardX + g.w;
    const startX = isLeft ? edgeX - LEAD : edgeX + LEAD;
    const hl = !!(s.pin && hlNames.has(s.pin.name));
    const dim = dimKeys.has(s.key);
    const reserved = s.pin?.status === "reserved";
    const seg: string[] = [];
    // 강조 띠
    if (hl) {
      const x0 = isLeft ? startX - row.total - 8 : pinX - 14;
      const x1 = isLeft ? pinX + 14 : startX + row.total + 8;
      seg.push(`<rect x="${f1(x0)}" y="${f1(y - 14)}" width="${f1(x1 - x0)}" height="28" rx="14" fill="${HIGHLIGHT_COLOR}" opacity="0.55"/>`);
    }
    // 핀 → 라벨 연결선
    seg.push(`<line x1="${f1(isLeft ? pinX - 10 : pinX + 10)}" y1="${f1(y)}" x2="${f1(startX)}" y2="${f1(y)}" stroke="${reserved ? "#ef4444" : "#94a3b8"}" stroke-width="1.5"${reserved ? ` stroke-dasharray="3 3"` : ""}/>`);
    // 태그: 오른쪽은 왼→오, 왼쪽은 오→왼 (이름이 항상 보드 쪽)
    let x = startX;
    row.tags.forEach((t, i) => {
      const w = row.widths[i];
      const tx = isLeft ? x - w : x;
      seg.push(drawTag(t, tx, y, w));
      x = isLeft ? x - w - TAG_GAP : x + w + TAG_GAP;
    });
    if (reserved) {
      const x0 = isLeft ? startX - row.total : startX;
      seg.push(`<line x1="${f1(x0 - 3)}" y1="${f1(y)}" x2="${f1(x0 + row.total + 3)}" y2="${f1(y)}" stroke="#dc2626" stroke-width="2.4"/>`);
      seg.push(noEntryIcon(isLeft ? startX - row.total - 15 : startX + row.total + 15, y, 9));
    }
    const p = s.pin;
    const tip = p ? `${friendlyName(pm, p)} — ${s.posText}${p.restrictions ? " — " + p.restrictions : ""}` : s.name;
    parts.push(
      `<g class="pin" data-pin="${esc(p?.name ?? s.name)}" data-key="${esc(s.key)}" data-pos="${esc(s.posText)}" data-cats="${esc(pinCats(p).join(" "))}"${dim ? ` opacity="0.3"` : ""}><title>${esc(tip)}</title>${seg.join("")}</g>`,
    );
  }

  // 범례
  let ly = boardY + g.h + 44;
  const leg = legendSvg(MARGIN, ly, width - 2 * MARGIN);
  parts.push(leg.svg);
  ly += leg.height;
  parts.push(svgText(MARGIN, ly + 8, `${pm.board} 핀맵 v${pm.version} · 보드 설정(FQBN) ${pm.fqbn} · 모든 GPIO는 3.3V 전용, PWM 가능`, { size: 12, fill: "#64748b" }));
  const height = Math.ceil(ly + 30);
  return { svg: svgDoc(width, height, parts.join("\n"), title), width, height };
}

/** 색 범례 (핀맵·배선도 공용) */
export function legendSvg(x: number, y: number, maxW: number): { svg: string; height: number } {
  const items: { label: string; draw: (cx: number, cy: number) => string }[] = [];
  const dot = (fill: string, extra = "") => (cx: number, cy: number) =>
    `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="8" fill="${fill}" stroke="#334155" stroke-width="1.2"/>` + extra.replace(/CX/g, f1(cx)).replace(/CY/g, f1(cy));
  const roles: Role[] = ["power", "gnd", "i2c", "spi", "uart", "adc", "digital", "onboard"];
  for (const r of roles) items.push({ label: ROLE_LABEL[r], draw: r === "digital" ? dot("#ffffff", `<circle cx="CX" cy="CY" r="3" fill="#475569"/>`) : dot(ROLE_COLOR[r]) });
  items.push({
    label: "주의 (설정·확인 필요)",
    draw: (cx, cy) => `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="10.5" fill="none" stroke="#fb923c" stroke-width="2.6" stroke-dasharray="4 2.5"/><circle cx="${f1(cx)}" cy="${f1(cy)}" r="6.5" fill="#ffffff" stroke="#334155"/>`,
  });
  items.push({ label: "사용 금지 (X 표시)", draw: (cx, cy) => noEntryIcon(cx, cy, 9) });
  const parts: string[] = [];
  parts.push(`<rect x="${f1(x)}" y="${f1(y)}" width="${f1(maxW)}" height="10" fill="none"/>`);
  parts.push(svgText(x, y + 8, "범례 (색 = 핀의 역할)", { size: 15, bold: true, fill: "#0f172a" }));
  let cx = x;
  let cy = y + 38;
  const colW = Math.max(...items.map((i) => textWidth(i.label, 13.5) + 40));
  for (const it of items) {
    if (cx + colW > x + maxW) {
      cx = x;
      cy += 30;
    }
    parts.push(it.draw(cx + 10, cy));
    parts.push(svgText(cx + 26, cy, it.label, { size: 13.5, fill: "#1e293b" }));
    cx += colW;
  }
  return { svg: parts.join(""), height: cy - y + 28 };
}

export function svgDoc(width: number, height: number, body: string, title?: string): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}">`,
    title ? `<title>${esc(title)}</title>` : "",
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    body,
    `</svg>`,
  ].join("\n");
}
