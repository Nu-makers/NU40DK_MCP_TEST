// 지식·핀 배정·센서 안내 테스트 (빌드된 dist/를 불러온다: npm run build 후 node --test test/knowledge.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// 테스트용 확장 지식 폴더 (센서 1종). 실제 knowledge/ 는 건드리지 않는다.
process.env.NU40_EXTRA_KNOWLEDGE = path.join(here, "fixtures", "knowledge-extra");

const { resolvePin, pinmap } = await import("../dist/core/knowledge.js");
const { allocate, digitalCandidates, analogCandidates } = await import("../dist/core/allocator.js");
const { buildSensorGuide, inferPinRoles, parseI2cAddress, matchSensor } = await import("../dist/tools/sensor/index.js");
const { parseTroubleshooting, matchTroubleshooting, pinInfoText } = await import("../dist/tools/board/knowledge-tools.js");

const pinByNum = (n) => pinmap().pins.find((p) => p.arduino_pin === n);

/* ---------------- resolvePin ---------------- */

test("resolvePin: 숫자·D·포트·아날로그·별칭·헤더·전원 이름", () => {
  const cases = [
    [13, 13],
    ["13", 13],
    ["D13", 13],
    ["d13", 13],
    ["P0.13", 13],
    ["p0_13", 13],
    ["P1.10", 42],
    ["A1", 3],
    ["LED_BUILTIN", 13],
    ["SDA", 26],
    ["SCL", 27],
    ["L12", 13],
  ];
  for (const [ref, want] of cases) assert.equal(resolvePin(ref)?.arduino_pin, want, `resolvePin(${JSON.stringify(ref)})`);
  assert.equal(resolvePin("3V3")?.name, "3V3");
  assert.equal(resolvePin("GND")?.name, "GND");
  assert.equal(resolvePin("NOPE99"), undefined);
});

test("get_pin_info 텍스트: 위치를 말로, 모르는 핀은 제안", () => {
  const ok = pinInfoText(42);
  assert.ok(ok.ok);
  assert.match(ok.text, /헤더 위에서 \d+번째/);
  assert.match(ok.text, /✅/);
  const reserved = pinInfoText(0);
  assert.match(reserved.text, /⛔/);
  const bad = pinInfoText("D99x");
  assert.equal(bad.ok, false);
});

/* ---------------- allocator ---------------- */

test("allocator: free 핀만, 이미 쓰는 핀은 피함", () => {
  const first = digitalCandidates()[0].arduino_pin;
  const r = allocate(["digital"], [first]);
  assert.ok(r.ok);
  const got = r.groups[0].pins[0].pin;
  assert.notEqual(got, first);
  assert.equal(pinByNum(got).status, "free");

  // 끝까지 배정해도 free 아닌 핀은 절대 나오지 않음, 중복 없음
  const many = allocate(new Array(60).fill("digital"));
  const pins = many.groups.flatMap((g) => g.pins.map((p) => p.pin));
  assert.equal(new Set(pins).size, pins.length, "중복 배정 없음");
  for (const p of pins) assert.equal(pinByNum(p).status, "free", `핀 ${p}는 free여야 함`);
  assert.equal(many.ok, false, "자유 핀보다 많이 요청하면 ok=false");
  for (const n of [0, 1, 18, 13, 11]) assert.ok(!pins.includes(n), `금지/온보드 핀 ${n} 배정 안 됨`);
  const i2c = pinmap().buses.i2c[0];
  assert.ok(!pins.includes(i2c.sda) && !pins.includes(i2c.scl), "I2C 핀은 일반 디지털로 주지 않음");
});

test("allocator: 아날로그를 다 써도 배터리 측정(VBAT_SENSE) 핀은 안 줌", () => {
  const r = allocate(new Array(10).fill("analog"));
  const pins = r.groups.flatMap((g) => g.pins.map((p) => p.pin));
  for (const p of pins) {
    assert.ok(pinByNum(p).functions.includes("ADC"));
    assert.ok(!pinByNum(p).functions.includes("VBAT_SENSE"));
  }
});

