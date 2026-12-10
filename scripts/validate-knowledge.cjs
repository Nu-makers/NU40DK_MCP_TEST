// 지식 베이스 검증 (센서 카탈로그·예제·라이브러리·핀맵 일관성)
// 사용: node scripts/validate-knowledge.cjs [repoRoot]
const fs = require("fs");
const path = require("path");
const repo = process.argv[2] || path.resolve(__dirname, "..");
const K = path.join(repo, "knowledge");
const errs = [];
const warns = [];
const E = (m) => errs.push(m);
const W = (m) => warns.push(m);

const pinmap = JSON.parse(fs.readFileSync(path.join(K, "board", "pinmap.json"), "utf8"));
const pinByNum = new Map(pinmap.pins.filter((p) => p.arduino_pin !== null).map((p) => [p.arduino_pin, p]));

const CATS = ["environment", "light", "sound", "motion", "distance", "input", "output", "display", "actuator", "communication", "power", "other"];
const IFS = ["digital-in", "digital-out", "pwm", "analog", "i2c", "spi", "uart", "onewire", "single-wire", "ir", "pulse", "quadrature"];
const ROLES = ["vcc", "gnd", "signal", "sda", "scl", "mosi", "miso", "sck", "cs", "tx", "rx", "analog", "digital", "trig", "echo", "other"];
const POWER = ["3V3", "GND", "VBUS", "VIN"];

let libs = [];
try {
  const lj = JSON.parse(fs.readFileSync(path.join(K, "libraries.json"), "utf8"));
  libs = Array.isArray(lj) ? lj : lj.libraries;
  for (const l of libs) {
    for (const f of ["name", "purpose", "verified_compile"]) if (l[f] === undefined) E(`libraries.json ${l.name}: ${f} 없음`);
  }
} catch (e) { E("libraries.json 파싱 실패: " + e.message); }
const libNames = new Set(libs.map((l) => l.name));

const exDir = path.join(K, "examples");
const exNames = new Set(fs.readdirSync(exDir).filter((d) => fs.existsSync(path.join(exDir, d, d + ".ino"))));

