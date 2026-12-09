#!/usr/bin/env node
/**
 * knowledge/examples/<이름>/<이름>.ino 를 모두 arduino-cli로 컴파일해 통과/실패 표를 출력합니다.
 * 하나라도 실패하면 종료 코드 1 (CI에서 예제가 깨지면 바로 알 수 있게).
 *
 * 사용법
 *   node scripts/compile-examples.mjs                    전부
 *   node scripts/compile-examples.mjs blink dht11        일부만
 *   옵션: --install-libs     없는 헤더(#include)를 knowledge/libraries.json·meta.json·기본 표로 찾아 설치 후 다시 컴파일
 *         --fqbn=<FQBN>      기본: NU40_FQBN 또는 nucode:nrf52:nu40dk (meta.json의 "fqbn"이 있으면 그 값)
 *         --dir=<폴더>       examples 폴더 대신 다른 폴더 (여러 번 가능)
 *         --verbose          실패 시 컴파일 로그를 더 길게
 *
 * arduino-cli 찾는 순서는 서버(core/arduino.ts)와 같습니다:
 *   NU40_ARDUINO_CLI → PATH → Arduino IDE 2.x 내장본 → %LOCALAPPDATA%\Programs\arduino-cli
 * 설정 파일: NU40_ARDUINO_CONFIG → ~/.arduinoIDE/arduino-cli.yaml (있으면) → arduino-cli 기본값
 * meta.json에 "ci": false 가 있으면 건너뜁니다 (하드웨어 전용 예제 등).
 * 보드에 업로드하지 않습니다.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opts = (n) => argv.filter((a) => a.startsWith(`--${n}=`)).map((a) => a.slice(n.length + 3));
const only = argv.filter((a) => !a.startsWith("--"));
const DEFAULT_FQBN = opts("fqbn")[0] || process.env.NU40_FQBN || "nucode:nrf52:nu40dk";
const INSTALL_LIBS = flag("install-libs");
const VERBOSE = flag("verbose");

const log = (s = "") => process.stdout.write(s + "\n");
const IS_WIN = process.platform === "win32";

/* ---------------------------------------------------------------- arduino-cli */
function which(bin) {
  const exts = IS_WIN ? [".exe", ".cmd", ""] : [""];
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    for (const ext of exts) {
      const p = path.join(dir, bin + ext);
      if (dir && fs.existsSync(p)) return p;
    }
  }
  return undefined;
}
function findCli() {
  const exe = IS_WIN ? "arduino-cli.exe" : "arduino-cli";
  const ideRel = path.join("resources", "app", "lib", "backend", "resources", exe);
  const c = [process.env.NU40_ARDUINO_CLI, which("arduino-cli")];
  if (IS_WIN) {
    c.push(
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Arduino IDE", ideRel),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Arduino IDE", ideRel),
      process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Arduino IDE", ideRel),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "arduino-cli", exe),
    );
  } else if (process.platform === "darwin") {
    c.push(
      "/Applications/Arduino IDE.app/Contents/Resources/app/lib/backend/resources/arduino-cli",
      path.join(os.homedir(), "Applications/Arduino IDE.app/Contents/Resources/app/lib/backend/resources/arduino-cli"),
      "/opt/homebrew/bin/arduino-cli",
      "/usr/local/bin/arduino-cli",
      path.join(os.homedir(), ".local", "nu40", "arduino-cli", "arduino-cli"),
    );
  } else {
    c.push("/usr/local/bin/arduino-cli", path.join(os.homedir(), "bin", "arduino-cli"), path.join(os.homedir(), ".local", "nu40", "arduino-cli", "arduino-cli"));
  }
  return c.find((p) => p && fs.existsSync(p));
}
const CLI = findCli();
if (!CLI) {
  log("❌ arduino-cli를 찾지 못했습니다. Arduino IDE 2.x를 설치하거나 NU40_ARDUINO_CLI 환경변수로 경로를 지정하세요.");
  process.exit(1);
}
const CFG = [process.env.NU40_ARDUINO_CONFIG, path.join(os.homedir(), ".arduinoIDE", "arduino-cli.yaml")].find((p) => p && fs.existsSync(p));
const BASE = CFG ? ["--config-file", CFG] : [];

