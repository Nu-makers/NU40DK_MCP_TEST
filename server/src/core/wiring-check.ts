/**
 * 스케치 코드 정적 분석 → 핀 사용 목록과 문제점.
 * 핀맵(knowledge/board/pinmap.json)과 대조해서 금지 핀, ADC 아닌 핀의 analogRead,
 * Uno 습관(A4/A5 I2C, 13번 입력), 중복 사용 등을 찾는다.
 *
 * 정규식 기반 휴리스틱이라 100% 정확하지 않다. 확신이 없을 때는 ⛔ 대신 ⚠️로 알린다.
 */
import { pinmap, resolvePin } from "./knowledge.js";
import type { BoardPin } from "./types.js";

export type Level = "error" | "warn" | "ok";

export interface PinUse {
  /** 해석된 Arduino 핀 번호 (전원 핀이면 null) */
  pin: number | null;
  /** 코드에 적힌 그대로 (예: "ledPin", "A0") */
  expr: string;
  /** 사용자 정의 이름 (예: ledPin) - 같은 핀에 다른 이름이 붙었는지 확인용 */
  symbol?: string;
  /** 학생용 설명 (예: "digitalWrite (출력)") */
  how: string;
  dir: "out" | "in" | "bus" | "power" | "any";
  /** 역할 묶음 (충돌 검사용): 출력, 입력, I2C, DHT ... */
  group: string;
  /** 세부 종류 */
  kind: "pinMode" | "digitalWrite" | "digitalRead" | "analogRead" | "analogWrite" | "interrupt" | "tone" | "pulseIn" | "shift" | "servo" | "lib" | "bus" | "student";
  mode?: string;
  line?: number;
  source: "code" | "student";
}

export interface WiringRow {
  pin: number | null;
  label: string;
  uses: string[];
  level: Level;
  messages: string[];
}

export interface WiringNote {
  level: Level | "info";
  message: string;
}

export interface WiringReport {
  pass: boolean;
  errors: number;
  warnings: number;
  rows: WiringRow[];
  /** 실행 중에 정해져서 검사하지 못한 핀 표현 */
  unresolved: { expr: string; how: string; line?: number }[];
  notes: WiringNote[];
  uses: PinUse[];
  buses: { i2c: boolean; spi: boolean; serial1: boolean; serial2: boolean; usbSerial: boolean };
}

export interface ExtraPin {
  pin: string | number;
  role?: string;
}

/* ------------------------------------------------------------------ */
/* 전처리                                                               */
/* ------------------------------------------------------------------ */

/** 주석 제거 + 문자열 내용 공백 처리 (줄 번호 유지). #include 줄의 "..."는 유지 */
export function stripCode(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  let lineStart = true;
  let inInclude = false;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (lineStart) {
      const rest = src.slice(i, i + 40);
      inInclude = /^\s*#\s*include\b/.test(rest);
    }
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (c === "/" && d === "*") {
      out += "  ";
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        out += src[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < n) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if ((c === '"' || c === "'") && !inInclude) {
      const q = c;
      out += q;
      i++;
      while (i < n && src[i] !== q && src[i] !== "\n") {
        if (src[i] === "\\" && i + 1 < n) {
          out += "  ";
          i += 2;
          continue;
        }
        out += " ";
        i++;
      }
      if (i < n && src[i] === q) {
        out += q;
        i++;
      }
      continue;
    }
    out += c;
    lineStart = c === "\n";
    i++;
  }
  return out;
}

/**
 * 컴파일되지 않는 전처리 블록(#if 0 … #endif, #if 0 … #else 앞부분)을 공백으로 지운다 (줄 번호 유지).
 * stripCode 다음에 호출한다 (주석 안의 #if 는 이미 지워져 있음).
 */
export function stripDisabledBlocks(code: string): string {
  const lines = code.split("\n");
  // #if 단계마다: zero = '#if 0'으로 시작했는지, dead = 지금 가지(branch)가 꺼져 있는지.
  // '#if 0'의 첫 가지만 꺼진 것으로 보고, #else/#elif 가지와 다른 #if 는 모두 검사한다(보수적).
  const stack: { dead: boolean; zero: boolean }[] = [];
  const blank = (i: number) => (lines[i] = " ".repeat(lines[i].length));
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    const ifm = t.match(/^#\s*(if|ifdef|ifndef)\b(.*)$/);
    if (ifm) {
      const zero = ifm[1] === "if" && /^\s*(0|false)\s*$/.test(ifm[2]);
      stack.push({ dead: zero, zero });
      if (zero) blank(i);
      continue;
    }
    if (/^#\s*(else|elif)\b/.test(t) && stack.length) {
      const top = stack[stack.length - 1];
      if (top.zero) {
        top.dead = false;
        blank(i);
      }
      continue;
    }
    if (/^#\s*endif\b/.test(t) && stack.length) {
      if (stack.pop()!.zero) blank(i);
      continue;
    }
    if (stack.some((s) => s.dead)) blank(i);
  }
  return lines.join("\n");
}

/** 정수 리터럴 해석: 10진, 0x(16진), 0b(2진), 0으로 시작(8진). 접미사 u/l 허용 */
export function parseIntLiteral(s: string): number | undefined {
  const t = s.trim().replace(/[uUlL]+$/, "");
  if (/^0[xX][0-9a-fA-F]+$/.test(t)) return parseInt(t.slice(2), 16);
  if (/^0[bB][01]+$/.test(t)) return parseInt(t.slice(2), 2);
  if (/^0[0-7]+$/.test(t)) return parseInt(t.slice(1), 8);
  if (/^(?:0|[1-9]\d*)$/.test(t)) return parseInt(t, 10);
  return undefined;
}

/** 핀 상수처럼 생긴 이름 (대문자 상수식 PIN·LED·BUTTON, A0, D13, P0.13). 모르면 오류로 알려 줄 가치가 있는 이름 */
const PIN_LIKE_NAME = /^(?:A\d+|D\d+|P\d[._]\d+|[A-Z0-9_]*PIN[A-Z0-9_]*|LED_?[A-Z0-9_]*|BUTTON[A-Z0-9_]*|BTN[A-Z0-9_]*)$/;

