// 핀맵·배선도 렌더러 테스트 (dist/ 기준). 실행: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// 학생 문서 폴더에 쓰지 않도록 임시 폴더 사용, 브라우저는 열지 않음
const tmpProjects = fs.mkdtempSync(path.join(os.tmpdir(), "nu40-render-test-"));
process.env.NU40_PROJECTS_DIR = tmpProjects;
process.env.NU40_NO_BROWSER = "1";
// 도구 호출 기록(~/.nu40)도 임시 폴더에
process.env.NU40_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "nu40-state-test-"));

const dist = new URL("../dist/", import.meta.url);
const { pinmap, resolvePin } = await import(new URL("core/knowledge.js", dist));
const board = await import(new URL("render/board.js", dist));
const { renderWiring, findUnknownRefs } = await import(new URL("render/wiring.js", dist));
const { pinoutHtml, wiringHtml } = await import(new URL("render/html.js", dist));

const pm = pinmap();
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** pinmap에서 테스트용 핀 고르기 (데이터가 바뀌어도 통과하도록) */
function headerSpotsOf(kind) {
  const h = pm.headers.find((x) => board.headerKind(x) === kind);
  return h ? h.pins : [];
}
const sidePins = new Set([...headerSpotsOf("left"), ...headerSpotsOf("right")]);
const freeGpio = pm.pins.filter((p) => p.status === "free" && p.functions.includes("GPIO") && p.arduino_pin !== null && sidePins.has(p.name) && !p.functions.some((f) => /I2C|SPI|UART|ADC/.test(f)));
const reservedPin = pm.pins.find((p) => p.status === "reserved" && p.arduino_pin !== null && sidePins.has(p.name)) ?? pm.pins.find((p) => p.status === "reserved");
const i2c = pm.buses.i2c[0];

function samplePlan() {
  return {
    title: "테스트 배선",
    modules: [
      { id: "dht", label: "DHT11 온습도 센서", pins: ["VCC", "DATA", "GND"] },
      { id: "oled", label: "OLED (I2C)", pins: ["GND", "VCC", "SCL", "SDA"] },
      { id: "led", label: "LED 모듈", pins: ["S", "GND"] },
    ],
    connections: [
      { module: "dht", module_pin: "VCC", board_pin: "3V3" },
      { module: "dht", module_pin: "DATA", board_pin: freeGpio[0].arduino_pin },
      { module: "dht", module_pin: "GND", board_pin: "GND" },
      { module: "oled", module_pin: "GND", board_pin: "GND" },
      { module: "oled", module_pin: "VCC", board_pin: "3V3" },
      { module: "oled", module_pin: "SCL", board_pin: i2c.scl },
      { module: "oled", module_pin: "SDA", board_pin: "SDA" },
      { module: "led", module_pin: "S", board_pin: reservedPin.name },
      { module: "led", module_pin: "GND", board_pin: "GND" },
    ],
  };
}

test("핀맵 SVG에 모든 헤더 핀 이름이 들어 있다", () => {
  const r = board.renderPinoutSvg(pm, { highlight: ["P0.26"] });
  assert.ok(r.svg.startsWith("<svg"), "SVG로 시작");
  assert.ok(r.width > 600 && r.height > 900, `크기 ${r.width}x${r.height}`);
  for (const h of pm.headers) {
    for (const name of h.pins) {
      const p = board.pinByHeaderName(pm, name);
      const shown = p ? p.name : name;
      assert.ok(r.svg.includes(`>${xml(shown)}<`) || r.svg.includes(`data-pin="${xml(shown)}"`), `${h.id} 헤더의 ${name} 표시`);
    }
  }
  // 왼쪽·오른쪽 헤더의 모든 위치가 그려졌는지 (GND처럼 이름이 같은 핀 포함)
  for (const kind of ["left", "right"]) {
    const h = pm.headers.find((x) => board.headerKind(x) === kind);
    h.pins.forEach((_n, i) => assert.ok(r.svg.includes(`data-key="${h.id}:${i}"`), `${h.id}:${i}`));
  }
  // 아두이노 번호 태그
  for (const p of pm.pins.filter((x) => x.arduino_pin !== null && sidePins.has(x.name))) {
    assert.ok(r.svg.includes(`>${p.arduino_pin}<`), `번호 ${p.arduino_pin}`);
  }
});

