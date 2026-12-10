/**
 * NU40DK 공식 보드 그림(NUCODE 공개 핀아웃, knowledge/board/pinout.png) 위에 표시를 덧그린다.
 *
 * 규칙: 핀 배열·핀 위치·핀 연결을 학생에게 보여줄 때는 이 공식 그림을 기준으로 삼는다 (서버 안내문 참고).
 *  - 원본 그림은 고치지 않는다. 바깥쪽에 코드 번호(Arduino 번호)·아날로그 이름·사용 금지 표시를 붙이고,
 *    강조할 핀에는 색 테두리, 배선이면 연결 번호와 모듈 핀 이름을 붙인다.
 *  - 좌표는 810×1048 원본에서 잰 값(2026-12-10). 그림을 바꾸면 OFFICIAL 상수를 다시 재야 한다
 *    (test/render.test.mjs가 그림 크기를 확인한다).
 */
import fs from "node:fs";
import path from "node:path";
import { knowledgeDir } from "../core/paths.js";
import type { BoardPin, PinmapFile } from "../core/types.js";
import { FONT, ellipsize, f1, findHeader, keyAlias, noEntryIcon, pinByHeaderName, pinCats, svgText, textWidth, type FilterKey } from "./board.js";

/** 원본 그림 기준 좌표 (px) */
export const OFFICIAL = {
  file: "board/pinout.png",
  w: 810,
  h: 1048,
  leftX: 381,
  rightX: 599.5,
  firstY: 83.9,
  pitch: 30.767,
  rows: 31,
  /** 핀 패드 + 회색 이름표를 감싸는 범위 */
  leftBox: [299, 394] as const,
  rightBox: [586, 684] as const,
  qwiic: { x: 502, y: 405, w: 73, h: 36, pinX: [520, 532.5, 545, 557.5], pinY: 419 },
  swd: { x: 409, ys: [957, 972.5, 988, 1003, 1018] },
  /** 그림에 적힌 LED 이름: LED0=P0.13 … LED3=P0.16 */
  leds: { "P0.13": 574, "P0.14": 555, "P0.15": 535, "P0.16": 516 } as Record<string, number>,
  ledY: 540,
  buttons: { "P0.11": 455, "P0.12": 512, "P0.24": 569, "P0.25": 626, "P0.18": 752 } as Record<string, number>,
  buttonX: 430,
  bg: "#f2f2f2",
};

let cache: { b64: string } | null | undefined;

/** 공식 그림 PNG 경로 (없으면 null) */
export function officialImagePath(): string | null {
  try {
    const p = path.join(knowledgeDir(), OFFICIAL.file);
    return fs.existsSync(p) ? p : null;
  } catch {
    return null;
  }
}

/** 공식 그림 base64 (없으면 null) */
export function officialImageBase64(): string | null {
  if (cache !== undefined) return cache?.b64 ?? null;
  const p = officialImagePath();
  cache = p ? { b64: fs.readFileSync(p).toString("base64") } : null;
  return cache?.b64 ?? null;
}

/* ------------------------------------------------------------------ */

export interface OfficialMark {
  /** 헤더 종류와 위치. index는 위→아래 0부터 (qwiic은 1→4번 = 0~3) */
  kind: "left" | "right" | "qwiic" | "swd";
  index: number;
  color: string;
  /** 동그라미 안 숫자 (배선 순서) */
  badge?: string | number;
  /** 동그라미 옆 이름 (예: 'DHT11 · DATA') */
  label?: string;
}

export interface OfficialOpts {
  title: string;
  subtitle?: string;
  marks?: OfficialMark[];
  /** 이 종류의 핀에 테두리 (render_pinout filter) */
  filter?: FilterKey;
}

export interface OfficialSvg {
  svg: string;
  width: number;
  height: number;
}

const TOP = 78; // 제목 영역
const RIGHT_EXTRA = 240; // 오른쪽 이름표 영역
const BOTTOM = 44;

const rowY = (i: number) => TOP + OFFICIAL.firstY + i * OFFICIAL.pitch;

function isLight(hex: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 165;
}