test("allocator: 아날로그는 ADC 핀, A1부터", () => {
  const r = allocate(["analog", "analog"], ["A1"]);
  const [a, b] = r.groups.map((g) => g.pins[0]);
  assert.ok(pinByNum(a.pin).functions.includes("ADC"));
  assert.notEqual(a.pin, 3, "A1(3)은 이미 사용 중");
  assert.notEqual(a.pin, b.pin);
  assert.equal(analogCandidates()[0].arduino_pin, 3);
});

test("allocator: I2C 공유, SPI는 장치마다 CS, UART는 버스 하나씩", () => {
  const bus = pinmap().buses;
  const r = allocate(["i2c", "i2c", "spi", "spi", "uart"], [bus.i2c[0].sda]);
  const [i1, i2, s1, s2, u] = r.groups;
  assert.deepEqual(i1.pins.map((p) => p.pin), [bus.i2c[0].sda, bus.i2c[0].scl]);
  assert.deepEqual(i2.pins.map((p) => p.pin), [bus.i2c[0].sda, bus.i2c[0].scl]);
  assert.ok(i1.pins.every((p) => p.shared));
  const cs1 = s1.pins.find((p) => p.signal === "CS").pin;
  const cs2 = s2.pins.find((p) => p.signal === "CS").pin;
  assert.notEqual(cs1, cs2);
  assert.equal(s1.pins.find((p) => p.signal === "MOSI").pin, s2.pins.find((p) => p.signal === "MOSI").pin);
  assert.equal(u.bus, bus.uart[0].serial);
  assert.deepEqual(
    u.pins.map((p) => p.pin).sort(),
    [bus.uart[0].rx, bus.uart[0].tx].sort(),
  );
});

/* ---------------- 핀 이름 → 역할 ---------------- */

test("inferPinRoles: 주변 핀으로 애매한 이름 정리", () => {
  const roles = (labels, iface) => Object.fromEntries(inferPinRoles(labels, iface).map((r) => [r.label, r.role]));
  assert.deepEqual(roles(["VCC", "GND", "DO", "AO"]), { VCC: "vcc", GND: "gnd", DO: "digital_in", AO: "analog" });
  assert.deepEqual(roles(["VCC", "GND", "SCL", "SDA"]), { VCC: "vcc", GND: "gnd", SCL: "scl", SDA: "sda" });
  const rc522 = roles(["SDA", "SCK", "MOSI", "MISO", "IRQ", "GND", "RST", "3.3V"]);
  assert.equal(rc522.SDA, "cs");
  assert.equal(rc522.SCK, "sck");
  const enc = roles(["CLK", "DT", "SW", "+", "GND"]);
  assert.equal(enc.CLK, "enc_a");
  assert.equal(enc.DT, "enc_b");
  const relay = roles(["S", "+", "-", "COM", "NO", "NC"], "digital-out");
  assert.equal(relay.S, "digital_out");
  assert.equal(relay.COM, "nc");
  assert.equal(relay.NO, "nc");
});

/* ---------------- sensor_guide ---------------- */

function assertValidPlan(plan, modulePins) {
  assert.equal(typeof plan.title, "string");
  assert.equal(plan.modules.length, 1);
  const m = plan.modules[0];
  assert.match(m.id, /^[a-z0-9-]+$/);
  assert.deepEqual(m.pins, modulePins);
  for (const c of plan.connections) {
    assert.equal(c.module, m.id);
    assert.ok(m.pins.includes(c.module_pin), `연결된 모듈 핀 ${c.module_pin}이 modules[].pins에 있어야 함`);
    assert.ok(resolvePin(c.board_pin), `보드 핀 ${c.board_pin}은 핀맵에서 찾을 수 있어야 함`);
  }
  const gpio = plan.connections.filter((c) => typeof c.board_pin === "number").map((c) => c.board_pin);
  assert.equal(new Set(gpio).size, gpio.length, "GPIO 중복 없음");
}

