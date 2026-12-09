#!/usr/bin/env node
/**
 * NU40 MCP → Claude Desktop용 MCP 번들(.mcpb) 만들기
 *
 *   node scripts/build-mcpb.mjs                 빌드 → 스테이징 → 점검 → dist/nu40.mcpb
 *   옵션: --no-build        server 빌드 건너뛰기 (dist가 이미 있을 때)
 *         --zip=auto|mcpb|node   auto: `npx @anthropic-ai/mcpb pack` 시도 후 실패하면 순수 Node zip
 *         --out=<파일>     기본 dist/nu40.mcpb
 *         --keep-stage     스테이징 폴더를 지우지 않음
 *         --no-smoke       스테이징된 서버 연결 점검 건너뛰기
 *
 * 번들 구조
 *   manifest.json               (mcpb/manifest.json + server/package.json 버전)
 *   server/dist/**              빌드 결과
 *   server/node_modules/**      운영(production) 의존성만 (package-lock.json 기준)
 *   server/package.json
 *   knowledge/**                지식 베이스
 *   README.md, LICENSE
 *
 * 주의: @resvg/resvg-js(선택, PNG 변환)는 빌드한 PC의 OS용 바이너리만 들어갑니다.
 *       다른 OS에서는 PNG 대신 SVG/HTML로 동작합니다.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const serverDir = path.join(root, "server");

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => {
  const hit = argv.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.slice(n.length + 3) : d;
};
const ZIP_MODE = opt("zip", "auto");
const OUT = path.resolve(root, opt("out", path.join("dist", "nu40.mcpb")));

const log = (s = "") => process.stdout.write(s + "\n");
function die(msg) {
  log(`❌ ${msg}`);
  process.exit(1);
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", windowsHide: true, ...opts });
  return r.status ?? -1;
}
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;

/* ---------------------------------------------------------------- 1. 빌드 */
function build() {
  if (flag("no-build")) return log("1) 빌드 건너뜀 (--no-build)");
  const tsc = path.join(serverDir, "node_modules", "typescript", "bin", "tsc");
  if (!fs.existsSync(tsc)) {
    if (fs.existsSync(path.join(serverDir, "dist", "index.js"))) return log("1) typescript가 없어 기존 dist 사용");
    die("server/node_modules가 없습니다. 먼저 실행: cd server && npm ci");
  }
  log("1) 서버 빌드 (tsc)");
  if (run(process.execPath, [tsc, "-p", path.join(serverDir, "tsconfig.json")], { cwd: serverDir }) !== 0) die("빌드 실패");
}

/* ---------------------------------------------------------------- 2. 스테이징 */
function copyDir(src, dst, filter = () => true) {
  let files = 0;
  let bytes = 0;
  const walk = (s, d) => {
    fs.mkdirSync(d, { recursive: true });
    for (const ent of fs.readdirSync(s, { withFileTypes: true })) {
      const sp = path.join(s, ent.name);
      const dp = path.join(d, ent.name);
      if (!filter(sp, ent)) continue;
      if (ent.isDirectory()) walk(sp, dp);
      else if (ent.isFile()) {
        fs.copyFileSync(sp, dp);
        files++;
        bytes += fs.statSync(sp).size;
      }
    }
  };
  walk(src, dst);
  return { files, bytes };
}

/** package-lock.json에서 운영 의존성 폴더 목록 (devDependencies 제외, 이 PC에 설치된 것만) */
function productionPackages() {
  const lockFile = path.join(serverDir, "package-lock.json");
  if (!fs.existsSync(lockFile)) die("server/package-lock.json이 없습니다 (npm install 먼저)");
  const lock = JSON.parse(fs.readFileSync(lockFile, "utf8"));
  const out = [];
  for (const [key, meta] of Object.entries(lock.packages ?? {})) {
    if (!key.startsWith("node_modules/")) continue;
    if (meta.dev) continue; // 개발 전용 (typescript, @types/...)
    const dir = path.join(serverDir, ...key.split("/"));
    if (!fs.existsSync(dir)) continue; // 다른 OS용 선택 패키지 등
    out.push(key);
  }
  return out;
}

