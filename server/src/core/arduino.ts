import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";

export const FQBN = process.env.NU40_FQBN || "nucode:nrf52:nu40dk";
export const CORE_ID = "nucode:nrf52";
export const BOARD_INDEX_URL =
  "https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json";

/** NU40DK USB VID/PID (Adafruit nRF52 부트로더/앱 계열) */
export const NU40_USB_VIDS = ["0x239A"];

/**
 * 이 코어(nucode:nrf52 1.0.x)는 TinyUSB가 코어가 아니라 라이브러리에 있어서,
 * 스케치가 이 헤더를 include해야 USB `Serial`이 링크되고 업로드 후 USB 포트(COM)가 다시 생긴다.
 * (실보드 확인 2026-12-04: 없으면 `undefined reference to Serial`)
 */
export const TINYUSB_INCLUDE = "#include <Adafruit_TinyUSB.h>";

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  command: string;
}

function exists(p: string | undefined): p is string {
  return !!p && fs.existsSync(p);
}

function whichSync(bin: string): string | undefined {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    for (const ext of exts) {
      const p = path.join(dir, bin + ext);
      if (dir && fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

let cliCache: string | null | undefined;

/**
 * arduino-cli 위치 찾기 (우선순위)
 * 1) NU40_ARDUINO_CLI 환경변수
 * 2) PATH의 arduino-cli
 * 3) Arduino IDE 2.x에 내장된 arduino-cli (IDE와 같은 버전·같은 데이터 폴더 사용)
 * 4) 저장소 tools/ 폴더 (USB 배포 묶음)
 */
export function findArduinoCli(): string | null {
  if (cliCache !== undefined) return cliCache;
  const exe = process.platform === "win32" ? "arduino-cli.exe" : "arduino-cli";
  const ideRel = path.join("resources", "app", "lib", "backend", "resources", exe);
  const cands: (string | undefined)[] = [process.env.NU40_ARDUINO_CLI, whichSync("arduino-cli")];
  if (process.platform === "win32") {
    cands.push(
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Arduino IDE", ideRel),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Arduino IDE", ideRel),
      process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"]!, "Arduino IDE", ideRel),
      // NU40 설치 스크립트가 따로 받은 arduino-cli 위치
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "arduino-cli", exe),
    );
  } else if (process.platform === "darwin") {
    cands.push(
      "/Applications/Arduino IDE.app/Contents/Resources/app/lib/backend/resources/arduino-cli",
      path.join(os.homedir(), "Applications/Arduino IDE.app/Contents/Resources/app/lib/backend/resources/arduino-cli"),
      "/opt/homebrew/bin/arduino-cli",
      "/usr/local/bin/arduino-cli",
      path.join(os.homedir(), ".local", "bin", "arduino-cli"),
      path.join(os.homedir(), "bin", "arduino-cli"),
    );
  } else {
    cands.push("/usr/local/bin/arduino-cli", path.join(os.homedir(), ".local", "bin", "arduino-cli"), path.join(os.homedir(), "bin", "arduino-cli"));
  }
  cliCache = cands.find(exists) ?? null;
  return cliCache;
}

/**
 * arduino-cli 설정 파일. Arduino IDE 2.x 설정(~/.arduinoIDE/arduino-cli.yaml)을 우선 사용해
 * IDE와 같은 Arduino15 데이터 폴더·보드 패키지·라이브러리를 공유한다.
 */
export function findCliConfig(): string | null {
  const cands = [process.env.NU40_ARDUINO_CONFIG, path.join(os.homedir(), ".arduinoIDE", "arduino-cli.yaml")];
  return cands.find(exists) ?? null;
}

export function baseArgs(): string[] {
  const cfg = findCliConfig();
  return [...(cfg ? ["--config-file", cfg] : []), "--no-color"];
}

/** ANSI 색 코드 제거 (--no-color를 무시하는 하위 도구 출력 대비) */
export function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");
}

/** arduino-cli 실행. 셸을 거치지 않는다(인자 주입 방지). */
/**
 * arduino-cli에 넘길 환경변수.
 * MCP 클라이언트(공식 SDK의 stdio 연결 등)는 서버에 환경변수를 일부만 넘긴다(TMP 없음).
 * TMP가 없으면 Windows용 ctags(함수 원형 생성)가 임시 파일을 못 만들어 '새 스케치의 첫 컴파일'이
 * 오류 줄 없이 "exit status 1"로 실패한다 (2026-12-09 재현·확인). → TMP/TEMP를 항상 채운다.
 */