const catDir = path.join(K, "sensors", "catalog");
const ids = new Set();
let n = 0;
const stats = { compileOk: 0, compileFail: [], vbus: [], levelShift: [] };
for (const f of fs.readdirSync(catDir)) {
  if (!f.endsWith(".json")) { W("catalog 에 json 이 아닌 파일: " + f); continue; }
  let e;
  try { e = JSON.parse(fs.readFileSync(path.join(catDir, f), "utf8")); } catch (x) { E(`${f}: JSON 파싱 실패 ${x.message}`); continue; }
  n++;
  const id = f.replace(/\.json$/, "");
  const P = (m) => E(`${id}: ${m}`);
  if (e.id !== id) P(`id(${e.id}) != 파일명`);
  if (ids.has(e.id)) P("중복 id");
  ids.add(e.id);
  for (const k of ["name", "beginner_tip"]) if (typeof e[k] !== "string" || !e[k]) P(`${k} 없음`);
  if (!Array.isArray(e.aliases) || !e.aliases.length) P("aliases 없음");
  if (!CATS.includes(e.category)) P("category 잘못됨: " + e.category);
  if (!Array.isArray(e.interface) || !e.interface.length || e.interface.some((i) => !IFS.includes(i))) P("interface 잘못됨: " + e.interface);
  if (!e.supply || typeof e.supply.min_v !== "number" || typeof e.supply.max_v !== "number" || !["3V3", "VBUS", "VIN"].includes(e.supply.recommended)) P("supply 잘못됨");
  else if (e.supply.min_v > e.supply.max_v) P("supply min > max");
  if (!["yes", "no", "maybe"].includes(e.works_at_3v3)) P("works_at_3v3 잘못됨");
  if (typeof e.needs_level_shift !== "boolean") P("needs_level_shift 가 boolean 아님");
  if (e.qwiic !== undefined && typeof e.qwiic !== "boolean") P("qwiic 가 boolean 아님");
  if (!Array.isArray(e.module_pins) || !e.module_pins.length) P("module_pins 없음");
  const mpRole = new Map();
  for (const mp of e.module_pins || []) {
    if (!mp.name || !ROLES.includes(mp.role)) P(`module_pin 잘못됨: ${JSON.stringify(mp)}`);
    if (mpRole.has(mp.name)) P("module_pin 이름 중복: " + mp.name);
    mpRole.set(mp.name, mp.role);
  }
  if (!Array.isArray(e.default_wiring) || !e.default_wiring.length) P("default_wiring 없음");
  const used = new Map();
  for (const w of e.default_wiring || []) {
    if (!mpRole.has(w.module_pin)) P(`default_wiring 의 module_pin '${w.module_pin}' 이 module_pins 에 없음`);
    const role = mpRole.get(w.module_pin);
    if (typeof w.board === "number") {
      const p = pinByNum.get(w.board);
      if (!p) { P(`보드 핀 ${w.board} 이 pinmap 에 없음`); continue; }
      const i2cOk = p.status === "caution" && ((w.board === 26 && role === "sda") || (w.board === 27 && role === "scl"));
      if (p.status !== "free" && !i2cOk) P(`보드 핀 ${w.board}(${p.name}) status=${p.status} (free 아님)`);
      if (used.has(w.board)) P(`보드 핀 ${w.board} 를 두 번 사용`);
      used.set(w.board, w.module_pin);
      if (role === "vcc" || role === "gnd") P(`전원 핀 ${w.module_pin} 을 GPIO ${w.board} 에 연결`);
      if (p.analog === null && (role === "analog")) P(`아날로그 핀 ${w.module_pin} 을 ADC 가 없는 ${w.board} 에 연결`);
    } else if (!POWER.includes(w.board)) P(`board 값 잘못됨: ${w.board}`);
    else {
      if (w.board === "GND" && role && role !== "gnd") W(`${id}: ${w.module_pin}(${role}) → GND`);
      if (w.board === "VBUS") stats.vbus.push(id);
    }
  }
  if (e.supply && e.supply.recommended === "VBUS" && !(e.default_wiring || []).some((w) => w.board === "VBUS")) W(`${id}: 권장 전원 VBUS 인데 배선에 VBUS 없음`);
  if (e.i2c_addresses) for (const a of e.i2c_addresses) if (!/^0x[0-9A-F]{2}$/.test(a)) P("i2c 주소 형식: " + a);
  if (e.interface && e.interface.includes("i2c") && !(e.i2c_addresses || []).length) P("i2c 인데 주소 없음");
  if (e.library !== null && e.library !== undefined) {
    if (!e.library.name || !e.library.include || typeof e.library.verified_compile !== "boolean") P("library 필드 부족");
    else if (!libNames.has(e.library.name)) P(`library '${e.library.name}' 이 libraries.json 에 없음`);
  }
  if (e.example && !exNames.has(e.example)) P(`example '${e.example}' 폴더 없음`);
  if (!e.example && !e.snippet) P("example 도 snippet 도 없음");
  if (e.snippet && e.snippet.includes("#include") && !e.snippet.includes("Adafruit_TinyUSB.h")) P("snippet 에 Adafruit_TinyUSB.h 없음");
  if (e.snippet && /LED_BUILTIN,\s*HIGH\);\s*\/\/[^\n]*켜/.test(e.snippet)) P("snippet 이 온보드 LED 를 HIGH 로 켬");
  if (!Array.isArray(e.cautions) || !e.cautions.length) P("cautions 없음");
  if (!e.verified || typeof e.verified.compile !== "boolean" || typeof e.verified.hardware !== "boolean") P("verified 잘못됨");
  else if (e.verified.compile) stats.compileOk++; else stats.compileFail.push(id);
  if (e.needs_level_shift) stats.levelShift.push(id);
  if (e.kits && e.kits.includes("keyes-37") && !e.uno_conversion) P("KY 모듈인데 uno_conversion 없음");
}