test("sensor_guide: 목록에 없는 센서 + 핀 이름 → 유효한 WiringPlan", () => {
  const pins = ["VCC", "GND", "DO", "AO"];
  const r = buildSensorGuide({ sensor: "이름 모를 테스트 모듈 QQ-123", module_pins: pins, used_pins: [42] });
  assert.equal(r.known, undefined);
  assertValidPlan(r.plan, pins);
  const by = Object.fromEntries(r.plan.connections.map((c) => [c.module_pin, c.board_pin]));
  assert.equal(by.VCC, "3V3");
  assert.equal(by.GND, "GND");
  assert.equal(typeof by.DO, "number");
  assert.notEqual(by.DO, 42, "used_pins의 42는 피함");
  assert.ok(pinByNum(by.AO).functions.includes("ADC"), "AO는 ADC 핀");
  assert.equal(pinByNum(by.DO).status, "free");
  // 텍스트 안의 JSON 블록이 plan과 같아야 render_wiring에 바로 넘길 수 있음
  assert.match(r.text, /render_wiring 입력/);
  const block = r.text.match(/```json\n([\s\S]*?)\n```/);
  assert.ok(block, "JSON 코드 블록 존재");
  assert.deepEqual(JSON.parse(block[1]), r.plan);
  assert.match(r.text, /체크리스트/);
  assert.match(r.text, /void setup\(\)/);
});

test("sensor_guide: 5V 모듈 → VBUS + 레벨 시프트 경고", () => {
  const r = buildSensorGuide({ module_pins: ["VCC", "GND", "AO"], supply_voltage: 5 });
  const by = Object.fromEntries(r.plan.connections.map((c) => [c.module_pin, c.board_pin]));
  assert.equal(by.VCC, "VBUS");
  assert.match(r.text, /⛔/);
  assert.ok(r.plan.notes?.length, "plan.notes에 안전 경고");
});

test("sensor_guide: 이름만 있는 경우에도 가정한 배선을 돌려줌", () => {
  const r = buildSensorGuide({ sensor: "HC-SR04 초음파" });
  if (!r.known) {
    const roles = r.rows.map((x) => x.role);
    assert.ok(roles.includes("trig") && roles.includes("echo"));
  }
  assert.ok(r.plan.connections.length >= 3);
});

test("sensor_guide: 카탈로그 센서의 기본 배선이 겹치면 다시 배정", () => {
  const m = matchSensor("ZZ-FIXTURE-9000");
  assert.equal(m.entry?.id, "zz-fixture-sensor");
  const r = buildSensorGuide({ sensor: "zz-fixture-sensor", used_pins: [42] });
  assert.equal(r.known?.id, "zz-fixture-sensor");
  const by = Object.fromEntries(r.plan.connections.map((c) => [c.module_pin, c.board_pin]));
  assert.notEqual(by.DO, 42);
  assert.equal(pinByNum(by.DO).status, "free");
  assert.equal(by.AO, 3, "겹치지 않는 AO는 기본 배선(3) 유지");
  assertValidPlan(r.plan, ["VCC", "GND", "DO", "AO"]);
});

/* ---------------- troubleshooting ---------------- */

test("troubleshooting 파서: 섹션·패턴·필드, 잘못된 정규식은 무시", () => {
  const md = fs.readFileSync(path.join(here, "fixtures", "troubleshooting.md"), "utf8");
  const entries = parseTroubleshooting(md, "fixture.md");
  assert.equal(entries.length, 3);
  const [port, bad, none] = entries;
  assert.equal(port.title, "포트를 열 수 없음");
  assert.equal(port.patterns.length, 2);
  assert.match(port.fields["원인"], /시리얼 모니터/);
  assert.match(port.fields["해결"], /1\. 시리얼 모니터를 닫아요/);
  assert.equal(bad.patterns.length, 1);
  assert.deepEqual(bad.badPatterns, ["([unclosed"]);
  assert.equal(bad.fields["원인"], "테스트용 원인");
  assert.equal(none.patterns.length, 0);

  const hits = matchTroubleshooting("avrdude: ser_open(): can't open device \"COM5\": Access is denied.", entries);
  assert.equal(hits[0].entry.title, "포트를 열 수 없음");
  assert.equal(matchTroubleshooting("fixture-good-pattern-42", entries)[0].entry.title, "잘못된 정규식이 섞인 항목");
  assert.equal(matchTroubleshooting("전혀 관계없는 문장", entries).length, 0);
});