function stage() {
  const stageDir = path.join(os.tmpdir(), `nu40-mcpb-${Date.now()}`);
  log(`2) 스테이징: ${stageDir}`);
  fs.mkdirSync(stageDir, { recursive: true });

  const pkg = JSON.parse(fs.readFileSync(path.join(serverDir, "package.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "mcpb", "manifest.json"), "utf8"));
  manifest.version = pkg.version;
  if (fs.existsSync(path.join(root, "mcpb", "icon.png"))) {
    fs.copyFileSync(path.join(root, "mcpb", "icon.png"), path.join(stageDir, "icon.png"));
    manifest.icon = "icon.png";
  }
  fs.writeFileSync(path.join(stageDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  const sDist = copyDir(path.join(serverDir, "dist"), path.join(stageDir, "server", "dist"));
  log(`   server/dist        ${sDist.files}개 파일, ${mb(sDist.bytes)}`);

  // package.json: 의존성 정보만 (scripts 제거 - 번들 안에서 npm을 돌리지 않음)
  const slimPkg = { name: pkg.name, version: pkg.version, type: pkg.type, main: pkg.main, license: pkg.license, dependencies: pkg.dependencies, optionalDependencies: pkg.optionalDependencies };
  fs.writeFileSync(path.join(stageDir, "server", "package.json"), JSON.stringify(slimPkg, null, 2) + "\n");

  let nmFiles = 0;
  let nmBytes = 0;
  const pkgs = productionPackages();
  for (const key of pkgs) {
    const src = path.join(serverDir, ...key.split("/"));
    const dst = path.join(stageDir, "server", ...key.split("/"));
    // 중첩된 node_modules는 따로 목록에 있으므로 여기서는 건너뜀
    const r = copyDir(src, dst, (p, ent) => !(ent.isDirectory() && ent.name === "node_modules") && keepFile(p, ent));
    nmFiles += r.files;
    nmBytes += r.bytes;
  }
  log(`   server/node_modules ${pkgs.length}개 패키지, ${nmFiles}개 파일, ${mb(nmBytes)}`);

  const k = copyDir(path.join(root, "knowledge"), path.join(stageDir, "knowledge"), (p, ent) => !/^\.|\.bak-/.test(ent.name));
  log(`   knowledge          ${k.files}개 파일, ${mb(k.bytes)}`);
  for (const f of ["README.md", "LICENSE"]) if (fs.existsSync(path.join(root, f))) fs.copyFileSync(path.join(root, f), path.join(stageDir, f));
  return stageDir;
}

/** node_modules 안에서 실행에 필요 없는 파일 빼기 (용량 절약) */
function keepFile(p, ent) {
  if (ent.isDirectory()) return !/^(\.github|\.vscode|__tests__|coverage)$/i.test(ent.name);
  if (/\.(map|tsbuildinfo)$/i.test(ent.name)) return false;
  if (/^(CHANGELOG|HISTORY)(\.md)?$/i.test(ent.name)) return false;
  return true;
}

/* ---------------------------------------------------------------- 3. 점검 */
function smoke(stageDir) {
  if (flag("no-smoke")) return log("3) 연결 점검 건너뜀 (--no-smoke)");
  log("3) 스테이징된 서버 연결 점검 (번들에 필요한 파일이 다 들어갔는지)");
  const smokeJs = path.join(serverDir, "test", "smoke-client.mjs");
  const code = run(process.execPath, [smokeJs, `--entry=${path.join(stageDir, "server", "dist", "index.js")}`, "--no-doctor", "--quiet"], {
    env: { ...process.env, NU40_KNOWLEDGE_DIR: path.join(stageDir, "knowledge") },
  });
  if (code !== 0) die("스테이징된 서버가 시작되지 않습니다 (의존성 누락?)");
}

/* ---------------------------------------------------------------- 4. 압축 */
function findNpx() {
  const dir = path.dirname(process.execPath);
  const cands = [path.join(dir, "node_modules", "npm", "bin", "npx-cli.js"), path.join(dir, "..", "lib", "node_modules", "npm", "bin", "npx-cli.js")];
  return cands.find((c) => fs.existsSync(c));
}

function packWithMcpb(stageDir) {
  const npx = findNpx();
  if (!npx) {
    log("   npx를 찾지 못했습니다");
    return false;
  }
  log("4) npx @anthropic-ai/mcpb pack (공식 도구: manifest 검사 + 압축)");
  const env = { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}` };
  const code = run(process.execPath, [npx, "-y", "@anthropic-ai/mcpb@^2", "pack", stageDir, OUT], { env });
  return code === 0 && fs.existsSync(OUT);
}

// ---- 순수 Node zip (외부 도구가 없을 때) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}
function listFiles(dir, base = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) listFiles(p, base, out);
    else if (ent.isFile()) out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}
function packWithNode(stageDir) {
  log("4) 순수 Node zip으로 압축");
  const files = listFiles(stageDir);
  const fd = fs.openSync(OUT, "w");
  const central = [];
  let offset = 0;
  const write = (buf) => {
    fs.writeSync(fd, buf);
    offset += buf.length;
  };
  for (const rel of files) {
    const data = fs.readFileSync(path.join(stageDir, ...rel.split("/")));
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const name = Buffer.from(rel, "utf8");
    const crc = crc32(data);
    const { time, date } = dosTime(fs.statSync(path.join(stageDir, ...rel.split("/"))).mtime);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 파일명
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const headerOffset = offset;
    write(local);
    write(name);
    write(body);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(0x031e, 4); // made by: UNIX, 3.0 (권한 비트 보존)
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(useDeflate ? 8 : 0, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(date, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    cen.writeUInt32LE(headerOffset, 42);
    central.push(Buffer.concat([cen, name]));
  }
  const cdStart = offset;
  for (const c of central) write(c);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(offset - cdStart, 12);
  end.writeUInt32LE(cdStart, 16);
  fs.writeSync(fd, end);
  fs.closeSync(fd);
  if (files.length > 0xffff) die("파일이 너무 많습니다 (zip64 미지원)");
  return true;
}

/* ---------------------------------------------------------------- main */
log("NU40 MCP 번들(.mcpb) 만들기");
build();
if (!fs.existsSync(path.join(serverDir, "dist", "index.js"))) die("server/dist/index.js가 없습니다");
const stageDir = stage();
smoke(stageDir);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
if (fs.existsSync(OUT)) fs.rmSync(OUT);
let packed = false;
if (ZIP_MODE !== "node") packed = packWithMcpb(stageDir);
if (!packed) {
  if (ZIP_MODE === "mcpb") die("mcpb pack 실패");
  if (ZIP_MODE === "auto") log("   mcpb pack을 쓸 수 없어 순수 Node zip으로 만듭니다");
  packed = packWithNode(stageDir);
}
if (!flag("keep-stage")) fs.rmSync(stageDir, { recursive: true, force: true });
else log(`스테이징 폴더 유지: ${stageDir}`);
const size = fs.statSync(OUT).size;
log("");
log(`✅ 완성: ${OUT} (${mb(size)})`);
log("   Claude Desktop에서 파일을 더블클릭하거나, 설정 → 확장 프로그램 → 설치 로 끌어다 놓으세요.");
log("   arduino-cli와 보드 패키지(nucode:nrf52)는 따로 준비해야 합니다 (scripts/install.ps1 또는 Arduino IDE).");