test("Qwiic 헤더는 왼쪽/오른쪽 헤더로 잘못 분류되지 않는다", () => {
  const kinds = pm.headers.map((h) => board.headerKind(h));
  assert.equal(kinds.filter((k) => k === "left").length, 1);
  assert.equal(kinds.filter((k) => k === "right").length, 1);
});

test("필터: 아날로그 핀만 진하게 (정적 SVG)", () => {
  const r = board.renderPinoutSvg(pm, { filter: "analog" });
  const adc = pm.pins.find((p) => p.functions.includes("ADC") && sidePins.has(p.name));
  const m = new RegExp(`<g class="pin" data-pin="${adc.name}"[^>]*>`).exec(r.svg);
  assert.ok(m && !m[0].includes("opacity"), "ADC 핀은 흐리지 않음");
  const gnd = /<g class="pin" data-pin="GND"[^>]*>/.exec(r.svg);
  assert.ok(gnd && gnd[0].includes("opacity"), "GND는 흐리게");
});

test("배선도: 3개 모듈, 단계·위치·경고", () => {
  const plan = samplePlan();
  const r = renderWiring(plan, pm, resolvePin);
  assert.equal(r.steps.length, plan.connections.length);
  assert.ok(r.fullSvg.includes("배선 순서"));
  for (const m of plan.modules) assert.ok(r.diagramSvg.includes(xml(m.label)), m.label);
  // 모든 단계에 헤더 위치 문장
  for (const s of r.steps) assert.match(s.position, /헤더|Qwiic/);
  // 사용 금지 핀 경고
  const err = r.warnings.find((w) => w.level === "error" && w.text.includes(reservedPin.name));
  assert.ok(err, `사용 금지 핀(${reservedPin.name}) 경고: ${JSON.stringify(r.warnings)}`);
  // I2C 모듈을 26/27에 꽂는 것은 정상 용도 → 경고 없음
  assert.ok(!r.warnings.some((w) => w.level !== "info" && /SDA|SCL/.test(w.text) && w.text.includes("OLED")), "I2C 정상 연결에는 경고 없음");
  // GND는 모듈마다 다른 위치를 쓴다 (점퍼선은 핀 하나에 하나)
  const gndPos = r.steps.filter((s) => s.boardPin === "GND").map((s) => s.position);
  assert.equal(new Set(gndPos).size, gndPos.length, `GND 위치 ${gndPos}`);
});

test("배선도 경고: 아날로그·5V·중복·전원 뒤바뀜", () => {
  const adcFree = pm.pins.find((p) => p.functions.includes("ADC") && p.status === "free");
  const plan = {
    title: "잘못된 배선",
    modules: [
      { id: "pot", label: "가변저항", pins: ["VCC", "A0", "GND"] },
      { id: "m5", label: "5V 모듈", pins: ["VCC", "OUT", "GND"] },
      { id: "dup", label: "중복 모듈", pins: ["S", "VCC", "GND"] },
    ],
    connections: [
      { module: "pot", module_pin: "VCC", board_pin: "3V3" },
      { module: "pot", module_pin: "A0", board_pin: freeGpio[1].arduino_pin },
      { module: "pot", module_pin: "GND", board_pin: "GND" },
      { module: "m5", module_pin: "VCC", board_pin: "VBUS" },
      { module: "m5", module_pin: "OUT", board_pin: freeGpio[2].arduino_pin },
      { module: "m5", module_pin: "GND", board_pin: "GND" },
      { module: "dup", module_pin: "S", board_pin: freeGpio[2].arduino_pin },
      { module: "dup", module_pin: "VCC", board_pin: "GND" },
      { module: "dup", module_pin: "GND", board_pin: "3V3" },
    ],
  };
  const r = renderWiring(plan, pm, resolvePin);
  const t = r.warnings.map((w) => `${w.level}:${w.text}`).join("\n");
  assert.match(t, /warn:.*아날로그/, "아날로그 핀 아님");
  assert.match(t, /warn:.*5V/, "5V 모듈 신호");
  assert.match(t, /warn:같은 핀/, "같은 핀 중복");
  assert.match(t, /error:.*거꾸로/, "전원 뒤바뀜");
  assert.ok(adcFree, "ADC 핀 존재");
});