function chip(x: number, y: number, w: number, text: string, fill: string, fg = "#ffffff"): string {
  return (
    `<rect x="${f1(x)}" y="${f1(y - 10)}" width="${f1(w)}" height="20" rx="4" fill="${fill}"/>` +
    svgText(x + w / 2, y, text, { size: 12, bold: true, fill: fg, anchor: "middle" })
  );
}

/** 번호 배지 폭 (두 글자까지는 동그라미, 더 길면 알약 모양) */
function badgeWidth(text: string, r = 11): number {
  return text.length <= 2 ? r * 2 : Math.ceil(textWidth(text, r * 1.05, true) + 12);
}

function badgeSvg(cx: number, cy: number, text: string, color: string, r = 11): string {
  const fg = isLight(color) ? "#111827" : "#ffffff";
  const w = badgeWidth(text, r);
  const shape =
    text.length <= 2
      ? `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${r}" fill="${color}" stroke="#ffffff" stroke-width="2"/>`
      : `<rect x="${f1(cx - w / 2)}" y="${f1(cy - r)}" width="${w}" height="${r * 2}" rx="${r}" fill="${color}" stroke="#ffffff" stroke-width="2"/>`;
  return shape + svgText(cx, cy, text, { size: r * 1.05, bold: true, fill: fg, anchor: "middle" });
}

function labelPill(x: number, y: number, text: string, color: string, anchor: "start" | "end", maxW: number): string {
  const t = ellipsize(text, 12.5, maxW - 16, true);
  const w = Math.ceil(textWidth(t, 12.5, true) + 16);
  const x0 = anchor === "start" ? x : x - w;
  return (
    `<rect x="${f1(x0)}" y="${f1(y - 11)}" width="${w}" height="22" rx="11" fill="#ffffff" stroke="${color}" stroke-width="2"/>` +
    svgText(x0 + w / 2, y, t, { size: 12.5, bold: true, fill: "#0f172a", anchor: "middle" })
  );
}

/**
 * 공식 그림 + 코드 번호 + 표시.
 * 그림 파일이 없으면 null (호출한 쪽은 기존 그림만 보여 준다).
 */
