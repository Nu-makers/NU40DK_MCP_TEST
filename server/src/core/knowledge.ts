/**
 * 지식 베이스 로더.
 * knowledge/ (+ 확장 폴더)를 실행 중에 읽는다. 파일이 바뀌면 다음 호출에서 자동 반영된다.
 */
import fs from "node:fs";
import path from "node:path";
import { extraKnowledgeDirs, isInside, knowledgeDir } from "./paths.js";
import type { BoardPin, PinmapFile, SensorEntry } from "./types.js";

/* ---------------- 공통 유틸 ---------------- */

const mtimeCache = new Map<string, { mtime: number; value: unknown }>();

function readCached<T>(file: string, parse: (txt: string) => T): T {
  const st = fs.statSync(file);
  const hit = mtimeCache.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit.value as T;
  const value = parse(fs.readFileSync(file, "utf8"));
  mtimeCache.set(file, { mtime: st.mtimeMs, value });
  return value;
}

export function allKnowledgeRoots(): string[] {
  return [knowledgeDir(), ...extraKnowledgeDirs()];
}

function walk(dir: string, exts: string[], out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, exts, out);
    else if (exts.includes(path.extname(ent.name).toLowerCase())) out.push(p);
  }
  return out;
}

/* ---------------- 매니페스트 ---------------- */

export interface KnowledgeManifest {
  name: string;
  version: string;
  updated: string;
  board: string;
  fqbn: string;
  sources: { title: string; url?: string; note?: string }[];
}

export function manifest(): KnowledgeManifest {
  const f = path.join(knowledgeDir(), "manifest.json");
  if (!fs.existsSync(f)) {
    return { name: "nu40-knowledge", version: "dev", updated: "", board: "NU40DK", fqbn: "nucode:nrf52:nu40dk", sources: [] };
  }
  return readCached(f, (t) => JSON.parse(t) as KnowledgeManifest);
}

/* ---------------- 핀맵 ---------------- */

export function pinmap(): PinmapFile {
  const f = path.join(knowledgeDir(), "board", "pinmap.json");
  return readCached(f, (t) => JSON.parse(t) as PinmapFile);
}

/* ---------------- 공식 문서와 다른 항목 ---------------- */

export interface DiscrepancyItem {
  id: string;
  topic: string;
  official_says: string;
  actual: string;
  evidence: { title: string; section?: string; url?: string }[];
  verified: { method: string; date: string; board: string | null };
  affects: string[];
  mcp_handling?: string;
}

/** knowledge/board/discrepancies.json (없으면 빈 목록) */
export function discrepancies(): { version: string; about: string; items: DiscrepancyItem[] } {
  const f = path.join(knowledgeDir(), "board", "discrepancies.json");
  if (!fs.existsSync(f)) return { version: "", about: "", items: [] };
  return readCached(f, (t) => JSON.parse(t));
}

function norm(s: string): string {
  return s.trim().toUpperCase().replace(/\s+/g, "").replace(/^D(?=\d+$)/, "");
}

/**
 * 핀 참조 해석: 13, "13", "D13", "P0.13", "p0_13", "A0", "LED_BUILTIN", "PIN_LED1", "SDA", "L12", "3V3", "GND" ...
 * GND처럼 여러 개인 핀은 첫 번째를 반환.
 */
export function resolvePin(ref: string | number): BoardPin | undefined {
  const pm = pinmap();
  if (typeof ref === "number" || /^\d+$/.test(String(ref).trim())) {
    const n = Number(ref);
    return pm.pins.find((p) => p.arduino_pin === n);
  }
  const r = norm(String(ref)).replace(/^P(\d)[._](\d{1,2})$/, (_m, a, b) => `P${a}.${String(b).padStart(2, "0")}`);
  return (
    pm.pins.find((p) => norm(p.name) === r) ||
    pm.pins.find((p) => p.mcu_pin && norm(p.mcu_pin) === r) ||
    pm.pins.find((p) => p.header && norm(p.header) === r) ||
    pm.pins.find((p) => p.aliases.some((a) => norm(a) === r)) ||
    // "D13" → 13
    (/^D\d+$/i.test(String(ref).trim()) ? pm.pins.find((p) => p.arduino_pin === Number(String(ref).trim().slice(1))) : undefined)
  );
}

