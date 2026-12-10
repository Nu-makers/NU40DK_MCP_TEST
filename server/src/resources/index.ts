/**
 * nu40:// 리소스 (AI가 읽는 보드 지식)
 *
 * 모든 리소스는 요청마다 디스크에서 다시 읽는다 → 지식 파일을 고쳐도 서버 재시작 불필요.
 * 템플릿 리소스는 list(목록)와 complete(자동 완성) 콜백을 함께 제공한다.
 */
import fs from "node:fs";
import path from "node:path";
import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { discrepancies, exampleByName, examples, libraries, listDocs, manifest, pinmap, readDoc, sensorById, sensors } from "../core/knowledge.js";
import type { SensorEntry } from "../core/types.js";
import { json, mdTable } from "../core/util.js";
import { pinPositionShort } from "../core/allocator.js";
import { generatedPinTable, quickFacts } from "../tools/board/knowledge-tools.js";
import { officialImageBase64 } from "../render/official.js";
import { sourceText, verificationText } from "../tools/sensor/index.js";

const MD = "text/markdown";
const JSON_MIME = "application/json";

type Contents = { uri: string; mimeType: string; text: string };
const md = (uri: URL | string, t: string): { contents: Contents[] } => ({ contents: [{ uri: String(uri), mimeType: MD, text: t }] });

function safe<T>(f: () => T, fallback: T): T {
  try {
    return f();
  } catch {
    return fallback;
  }
}

/** URI 변수 → 안전한 상대 경로 (.. / 절대경로 차단) */
function cleanVar(v: string | string[] | undefined): string | undefined {
  if (v === undefined) return undefined;
  const raw = Array.isArray(v) ? v.join("/") : v;
  let s: string;
  try {
    s = decodeURIComponent(raw);
  } catch {
    s = raw;
  }
  s = s.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!s || s.split("/").some((seg) => seg === ".." || seg === ".") || /^[a-z]:/i.test(s)) return undefined;
  return s;
}

function readOr(id: string, fallback: string): string {
  return safe(() => readDoc(id), undefined) ?? fallback;
}

/** 특정 폴더(knowledge 기준)의 .md 이름 목록 (확장 폴더 포함, 하위 폴더는 a/b 형식) */
function mdNames(folder: string): string[] {
  const prefix = folder.replace(/\/?$/, "/");
  return safe(
    () =>
      [...new Set(listDocs().filter((d) => d.id.startsWith(prefix)).map((d) => d.id.slice(prefix.length).replace(/\.md$/, "")))].sort(),
    [] as string[],
  );
}

function docTitle(id: string): string {
  return safe(() => listDocs().find((d) => d.id === id)?.title, undefined) ?? id;
}

const filterStart = (all: string[], v: string) => {
  const q = (v ?? "").toLowerCase();
  return all.filter((x) => x.toLowerCase().includes(q)).slice(0, 50);
};