test("I2C 주소 해석", () => {
  assert.equal(parseI2cAddress("0x3C"), 0x3c);
  assert.equal(parseI2cAddress("3c"), 0x3c);
  assert.equal(parseI2cAddress(60), 60);
  assert.equal(parseI2cAddress("60"), 60);
  assert.equal(parseI2cAddress("zz"), undefined);
});

/* ---------------- 2026-12-09 보강: 전원·안전 문구 일관성, 검색 ---------------- */

const { searchSensors, searchDocs, sensors } = await import("../dist/core/knowledge.js");
const conn = (r) => Object.fromEntries(r.plan.connections.map((c) => [c.module_pin, c.board_pin]));
const safetyText = (r) => r.text.split("### 2. 전원·안전")[1]?.split("###")[0] ?? "";

test("sensor_guide: 3.3V 동작 센서는 학생이 5V라고 해도 3V3 + 문구도 3V3 (모순 없음)", () => {
  const r = buildSensorGuide({ sensor: "ky-018", supply_voltage: 5 });
  assert.equal(r.known?.id, "ky-018");
  const vcc = r.rows.find((x) => x.role === "vcc");
  assert.equal(vcc.board, "3V3");
  const s = safetyText(r);
  assert.match(s, /3V3/);
  assert.doesNotMatch(s, /⛔/, "3V3 전원이면 5V 출력 경고가 나오면 안 됨");
  assert.doesNotMatch(s, /VBUS|5V 전원이 필요/, "3V3에 연결하라고 하면서 5V가 필요하다고 하면 안 됨");
});

test("sensor_guide: 5V 전원 + 3.3V 출력 센서(PIR)는 레벨 변환 ⛔ 없음, 5V 출력 센서(HC-SR04)는 ⛔", () => {
  const pir = buildSensorGuide({ sensor: "hc-sr501" });
  assert.equal(pir.rows.find((x) => x.role === "vcc").board, "VBUS");
  assert.doesNotMatch(safetyText(pir), /⛔/);
  const us = buildSensorGuide({ sensor: "hc-sr04" });
  assert.match(safetyText(us), /⛔.*Echo/s);
});

test("sensor_guide: 3핀 릴레이는 VBUS + 꺼지지 않을 수 있다는 안내, 들어오는 신호 문구 없음", () => {
  const r = buildSensorGuide({ sensor: "relay-module", module_pins: ["VCC", "GND", "IN"] });
  assert.equal(conn(r).VCC, "VBUS");
  const s = safetyText(r);
  assert.match(s, /JD-VCC 핀이 없는/);
  assert.doesNotMatch(s, /들어오는 신호/);
});

test("sensor_guide: 신호등 모듈(R, Y, G, GND)의 G는 GND가 아니라 초록 LED", () => {
  const r = buildSensorGuide({ sensor: "신호등 LED 모듈", module_pins: ["R", "Y", "G", "GND"] });
  const by = conn(r);
  for (const k of ["R", "Y", "G"]) assert.equal(typeof by[k], "number", `${k}는 GPIO`);
  assert.equal(by.GND, "GND");
  assert.equal(new Set([by.R, by.Y, by.G]).size, 3);
  assert.match(safetyText(r), /VCC\) 핀이 없는/);
});

test("sensor_guide: 목록에 없는 I2C 센서에도 0x6A(충전 IC) 안내, I2C 주소로는 센서를 단정하지 않음", () => {
  const r = buildSensorGuide({ sensor: "VEML7700", interface: "i2c" });
  assert.match(safetyText(r), /0x6A/);
  const m = matchSensor("0x6A");
  assert.equal(m.entry, undefined);
  assert.equal(m.confidence, "none");
});

test("목록에 없는 센서: 4V 모듈은 표와 문구 모두 VBUS", () => {
  const r = buildSensorGuide({ module_pins: ["VCC", "GND", "OUT"], supply_voltage: 4 });
  assert.equal(conn(r).VCC, "VBUS");
  assert.match(safetyText(r), /VBUS/);
});

