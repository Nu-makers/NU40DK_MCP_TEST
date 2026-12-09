/**
 * ② 스케치·컴파일·업로드·시리얼 도구
 * create_sketch, write_sketch, read_sketch, list_sketches, list_examples, open_example,
 * check_wiring, compile, upload, serial_read, serial_write, install_library
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  FQBN,
  RE_UPLOAD_OK,
  TINYUSB_INCLUDE,
  compileSketch,
  listPorts,
  runCli,
  serialMonitor,
  uploadBuilt,
  waitForNu40Port,
  type CompileDiag,
  type CompileOutcome,
  type DetectedPort,
  type UploadAttempt,
} from "../../core/arduino.js";
import { exampleByName, examples, libraries, readDoc, type ExampleInfo, type LibraryInfo } from "../../core/knowledge.js";
import { ensureDir, isInside, projectsDir, safeSketchName } from "../../core/paths.js";
import { clip, fail, LOCAL_WRITE, mdTable, NEEDS_CONFIRM, READ_ONLY, text } from "../../core/util.js";
import { analyzeWiring, formatWiringReport, type ExtraPin, type WiringReport } from "../../core/wiring-check.js";

/* ================================================================== */
/* 공용                                                                */
/* ================================================================== */

const CODE_EXT = [".ino", ".h", ".hpp", ".cpp", ".c"];
const MAX_CODE = 200_000;

/** 진행 알림 (클라이언트가 progressToken을 준 경우에만). 긴 작업에서 타임아웃 방지에 도움 */
function progress(extra: any): (msg: string) => Promise<void> {
  let n = 0;
  const token = extra?._meta?.progressToken;
  return async (message: string) => {
    console.error(`[nu40] ${message}`);
    if (token === undefined || typeof extra?.sendNotification !== "function") return;
    n++;
    try {
      await extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: n, message } });
    } catch {
      /* ignore */
    }
  };
}

/**
 * 같은 서버 안에서 보드 포트를 쓰는 작업(upload, serial_read/serial_write)이 겹치지 않게 한다.
 * (실보드 확인: serial_read가 포트를 잡은 채 upload하면 업로드가 실패하고 보드가 USB에서 사라짐 → RESET 필요)
 */
let portBusyBy: string | undefined;
async function withPort<T>(who: string, fn: () => Promise<T>): Promise<T | ReturnType<typeof fail>> {
  if (portBusyBy) return fail(`⛔ 지금 ${portBusyBy}이(가) 보드 포트를 쓰는 중이에요. 끝난 뒤 다시 실행하세요. (동시에 쓰면 업로드가 실패하고 보드가 USB에서 사라질 수 있어요)`);
  portBusyBy = who;
  try {
    return await fn();
  } finally {
    portBusyBy = undefined;
  }
}

interface SketchRef {
  name: string;
  dir: string;
  ino: string;
}

/** 이름 → 스케치 폴더 (대소문자 무시로 기존 폴더 찾기) */
function sketchRef(nameIn: string): SketchRef {
  const name = safeSketchName(nameIn);
  const root = projectsDir();
  let dirName = name;
  if (!fs.existsSync(path.join(root, name)) && fs.existsSync(root)) {
    const hit = fs.readdirSync(root).find((d) => d.toLowerCase() === name.toLowerCase());
    if (hit) dirName = hit;
  }
  const dir = path.join(root, dirName);
  if (!isInside(root, dir)) throw new Error("스케치 폴더는 프로젝트 폴더 안에만 만들 수 있어요.");
  return { name: dirName, dir, ino: path.join(dir, `${dirName}.ino`) };
}

function sketchExists(ref: SketchRef): boolean {
  return fs.existsSync(ref.ino);
}

function notFound(ref: SketchRef): string {
  const list = listSketchNames();
  return `⛔ 스케치 '${ref.name}'를 찾을 수 없어요 (${ref.dir}).` + (list.length ? `\n있는 스케치: ${list.slice(0, 15).join(", ")}` : "\ncreate_sketch로 먼저 만들어 주세요.");
}

function listSketchNames(): string[] {
  const root = projectsDir();
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && fs.existsSync(path.join(root, d.name, `${d.name}.ino`)))
    .map((d) => d.name)
    .sort();
}

/** Arduino가 컴파일하는 코드 파일: 스케치 폴더 바로 안 + src/ 아래 전체(하위 폴더 포함, .ino 제외) */
function codeFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, inSrc: boolean, depth: number) => {
    if (!fs.existsSync(d) || depth > 6) return;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (ent.name.startsWith(".")) continue;
      const p = path.join(d, ent.name);
      const ext = path.extname(ent.name).toLowerCase();
      if (ent.isFile() && CODE_EXT.includes(ext) && !(inSrc && ext === ".ino")) out.push(p);
      else if (ent.isDirectory() && inSrc) walk(p, true, depth + 1);
    }
  };
  walk(dir, false, 0);
  walk(path.join(dir, "src"), true, 0);
  return out;
}

