/**
 * 핀맵·배선도 시각화 도구
 *  - render_pinout : 보드 핀맵 그림 (강조/필터)
 *  - render_wiring : 센서·모듈 배선도 + 배선 순서 표 + 경고
 * 결과는 학생 프로젝트 폴더에 HTML(+SVG, PNG)로 저장하고, PNG는 대화창에 바로 보이도록 이미지로도 돌려준다.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { pinmap, resolvePin, sensorById } from "../../core/knowledge.js";
import { ensureDir, isInside, projectsDir, safeSketchName } from "../../core/paths.js";
import { fail, LOCAL_WRITE, mdTable } from "../../core/util.js";
import type { BoardPin, PinmapFile, ToolTextResult, WiringPlan } from "../../core/types.js";
import { FILTERS, FUNC_KO, STATUS_KO, friendlyName, pinPositions, renderPinoutSvg, type FilterKey } from "../../render/board.js";
import { findUnknownRefs, renderWiring, STATIC_NOTE, type ModuleProfile } from "../../render/wiring.js";
import { pinoutHtml, wiringHtml } from "../../render/html.js";
import { svgToPng } from "../../render/png.js";
import { marksForPins, renderOfficialSvg, type OfficialMark } from "../../render/official.js";

const PNG_MAX_WIDTH = 1600;
const FILTER_KEYS = FILTERS.map((f) => f.key) as [FilterKey, ...FilterKey[]];
const PIN_EXAMPLES = "예: 42, D42, A0, P1.10, SDA, 3V3, GND, VBUS (Qwiic 커넥터는 QWIIC_SDA, QWIIC_SCL, QWIIC_3V3, QWIIC_GND)";

/* ------------------------------------------------------------------ */
/* 파일 저장 / 브라우저                                                */
/* ------------------------------------------------------------------ */

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 저장 폴더: <프로젝트>/<sketch>/diagrams/ 또는 <프로젝트>/_diagrams/ */
function outputTarget(kind: "pinout" | "wiring", sketch?: string): { dir: string; base: string; note?: string } {
  const root = projectsDir();
  let dir: string;
  let base: string;
  let note: string | undefined;
  if (sketch && sketch.trim()) {
    const name = safeSketchName(sketch);
    const sk = path.join(root, name);
    if (fs.existsSync(sk) && fs.statSync(sk).isDirectory()) {
      dir = path.join(sk, "diagrams");
      base = kind;
    } else {
      dir = path.join(root, "_diagrams", name);
      base = kind;
      note = `스케치 폴더 '${name}'가 아직 없어서 _diagrams/${name} 에 저장했어요.`;
    }
  } else {
    dir = path.join(root, "_diagrams");
    base = `${kind}-${stamp()}`;
  }
  if (!isInside(root, dir)) throw new Error("저장 위치가 프로젝트 폴더 밖이라 저장하지 않았어요.");
  return { dir, base, note };
}

interface Saved {
  html: string;
  svg: string;
  png: string | null;
  pngData: Buffer | null;
  /** 공식 보드 그림(표시 포함) PNG */
  boardPng: string | null;
  boardPngData: Buffer | null;
  note?: string;
}

async function saveOutputs(kind: "pinout" | "wiring", sketch: string | undefined, html: string, svg: string, boardSvg?: string): Promise<Saved> {
  const t = outputTarget(kind, sketch);
  ensureDir(t.dir);
  const htmlPath = path.join(t.dir, `${t.base}.html`);
  const svgPath = path.join(t.dir, `${t.base}.svg`);
  fs.writeFileSync(htmlPath, html, "utf8");
  fs.writeFileSync(svgPath, svg, "utf8");
  const pngData = await svgToPng(svg, { maxWidth: PNG_MAX_WIDTH });
  let pngPath: string | null = null;
  if (pngData) {
    pngPath = path.join(t.dir, `${t.base}.png`);
    fs.writeFileSync(pngPath, pngData);
  }
  let boardPng: string | null = null;
  let boardPngData: Buffer | null = null;
  if (boardSvg) {
    fs.writeFileSync(path.join(t.dir, `${t.base}-board.svg`), boardSvg, "utf8");
    boardPngData = await svgToPng(boardSvg, { maxWidth: PNG_MAX_WIDTH });
    if (boardPngData) {
      boardPng = path.join(t.dir, `${t.base}-board.png`);
      fs.writeFileSync(boardPng, boardPngData);
    }
  }
  return { html: htmlPath, svg: svgPath, png: pngPath, pngData, boardPng, boardPngData, note: t.note };
}