/* ---------------- 센서 카탈로그 ---------------- */

export function sensors(): SensorEntry[] {
  const out = new Map<string, SensorEntry>();
  for (const root of allKnowledgeRoots()) {
    for (const f of walk(path.join(root, "sensors", "catalog"), [".json"])) {
      try {
        const e = readCached(f, (t) => normalizeSensor(JSON.parse(t)));
        if (e) out.set(e.id, e); // 확장 폴더가 같은 id면 덮어씀
      } catch {
        /* 잘못된 JSON은 건너뜀 */
      }
    }
  }
  return [...out.values()];
}

export function sensorById(id: string): SensorEntry | undefined {
  const key = id.trim().toLowerCase();
  return sensors().find((s) => s.id.toLowerCase() === key);
}

/**
 * 센서 JSON 정리: 필수 필드(id, name)가 없으면 버리고, 배열 필드는 배열로 맞춘다.
 * 강사가 손으로 추가한 파일에 aliases가 빠져도 검색 전체가 멈추지 않게 한다.
 */
function normalizeSensor(raw: any): SensorEntry | undefined {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !raw.id.trim()) return undefined;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : []);
  return {
    ...raw,
    id: raw.id.trim(),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name : raw.id,
    aliases: strs(raw.aliases),
    interface: strs(raw.interface),
    category: typeof raw.category === "string" ? raw.category : "other",
    i2c_addresses: raw.i2c_addresses === undefined ? undefined : strs(raw.i2c_addresses),
    module_pins: Array.isArray(raw.module_pins) ? raw.module_pins.filter((p: any) => p && typeof p.name === "string") : raw.module_pins,
    default_wiring: Array.isArray(raw.default_wiring) ? raw.default_wiring.filter((w: any) => w && typeof w.module_pin === "string") : raw.default_wiring,
  } as SensorEntry;
}

/** 띄어쓰기·하이픈 없이 비교하기 위한 형태 ("조도 센서" ↔ "조도센서", "KY-018" ↔ "ky018") */
export function compactText(s: string): string {
  return s.toLowerCase().replace(/[\s\-_.()/·,]+/g, "");
}

// 한국어 질의 끝의 조사·흔한 단어 ("조도센서는" → "조도센서" → "조도")
const KO_TAIL = /(센서|모듈|으로|에서|에게|하고|이랑|랑|을|를|은|는|이|가|의|로|에|와|과)$/;

/** 검색어 한 개 → 비교할 변형들 (원형 + 조사·'센서' 뗀 형태) */
export function tokenVariants(t: string): string[] {
  const out = [t];
  let x = t;
  for (let i = 0; i < 3; i++) {
    const y = x.replace(KO_TAIL, "");
    if (y === x || y.length < 2) break;
    out.push(y);
    x = y;
  }
  return out;
}

