#!/usr/bin/env node
/**
 * NU40 MCP - AI 도구 자동 등록
 *
 * PC에 설치된 AI 도구를 찾아 MCP 서버 "nu40"을 등록(또는 해제)합니다.
 *   Claude Desktop, Claude Code, Cursor, VS Code(Copilot), Codex CLI, Gemini CLI
 *
 * 안전 규칙
 *  - 파일을 고치기 전에 항상 <파일>.bak-<날짜시간> 백업을 만듭니다.
 *  - 다른 MCP 서버 설정은 그대로 둡니다. JSON/TOML 문법이 깨진 파일은 건드리지 않습니다.
 *  - node는 PATH에 없을 수 있으므로 node.exe 절대 경로와 server/dist/index.js 절대 경로를 씁니다.
 *
 * 사용법 (Node 20 이상, 외부 패키지 없음)
 *   node scripts/register-clients.mjs                       대화형 선택 (터미널이 아니면 설치된 도구 전부)
 *   node scripts/register-clients.mjs --clients=all         지원하는 도구 전부
 *   node scripts/register-clients.mjs --clients=cursor,vscode
 *   node scripts/register-clients.mjs --dry-run             바꿀 내용(diff)만 출력
 *   node scripts/register-clients.mjs --uninstall           등록 해제
 *   node scripts/register-clients.mjs --show                이 PC 경로로 만든 설정 예시만 출력
 *   node scripts/register-clients.mjs --status              도구별 상태: 설정 등록 / 실제 도구 호출 기록 (파일을 바꾸지 않음)
 *
 * 연결 상태는 단계별로 따로 봅니다 (설정만 쓰고 "연결 완료"라고 하지 않음)
 *   ① 설정 등록   ② 앱 재시작 필요   ③ 서버 실행 확인(Claude Code만 'claude mcp list'로 가능)
 *   ④ 실제 도구 호출 — 서버가 ~/.nu40/client-calls.json 에 앱 이름과 시각을 기록. 앱에서 "nu40 doctor 실행해줘"로 확인
 *
 * 옵션
 *   --clients=auto|all|<id,id>   id: claude-desktop, claude-code, cursor, vscode, codex, gemini
 *   --projects-dir=<폴더>        NU40_PROJECTS_DIR 환경변수로 등록
 *   --arduino-cli=<파일>         NU40_ARDUINO_CLI 환경변수로 등록 (IDE 내장본이 아닐 때)
 *   --arduino-config=<파일>      NU40_ARDUINO_CONFIG 환경변수로 등록
 *   --node=<node 경로>           기본: 지금 실행 중인 node (process.execPath)
 *   --server=<index.js 경로>     기본: <저장소>/server/dist/index.js
 *   --home=<폴더>                홈 폴더 바꾸기 (테스트용: 실제 설정 파일을 건드리지 않음, claude 명령도 실행 안 함)
 *   --yes                        묻지 않고 진행
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import readline from "node:readline/promises";

const SERVER_NAME = "nu40";
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");

/* ------------------------------------------------------------------ 인자 */

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      o._.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    if (eq > 0) o[a.slice(2, eq)] = a.slice(eq + 1);
    else {
      const key = a.slice(2);
      const valueKeys = ["clients", "projects-dir", "arduino-cli", "arduino-config", "node", "server", "home"];
      if (valueKeys.includes(key) && argv[i + 1] && !argv[i + 1].startsWith("--")) o[key] = argv[++i];
      else o[key] = true;
    }
  }
  return o;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || args.h) {
  const src = fs.readFileSync(fileURLToPath(import.meta.url), "utf8");
  const m = src.match(/\/\*\*([\s\S]*?)\*\//);
  console.log(m ? m[1].replace(/^ \* ?/gm, "").trim() : "도움말 없음");
  process.exit(0);
}

const DRY = !!args["dry-run"];
const UNINSTALL = !!args.uninstall;
const SHOW = !!args.show;
const FAKE_HOME = typeof args.home === "string";
const HOME = FAKE_HOME ? path.resolve(args.home) : os.homedir();
const IS_WIN = process.platform === "win32";
const IS_MAC = process.platform === "darwin";

const nodePath = path.resolve(typeof args.node === "string" ? args.node : process.execPath);
const serverEntry = path.resolve(typeof args.server === "string" ? args.server : path.join(repoRoot, "server", "dist", "index.js"));

const env = {};
if (typeof args["projects-dir"] === "string") env.NU40_PROJECTS_DIR = path.resolve(args["projects-dir"]);
if (typeof args["arduino-cli"] === "string") env.NU40_ARDUINO_CLI = path.resolve(args["arduino-cli"]);
if (typeof args["arduino-config"] === "string") env.NU40_ARDUINO_CONFIG = path.resolve(args["arduino-config"]);
const hasEnv = Object.keys(env).length > 0;

/* ------------------------------------------------------------------ 경로 */

const APPDATA = FAKE_HOME ? path.join(HOME, "AppData", "Roaming") : process.env.APPDATA || path.join(HOME, "AppData", "Roaming");
const LOCALAPPDATA = FAKE_HOME ? path.join(HOME, "AppData", "Local") : process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local");
const MAC_SUPPORT = path.join(HOME, "Library", "Application Support");
const XDG_CONFIG = FAKE_HOME ? path.join(HOME, ".config") : process.env.XDG_CONFIG_HOME || path.join(HOME, ".config");

const exists = (p) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

function which(bin) {
  if (FAKE_HOME) return undefined; // 테스트 모드에서는 실제 프로그램을 찾지 않음
  const exts = IS_WIN ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, bin + ext);
      if (exists(p) && fs.statSync(p).isFile()) return p;
    }
  }
  return undefined;
}