/** 기본 브라우저로 열기 (셸 없이). NU40_NO_BROWSER=1 이면 열지 않음 */
function openInBrowser(file: string, want: boolean | undefined): boolean {
  if (want === false || process.env.NU40_NO_BROWSER === "1") return false;
  const [cmd, args]: [string, string[]] =
    process.platform === "win32" ? ["explorer.exe", [file]] : process.platform === "darwin" ? ["open", [file]] : ["xdg-open", [file]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore", shell: false, windowsHide: true });
    child.on("error", (e) => console.error("[nu40] 브라우저 열기 실패:", e.message));
    child.unref();
    return true;
  } catch (e: any) {
    console.error("[nu40] 브라우저 열기 실패:", e?.message ?? e);
    return false;
  }
}

/** 텍스트 + 이미지들 (순서대로 대화창에 보인다) */
function result(textBody: string, images: (Buffer | null)[]): ToolTextResult {
  const content: ToolTextResult["content"] = [{ type: "text", text: textBody }];
  for (const img of images) if (img) content.push({ type: "image", data: img.toString("base64"), mimeType: "image/png" });
  return { content };
}

function filesText(saved: Saved, opened: boolean, mainLabel = "이미지(PNG)"): string {
  const lines = [`- 그림(HTML, ${opened ? "브라우저에서 열었어요" : "더블클릭하면 열려요"}): ${saved.html}`];
  if (saved.boardPng) lines.push(`- 공식 보드 그림(PNG): ${saved.boardPng}`);
  if (saved.png) lines.push(`- ${mainLabel}: ${saved.png}`);
  else lines.push(`- 이미지(PNG): 만들 수 없음 (@resvg/resvg-js 미설치) — SVG: ${saved.svg}`);
  if (saved.note) lines.push(`- ${saved.note}`);
  return lines.join("\n");
}

/** 알 수 없는 핀 이름에 비슷한 후보 제안 */
function similarPins(pm: PinmapFile, ref: string | number): string[] {
  const r = String(ref).trim().toUpperCase().replace(/^QWIIC[\s_:.\-]*/, "");
  if (!r) return [];
  const out = new Set<string>();
  for (const p of pm.pins) {
    const names = [p.name, ...(p.aliases ?? [])];
    if (names.some((n) => n.toUpperCase().includes(r) || (r.length >= 3 && r.includes(n.toUpperCase())))) out.add(p.arduino_pin !== null ? `${p.arduino_pin}(${p.name})` : p.name);
    if (out.size >= 4) break;
  }
  return [...out];
}

/**
 * 공식 그림 옆 이름표용 짧은 모듈 이름.
 * 모델명(영문+숫자, 예: HC-SR04, DHT11, SSD1306)이 보이면 그것만, 없으면 긴 괄호 설명을 뺀다.
 * 'OLED (I2C)'처럼 통신 방식·전압만 있으면 그대로 둔다.
 */
export function shortModule(label: string): string {
  const iface = /^(I2C|I²C|SPI|UART|PWM|ADC|\d+(\.\d+)?V)$/i;
  for (const t of label.match(/[A-Za-z][A-Za-z0-9\-]*\d[A-Za-z0-9\-]*/g) ?? []) if (t.length >= 3 && !iface.test(t)) return t;
  const base = label.replace(/\s*\([^()]*\)\s*$/, "").trim();
  return label.length > 10 && base.length >= 2 ? base : label;
}