test("센서 검색: 띄어쓰기 없는 한국어·조사·모델명·짧은 영문", () => {
  const ids = (q) => searchSensors(q, 5).map((x) => x.entry.id);
  assert.ok(ids("조도센서").includes("ky-018"), "조도센서");
  assert.ok(ids("조도센서는").includes("ky-018"), "조사 붙은 형태");
  assert.equal(ids("ky018")[0], "ky-018", "하이픈 없는 모델명");
  assert.equal(ids("초음파센서")[0], "hc-sr04");
  assert.ok(!ids("IR").some((id) => sensors().find((s) => s.id === id)?.category === "environment" && !/ir|적외선/i.test(JSON.stringify(sensors().find((s) => s.id === id)))), "'IR'이 environment 같은 단어 안에서 걸리지 않음");
});

test("센서 목록: aliases가 없는 손수 만든 JSON이 있어도 검색이 멈추지 않음", () => {
  assert.ok(sensors().some((s) => s.id === "zz-broken-no-aliases"));
  assert.doesNotThrow(() => searchSensors("테스트"));
  assert.ok(searchSensors("별칭 없는").some((x) => x.entry.id === "zz-broken-no-aliases"));
});

test("문서 검색: 띄어쓰기 없는 한국어, 여러 단어는 모두 맞는 조각 우선", () => {
  const top = (q) => searchDocs(q, 3).map((x) => x.id);
  assert.ok(top("배터리전압").some((id) => /saadc|power/.test(id)), "배터리전압");
  assert.ok(top("I2C 스캐너").length > 0);
});

test("sensor_guide: 모든 카탈로그 센서 × 전압 — 표의 VCC와 안전 문구가 서로 모순되지 않음", () => {
  for (const e of sensors()) {
    for (const supply of [undefined, 3.3, 5]) {
      const r = buildSensorGuide({ sensor: e.id, ...(supply ? { supply_voltage: supply } : {}) });
      const s = safetyText(r);
      const vccRows = r.rows.filter((x) => x.role === "vcc" && x.board !== "-").map((x) => String(x.board));
      const ctx = `${e.id} supply=${supply} vcc=${vccRows}`;
      if (vccRows.length && vccRows.every((b) => b === "3V3")) assert.doesNotMatch(s, /VCC는 \*\*VBUS/, ctx);
      if (vccRows.length && vccRows.every((b) => b === "VBUS")) assert.doesNotMatch(s, /VCC는 \*\*3V3\*\* 핀에 연결/, ctx);
      assert.ok(!(/✅ 3\.3V에서 동작해요/.test(s) && /5V 전원이 필요해요/.test(s)), ctx);
    }
  }
});

test("sensor_guide → render_wiring 입력: 분압 연결법이 메모 맨 앞, 모든 센서에서 입력 제한(메모 10개·200자) 지킴", () => {
  const us = buildSensorGuide({ sensor: "hc-sr04" });
  assert.match(us.plan.notes[0], /🔧 Echo: .*1kΩ.*2kΩ/);
  for (const e of sensors()) {
    for (const supply of [undefined, 5]) {
      const p = buildSensorGuide({ sensor: e.id, ...(supply ? { supply_voltage: supply } : {}) }).plan;
      assert.ok((p.notes ?? []).length <= 10, e.id);
      for (const n of p.notes ?? []) assert.ok(n.length <= 200, `${e.id}: ${n.length}자`);
    }
  }
});