export function cliEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  // Windows 환경변수 이름은 대소문자를 구별하지 않으므로 같은 이름을 두 번 만들지 않게 찾아서 쓴다
  const keyOf = (name: string) => Object.keys(env).find((k) => k.toUpperCase() === name);
  const get = (name: string) => {
    const k = keyOf(name);
    return k ? env[k] : undefined;
  };
  const set = (name: string, v: string) => {
    if (!get(name)) env[keyOf(name) ?? name] = v;
  };
  const tmp = get("TMP") || get("TEMP") || get("TMPDIR") || os.tmpdir();
  set("TMP", tmp);
  set("TEMP", tmp);
  if (process.platform === "win32") {
    const root = get("SYSTEMROOT") || get("WINDIR") || "C:\\Windows";
    set("SYSTEMROOT", root);
    set("WINDIR", root);
    set("COMSPEC", path.join(root, "System32", "cmd.exe"));
    set("PATHEXT", ".COM;.EXE;.BAT;.CMD");
  }
  set("PYTHONIOENCODING", "utf-8");
  set("LC_ALL", "C.UTF-8");
  return env;
}

export function runCli(
  args: string[],
  opts: {
    timeoutMs?: number;
    input?: string;
    cwd?: string;
    /** kill: 프로세스 종료, write: 실행 중 stdin에 쓰기 (시리얼 모니터 입력용) */
    onSpawn?: (kill: () => void, write: (s: string) => void) => void;
    /** 출력이 들어올 때마다 호출 (진행 표시·시리얼 모니터용) */
    onData?: (chunk: string, stream: "stdout" | "stderr") => void;
  } = {},
): Promise<CliResult> {
  const cli = findArduinoCli();
  if (!cli) {
    return Promise.resolve({
      code: -1,
      stdout: "",
      stderr: "arduino-cli를 찾을 수 없습니다. Arduino IDE 2.x를 설치하거나 NU40_ARDUINO_CLI 환경변수로 경로를 지정하세요.",
      timedOut: false,
      command: "arduino-cli",
    });
  }
  const full = [...baseArgs(), ...args];
  return new Promise((resolve) => {
    const child = spawn(cli, full, { cwd: opts.cwd, windowsHide: true, env: cliEnv() });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let done = false;
    const kill = () => {
      try {
        if (process.platform === "win32" && child.pid && child.exitCode === null) {
          // /T: 자식 프로세스(gcc, adafruit-nrfutil)까지, /F: 강제
          spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
        } else child.kill();
      } catch {
        /* ignore */
      }
    };
    const write = (s: string) => {
      try {
        if (!child.stdin.destroyed) child.stdin.write(s);
      } catch {
        /* ignore */
      }
    };
    opts.onSpawn?.(kill, write);
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          kill();
        }, opts.timeoutMs)
      : undefined;
    // 여러 바이트 글자(한글 등)가 조각 경계에서 깨지지 않도록 디코더 사용
    const outDec = new StringDecoder("utf8");
    const errDec = new StringDecoder("utf8");
    child.stdout.on("data", (d: Buffer) => {
      const s = outDec.write(d);
      stdout += s;
      opts.onData?.(s, "stdout");
    });
    child.stderr.on("data", (d: Buffer) => {
      const s = errDec.write(d);
      stderr += s;
      opts.onData?.(s, "stderr");
    });
    child.stdin.on("error", () => {
      /* 프로세스가 먼저 끝난 경우 EPIPE 무시 */
    });
    if (opts.input !== undefined) {
      child.stdin.write(opts.input);
    }
    const finish = (code: number, extraErr = "") => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve({
        code,
        stdout: stripAnsi(stdout),
        stderr: stripAnsi(stderr + extraErr),
        timedOut,
        command: `arduino-cli ${args.join(" ")}`,
      });
    };
    child.on("error", (e) => finish(-1, String(e)));
    child.on("close", (code) => finish(code ?? -1));
  });
}

export async function runCliJson<T = unknown>(args: string[], timeoutMs = 60_000): Promise<{ ok: boolean; data?: T; result: CliResult }> {
  const result = await runCli([...args, "--format", "json"], { timeoutMs });
  if (result.code !== 0) return { ok: false, result };
  try {
    return { ok: true, data: JSON.parse(result.stdout) as T, result };
  } catch {
    return { ok: false, result };
  }
}