function claudeDesktopTargets() {
  if (IS_WIN) {
    const classicDir = path.join(APPDATA, "Claude");
    const targets = [];
    // Microsoft Store(MSIX) 설치본은 가상화된 AppData를 읽는다
    const pkgRoot = path.join(LOCALAPPDATA, "Packages");
    let msix = [];
    try {
      msix = fs.readdirSync(pkgRoot).filter((n) => /^Claude_/i.test(n) || /^AnthropicPBC\.Claude/i.test(n));
    } catch {
      /* 없음 */
    }
    for (const n of msix) targets.push(path.join(pkgRoot, n, "LocalCache", "Roaming", "Claude", "claude_desktop_config.json"));
    if (exists(classicDir) || targets.length === 0) targets.push(path.join(classicDir, "claude_desktop_config.json"));
    const installed = exists(classicDir) || msix.length > 0 || exists(path.join(LOCALAPPDATA, "AnthropicClaude"));
    return { installed, targets };
  }
  if (IS_MAC) {
    const dir = path.join(MAC_SUPPORT, "Claude");
    return { installed: exists(dir) || exists("/Applications/Claude.app"), targets: [path.join(dir, "claude_desktop_config.json")] };
  }
  const dir = path.join(XDG_CONFIG, "Claude");
  return { installed: exists(dir), targets: [path.join(dir, "claude_desktop_config.json")] };
}

function vscodeTargets() {
  const userDir = (flavor) =>
    IS_WIN ? path.join(APPDATA, flavor, "User") : IS_MAC ? path.join(MAC_SUPPORT, flavor, "User") : path.join(XDG_CONFIG, flavor, "User");
  const stable = userDir("Code");
  const insiders = userDir("Code - Insiders");
  const targets = [path.join(stable, "mcp.json")];
  if (exists(insiders)) targets.push(path.join(insiders, "mcp.json"));
  return { installed: exists(stable) || exists(insiders) || !!which("code"), targets };
}

function findClaudeCli() {
  const onPath = which("claude");
  if (onPath) return onPath;
  if (FAKE_HOME) return undefined;
  // 네이티브 설치본은 ~/.local/bin 에 있지만 새 터미널 전에는 PATH에 없을 수 있음
  for (const p of [path.join(HOME, ".local", "bin", IS_WIN ? "claude.exe" : "claude"), path.join(HOME, ".claude", "local", IS_WIN ? "claude.exe" : "claude")]) {
    if (exists(p)) return p;
  }
  return undefined;
}