/** write_sketch 파일 이름 검사: 폴더 바로 안(pins.h) 또는 src/ 아래(src/motor.cpp)만. 그 밖의 폴더는 Arduino가 컴파일하지 않는다 */
function codePathProblem(fname: string, ext: string): string | undefined {
  const parts = fname.replace(/\\/g, "/").split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || p.startsWith(".") || /[:*?"<>|]/.test(p)))
    return "⛔ 파일 이름에 쓸 수 없는 글자나 경로(.., :, 빈 폴더 이름)가 있어요.";
  if (parts.length === 1) return undefined;
  if (parts[0].toLowerCase() !== "src" || parts.length > 6)
    return `⛔ 코드 파일은 스케치 폴더 바로 안(예: pins.h) 또는 src/ 폴더 안(예: src/motor.cpp)에만 저장할 수 있어요. '${parts.slice(0, -1).join("/")}/' 폴더의 코드는 Arduino가 컴파일하지 않아요.`;
  if (ext === ".ino") return "⛔ .ino 파일은 스케치 폴더 바로 안에만 둘 수 있어요 (src/ 안의 .ino는 컴파일되지 않아요).";
  return undefined;
}

/** 배선 검사용: 메인 .ino를 먼저 (줄 번호가 메인 파일과 일치하도록), 나머지는 뒤에 */
function sketchCode(ref: SketchRef): string {
  const files = codeFiles(ref.dir);
  const main = files.filter((f) => path.resolve(f) === path.resolve(ref.ino));
  const rest = files.filter((f) => path.resolve(f) !== path.resolve(ref.ino));
  return [...main, ...rest].map((f) => fs.readFileSync(f, "utf8")).join("\n");
}

const SKETCH_YAML = `# NU40 MCP가 만든 스케치 설정 (Arduino IDE · arduino-cli 공용)\ndefault_fqbn: ${FQBN}\n`;

function writeSketchYaml(dir: string): void {
  const f = path.join(dir, "sketch.yaml");
  if (!fs.existsSync(f)) fs.writeFileSync(f, SKETCH_YAML, "utf8");
}

/* ================================================================== */
/* 템플릿                                                              */
/* ================================================================== */

const HEADER = (name: string, desc?: string) =>
  `// ${name}${desc ? ` - ${desc.replace(/\r?\n/g, " ")}` : ""}\n// 보드: NU40DK (FQBN ${FQBN})\n${TINYUSB_INCLUDE}  // USB 연결 유지 + Serial 사용에 필요 (지우지 마세요)\n`;

const TEMPLATES: Record<string, { title: string; code: (name: string, desc?: string) => string }> = {
  blank: {
    title: "빈 스케치 (setup/loop)",
    code: (n, d) => `${HEADER(n, d)}
void setup() {
  // 전원을 켜면 처음 한 번 실행되는 코드
}

void loop() {
  // 계속 반복되는 코드
}
`,
  },
  blink: {
    title: "온보드 LED1(13번) 깜빡이기",
    code: (n, d) => `${HEADER(n, d ?? "온보드 LED1을 0.5초마다 깜빡이기")}
// 주의: NU40DK의 온보드 LED는 LOW를 쓰면 켜지고 HIGH를 쓰면 꺼져요 (Uno와 반대).
const int LED_PIN = LED_BUILTIN;  // 13번 = 온보드 LED1 (배선 필요 없음)
const int LED_ON  = LOW;          // 켜기 = LOW
const int LED_OFF = HIGH;         // 끄기 = HIGH

void setup() {
  pinMode(LED_PIN, OUTPUT);       // LED 핀을 출력으로
  digitalWrite(LED_PIN, LED_OFF); // 처음엔 끄기
}

void loop() {
  digitalWrite(LED_PIN, LED_ON);  // 켜기 (LOW)
  delay(500);                     // 0.5초 기다리기
  digitalWrite(LED_PIN, LED_OFF); // 끄기 (HIGH)
  delay(500);
}
`,
  },
  led_sequence: {
    title: "LED 1→2→3→4 순서대로 켜기",
    code: (n, d) => `${HEADER(n, d ?? "온보드 LED 1→2→3→4 순차 점멸")}
// 주의: NU40DK의 온보드 LED는 LOW를 쓰면 켜지고 HIGH를 쓰면 꺼져요.
// (보드 패키지의 LED_STATE_ON 값은 이 보드와 반대라서 쓰지 않아요)
const uint8_t LED_PINS[] = {
  PIN_LED1,  // 13번
  PIN_LED2,  // 14번
  PIN_LED3,  // 15번
  PIN_LED4   // 16번
};

const size_t LED_COUNT = sizeof(LED_PINS) / sizeof(LED_PINS[0]);
const unsigned long STEP_DELAY_MS = 500;
const int LED_ON  = LOW;   // 켜기 = LOW
const int LED_OFF = HIGH;  // 끄기 = HIGH

void setup() {
  for (size_t i = 0; i < LED_COUNT; i++) {
    pinMode(LED_PINS[i], OUTPUT);
    digitalWrite(LED_PINS[i], LED_OFF);  // 처음엔 모두 끄기
  }
}

void loop() {
  for (size_t i = 0; i < LED_COUNT; i++) {
    digitalWrite(LED_PINS[i], LED_ON);   // 켜기
    delay(STEP_DELAY_MS);
    digitalWrite(LED_PINS[i], LED_OFF);  // 끄기
  }
}
`,
  },
  serial_hello: {
    title: "USB 시리얼로 0.5초마다 인사하기",
    code: (n, d) => `${HEADER(n, d ?? "USB Serial 출력 시험")}
unsigned long count = 0;

void setup() {
  Serial.begin(115200);           // PC와 USB로 대화 시작 (속도 115200)
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, HIGH); // 온보드 LED는 HIGH = 꺼짐
}

void loop() {
  Serial.print("NU40DK hello #");
  Serial.println(count++);
  digitalWrite(LED_BUILTIN, (count % 2) ? LOW : HIGH);  // 출력할 때마다 LED1 토글 (LOW = 켜짐)

  // PC에서 보낸 글자가 있으면 그대로 돌려주기 (serial_write로 시험)
  while (Serial.available()) {
    String line = Serial.readStringUntil('\\n');
    Serial.print("echo: ");
    Serial.println(line);
  }
  delay(500);
}
`,
  },
};

/* ================================================================== */
/* 컴파일 오류 설명                                                     */
/* ================================================================== */

interface TsHint {
  title: string;
  patterns: RegExp[];
  body: string;
}

/** knowledge/troubleshooting.md: "## 제목" 섹션마다 `패턴: \`re1\` | \`re2\`` 줄 (형식이 달라도 죽지 않게) */
function troubleshootingHints(): TsHint[] {
  let md: string | undefined;
  try {
    md = readDoc("troubleshooting.md");
  } catch {
    md = undefined;
  }
  if (!md) return [];
  const out: TsHint[] = [];
  for (const sec of md.split(/^(?=##\s)/m)) {
    const h = sec.match(/^##\s+(.+)$/m);
    if (!h) continue;
    const pl = sec.match(/^\s*[-*]?\s*\**\s*패턴\s*\**\s*[:：]\s*(.+)$/m);
    if (!pl) continue;
    const pats: RegExp[] = [];
    const items = [...pl[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    for (const it of items.length ? items : pl[1].split("|").map((s) => s.trim()).filter(Boolean)) {
      try {
        pats.push(new RegExp(it, "i"));
      } catch {
        pats.push(new RegExp(it.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
      }
    }
    const body = sec
      .replace(/^##\s+.+$/m, "")
      .replace(pl[0], "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^#/.test(l))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    out.push({ title: h[1].trim(), patterns: pats, body: body.length > 260 ? body.slice(0, 260) + "…" : body });
  }
  return out;
}

/** 학생 눈높이 설명 (troubleshooting.md가 없어도 동작) */
const EXPLAIN: { re: RegExp; say: (m: RegExpMatchArray) => string }[] = [
  {
    re: /undefined reference to [`'"]?(?:Serial|Adafruit_USBD_CDC)/,
    say: () => `USB \`Serial\`을 쓰려면 코드 맨 위에 \`${TINYUSB_INCLUDE}\` 한 줄이 꼭 필요해요. 추가하고 다시 컴파일하세요.`,
  },
  { re: /'(\w+)' was not declared in this scope/, say: (m) => `'${m[1]}'라는 이름을 컴퓨터가 몰라요. 변수·함수를 먼저 만들었는지, 철자와 대소문자가 같은지 확인하세요.` },
  { re: /([\w./]+\.h): No such file or directory/, say: (m) => `라이브러리 파일 ${m[1]}이 설치돼 있지 않아요. install_library로 설치하거나 #include 이름을 확인하세요.` },
  { re: /expected (?:'[^']+' or )?'([;,)}\]])' before/, say: (m) => `'${m[1]}'가 빠졌어요. 표시된 줄과 바로 윗줄 끝에 ; 나 괄호 짝이 맞는지 확인하세요.` },
  { re: /expected (?:unqualified-id|declaration|primary-expression)/, say: () => "문법이 어긋났어요. 중괄호 { } 짝이 맞는지, 함수 밖에 명령을 쓰지 않았는지 확인하세요." },
  { re: /expected '}' at end of input/, say: () => "닫는 중괄호 } 가 부족해요. 여는 { 와 닫는 } 개수를 맞춰 주세요." },
  { re: /redefinition of '([^']+)'|multiple definition of [`']([^']+)'/, say: (m) => `'${m[1] ?? m[2]}'를 두 번 만들었어요. 같은 이름의 변수·함수가 두 개인지 확인하세요.` },
  { re: /'(\w+)' does not name a type/, say: (m) => `'${m[1]}'라는 자료형을 몰라요. 라이브러리 #include가 빠졌거나 철자가 틀렸어요.` },
  { re: /too (few|many) arguments to function/, say: (m) => `함수에 넣은 값이 너무 ${m[1] === "few" ? "적어요" : "많아요"}. 함수가 받는 값의 개수를 확인하세요.` },
  { re: /no matching function for call to '([^']+)'/, say: (m) => `${m[1]}에 넣은 값의 개수나 종류가 맞지 않아요. 예제나 라이브러리 설명의 사용법을 확인하세요.` },
  { re: /invalid conversion|cannot convert/, say: () => "값의 종류(자료형)가 맞지 않아요. 예: 숫자 자리에 글자, 글자 자리에 숫자를 넣었는지 확인하세요." },
  { re: /'class \w+' has no member named '(\w+)'|'(\w+)' is not a member of/, say: (m) => `그 객체에는 '${m[1] ?? m[2]}'라는 기능이 없어요. 함수 이름 철자나 라이브러리 버전을 확인하세요.` },
  { re: /stray '\\?\d+' in program|stray '.' in program/, say: () => "코드에 이상한 문자(한글 따옴표 ‘ ’ “ ”, 전각 기호 등)가 섞였어요. 영문 따옴표 \" ' 로 바꾸세요." },
  { re: /region [`'"]?FLASH[`'"]? overflowed|will not fit in region/, say: () => "프로그램이 너무 커서 보드에 들어가지 않아요. 큰 배열·문자열이나 라이브러리를 줄이세요." },
  { re: /undefined reference to [`']([^'(]+)/, say: (m) => `'${m[1]}'의 실제 내용(정의)을 찾지 못했어요. 함수 몸체를 만들었는지, 필요한 라이브러리가 설치·include 됐는지 확인하세요.` },
  { re: /lvalue required|assignment of read-only/, say: () => "바꿀 수 없는 값(상수·const)에 값을 넣으려고 했어요." },
  { re: /'else' without a previous 'if'/, say: () => "else 앞에 짝이 되는 if가 없어요. if 문 끝에 ; 를 붙이지 않았는지 확인하세요." },
];

function explain(msg: string): string {
  for (const e of EXPLAIN) {
    const m = msg.match(e.re);
    if (m) return e.say(m);
  }
  return "표시된 줄(과 바로 윗줄)에 문법 문제가 있어요. 철자, ; , 괄호 짝을 확인하세요.";
}

function formatErrors(c: CompileOutcome, sketchDir: string): string {
  const hints = troubleshootingHints();
  const lines: string[] = [];
  // 같은 설명이 나오는 오류(예: Serial 링크 오류 여러 줄)는 한 묶음으로
  const groups: { say: string; locs: string[]; msgs: string[]; first: CompileDiag }[] = [];
  for (const e of c.errors as CompileDiag[]) {
    const rel = e.file.startsWith("(") ? e.file : isInside(sketchDir, e.file) ? path.relative(sketchDir, e.file) : path.basename(e.file);
    const loc = e.line ? `${rel} ${e.line}줄${e.col ? ` ${e.col}칸` : ""}` : rel;
    const say = explain(e.message);
    const msg = e.message.length > 160 ? e.message.slice(0, 160) + "…" : e.message;
    const g = groups.find((x) => x.say === say && (e.kind === "linker" || x.msgs.includes(msg)));
    if (g) {
      if (!g.locs.includes(loc)) g.locs.push(loc);
      if (!g.msgs.includes(msg)) g.msgs.push(msg);
    } else groups.push({ say, locs: [loc], msgs: [msg], first: e });
  }
  const shown = groups.slice(0, 5);
  shown.forEach((g, i) => {
    const locs = g.locs.length > 3 ? `${g.locs.slice(0, 3).join(", ")} 외 ${g.locs.length - 3}곳` : g.locs.join(", ");
    lines.push(`${i + 1}. **${locs}**: ${g.msgs.slice(0, 2).map((m) => `\`${m}\``).join(" / ")}`);
    lines.push(`   → ${g.say}`);
    const h = hints.find((h) => h.patterns.some((p) => p.test(g.first.message)));
    if (h) lines.push(`   → 문제해결 문서 「${h.title}」: ${h.body}`);
  });
  if (groups.length > shown.length) lines.push(`(오류 ${groups.length}종류 중 ${shown.length}개만 표시. 첫 오류부터 고치면 나머지가 같이 사라지는 경우가 많아요.)`);
  if (!c.errors.length) {
    // 형식을 알 수 없는 실패: 로그 끝부분만
    const tail = c.log
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/USE_TINYUSB|command-line|^\s*\d+ \| |^\s*\|\s*$|In file included|^\s+from /.test(l))
      .slice(-12)
      .join("\n");
    const h = hints.find((h) => h.patterns.some((p) => p.test(c.log)));
    lines.push("```text\n" + clip(tail, 1200) + "\n```");
    if (h) lines.push(`→ 문제해결 문서 「${h.title}」: ${h.body}`);
    if (c.result.timedOut) lines.push("→ 컴파일 시간이 너무 오래 걸려 멈췄어요. 다시 시도해 보세요 (처음 컴파일은 1~2분 걸릴 수 있어요).");
  }
  return lines.join("\n");
}

function sizeLines(c: CompileOutcome): string[] {
  const out: string[] = [];
  if (c.sizes.flash) out.push(`- 프로그램 크기(Flash): ${c.sizes.flash}`);
  if (c.sizes.ram) out.push(`- 전역 변수(RAM): ${c.sizes.ram}`);
  if (c.tinyusbWarning) out.push("- ⚠️ `USE_TINYUSB redefined` 경고는 보드 패키지 쪽 경고라 무시해도 돼요.");
  if (c.otherWarnings.length) out.push(`- ⚠️ 다른 경고 ${c.otherWarnings.length}개 (동작에는 지장 없을 수 있어요): ${clip(c.otherWarnings[0], 200)}`);
  return out;
}

/* ================================================================== */
/* 포트 고르기                                                          */
/* ================================================================== */

function portRow(p: DetectedPort): (string | undefined)[] {
  return [p.address, p.vid ? `${p.vid}:${p.pid ?? "?"}` : "-", p.likelyNu40 ? "✅ NU40DK 추정" : "-", p.mode === "bootloader" ? "부트로더(업로드 대기)" : p.mode === "app" ? "프로그램 실행 중" : "-"];
}

/**
 * 포트가 바뀌었을 때 '같은 보드'를 다시 찾는다.
 * - 시리얼 번호가 같으면 그 포트 (부트로더 ↔ 프로그램 모드에서도 같은 번호 — 실보드 확인)
 * - NU40DK가 하나만 보이면 그 포트
 * - 여러 대인데 번호로 구별할 수 없으면 고르지 않는다 (다른 보드에 올리는 사고 방지)
 */
async function findSameBoard(
  prev: { address?: string; serialNumber?: string },
  timeoutMs: number,
  /** 이 포트만 보이면 settleMs 동안은 새 포트가 생기는지 더 기다린다 (업로드 중 포트가 바뀌는 중일 수 있음) */
  opts: { avoid?: string; settleMs?: number } = {},
): Promise<{ port?: DetectedPort; many?: DetectedPort[] }> {
  const start = Date.now();
  const deadline = start + timeoutMs;
  let many: DetectedPort[] | undefined;
  for (;;) {
    const nu = (await listPorts()).ports.filter((p) => p.likelyNu40);
    const sn = prev.serialNumber?.toUpperCase();
    const bySn = sn ? nu.find((p) => p.serialNumber?.toUpperCase() === sn) : undefined;
    const hit = bySn ?? (nu.length === 1 ? nu[0] : undefined);
    const waitMore = hit && opts.avoid && hit.address === opts.avoid && Date.now() - start < (opts.settleMs ?? 0) && Date.now() < deadline;
    if (hit && !waitMore) return { port: hit };
    many = !hit && nu.length > 1 ? nu : undefined;
    if (Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return { many };
}

async function pickPort(requested?: string): Promise<{ port?: DetectedPort; requested?: string; message?: string; all: DetectedPort[] }> {
  const { ports, error } = await listPorts();
  if (error && !ports.length) return { all: [], message: `⛔ 포트를 검색하지 못했어요: ${clip(error, 300)}` };
  if (requested) {
    const hit = ports.find((p) => p.address.toLowerCase() === requested.toLowerCase());
    if (hit) return { port: hit, all: ports };
    return { all: ports, requested, message: `⚠️ ${requested} 포트가 지금 보이지 않아요.` };
  }
  const nu = ports.filter((p) => p.likelyNu40);
  if (nu.length === 1) return { port: nu[0], all: ports };
  if (nu.length > 1) {
    return {
      all: ports,
      message:
        "⚠️ NU40DK로 보이는 포트가 여러 개예요. 학생에게 어느 보드인지 물어본 뒤 port를 지정해서 다시 실행하세요.\n\n" +
        mdTable(["포트", "USB ID", "추정", "상태"], nu.map(portRow)),
    };
  }
  return {
    all: ports,
    message:
      "⛔ NU40DK를 찾지 못했어요.\n1. USB-C 케이블이 **데이터용**인지 확인 (충전 전용 케이블은 안 돼요)\n2. 케이블을 뽑았다 다시 꽂기 / 다른 USB 포트 사용\n3. 그래도 안 보이면 보드의 **RESET 버튼을 빠르게 두 번** 눌러 부트로더 모드로 (NRF52BOOT 드라이브가 보이면 성공)\n" +
      (ports.length ? "\n현재 보이는 포트:\n" + mdTable(["포트", "USB ID", "추정", "상태"], ports.map(portRow)) : ""),
  };
}

/* ================================================================== */
/* 도구 등록                                                            */
/* ================================================================== */

export function registerBuildTools(server: McpServer): void {
  /* ---------------- create_sketch ---------------- */
  server.registerTool(
    "create_sketch",
    {
      title: "새 스케치 만들기",
      description:
        "학생 프로젝트 폴더에 새 Arduino 스케치(<이름>/<이름>.ino + sketch.yaml, FQBN 고정)를 만듭니다. template: blank | blink | led_sequence | serial_hello | 예제 이름(list_examples). Arduino IDE에서 그대로 열 수 있어요.",
      inputSchema: {
        name: z.string().min(1).max(60).describe("스케치 이름 (영문·숫자·_ 권장). 예: my_first_led"),
        template: z.string().default("blank").describe("blank | blink | led_sequence | serial_hello | 예제 이름"),
        description: z.string().max(200).optional().describe("코드 맨 위 주석에 넣을 한 줄 설명"),
        overwrite: z.boolean().default(false).describe("같은 이름 스케치가 있으면 덮어쓰기 (기본: 거부)"),
      },
      annotations: { title: "새 스케치 만들기", ...LOCAL_WRITE },
    },
    async ({ name, template, description, overwrite }) => {
      let ref: SketchRef;
      try {
        ref = sketchRef(name);
      } catch (e) {
        return fail(`⛔ ${(e as Error).message}`);
      }
      const tpl = (template || "blank").trim();
      const builtin = Object.hasOwn(TEMPLATES, tpl.toLowerCase()) ? TEMPLATES[tpl.toLowerCase()] : undefined;
      if (!builtin) {
        const ex = exampleByName(tpl);
        if (!ex) {
          const names = examples().map((e) => e.name);
          return fail(`⛔ '${tpl}' 템플릿/예제가 없어요.\n사용 가능: ${[...new Set([...Object.keys(TEMPLATES), ...names])].join(", ")}`);
        }
        return copyExample(ex, ref, overwrite);
      }
      if (sketchExists(ref) && !overwrite) {
        return fail(`⚠️ '${ref.name}' 스케치가 이미 있어요 (${ref.ino}).\n다른 이름을 쓰거나, 정말 바꾸려면 overwrite=true로 다시 실행하세요. (기존 코드는 .bak으로 보관돼요)`);
      }
      ensureDir(ref.dir);
      if (fs.existsSync(ref.ino)) fs.copyFileSync(ref.ino, ref.ino + ".bak");
      fs.writeFileSync(ref.ino, builtin.code(ref.name, description), "utf8");
      writeSketchYaml(ref.dir);
      const renamed = ref.name !== name ? `\n(이름 규칙에 맞게 '${name}' → '${ref.name}'로 바꿨어요.)` : "";
      return text(
        `✅ 스케치를 만들었어요: **${ref.name}** (${builtin.title})${renamed}\n- 코드: ${ref.ino}\n- 설정: sketch.yaml (보드 ${FQBN} 고정)\n\n다음: write_sketch로 코드 수정 → check_wiring → compile → upload\nArduino IDE에서 열기: 파일 → 열기 → ${ref.ino}`,
      );
    },
  );

  /* ---------------- write_sketch ---------------- */
  server.registerTool(
    "write_sketch",
    {
      title: "스케치 코드 저장",
      description:
        "스케치 폴더에 코드를 저장합니다(.ino/.h/.cpp/.c만). 기존 파일은 .bak으로 보관합니다. 스케치가 없으면 새로 만듭니다. 스케치 폴더 밖에는 쓸 수 없어요.",
      inputSchema: {
        name: z.string().min(1).max(60).describe("스케치 이름"),
        code: z.string().max(MAX_CODE).describe("저장할 전체 코드"),
        file: z.string().max(120).optional().describe("파일 이름 (기본: <이름>.ino). 예: pins.h"),
      },
      annotations: { title: "스케치 코드 저장", ...LOCAL_WRITE },
    },
    async ({ name, code, file }) => {
      let ref: SketchRef;
      try {
        ref = sketchRef(name);
      } catch (e) {
        return fail(`⛔ ${(e as Error).message}`);
      }
      const fname = (file && file.trim()) || `${ref.name}.ino`;
      const ext = path.extname(fname).toLowerCase();
      if (!CODE_EXT.includes(ext)) return fail(`⛔ ${fname}: 코드 파일(.ino, .h, .hpp, .cpp, .c)만 저장할 수 있어요.`);
      const where = codePathProblem(fname, ext);
      if (where) return fail(where);
      const target = path.resolve(ref.dir, fname);
      if (!isInside(ref.dir, target) || fname.includes("..")) return fail("⛔ 스케치 폴더 밖에는 저장할 수 없어요.");
      const created = !fs.existsSync(ref.ino);
      ensureDir(path.dirname(target));
      let backup = "";
      if (fs.existsSync(target)) {
        fs.copyFileSync(target, target + ".bak");
        backup = `\n- 이전 코드: ${path.basename(target)}.bak 으로 보관`;
      }
      // 메인 .ino에 TinyUSB include가 없으면 자동으로 넣는다.
      // (없으면 USB Serial 링크 실패 + 업로드 후 USB 포트가 사라져 RESET 두 번이 필요해짐 - 실보드 확인)
      let autoInclude = "";
      if (ext === ".ino" && path.resolve(target) === path.resolve(ref.ino) && !/#\s*include\s*[<"]Adafruit_TinyUSB\.h[>"]/.test(code)) {
        code = `${TINYUSB_INCLUDE}  // NU40DK: USB 연결 유지 + Serial 사용에 필요 (자동 추가)\n` + code;
        autoInclude = `\n- ℹ️ 맨 위에 \`${TINYUSB_INCLUDE}\`를 자동으로 넣었어요. (NU40DK에서 USB 포트를 유지하려면 꼭 필요해요)`;
      }
      fs.writeFileSync(target, code.replace(/\r?\n/g, "\n"), "utf8");
      writeSketchYaml(ref.dir);
      if (created && path.resolve(target) !== path.resolve(ref.ino) && !fs.existsSync(ref.ino)) {
        fs.writeFileSync(ref.ino, TEMPLATES.blank.code(ref.name), "utf8");
      }
      // 빠른 점검 (자세한 건 check_wiring)
      let quick = "";
      try {
        const r = analyzeWiring(sketchCode(ref));
        quick = r.errors || r.warnings ? `\n- 핀 빠른 점검: ⛔ ${r.errors} · ⚠️ ${r.warnings} → check_wiring으로 자세히 보세요.` : "\n- 핀 빠른 점검: ✅ 문제 없음";
        if (r.buses.usbSerial && !/#\s*include\s*[<"]Adafruit_TinyUSB\.h[>"]/.test(code) && ext === ".ino") {
          quick += `\n- ⚠️ USB Serial을 쓰는데 \`${TINYUSB_INCLUDE}\`가 없어요. 맨 위에 추가해야 컴파일돼요.`;
        }
      } catch {
        /* 핀맵이 없어도 저장은 성공 */
      }
      const lines = code.split(/\r?\n/).length;
      return text(`✅ 저장했어요: ${path.relative(projectsDir(), target)} (${lines}줄)${created ? " · 새 스케치" : ""}${backup}${autoInclude}${quick}\n다음: check_wiring → compile`);
    },
  );

  /* ---------------- read_sketch ---------------- */
  server.registerTool(
    "read_sketch",
    {
      title: "스케치 코드 읽기",
      description: "스케치 폴더의 코드 파일을 읽어 보여줍니다 (기본: 메인 .ino). Arduino IDE에서 학생이 고친 내용도 그대로 읽어요.",
      inputSchema: {
        name: z.string().min(1).max(60).describe("스케치 이름"),
        file: z.string().max(120).optional().describe("파일 이름 (기본: <이름>.ino)"),
      },
      annotations: { title: "스케치 코드 읽기", ...READ_ONLY },
    },
    async ({ name, file }) => {
      let ref: SketchRef;
      try {
        ref = sketchRef(name);
      } catch (e) {
        return fail(`⛔ ${(e as Error).message}`);
      }
      if (!fs.existsSync(ref.dir)) return fail(notFound(ref));
      const target = path.resolve(ref.dir, file?.trim() || `${ref.name}.ino`);
      if (!isInside(ref.dir, target)) return fail("⛔ 스케치 폴더 밖 파일은 읽을 수 없어요.");
      if (!fs.existsSync(target)) return fail(`⛔ ${path.basename(target)} 파일이 없어요.`);
      const files = codeFiles(ref.dir).map((f) => path.relative(ref.dir, f));
      const code = fs.readFileSync(target, "utf8");
      const lang = target.endsWith(".ino") || target.endsWith(".cpp") || target.endsWith(".h") ? "cpp" : "c";
      return text(`📄 ${ref.name}/${path.relative(ref.dir, target)} (${code.split(/\r?\n/).length}줄) · 파일: ${files.join(", ")}\n\`\`\`${lang}\n${code}\n\`\`\``);
    },
  );

  /* ---------------- list_sketches ---------------- */
  server.registerTool(
    "list_sketches",
    {
      title: "내 스케치 목록",
      description: "학생 프로젝트 폴더(NU40-Projects)에 있는 스케치 목록을 보여줍니다.",
      inputSchema: {},
      annotations: { title: "내 스케치 목록", ...READ_ONLY },
    },
    async () => {
      const root = projectsDir();
      const names = listSketchNames();
      if (!names.length) return text(`📁 ${root}\n아직 스케치가 없어요. create_sketch로 만들어 보세요 (예: template=blink).`);
      const rows = names.map((n) => {
        const dir = path.join(root, n);
        const st = fs.statSync(path.join(dir, `${n}.ino`));
        return [n, codeFiles(dir).map((f) => path.basename(f)).join(", "), st.mtime.toLocaleString("ko-KR"), fs.existsSync(path.join(dir, "sketch.yaml")) ? "✅" : "⚠️ 없음"];
      });
      return text(`📁 ${root} (${names.length}개)\n\n${mdTable(["스케치", "파일", "수정 시각", "sketch.yaml"], rows)}`);
    },
  );

  /* ---------------- list_examples ---------------- */
  server.registerTool(
    "list_examples",
    {
      title: "검증된 예제 목록",
      description: "누코드가 NU40DK에서 확인한 예제 목록 (이름, 제목, 컴파일·실보드 확인 여부). open_example로 내 스케치로 복사할 수 있어요.",
      inputSchema: {},
      annotations: { title: "검증된 예제 목록", ...READ_ONLY },
    },
    async () => {
      const ex = examples();
      const builtins = Object.entries(TEMPLATES).map(([k, v]) => [k, v.title]);
      const rows = ex.map((e) => [e.name, e.title, e.verified.compile ? "✅" : "⚠️ 미확인", e.verified.hardware ? "✅" : "⚠️ 미확인"]);
      return text(
        (ex.length ? `## 예제 ${ex.length}개 (open_example)\n${mdTable(["이름", "제목", "컴파일", "실보드"], rows)}\n\n` : "아직 지식 베이스에 예제가 없어요.\n\n") +
          `## 기본 템플릿 (create_sketch)\n${mdTable(["이름", "설명"], builtins)}\n\n열기: open_example(example=예제 이름) · create_sketch(template=이름) — 같은 이름이면 create_sketch는 기본 템플릿을 써요.`,
      );
    },
  );

  /* ---------------- open_example ---------------- */
  server.registerTool(
    "open_example",
    {
      title: "예제를 내 스케치로 복사",
      description: "검증된 예제를 학생 프로젝트 폴더에 새 스케치로 복사합니다 (원본 예제는 그대로).",
      inputSchema: {
        example: z.string().min(1).describe("예제 이름 (list_examples)"),
        name: z.string().max(60).optional().describe("새 스케치 이름 (기본: 예제 이름)"),
        overwrite: z.boolean().default(false).describe("같은 이름이 있으면 덮어쓰기"),
      },
      annotations: { title: "예제를 내 스케치로 복사", ...LOCAL_WRITE },
    },
    async ({ example, name, overwrite }) => {
      const ex = exampleByName(example);
      if (!ex) {
        const names = examples().map((e) => e.name);
        return fail(`⛔ '${example}' 예제가 없어요.${names.length ? ` 있는 예제: ${names.join(", ")}` : " (지식 베이스에 예제가 아직 없어요)"}`);
      }
      let ref: SketchRef;
      try {
        ref = sketchRef(name || ex.name);
      } catch (e) {
        return fail(`⛔ ${(e as Error).message}`);
      }
      return copyExample(ex, ref, overwrite);
    },
  );

  /* ---------------- check_wiring ---------------- */
  server.registerTool(
    "check_wiring",
    {
      title: "배선·핀 검사",
      description:
        "코드의 핀 사용(pinMode, digitalWrite, analogRead, 라이브러리, Wire/SPI/Serial1)을 NU40DK 핀맵과 대조합니다. 금지 핀, ADC 아닌 핀, Uno 습관(A4/A5 I2C, 13번 입력), 중복 사용을 ⛔/⚠️로 알려줘요. 업로드 전에 꼭 실행하세요.",
      inputSchema: {
        name: z.string().max(60).optional().describe("검사할 스케치 이름"),
        code: z.string().max(MAX_CODE).optional().describe("스케치 대신 코드를 직접 검사"),
        extra_pins: z
          .array(z.object({ pin: z.union([z.string(), z.number()]).describe("보드 핀 (예: 5, A0, P0.26, SDA)"), role: z.string().optional().describe("연결한 것 (예: 버튼, LED, SDA, 조도센서)") }))
          .max(40)
          .optional()
          .describe("학생이 실제로 꽂았다고 말한 배선"),
      },
      annotations: { title: "배선·핀 검사", ...READ_ONLY },
    },
    async ({ name, code, extra_pins }) => {
      let src = code ?? "";
      let title = "배선 검사";
      if (!code && name) {
        let ref: SketchRef;
        try {
          ref = sketchRef(name);
        } catch (e) {
          return fail(`⛔ ${(e as Error).message}`);
        }
        if (!sketchExists(ref)) return fail(notFound(ref));
        src = sketchCode(ref);
        title = `배선 검사 (${ref.name})`;
      }
      if (!src.trim() && !(extra_pins && extra_pins.length)) return fail("⛔ name(스케치 이름) 또는 code를 주세요.");
      const r = analyzeWiring(src, (extra_pins ?? []) as ExtraPin[]);
      return text(formatWiringReport(r, title));
    },
  );

  /* ---------------- compile ---------------- */
  server.registerTool(
    "compile",
    {
      title: "컴파일 (코드 확인)",
      description:
        "스케치를 NU40DK용(nucode:nrf52:nu40dk)으로 컴파일하고, 성공 시 Flash/RAM 사용량, 실패 시 오류 줄·원인·수정 힌트를 학생 눈높이로 요약합니다. 보드는 바꾸지 않아요. 처음 컴파일은 1~2분 걸릴 수 있어요.",
      inputSchema: {
        name: z.string().min(1).max(60).describe("스케치 이름"),
        verbose: z.boolean().default(false).describe("로그 일부를 함께 보기"),
      },
      annotations: { title: "컴파일", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ name, verbose }, extra) => {
      const say = progress(extra);
      let ref: SketchRef;
      try {
        ref = sketchRef(name);
      } catch (e) {
        return fail(`⛔ ${(e as Error).message}`);
      }
      if (!sketchExists(ref)) return fail(notFound(ref));
      await say(`컴파일 시작: ${ref.name}`);
      const c = await compileSketch(ref.dir);
      await say(c.ok ? "컴파일 완료" : "컴파일 실패");
      const logPart = verbose ? `\n\n로그 일부:\n\`\`\`text\n${clip(c.log.trim(), 2500)}\n\`\`\`` : "";
      if (c.ok) {
        const noUsb = !/#\s*include\s*[<"]Adafruit_TinyUSB\.h[>"]/.test(sketchCode(ref))
          ? [`- ⚠️ 코드 맨 위에 \`${TINYUSB_INCLUDE}\`가 없어요. 이대로 올리면 업로드 후 USB 포트가 사라져서, 다음 업로드 때 RESET을 두 번 눌러야 해요. 한 줄 추가를 권장해요.`]
          : [];
        return text([`✅ 컴파일 성공: **${ref.name}** (${FQBN})`, ...sizeLines(c), ...noUsb, "", "다음: check_wiring → upload (업로드는 보드 프로그램을 바꾸니 학생에게 먼저 알려요)"].join("\n") + logPart);
      }
      return fail(
        [`⛔ 컴파일 실패: **${ref.name}** (오류 ${c.errors.length || "?"}개)`, formatErrors(c, ref.dir), "", "고친 뒤 write_sketch → compile을 다시 실행하세요. 원인을 더 찾으려면 troubleshoot / search_docs."].join("\n") + logPart,
      );
    },
  );

  /* ---------------- upload ---------------- */
  server.registerTool(
    "upload",
    {
      title: "보드에 업로드",
      description:
        "⚠️ 보드에 들어 있는 기존 프로그램을 이 스케치로 바꿉니다 (학생에게 먼저 알리고 확인받으세요). 순서: 배선 검사(⛔면 중단) → 포트 자동 탐지 → 컴파일 → 업로드 → 성공 메시지 확인. 포트가 바뀌거나 사라지면 자동으로 다시 찾아 한 번 재시도합니다.",
      inputSchema: {
        name: z.string().min(1).max(60).describe("스케치 이름"),
        port: z.string().max(60).optional().describe("포트 (예: COM5, /dev/cu.usbmodem1101). 생략하면 자동 탐지"),
        skip_check: z.boolean().default(false).describe("배선 검사 ⛔를 무시하고 업로드 (학생이 이유를 직접 말한 경우만)"),
        override_reason: z.string().max(300).optional().describe("skip_check를 쓰는 이유 (학생이 말한 그대로)"),
        verbose: z.boolean().default(false).describe("업로드 로그 끝부분도 보기 (강사용)"),
      },
      annotations: { title: "보드에 업로드 (프로그램 교체)", ...NEEDS_CONFIRM },
    },
    async ({ name, port, skip_check, override_reason, verbose }, extra) => withPort("upload", async () => {
      const say = progress(extra);
      let ref: SketchRef;
      try {
        ref = sketchRef(name);
      } catch (e) {
        return fail(`⛔ ${(e as Error).message}`);
      }
      if (!sketchExists(ref)) return fail(notFound(ref));
      const out: string[] = [];

      // 1) 배선 검사
      const wr: WiringReport = analyzeWiring(sketchCode(ref));
      if (!wr.pass) {
        if (!(skip_check && override_reason && override_reason.trim().length >= 2)) {
          return fail(
            `⛔ 업로드를 멈췄어요: 배선 검사에서 오류 ${wr.errors}개가 나왔어요.\n\n${formatWiringReport(wr, `배선 검사 (${ref.name})`)}\n\n고친 뒤 다시 upload 하세요. (학생이 이유를 분명히 말하고 그대로 올리길 원하면 skip_check=true + override_reason)`,
          );
        }
        out.push(`⚠️ 배선 오류 ${wr.errors}개를 무시하고 진행 (이유: ${override_reason!.trim()})`);
      } else {
        out.push(`✅ 배선 검사 통과 (주의 ⚠️ ${wr.warnings}개)`);
      }

      // 2) 포트
      await say("포트 찾는 중");
      const picked = await pickPort(port);
      let target = picked.port;
      if (!target) {
        if (picked.requested) {
          const again = await findSameBoard({}, 5000);
          if (again.port) {
            out.push(`${picked.message} → 연결된 NU40DK가 하나뿐이라 ${again.port.address}를 사용해요.`);
            target = again.port;
          } else if (again.many) {
            return fail(`${out.join("\n")}\n${picked.message} NU40DK가 여러 대 보여서 어느 보드인지 알 수 없어요. port를 다시 지정하세요.\n${mdTable(["포트", "USB ID", "추정", "상태"], again.many.map(portRow))}`);
          }
        }
        if (!target) return fail(`${out.join("\n")}\n${picked.message ?? "⛔ 포트를 찾지 못했어요."}`);
      }
      const portBefore = target.address;
      out.push(`🔌 업로드 포트: ${portBefore}${target.mode === "bootloader" ? " (부트로더 모드)" : target.mode === "app" ? " (프로그램 실행 중)" : ""}`);

      // 3) 컴파일
      await say(`컴파일 중: ${ref.name}`);
      const c = await compileSketch(ref.dir);
      if (!c.ok) {
        return fail([...out, `⛔ 컴파일 실패라 업로드하지 않았어요 (오류 ${c.errors.length || "?"}개).`, formatErrors(c, ref.dir)].join("\n"));
      }
      out.push(`✅ 컴파일 성공${c.sizes.flash ? ` · Flash ${c.sizes.flash}` : ""}`);

      // 4) 업로드 (+ 복구)
      const attempts: UploadAttempt[] = [];
      const tryUpload = async (p: DetectedPort | { address: string; mode?: string }) => {
        await say(`업로드 중: ${p.address}`);
        const a = await uploadBuilt(ref.dir, p.address, { buildPath: c.buildPath, bootloader: p.mode === "bootloader" });
        attempts.push(a);
        return a;
      };
      let a = await tryUpload(target);
      if (a.status === "busy") {
        await new Promise((r) => setTimeout(r, 2500));
        a = await tryUpload(target);
      }
      if (a.status === "port_missing" || a.status === "failed") {
        await say("포트가 바뀌었는지 다시 찾는 중 (최대 15초)");
        const same = await findSameBoard(target, 15_000, { avoid: a.port, settleMs: 6000 });
        const np = same.port;
        if (!np && same.many) out.push(`⚠️ NU40DK가 여러 대 보여서 같은 보드를 확실히 찾지 못해 다시 시도하지 않았어요 (다른 보드에 올리지 않도록).`);
        if (np) {
          if (np.address !== a.port) out.push(`🔁 포트가 ${a.port} → ${np.address}로 바뀌어 다시 시도했어요.`);
          else out.push(`🔁 ${np.address}에서 한 번 더 시도했어요.`);
          a = await tryUpload(np);
        }
      }

      const okLine = a.log.split(/\r?\n/).find((l) => RE_UPLOAD_OK.test(l))?.trim();
      if (a.status === "success") {
        await say("업로드 완료, 포트 다시 확인 중");
        await new Promise((r) => setTimeout(r, 1500));
        const after = (await findSameBoard(target, 8000)).port;
        out.push(`✅ 업로드 성공: \`${okLine}\``);
        if (after) {
          out.push(`🔌 업로드 전 포트 ${portBefore} → 업로드 후 ${after.address}${after.mode === "app" ? " (프로그램 실행 중)" : after.mode === "bootloader" ? " (부트로더 모드)" : ""}`);
        } else {
          out.push(
            `ℹ️ 업로드 후 USB 포트가 보이지 않아요. 이 스케치에 \`${TINYUSB_INCLUDE}\`가 없으면 보드가 USB 장치로 나타나지 않아요. 다음 업로드 때는 RESET을 두 번 눌러 부트로더 모드로 만든 뒤 올리면 돼요.`,
          );
        }
        out.push("", "👀 학생에게 확인: 보드가 코드대로 동작하나요? (예: LED가 깜빡이는지) 시리얼 출력은 serial_read로 볼 수 있어요.");
        if (verbose) {
          const tailLog = a.log
            .split(/\r?\n/)
            .filter((l) => l.trim() && !/^#+$/.test(l.trim()))
            .slice(-14)
            .join("\n");
          out.push("", "업로드 로그 끝부분:", "```text", clip(tailLog, 1500), "```");
        }
        return text(out.join("\n"));
      }

      // 실패 안내
      const tail = clip(
        a.log
          .split(/\r?\n/)
          .filter((l) => l.trim())
          .slice(-10)
          .join("\n"),
        900,
      );
      out.push(`⛔ 업로드 실패 (${attempts.length}번 시도)`);
      if (attempts.some((x) => x.status === "busy")) {
        out.push("원인: 포트를 다른 프로그램이 쓰고 있어요 (Access is denied / 액세스 거부).\n→ **Arduino IDE의 시리얼 모니터(또는 시리얼 플로터)를 닫고** 다시 upload 하세요.");
      }
      out.push(
        "그래도 안 되면 부트로더 모드로 올리기:\n1. 보드의 **RESET 버튼을 빠르게 두 번** 누르세요 (LED가 천천히 깜빡이고 NRF52BOOT 드라이브가 보이면 성공)\n2. list_boards로 새 포트 확인\n3. upload를 다시 실행 (port 생략 가능)",
      );
      out.push("```text\n" + tail + "\n```");
      return fail(out.join("\n"));
    }),
  );

  /* ---------------- serial_read ---------------- */
  server.registerTool(
    "serial_read",
    {
      title: "시리얼 출력 읽기",
      description: "보드가 USB 시리얼로 보내는 글자를 N초 동안 읽어 마지막 60줄을 보여줍니다 (Serial.println 확인용). 포트를 여는 데 PC에 따라 10~20초가 더 걸릴 수 있어요. Arduino IDE 시리얼 모니터가 열려 있으면 닫아야 해요.",
      inputSchema: {
        port: z.string().max(60).optional().describe("포트 (생략하면 자동)"),
        seconds: z.number().min(1).max(30).default(5).describe("포트가 열린 뒤 읽을 시간(초), 최대 30"),
        baud: z.number().int().min(300).max(2_000_000).default(115200).describe("통신 속도. NU40DK USB 시리얼은 값과 무관하게 동작 (기본 115200). 1200은 보드를 부트로더 모드로 바꾸므로 자동으로 115200으로 바꿈"),
      },
      annotations: { title: "시리얼 출력 읽기", readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ port, seconds, baud }) => {
      return withPort("serial_read", () => doSerial({ port, seconds, baud }));
    },
  );

  /* ---------------- serial_write ---------------- */
  server.registerTool(
    "serial_write",
    {
      title: "시리얼로 보내기",
      description: "보드에 USB 시리얼로 글자를 보내고(줄바꿈 포함) 잠깐 동안 답을 읽어 보여줍니다 (Serial.read 확인용).",
      inputSchema: {
        text: z.string().min(1).max(500).describe("보낼 글자"),
        port: z.string().max(60).optional().describe("포트 (생략하면 자동)"),
        baud: z.number().int().min(300).max(2_000_000).default(115200).describe("통신 속도"),
        read_seconds: z.number().min(0.5).max(15).default(2).describe("보낸 뒤 답을 읽을 시간(초)"),
        line_ending: z.enum(["\n", "\r\n", "\r", ""]).default("\n").describe("끝에 붙일 줄바꿈"),
      },
      annotations: { title: "시리얼로 보내기", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ text: msg, port, baud, read_seconds, line_ending }) => {
      return withPort("serial_write", () => doSerial({ port, seconds: read_seconds + 1, baud, input: msg + line_ending }));
    },
  );

  /* ---------------- install_library ---------------- */
  server.registerTool(
    "install_library",
    {
      title: "라이브러리 설치 (허용 목록만)",
      description: "누코드가 NU40DK에서 확인한 허용 목록(nu40://libraries)에 있는 Arduino 라이브러리만 설치합니다. 목록에 없으면 설치하지 않고 대안을 알려줘요. 인터넷이 필요해요.",
      inputSchema: {
        name: z.string().min(1).max(80).describe("라이브러리 이름 (예: DHT sensor library)"),
        version: z.string().max(20).optional().describe("버전 (생략하면 허용 목록의 권장 버전)"),
      },
      annotations: { title: "라이브러리 설치", ...NEEDS_CONFIRM },
    },
    async ({ name, version }, extra) => {
      const say = progress(extra);
      const allow = safeLibraries();
      if (!allow.length) return fail("⛔ 허용 라이브러리 목록(knowledge/libraries.json)이 아직 없어요. 강사에게 알려 주세요.");
      const key = name.trim().toLowerCase();
      const lib = allow.find((l) => l.name.toLowerCase() === key);
      if (!lib) {
        const toks = key.split(/[^a-z0-9가-힣]+/).filter((t) => t.length >= 2);
        const sugg = allow
          .map((l) => ({ l, s: toks.filter((t) => `${l.name} ${l.purpose} ${l.include ?? ""}`.toLowerCase().includes(t)).length }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, 5)
          .map((x) => `- ${x.l.name}: ${x.l.purpose}`);
        return fail(
          `⛔ '${name}'은(는) 허용 목록에 없어서 설치하지 않았어요. (NU40DK에서 확인되지 않은 라이브러리는 컴파일이 안 될 수 있어요)\n` +
            (sugg.length ? `비슷한 허용 라이브러리:\n${sugg.join("\n")}` : `허용 목록: ${allow.map((l) => l.name).join(", ")}`),
        );
      }
      if ((lib as LibraryInfo & { bundled?: boolean }).bundled) {
        return text(
          `✅ ${lib.name}은(는) 보드 패키지(nucode:nrf52)에 이미 들어 있어서 설치할 필요가 없어요.\n- 용도: ${lib.purpose}${lib.include ? `\n- 코드에 추가: \`#include <${lib.include}>\`` : ""}\n- ⚠️ 라이브러리 관리자에서 같은 이름을 따로 설치하지 마세요 (충돌 날 수 있어요).`,
        );
      }
      const ver = version?.trim() || lib.version;
      const spec = ver ? `${lib.name}@${ver}` : lib.name;
      await say(`라이브러리 설치 중: ${spec}`);
      const r = await runCli(["lib", "install", spec], { timeoutMs: 300_000 });
      const log = `${r.stdout}\n${r.stderr}`;
      if (r.code !== 0) {
        const offline = /no such host|dial tcp|timeout|network|connection/i.test(log);
        return fail(`⛔ 설치 실패: ${spec}\n${offline ? "→ 인터넷 연결을 확인하세요 (학교망이 막혀 있으면 강사에게 오프라인 설치 묶음을 받으세요).\n" : ""}\`\`\`text\n${clip(log.trim(), 800)}\n\`\`\``);
      }
      const already = /already installed/i.test(log);
      return text(
        `✅ ${already ? "이미 설치돼 있어요" : "설치했어요"}: ${spec}\n- 용도: ${lib.purpose}${lib.include ? `\n- 코드에 추가: \`#include <${lib.include}>\`` : ""}${lib.notes ? `\n- 참고: ${lib.notes}` : ""}${lib.verified_compile ? "" : "\n- ⚠️ NU40DK 컴파일 확인 전이에요. compile로 꼭 확인하세요."}`,
      );
    },
  );
}

/* ================================================================== */
/* 도우미                                                              */
/* ================================================================== */

function safeLibraries(): LibraryInfo[] {
  try {
    return libraries() ?? [];
  } catch {
    return [];
  }
}

function copyExample(ex: ExampleInfo, ref: SketchRef, overwrite: boolean) {
  if (fs.existsSync(ref.dir) && fs.readdirSync(ref.dir).length && !overwrite) {
    return fail(`⚠️ '${ref.name}' 폴더가 이미 있어요. 다른 name을 쓰거나 overwrite=true로 다시 실행하세요.`);
  }
  ensureDir(ref.dir);
  // 덮어쓰기: 예전 코드 파일은 모두 .bak으로 (남아 있으면 예제와 함께 컴파일되어 'setup 중복 정의' 오류)
  const moved: string[] = [];
  for (const old of codeFiles(ref.dir)) {
    try {
      fs.renameSync(old, old + ".bak");
      moved.push(path.relative(ref.dir, old));
    } catch {
      /* 다른 프로그램이 파일을 잡고 있으면 그대로 둔다 */
    }
  }
  const copied: string[] = [];
  for (const f of fs.readdirSync(ex.dir)) {
    const src = path.join(ex.dir, f);
    if (!fs.statSync(src).isFile()) continue;
    const ext = path.extname(f).toLowerCase();
    if (![...CODE_EXT, ".md", ".txt"].includes(ext)) continue;
    const destName = f === `${ex.name}.ino` ? `${ref.name}.ino` : f;
    const dest = path.join(ref.dir, destName);
    if (!isInside(ref.dir, dest)) continue;
    if (fs.existsSync(dest) && !CODE_EXT.includes(ext)) fs.copyFileSync(dest, dest + ".bak");
    fs.copyFileSync(src, dest);
    copied.push(destName);
  }
  writeSketchYaml(ref.dir);
  const v = `컴파일 ${ex.verified.compile ? "✅" : "⚠️ 미확인"} · 실보드 ${ex.verified.hardware ? "✅" : "⚠️ 미확인"}`;
  return text(
    `✅ 예제 '${ex.name}'(${ex.title})를 **${ref.name}** 스케치로 복사했어요.\n- 파일: ${copied.join(", ")}${moved.length ? `\n- 예전 코드 ${moved.length}개는 .bak으로 보관했어요: ${moved.slice(0, 5).join(", ")}` : ""}\n- 검증: ${v}${ex.libraries.length ? `\n- 필요한 라이브러리: ${ex.libraries.join(", ")} (없으면 install_library)` : ""}\n\n다음: read_sketch로 코드 보기 → check_wiring → compile → upload`,
  );
}

async function doSerial(opts: { port?: string; seconds: number; baud: number; input?: string }) {
  let port = opts.port;
  const notes: string[] = [];
  // 1200 bps로 열었다 닫으면 NU40DK가 업로드 대기(부트로더) 모드로 바뀐다 (실보드 확인 2026-12-09).
  // USB 시리얼은 속도와 관계없이 동작하므로 115200으로 바꿔 읽는다.
  if (opts.baud === 1200) {
    opts = { ...opts, baud: 115200 };
    notes.push("⚠️ 1200 bps로 포트를 열면 보드가 업로드 대기(부트로더) 모드로 바뀌어 프로그램이 멈춰요. 115200으로 바꿔서 읽었어요. (NU40DK의 USB 시리얼은 속도와 관계없이 동작해요)");
  }
  if (!port) {
    let { ports } = await listPorts();
    let nu = ports.filter((p) => p.likelyNu40);
    if (!nu.length) {
      // 업로드 직후 포트가 다시 잡히는 중일 수 있음
      const w = await waitForNu40Port({ timeoutMs: 6000 });
      if (w) nu = [w];
      else ports = (await listPorts()).ports;
    }
    if (nu.length > 1) {
      const app = nu.filter((p) => p.mode === "app");
      if (app.length === 1) nu = app;
      else return fail(`⚠️ NU40DK로 보이는 포트가 여러 개예요. port를 지정해 주세요.\n${mdTable(["포트", "USB ID", "추정", "상태"], nu.map(portRow))}`);
    }
    if (!nu.length) return fail("⛔ NU40DK 포트를 찾지 못했어요. USB 케이블을 확인하고 list_boards로 포트를 확인하세요.");
    port = nu[0].address;
    if (nu[0].mode === "bootloader") notes.push("⚠️ 보드가 부트로더(업로드 대기) 모드라 프로그램 출력이 없어요. RESET을 한 번 누르거나 upload를 먼저 하세요.");
  }
  let r = await serialMonitor({ port, baud: opts.baud, seconds: opts.seconds, input: opts.input });
  if (r.busy) {
    return fail(
      `⛔ ${port} 포트를 다른 프로그램이 쓰고 있어요.\n→ **Arduino IDE의 시리얼 모니터/플로터를 닫고** 다시 실행하세요.\n\`\`\`text\n${clip(r.result.stderr.trim(), 300)}\n\`\`\``,
    );
  }
  if (r.missing) {
    const w = (await findSameBoard({}, 6000)).port;
    if (w && w.address !== port) {
      notes.push(`🔁 포트가 ${port} → ${w.address}로 바뀌어서 다시 읽었어요.`);
      port = w.address;
      r = await serialMonitor({ port, baud: opts.baud, seconds: opts.seconds, input: opts.input });
    }
  }
  const lines = r.output.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const last = lines.slice(-60);
  const head = `📟 ${port} · ${opts.baud} bps · ${opts.seconds}초${opts.input !== undefined ? ` · 보낸 글자: \`${opts.input.replace(/\r?\n$/, "")}\`` : ""}`;
  if (r.error && !r.output.trim()) {
    return fail([head, ...notes, `⛔ 시리얼 포트를 열지 못했어요.`, "```text", clip(r.error, 500), "```", "→ USB 케이블을 확인하고 list_boards로 포트를 다시 보세요."].join("\n"));
  }
  if (!last.join("").trim()) {
    return text(
      [
        head,
        ...notes,
        "⚠️ 받은 글자가 없어요. 확인할 것:",
        `1. 코드 맨 위에 \`${TINYUSB_INCLUDE}\`가 있고, setup()에 \`Serial.begin(115200);\`이 있나요?`,
        "2. loop()에서 Serial.println으로 실제로 출력하나요? (setup()에서 한 번만 출력하면 이미 지나갔을 수 있어요 → RESET 한 번 누르고 다시 읽기)",
        "3. 보드 LED가 천천히 숨 쉬듯 깜빡이면 업로드 대기(부트로더) 모드예요 → RESET을 한 번 누르거나 upload를 다시 하세요.",
        "4. 업로드 직후라면 몇 초 뒤 다시 serial_read 해 보세요. (속도 baud는 상관없어요: NU40DK의 USB 시리얼은 어떤 값이든 동작)",
      ].join("\n"),
    );
  }
  const shown = clip(last.join("\n"), 4000);
  return text([head, ...notes, `받은 줄: ${lines.length}줄${lines.length > 60 ? " (마지막 60줄)" : ""}`, "```text", shown, "```"].join("\n"));
}

// 테스트·다른 도구에서 재사용
export { TEMPLATES as SKETCH_TEMPLATES, sketchRef, sketchCode, explain as explainCompileError, troubleshootingHints };