export function renderOfficialSvg(pm: PinmapFile, opts: OfficialOpts): OfficialSvg | null {
  const b64 = officialImageBase64();
  if (!b64) return null;
  const W = OFFICIAL.w + RIGHT_EXTRA;
  const H = TOP + OFFICIAL.h + BOTTOM;
  const out: string[] = [];
  out.push(`<rect width="${W}" height="${H}" fill="${OFFICIAL.bg}"/>`);
  out.push(`<image x="0" y="${TOP}" width="${OFFICIAL.w}" height="${OFFICIAL.h}" href="data:image/png;base64,${b64}"/>`);
  out.push(svgText(24, 30, opts.title, { size: 24, bold: true }));
  out.push(
    svgText(24, 58, opts.subtitle ?? "USB-C가 위로 가게 놓고 보세요 · 검은 칸 = 코드 번호 · 초록 칸 = 아날로그 이름 · 빨간 표시 = 쓰지 마세요", {
      size: 13.5,
      fill: "#334155",
    }),
  );

  const left = findHeader(pm, "left");
  const right = findHeader(pm, "right");
  const filter = opts.filter && opts.filter !== "all" ? opts.filter : undefined;
  const marks = opts.marks ?? [];
  const markedRow = new Set(marks.filter((m) => m.kind === "left" || m.kind === "right").map((m) => `${m.kind}:${m.index}`));

  // 1) 필터 테두리 (마크보다 먼저, 얇게)
  if (filter) {
    for (const [kind, h] of [["left", left], ["right", right]] as const) {
      h?.pins.forEach((nm, i) => {
        const p = pinByHeaderName(pm, nm);
        if (i >= OFFICIAL.rows || !p || !pinCats(p).includes(filter) || markedRow.has(`${kind}:${i}`)) return;
        const [x0, x1] = kind === "left" ? OFFICIAL.leftBox : OFFICIAL.rightBox;
        out.push(`<rect x="${x0}" y="${f1(rowY(i) - 13)}" width="${x1 - x0}" height="26" rx="6" fill="none" stroke="#f59e0b" stroke-width="3"/>`);
      });
    }
  }

  // 2) 코드 번호 칩 (원본 이름표 바깥쪽)
  for (const [kind, h] of [["left", left], ["right", right]] as const) {
    h?.pins.forEach((nm, i) => {
      if (i >= OFFICIAL.rows) return;
      const p = pinByHeaderName(pm, nm);
      if (!p) return;
      const y = rowY(i);
      const inner = kind === "left" ? OFFICIAL.leftBox[0] - 4 : OFFICIAL.rightBox[1] + 4;
      if (p.status === "reserved") {
        // 핀 구멍 위에 금지 표시 (왼쪽 P0.18/RST·SWCLK·SWDIO 이름표는 넓고, 아래에는 SWD 확대 그림이 있어 바깥은 좁다)
        out.push(noEntryIcon(kind === "left" ? OFFICIAL.leftX : OFFICIAL.rightX, y, 9));
        return;
      }
      if (p.arduino_pin === null || p.arduino_pin === undefined) return;
      const num = String(p.arduino_pin);
      const w = 26;
      const x = kind === "left" ? inner - w : inner;
      out.push(chip(x, y, w, num, "#1e293b"));
      const a = p.analog;
      if (a) {
        const aw = 26;
        out.push(chip(kind === "left" ? x - aw - 3 : x + w + 3, y, aw, a, "#16a34a"));
      }
    });
  }

  // 3) 표시 (테두리 + 번호 + 이름)
  const qwiicMarks: OfficialMark[] = [];
  for (const m of marks) {
    if (m.kind === "qwiic") {
      qwiicMarks.push(m);
      continue;
    }
    if (m.kind === "swd") {
      const y = TOP + (OFFICIAL.swd.ys[m.index] ?? OFFICIAL.swd.ys[0]);
      out.push(`<circle cx="${OFFICIAL.swd.x}" cy="${f1(y)}" r="9" fill="none" stroke="${m.color}" stroke-width="3"/>`);
      if (m.badge !== undefined) out.push(badgeSvg(OFFICIAL.swd.x - 22, y, String(m.badge), m.color, 9));
      continue;
    }
    if (m.index < 0 || m.index >= OFFICIAL.rows) continue;
    const y = rowY(m.index);
    const [x0, x1] = m.kind === "left" ? OFFICIAL.leftBox : OFFICIAL.rightBox;
    const stroke = isLight(m.color) ? "#a16207" : m.color;
    out.push(`<rect x="${x0}" y="${f1(y - 13)}" width="${x1 - x0}" height="26" rx="6" fill="none" stroke="#ffffff" stroke-width="6.5"/>`);
    out.push(`<rect x="${x0}" y="${f1(y - 13)}" width="${x1 - x0}" height="26" rx="6" fill="none" stroke="${m.color}" stroke-width="3.5"/>`);
    if (stroke !== m.color) out.push(`<rect x="${x0 - 2}" y="${f1(y - 15)}" width="${x1 - x0 + 4}" height="30" rx="7" fill="none" stroke="${stroke}" stroke-width="1"/>`);
    // 번호·이름은 코드 번호 칩 바깥쪽에
    const outer = m.kind === "left" ? x0 - 4 - 26 - 3 - 26 - 6 : x1 + 4 + 26 + 3 + 26 + 6;
    let x = outer;
    if (m.badge !== undefined) {
      const bw = badgeWidth(String(m.badge));
      const cx = m.kind === "left" ? x - bw / 2 : x + bw / 2;
      out.push(badgeSvg(cx, y, String(m.badge), m.color));
      x = m.kind === "left" ? x - bw - 4 : x + bw + 4;
    }
    if (m.label) out.push(labelPill(x, y, m.label, stroke, m.kind === "left" ? "end" : "start", m.kind === "left" ? x - 8 : W - x - 8));
  }

  if (qwiicMarks.length) {
    const q = OFFICIAL.qwiic;
    const color = "#2563eb"; // 케이블 하나에 4색이 다 들어 있으니 I2C 색(파랑)으로
    out.push(`<rect x="${q.x - 4}" y="${f1(TOP + q.y - 4)}" width="${q.w + 8}" height="${q.h + 8}" rx="6" fill="none" stroke="#ffffff" stroke-width="6"/>`);
    out.push(`<rect x="${q.x - 4}" y="${f1(TOP + q.y - 4)}" width="${q.w + 8}" height="${q.h + 8}" rx="6" fill="none" stroke="${color}" stroke-width="3"/>`);
    // 연결 번호는 작은 것부터 (커넥터 핀 순서대로 쓰면 '2·1·3·4'처럼 헷갈린다)
    const nums = qwiicMarks
      .filter((m) => m.badge !== undefined)
      .flatMap((m) => String(m.badge).split("·"))
      .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    const text = nums.length ? `Qwiic 케이블 (${nums.join("·")})` : "Qwiic 커넥터";
    const w = Math.ceil(textWidth(text, 11.5, true) + 14);
    const cx = q.x + q.w / 2;
    out.push(`<rect x="${f1(cx - w / 2)}" y="${f1(TOP + q.y - 30)}" width="${w}" height="20" rx="10" fill="#ffffff" stroke="${color}" stroke-width="2"/>`);
    out.push(svgText(cx, TOP + q.y - 20, text, { size: 11.5, bold: true, fill: "#0f172a", anchor: "middle" }));
  }

  // 4) 온보드 LED·버튼: 강조한 핀이 온보드 장치면 그 부품에도 테두리
  for (const m of marks) {
    if (m.kind !== "left" && m.kind !== "right") continue;
    const nm = (m.kind === "left" ? left : right)?.pins[m.index];
    const p = nm ? pinByHeaderName(pm, nm) : undefined;
    if (!p) continue;
    const lx = OFFICIAL.leds[p.name];
    if (lx !== undefined) out.push(`<rect x="${lx - 10}" y="${f1(TOP + OFFICIAL.ledY - 22)}" width="20" height="44" rx="5" fill="none" stroke="${m.color}" stroke-width="3"/>`);
    const by = OFFICIAL.buttons[p.name];
    if (by !== undefined) out.push(`<circle cx="${OFFICIAL.buttonX}" cy="${f1(TOP + by)}" r="23" fill="none" stroke="${m.color}" stroke-width="3"/>`);
  }

  out.push(
    svgText(24, H - 20, `그림: NUCODE 공식 핀아웃 (${pm.board || "NU40DK"}). 그림의 LED0~LED3 = 코드의 PIN_LED1~PIN_LED4(13~16번) · LED는 LOW일 때 켜져요`, {
      size: 12,
      fill: "#64748b",
    }),
  );

  const svg = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`,
    ...out,
    `</svg>`,
  ].join("\n");
  return { svg, width: W, height: H };
}

/** 강조 핀 옆 이름. 온보드 LED는 그림 이름(LED0~3)과 코드 이름(PIN_LED1~4)이 달라 둘 다 적는다 */
function markLabel(pm: PinmapFile, p: BoardPin): string | undefined {
  const alias = keyAlias(pm, p);
  if (!alias || alias === p.name || /^A\d$/.test(alias)) return undefined; // 아날로그 이름은 초록 칸에 이미 있음
  const led = /^LED(\d)$/.exec(alias);
  if (led) return `PIN_LED${led[1]} (그림 LED${Number(led[1]) - 1})`;
  return alias;
}

/** BoardPin 목록 → 공식 그림 표시 (핀이 놓인 모든 헤더 위치. GND처럼 여러 곳이면 모두) */
export function marksForPins(pm: PinmapFile, pins: BoardPin[], color = "#f59e0b"): OfficialMark[] {
  const out: OfficialMark[] = [];
  for (const kind of ["left", "right", "swd"] as const) {
    const h = findHeader(pm, kind);
    h?.pins.forEach((nm, i) => {
      const p = pinByHeaderName(pm, nm);
      if (!p || !pins.some((x) => x.name === p.name)) return;
      // SWD 보조 헤더는 왼쪽 헤더와 같은 핀이 겹친다 — 왼쪽 헤더에 이미 있으면 생략
      if (kind === "swd" && out.some((m) => m.kind === "left" && (findHeader(pm, "left")?.pins[m.index] ?? "") === nm)) return;
      out.push({ kind, index: i, color, label: kind === "swd" ? undefined : markLabel(pm, p) });
    });
  }
  return out;
}