/** arduino-cli 버전 문자열 (예: "1.5.1"). 실행 불가면 null */
export async function cliVersion(): Promise<string | null> {
  const r = await runCliJson<{ VersionString?: string }>(["version"], 20_000);
  if (r.ok && r.data?.VersionString) return r.data.VersionString;
  const m = (r.result.stdout || "").match(/Version:\s*([\w.\-]+)/);
  return m ? m[1] : null;
}

export interface DetectedPort {
  address: string;
  label: string;
  protocol: string;
  vid?: string;
  pid?: string;
  serialNumber?: string;
  boardName?: string;
  fqbn?: string;
  /** NU40DK로 추정되는지 */
  likelyNu40: boolean;
  reason: string;
  /**
   * Adafruit 계열 PID 규칙: 0x00xx = 부트로더(업로드 대기, UF2 드라이브 보임), 0x80xx = 사용자 프로그램 실행 중.
   * (실보드: 부트로더 0x00DA, 앱 0x80AC)
   */
  mode?: "bootloader" | "app";
}

/** VID/PID로 부트로더 모드 추정 */
export function usbMode(vid?: string, pid?: string): "bootloader" | "app" | undefined {
  if (!vid || !pid || !NU40_USB_VIDS.includes(vid)) return undefined;
  const n = parseInt(pid, 16);
  if (Number.isNaN(n)) return undefined;
  return n & 0x8000 ? "app" : "bootloader";
}

/** 연결된 포트 탐색 + NU40DK 추정 */
export async function listPorts(): Promise<{ ports: DetectedPort[]; error?: string }> {
  const r = await runCliJson<{ detected_ports?: any[] }>(["board", "list"], 30_000);
  if (!r.ok || !r.data) return { ports: [], error: (r.result.stderr || r.result.stdout).trim() };
  const ports: DetectedPort[] = (r.data.detected_ports || []).map((dp: any) => {
    const p = dp.port || {};
    const props = p.properties || {};
    const board = (dp.matching_boards || [])[0];
    const vid = (props.vid || "").toUpperCase().replace("0X", "0x");
    const pid = (props.pid || "").toUpperCase().replace("0X", "0x");
    const mode = usbMode(vid, pid);
    let likely = false;
    let reason = "USB 정보 없음 (일반 시리얼 포트)";
    if (board?.fqbn === FQBN) {
      likely = true;
      reason = "보드 패키지가 NU40DK로 인식";
    } else if (vid && NU40_USB_VIDS.includes(vid)) {
      likely = true;
      reason = `USB VID ${vid} (Adafruit nRF52 부트로더 계열) - NU40DK로 추정`;
    } else if (vid) {
      reason = `다른 USB 장치 (VID ${vid})`;
    }
    if (likely && mode === "bootloader") reason += " · 부트로더(업로드 대기) 모드";
    if (likely && mode === "app") reason += " · 프로그램 실행 중";
    return {
      address: p.address,
      label: p.label || p.address,
      protocol: p.protocol,
      vid: vid || undefined,
      pid: pid || undefined,
      serialNumber: props.serialNumber,
      boardName: board?.name,
      fqbn: board?.fqbn,
      likelyNu40: likely,
      reason,
      mode,
    };
  });
  return { ports };
}

/** 컴파일 로그에서 Flash/RAM 사용량 추출 */
export function parseSizes(text: string): { flash?: string; ram?: string } {
  const flash = text.match(/Sketch uses ([\d,]+) bytes \((\d+)%\)[^\n]*?Maximum is ([\d,]+) bytes/);
  const ram = text.match(/Global variables use ([\d,]+) bytes \((\d+)%\)[^\n]*?(?:Maximum is ([\d,]+) bytes)?/);
  return {
    flash: flash ? `${flash[1]} bytes (${flash[2]}%, 최대 ${flash[3]})` : undefined,
    ram: ram ? `${ram[1]} bytes (${ram[2]}%)` : undefined,
  };
}

/* ------------------------------------------------------------------ */
/* 포트 대기                                                            */
/* ------------------------------------------------------------------ */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * NU40DK 포트가 나타날 때까지 반복 탐색.
 * exclude에 있는 주소보다 새 주소를 우선한다 (1200bps 리셋 후 COM 번호가 바뀌는 경우).
 */