function lineIndex(code: string): (idx: number) => number {
  const starts = [0];
  for (let i = 0; i < code.length; i++) if (code[i] === "\n") starts.push(i + 1);
  return (idx: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= idx) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/**
 * 최상위 쉼표로 나누기 (괄호·중괄호 안 쉼표 무시).
 * < > 는 비교 연산자(x < 2 ? 11 : 12)와 구별할 수 없어 괄호로 보지 않는다.
 */
export function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if ("([{".includes(ch)) depth++;
    if (")]}".includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** fn( ... ) 호출 찾기 → 인자 목록 */
function findCalls(code: string, re: RegExp): { args: string[]; index: number; match: RegExpExecArray }[] {
  const out: { args: string[]; index: number; match: RegExpExecArray }[] = [];
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m: RegExpExecArray | null;
  while ((m = g.exec(code))) {
    const open = m.index + m[0].length - 1; // 정규식은 '('로 끝나야 함
    if (code[open] !== "(") continue;
    let depth = 0;
    let j = open;
    for (; j < code.length; j++) {
      if (code[j] === "(") depth++;
      else if (code[j] === ")") {
        depth--;
        if (depth === 0) break;
      }
    }
    const inner = code.slice(open + 1, j);
    out.push({ args: splitTop(inner), index: m.index, match: m });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 기호 표 (#define, const int ...)                                     */
/* ------------------------------------------------------------------ */

interface Sym {
  name: string;
  values: string[]; // 배열이면 여러 개
  isArray: boolean;
  stable: boolean; // const/#define 이거나 다시 대입되지 않음
  line: number;
}

const TYPE_RE =
  "(?:(?:static|const|constexpr|volatile|unsigned|signed)\\s+)*(?:int|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|byte|short|long|pin_size_t|size_t|char|unsigned|word|auto)\\b(?:\\s+const\\b)?";

/** for 반복문 변수 → 그 반복문 안에서만 쓰이는 값 목록 (범위 for, 숫자 범위 for) */
interface LoopBinding {
  name: string;
  /** 각 값(핀 표현). 범위 for면 배열 원소, 숫자 for면 숫자 */
  values: string[];
  /** 배열 이름 (범위 for) */
  source?: string;
  /** 반복문 본문 범위 (코드 인덱스) */
  start: number;
  end: number;
}

/** idx 위치의 '(' 와 짝인 ')' 위치 */
function matchParen(code: string, open: number, o = "(", c = ")"): number {
  let depth = 0;
  for (let j = open; j < code.length; j++) {
    if (code[j] === o) depth++;
    else if (code[j] === c) {
      depth--;
      if (depth === 0) return j;
    }
  }
  return code.length - 1;
}

/** for 헤더 다음의 본문 끝 위치: { } 블록이거나 다음 ; 까지(한 줄 문장) */
function loopBodyEnd(code: string, afterHeader: number): number {
  let k = afterHeader;
  while (k < code.length && /\s/.test(code[k])) k++;
  if (code[k] === "{") return matchParen(code, k, "{", "}");
  let depth = 0;
  for (; k < code.length; k++) {
    const ch = code[k];
    if (ch === "(" || ch === "{" || ch === "[") depth++;
    else if (ch === ")" || ch === "}" || ch === "]") depth--;
    else if (ch === ";" && depth <= 0) return k;
  }
  return code.length - 1;
}

function collectLoops(code: string): { range: LoopBinding[]; numeric: { name: string; init: string; op: string; bound: string; step: number; start: number; end: number }[] } {
  const range: LoopBinding[] = [];
  const numeric: { name: string; init: string; op: string; bound: string; step: number; start: number; end: number }[] = [];
  const re = /\bfor\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const open = m.index + m[0].length - 1;
    const close = matchParen(code, open);
    const header = code.slice(open + 1, close);
    const end = loopBodyEnd(code, close + 1);
    if (!header.includes(";")) {
      // 범위 for: for (auto pin : LEDS) / for (const uint8_t &p : {13, 14})
      const colon = header.search(/(?<!:):(?!:)/);
      if (colon < 0) continue;
      const left = header.slice(0, colon).trim();
      const right = header.slice(colon + 1).trim();
      const nm = left.match(/([A-Za-z_]\w*)\s*$/);
      if (!nm) continue;
      const brace = right.match(/^\{([\s\S]*)\}$/);
      if (brace) range.push({ name: nm[1], values: splitTop(brace[1]), start: close, end });
      else if (/^[A-Za-z_]\w*$/.test(right)) range.push({ name: nm[1], values: [], source: right, start: close, end });
      continue;
    }
    // 숫자 범위 for: for (int p = 2; p <= 5; p++)
    const [init, cond, inc] = header.split(";").map((s) => s.trim());
    const im = init?.match(/(?:^|\s)([A-Za-z_]\w*)\s*=\s*([^,]+)$/);
    if (!im) continue;
    const name = im[1];
    const cm = cond?.match(new RegExp(`^${name}\\s*(<=|<|>=|>|!=)\\s*(.+)$`));
    if (!cm) continue;
    let step = 0;
    if (new RegExp(`^(?:\\+\\+\\s*${name}|${name}\\s*\\+\\+)$`).test(inc ?? "")) step = 1;
    else if (new RegExp(`^(?:--\\s*${name}|${name}\\s*--)$`).test(inc ?? "")) step = -1;
    else {
      const sm = (inc ?? "").match(new RegExp(`^${name}\\s*([+-])=\\s*(\\d+)$`));
      if (sm) step = (sm[1] === "+" ? 1 : -1) * Number(sm[2]);
    }
    if (!step) continue;
    numeric.push({ name, init: im[2].trim(), op: cm[1], bound: cm[2].trim(), step, start: close, end });
  }
  return { range, numeric };
}

function collectSymbols(code: string, lineOf: (i: number) => number): { syms: Map<string, Sym>; declared: Set<string> } {
  const syms = new Map<string, Sym>();
  const declared = new Set<string>();
  const multi = new Set<string>();
  const add = (s: Sym) => {
    const prev = syms.get(s.name);
    if (prev && prev.values.join(",") !== s.values.join(",")) multi.add(s.name);
    syms.set(s.name, s);
  };

  // #define NAME value
  const defRe = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)(?!\()[ \t]+([^\n]+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = defRe.exec(code))) {
    const v = m[2].trim();
    add({ name: m[1], values: [v], isArray: false, stable: true, line: lineOf(m.index) });
    declared.add(m[1]);
  }
  // #define ON(p) digitalWrite(p, LOW) → 매크로 매개변수 p는 실행 중에 정해지는 값
  const macroRe = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)\(([^)]*)\)/gm;
  while ((m = macroRe.exec(code))) {
    declared.add(m[1]);
    for (const p of m[2].split(",")) if (/^\s*[A-Za-z_]\w*\s*$/.test(p)) declared.add(p.trim());
  }
  // enum { BUZZER = 7, FAN } (값 없는 항목은 앞 값 + 1)
  const enumRe = /\benum\s+(?:class\s+|struct\s+)?(?:[A-Za-z_]\w*\s*)?(?::\s*[\w\s]+?)?\{([^{}]*)\}/g;
  while ((m = enumRe.exec(code))) {
    let next = 0;
    for (const item of splitTop(m[1])) {
      const em = item.match(/^([A-Za-z_]\w*)\s*(?:=\s*([\s\S]+))?$/);
      if (!em) continue;
      declared.add(em[1]);
      let v = next;
      if (em[2] !== undefined) {
        const lit = parseIntLiteral(em[2]);
        if (lit === undefined) {
          add({ name: em[1], values: [em[2].trim()], isArray: false, stable: true, line: lineOf(m.index) });
          next = NaN;
          continue;
        }
        v = lit;
      }
      if (Number.isNaN(v)) continue;
      add({ name: em[1], values: [String(v)], isArray: false, stable: true, line: lineOf(m.index) });
      next = v + 1;
    }
  }

  // 변수 선언: TYPE name = value;  TYPE name[] = {..};  TYPE a = 1, b = 2;
  const declRe = new RegExp(`(?<=^|[;{}(),\\n])([ \\t]*)(${TYPE_RE})\\s+([^;(){}]*?=[^;]*);`, "g");
  while ((m = declRe.exec(code))) {
    const typeText = m[2];
    const body = m[3];
    const inFor = /\bfor\s*\(\s*$/.test(code.slice(Math.max(0, m.index - 16), m.index));
    const isConst = /\b(const|constexpr)\b/.test(typeText);
    for (const part of splitTop(body)) {
      const dm = part.match(/^\*?\s*([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*=\s*([\s\S]+)$/);
      if (!dm) continue;
      const name = dm[1];
      declared.add(name);
      let values: string[];
      const isArray = !!dm[2];
      const v = dm[3].trim();
      if (isArray) {
        const inner = v.replace(/^\{/, "").replace(/\}$/, "");
        values = splitTop(inner);
      } else values = [v];
      add({ name, values, isArray, stable: isConst && !inFor, line: lineOf(m.index + m[1].length) });
      if (inFor) multi.add(name);
    }
  }

  // 값 없는 선언·함수 매개변수: int pin, uint8_t p), const int &pin, auto pin : LEDS
  const paramRe = new RegExp(`(?:${TYPE_RE})(?:\\s*[*&]+\\s*|\\s+)([A-Za-z_]\\w*)\\s*(?=[,)=;\\[:])`, "g");
  while ((m = paramRe.exec(code))) declared.add(m[1]);

  // const가 아닌 변수: 다른 곳에서 다시 대입·증감되면 실행 중 값 → 불안정
  for (const s of syms.values()) {
    if (multi.has(s.name)) {
      s.stable = false;
      continue;
    }
    if (s.stable) continue;
    const esc = s.name.replace(/[$]/g, "\\$");
    const reassigned = new RegExp(`(?:\\+\\+|--)\\s*${esc}\\b|\\b${esc}\\s*(?:\\+\\+|--|[+\\-*/%&|^]?=(?!=))`, "g");
    let count = 0;
    let mm: RegExpExecArray | null;
    while ((mm = reassigned.exec(code))) {
      count++;
      if (count > 1) break;
    }
    // 선언 자체의 "name =" 1회는 허용
    s.stable = count <= 1;
  }
  return { syms, declared };
}

/* ------------------------------------------------------------------ */
/* 핀 표현 해석                                                          */
/* ------------------------------------------------------------------ */

interface Resolved {
  pins: number[];
  state: "ok" | "runtime" | "unknown" | "invalid";
  symbol?: string;
  reason?: string;
}

const NOT_PIN_WORDS = new Set(["HIGH", "LOW", "OUTPUT", "INPUT", "INPUT_PULLUP", "INPUT_PULLDOWN", "true", "false", "LED_STATE_ON"]);

/** 호출 위치 정보: 그 위치를 감싸는 for 반복문 변수를 해석하는 데 쓴다 */
interface ResolveCtx {
  idx: number;
  loops: LoopBinding[];
}

/** 숫자 범위 for → 값 목록 (핀으로 쓸 만한 범위만: 0~63, 최대 48개) */
function expandNumericLoops(
  numeric: ReturnType<typeof collectLoops>["numeric"],
  syms: Map<string, Sym>,
  declared: Set<string>,
): LoopBinding[] {
  const out: LoopBinding[] = [];
  for (const n of numeric) {
    const a = resolveExpr(n.init, syms, declared);
    const b = resolveExpr(n.bound, syms, declared);
    if (a.state !== "ok" || b.state !== "ok" || a.pins.length !== 1 || b.pins.length !== 1) continue;
    const vals: string[] = [];
    const lo = a.pins[0];
    const hi = b.pins[0];
    const inside = (v: number) => (n.op === "<" ? v < hi : n.op === "<=" ? v <= hi : n.op === ">" ? v > hi : n.op === ">=" ? v >= hi : v !== hi);
    for (let v = lo, k = 0; inside(v) && k < 64; v += n.step, k++) vals.push(String(v));
    if (!vals.length || vals.length > 48 || vals.some((v) => Number(v) < 0 || Number(v) > 63)) continue;
    out.push({ name: n.name, values: vals, start: n.start, end: n.end });
  }
  return out;
}

function resolveExpr(exprIn: string, syms: Map<string, Sym>, declared: Set<string>, depth = 0, ctx?: ResolveCtx): Resolved {
  let expr = exprIn.trim();
  if (depth > 8) return { pins: [], state: "runtime" };
  // 캐스트, 괄호, digitalPinToInterrupt(), g_ADigitalPinMap 등 감싸기 벗기기
  for (let k = 0; k < 4; k++) {
    const before = expr;
    expr = expr.replace(/^\(\s*(?:unsigned\s+)?(?:int|uint8_t|uint16_t|uint32_t|byte|pin_size_t|int8_t)\s*\)\s*/, "");
    expr = expr.replace(/^static_cast\s*<[^>]+>\s*\(([\s\S]*)\)$/, "$1");
    expr = expr.replace(/^(?:digitalPinToInterrupt|digitalPinToPinName)\s*\(([\s\S]*)\)$/, "$1");
    if (/^\(([\s\S]*)\)$/.test(expr)) expr = expr.slice(1, -1);
    expr = expr.trim();
    if (expr === before) break;
  }
  const lit = parseIntLiteral(expr);
  if (lit !== undefined) return { pins: [lit], state: "ok" };

  // 배열 원소: NAME[idx]
  const arr = expr.match(/^([A-Za-z_]\w*)\s*\[([^\]]*)\]$/);
  if (arr) {
    const s = syms.get(arr[1]);
    if (s && s.isArray) {
      const idx = arr[2].trim();
      const vals = /^\d+$/.test(idx) ? [s.values[Number(idx)]].filter(Boolean) : s.values;
      const pins: number[] = [];
      let state: Resolved["state"] = "ok";
      for (const v of vals) {
        const r = resolveExpr(v, syms, declared, depth + 1);
        pins.push(...r.pins);
        if (r.state !== "ok") state = r.state;
      }
      return { pins: [...new Set(pins)], state, symbol: arr[1] };
    }
    return { pins: [], state: declared.has(arr[1]) || !PIN_LIKE_NAME.test(arr[1]) ? "runtime" : "unknown" };
  }

  if (/^[A-Za-z_]\w*$/.test(expr)) {
    if (NOT_PIN_WORDS.has(expr)) return { pins: [], state: "runtime" };
    // for 반복문 변수: 이 호출을 감싸는 가장 안쪽 반복문의 값들
    const loop = ctx?.loops.filter((l) => l.name === expr && l.start <= ctx.idx && ctx.idx <= l.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
    if (loop) {
      const vals = loop.source ? (syms.get(loop.source)?.isArray ? syms.get(loop.source)!.values : []) : loop.values;
      if (vals.length) {
        const pins: number[] = [];
        let state: Resolved["state"] = "ok";
        for (const v of vals) {
          const r = resolveExpr(v, syms, declared, depth + 1);
          pins.push(...r.pins);
          if (r.state !== "ok") state = r.state === "runtime" && state === "ok" ? "ok" : r.state;
        }
        if (pins.length) return { pins: [...new Set(pins)], state: state === "runtime" ? "ok" : state, symbol: loop.source ?? expr };
      }
      return { pins: [], state: "runtime", symbol: expr };
    }
    const s = syms.get(expr);
    if (s && !s.isArray) {
      if (!s.stable) return { pins: [], state: "runtime", symbol: expr };
      const r = resolveExpr(s.values[0], syms, declared, depth + 1);
      return { ...r, symbol: r.symbol && depth > 0 ? r.symbol : expr };
    }
    if (s && s.isArray) {
      const pins: number[] = [];
      for (const v of s.values) pins.push(...resolveExpr(v, syms, declared, depth + 1).pins);
      return { pins, state: "ok", symbol: expr };
    }
    // 보드 핀 별칭 (A0, LED_BUILTIN, PIN_LED1, SDA, SS ...)
    const bp = resolvePin(expr);
    if (bp && bp.arduino_pin !== null && !/^D\d+$/i.test(expr)) return { pins: [bp.arduino_pin], state: "ok" };
    if (/^D\d+$/i.test(expr) && bp && bp.arduino_pin !== null) {
      return { pins: [bp.arduino_pin], state: "ok", reason: `NU40DK 코어에는 ${expr} 같은 이름이 없어요. 숫자 ${bp.arduino_pin}만 쓰세요.` };
    }
    const am = expr.match(/^A(\d+)$/);
    if (am) return { pins: [], state: "invalid", reason: `NU40DK의 아날로그 핀은 A0~A7까지만 있어요 (${expr} 없음).` };
    if (declared.has(expr)) return { pins: [], state: "runtime", symbol: expr };
    // 핀 상수처럼 생긴 이름(MY_PIN, LED5, A9 …)만 ⛔. 그 밖의 모르는 이름(pin, ledPin …)은
    // 이 검사기가 못 찾은 선언일 가능성이 크고, 정말 없는 이름이면 컴파일에서 오류가 난다 → 실행 중 값으로 본다.
    if (!PIN_LIKE_NAME.test(expr)) return { pins: [], state: "runtime", symbol: expr };
    return { pins: [], state: "unknown", reason: `'${expr}'라는 핀 이름을 찾을 수 없어요. 철자를 확인하거나 숫자 핀 번호를 쓰세요.` };
  }

  // 조건 연산자: cond ? 11 : 12 → 두 핀 모두
  const tern = expr.match(/^[^?]+\?\s*([^:?]+?)\s*:\s*([^:?]+)$/);
  if (tern) {
    const a = resolveExpr(tern[1], syms, declared, depth + 1, ctx);
    const b = resolveExpr(tern[2], syms, declared, depth + 1, ctx);
    if (a.state === "ok" && b.state === "ok") return { pins: [...new Set([...a.pins, ...b.pins])], state: "ok" };
    if (a.state === "unknown" || a.state === "invalid") return a;
    if (b.state === "unknown" || b.state === "invalid") return b;
    return { pins: [], state: "runtime" };
  }

  // 간단한 덧셈/뺄셈: BASE + 1, i + 13 (반복문 변수면 값마다)
  const ar = expr.match(/^([A-Za-z_]\w*|\d+)\s*([+\-])\s*([A-Za-z_]\w*|\d+)$/);
  if (ar) {
    const a = resolveExpr(ar[1], syms, declared, depth + 1, ctx);
    const b = resolveExpr(ar[3], syms, declared, depth + 1, ctx);
    if (a.state === "ok" && b.state === "ok" && a.pins.length && b.pins.length && (a.pins.length === 1 || b.pins.length === 1)) {
      const pins: number[] = [];
      for (const x of a.pins) for (const y of b.pins) pins.push(ar[2] === "+" ? x + y : x - y);
      return { pins: [...new Set(pins)], state: "ok" };
    }
  }
  return { pins: [], state: "runtime" };
}

/* ------------------------------------------------------------------ */
/* 사용 탐지                                                             */
/* ------------------------------------------------------------------ */

interface LibCtor {
  type: string;
  /** [인자 위치, 설명, 방향] */
  args: [number, string, PinUse["dir"]][];
  group: string;
}

const LIB_CTORS: LibCtor[] = [
  { type: "DHT", args: [[0, "DHT 센서 데이터", "in"]], group: "DHT" },
  { type: "DHT_Unified", args: [[0, "DHT 센서 데이터", "in"]], group: "DHT" },
  { type: "OneWire", args: [[0, "1-Wire 데이터 (DS18B20 등)", "in"]], group: "1-Wire" },
  { type: "Adafruit_NeoPixel", args: [[1, "NeoPixel 데이터", "out"]], group: "NeoPixel" },
  { type: "IRrecv", args: [[0, "적외선(IR) 수신", "in"]], group: "IR" },
  { type: "IRsend", args: [[0, "적외선(IR) 송신", "out"]], group: "IR" },
  { type: "Encoder", args: [[0, "엔코더 A", "in"], [1, "엔코더 B", "in"]], group: "엔코더" },
  { type: "SoftwareSerial", args: [[0, "SoftwareSerial RX", "in"], [1, "SoftwareSerial TX", "out"]], group: "UART" },
  { type: "NewPing", args: [[0, "초음파 TRIG", "out"], [1, "초음파 ECHO", "in"]], group: "초음파" },
  { type: "TM1637Display", args: [[0, "TM1637 CLK", "out"], [1, "TM1637 DIO", "out"]], group: "TM1637" },
  {
    type: "LiquidCrystal",
    args: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => [i, "LCD 제어/데이터", "out"] as [number, string, PinUse["dir"]]),
    group: "LCD",
  },
  { type: "Stepper", args: [[1, "스테퍼 코일", "out"], [2, "스테퍼 코일", "out"], [3, "스테퍼 코일", "out"], [4, "스테퍼 코일", "out"]], group: "스테퍼" },
];

/** 객체.begin(핀...) 형태 (변수 타입 → 인자) */
const MEMBER_BEGIN: LibCtor[] = [
  { type: "HX711", args: [[0, "HX711 DOUT", "in"], [1, "HX711 SCK", "out"]], group: "HX711" },
];

const I2C_LIB_INCLUDE =
  /#\s*include\s*[<"](?:Wire|LiquidCrystal_I2C|Adafruit_SSD1306|SSD1306\w*|U8g2lib|U8x8lib|Adafruit_BME280|Adafruit_BMP280|Adafruit_AHTX0|Adafruit_SHT31|SparkFun\w*|MPU6050\w*|Adafruit_MPU6050|BH1750|RTClib|Adafruit_VL53L0X|VL53L0X|Adafruit_INA219|Adafruit_ADS1X15|Adafruit_PWMServoDriver|DFRobot\w*_I2C|hd44780)\.h[>"]/;

export function analyzeWiring(codeIn: string, extraPins: ExtraPin[] = []): WiringReport {
  const pm = pinmap();
  const code = stripDisabledBlocks(stripCode(codeIn || ""));
  const lineOf = lineIndex(code);
  const { syms, declared } = collectSymbols(code, lineOf);
  const loopInfo = collectLoops(code);
  const loops: LoopBinding[] = [...loopInfo.range, ...expandNumericLoops(loopInfo.numeric, syms, declared)];
  const uses: PinUse[] = [];
  const unresolved: WiringReport["unresolved"] = [];
  const notes: WiringNote[] = [];
  /** 핀 번호가 없는(해석 불가) 문제 */
  const invalidRows: WiringRow[] = [];
  /** 특정 핀에 붙는 추가 판정 (그 핀의 행에 합쳐서 표시) */
  const pinFindings = new Map<number, { level: Level; text: string; use?: string }[]>();
  const pinFinding = (pin: number, level: Level, text: string, use?: string) => {
    if (!pinFindings.has(pin)) pinFindings.set(pin, []);
    pinFindings.get(pin)!.push({ level, text, use });
  };

  const addUse = (expr: string, idx: number, u: Omit<PinUse, "pin" | "expr" | "line" | "source" | "symbol">) => {
    const r = resolveExpr(expr, syms, declared, 0, { idx, loops });
    const line = lineOf(idx);
    if (r.state === "unknown" || r.state === "invalid") {
      invalidRows.push({ pin: null, label: `\`${expr.trim()}\``, uses: [`${u.how} (${line}줄)`], level: "error", messages: [r.reason || "알 수 없는 핀입니다."] });
      return;
    }
    if (!r.pins.length) {
      unresolved.push({ expr: expr.trim(), how: u.how, line });
      return;
    }
    for (const p of r.pins) uses.push({ ...u, pin: p, expr: expr.trim(), symbol: r.symbol, line, source: "code" });
    if (r.reason) notes.push({ level: "error", message: `${line}줄 \`${expr.trim()}\`: ${r.reason}` });
  };

  // pinMode
  for (const c of findCalls(code, /\bpinMode\s*\(/)) {
    const mode = (c.args[1] || "").trim();
    const out = /^OUTPUT/.test(mode);
    const desc = out ? "pinMode OUTPUT (출력)" : /PULLUP/.test(mode) ? "pinMode INPUT_PULLUP (입력)" : /PULLDOWN/.test(mode) ? "pinMode INPUT_PULLDOWN (입력)" : `pinMode ${mode || "?"} (입력)`;
    addUse(c.args[0] || "", c.index, { how: desc, dir: out ? "out" : "in", group: out ? "출력" : "입력", kind: "pinMode", mode });
  }
  for (const c of findCalls(code, /\bdigitalWrite\s*\(/)) addUse(c.args[0] || "", c.index, { how: "digitalWrite (출력)", dir: "out", group: "출력", kind: "digitalWrite" });
  for (const c of findCalls(code, /\bdigitalRead\s*\(/)) addUse(c.args[0] || "", c.index, { how: "digitalRead (입력)", dir: "in", group: "입력", kind: "digitalRead" });
  for (const c of findCalls(code, /\banalogRead\s*\(/)) addUse(c.args[0] || "", c.index, { how: "analogRead (아날로그 입력)", dir: "in", group: "입력", kind: "analogRead" });
  for (const c of findCalls(code, /\banalogWrite\s*\(/)) addUse(c.args[0] || "", c.index, { how: "analogWrite (PWM 출력)", dir: "out", group: "출력", kind: "analogWrite" });
  for (const c of findCalls(code, /\battachInterrupt\s*\(/)) addUse(c.args[0] || "", c.index, { how: "attachInterrupt (입력 인터럽트)", dir: "in", group: "입력", kind: "interrupt" });
  for (const c of findCalls(code, /\b(?:tone|noTone)\s*\(/)) addUse(c.args[0] || "", c.index, { how: "tone (소리 출력)", dir: "out", group: "출력", kind: "tone" });
  for (const c of findCalls(code, /\bpulseIn(?:Long)?\s*\(/)) addUse(c.args[0] || "", c.index, { how: "pulseIn (펄스 입력)", dir: "in", group: "입력", kind: "pulseIn" });
  for (const c of findCalls(code, /\bshiftOut\s*\(/)) {
    addUse(c.args[0] || "", c.index, { how: "shiftOut 데이터 (출력)", dir: "out", group: "출력", kind: "shift" });
    addUse(c.args[1] || "", c.index, { how: "shiftOut 클럭 (출력)", dir: "out", group: "출력", kind: "shift" });
  }
  for (const c of findCalls(code, /\bshiftIn\s*\(/)) {
    addUse(c.args[0] || "", c.index, { how: "shiftIn 데이터 (입력)", dir: "in", group: "입력", kind: "shift" });
    addUse(c.args[1] || "", c.index, { how: "shiftIn 클럭 (출력)", dir: "out", group: "출력", kind: "shift" });
  }

  // Servo: Servo a, b; Servo arr[3];  → a.attach(pin)
  const servoNames = new Set<string>();
  {
    const re = /\bServo\s+([^;(){}=]+);/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(code))) for (const part of m[1].split(",")) servoNames.add(part.replace(/\[.*$/, "").trim());
  }
  const hasServoInclude = /#\s*include\s*[<"]Servo\.h[>"]/.test(code);
  // (?:\s*\[..\])?\s* 형태로 써서 공백이 아주 길어도 정규식이 폭주하지 않게 한다
  for (const c of findCalls(code, /\b([A-Za-z_]\w*)(?:\s*\[[^\]]*\])?\s*\.\s*attach\s*\(/)) {
    const obj = c.match[1];
    if (servoNames.has(obj) || (hasServoInclude && !servoNames.size)) {
      addUse(c.args[0] || "", c.index, { how: "Servo.attach (서보 PWM 출력)", dir: "out", group: "출력", kind: "servo" });
    }
  }

  // 라이브러리 생성자: TYPE name(args);  TYPE(args)  new TYPE(args)
  for (const lib of LIB_CTORS) {
    const declRe = new RegExp(`\\b${lib.type}\\s+\\*?\\s*[A-Za-z_]\\w*\\s*\\(`);
    const callRe = new RegExp(`\\b${lib.type}\\s*\\(`);
    for (const re of [declRe, callRe]) {
      for (const c of findCalls(code, re)) {
        for (const [idx, what, dir] of lib.args) {
          if (c.args[idx] === undefined) continue;
          addUse(c.args[idx], c.index, { how: `${lib.type}: ${what}`, dir, group: lib.group, kind: "lib" });
        }
      }
    }
  }
  // IRremote v3+: IrReceiver.begin(pin) / IrSender.begin(pin)
  for (const c of findCalls(code, /\bIrReceiver\s*\.\s*begin\s*\(/)) addUse(c.args[0] || "", c.index, { how: "IrReceiver: 적외선(IR) 수신", dir: "in", group: "IR", kind: "lib" });
  for (const c of findCalls(code, /\bIrSender\s*\.\s*begin\s*\(/)) {
    if (c.args[0] && !/^(?:true|false|ENABLE_LED_FEEDBACK|DISABLE_LED_FEEDBACK)$/.test(c.args[0])) addUse(c.args[0], c.index, { how: "IrSender: 적외선(IR) 송신", dir: "out", group: "IR", kind: "lib" });
  }
  // RotaryEncoder.begin(a, b) (코어 내장 HwRotaryEncoder)
  for (const c of findCalls(code, /\bRotaryEncoder\s*\.\s*begin\s*\(/)) {
    addUse(c.args[0] || "", c.index, { how: "RotaryEncoder A", dir: "in", group: "엔코더", kind: "lib" });
    if (c.args[1]) addUse(c.args[1], c.index, { how: "RotaryEncoder B", dir: "in", group: "엔코더", kind: "lib" });
  }
  // HX711 scale; scale.begin(dout, sck)
  for (const lib of MEMBER_BEGIN) {
    const names = new Set<string>();
    const re = new RegExp(`\\b${lib.type}\\s+([A-Za-z_]\\w*)\\s*;`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(code))) names.add(m[1]);
    for (const nm of names) {
      for (const c of findCalls(code, new RegExp(`\\b${nm}\\s*\\.\\s*begin\\s*\\(`))) {
        for (const [idx, what, dir] of lib.args) if (c.args[idx]) addUse(c.args[idx], c.index, { how: `${lib.type}: ${what}`, dir, group: lib.group, kind: "lib" });
      }
    }
  }

  // 버스 사용
  const i2cBus = pm.buses.i2c[0];
  const spiBus = pm.buses.spi[0];
  const uart1 = pm.buses.uart.find((u) => u.serial === "Serial1");
  const uart2 = pm.buses.uart.find((u) => u.serial === "Serial2");
  const usesWire = /\bWire\s*\./.test(code) || I2C_LIB_INCLUDE.test(code);
  const usesSpi = /\bSPI\s*\.\s*\w+\s*\(/.test(code);
  const usesS1 = /\bSerial1\s*\./.test(code);
  const usesS2 = /\bSerial2\s*\./.test(code);
  const usesUsbSerial = /\bSerial\s*\.\s*(?:begin|print|println|write|read|available|printf)\b/.test(code);

  let sda = i2cBus?.sda ?? 26;
  let scl = i2cBus?.scl ?? 27;
  const setPins = findCalls(code, /\bWire\s*\.\s*setPins\s*\(/)[0];
  if (setPins && setPins.args.length >= 2) {
    const a = resolveExpr(setPins.args[0], syms, declared);
    const b = resolveExpr(setPins.args[1], syms, declared);
    if (a.state === "ok" && a.pins.length === 1) sda = a.pins[0];
    if (b.state === "ok" && b.pins.length === 1) scl = b.pins[0];
  }
  if (usesWire) {
    const at = code.search(/\bWire\s*\.|#\s*include\s*[<"]Wire/);
    uses.push({ pin: sda, expr: "Wire", how: "I2C SDA (Wire)", dir: "bus", group: "I2C", kind: "bus", line: at >= 0 ? lineOf(at) : undefined, source: "code" });
    uses.push({ pin: scl, expr: "Wire", how: "I2C SCL (Wire)", dir: "bus", group: "I2C", kind: "bus", line: at >= 0 ? lineOf(at) : undefined, source: "code" });
  }
  // ESP32 방식 Wire.begin(sda, scl)
  for (const c of findCalls(code, /\bWire\s*\.\s*begin\s*\(/)) {
    if (c.args.length >= 2) {
      invalidRows.push({
        pin: null,
        label: "`Wire.begin(" + c.args.join(", ") + ")`",
        uses: [`I2C 시작 (${lineOf(c.index)}줄)`],
        level: "error",
        messages: [`NU40DK에서는 Wire.begin()에 핀을 넣지 않아요 (ESP32 방식). Wire.begin()만 쓰고 센서는 SDA=${sda}, SCL=${scl}번에 연결하세요.`],
      });
    }
  }
  if (usesSpi && spiBus) {
    const at = lineOf(code.search(/\bSPI\s*\./));
    uses.push({ pin: spiBus.mosi, expr: "SPI", how: "SPI MOSI", dir: "bus", group: "SPI", kind: "bus", line: at, source: "code" });
    uses.push({ pin: spiBus.miso, expr: "SPI", how: "SPI MISO", dir: "bus", group: "SPI", kind: "bus", line: at, source: "code" });
    uses.push({ pin: spiBus.sck, expr: "SPI", how: "SPI SCK", dir: "bus", group: "SPI", kind: "bus", line: at, source: "code" });
  }
  if (usesS1 && uart1) {
    const at = lineOf(code.search(/\bSerial1\s*\./));
    uses.push({ pin: uart1.rx, expr: "Serial1", how: "Serial1 RX", dir: "bus", group: "Serial1", kind: "bus", line: at, source: "code" });
    uses.push({ pin: uart1.tx, expr: "Serial1", how: "Serial1 TX", dir: "bus", group: "Serial1", kind: "bus", line: at, source: "code" });
  }
  if (usesS2 && uart2) {
    const at = lineOf(code.search(/\bSerial2\s*\./));
    uses.push({ pin: uart2.rx, expr: "Serial2", how: "Serial2 RX", dir: "bus", group: "Serial2", kind: "bus", line: at, source: "code" });
    uses.push({ pin: uart2.tx, expr: "Serial2", how: "Serial2 TX", dir: "bus", group: "Serial2", kind: "bus", line: at, source: "code" });
  }

  // Uno 습관: SDA/SCL 이름에 A4/A5
  {
    for (const s of syms.values()) {
      if (!/sda|scl|i2c/i.test(s.name)) continue;
      const r = resolveExpr(s.name, syms, declared);
      const v = s.values.join(",");
      const unoish = /\bA[45]\b/.test(v) || (r.state === "ok" && r.pins.some((p) => p === 28 || p === 29) && r.pins.every((p) => p !== sda && p !== scl));
      if (unoish) {
        const text = `Arduino Uno에서는 A4/A5가 I2C(SDA/SCL)였지만 NU40DK의 I2C는 SDA=${sda}, SCL=${scl}번이에요. 센서 SDA/SCL 선도 그 핀에 꽂으세요.`;
        const use = `I2C 핀 이름 \`${s.name}\` = ${v} (${s.line}줄)`;
        if (r.pins.length) for (const p of r.pins) pinFinding(p, "error", text, use);
        else invalidRows.push({ pin: null, label: `\`${s.name}\` = ${v}`, uses: [use], level: "error", messages: [text] });
      }
    }
  }

  // 학생이 설명한 배선
  const studentPins: PinUse[] = [];
  for (const ep of extraPins) {
    const role = (ep.role || "").trim();
    const g = roleGroup(role);
    const bp = resolvePin(ep.pin);
    if (!bp) {
      invalidRows.push({ pin: null, label: `\`${ep.pin}\``, uses: [`학생 배선: ${role || "?"}`], level: "error", messages: [`NU40DK에 '${ep.pin}' 핀이 없어요. 보드에 인쇄된 이름이나 0~47 번호로 알려주세요.`] });
      continue;
    }
    if (bp.arduino_pin === null) {
      // 전원 핀
      if (g.group === "I2C" || g.dir === "in" || g.dir === "out") {
        if (!/vcc|전원|power|gnd|접지|3v3|5v|vin|vbus|bat/i.test(role)) {
          invalidRows.push({ pin: null, label: `${bp.name}`, uses: [`학생 배선: ${role}`], level: "warn", messages: [`${bp.name}은(는) 전원/GND 핀이에요. 신호선은 GPIO 핀에 연결하세요.`] });
        }
      }
      continue;
    }
    const u: PinUse = { pin: bp.arduino_pin, expr: String(ep.pin), how: `학생 배선: ${role || "연결"}`, dir: g.dir, group: g.group, kind: "student", source: "student" };
    uses.push(u);
    studentPins.push(u);
    if (g.group === "I2C") {
      const want = /scl/i.test(role) ? scl : sda;
      if (bp.arduino_pin !== want) {
        const uno = bp.arduino_pin === 28 || bp.arduino_pin === 29 || /^A[45]$/i.test(String(ep.pin).trim());
        pinFinding(
          bp.arduino_pin,
          "error",
          (uno ? "Arduino Uno에서는 A4/A5가 I2C였지만 " : "") +
            `NU40DK의 I2C ${/scl/i.test(role) ? "SCL" : "SDA"}는 ${want}번(P0.${String(want).padStart(2, "0")})이에요. 선을 ${want}번으로 옮기세요. (Qwiic 커넥터도 같은 핀)`,
        );
      }
    }
  }

  // 배선 핀이 코드에서 안 쓰이면 알려주기
  const codePins = new Set(uses.filter((u) => u.source === "code").map((u) => u.pin));
  if (codeIn.trim() && studentPins.length) {
    for (const sp of studentPins) {
      if (sp.group === "I2C" || sp.group === "기타") continue;
      if (!codePins.has(sp.pin)) notes.push({ level: "warn", message: `학생 배선 ${sp.pin}번(${sp.how.replace("학생 배선: ", "")})을 코드에서 쓰지 않아요. 배선 핀과 코드 핀 번호가 같은지 확인하세요.` });
    }
  }

  /* ---------------- 핀별 규칙 평가 ---------------- */
  const byPin = new Map<number, PinUse[]>();
  for (const u of uses) {
    if (u.pin === null) continue;
    if (!byPin.has(u.pin)) byPin.set(u.pin, []);
    byPin.get(u.pin)!.push(u);
  }

  const rows: WiringRow[] = [];
  for (const p of pinFindings.keys()) if (!byPin.has(p)) byPin.set(p, []);
  for (const [pin, list] of [...byPin.entries()].sort((a, b) => a[0] - b[0])) {
    const bp = pm.pins.find((p) => p.arduino_pin === pin);
    const msgs: { level: Level; text: string }[] = [];
    const add = (level: Level, text: string) => {
      if (!msgs.some((m) => m.text === text)) msgs.push({ level, text });
    };
    for (const f of pinFindings.get(pin) ?? []) add(f.level, f.text);
    const howList = compactUses(list, (pinFindings.get(pin) ?? []).map((f) => f.use).filter((x): x is string => !!x));
    if (!bp) {
      rows.push({ pin, label: String(pin), uses: howList, level: "error", messages: [`NU40DK에는 ${pin}번 핀이 없어요. 사용할 수 있는 번호는 0~47이에요 (핀맵 확인: get_pin_info).`] });
      continue;
    }
    const fn = bp.functions;
    const isLed = fn.includes("LED");
    const isBtn = fn.includes("BUTTON");

    if (bp.status === "reserved") add("error", bp.restrictions || "사용 금지 핀입니다.");

    for (const u of list) {
      if (u.kind === "analogRead" && !fn.includes("ADC")) {
        add("error", `${pin}번은 아날로그 입력(ADC)이 안 되는 핀이에요. A1~A7(3, 4, 5, 28, 29, 30, 31번) 중 하나를 쓰세요. (A0=2번은 배터리 전압 측정 전용)`);
        if (pin <= 7) add("error", `Uno의 analogRead(${pin})는 A${pin} 뜻이지만, NU40DK에서는 \`analogRead(A${pin})\`처럼 A를 붙여야 해요.`);
      } else if (u.kind === "analogRead" && /^[0-7]$/.test(u.expr)) {
        // analogRead(3)은 동작하지만 3번 핀(A1)을 읽는다 → Uno처럼 A3을 뜻했다면 다른 핀을 읽게 됨
        const want = resolvePin(`A${u.expr}`);
        if (want && want.arduino_pin !== null && want.arduino_pin !== pin)
          add("warn", `analogRead(${u.expr})는 ${pin}번 핀(${bp.analog ?? "?"})을 읽어요. Uno처럼 A${u.expr}을 뜻했다면 \`analogRead(A${u.expr})\`로 쓰세요 (A${u.expr} = ${want.arduino_pin}번).`);
      }
      if (isLed && u.dir === "in" && u.kind !== "student") {
        add(
          "error",
          `${pin}번에는 온보드 ${onb(bp, "LED")}가 연결돼 있어서 외부 입력을 제대로 읽을 수 없어요.` +
            (pin === 13 ? " (Uno에서 13번을 쓰던 습관 주의)" : "") +
            " 버튼·센서는 자유 핀(예: 3, 4, 5, 28~30, 32~43)에 연결하세요.",
        );
      }
      if (isBtn && (u.dir === "out" || u.kind === "analogWrite" || u.kind === "tone" || u.kind === "servo")) {
        const inMode = list.some((x) => x.kind === "pinMode" && x.dir === "in");
        if (!(u.kind === "digitalWrite" && inMode)) add("error", `${pin}번은 온보드 ${onb(bp, "버튼")} 핀이에요. 출력으로 쓰면 버튼을 누를 때 단락(합선)될 수 있어요. 입력(INPUT_PULLUP)으로만 쓰세요.`);
      }
      if (isLed && (u.kind === "servo" || u.kind === "lib" || u.kind === "tone" || u.dir === "bus" || (u.kind === "student" && !/led|엘이디/i.test(u.how)))) {
        add("warn", `${pin}번은 온보드 ${onb(bp, "LED")}와 연결돼 있어요. 다른 장치에 쓰면 LED도 같이 켜지고 신호가 약해질 수 있어요.`);
      }
      if (isBtn && u.dir !== "out" && (u.kind === "lib" || u.dir === "bus" || (u.kind === "student" && !/버튼|button|스위치|switch/i.test(u.how)))) {
        add("warn", `${pin}번은 온보드 ${onb(bp, "버튼")}과 공유돼요. 버튼을 누르면 신호가 GND로 묶여요.`);
      }
      if (isBtn && u.kind === "pinMode" && u.mode === "INPUT") {
        add("warn", `온보드 버튼은 풀업 저항이 없어서 \`INPUT_PULLUP\`으로 설정해야 값이 안정적이에요 (누르면 LOW).`);
      }
    }

    // 온보드 장치(배터리 분압기 등)가 붙은 핀 (LED/버튼은 위에서 따로 판단)
    if (bp.status === "onboard" && !isLed && !isBtn) add("warn", bp.restrictions || `온보드 장치(${bp.onboard_use ?? "?"})가 연결된 핀이에요.`);
    // 주의 핀: 단, 원래 용도(I2C 핀을 Wire로)로만 쓰면 경고하지 않음
    const busOnly = list.length > 0 && list.every((u) => u.dir === "bus");
    if (bp.status === "caution" && !busOnly) add("warn", bp.restrictions || "주의가 필요한 핀입니다.");

    // 버스 핀을 일반 GPIO로 같이 사용
    const busOn = list.filter((u) => u.dir === "bus");
    const nonBus = list.filter((u) => u.dir !== "bus" && u.kind !== "student");
    if (busOn.length && nonBus.length) {
      const bus = busOn[0].group;
      add("warn", `${pin}번은 ${bus} 통신에 쓰이는 핀인데, 코드에서 일반 핀으로도 쓰고 있어요. 둘 중 하나만 쓰세요.`);
    }
    // 같은 핀, 다른 역할
    const groups = new Set(list.filter((u) => u.group !== "기타").map((u) => (u.kind === "student" ? null : u.group)).filter(Boolean) as string[]);
    if (groups.size > 1 && !(busOn.length && nonBus.length)) {
      add("warn", `같은 ${pin}번 핀을 여러 역할(${[...groups].join(", ")})로 쓰고 있어요. 한 핀에는 한 가지 장치만 연결하세요.`);
    }
    const names = new Set(list.filter((u) => u.symbol && u.source === "code" && !(syms.get(u.symbol)?.isArray)).map((u) => u.symbol!));
    if (names.size > 1) {
      add("warn", `서로 다른 이름(${[...names].join(", ")})이 같은 ${pin}번 핀을 가리켜요. 두 장치를 한 핀에 꽂으려는 건 아닌지 확인하세요.`);
    }
    const studentHere = list.filter((u) => u.kind === "student");
    if (studentHere.length > 1 && new Set(studentHere.map((u) => u.how)).size > 1) {
      add("warn", `학생 배선에서 ${pin}번에 장치가 두 개 연결돼 있어요.`);
    }

    // Uno A4/A5 습관: Wire 사용 중에 A4/A5를 일반 핀으로 사용
    if (usesWire && (pin === 28 || pin === 29) && list.some((u) => u.dir !== "bus")) {
      add("warn", `Uno에서는 A4/A5가 I2C 핀이었지만 NU40DK에서는 그냥 아날로그 핀이에요. I2C 센서는 SDA=${sda}, SCL=${scl}번에 연결하세요.`);
    }

    const filtered = msgs;
    let level: Level = "ok";
    if (filtered.some((m) => m.level === "error")) level = "error";
    else if (filtered.some((m) => m.level === "warn")) level = "warn";
    if (level === "ok") filtered.push({ level: "ok", text: okText(bp, list) });
    rows.push({ pin, label: pinLabel(bp), uses: howList, level, messages: filtered.map((m) => m.text) });
  }

  // 코드에서 A4/A5를 SDA/SCL 용도로 직접 적은 경우 (Wire 사용 + 문자열 A4/A5만 등장)
  if (usesWire && /\bA[45]\b/.test(code) && !rows.some((r) => r.pin === 28 || r.pin === 29) && !invalidRows.some((r) => /A4\/A5/.test(r.messages.join(" ")))) {
    notes.push({ level: "warn", message: `코드에 A4/A5가 있어요. Uno와 달리 NU40DK의 I2C는 SDA=${sda}, SCL=${scl}번이에요.` });
  }

  // I2C 주소: NU40DK는 0x6A를 충전 IC(BQ25186)가 쓴다 → 센서를 0x6A로 열면 센서 대신 충전 IC와 통신한다
  if (usesWire || /\bbegin_I2C\s*\(/.test(code)) {
    const defs = new Map<string, number>();
    for (const m of code.matchAll(/#\s*define\s+([A-Za-z_]\w*)\s+\(?\s*(0[xX][0-9a-fA-F]{1,2})\b/g)) defs.set(m[1], parseInt(m[2], 16));
    for (const m of code.matchAll(/\b([A-Za-z_]\w*)\s*=\s*(0[xX][0-9a-fA-F]{1,2})\s*[;,)]/g)) if (/addr|address|i2c/i.test(m[1])) defs.set(m[1], parseInt(m[2], 16));
    const used = new Set<number>();
    for (const m of code.matchAll(/\b(?:begin_I2C|beginTransmission|requestFrom|begin)\s*\(([^()]*)\)/g))
      for (const tok of m[1].split(",").map((t) => t.trim())) {
        if (/^0[xX][0-9a-fA-F]{1,2}$/.test(tok)) used.add(parseInt(tok, 16));
        else if (defs.has(tok)) used.add(defs.get(tok)!);
      }
    for (const [name, v] of defs) if (/addr|address/i.test(name)) used.add(v);
    const lsm6 = /Adafruit_LSM6DS|LSM6DS3|LSM6DSO|NU-IMU/i.test(codeIn ?? "");
    // Adafruit_LSM6DS의 begin_I2C()를 인자 없이 쓰면 기본 주소 0x6A
    if (lsm6 && /\bbegin_I2C\s*\(\s*\)/.test(code)) used.add(0x6a);
    // 충전 IC를 직접 다루는 코드(식별자에 BQ2518x·CHARGER)만 예외. 주석은 stripCode에서 빠짐
    const aboutCharger = /BQ2518|CHARGER/i.test(code);
    if (used.has(0x6a) && !aboutCharger)
      notes.push({
        // IMU 라이브러리면 확실한 충돌 → 오류(업로드 막음). 그 밖에는 충전 IC를 직접 다루는 코드일 수도 있어 경고만
        level: lsm6 ? "error" : "warn",
        message:
          "코드가 I2C 주소 **0x6A**로 센서를 열어요. NU40DK에서는 0x6A가 보드 충전 IC(BQ25186) 주소라, 센서 대신 충전 IC와 통신하거나 충전 설정을 바꿀 수 있어요. " +
          (lsm6
            ? "NU-IMU는 **SDO 핀을 3V3에 연결**(또는 뒷면 SB1 납땜)해 0x6B로 바꾸고, 코드는 `begin_I2C(0x6B)`로 쓰세요. 코드의 주소만 바꾸면 모듈 주소는 그대로예요."
            : "센서의 주소 점퍼(SA0/SDO/ADDR)로 다른 주소로 바꾸고, 코드도 그 주소로 쓰세요."),
      });
    else if (lsm6 && used.has(0x6b))
      notes.push({
        level: "info",
        message: "코드는 IMU를 **0x6B**로 열어요. 모듈 주소는 코드로 바뀌지 않으니, NU-IMU의 **SDO 핀이 3V3에 연결**(또는 뒷면 SB1 납땜)됐는지 확인하세요. 안 됐으면 센서는 0x6A(충전 IC와 같은 주소)에 있어 begin이 실패해요.",
      });
  }

  // 온보드 LED는 LOW에서 켜짐 (variant.h의 LED_STATE_ON=1은 이 보드와 반대)
  const ledPinsUsed = uses.some((u) => u.source === "code" && u.pin !== null && pm.pins.find((p) => p.arduino_pin === u.pin)?.functions.includes("LED"));
  if (ledPinsUsed && /\bLED_STATE_ON\b|\bledOn\s*\(/.test(code)) {
    notes.push({
      level: "warn",
      message: "이 보드의 LED는 LOW에서 켜집니다. `LED_STATE_ON`(보드 패키지 값 1)·`ledOn()`을 쓰면 켜기/끄기가 반대로 돼요. 켜기는 `digitalWrite(핀, LOW)`, 끄기는 `HIGH`로 쓰세요.",
    });
  }

  if (usesUsbSerial && !/#\s*include\s*[<"]Adafruit_TinyUSB\.h[>"]/.test(code)) {
    notes.push({
      level: "warn",
      message: "USB `Serial`을 쓰려면 코드 맨 위에 `#include <Adafruit_TinyUSB.h>`가 필요해요 (없으면 `undefined reference to Serial` 링크 오류).",
    });
  }
  // 코어의 PIN_VBAT(=A7, 31번)은 이 보드 회로와 다르다 (실보드 확인 2026-12-09: A7은 2.68V, A0은 4.09V)
  if (/\bPIN_VBAT\b/.test(code)) {
    notes.push({
      level: "warn",
      message: "`PIN_VBAT`은 보드 패키지 값이 틀려서 31번(A7)을 읽어요. NU40DK의 배터리 전압은 `A0`으로 읽으세요: 전압(V) = analogRead(A0) × 3.6 / 1023 × 1.47",
    });
  }
  // USB 시리얼을 1200bps로 열었다 닫으면 보드가 업로드 대기(부트로더) 모드로 바뀐다 (실보드 확인 2026-12-09)
  if (/\bSerial\s*\.\s*begin\s*\(\s*1200\s*\)/.test(code)) {
    notes.push({
      level: "warn",
      message: "`Serial.begin(1200)`: 시리얼 모니터를 1200 속도로 열면 보드가 업로드 대기(부트로더) 모드로 바뀌어 프로그램이 멈춰요. NU40DK의 USB 시리얼은 속도와 관계없이 동작하니 115200을 쓰세요.",
    });
  }
  if (unresolved.length) {
    const lines = [...new Set(unresolved.map((u) => u.line).filter((x): x is number => x !== undefined))].sort((a, b) => a - b);
    const exprs = [...new Set(unresolved.map((u) => u.expr))];
    notes.push({
      level: "info",
      message: `실행 중에 정해지는 핀 ${unresolved.length}곳(${lines.slice(0, 6).join(", ")}${lines.length > 6 ? " …" : ""}줄: ${exprs.slice(0, 4).map((e) => `\`${e}\``).join(", ")}${exprs.length > 4 ? " …" : ""})은 미리 검사하지 못했어요. 그 변수에 들어가는 핀 번호를 직접 확인하세요.`,
    });
  }

  const allRows = [...invalidRows, ...rows];
  const errors = allRows.filter((r) => r.level === "error").length + notes.filter((n) => n.level === "error").length;
  const warnings = allRows.filter((r) => r.level === "warn").length + notes.filter((n) => n.level === "warn").length;
  return {
    pass: errors === 0,
    errors,
    warnings,
    rows: allRows,
    unresolved,
    notes,
    uses,
    buses: { i2c: usesWire, spi: usesSpi, serial1: usesS1, serial2: usesS2, usbSerial: usesUsbSerial },
  };
}

/** 같은 사용(how + 이름)은 한 줄로: "pinMode OUTPUT ← LEDS (12, 30줄)" — 결과를 짧게 (토큰·가독성) */
function compactUses(list: PinUse[], extra: string[]): string[] {
  const groups = new Map<string, number[]>();
  for (const u of list) {
    const key = `${u.how}${u.symbol ? ` ← ${u.symbol}` : ""}`;
    if (!groups.has(key)) groups.set(key, []);
    if (u.line !== undefined && !groups.get(key)!.includes(u.line)) groups.get(key)!.push(u.line);
  }
  const out = [...groups.entries()].map(([key, lines]) => {
    if (!lines.length) return key;
    lines.sort((a, b) => a - b);
    const where = lines.length > 3 ? `${lines[0]}~${lines[lines.length - 1]}줄 ${lines.length}곳` : `${lines.join(", ")}줄`;
    return `${key} (${where})`;
  });
  const all = [...new Set([...out, ...extra])];
  return all.length > 4 ? [...all.slice(0, 4), `외 ${all.length - 4}가지`] : all;
}

function roleGroup(role: string): { group: string; dir: PinUse["dir"] } {
  const r = role.toLowerCase();
  if (/\bsda\b|\bscl\b|i2c|qwiic/.test(r)) return { group: "I2C", dir: "bus" };
  if (/mosi|miso|\bsck\b|spi/.test(r)) return { group: "SPI", dir: "bus" };
  if (/\btx\b|\brx\b|uart/.test(r)) return { group: "UART", dir: "bus" };
  if (/아날로그|analog|adc|가변|포텐|조도|cds|potentio/.test(r)) return { group: "입력", dir: "in" };
  if (/led|부저|buzzer|릴레이|relay|모터|motor|서보|servo|출력|output|스피커|speaker/.test(r)) return { group: "출력", dir: "out" };
  if (/버튼|button|스위치|switch|센서|sensor|입력|input|echo|pir/.test(r)) return { group: "입력", dir: "in" };
  if (/trig/.test(r)) return { group: "출력", dir: "out" };
  return { group: "기타", dir: "any" };
}

/** 온보드 장치 짧은 이름: "LED1 (초록 D7) – LOW에서 켜짐" → "LED1" */
function onb(bp: BoardPin, fallback: string): string {
  const s = (bp.onboard_use ?? "").split(/\s+[(（–—+\-]|,/)[0].trim();
  return (s.length > 24 ? s.slice(0, 24) + "…" : s) || fallback;
}

function pinLabel(bp: BoardPin): string {
  const extra = [bp.name, bp.analog, bp.onboard_use ? onb(bp, "") : null].filter(Boolean).join(", ");
  return bp.arduino_pin === null ? bp.name : `${bp.arduino_pin} (${extra})`;
}

function okText(bp: BoardPin, list: PinUse[]): string {
  if (bp.functions.includes("LED") && list.every((u) => u.dir === "out")) {
    const full = bp.onboard_use && bp.onboard_use !== onb(bp, "") ? ` · ${bp.onboard_use}` : "";
    return `온보드 ${onb(bp, "LED")} 제어 (별도 배선 필요 없음${full})`;
  }
  if (bp.functions.includes("BUTTON") && list.every((u) => u.dir === "in")) return `온보드 ${onb(bp, "버튼")} 읽기 (누르면 LOW)`;
  if (list.some((u) => u.dir === "bus")) return `${list.find((u) => u.dir === "bus")!.group} 기본 핀${bp.status === "caution" && bp.restrictions ? ` (${bp.restrictions})` : ""}`;
  if (list.some((u) => u.kind === "analogRead")) return `아날로그 입력 가능 (${bp.analog}, 0~3.3V)`;
  return "사용 가능 (3.3V 신호)";
}

/* ------------------------------------------------------------------ */
/* 결과 문장                                                             */
/* ------------------------------------------------------------------ */

const ICON: Record<Level | "info", string> = { error: "⛔", warn: "⚠️", ok: "✅", info: "ℹ️" };

export function formatWiringReport(r: WiringReport, title = "배선 검사"): string {
  const head = r.pass ? `## ${title}: ✅ PASS` : `## ${title}: ⛔ FAIL`;
  const lines: string[] = [head, `오류 ⛔ ${r.errors}개 · 주의 ⚠️ ${r.warnings}개`, ""];
  if (r.rows.length) {
    const esc = (v: string) => v.replace(/\|/g, "\\|").replace(/\n/g, " ");
    // 핀이 많으면 문제없는 일반 핀은 한 줄로 묶는다 (⛔/⚠️와 온보드 LED·버튼은 표에 그대로)
    const plainOk = (row: WiringRow) => row.level === "ok" && row.pin !== null && !resolvePinIsOnboard(row.pin);
    const collapse = r.rows.length > 8 && r.rows.filter(plainOk).length >= 4;
    const shown = collapse ? r.rows.filter((row) => !plainOk(row)) : r.rows;
    if (shown.length) {
      lines.push("| 핀 | 사용 | 상태 | 설명 |", "| --- | --- | --- | --- |");
      for (const row of shown) {
        lines.push(`| ${esc(row.label)} | ${esc(row.uses.join(" · "))} | ${ICON[row.level]} | ${esc(row.messages.join(" / "))} |`);
      }
    }
    if (collapse) {
      const ok = r.rows.filter(plainOk);
      lines.push("", `✅ 문제 없는 핀 ${ok.length}개: ${ok.map((row) => row.label.replace(/ \(([^,)]+)[^)]*\)$/, "")).join(", ")} (3.3V 신호로 사용 가능)`);
    }
  } else {
    lines.push("코드에서 핀 사용(pinMode, digitalWrite, analogRead 등)을 찾지 못했어요.");
  }
  if (r.notes.length) {
    lines.push("");
    for (const n of r.notes) lines.push(`- ${ICON[n.level]} ${n.message}`);
  }
  lines.push("");
  if (!r.pass) {
    lines.push(
      "**쉽게 말하면:** ⛔ 표시는 이대로 올리면 동작하지 않거나 보드가 상할 수 있는 연결이에요. 설명대로 핀 번호(코드와 실제 선)를 바꾼 뒤 check_wiring을 다시 실행하세요.",
    );
  } else if (r.warnings) {
    lines.push("**쉽게 말하면:** 금지된 연결은 없어요. ⚠️는 동작은 하지만 한 번 더 확인할 부분이에요. 확인했으면 compile → upload 하세요.");
  } else {
    lines.push("**쉽게 말하면:** 코드의 핀이 모두 NU40DK 핀맵과 맞아요. 이제 compile → upload 하세요.");
  }
  const external = r.uses.some((u) => u.pin !== null && !resolvePinIsOnboard(u.pin));
  if (external) lines.push("전원 규칙: 센서 VCC는 3V3, GND는 GND에. 5V 신호를 GPIO에 직접 넣지 마세요.");
  lines.push("<sub>ℹ️ 이 검사는 코드와 핀맵만 본 것(정적 검사)이에요. 실제로 꽂은 선·모듈 주소 설정은 눈(사진)이나 시리얼 출력으로 확인하세요.</sub>");
  return lines.join("\n");
}

function resolvePinIsOnboard(pin: number): boolean {
  const bp = pinmap().pins.find((p) => p.arduino_pin === pin);
  return !!bp && (bp.functions.includes("LED") || bp.functions.includes("BUTTON"));
}