/** 배선 순서 → 공식 그림 표시. 같은 핀에 선이 여러 개면 번호·이름을 묶는다 */
function wiringMarks(steps: { step: number; moduleLabel: string; modulePin: string; color: string; spot?: { kind: string; index: number } }[]): OfficialMark[] {
  const groups = new Map<string, OfficialMark & { nums: number[]; names: string[] }>();
  for (const s of steps) {
    if (!s.spot || !["left", "right", "qwiic", "swd"].includes(s.spot.kind)) continue;
    const key = `${s.spot.kind}:${s.spot.index}`;
    const g = groups.get(key) ?? { kind: s.spot.kind as OfficialMark["kind"], index: s.spot.index, color: s.color, nums: [], names: [] };
    g.nums.push(s.step);
    g.names.push(`${shortModule(s.moduleLabel)} · ${s.modulePin}`);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => {
    // 같은 핀(예: 3V3)에 여러 모듈 → 'SSD1306, DHT11, 조도 센서 (VCC/+)'
    const mods = [...new Set(g.names.map((n) => n.split(" · ")[0]))];
    const pins = [...new Set(g.names.map((n) => n.split(" · ").pop()))];
    const label = g.names.length > 1 ? `${mods.join(", ")} (${pins.join("/")})` : g.names[0];
    return { kind: g.kind, index: g.index, color: g.color, badge: g.nums.join("·"), label };
  });
}

/* ------------------------------------------------------------------ */
/* 스키마                                                              */
/* ------------------------------------------------------------------ */

const boardPinRef = z
  .union([z.number().int().min(0).max(99), z.string().min(1).max(24)])
  .describe(`보드 핀. Arduino 번호(숫자) 또는 이름. ${PIN_EXAMPLES}`);

const moduleSchema = z.object({
  id: z.string().min(1).max(40).describe("모듈 고유 ID (예: dht11, oled)"),
  label: z.string().min(1).max(40).describe("그림에 보일 이름 (예: DHT11 온습도 센서)"),
  pins: z.array(z.string().min(1).max(16)).min(1).max(24).describe("모듈에 인쇄된 핀 이름을 실제 순서대로 (예: [\"VCC\",\"DATA\",\"GND\"])"),
  color: z.string().max(20).optional().describe("모듈 상자 색 (#rrggbb 또는 red/파랑 등, 생략 가능)"),
  sensor: z.string().max(40).optional().describe("센서 카탈로그 id (sensor_guide가 준 JSON 그대로). 있으면 핀 역할·I2C 주소를 카탈로그에서 가져와 검사해요"),
  roles: z
    .record(z.string().max(16), z.string().max(16))
    .optional()
    .describe("모듈 핀 → 역할 (vcc, gnd, sda, scl, signal, analog, other, nc). 'G'처럼 이름만으로 헷갈리는 핀은 역할을 적어 주세요 (sensor_guide JSON에 들어 있음)"),
  i2c_address: z
    .string()
    .regex(/^0x[0-9a-fA-F]{1,2}$/)
    .optional()
    .describe("실제로 설정한 I2C 주소 (예: NU-IMU의 SB1을 납땜해 '0x6B'). 주소 선택선 없이 납땜으로 바꿨을 때만"),
});

/** 카탈로그 센서 → 배선 검사용 정보 */
function moduleProfile(m: { id: string; sensor?: string }): ModuleProfile | undefined {
  const e = (m.sensor && sensorById(m.sensor)) || sensorById(m.id);
  if (!e) return undefined;
  return {
    roles: Object.fromEntries((e.module_pins ?? []).map((p) => [p.name, p.role])),
    i2cAddresses: e.i2c_addresses,
    addressSelect: e.i2c_address_select,
    qwiicPowerPin: e.qwiic_power_pin,
  };
}

const connectionSchema = z.object({
  module: z.string().min(1).max(40).describe("modules[].id"),
  module_pin: z.string().min(1).max(16).describe("모듈 핀 이름 (modules[].pins 중 하나)"),
  board_pin: boardPinRef,
  color: z.string().max(20).optional().describe("선 색 (생략하면 전원=빨강, GND=검정, SDA=파랑, SCL=노랑, 나머지 자동)"),
  note: z.string().max(80).optional().describe("짧은 메모 (예: 10kΩ 풀업 필요)"),
});

const sketchArg = z.string().max(60).optional().describe("스케치 이름. 주면 그 스케치 폴더의 diagrams/ 에 저장 (없으면 _diagrams/)");
const openArg = z.boolean().optional().describe("기본 브라우저로 열기 (기본 true)");

/* ------------------------------------------------------------------ */
/* 등록                                                                */
/* ------------------------------------------------------------------ */