const CLIENTS = [
  {
    id: "claude-desktop",
    label: "Claude Desktop",
    kind: "json",
    rootKey: "mcpServers",
    detect: () => claudeDesktopTargets(),
  },
  {
    id: "claude-code",
    label: "Claude Code",
    kind: "claude-cli",
    detect: () => ({ installed: !!findClaudeCli() || exists(path.join(HOME, ".claude.json")) || exists(path.join(HOME, ".claude")), targets: [] }),
  },
  {
    id: "cursor",
    label: "Cursor",
    kind: "json",
    rootKey: "mcpServers",
    detect: () => ({
      installed:
        exists(path.join(HOME, ".cursor")) ||
        (IS_WIN && exists(path.join(LOCALAPPDATA, "Programs", "cursor"))) ||
        (IS_MAC && exists("/Applications/Cursor.app")),
      targets: [path.join(HOME, ".cursor", "mcp.json")],
    }),
  },
  {
    id: "vscode",
    label: "VS Code (Copilot)",
    kind: "json",
    rootKey: "servers",
    vscode: true,
    detect: () => vscodeTargets(),
  },
  {
    id: "codex",
    label: "Codex CLI / ChatGPT 앱", // ChatGPT 데스크톱 앱은 Codex와 같은 ~/.codex/config.toml 을 쓴다
    kind: "toml",
    detect: () => {
      const dir = !FAKE_HOME && process.env.CODEX_HOME ? process.env.CODEX_HOME : path.join(HOME, ".codex");
      return { installed: exists(dir) || !!which("codex"), targets: [path.join(dir, "config.toml")] };
    },
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    kind: "json",
    rootKey: "mcpServers",
    detect: () => ({ installed: exists(path.join(HOME, ".gemini")) || !!which("gemini"), targets: [path.join(HOME, ".gemini", "settings.json")] }),
  },
];

/* ------------------------------------------------------------------ 연결 상태 (등록 ≠ 연결) */

// 서버가 남기는 실제 호출 기록 (server/src/core/client-log.ts 와 같은 위치)
const STATE_DIR = process.env.NU40_STATE_DIR ? path.resolve(process.env.NU40_STATE_DIR) : path.join(HOME, ".nu40");
const TEST_CLIENTS = new Set(["nu40-smoke"]);
// clientInfo.name 은 앱마다 다르다 → 이름이 비슷한 기록을 그 앱의 증거로 본다 (추정)
const CLIENT_NAME_HINT = {
  "claude-desktop": /claude-ai|claude desktop|^claude$/i,
  "claude-code": /claude-code/i,
  cursor: /cursor/i,
  vscode: /^(?!.*cursor).*(visual studio code|vscode|copilot)/i,
  codex: /codex|openai|chatgpt/i,
  gemini: /gemini/i,
};

function readCallLog() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(STATE_DIR, "client-calls.json"), "utf8"));
    return Object.values(j.clients ?? {});
  } catch {
    return [];
  }
}

function localTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 설정 파일에 nu40 항목이 있는지 (파일을 바꾸지 않음) */
function isRegistered(c, file) {
  try {
    const t = fs.readFileSync(file, "utf8");
    if (c.kind === "toml") return /^\s*\[\s*mcp_servers\.("?)nu40\1\s*\]/m.test(t);
    const j = JSON.parse(t.replace(/^﻿/, ""));
    return !!j?.[c.rootKey]?.[SERVER_NAME];
  } catch {
    return false;
  }
}

/** Claude Code는 'claude mcp list'가 서버를 실제로 실행해 상태를 점검한다 (✓ Connected / ✗ Failed) */
function claudeHealth() {
  const exe = findClaudeCli();
  if (!exe || FAKE_HOME) return undefined;
  const isScript = /\.(cmd|bat)$/i.test(exe);
  const r = isScript
    ? spawnSync(`${q(exe)} mcp list`, { shell: true, encoding: "utf8", windowsHide: true, timeout: 90_000 })
    : spawnSync(exe, ["mcp", "list"], { encoding: "utf8", windowsHide: true, timeout: 90_000 });
  const line = `${r.stdout ?? ""}`.split(/\r?\n/).find((l) => new RegExp(`^\\s*${SERVER_NAME}\\s*:`).test(l));
  if (!line) return { ok: false, registered: false, text: r.error ? `점검 실패 (${r.error.code ?? r.error.message})` : "목록에 nu40 없음" };
  const ok = /✓|connected/i.test(line) && !/✗|failed/i.test(line);
  return { ok, registered: true, text: (line.split(" - ").pop() ?? line).trim() };
}

function callsFor(id) {
  return readCallLog()
    .filter((r) => !TEST_CLIENTS.has(r.name) && CLIENT_NAME_HINT[id]?.test(r.name))
    .sort((a, b) => b.last_seen.localeCompare(a.last_seen));
}

/** --status: 앱마다 ① 설정 등록 ③ 서버 실행 ④ 실제 호출 */
function showStatus() {
  log("NU40 MCP 연결 상태 (파일을 바꾸지 않습니다)");
  log(`호출 기록: ${path.join(STATE_DIR, "client-calls.json")}`);
  log("─".repeat(60));
  for (const c of CLIENTS) {
    const d = c.detect();
    let reg;
    let health;
    if (c.kind === "claude-cli") {
      health = claudeHealth();
      reg = health?.registered ? "✅ 등록됨" : health ? "➖ 등록 안 됨" : "❔ 확인 못 함 (claude 명령 없음)";
    } else {
      const files = d.targets.filter((f) => isRegistered(c, f));
      reg = files.length ? `✅ 등록됨 (${files[0]})` : "➖ 등록 안 됨";
    }
    const calls = callsFor(c.id);
    log(`${c.label}${d.installed ? "" : "  [설치 안 됨]"}`);
    log(`   ① 설정 등록:     ${reg}`);
    if (health?.registered) log(`   ③ 서버 실행 점검: ${health.ok ? "✅" : "❌"} ${health.text}`);
    log(
      `   ④ 실제 도구 호출: ${
        calls.length
          ? `✅ ${calls[0].name} ${localTime(calls[0].last_seen)} (${calls[0].calls}회, 마지막 ${calls[0].last_tool}) — 이름으로 추정한 연결`
          : "⚪ 기록 없음 — 앱을 다시 시작한 뒤 \"nu40 doctor 실행해줘\"로 확인"
      }`,
    );
  }
  const unknown = readCallLog().filter((r) => !Object.values(CLIENT_NAME_HINT).some((re) => re.test(r.name)));
  if (unknown.length) {
    log("─".repeat(60));
    log("그 밖의 호출 기록:");
    for (const r of unknown) log(`   ${r.name}${TEST_CLIENTS.has(r.name) ? " (설치 시험)" : ""}  ${localTime(r.last_seen)}  ${r.calls}회`);
  }
  return 0;
}

/* ------------------------------------------------------------------ 출력 도우미 */

const log = (s = "") => process.stdout.write(s + "\n");

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
const STAMP = stamp();

/** 아주 작은 줄 단위 diff (설정 파일은 작으므로 LCS로 충분) */
function lineDiff(a, b) {
  const A = a === "" ? [] : a.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const B = b === "" ? [] : b.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  if (A.length * B.length > 4_000_000) return ["  (파일이 커서 diff 생략)"];
  const n = A.length;
  const m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) ops.push([" ", A[i++], j++]);
    else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(["-", A[i++]]);
    else ops.push(["+", B[j++]]);
  }
  while (i < n) ops.push(["-", A[i++]]);
  while (j < m) ops.push(["+", B[j++]]);
  // 변경 주변 2줄만 보여주기
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, k) => {
    if (o[0] !== " ") for (let x = Math.max(0, k - 2); x <= Math.min(ops.length - 1, k + 2); x++) keep[x] = true;
  });
  const lines = [];
  let skipped = false;
  ops.forEach((o, k) => {
    if (!keep[k]) {
      if (!skipped) lines.push("  …");
      skipped = true;
      return;
    }
    skipped = false;
    lines.push(`${o[0]} ${o[1]}`);
  });
  return lines;
}