test("Qwiic 커넥터가 있는 모듈(NU-IMU)은 Qwiic 케이블 연결이 기본, 헤더는 선택", async () => {
  const { renderWiring, findUnknownRefs } = await import("../dist/render/wiring.js");
  const q = buildSensorGuide({ sensor: "nu-imu" });
  // Qwiic 4선 + 주소 선택선(SDO → 3V3): 0x6A는 보드 충전 IC라 0x6B로 (매뉴얼 KR v1.0 §6)
  assert.deepEqual(conn(q), { "3.3V": "QWIIC_3V3", GND: "QWIIC_GND", SCL: "QWIIC_SCL", SDA: "QWIIC_SDA", SDO: "3V3" });
  assert.match(q.text, /Qwiic 케이블 \+ 점퍼선 1개\(SDO → 3V3\)/);
  assert.match(q.text, /I2C 주소 \*\*0x6B\*\*: SDO → 3V3/);
  assert.equal(q.plan.modules[0].sensor, "nu-imu");
  assert.equal(q.plan.modules[0].roles.SDO, "other");
  assert.match(q.text, /Qwiic SDA\*\* \(파란 선, =26\)/);
  // 코드용 번호는 그대로 (Wire 기본 26/27)
  assert.equal(q.rows.find((r) => r.role === "sda").board, 26);
  // 배선도에서 Qwiic 커넥터로 그려진다
  const pm = pinmap();
  assert.deepEqual(findUnknownRefs(q.plan, pm, resolvePin), []);
  const w = renderWiring(q.plan, pm, resolvePin);
  const qs = w.steps.filter((s) => s.modulePin !== "SDO");
  assert.equal(qs.length, 4);
  assert.ok(qs.every((s) => s.viaQwiic && s.spot?.kind === "qwiic"), JSON.stringify(qs.map((s) => s.spot)));
  assert.ok(!w.steps.find((s) => s.modulePin === "SDO").viaQwiic);

  const h = buildSensorGuide({ sensor: "nu-imu", connection: "header" });
  assert.deepEqual(conn(h), { VCC: "3V3", GND: "GND", SCL: 27, SDA: 26, SDO: "3V3" });
  assert.match(h.text, /Qwiic 케이블\*\*로도 연결할 수 있어요/);

  // Qwiic 커넥터가 없는 모듈은 헤더가 기본, 원하면 Qwiic
  assert.deepEqual(buildSensorGuide({ sensor: "ssd1306" }).plan.connections.map((c) => c.board_pin), ["3V3", "GND", 26, 27]);
  assert.ok(buildSensorGuide({ sensor: "ssd1306", connection: "qwiic" }).plan.connections.every((c) => String(c.board_pin).startsWith("QWIIC_")));
  // I2C가 아니거나 5V 모듈이면 Qwiic 불가 → 헤더 + 이유
  const d = buildSensorGuide({ sensor: "dht11", connection: "qwiic" });
  assert.ok(d.plan.connections.every((c) => !String(c.board_pin).startsWith("QWIIC_")));
  assert.match(d.text, /Qwiic 커넥터는 I2C 모듈 전용/);
});

test("'IMU'·'자이로 센서'처럼 여러 센서가 같은 별칭이면 누코드 키트 제품(NU-IMU)을 고르고 다른 후보도 알려 준다", () => {
  for (const q of ["IMU", "자이로 센서", "가속도 센서", "6축 센서"]) assert.equal(matchSensor(q).entry?.id, "nu-imu", q);
  assert.equal(matchSensor("MPU6050").entry?.id, "mpu6050");
  const g = buildSensorGuide({ sensor: "IMU" });
  assert.match(g.text, /NU-IMU.*로 이해했어요.*sensor="mpu6050"/);
  assert.ok(g.plan.connections.filter((c) => c.module_pin !== "SDO").every((c) => String(c.board_pin).startsWith("QWIIC_")));
});

/* ---- 외부 검증 피드백 시나리오 5·6·7: 핀 역할 우선, I2C 주소 ---- */
const profileOf = (m) => {
  const e = sensors().find((x) => x.id === (m.sensor ?? m.id));
  return e ? { roles: Object.fromEntries(e.module_pins.map((p) => [p.name, p.role])), i2cAddresses: e.i2c_addresses, addressSelect: e.i2c_address_select, qwiicPowerPin: e.qwiic_power_pin } : undefined;
};