test("알 수 없는 보드 핀은 찾아낸다", () => {
  const plan = samplePlan();
  plan.connections.push({ module: "led", module_pin: "S", board_pin: "P9.99" });
  const u = findUnknownRefs(plan, pm, resolvePin);
  assert.equal(u.length, 1);
  assert.equal(u[0].board_pin, "P9.99");
});

test("Qwiic 표기 (QWIIC_SDA 등)", () => {
  const plan = {
    title: "Qwiic",
    modules: [{ id: "q", label: "Qwiic OLED", pins: ["GND", "VCC", "SDA", "SCL"] }],
    connections: [
      { module: "q", module_pin: "GND", board_pin: "QWIIC_GND" },
      { module: "q", module_pin: "VCC", board_pin: "QWIIC_3V3" },
      { module: "q", module_pin: "SDA", board_pin: "QWIIC_SDA" },
      { module: "q", module_pin: "SCL", board_pin: "QWIIC4" },
    ],
  };
  assert.equal(findUnknownRefs(plan, pm, resolvePin).length, 0);
  const r = renderWiring(plan, pm, resolvePin);
  assert.ok(r.steps.every((s) => s.viaQwiic && /Qwiic/.test(s.position)));
  assert.ok(r.diagramSvg.includes("Qwiic 케이블"));
});