function notFound(kind: string, name: string, available: string[], uriPrefix: string): string {
  return [`# ${kind} '${name}'을(를) 찾지 못했어요`, available.length ? `사용 가능한 항목:\n${available.slice(0, 40).map((a) => `- \`${uriPrefix}${a}\``).join("\n")}` : "아직 등록된 항목이 없습니다."].join("\n\n");
}

/* ---------------- 센서 JSON → 읽기 쉬운 마크다운 ---------------- */

export function sensorMarkdown(e: SensorEntry): string {
  const v33: Record<string, string> = { yes: "✅ 3.3V 동작", maybe: "⚠️ 3.3V 동작 확인 필요", no: "⛔ 5V 필요" };
  const lines: string[] = [`# ${e.name}${e.name_en ? ` (${e.name_en})` : ""}`, `id \`${e.id}\` · 분류 ${e.category} · 인터페이스 ${(e.interface ?? []).join(", ")}${e.kits?.length ? ` · 키트 ${e.kits.join(", ")}` : ""}`];
  if (e.aliases?.length) lines.push(`다른 이름: ${e.aliases.join(", ")}`);
  lines.push(
    "## 전원",
    `- ${v33[e.works_at_3v3] ?? e.works_at_3v3} · 전원 범위 ${e.supply?.min_v ?? "?"}~${e.supply?.max_v ?? "?"}V · 추천 전원 핀 **${e.supply?.recommended ?? "3V3"}**`,
    e.needs_level_shift ? "- ⛔ 출력이 5V가 될 수 있음 → 분압/레벨 시프터 필요" : "- ✅ 레벨 시프터 불필요",
  );
  if (e.module_pins?.length) lines.push("## 모듈 핀", mdTable(["핀", "역할", "설명"], e.module_pins.map((p) => [p.name, p.role, p.description ?? ""])));
  if (e.default_wiring?.length)
    lines.push(
      "## NU40DK 기본 배선",
      mdTable(
        ["모듈 핀", "보드", "위치", "메모"],
        e.default_wiring.map((w) => {
          const p = safe(() => (typeof w.board === "number" ? pinmap().pins.find((x) => x.arduino_pin === w.board) : pinmap().pins.find((x) => x.name === w.board)), undefined);
          return [w.module_pin, typeof w.board === "number" && p ? `${p.analog ? `${p.analog} (=${w.board})` : w.board} ${p.name}` : String(w.board), p ? pinPositionShort(p) : "-", w.note ?? ""];
        }),
      ),
    );
  if (e.i2c_addresses?.length) lines.push(`I2C 주소: ${e.i2c_addresses.join(", ")}`);
  if (e.library) lines.push("## 라이브러리", `- \`${e.library.name}\`${e.library.version ? ` ${e.library.version}` : ""} · \`#include <${e.library.include}>\` · NU40DK 컴파일 ${e.library.verified_compile ? "✅" : "⚠️ 미확인"}${e.library.alternatives?.length ? `\n- 대안: ${e.library.alternatives.join(", ")}` : ""}`);
  if (e.example) lines.push(`## 예제\n\`nu40://examples/${e.example}\``);
  if (e.snippet) lines.push("## 코드 스니펫", "```cpp", e.snippet.trim(), "```");
  if (e.cautions?.length) lines.push("## 주의", e.cautions.map((c) => `- ⚠️ ${c}`).join("\n"));
  if (e.beginner_tip) lines.push(`## 초보 팁\n💡 ${e.beginner_tip}`);
  if (e.uno_conversion) lines.push(`## Uno 매뉴얼 변환\n${e.uno_conversion}`);
  if (e.ideas?.length) lines.push("## 응용 아이디어", e.ideas.map((i) => `- ${i}`).join("\n"));
  lines.push(`## 검증\n${verificationText(e)}`);
  if (e.boards?.length) lines.push(`지원 보드: ${e.boards.join(", ")}`);
  if (e.conflicts?.length) lines.push(`알려진 충돌: ${e.conflicts.join(" / ")}`);
  if (e.source?.length) lines.push(`출처: ${e.source.map(sourceText).join(", ")}`);
  lines.push("## 원본 JSON", "```json", json(e), "```");
  return lines.join("\n\n");
}

function sensorIndex(): string {
  const all = safe(() => sensors(), [] as SensorEntry[]).sort((a, b) => a.id.localeCompare(b.id));
  if (!all.length) return "# NU40DK 센서 목록\n\n아직 등록된 센서가 없습니다. 목록에 없는 센서도 sensor_guide 도구로 안내받을 수 있어요.";
  const v33: Record<string, string> = { yes: "✅", maybe: "⚠️", no: "⛔" };
  return [
    `# NU40DK 센서 목록 (${all.length}종)`,
    "각 센서 자세히: `nu40://sensors/{id}` · 연결 안내: sensor_guide 도구 · 목록에 없는 센서도 sensor_guide(module_pins=[...])로 안내 가능",
    mdTable(
      ["id", "이름", "분류", "인터페이스", "3.3V", "라이브러리", "검증(컴파일/실보드)"],
      all.map((e) => [`\`${e.id}\``, e.name, e.category, (e.interface ?? []).join(", "), v33[e.works_at_3v3] ?? e.works_at_3v3, e.library?.name ?? "-", `${e.verified?.compile ? "✅" : "—"}/${e.verified?.hardware ? "✅" : "—"}`]),
    ),
  ].join("\n\n");
}