export async function waitForNu40Port(opts: { timeoutMs?: number; preferNotIn?: string[]; intervalMs?: number } = {}): Promise<DetectedPort | undefined> {
  const deadline = Date.now() + (opts.timeoutMs ?? 15_000);
  const avoid = new Set(opts.preferNotIn ?? []);
  let fallback: DetectedPort | undefined;
  do {
    const { ports } = await listPorts();
    const nu = ports.filter((p) => p.likelyNu40);
    const fresh = nu.find((p) => !avoid.has(p.address));
    if (fresh) return fresh;
    if (nu.length) fallback = nu[0];
    if (Date.now() >= deadline) break;
    await sleep(opts.intervalMs ?? 1000);
  } while (Date.now() < deadline);
  return fallback;
}

/* ------------------------------------------------------------------ */
/* 컴파일                                                               */
/* ------------------------------------------------------------------ */

export interface CompileDiag {
  file: string;
  line?: number;
  col?: number;
  message: string;
  kind: "error" | "linker";
}

export interface CompileOutcome {
  ok: boolean;
  result: CliResult;
  log: string;
  sizes: { flash?: string; ram?: string };
  errors: CompileDiag[];
  /** USE_TINYUSB redefined 경고만 있었는지 (무시 가능) */
  tinyusbWarning: boolean;
  otherWarnings: string[];
  buildPath: string;
  /** 링크·패키징 단계 오류 */
  linkOrPackError: boolean;
  /** 오류 줄 없이 실패해서 한 번 더 컴파일했는지 */
  retried?: boolean;
}

/** 스케치별 고정 빌드 폴더 (컴파일 결과를 upload에서 재사용) */
export function buildPathFor(sketchDir: string): string {
  const h = crypto.createHash("sha1").update(path.resolve(sketchDir).toLowerCase()).digest("hex").slice(0, 12);
  return path.join(os.tmpdir(), "nu40-build", `${path.basename(sketchDir)}-${h}`);
}

const SRC_EXT = "(?:ino|pde|cpp|cc|c|h|hpp|S)";
const RE_COMPILER = new RegExp(`^(.+?\\.${SRC_EXT}):(\\d+):(?:(\\d+):)?\\s*(?:fatal error|error):\\s*(.+)$`);
const RE_LINKER = new RegExp(`^(?:.*?ld(?:\\.exe)?:\\s*)?(.+?\\.${SRC_EXT}):(\\d+):\\s*(undefined reference to .+|multiple definition of .+)$`);
export const RE_LINK_PACK_FAIL =
  /collect2(?:\.exe)?: error|ld returned \d+ exit status|undefined reference to|multiple definition of|region [`'"]?\w+[`'"]? overflowed|will not fit in region|genpkg|Traceback \(most recent call last\)|Error during build/i;

/** 컴파일 로그에서 오류 줄 추출 (중복 제거) */
export function parseCompileErrors(log: string): CompileDiag[] {
  const out: CompileDiag[] = [];
  const seen = new Set<string>();
  const push = (d: CompileDiag) => {
    const key = `${path.basename(d.file)}:${d.line ?? ""}:${d.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(d);
  };
  for (const raw of log.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = line.match(RE_COMPILER);
    if (m) {
      push({ file: m[1], line: Number(m[2]), col: m[3] ? Number(m[3]) : undefined, message: m[4].trim(), kind: "error" });
      continue;
    }
    m = line.match(RE_LINKER);
    if (m) {
      push({ file: m[1], line: Number(m[2]), message: m[3].trim(), kind: "linker" });
      continue;
    }
    if (/undefined reference to|region [`'"]?\w+[`'"]? overflowed|will not fit in region|multiple definition of/i.test(line)) {
      push({ file: "(링크 단계)", message: line.replace(/^.*?ld(?:\.exe)?:\s*/, ""), kind: "linker" });
      continue;
    }
    if (/genpkg|Traceback \(most recent call last\)/i.test(line)) {
      push({ file: "(패키징 단계)", message: line, kind: "linker" });
    }
  }
  return out;
}

const buildLocks = new Map<string, Promise<unknown>>();

/** 같은 키(빌드 폴더)의 작업을 한 번에 하나씩 실행 */
async function withBuildLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = buildLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  const chain = prev.then(() => mine);
  buildLocks.set(key, chain);
  try {
    await prev.catch(() => undefined);
    return await fn();
  } finally {
    release();
    if (buildLocks.get(key) === chain) buildLocks.delete(key);
  }
}