/** 사람이 복사해 쓸 명령줄 표시용 따옴표 */
function q(s) {
  return /[\s"'&|<>^()%!$`;\\/]/.test(s) || s === "" ? `"${s.replace(/"/g, '\\"')}"` : s;
}

/* ------------------------------------------------------------------ 설정 내용 */

function serverEntryFor(client) {
  const base = { command: nodePath, args: [serverEntry] };
  if (hasEnv) base.env = { ...env };
  return client.vscode ? { type: "stdio", ...base } : base;
}

function claudeAddArgs() {
  const a = ["mcp", "add", "--scope", "user", SERVER_NAME];
  for (const [k, v] of Object.entries(env)) a.push("-e", `${k}=${v}`);
  a.push("--", nodePath, serverEntry);
  return a;
}

function tomlString(s) {
  // JSON 문자열 이스케이프는 TOML 기본 문자열과 호환된다 (\\ \" \n \t \uXXXX)
  return JSON.stringify(s);
}

function codexBlock(eol) {
  // Codex·ChatGPT 앱의 MCP 도구 기본 제한 시간은 60초라 첫 컴파일·업로드·환경 설치가 끊긴다 → 15분
  const lines = [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlString(nodePath)}`,
    `args = [${tomlString(serverEntry)}]`,
    `startup_timeout_sec = 30`,
    `tool_timeout_sec = 900`,
  ];
  if (hasEnv) {
    lines.push("", `[mcp_servers.${SERVER_NAME}.env]`);
    for (const [k, v] of Object.entries(env)) lines.push(`${k} = ${tomlString(v)}`);
  }
  return lines.join(eol) + eol;
}

/* ------------------------------------------------------------------ 파일 쓰기 */

function writeSafely(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let backup;
  if (exists(file)) {
    backup = `${file}.bak-${STAMP}`;
    fs.copyFileSync(file, backup);
  }
  const tmp = `${file}.nu40-tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, file);
  return backup;
}

function readText(file) {
  if (!exists(file)) return { exists: false, text: "" };
  let text = fs.readFileSync(file, "utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return { exists: true, text };
}

/** JSON 설정 파일에서 nu40 항목 추가/교체/삭제 */
function applyJson(client, file) {
  const { exists: had, text } = readText(file);
  let obj = {};
  if (text.trim()) {
    try {
      obj = JSON.parse(text);
    } catch (e) {
      return { status: "error", file, message: `JSON 문법 오류가 있어 건드리지 않았습니다 (${e.message}). 수동 설정: docs/client-setup.md` };
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { status: "error", file, message: "설정 파일 형식이 예상과 달라 건드리지 않았습니다" };
  const key = client.rootKey;
  if (obj[key] !== undefined && (typeof obj[key] !== "object" || obj[key] === null || Array.isArray(obj[key]))) {
    return { status: "error", file, message: `"${key}" 항목 형식이 예상과 달라 건드리지 않았습니다` };
  }
  const before = JSON.stringify(obj);
  if (UNINSTALL) {
    if (!obj[key] || !(SERVER_NAME in obj[key])) return { status: "absent", file };
    delete obj[key][SERVER_NAME];
  } else {
    obj[key] = obj[key] ?? {};
    obj[key][SERVER_NAME] = serverEntryFor(client);
  }
  if (JSON.stringify(obj) === before) return { status: "unchanged", file };
  const eol = /\r\n/.test(text) ? "\r\n" : "\n";
  const next = JSON.stringify(obj, null, 2).replace(/\n/g, eol) + eol;
  JSON.parse(next); // 저장 전 재검증
  if (DRY) return { status: UNINSTALL ? "would-remove" : had ? "would-update" : "would-create", file, diff: lineDiff(text, next) };
  const backup = writeSafely(file, next);
  JSON.parse(fs.readFileSync(file, "utf8")); // 저장 후 재검증
  return { status: UNINSTALL ? "removed" : had ? "updated" : "created", file, backup };
}

const TOML_HEADER = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/;
function normTomlKey(k) {
  return k
    .split(".")
    .map((p) => p.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1"))
    .join(".");
}

/** Codex config.toml 에서 [mcp_servers.nu40] (및 하위 테이블) 추가/교체/삭제 */
function applyToml(file) {
  const { exists: had, text } = readText(file);
  const eol = /\r\n/.test(text) ? "\r\n" : "\n";
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept = [];
  let inOurs = false;
  let currentTable = "";
  let found = false;
  for (const line of lines) {
    const h = line.match(TOML_HEADER);
    if (h) {
      currentTable = normTomlKey(h[1]);
      inOurs = currentTable === `mcp_servers.${SERVER_NAME}` || currentTable.startsWith(`mcp_servers.${SERVER_NAME}.`);
      if (inOurs) found = true;
    } else if (!inOurs) {
      // 다른 형식으로 정의된 nu40 (인라인 테이블, 점 표기 키)은 자동 수정하지 않음
      const inline = currentTable === "mcp_servers" && new RegExp(`^\\s*["']?${SERVER_NAME}["']?\\s*[=.]`).test(line);
      const dotted = currentTable === "" && new RegExp(`^\\s*mcp_servers\\s*\\.\\s*["']?${SERVER_NAME}["']?\\s*[=.]`).test(line);
      if (inline || dotted) return { status: "error", file, message: "config.toml에 nu40이 다른 형식(인라인/점 표기)으로 있어 자동 수정하지 않았습니다. 수동으로 고쳐주세요" };
    }
    if (!inOurs) kept.push(line);
  }
  if (UNINSTALL && !found) return { status: "absent", file };
  while (kept.length && kept[kept.length - 1].trim() === "") kept.pop();
  let next = kept.join(eol);
  if (!UNINSTALL) next = (next ? next + eol + eol : "") + codexBlock(eol);
  else if (next) next += eol;
  // 표 머리글 중복 검사 (TOML에서 같은 테이블 두 번 정의는 오류)
  const headers = (s) =>
    s
      .split(/\r?\n/)
      .map((l) => l.match(/^\s*\[\s*([^\[\]]+?)\s*\]\s*(#.*)?$/))
      .filter(Boolean)
      .map((m) => normTomlKey(m[1]));
  const dupCount = (arr) => arr.length - new Set(arr).size;
  if (dupCount(headers(next)) > dupCount(headers(text))) return { status: "error", file, message: "TOML 테이블이 중복될 수 있어 건드리지 않았습니다" };
  if (next === text) return { status: "unchanged", file };
  if (DRY) return { status: UNINSTALL ? "would-remove" : had ? "would-update" : "would-create", file, diff: lineDiff(text, next) };
  const backup = writeSafely(file, next);
  return { status: UNINSTALL ? "removed" : had ? "updated" : "created", file, backup };
}

/** Claude Code: claude CLI로 등록 (있으면 실행, 없으면 명령 안내) */
function applyClaudeCli() {
  const exe = findClaudeCli();
  const addArgs = claudeAddArgs();
  const removeArgs = ["mcp", "remove", "--scope", "user", SERVER_NAME];
  const shown = `claude ${(UNINSTALL ? removeArgs : addArgs).map(q).join(" ")}`;
  if (DRY || FAKE_HOME) return { status: "print", command: shown, message: FAKE_HOME ? "--home 테스트 모드라 실행하지 않음" : "dry-run: 실행하지 않음" };
  if (!exe) return { status: "print", command: shown, message: "claude 명령을 찾지 못했습니다. Claude Code 설치 후 아래 명령을 실행하세요" };
  const run = (a) => {
    const isScript = /\.(cmd|bat)$/i.test(exe);
    const r = isScript
      ? spawnSync([q(exe), ...a.map(q)].join(" "), { shell: true, encoding: "utf8", windowsHide: true, timeout: 60_000 })
      : spawnSync(exe, a, { encoding: "utf8", windowsHide: true, timeout: 60_000 });
    return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? String(r.error) : ""}`.trim() };
  };
  if (UNINSTALL) {
    const r = run(removeArgs);
    return r.code === 0 ? { status: "removed", command: shown } : { status: "absent", command: shown, message: r.out.split("\n")[0] };
  }
  // 이미 있으면 지우고 다시 등록 (경로가 바뀌었을 수 있음)
  run(removeArgs);
  const r = run(addArgs);
  if (r.code === 0) return { status: "updated", command: shown };
  return { status: "error", command: shown, message: `claude 명령 실패: ${r.out.split("\n").slice(0, 3).join(" ")}` };
}

/* ------------------------------------------------------------------ 설정 예시 출력 (--show) */

function showSnippets() {
  const std = { mcpServers: { [SERVER_NAME]: serverEntryFor({}) } };
  const vs = { servers: { [SERVER_NAME]: serverEntryFor({ vscode: true }) } };
  log("# 이 PC 경로로 만든 설정 예시 (복사해서 쓰세요)");
  log(`node:   ${nodePath}`);
  log(`server: ${serverEntry}`);
  log("");
  log("## Claude Desktop / Cursor / Gemini CLI  (mcpServers)");
  log(JSON.stringify(std, null, 2));
  log("");
  log("## VS Code  (mcp.json, servers)");
  log(JSON.stringify(vs, null, 2));
  log("");
  log("## Codex CLI  (~/.codex/config.toml)");
  log(codexBlock("\n").trimEnd());
  log("");
  log("## Claude Code");
  log(`claude ${claudeAddArgs().map(q).join(" ")}`);
}

/* ------------------------------------------------------------------ 메인 */

async function chooseClients(detected) {
  let spec = typeof args.clients === "string" ? args.clients.trim() : undefined;
  if (!spec && process.stdin.isTTY && !args.yes && !DRY) {
    log(UNINSTALL ? "등록을 해제할 AI 도구를 고르세요." : "NU40 MCP를 연결할 AI 도구를 고르세요.");
    CLIENTS.forEach((c, i) => log(`  ${i + 1}. ${c.label.padEnd(18)} ${detected[c.id].installed ? "[설치됨]" : "[못 찾음]"}`));
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ans = (await rl.question("번호를 쉼표로 입력 (엔터 = 설치된 도구 전부, a = 전부, 0 = 건너뛰기): ")).trim().toLowerCase();
    rl.close();
    if (ans === "0") return [];
    if (ans === "a" || ans === "all") spec = "all";
    else if (!ans) spec = "auto";
    else {
      const picked = ans
        .split(/[,\s]+/)
        .map((s) => CLIENTS[Number(s) - 1])
        .filter(Boolean);
      return picked;
    }
  }
  spec = spec || "auto";
  if (spec === "none") return [];
  if (spec === "all") return CLIENTS;
  if (spec === "auto") return CLIENTS.filter((c) => detected[c.id].installed || UNINSTALL);
  const ids = spec.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const alias = {
    claude: "claude-desktop",
    desktop: "claude-desktop",
    code: "vscode",
    "vs-code": "vscode",
    copilot: "vscode",
    "gemini-cli": "gemini",
    "codex-cli": "codex",
    chatgpt: "codex",
    "chatgpt-app": "codex",
    openai: "codex",
    claudecode: "claude-code",
  };
  const out = [];
  // 'auto,chatgpt' 처럼 섞어 쓰면: 설치된 도구 전부 + 지정한 도구
  if (ids.includes("auto")) for (const c of CLIENTS) if (detected[c.id].installed && !out.includes(c)) out.push(c);
  for (const id of ids) {
    if (id === "auto") continue;
    const c = /^\d+$/.test(id) ? CLIENTS[Number(id) - 1] : CLIENTS.find((x) => x.id === (alias[id] ?? id));
    if (!c) {
      log(`알 수 없는 도구 이름: ${id}  (가능: ${CLIENTS.map((x) => x.id).join(", ")}, auto, all)`);
      process.exit(1);
    }
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

const LABEL = {
  created: "✅ 새로 등록",
  updated: "✅ 등록(갱신)",
  unchanged: "➖ 이미 등록됨",
  removed: "✅ 등록 해제",
  absent: "➖ 등록 안 되어 있음",
  "would-create": "📝 새로 만들 예정",
  "would-update": "📝 고칠 예정",
  "would-remove": "📝 지울 예정",
  print: "ℹ️  명령 안내",
  error: "⚠️  건너뜀",
};

async function main() {
  if (SHOW) {
    showSnippets();
    return 0;
  }
  if (args.status) return showStatus();
  if (args.detect) {
    // 설치 스크립트가 질문하기 전에 보여주는 목록 (파일을 바꾸지 않음)
    log("      연결할 수 있는 AI 도구:");
    CLIENTS.forEach((c, i) => log(`        ${i + 1}. ${c.label.padEnd(18)} ${c.detect().installed ? "[설치됨]" : "[못 찾음]"}  (${c.id})`));
    return 0;
  }
  log(`NU40 MCP AI 도구 ${UNINSTALL ? "등록 해제" : "등록"}${DRY ? "  (dry-run: 파일을 바꾸지 않습니다)" : ""}`);
  if (FAKE_HOME) log(`테스트 홈 폴더: ${HOME}`);
  log(`node   : ${nodePath}`);
  log(`server : ${serverEntry}`);
  if (hasEnv) for (const [k, v] of Object.entries(env)) log(`env    : ${k}=${v}`);
  log("");

  if (!UNINSTALL && !exists(serverEntry)) {
    log(`⚠️  서버 파일이 아직 없습니다: ${serverEntry}`);
    log("    먼저 빌드하세요:  cd server  →  npm install  →  npm run build");
    if (!DRY) return 1;
  }
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 20) log(`⚠️  Node ${process.versions.node} 입니다. NU40 MCP는 Node 20 이상이 필요합니다.`);

  const detected = Object.fromEntries(CLIENTS.map((c) => [c.id, c.detect()]));
  const chosen = await chooseClients(detected);
  if (!chosen.length) {
    log("선택된 AI 도구가 없습니다. 나중에 다시 실행하세요:  node scripts/register-clients.mjs");
    return 0;
  }

  const results = [];
  for (const c of chosen) {
    const d = detected[c.id];
    if (c.kind === "claude-cli") {
      results.push({ client: c, ...applyClaudeCli() });
      continue;
    }
    for (const file of d.targets) {
      try {
        results.push({ client: c, ...(c.kind === "toml" ? applyToml(file) : applyJson(c, file)) });
      } catch (e) {
        results.push({ client: c, status: "error", file, message: e.message });
      }
    }
  }

  log("결과");
  log("─".repeat(60));
  for (const r of results) {
    log(`${LABEL[r.status] ?? r.status}  ${r.client.label}`);
    if (r.file) log(`      ${r.file}`);
    if (r.backup) log(`      백업: ${r.backup}`);
    if (r.command) log(`      ${r.command}`);
    if (r.message) log(`      ${r.message}`);
    if (r.diff) for (const l of r.diff) log(`      ${l}`);
    // 단계별 상태: 설정에 적은 것과 실제로 연결된 것을 구분한다
    if (!UNINSTALL && !DRY && ["created", "updated", "unchanged"].includes(r.status)) {
      log(`      ① 설정 등록: ✅${r.status === "unchanged" ? " (이미 같은 설정)" : ""}`);
      log(`      ② 앱 재시작: ${r.status === "unchanged" ? "이미 켜져 있던 앱이면 필요 없음" : "필요 — 앱을 완전히 종료했다가 다시 켜야 nu40이 보여요"}`);
      if (r.client.kind === "claude-cli") {
        const h = claudeHealth();
        if (h) log(`      ③ 서버 실행 점검(claude mcp list): ${h.ok ? "✅" : "❌"} ${h.text}`);
      }
      const calls = callsFor(r.client.id);
      log(
        `      ④ 실제 도구 호출: ${calls.length ? `✅ 기록 있음 (${calls[0].name} ${localTime(calls[0].last_seen)})` : "⚪ 미검증 — 앱에서 \"nu40 doctor 실행해줘\"로 확인"}`,
      );
    }
  }
  log("─".repeat(60));
  const changed = results.some((r) => ["created", "updated", "removed"].includes(r.status));
  if (changed && !UNINSTALL) {
    log("등록은 '설정 파일에 적음'까지입니다. 실제 연결 확인:");
    log("  1) AI 앱을 완전히 종료했다가 다시 켜기");
    log("  2) 앱에서 \"nu40 doctor 실행해줘\" 입력");
    log("  3) doctor 결과 '2. AI 앱 연결'이 ✅면 연결 완료");
    log("  상태 다시 보기: node scripts/register-clients.mjs --status");
  } else if (changed) log("다음 단계: AI 도구를 완전히 종료했다가 다시 켜면 nu40 도구가 사라집니다.");
  if (DRY) log("dry-run이라 실제로 바꾼 파일은 없습니다. 적용하려면 --dry-run 없이 실행하세요.");
  return results.some((r) => r.status === "error") ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(`오류: ${e?.stack ?? e}`);
    process.exit(1);
  },
);