function librariesMd(): string {
  const libs = safe(() => libraries(), []);
  if (!libs.length) return "# 검증 라이브러리 목록\n\n아직 knowledge/libraries.json이 없습니다. 보드 패키지에 포함된 Wire, SPI, bluefruit.h 등은 설치 없이 쓸 수 있어요.";
  return [
    "# 검증 라이브러리 목록 (설치 허용 목록)",
    "install_library 도구는 이 목록에 있는 라이브러리만 설치합니다.",
    mdTable(["이름 (설치 이름)", "버전", "용도", "#include", "NU40DK 컴파일", "메모"], libs.map((l) => [`\`${l.name}\``, l.version ?? "", l.purpose, l.include ? `<${l.include}>` : "", l.verified_compile ? "✅" : "⚠️", l.notes ?? ""])),
    "## 원본 JSON",
    "```json",
    json(libs),
    "```",
  ].join("\n\n");
}

function pinmapMd(): string {
  const doc = safe(() => readDoc("board/pinmap.md"), undefined);
  if (doc) return doc;
  const pm = pinmap();
  return [
    `# NU40DK 핀맵 (pinmap.json ${pm.version})`,
    "USB 커넥터를 위로 두고 본 기준입니다. 코드에는 'Arduino' 열의 번호(또는 A1 같은 아날로그 이름)를 씁니다.",
    "상태: ✅ 자유 사용 · ⚠️ 주의 · 💡 온보드 장치 연결 · ⛔ 사용 금지",
    "## 핵심 요약",
    quickFacts(),
    "## 전체 표",
    generatedPinTable(),
    ...(pm.discrepancies?.length ? ["## 확인 중인 항목", "근거·검증 날짜가 정리된 표: nu40://board/discrepancies", pm.discrepancies.map((d) => `- ${d}`).join("\n")] : []),
    `출처: ${(pm.sources ?? []).join(" / ")}`,
  ].join("\n\n");
}

function discrepanciesMd(): string {
  const d = discrepancies();
  const out = [`# 공식 문서와 실제가 다른 항목 (v${d.version})`, d.about, ""];
  for (const it of d.items) {
    const ev = it.evidence.map((e) => `${e.title}${e.section ? ` ${e.section}` : ""}`).join(" · ");
    out.push(
      `## ${it.topic} (${it.id})`,
      `- 공식 문서: ${it.official_says}`,
      `- **실제: ${it.actual}**`,
      `- 근거: ${ev}`,
      `- 검증: ${it.verified.method} (${it.verified.date}${it.verified.board ? `, ${it.verified.board}` : ", 실보드 아님"})`,
      `- 영향: ${it.affects.join(" / ")}`,
      ...(it.mcp_handling ? [`- MCP 처리: ${it.mcp_handling}`] : []),
      "",
    );
  }
  return out.join("\n");
}

function overviewMd(): string {
  const m = safe(() => manifest(), undefined);
  const doc = safe(() => readDoc("board/overview.md"), undefined);
  const facts = safe(() => quickFacts(), "");
  const head = m ? `> 지식 베이스 ${m.version}${m.updated ? ` (${m.updated})` : ""}` : "";
  if (doc) return [doc, "---", head, "## 핵심 숫자 (pinmap.json)", facts].filter(Boolean).join("\n\n");
  return ["# NU40DK 개요", head, "NUCODE NU40DK는 Nordic nRF52840(Bluetooth LE, USB) 칩을 쓰는 교육용 개발 보드입니다.", "## 핵심 숫자 (pinmap.json)", facts, "💡 자세한 문서가 준비되는 중입니다. search_docs 도구로 위키를 검색할 수 있어요."].filter(Boolean).join("\n\n");
}