export async function compileSketch(
  sketchDir: string,
  opts: { timeoutMs?: number; onData?: (chunk: string) => void; extraArgs?: string[] } = {},
): Promise<CompileOutcome> {
  return withBuildLock(buildPathFor(sketchDir), async () => {
    const first = await compileSketchUnlocked(sketchDir, opts);
    // 코드 오류 줄 없이 실패(exit status 1만) = 파일 잠금(OneDrive·백신), 임시 폴더 문제 같은 일시적 원인이 대부분 → 한 번 더
    if (first.ok || first.errors.length || first.linkOrPackError || first.result.timedOut || first.result.code === -1) return first;
    const second = await compileSketchUnlocked(sketchDir, opts);
    return { ...second, retried: true };
  });
}

async function compileSketchUnlocked(
  sketchDir: string,
  opts: { timeoutMs?: number; onData?: (chunk: string) => void; extraArgs?: string[] },
): Promise<CompileOutcome> {
  const buildPath = buildPathFor(sketchDir);
  fs.mkdirSync(buildPath, { recursive: true });
  const result = await runCli(["compile", "--fqbn", FQBN, "--build-path", buildPath, ...(opts.extraArgs ?? []), sketchDir], {
    timeoutMs: opts.timeoutMs ?? 480_000,
    onData: opts.onData ? (c) => opts.onData!(c) : undefined,
  });
  const log = `${result.stdout}\n${result.stderr}`;
  const errors = parseCompileErrors(log);
  const linkOrPackError = RE_LINK_PACK_FAIL.test(log);
  const warnLines = log.split(/\r?\n/).filter((l) => /\bwarning:/i.test(l));
  const tinyusbWarning = warnLines.some((l) => /USE_TINYUSB.*redefined/.test(l));
  const otherWarnings = [...new Set(warnLines.filter((l) => !/USE_TINYUSB.*redefined/.test(l)).map((l) => l.trim()))];
  const ok = result.code === 0 && !result.timedOut && !linkOrPackError && errors.length === 0;
  return { ok, result, log, sizes: parseSizes(log), errors, tinyusbWarning, otherWarnings, buildPath, linkOrPackError };
}

/* ------------------------------------------------------------------ */
/* 업로드                                                               */
/* ------------------------------------------------------------------ */

export type UploadStatus = "success" | "busy" | "port_missing" | "failed";

export const RE_UPLOAD_OK = /Device programmed|Upload successful|DFU upgrade (?:took|complete|finished)/i;
export const RE_UPLOAD_FAIL = /Failed to upgrade target/i;
const RE_BUSY = /Access is denied|액세스가 거부|PermissionError|port is busy|Serial port busy|Resource busy|in use by another|being used by another|다른 프로세스/i;
const RE_MISSING =
  /FileNotFoundError|cannot find the file|지정된 파일을 찾을 수|could not find|port not found|no upload port|Failed to connect|Timed out|timeout|No such file or directory|not found on (?:the )?(?:system|bus)|device (?:not found|disconnected)|ClearCommError|장치가 연결되어 있지 않|could not open port/i;

/** 업로드 로그 판정: 실제 성공 메시지 + 실패 문구 없음 일 때만 성공 */
export function classifyUpload(log: string, code: number): UploadStatus {
  if (RE_UPLOAD_OK.test(log) && !RE_UPLOAD_FAIL.test(log)) return "success";
  if (RE_BUSY.test(log)) return "busy";
  if (RE_MISSING.test(log) || RE_UPLOAD_FAIL.test(log)) return "port_missing";
  void code;
  return "failed";
}

export interface UploadAttempt {
  port: string;
  status: UploadStatus;
  result: CliResult;
  log: string;
  /** 부트로더 모드라 1200bps 리셋을 생략했는지 */
  skippedTouch: boolean;
}

/**
 * 컴파일된 결과(buildPath)를 업로드. 1200bps 리셋·포트 대기는 보드 정의(use_1200bps_touch)대로 arduino-cli가 처리.
 * 이미 부트로더 모드(PID 0x00xx)면 불필요한 1200bps 리셋을 생략한다.
 */