test("시나리오 5: NU-IMU 주소 선택선(SDO)을 빼면 충전 IC 0x6A와 충돌 오류, SB1 납땜(i2c_address)이면 통과", async () => {
  const { renderWiring } = await import("../dist/render/wiring.js");
  const imu = buildSensorGuide({ sensor: "nu-imu" }).plan;
  const ok = renderWiring(imu, pinmap(), resolvePin, profileOf);
  assert.ok(!ok.warnings.some((w) => w.level === "error"), JSON.stringify(ok.warnings));
  assert.deepEqual(ok.i2c.filter((d) => !d.onboard).map((d) => d.address), ["0x6B"]);
  const noSdo = { ...imu, connections: imu.connections.filter((c) => c.module_pin !== "SDO") };
  const bad = renderWiring(noSdo, pinmap(), resolvePin, profileOf);
  assert.ok(bad.warnings.some((w) => w.level === "error" && /0x6A.*충전 IC.*SDO를 3V3에 연결/.test(w.text)), JSON.stringify(bad.warnings));
  const sb1 = { ...noSdo, modules: [{ ...noSdo.modules[0], i2c_address: "0x6B" }] };
  assert.ok(!renderWiring(sb1, pinmap(), resolvePin, profileOf).warnings.some((w) => w.level === "error"));
  // 연결 안내에도 주소가 0x6A가 되는 배선은 ⛔
  assert.match(buildSensorGuide({ sensor: "nu-imu" }).text, /코드의 주소만 바꾸면 모듈 주소는 그대로/);
});

test("시나리오 6: RGB LED(KY-016)의 G는 신호 핀, '-'를 전원에 꽂으면 오류 / 이름만 있는 G는 '추정'으로 표시", async () => {
  const { renderWiring, resolveModulePinRole } = await import("../dist/render/wiring.js");
  const rgb = buildSensorGuide({ sensor: "ky-016" }).plan;
  assert.equal(rgb.modules[0].roles.G, "pwm");
  assert.deepEqual(renderWiring(rgb, pinmap(), resolvePin, profileOf).warnings.filter((w) => w.level !== "info"), []);
  // 계획에 roles가 없어도 카탈로그 id로 역할을 찾는다
  const bare = { ...rgb, modules: [{ id: "ky-016", label: "RGB", pins: ["R", "G", "B", "-"] }] };
  assert.deepEqual(renderWiring(bare, pinmap(), resolvePin, profileOf).warnings.filter((w) => w.level !== "info"), []);
  // 카탈로그 없이 이름만: R·B가 함께 있으면 G = 신호
  assert.equal(resolveModulePinRole("G", ["R", "G", "B", "GND"]).kind, "signal");
  const minus = { ...rgb, connections: rgb.connections.map((c) => (c.module_pin === "-" ? { ...c, board_pin: "3V3" } : c)) };
  assert.ok(renderWiring(minus, pinmap(), resolvePin, profileOf).warnings.some((w) => w.level === "error" && /GND를 전원 핀에/.test(w.text)));
  // 모르는 모듈의 'G' → GPIO: 오류가 아니라 '추정·확인' 경고
  const unk = { title: "x", modules: [{ id: "m", label: "모듈", pins: ["V", "G", "S"] }], connections: [{ module: "m", module_pin: "V", board_pin: "3V3" }, { module: "m", module_pin: "G", board_pin: 42 }, { module: "m", module_pin: "S", board_pin: 43 }] };
  const u = renderWiring(unk, pinmap(), resolvePin, profileOf);
  assert.ok(u.warnings.some((w) => w.level === "warn" && /추정.*인쇄된 표시/.test(w.text)), JSON.stringify(u.warnings));
  assert.ok(!u.warnings.some((w) => w.level === "error"));
});