function cli(args, timeout = 600_000) {
  const r = spawnSync(CLI, [...BASE, ...args], { encoding: "utf8", windowsHide: true, timeout, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}\n${r.stderr ?? ""}${r.error ? `\n${r.error}` : ""}` };
}

/* ---------------------------------------------------------------- 라이브러리 이름 찾기 */
// 헤더 → 라이브러리 매니저 이름 (보드 코어에 들어있는 Wire, SPI, Servo, RotaryEncoder, bluefruit 등은 넣지 않음)
const FALLBACK_LIBS = {
  "DHT.h": "DHT sensor library",
  "Adafruit_Sensor.h": "Adafruit Unified Sensor",
  "OneWire.h": "OneWire",
  "DallasTemperature.h": "DallasTemperature",
  "IRremote.hpp": "IRremote",
  "IRremote.h": "IRremote",
  "Adafruit_SSD1306.h": "Adafruit SSD1306",
  "Adafruit_GFX.h": "Adafruit GFX Library",
  "Adafruit_I2CDevice.h": "Adafruit BusIO",
  "Adafruit_NeoPixel.h": "Adafruit NeoPixel",
  "Adafruit_MPU6050.h": "Adafruit MPU6050",
  "Adafruit_LSM6DS3TRC.h": "Adafruit LSM6DS",
  "Adafruit_LSM6DS33.h": "Adafruit LSM6DS",
  "Adafruit_BME280.h": "Adafruit BME280 Library",
  "Adafruit_AHTX0.h": "Adafruit AHTX0",
  "U8g2lib.h": "U8g2",
  "LiquidCrystal_I2C.h": "LiquidCrystal I2C",
};
function libraryTable(examples) {
  const map = { ...FALLBACK_LIBS };
  const add = (lib) => {
    if (!lib) return;
    const name = typeof lib === "string" ? lib : lib.name;
    const ver = typeof lib === "object" && lib.version ? `@${lib.version}` : "";
    const inc = typeof lib === "object" ? lib.include : undefined;
    if (inc) for (const h of String(inc).split(/[,\s]+/).filter(Boolean)) map[h.replace(/^<|>$/g, "")] = name + ver;
  };
  const lf = path.join(root, "knowledge", "libraries.json");
  if (fs.existsSync(lf)) {
    try {
      const j = JSON.parse(fs.readFileSync(lf, "utf8"));
      for (const l of Array.isArray(j) ? j : j.libraries ?? []) add(l);
    } catch (e) {
      log(`⚠️  knowledge/libraries.json 읽기 실패: ${e.message}`);
    }
  }
  for (const ex of examples) for (const l of ex.meta.libraries ?? []) add(l);
  return map;
}
const installed = new Set();
function installFor(header, table, meta) {
  let lib = table[header];
  // meta.json에 이름만 적힌 라이브러리가 하나뿐이면 그것으로 추정
  if (!lib) {
    const names = (meta.libraries ?? []).map((l) => (typeof l === "string" ? l : l?.name)).filter(Boolean);
    if (names.length === 1) lib = names[0];
  }
  if (!lib || installed.has(lib)) return false;
  installed.add(lib);
  log(`   ↳ ${header} 없음 → 라이브러리 설치: ${lib}`);
  const r = cli(["lib", "install", lib]);
  if (r.code !== 0) log(`     설치 실패: ${r.out.trim().split("\n").slice(-2).join(" ")}`);
  return r.code === 0;
}

/* ---------------------------------------------------------------- 예제 목록 */
const dirs = opts("dir").length ? opts("dir").map((d) => path.resolve(d)) : [path.join(root, "knowledge", "examples")];
const examples = [];
for (const d of dirs) {
  if (!fs.existsSync(d)) continue;
  for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const dir = path.join(d, ent.name);
    if (!fs.existsSync(path.join(dir, `${ent.name}.ino`))) continue;
    if (only.length && !only.includes(ent.name)) continue;
    let meta = {};
    const mf = path.join(dir, "meta.json");
    if (fs.existsSync(mf)) {
      try {
        meta = JSON.parse(fs.readFileSync(mf, "utf8"));
      } catch (e) {
        meta = { _metaError: e.message };
      }
    }
    examples.push({ name: ent.name, dir, meta });
  }
}
examples.sort((a, b) => a.name.localeCompare(b.name));
if (!examples.length) {
  log(only.length ? `❌ 예제를 찾지 못했습니다: ${only.join(", ")}` : "예제가 없습니다 (knowledge/examples/<이름>/<이름>.ino)");
  process.exit(only.length ? 1 : 0);
}

/* ---------------------------------------------------------------- 컴파일 */
log(`NU40 예제 일괄 컴파일 - ${examples.length}개`);
log(`arduino-cli: ${CLI}${CFG ? `  (설정 ${CFG})` : ""}`);
log(`FQBN: ${DEFAULT_FQBN}`);
log("");
const table = libraryTable(examples);
const rows = [];
const started = Date.now();

function firstError(out) {
  const lines = out.split(/\r?\n/);
  const e = lines.find((l) => /error:/i.test(l) && !/^Error during build/i.test(l)) ?? lines.find((l) => /Error/i.test(l)) ?? "";
  return e.replace(/^.*[\\/](?=[^\\/]+:\d+:)/, "").trim().slice(0, 160);
}

for (const ex of examples) {
  if (ex.meta.ci === false || ex.meta.skip_ci === true) {
    rows.push({ name: ex.name, status: "SKIP", secs: 0, flash: "", note: "meta.json: ci=false" });
    log(`➖ ${ex.name} (건너뜀)`);
    continue;
  }
  const fqbn = ex.meta.fqbn || DEFAULT_FQBN;
  const t0 = Date.now();
  let r;
  for (let attempt = 0; attempt < 4; attempt++) {
    // 빌드 결과는 arduino-cli 기본 캐시 폴더에 둠 (예제 폴더를 더럽히지 않고, 다시 돌릴 때 빠름)
    r = cli(["compile", "--fqbn", fqbn, ex.dir]);
    if (r.code === 0 || !INSTALL_LIBS) break;
    const missing = [...r.out.matchAll(/fatal error: ([\w./-]+): No such file or directory/g)].map((m) => m[1]);
    if (!missing.length || !missing.some((h) => installFor(path.basename(h), table, ex.meta))) break;
  }
  const secs = (Date.now() - t0) / 1000;
  const m = r.out.match(/Sketch uses ([\d,]+) bytes \((\d+)%\)/);
  const flash = m ? `${m[1]} B (${m[2]}%)` : "";
  if (r.code === 0) {
    rows.push({ name: ex.name, status: "PASS", secs, flash, note: ex.meta._metaError ? `meta.json 오류: ${ex.meta._metaError}` : "" });
    log(`✅ ${ex.name}  ${secs.toFixed(1)}초  ${flash}`);
  } else {
    const note = r.out.includes("Platform") && r.out.includes("not found") ? "보드 패키지 nucode:nrf52 미설치" : firstError(r.out);
    rows.push({ name: ex.name, status: "FAIL", secs, flash, note });
    log(`❌ ${ex.name}  ${note}`);
    if (VERBOSE) for (const l of r.out.trim().split("\n").slice(-25)) log(`     | ${l}`);
  }
}

/* ---------------------------------------------------------------- 결과 표 */
const pass = rows.filter((r) => r.status === "PASS").length;
const fail = rows.filter((r) => r.status === "FAIL").length;
const skip = rows.filter((r) => r.status === "SKIP").length;
const md = [
  "| 예제 | 결과 | 시간 | Flash | 메모 |",
  "| --- | --- | --- | --- | --- |",
  ...rows.map((r) => `| ${r.name} | ${r.status === "PASS" ? "✅ 통과" : r.status === "FAIL" ? "❌ 실패" : "➖ 건너뜀"} | ${r.secs ? `${r.secs.toFixed(1)}s` : ""} | ${r.flash} | ${r.note.replace(/\|/g, "\\|")} |`),
];
log("");
for (const l of md) log(l);
log("");
log(`합계: 통과 ${pass} · 실패 ${fail} · 건너뜀 ${skip}  (${((Date.now() - started) / 1000).toFixed(0)}초)`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## NU40 예제 컴파일 (${DEFAULT_FQBN})\n\n${md.join("\n")}\n\n통과 ${pass} · 실패 ${fail} · 건너뜀 ${skip}\n`);
}
process.exit(fail ? 1 : 0);