export function registerVisualTools(server: McpServer): void {
  server.registerTool(
    "render_pinout",
    {
      title: "NU40DK 핀맵 그림",
      description: [
        "NU40DK 보드 핀맵을 그림(HTML+PNG)으로 만들어 학생에게 보여줍니다. 실제 보드 모양(USB-C 위쪽, 왼쪽·오른쪽 31핀 헤더, Qwiic, LED·버튼)에",
        "핀마다 칩 이름·코드 번호·기능(색)·사용 금지 표시를 붙입니다.",
        "언제 호출: 학생이 '핀맵 보여줘', '어느 핀에 꽂아?', '아날로그 핀이 어디야?'처럼 핀 위치를 물을 때, 또는 코드에서 쓸 핀을 정한 뒤 위치를 보여줄 때.",
        "highlight에 쓸 핀(예: [42, \"A0\", \"SDA\"])을 넣으면 노란색으로 강조하고, filter로 종류(analog, i2c …)만 진하게 보여줄 수 있습니다.",
        "기본으로 그림 2장을 돌려줍니다: ① NUCODE 공식 보드 그림(실제 보드와 같은 모습)에 코드 번호·강조 표시 ② 기능별 색·사용 금지 표시가 있는 자세한 핀맵.",
        "핀 배열·핀 위치를 설명할 때는 ① 공식 보드 그림을 기준으로 말하세요.",
        "결과 PNG가 대화창에 표시되니 그림을 보며 학생 눈높이로 설명하세요. 센서 배선은 render_wiring을 쓰세요.",
      ].join(" "),
      inputSchema: {
        highlight: z.array(z.union([z.string().min(1).max(24), z.number().int()])).max(48).optional().describe(`강조할 핀 목록. ${PIN_EXAMPLES}`),
        filter: z.enum(FILTER_KEYS).optional().describe("이 종류의 핀만 진하게: all, digital, analog, i2c, spi, uart, power, onboard(온보드 LED·버튼), reserved(사용 금지)"),
        title: z.string().max(80).optional().describe("그림 제목 (기본: 'NU40DK 핀맵')"),
        view: z
          .enum(["both", "official", "detailed"])
          .optional()
          .describe("보여 줄 그림: both(기본, 공식 보드 그림 + 자세한 핀맵), official(NUCODE 공식 보드 그림만), detailed(자세한 핀맵만)"),
        sketch: sketchArg,
        open_browser: openArg,
      },
      annotations: { title: "NU40DK 핀맵 그림", ...LOCAL_WRITE },
    },
    async (args) => {
      try {
        const pm = pinmap();
        const unknown: (string | number)[] = [];
        const hl: BoardPin[] = [];
        for (const ref of args.highlight ?? []) {
          const p = resolvePin(ref);
          if (!p) unknown.push(ref);
          else if (!hl.some((x) => x.name === p.name)) hl.push(p);
        }
        const title = args.title?.trim() || `${pm.board || "NU40DK"} 핀맵`;
        const names = hl.map((p) => p.name);
        const staticSvg = renderPinoutSvg(pm, { title, highlight: names, filter: args.filter });
        const liveSvg = renderPinoutSvg(pm, { title, highlight: names, filter: args.filter, interactive: true });
        const view = args.view ?? "both";
        const official = view === "detailed" ? null : renderOfficialSvg(pm, { title: `${title} (공식 보드 그림)`, marks: marksForPins(pm, hl), filter: args.filter });
        const html = pinoutHtml({ title, svg: liveSvg.svg, pm, highlight: hl, filter: args.filter, officialSvg: official?.svg });
        const saved = await saveOutputs("pinout", args.sketch, html, staticSvg.svg, official?.svg);
        const opened = openInBrowser(saved.html, args.open_browser);

        const images = view === "official" && saved.boardPngData ? [saved.boardPngData] : [saved.boardPngData, saved.pngData];
        const parts = [
          `핀맵 그림을 만들었어요.`,
          filesText(saved, opened, "자세한 핀맵(PNG)"),
          "",
          saved.boardPngData
            ? view === "official"
              ? "그림: NUCODE 공식 보드 그림 — 실제 보드와 같은 모습이에요. 검은 칸 = 코드 번호, 초록 칸 = 아날로그 이름, 빨간 표시 = 쓰지 마세요."
              : "그림 ① NUCODE 공식 보드 그림(실제 보드와 같은 모습, 검은 칸 = 코드 번호) ② 자세한 핀맵(기능별 색, 사용 금지 표시). 핀 위치는 ①을 기준으로 설명하세요."
            : "공식 보드 그림을 만들지 못해 자세한 핀맵만 보여 줘요 (knowledge/board/pinout.png 또는 PNG 변환 확인).",
        ];
        if (hl.length) {
          parts.push(
            "",
            "**강조한 핀**",
            mdTable(
              ["코드 번호", "핀", "보드 위치", "기능", "상태·주의"],
              hl.map((p) => [
                p.arduino_pin,
                friendlyName(pm, p),
                pinPositions(pm, p)
                  .map((x) => x.text)
                  .join(" / "),
                p.functions.filter((f) => f !== "PWM").map((f) => FUNC_KO[f] ?? f).join(", "),
                `${STATUS_KO[p.status] ?? p.status}${p.restrictions ? ` — ${p.restrictions}` : ""}`,
              ]),
            ),
          );
        }
        if (args.filter && args.filter !== "all") parts.push("", `필터: ${FILTERS.find((f) => f.key === args.filter)?.label} 핀만 진하게 표시했어요.`);
        if (unknown.length) parts.push("", `알 수 없는 핀이라 강조하지 못했어요: ${unknown.join(", ")} (${PIN_EXAMPLES})`);
        parts.push(
          "",
          "학생에게: 보드를 USB-C가 위로 가게 놓고 공식 보드 그림과 같은 방향으로 맞춘 뒤, 회색 이름표(P0.xx)와 검은 칸(코드 번호)으로 핀을 찾으라고 안내하세요.",
          "주의: 공식 그림의 LED0~LED3은 코드의 PIN_LED1~PIN_LED4(13~16번)예요.",
        );
        return result(parts.join("\n"), images);
      } catch (e: any) {
        return fail(`핀맵 그림을 만들지 못했어요: ${e?.message ?? e}`);
      }
    },
  );

  server.registerTool(
    "render_wiring",
    {
      title: "센서 배선도 그림",
      description: [
        "센서·모듈을 NU40DK에 연결하는 배선도를 그림(HTML+PNG)으로 만듭니다. 보드 가운데, 모듈은 연결할 헤더 쪽에, 색깔 선(전원=빨강, GND=검정)과",
        "번호(연결 순서)를 그리고, 아래에 '배선 순서' 표(모듈 핀 → 보드 핀 이름, Arduino 번호, '오른쪽 헤더 위에서 24번째' 같은 위치)와",
        "경고(사용 금지 핀, 온보드 LED·버튼 핀, 아날로그가 안 되는 핀, 5V를 GPIO에, 같은 핀 중복, SDA/SCL 뒤바뀜 등)를 붙입니다.",
        "센서 배선을 안내할 때는 글로만 설명하지 말고 반드시 이 도구로 그림을 보여주세요 (sensor_guide로 핀을 정한 뒤 호출).",
        "board_pin은 Arduino 번호 또는 이름(\"3V3\",\"GND\",\"A0\",\"SDA\",\"P1.10\"). Qwiic 케이블로 꽂는 모듈은 \"QWIIC_SDA\" 처럼 씁니다.",
        "GND는 모듈마다 가까운 빈 GND 핀을 자동으로 골라 그립니다. 경고가 있으면 학생에게 먼저 설명하고 배선을 고치세요.",
        "그림 2장을 돌려줍니다: ① 배선도 ② NUCODE 공식 보드 그림에 꽂을 핀(테두리)과 연결 번호를 표시한 그림 — 실제 보드에서 핀을 찾을 때는 ②를 보여 주세요.",
      ].join(" "),
      inputSchema: {
        title: z.string().min(1).max(80).describe("배선도 제목 (예: 'DHT11 온습도 + OLED')"),
        modules: z.array(moduleSchema).min(1).max(12),
        connections: z.array(connectionSchema).min(1).max(64),
        notes: z.array(z.string().max(200)).max(10).optional().describe("그림 아래 메모 (예: 'DHT11은 2초에 한 번 읽기')"),
        board_image: z.boolean().optional().describe("NUCODE 공식 보드 그림에 꽂을 위치를 표시한 그림도 함께 보여주기 (기본 true)"),
        sketch: sketchArg,
        open_browser: openArg,
      },
      annotations: { title: "센서 배선도 그림", ...LOCAL_WRITE },
    },
    async (args) => {
      try {
        const pm = pinmap();
        const plan: WiringPlan = { title: args.title, modules: args.modules, connections: args.connections, notes: args.notes };
        const unknown = findUnknownRefs(plan, pm, resolvePin);
        if (unknown.length) {
          const lines = unknown.map((u) => {
            const sim = similarPins(pm, u.board_pin);
            return `- ${u.module}.${u.module_pin} → "${u.board_pin}"${sim.length ? ` (비슷한 핀: ${sim.join(", ")})` : ""}`;
          });
          return fail([`보드 핀 이름을 찾을 수 없어 배선도를 만들지 않았어요:`, ...lines, "", `쓸 수 있는 표기: ${PIN_EXAMPLES}`, "핀 목록은 get_pin_info / find_pins 또는 render_pinout으로 확인하세요."].join("\n"));
        }
        const r = renderWiring(plan, pm, resolvePin, moduleProfile);
        const official =
          args.board_image === false
            ? null
            : renderOfficialSvg(pm, {
                title: `${plan.title} — 실제 보드에서 꽂을 위치`,
                subtitle: "USB-C를 위로 · 테두리 친 핀에 같은 번호의 선을 꽂으세요 · 검은 칸 = 코드 번호 · 빨간 표시 = 쓰지 마세요",
                marks: wiringMarks(r.steps),
              });
        const html = wiringHtml({ title: plan.title, svg: r.diagramSvg, pm, steps: r.steps, warnings: r.warnings, notes: plan.notes, officialSvg: official?.svg });
        const saved = await saveOutputs("wiring", args.sketch, html, r.fullSvg, official?.svg);
        const opened = openInBrowser(saved.html, args.open_browser);

        const icon = { error: "⛔", warn: "⚠️", info: "ℹ️" } as const;
        const errors = r.warnings.filter((w) => w.level === "error").length;
        const parts = [
          `배선도를 만들었어요${errors ? ` — ⛔ 꼭 고쳐야 할 문제 ${errors}개` : ""}.`,
          filesText(saved, opened, "배선도(PNG)"),
          ...(saved.boardPngData ? ["", "그림 ① 배선도 ② NUCODE 공식 보드 그림에 꽂을 핀과 연결 번호 표시 — 학생이 실제 보드에서 핀을 찾을 때는 ②를 보게 하세요."] : []),
          "",
          "**배선 순서** (USB를 뽑고 번호 순서대로)",
          mdTable(
            ["번호", "모듈 핀", "→ 보드 핀", "Arduino 번호", "헤더 위치", "선 색"],
            r.steps.map((s) => [s.step, `${s.moduleLabel} ${s.modulePin}`, s.boardLabel, s.arduino, s.position, s.colorName]),
          ),
        ];
        if (r.warnings.length) {
          parts.push("", "**확인할 점**", ...r.warnings.map((w) => `- ${icon[w.level]} ${w.text}`));
        }
        if (r.i2c.length) parts.push("", `**I2C 주소** (코드에서 이 주소로 여세요): ${r.i2c.map((d) => `${d.label} ${d.address ?? "?"}${d.onboard ? "" : ` — ${d.how}`}`).join(" · ")}`);
        parts.push("", `ℹ️ ${STATIC_NOTE}.`);
        parts.push(
          "",
          errors
            ? "학생에게 그림을 보여 주기 전에 ⛔ 문제를 먼저 설명하고, 배선을 고쳐 render_wiring을 다시 호출하세요."
            : "학생에게 그림을 보여 주고 번호 순서대로 연결하게 하세요. 다 연결하면 사진으로 확인하거나 표를 함께 점검하세요.\n빵판(브레드보드)을 쓰면 nu40://docs/connect/breadboard.md 요령도 함께 알려 주세요: 같은 번호 줄의 5칸 = 한 선, 부품 두 다리는 다른 줄, 전원은 레일로 나누기.",
        );
        return result(parts.join("\n"), [saved.pngData, saved.boardPngData]);
      } catch (e: any) {
        return fail(`배선도를 만들지 못했어요: ${e?.message ?? e}`);
      }
    },
  );
}