export async function uploadBuilt(
  sketchDir: string,
  port: string,
  opts: { buildPath?: string; bootloader?: boolean; timeoutMs?: number; onData?: (chunk: string) => void } = {},
): Promise<UploadAttempt> {
  const buildPath = opts.buildPath ?? buildPathFor(sketchDir);
  const extra = opts.bootloader
    ? ["--upload-property", "upload.use_1200bps_touch=false", "--upload-property", "upload.wait_for_upload_port=false"]
    : [];
  const result = await runCli(["upload", "-p", port, "--fqbn", FQBN, "--input-dir", buildPath, ...extra, sketchDir], {
    timeoutMs: opts.timeoutMs ?? 180_000,
    onData: opts.onData ? (c) => opts.onData!(c) : undefined,
  });
  const log = `${result.stdout}\n${result.stderr}`;
  return { port, status: classifyUpload(log, result.code), result, log, skippedTouch: !!opts.bootloader };
}

/* ------------------------------------------------------------------ */
/* 시리얼 모니터                                                         */
/* ------------------------------------------------------------------ */

export interface MonitorOutcome {
  port: string;
  output: string;
  busy: boolean;
  missing: boolean;
  error?: string;
  result: CliResult;
}

/**
 * arduino-cli monitor로 N초 동안 읽기 (+ 선택: 시작 직후 text 보내기).
 * stdin을 열어 둔 채로 두고 시간이 끝나면 프로세스를 종료한다.
 */
export async function serialMonitor(opts: {
  port: string;
  baud: number;
  seconds: number;
  input?: string;
  inputDelayMs?: number;
  /** arduino-cli가 포트를 열 때까지 기다릴 최대 시간 (PC가 느리면 10~20초 걸림) */
  startupMs?: number;
}): Promise<MonitorOutcome & { opened: boolean }> {
  // arduino-cli는 시작(라이브러리 색인 등)에 수 초~수십 초가 걸린다.
  // 그래서 읽는 시간은 로그에 "Port X successfully opened"가 찍힌 뒤부터 센다.
  const logFile = path.join(os.tmpdir(), `nu40-monitor-${process.pid}-${Date.now()}.log`);
  const startupMs = opts.startupMs ?? 60_000;
  let opened = false;
  let kill: (() => void) | undefined;
  let write: ((s: string) => void) | undefined;
  const timers: NodeJS.Timeout[] = [];
  const markOpen = () => {
    if (opened) return;
    opened = true;
    timers.push(setTimeout(() => kill?.(), Math.round(opts.seconds * 1000)));
    if (opts.input !== undefined) timers.push(setTimeout(() => write?.(opts.input!), opts.inputDelayMs ?? 300));
  };
  const poll = setInterval(() => {
    if (opened) return;
    try {
      if (/successfully opened/i.test(fs.readFileSync(logFile, "utf8"))) markOpen();
    } catch {
      /* 아직 로그 없음 */
    }
  }, 200);
  const result = await runCli(
    ["--log-file", logFile, "--log-level", "info", "monitor", "-p", opts.port, "--config", `baudrate=${opts.baud}`, "--quiet"],
    {
      timeoutMs: Math.round(opts.seconds * 1000) + startupMs,
      onSpawn: (k, w) => {
        kill = k;
        write = w;
      },
      onData: (_c, stream) => {
        if (stream === "stdout") markOpen();
      },
    },
  );
  clearInterval(poll);
  for (const t of timers) clearTimeout(t);
  let log = "";
  try {
    log = fs.readFileSync(logFile, "utf8");
    fs.unlinkSync(logFile);
  } catch {
    /* ignore */
  }
  if (!opened && /successfully opened/i.test(log)) opened = true;
  // 모니터 하위 프로세스(serial-monitor)가 포트를 놓을 시간을 준다
  await sleep(500);
  // 열기 전에 난 오류만 본다 (닫을 때 나는 "Sent kill signal: Access is denied"는 정상)
  const beforeOpen = opened ? "" : `${result.stderr}\n${log.split(/\r?\n/).filter((l) => /level=(error|fatal)/.test(l)).join("\n")}`;
  const busy = !opened && (RE_BUSY.test(beforeOpen) || /\bbusy\b/i.test(beforeOpen));
  const missing = !opened && !busy && /not found|no such|cannot find|찾을 수 없|FileNotFound|does not exist|not available|no device/i.test(beforeOpen);
  let err: string | undefined;
  if (!opened) {
    err = result.timedOut ? `포트를 ${Math.round(startupMs / 1000)}초 안에 열지 못했어요.` : (result.stderr.trim() || beforeOpen.trim() || `exit ${result.code}`);
  }
  return { port: opts.port, output: result.stdout, busy, missing, error: err, result, opened };
}