function exampleMd(name: string): string | undefined {
  const ex = safe(() => exampleByName(name), undefined);
  if (!ex) return undefined;
  const code = safe(() => fs.readFileSync(ex.ino, "utf8"), "");
  let readme = "";
  for (const r of ["README.md", "readme.md"]) {
    const f = path.join(ex.dir, r);
    if (fs.existsSync(f)) readme = safe(() => fs.readFileSync(f, "utf8"), "");
  }
  return [
    `# 예제: ${ex.title} (\`${ex.name}\`)`,
    ex.description,
    `- 센서: ${ex.sensors.join(", ") || "-"} · 라이브러리: ${ex.libraries.join(", ") || "없음(기본)"}`,
    `- 검증: 컴파일 ${ex.verified.compile ? "✅" : "—"} · 실보드 ${ex.verified.hardware ? "✅" : "—"}`,
    "💡 학생 폴더로 가져오려면 open_example 도구(또는 create_sketch + write_sketch)를 쓰세요.",
    readme ? `## 설명\n${readme}` : "",
    "## 코드",
    "```cpp",
    code.trimEnd(),
    "```",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/* ====================================================================== */

export function registerResources(server: McpServer): void {
  /* ---------------- 고정 리소스 ---------------- */
  server.registerResource(
    "board-overview",
    "nu40://board/overview",
    { title: "NU40DK 개요", description: "칩·메모리·무선·전원·보드 크기 등 NU40DK 기본 정보. 모든 대화의 시작점.", mimeType: MD },
    async (uri) => md(uri, overviewMd()),
  );
  server.registerResource(
    "board-pinmap",
    "nu40://board/pinmap",
    { title: "NU40DK 핀맵 (표)", description: "Arduino 핀 번호, nRF52840 포트, 헤더 위치, 기능(ADC·I2C·SPI·UART·PWM), 사용 제한. 코드에 핀 번호를 쓰기 전에 읽으세요.", mimeType: MD },
    async (uri) => md(uri, safe(() => pinmapMd(), "# 핀맵을 읽지 못했어요 (knowledge/board/pinmap.json 확인)")),
  );
  server.registerResource(
    "board-pinmap-json",
    "nu40://board/pinmap.json",
    { title: "NU40DK 핀맵 (JSON)", description: "핀맵 원본 JSON (check_wiring·시각화와 같은 데이터).", mimeType: JSON_MIME },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: JSON_MIME, text: safe(() => json(pinmap()), "{}") }] }),
  );
  server.registerResource(
    "board-image",
    "nu40://board/image",
    {
      title: "NU40DK 공식 보드 그림 (PNG)",
      description:
        "NUCODE 공식 핀아웃 그림(USB-C 위쪽, 왼쪽·오른쪽 31핀 헤더, 핀 이름 P0.xx). 핀 배열·핀 위치·핀 연결을 설명할 때 기준이 되는 그림. 코드 번호와 강조 표시가 필요하면 render_pinout / render_wiring을 쓰세요. 그림의 LED0~LED3 = 코드의 PIN_LED1~PIN_LED4(13~16번).",
      mimeType: "image/png",
    },
    async (uri) => {
      const b64 = officialImageBase64();
      if (!b64) return md(uri, "# 공식 보드 그림 파일이 없어요\n\nknowledge/board/pinout.png 를 확인하세요. 대신 render_pinout으로 핀맵 그림을 만들 수 있어요.");
      return { contents: [{ uri: uri.href, mimeType: "image/png", blob: b64 }] } as any;
    },
  );
  server.registerResource(
    "board-discrepancies",
    "nu40://board/discrepancies",
    {
      title: "공식 문서와 실제가 다른 항목",
      description: "LED 극성, TinyUSB include, 배터리 전압 핀(A0), NU-IMU 주소(0x6B), I2C 공유 등 공식 문서·보드 패키지와 실제 회로·실측이 다른 항목. 각 항목의 근거(출처·절)와 검증 방법·날짜.",
      mimeType: MD,
    },
    async (uri) => md(uri, safe(() => discrepanciesMd(), "# 확인 표를 읽지 못했어요 (knowledge/board/discrepancies.json 확인)")),
  );
  server.registerResource(
    "board-power",
    "nu40://board/power",
    { title: "NU40DK 전원", description: "전원·배터리·충전 회로, 3.3V 출력 전류 한계. 배선 안전 검사의 근거.", mimeType: MD },
    async (uri) => md(uri, readOr("board/power.md", "# NU40DK 전원\n\n문서 준비 중입니다. 기본 규칙: 센서 전원은 3V3, 5V 모듈만 VBUS(USB 5V), GPIO에는 3.3V를 넘는 전압 금지, 외부 전원은 GND 공통.")),
  );
  server.registerResource(
    "libraries",
    "nu40://libraries",
    { title: "검증 라이브러리 목록", description: "NU40DK에서 컴파일이 확인된 라이브러리와 버전 (install_library 허용 목록).", mimeType: MD },
    async (uri) => md(uri, librariesMd()),
  );
  server.registerResource(
    "troubleshooting",
    "nu40://troubleshooting",
    { title: "문제 해결", description: "자주 나는 컴파일·업로드·연결 오류와 해결법 (troubleshoot 도구와 같은 내용).", mimeType: MD },
    async (uri) => md(uri, readOr("troubleshooting.md", "# 문제 해결\n\n문서 준비 중입니다. troubleshoot 도구에 오류 메시지를 넣어 보세요.")),
  );
  server.registerResource(
    "setup-guide",
    "nu40://setup/guide",
    { title: "개발 환경 설치 안내", description: "Arduino IDE·arduino-cli·NUCODE 보드 패키지 설치와 첫 연결 확인 절차.", mimeType: MD },
    async (uri) => md(uri, readOr("setup.md", "# 개발 환경 설치\n\n문서 준비 중입니다. doctor 도구로 현재 상태를 점검하세요.")),
  );
  server.registerResource(
    "sensors-index",
    "nu40://sensors",
    { title: "센서 목록", description: "누코드가 정리한 센서·모듈 목록 (인터페이스, 3.3V 사용 가능 여부, 라이브러리, 검증 상태).", mimeType: MD },
    async (uri) => md(uri, sensorIndex()),
  );

  /* ---------------- 템플릿 리소스 ---------------- */
  const datasheetNames = () => mdNames("board/datasheet");
  server.registerResource(
    "board-datasheet",
    new ResourceTemplate("nu40://board/datasheet/{section}", {
      list: async () => ({
        resources: datasheetNames().map((n) => ({ uri: `nu40://board/datasheet/${encodeURIComponent(n)}`, name: `datasheet-${n}`, title: `데이터시트: ${docTitle(`board/datasheet/${n}.md`)}`, mimeType: MD })),
      }),
      complete: { section: (v) => filterStart(datasheetNames(), v) },
    }),
    { title: "nRF52840/NU40DK 데이터시트 섹션", description: "데이터시트를 섹션별 마크다운으로 나눈 문서. 필요한 섹션만 읽으세요.", mimeType: MD },
    async (uri, vars) => {
      const s = cleanVar(vars.section);
      const body = s ? safe(() => readDoc(`board/datasheet/${s.replace(/\.md$/, "")}.md`), undefined) : undefined;
      return md(uri, body ?? notFound("데이터시트 섹션", s ?? "?", datasheetNames(), "nu40://board/datasheet/"));
    },
  );

  const sensorIds = () => safe(() => sensors().map((s) => s.id).sort(), [] as string[]);
  server.registerResource(
    "sensor",
    new ResourceTemplate("nu40://sensors/{id}", {
      list: async () => ({
        resources: safe(() => sensors(), [] as SensorEntry[]).map((s) => ({ uri: `nu40://sensors/${encodeURIComponent(s.id)}`, name: `sensor-${s.id}`, title: `센서: ${s.name}`, description: `${(s.interface ?? []).join(", ")} · 3.3V ${s.works_at_3v3}`, mimeType: MD })),
      }),
      complete: { id: (v) => filterStart(sensorIds(), v) },
    }),
    { title: "센서 도감", description: "센서별 배선·전원·라이브러리·예제·주의사항 (읽기 쉬운 마크다운 + 원본 JSON).", mimeType: MD },
    async (uri, vars) => {
      const id = cleanVar(vars.id);
      const e = id ? safe(() => sensorById(id.replace(/\.json$/, "")), undefined) : undefined;
      return md(uri, e ? sensorMarkdown(e) : notFound("센서", id ?? "?", sensorIds(), "nu40://sensors/") + "\n\n💡 목록에 없는 센서도 sensor_guide 도구로 안내받을 수 있어요.");
    },
  );

  const exampleNames = () => safe(() => examples().map((e) => e.name), [] as string[]);
  server.registerResource(
    "example",
    new ResourceTemplate("nu40://examples/{name}", {
      list: async () => ({
        resources: safe(() => examples(), []).map((e) => ({ uri: `nu40://examples/${encodeURIComponent(e.name)}`, name: `example-${e.name}`, title: `예제: ${e.title}`, description: e.description || undefined, mimeType: MD })),
      }),
      complete: { name: (v) => filterStart(exampleNames(), v) },
    }),
    { title: "검증 예제 스케치", description: "누코드가 NU40DK에서 확인한 예제 코드와 설명.", mimeType: MD },
    async (uri, vars) => {
      const n = cleanVar(vars.name);
      return md(uri, (n && exampleMd(n)) ?? notFound("예제", n ?? "?", exampleNames(), "nu40://examples/"));
    },
  );

  const connectNames = () => mdNames("connect");
  server.registerResource(
    "connect",
    new ResourceTemplate("nu40://connect/{topic}", {
      list: async () => ({
        resources: connectNames().map((n) => ({ uri: `nu40://connect/${encodeURIComponent(n)}`, name: `connect-${n}`, title: `연동: ${docTitle(`connect/${n}.md`)}`, mimeType: MD })),
      }),
      complete: { topic: (v) => filterStart(connectNames(), v) },
    }),
    { title: "외부 장치·앱 연동 가이드", description: "BLE(스마트폰 앱), 시리얼(PC), I2C/SPI/UART 모듈 연동 문서. get_connection_guide 도구가 요약해 줍니다.", mimeType: MD },
    async (uri, vars) => {
      const t = cleanVar(vars.topic);
      const body = t ? safe(() => readDoc(`connect/${t.replace(/\.md$/, "")}.md`), undefined) : undefined;
      return md(uri, body ?? notFound("연동 문서", t ?? "?", connectNames(), "nu40://connect/"));
    },
  );

  const wikiNames = () => mdNames("wiki");
  server.registerResource(
    "wiki",
    new ResourceTemplate("nu40://wiki/{page}", {
      list: async () => ({
        resources: wikiNames().map((n) => ({ uri: `nu40://wiki/${encodeURIComponent(n)}`, name: `wiki-${n}`, title: `위키: ${docTitle(`wiki/${n}.md`)}`, mimeType: MD })),
      }),
      complete: { page: (v) => filterStart(wikiNames(), v) },
    }),
    { title: "NUCODE WIKI 스냅샷", description: "nucode.gitbook.io/nuseries 위키 페이지 스냅샷 (출처 URL 포함). search_docs로 먼저 찾고 읽으세요.", mimeType: MD },
    async (uri, vars) => {
      const p = cleanVar(vars.page);
      const body = p ? safe(() => readDoc(`wiki/${p.replace(/\.md$/, "")}.md`), undefined) : undefined;
      return md(uri, body ?? notFound("위키 페이지", p ?? "?", wikiNames(), "nu40://wiki/"));
    },
  );

  // 다른 템플릿이 이미 다루는 폴더는 목록에서 빼서 중복을 줄인다 (읽기는 모두 가능)
  const COVERED = ["wiki/", "connect/", "board/datasheet/"];
  const docIds = () => safe(() => [...new Set(listDocs().map((d) => d.id))].sort(), [] as string[]);
  server.registerResource(
    "docs",
    new ResourceTemplate("nu40://docs/{+path}", {
      list: async () => ({
        resources: safe(() => listDocs(), [])
          .filter((d) => !COVERED.some((c) => d.id.startsWith(c)))
          .map((d) => ({ uri: `nu40://docs/${encodeURI(d.id)}`, name: `doc-${d.id}`, title: d.title, mimeType: MD })),
      }),
      complete: { path: (v) => filterStart(docIds(), v) },
    }),
    { title: "지식 베이스 문서 (전체)", description: "knowledge 폴더의 모든 .md 문서를 상대 경로로 읽기 (예: nu40://docs/board/power.md). search_docs 결과의 URI입니다.", mimeType: MD },
    async (uri, vars) => {
      const p = cleanVar(vars.path);
      let body: string | undefined;
      if (p) {
        for (const cand of p.endsWith(".md") ? [p] : [`${p}.md`, `${p}/README.md`, `${p}/index.md`]) {
          body = safe(() => readDoc(cand), undefined);
          if (body !== undefined) break;
        }
      }
      if (body === undefined) {
        const near = p ? docIds().filter((d) => d.toLowerCase().includes(path.basename(p, ".md").toLowerCase())) : [];
        return md(uri, notFound("문서", p ?? "?", near.length ? near : docIds(), "nu40://docs/"));
      }
      return md(uri, body);
    },
  );
}