// 예제 meta
const catIds = ids;
for (const d of exNames) {
  const mf = path.join(exDir, d, "meta.json");
  if (!fs.existsSync(mf)) { E(`example ${d}: meta.json 없음`); continue; }
  let m;
  try { m = JSON.parse(fs.readFileSync(mf, "utf8")); } catch (x) { E(`example ${d}: meta 파싱 실패`); continue; }
  for (const k of ["title", "description", "sensors", "libraries", "pins", "verified", "compiled_with"]) if (m[k] === undefined) E(`example ${d}: meta.${k} 없음`);
  for (const s of m.sensors || []) if (!catIds.has(s)) E(`example ${d}: sensor id '${s}' 카탈로그에 없음`);
  for (const [k, v] of Object.entries(m.pins || {})) {
    if (typeof v === "number") {
      const p = pinByNum.get(v);
      if (!p) E(`example ${d}: pin ${k}=${v} 없음`);
      else if (p.status === "reserved") E(`example ${d}: pin ${k}=${v} reserved`);
    }
  }
  const ino = fs.readFileSync(path.join(exDir, d, d + ".ino"), "utf8");
  if (!ino.includes("Adafruit_TinyUSB.h")) E(`example ${d}: Adafruit_TinyUSB.h 없음`);
  if (/LED_STATE_ON\)/.test(ino)) E(`example ${d}: LED_STATE_ON 사용`);
  if (!m.verified.compile) W(`example ${d}: compile=false`);
}

// 공용 json
for (const f of ["sensors/pin-labels.json", "sensors/i2c-addresses.json", "sensors/_template.json"]) {
  const p = path.join(K, f);
  if (!fs.existsSync(p)) { E(`${f} 없음`); continue; }
  try {
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    if (f.endsWith("pin-labels.json")) {
      const L = j.labels || {};
      const bad = Object.entries(L).filter(([, v]) => !ROLES.includes(v.role));
      if (bad.length) E(`pin-labels 잘못된 role: ${bad.map((b) => b[0]).join(",")}`);
      console.log("pin-labels:", Object.keys(L).length);
    }
    if (f.endsWith("i2c-addresses.json")) {
      const keys = Object.keys(j).filter((k) => /^0x/.test(k));
      const bad = keys.filter((k) => !/^0x[0-9A-F]{2}$/.test(k) || !Array.isArray(j[k]));
      if (bad.length) E(`i2c-addresses 형식: ${bad.join(",")}`);
      if (!(j["0x6A"] || []).some((s) => /BQ25186/.test(s))) E("i2c-addresses: 0x6A BQ25186 없음");
      for (const k of keys) for (const s of j[k]) { const m = s.match(/\(([a-z0-9-]+)\)\s*$/); if (m && !catIds.has(m[1]) && !/^0x/.test(m[1])) W(`i2c-addresses ${k}: catalog id '${m[1]}' 없음`); }
      console.log("i2c addresses:", keys.length);
    }
  } catch (x) { E(`${f} 파싱 실패: ${x.message}`); }
}

console.log("catalog entries:", n, "compile ok:", stats.compileOk, "compile false:", stats.compileFail.join(",") || "-");
console.log("VBUS:", [...new Set(stats.vbus)].join(","));
console.log("needs_level_shift:", stats.levelShift.join(","));
console.log("examples:", exNames.size, "interfaces:", fs.readdirSync(path.join(K, "sensors", "interfaces")).filter((x) => x.endsWith(".md")).length);
console.log("WARN:", warns.length); for (const w of warns) console.log("  ", w);
console.log("ERROR:", errs.length); for (const e of errs) console.log("  ", e);
process.exit(errs.length ? 1 : 0);