test("HTML은 외부 자원 없이 독립 실행된다", () => {
  const r = renderWiring(samplePlan(), pm, resolvePin);
  const html = wiringHtml({ title: "테스트 배선", svg: r.diagramSvg, pm, steps: r.steps, warnings: r.warnings });
  const p = board.renderPinoutSvg(pm, { interactive: true, highlight: ["P0.26"] });
  const html2 = pinoutHtml({ title: "핀맵", svg: p.svg, pm, highlight: [resolvePin("SDA")], filter: "i2c" });
  for (const h of [html, html2]) {
    assert.match(h, /^<!doctype html>/i);
    assert.ok(h.includes('<html lang="ko">'));
    assert.ok(h.includes("<svg"), "SVG 내장");
    assert.ok(h.includes("이렇게 보세요"), "안내 상자");
    assert.ok(!/<script[^>]+src=/i.test(h), "외부 스크립트 없음");
    assert.ok(!/<link[^>]+href=/i.test(h), "외부 스타일 없음");
    assert.ok(!/@import|url\(\s*['"]?https?:/i.test(h), "외부 CSS 자원 없음");
    const urls = (h.match(/https?:\/\/[^\s"'<>)]+/g) ?? []).filter((u) => !u.startsWith("http://www.w3.org/"));
    assert.deepEqual(urls, [], "외부 URL 없음");
    // 내장 스크립트·데이터 문법 확인 (DOM 없이 파싱만)
    for (const m of h.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(m[1]), "스크립트 문법");
    for (const m of h.matchAll(/<script type="application\/json" id="[^"]+">([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => JSON.parse(m[1]), "JSON 데이터");
  }
  for (const f of board.FILTERS) assert.ok(html2.includes(`data-filter="${f.key}"`), `필터 칩 ${f.label}`);
  assert.ok(html.includes("배선 순서"));
});

test("MCP 도구: render_pinout / render_wiring (파일 저장 + PNG 이미지)", async () => {
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { registerVisualTools } = await import(new URL("tools/visual/index.js", dist));
  const server = new McpServer({ name: "t", version: "0" });
  registerVisualTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);

  const tools = await client.listTools();
  const names = tools.tools.map((t) => t.name);
  assert.ok(names.includes("render_pinout") && names.includes("render_wiring"));

  const pin = await client.callTool({ name: "render_pinout", arguments: { highlight: [42, "A0", "없는핀"], open_browser: false } });
  assert.ok(!pin.isError, JSON.stringify(pin.content).slice(0, 300));
  const pinText = pin.content.find((c) => c.type === "text").text;
  assert.match(pinText, /pinout-.*\.html/);
  assert.match(pinText, /없는핀/);
  const htmlPath = /HTML[^:]*:\s*(.+\.html)/.exec(pinText)[1].trim();
  assert.ok(fs.existsSync(htmlPath) && htmlPath.startsWith(tmpProjects), htmlPath);
  const img = pin.content.find((c) => c.type === "image");
  if (img) {
    assert.equal(img.mimeType, "image/png");
    assert.ok(Buffer.from(img.data, "base64").subarray(1, 4).toString() === "PNG");
  }

  const plan = samplePlan();
  const w = await client.callTool({ name: "render_wiring", arguments: { ...plan, open_browser: false } });
  assert.ok(!w.isError);
  const wText = w.content.find((c) => c.type === "text").text;
  assert.match(wText, /배선 순서/);
  assert.match(wText, /⛔/);

  const bad = await client.callTool({ name: "render_wiring", arguments: { ...plan, connections: [...plan.connections, { module: "led", module_pin: "S", board_pin: "P7.77" }] } });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /P7\.77/);

  // sketch 폴더가 있으면 그 안의 diagrams/ 에 저장
  fs.mkdirSync(path.join(tmpProjects, "my_dht"), { recursive: true });
  const s = await client.callTool({ name: "render_wiring", arguments: { ...plan, sketch: "my_dht" } });
  assert.ok(!s.isError);
  assert.ok(fs.existsSync(path.join(tmpProjects, "my_dht", "diagrams", "wiring.html")));
  await client.close();
});

test("배선도 경고: I2C 모듈을 Uno처럼 A4/A5에 꽂으면 ⛔ (check_wiring과 같은 기준), 다른 GPIO면 ⚠️", () => {
  const mk = (sda, scl) => ({
    title: "I2C",
    modules: [{ id: "oled", label: "OLED", pins: ["GND", "VCC", "SCL", "SDA"] }],
    connections: [
      { module: "oled", module_pin: "GND", board_pin: "GND" },
      { module: "oled", module_pin: "VCC", board_pin: "3V3" },
      { module: "oled", module_pin: "SDA", board_pin: sda },
      { module: "oled", module_pin: "SCL", board_pin: scl },
    ],
  });
  const uno = renderWiring(mk("A4", "A5"), pm, resolvePin).warnings;
  assert.equal(uno.filter((w) => w.level === "error" && /Uno/.test(w.text)).length, 2, JSON.stringify(uno));
  const other = renderWiring(mk(42, 43), pm, resolvePin).warnings;
  assert.ok(other.some((w) => w.level === "warn" && /기본 I2C/.test(w.text)));
  assert.ok(!other.some((w) => w.level === "error"));
  const ok = renderWiring(mk("SDA", "SCL"), pm, resolvePin).warnings;
  assert.ok(!ok.some((w) => /I2C/.test(w.text) && w.level !== "info"), JSON.stringify(ok));
});

test("공식 보드 그림(NUCODE 핀아웃): 그림 크기·핀 좌표 31줄, 코드 번호·사용 금지·강조 표시", async () => {
  const off = await import(new URL("render/official.js", dist));
  const file = off.officialImagePath();
  assert.ok(file && fs.existsSync(file), "knowledge/board/pinout.png 없음");
  // 좌표(OFFICIAL)는 810×1048 원본에서 잰 값 — 그림을 바꾸면 다시 재야 한다
  const png = fs.readFileSync(file);
  assert.equal(png.readUInt32BE(16), off.OFFICIAL.w);
  assert.equal(png.readUInt32BE(20), off.OFFICIAL.h);
  for (const kind of ["left", "right"]) assert.equal(board.findHeader(pm, kind).pins.length, off.OFFICIAL.rows, kind);

  const marks = off.marksForPins(pm, [resolvePin(42), resolvePin(13), resolvePin("SDA")]);
  assert.deepEqual(marks.map((m) => `${m.kind}:${m.index}`).sort(), ["left:11", "right:23", "right:6"].sort());
  assert.equal(marks.find((m) => m.kind === "left").label, "PIN_LED1 (그림 LED0)"); // 그림 이름과 코드 이름이 다름
  const r = off.renderOfficialSvg(pm, { title: "t", marks });
  assert.match(r.svg, /<image [^>]*href="data:image\/png;base64,/);
  assert.match(r.svg, />42</); // 코드 번호 칩
  assert.match(r.svg, />A0</); // 아날로그 이름 칩
  assert.equal((r.svg.match(/fill="#dc2626" stroke="#ffffff"/g) ?? []).length, 5, "사용 금지 표시 5개 (P0.00, P0.01, P0.18, SWCLK, SWDIO)");
});

test("MCP 도구: render_pinout은 공식 보드 그림을 먼저, render_wiring은 배선도 + 공식 그림에 꽂을 위치", async () => {
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { registerVisualTools } = await import(new URL("tools/visual/index.js", dist));
  const { svgToPng } = await import(new URL("render/png.js", dist));
  const server = new McpServer({ name: "t", version: "0" });
  registerVisualTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const pngOk = !!(await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>`));

  const imgs = (r) => r.content.filter((c) => c.type === "image");
  const both = await client.callTool({ name: "render_pinout", arguments: { highlight: [42], open_browser: false } });
  const t = both.content[0].text;
  assert.match(t, /공식 보드 그림/);
  assert.match(t, /PIN_LED1~PIN_LED4/);
  const html = fs.readFileSync(/HTML[^:]*:\s*(.+\.html)/.exec(t)[1].trim(), "utf8");
  assert.match(html, /공식 보드 그림 \(NUCODE\)/);
  if (pngOk) {
    assert.equal(imgs(both).length, 2);
    const official = await client.callTool({ name: "render_pinout", arguments: { view: "official", open_browser: false } });
    assert.equal(imgs(official).length, 1);
    const detailed = await client.callTool({ name: "render_pinout", arguments: { view: "detailed", open_browser: false } });
    assert.equal(imgs(detailed).length, 1);
    assert.doesNotMatch(detailed.content[0].text, /공식 보드 그림\(PNG\)/);
  }

  const w = await client.callTool({ name: "render_wiring", arguments: { ...samplePlan(), open_browser: false } });
  assert.match(w.content[0].text, /공식 보드 그림/);
  if (pngOk) assert.equal(imgs(w).length, 2);
  const w1 = await client.callTool({ name: "render_wiring", arguments: { ...samplePlan(), board_image: false, open_browser: false } });
  if (pngOk) assert.equal(imgs(w1).length, 1);
  await client.close();
});

test("doctor: 소프트웨어·AI 연결·하드웨어를 나눈 구조화 결과 + 실제 호출 기록 (피드백 P0-2·P0-3)", { timeout: 300_000 }, async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { createServer } = await import(new URL("index.js", dist));
  const call = async (name) => {
    const server = createServer();
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name, version: "9.9" });
    await Promise.all([server.connect(a), client.connect(b)]);
    const res = await client.callTool({ name: "doctor", arguments: {} });
    await client.close();
    return res;
  };
  const r = await call("student-app");
  const sc = r.structuredContent;
  assert.equal(sc.connection.status, "ok");
  assert.deepEqual(sc.connection.client, { name: "student-app", version: "9.9" });
  assert.equal(sc.hardware.wiring, "unverified");
  assert.ok(["connected", "not-connected", "multiple", "unknown"].includes(sc.hardware.board));
  const t = r.content[0].text;
  for (const h of ["### 1. 소프트웨어", "### 2. AI 앱 연결", "### 3. 하드웨어", "### 결론"]) assert.ok(t.includes(h), h);
  // 결론에 소프트웨어 ❌·⚠️가 하나도 빠지지 않음
  const verdict = t.split("### 결론")[1];
  for (const c of sc.checks.filter((c) => c.area === "software" && (c.status === "fail" || c.status === "warn"))) assert.ok(verdict.includes(c.item), c.item);
  assert.match(verdict, /하드웨어: .*센서·배선은 미확인/);
  // 실제 호출 기록
  const log = JSON.parse(fs.readFileSync(path.join(process.env.NU40_STATE_DIR, "client-calls.json"), "utf8"));
  assert.equal(log.clients["student-app"].last_tool, "doctor");
  // 설치 시험 클라이언트는 'AI 앱 연결'로 치지 않음
  const s = (await call("nu40-smoke")).structuredContent;
  assert.equal(s.connection.status, "test-client");
  assert.ok(s.connection.other_clients.some((c) => c.name === "student-app" && !c.test));
});