/** 짧은 영문/숫자(ir, led, pir)는 단어 경계로만 (안 그러면 'ir'이 'environment'에 걸린다) */
function shortAscii(t: string): boolean {
  return /^[a-z0-9]{1,3}$/.test(t);
}
function escRe(t: string): string {
  return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/** hay 안에 t가 몇 번 나오나 (짧은 영문은 단어 경계, 그 밖에는 부분 문자열; 최대 cap) */
export function countHits(hay: string, t: string, cap = 5): number {
  if (!t) return 0;
  if (shortAscii(t)) return Math.min(cap, (hay.match(new RegExp(`(?<![a-z0-9])${escRe(t)}(?![a-z0-9])`, "g")) ?? []).length);
  let n = 0;
  for (let i = hay.indexOf(t); i >= 0 && n < cap; i = hay.indexOf(t, i + t.length)) n++;
  return n;
}

/** 이름/별칭/모델명으로 센서 검색. 점수 높은 순 */
export function searchSensors(query: string, limit = 5): { entry: SensorEntry; score: number }[] {
  const q = query.toLowerCase().trim();
  const qc = compactText(q);
  if (!qc) return [];
  const tokens = tokenize(q);
  const scored = sensors().map((e) => {
    const names = [e.id, e.name, e.name_en ?? "", ...e.aliases];
    const hay = [...names, e.category, ...(e.interface ?? [])].join(" ").toLowerCase();
    const hayC = compactText(hay);
    let score = 0;
    if (compactText(e.id) === qc) score += 100;
    else if (names.some((a) => compactText(a) === qc)) score += 80;
    // 질의 전체가 이름에 들어 있음 ("조도센서는" → '조도센서'까지 줄여서도 비교)
    if (shortAscii(qc) ? countHits(hay, qc, 1) > 0 : hay.includes(q) || tokenVariants(qc).some((v) => v.length >= 3 && hayC.includes(v))) score += 30;
    for (const t of tokens) {
      const hit = tokenVariants(t).find((v) => countHits(hay, v, 1) > 0 || (!shortAscii(v) && v.length >= 2 && hayC.includes(compactText(v))));
      if (hit) score += hit.length >= 3 ? 10 : 4;
    }
    return { entry: e, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/* ---------------- 문서 (마크다운) ---------------- */

export interface DocInfo {
  /** knowledge 루트 기준 상대 경로 (슬래시) */
  id: string;
  title: string;
  file: string;
  category: string; // 첫 폴더 이름 (board, connect, sensors, wiki, ...)
}

export function listDocs(): DocInfo[] {
  const docs: DocInfo[] = [];
  for (const root of allKnowledgeRoots()) {
    for (const f of walk(root, [".md"])) {
      const id = path.relative(root, f).split(path.sep).join("/");
      if (id.startsWith("examples/")) continue; // 예제 README는 예제 쪽에서 다룸
      const txt = fs.readFileSync(f, "utf8");
      const h = txt.match(/^#\s+(.+)$/m);
      docs.push({ id, title: h ? h[1].trim() : id, file: f, category: id.includes("/") ? id.split("/")[0] : "general" });
    }
  }
  return docs;
}

export function readDoc(id: string): string | undefined {
  for (const root of allKnowledgeRoots()) {
    const f = path.resolve(root, id);
    if (!isInside(root, f)) continue;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return fs.readFileSync(f, "utf8");
  }
  return undefined;
}

export function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^0-9a-z가-힣_.]+/i)
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length >= 2);
}

interface Chunk {
  doc: DocInfo;
  heading: string;
  text: string;
}

function chunks(): Chunk[] {
  const out: Chunk[] = [];
  for (const d of listDocs()) {
    // 위키 스냅샷의 YAML 머리말(---title/source---)은 검색 조각에서 뺀다 (안 빼면 같은 문서가 두 번, 날 YAML로 나옴)
    const txt = fs.readFileSync(d.file, "utf8").replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
    const parts = txt.split(/^(?=#{1,3}\s)/m);
    for (const part of parts) {
      if (!part.trim()) continue;
      const hm = part.match(/^#{1,3}\s+(.+)$/m);
      out.push({ doc: d, heading: hm ? hm[1].trim() : d.title, text: part.trim() });
    }
  }
  return out;
}

/** 지식 베이스 전체 검색 (위키·데이터시트·연동·문제해결 문서). 학습된 문서를 AI가 근거로 쓰게 한다. */
export function searchDocs(query: string, limit = 5, category?: string): { id: string; title: string; heading: string; score: number; excerpt: string }[] {
  const tokens = tokenize(query);
  if (!tokens.length) return [];
  const q = query.toLowerCase();
  const res = chunks()
    .filter((c) => !category || c.doc.category === category)
    .map((c) => {
      const low = c.text.toLowerCase();
      const head = c.heading.toLowerCase();
      let score = 0;
      if (low.includes(q)) score += 20;
      let lowC: string | undefined;
      let matched = 0;
      for (const t of tokens) {
        // 조사를 뗀 형태까지 보고, 띄어쓰기 없이 쓴 한국어("조도센서")는 띄어쓰기를 무시하고 한 번 더 비교
        let n = 0;
        let used = t;
        for (const v of tokenVariants(t)) {
          n = countHits(low, v);
          if (!n && /[가-힣]/.test(v) && v.length >= 3) {
            lowC ??= compactText(low);
            n = countHits(lowC, v);
          }
          if (n) {
            used = v;
            break;
          }
        }
        if (n) {
          score += n * (used.length >= 3 ? 2 : 1);
          matched++;
        }
        const headHit = countHits(head, used, 1) || (used !== t && countHits(head, t, 1)) || (/[가-힣]/.test(used) && used.length >= 3 && countHits(compactText(head), used, 1));
        if (headHit) score += 6;
      }
      // 검색어 여러 개 중 일부만 맞는 조각은 낮추고, 전부 맞으면 올린다 ("LED 극성" → LED만 많이 나오는 BLE 문서보다 둘 다 있는 문서)
      if (tokens.length > 1) score = Math.round((score * matched) / tokens.length) + (matched === tokens.length ? 10 : 0);
      return { c, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return res.map(({ c, score }) => ({
    id: c.doc.id,
    title: c.doc.title,
    heading: c.heading,
    score,
    excerpt: c.text.length > 1200 ? c.text.slice(0, 1200) + "\n…(생략: 전체는 리소스로 읽기)" : c.text,
  }));
}

/* ---------------- 예제 ---------------- */

export interface ExampleInfo {
  name: string;
  dir: string;
  ino: string;
  title: string;
  description: string;
  sensors: string[];
  libraries: string[];
  verified: { compile: boolean; hardware: boolean };
}

export function examples(): ExampleInfo[] {
  const out = new Map<string, ExampleInfo>();
  for (const root of allKnowledgeRoots()) {
    const exRoot = path.join(root, "examples");
    if (!fs.existsSync(exRoot)) continue;
    for (const ent of fs.readdirSync(exRoot, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const dir = path.join(exRoot, ent.name);
      const ino = path.join(dir, `${ent.name}.ino`);
      if (!fs.existsSync(ino)) continue;
      let meta: any = {};
      const mf = path.join(dir, "meta.json");
      if (fs.existsSync(mf)) {
        try {
          meta = JSON.parse(fs.readFileSync(mf, "utf8"));
        } catch {
          /* ignore */
        }
      }
      out.set(ent.name, {
        name: ent.name,
        dir,
        ino,
        title: meta.title ?? ent.name,
        description: meta.description ?? "",
        sensors: meta.sensors ?? [],
        libraries: meta.libraries ?? [],
        verified: { compile: !!meta.verified?.compile, hardware: !!meta.verified?.hardware },
      });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function exampleByName(name: string): ExampleInfo | undefined {
  return examples().find((e) => e.name.toLowerCase() === name.toLowerCase());
}

/* ---------------- 라이브러리 허용 목록 ---------------- */

export interface LibraryInfo {
  name: string; // arduino-cli 설치 이름
  version?: string;
  purpose: string;
  include?: string;
  verified_compile: boolean;
  notes?: string;
}

export function libraries(): LibraryInfo[] {
  const f = path.join(knowledgeDir(), "libraries.json");
  if (!fs.existsSync(f)) return [];
  const data = readCached(f, (t) => JSON.parse(t) as { libraries: LibraryInfo[] } | LibraryInfo[]);
  return Array.isArray(data) ? data : data.libraries;
}