test("시나리오 7: OLED(0x3C)+NU-IMU(0x6B)는 I2C 공유 정상, 같은 주소 OLED 2개는 오류", async () => {
  const { renderWiring } = await import("../dist/render/wiring.js");
  const oled = buildSensorGuide({ sensor: "ssd1306" }).plan;
  const imu = buildSensorGuide({ sensor: "nu-imu" }).plan;
  const both = renderWiring({ title: "t", modules: [...oled.modules, ...imu.modules], connections: [...oled.connections, ...imu.connections] }, pinmap(), resolvePin, profileOf);
  assert.ok(!both.warnings.some((w) => w.level === "error"), JSON.stringify(both.warnings));
  assert.deepEqual(both.i2c.map((d) => d.address).sort(), ["0x3C", "0x6A", "0x6B"]);
  assert.ok(both.warnings.some((w) => w.level === "info" && /주소가 모두 달라 함께 써도 돼요/.test(w.text)));
  const sh = buildSensorGuide({ sensor: "sh1106" }).plan;
  const dup = renderWiring(
    { title: "t", modules: [...oled.modules, ...sh.modules.map((m) => ({ ...m, id: "sh" }))], connections: [...oled.connections, ...sh.connections.map((c) => ({ ...c, module: "sh" }))] },
    pinmap(),
    resolvePin,
    profileOf,
  );
  assert.ok(dup.warnings.some((w) => w.level === "error" && /둘 다 0x3C/.test(w.text)));
});

test("공식 문서와 다른 항목 표(discrepancies.json)에 근거·검증 날짜가 있다", async () => {
  const { discrepancies } = await import("../dist/core/knowledge.js");
  const d = discrepancies();
  for (const id of ["led-polarity", "tinyusb-include", "vbat-pin", "imu-address"]) {
    const it = d.items.find((x) => x.id === id);
    assert.ok(it, id);
    assert.ok(it.evidence.length && /^\d{4}-\d{2}-\d{2}$/.test(it.verified.date), id);
  }
});

test("카탈로그: qwiic=true 모듈은 모두 I2C이고 3.3V에서 동작", () => {
  const dir = path.join(here, "../../knowledge/sensors/catalog");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const e = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    if (e.qwiic === undefined) continue;
    assert.equal(typeof e.qwiic, "boolean", f);
    if (e.qwiic) {
      assert.ok(e.interface.includes("i2c"), f);
      assert.notEqual(e.works_at_3v3, "no", f);
    }
  }
});

test("빵판(브레드보드) 안내: 검색·오류 해결에서 찾히고, 보드 수치가 핀맵과 같다", async () => {
  const top = (q) => searchDocs(q, 3).map((x) => x.id);
  for (const q of ["빵판 배선 요령", "breadboard", "브레드보드 꽂는 법", "전원 레일", "작은 빵판에 보드 연결"]) assert.equal(top(q)[0], "connect/breadboard.md", q);
  assert.ok(top("빵판").includes("connect/breadboard.md"));

  const { knowledgeDir } = await import("../dist/core/paths.js");
  const tmd = fs.readFileSync(path.join(knowledgeDir(), "troubleshooting.md"), "utf8");
  const es = parseTroubleshooting(tmd, "troubleshooting.md");
  for (const q of ["빵판에 LED 꽂았는데 안 켜져", "버튼이 계속 눌린 걸로 나와"]) assert.match(matchTroubleshooting(q, es)[0]?.entry.title ?? "", /빵판/, q);
  assert.equal(matchTroubleshooting("No I2C devices found", es)[0].entry.title, "I2C 장치를 찾지 못함");

  // 문서가 말하는 숫자 = 핀맵 (31줄, 오른쪽 R1 VBUS · R3 GND · R5 3V3, 42번 = R24)
  const doc = fs.readFileSync(path.join(knowledgeDir(), "connect/breadboard.md"), "utf8");
  const pm = pinmap();
  const left = pm.headers.find((h) => h.id === "left").pins;
  const right = pm.headers.find((h) => h.id === "right").pins;
  assert.equal(left.length, 31);
  assert.equal(right.length, 31);
  assert.match(doc, /31줄/);
  assert.deepEqual([right[0], right[2], right[4]], ["VBUS", "GND", "3V3"]);
  assert.match(doc, /R1 VBUS\(5V\) · R2 VIN · R3 GND · R4 VBAT\(배터리 \+\) · R5 3V3/);
  assert.equal(right[23], resolvePin(42).name);
  assert.match(doc, /"오른쪽 R24"\(42번\)/);
  // 700 mil = 7칸 → c·h열 (c=3번째, h=8번째 열, 가운데 홈은 3칸 몫)
  assert.match(doc, /17\.78 mm/);
  assert.match(doc, /\*\*c열과 h열\*\*/);
});
