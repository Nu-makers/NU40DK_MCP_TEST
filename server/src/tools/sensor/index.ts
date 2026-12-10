/**
 * ② 센서 도구: find_sensor, sensor_guide, i2c_lookup
 *
 * sensor_guide가 핵심이다. "학생이 갑자기 어떤 센서를 붙여도" 안내할 수 있어야 한다.
 *  - 카탈로그에 있는 센서 → 검증된 배선·라이브러리·예제·주의사항
 *  - 카탈로그에 없는 센서 → 모듈에 인쇄된 핀 이름(module_pins)이나 인터페이스로 역할을 추론하고,
 *    allocator로 자유 핀을 골라 배선·안전 점검·식별 체크리스트·코드 뼈대를 만든다.
 *  - 어느 경우든 render_wiring에 바로 넣을 WiringPlan JSON을 함께 돌려준다.
 */
import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { allocate, pinPositionShort, type AllocRequest, type AllocatedPin, type PinRole } from "../../core/allocator.js";
import { allKnowledgeRoots, exampleByName, libraries, listDocs, pinmap, readDoc, resolvePin, searchSensors, sensors } from "../../core/knowledge.js";
import type { SensorEntry, SensorInterface, WiringPlan } from "../../core/types.js";
import { clip, fail, json, mdTable, READ_ONLY, text } from "../../core/util.js";
import { josa } from "../../render/wiring.js";

export const SENSOR_INTERFACES = ["digital-in", "digital-out", "pwm", "analog", "i2c", "spi", "uart", "onewire", "single-wire", "ir", "pulse", "quadrature"] as const;

/* ====================================================================== */
/* 1. 모듈 핀 이름 → 역할                                                   */
/* ====================================================================== */

/** 내부 역할 (SensorModulePin.role보다 조금 더 자세함: 방향 구분) */
export type LabelRole =
  | "vcc"
  | "gnd"
  | "signal" // 방향 미정 (S, SIG)
  | "digital_in" // 모듈 → 보드 (OUT, DO)
  | "digital_out" // 보드 → 모듈 (IN, RST, DC, EN)
  | "pwm"
  | "analog"
  | "sda"
  | "scl"
  | "mosi"
  | "miso"
  | "sck"
  | "cs"
  | "tx"
  | "rx"
  | "trig"
  | "echo"
  | "enc_a"
  | "enc_b"
  | "button"
  | "onewire"
  | "single_wire"
  | "interrupt"
  | "nc"
  | "other";

const BUILTIN_LABELS: Record<string, LabelRole> = {};
const addLabels = (role: LabelRole, names: string[]) => names.forEach((n) => (BUILTIN_LABELS[normLabel(n)] = role));

export function normLabel(s: string): string {
  return String(s).trim().toUpperCase().replace(/\s+/g, "").replace(/_/g, "");
}

addLabels("vcc", ["VCC", "VDD", "V+", "+", "5V", "+5V", "3V3", "3.3V", "+3.3V", "3V", "VIN", "PWR", "POWER", "V", "VCC(5V)", "VCC(3.3V)", "VBAT", "VS", "VCC/5V", "3-5V"]);
addLabels("gnd", ["GND", "G", "-", "V-", "GROUND", "VSS", "0V", "GND(-)"]);
addLabels("signal", ["S", "SIG", "SIGNAL", "D", "IO", "I/O", "DAT", "DATA"]);
addLabels("digital_in", ["OUT", "DO", "D0", "DOUT", "D-OUT", "D.OUT", "OUTPUT", "OUT1"]);
addLabels("digital_out", ["IN", "DIN", "INPUT", "IN1", "CTRL", "CTL", "EN", "ENA", "DC", "RS", "RST", "RES", "RESET", "BL", "LED", "CE"]);
addLabels("analog", ["AO", "A0", "AOUT", "A-OUT", "A.OUT", "ANALOG", "A", "VRX", "VRY", "VR-X", "VR-Y", "URX", "URY", "X", "Y", "VOUT", "AN"]);
addLabels("sda", ["SDA", "DA", "SDA/SDI"]);
addLabels("scl", ["SCL", "CL", "SCL/SCK"]);
addLabels("mosi", ["MOSI", "SDI", "DI", "COPI", "SI"]);
addLabels("miso", ["MISO", "SDO", "CIPO", "SO"]);
addLabels("sck", ["SCK", "SCLK", "CLK", "SPC", "SPCK"]);
addLabels("cs", ["CS", "SS", "CSN", "NSS", "NCS", "SPICS", "CS/SS"]);
addLabels("tx", ["TX", "TXD", "TXO", "TX0"]);
addLabels("rx", ["RX", "RXD", "RXI", "RX0"]);
addLabels("pwm", ["PWM", "R", "B", "SPEAKER", "SERVO"]);
addLabels("trig", ["TRIG", "TRIGGER", "TRG", "TRI"]);
addLabels("echo", ["ECHO", "ECH", "ECO"]);
addLabels("enc_b", ["DT"]);
addLabels("button", ["SW", "KEY", "BTN", "BUTTON"]);
addLabels("onewire", ["DQ", "1-WIRE", "1WIRE", "ONEWIRE", "OW"]);
addLabels("interrupt", ["INT", "IRQ", "INT1", "INT2", "DRDY", "ALERT", "ALRT"]);
addLabels("nc", ["NC", "N/C", "N.C.", "COM", "NO"]); // 릴레이 접점(COM/NO/NC)은 보드에 연결하지 않는다
addLabels("digital_out", ["BLK"]);

/** knowledge/sensors/pin-labels.json 을 너그럽게 읽기 (여러 형식 지원) */
interface LabelInfo {
  role: LabelRole;
  hint?: string;
}

const FILE_ROLE_MAP: Record<string, LabelRole> = {
  vcc: "vcc",
  power: "vcc",
  gnd: "gnd",
  ground: "gnd",
  signal: "signal",
  digital: "signal",
  "digital-in": "digital_in",
  digital_in: "digital_in",
  "digital-out": "digital_out",
  digital_out: "digital_out",
  output: "digital_in",
  input: "digital_out",
  pwm: "pwm",
  analog: "analog",
  sda: "sda",
  scl: "scl",
  mosi: "mosi",
  miso: "miso",
  sck: "sck",
  clk: "sck",
  cs: "cs",
  ss: "cs",
  tx: "tx",
  rx: "rx",
  trig: "trig",
  echo: "echo",
  a: "enc_a",
  enc_a: "enc_a",
  b: "enc_b",
  enc_b: "enc_b",
  button: "button",
  switch: "button",
  onewire: "onewire",
  "1-wire": "onewire",
  "single-wire": "single_wire",
  single_wire: "single_wire",
  interrupt: "interrupt",
  int: "interrupt",
  reset: "digital_out",
  nc: "nc",
  other: "other",
};

function mapFileRole(r: unknown, ifaceHint?: unknown): LabelRole | undefined {
  if (typeof r !== "string") return undefined;
  const base = FILE_ROLE_MAP[r.trim().toLowerCase()];
  const h = typeof ifaceHint === "string" ? ifaceHint.trim().toLowerCase() : "";
  // pin-labels.json은 방향을 interface_hint로 적는다: digital + digital-in → 모듈 출력(보드가 읽음)
  if (base === "signal" && r.trim().toLowerCase() === "digital") {
    if (h === "digital-in" || h === "ir") return "digital_in";
    if (h === "digital-out" || h === "spi" || h === "") return "digital_out"; // RST, DC, EN 같은 제어 핀
    if (h === "quadrature") return "enc_b";
    if (h === "pwm") return "pwm";
  }
  if (base === "signal") {
    if (h === "pwm") return "pwm";
    if (h === "digital-out") return "digital_out";
    if (h === "digital-in" || h === "ir") return "digital_in";
    if (h === "onewire") return "onewire";
    if (h === "single-wire") return "single_wire";
    if (h === "analog") return "analog";
  }
  return base;
}

export function loadPinLabels(): Map<string, LabelInfo> {
  const map = new Map<string, LabelInfo>();
  let roots: string[] = [];
  try {
    roots = allKnowledgeRoots();
  } catch {
    return map;
  }
  for (const root of roots) {
    const f = path.join(root, "sensors", "pin-labels.json");
    if (!fs.existsSync(f)) continue;
    let data: any;
    try {
      data = JSON.parse(fs.readFileSync(f, "utf8"));
    } catch {
      continue;
    }
    const put = (label: unknown, role: unknown, hint?: unknown, ifaceHint?: unknown) => {
      if (typeof label !== "string") return;
      const r = mapFileRole(role, ifaceHint);
      if (!r) return;
      map.set(normLabel(label), { role: r, hint: typeof hint === "string" ? hint : undefined });
    };
    const handleEntry = (e: any, keyLabel?: string) => {
      if (!e) return;
      if (typeof e === "string") return put(keyLabel, e);
      const role = e.role ?? e.type ?? e.roles?.[0];
      const hint = e.hint ?? e.description ?? e.desc ?? e.note ?? e.meaning ?? e.ko;
      const ifaceHint = e.interface_hint ?? e.interface;
      const names: unknown[] = [e.label, e.name, ...(Array.isArray(e.labels) ? e.labels : []), ...(Array.isArray(e.names) ? e.names : []), ...(Array.isArray(e.aliases) ? e.aliases : []), keyLabel];
      for (const n of names) put(n, role, hint, ifaceHint);
    };
    const handleCollection = (c: any) => {
      if (Array.isArray(c)) c.forEach((e) => handleEntry(e));
      else if (c && typeof c === "object") {
        for (const [k, v] of Object.entries(c)) {
          if (Array.isArray(v) && v.every((x) => typeof x === "string") && mapFileRole(k)) v.forEach((lbl) => put(lbl, k)); // { role: [labels] }
          else handleEntry(v, k); // { label: role } / { label: {role, hint} }
        }
      }
    };
    if (Array.isArray(data)) handleCollection(data);
    else if (data && typeof data === "object") {
      const inner = data.labels ?? data.pins ?? data.pin_labels ?? data.entries ?? data.roles;
      if (inner) handleCollection(inner);
      else handleCollection(Object.fromEntries(Object.entries(data).filter(([k]) => !["version", "description", "notes", "$schema", "title"].includes(k))));
    }
  }
  return map;
}

/* ---------------- 키워드로 인터페이스·방향 추론 ---------------- */

const KW: { iface: SensorInterface; re: RegExp }[] = [
  { iface: "i2c", re: /i2c|qwiic|oled|ssd1306|sh1106|bme\d|bmp\d|mpu-?\d|sht\d|aht\d|vl53|ina2\d|ads1\d|pcf8574|bh1750|apds|tcs34725|max3010|mlx9061|ccs811|sgp\d|scd\d|lsm\d|lis3|adxl345|hmc5883|qmc5883|ds3231|nu-?imu|imu|gyro|자이로|lcd ?1602.*i2c|0x[0-9a-f]{2}/i },
  { iface: "spi", re: /\bspi\b|rc522|rfid|max7219|sd ?card|sd ?카드|w25q|nrf24|st7735|st7789|ili9341|tft/i },
  { iface: "uart", re: /uart|gps|neo-?6m|hc-?0[56]|esp-?01|dfplayer|mp3 ?모듈|pms\d|pm2\.5|미세먼지|지문|fingerprint|serial/i },
  { iface: "pulse", re: /ultrasonic|초음파|sr-?04|us-?100|거리 ?센서/i },
  { iface: "quadrature", re: /encoder|엔코더|인코더|로터리|rotary|ky-?040/i },
  { iface: "onewire", re: /ds18b20|1-?wire|one ?wire|원와이어|방수 ?온도/i },
  { iface: "single-wire", re: /dht|am2302|am2320|온습도/i },
  { iface: "ir", re: /적외선 ?수신|ir ?receiver|ir ?수신|vs1838|tsop|리모컨|ky-?022/i },
  { iface: "pwm", re: /servo|서보|수동 ?부저|passive ?buzzer|rgb|ky-?006|ky-?016|sg90/i },
  { iface: "analog", re: /가변 ?저항|potentiometer|조도|cds|ldr|photo ?resistor|soil|토양|수분|gas|가스|mq-?\d|flex|압력|fsr|조이스틱|joystick|아날로그|analog|수위|water ?level|심박|pulse ?sensor|ntc|서미스터/i },
  { iface: "digital-out", re: /\bled\b|엘이디|신호등|traffic ?light|relay|릴레이|buzzer|부저|laser|레이저|진동 ?모터|vibration ?motor|팬|fan/i },
  { iface: "digital-in", re: /button|버튼|스위치|switch|pir|인체|tilt|기울기|hall|홀 ?센서|reed|리드|touch|터치|장애물|obstacle|line|라인|vibration|진동|sound|소리|knock|노크|불꽃|flame|충격|shock/i },
];

export function inferInterfaceFromText(s: string | undefined): SensorInterface | undefined {
  if (!s) return undefined;
  for (const k of KW) if (k.re.test(s)) return k.iface;
  return undefined;
}

function signalDirection(iface: SensorInterface | undefined, words: string): LabelRole {
  switch (iface) {
    case "digital-out":
      return "digital_out";
    case "pwm":
      return "pwm";
    case "analog":
      return "analog";
    case "onewire":
      return "onewire";
    case "single-wire":
      return "single_wire";
    case "digital-in":
    case "ir":
      return "digital_in";
  }
  if (/서보|servo|밝기|dimm|수동 ?부저|passive|rgb|속도/i.test(words)) return "pwm";
  if (/\bled\b|엘이디|릴레이|relay|부저|buzzer|레이저|laser|모터|motor|켜|울리|출력|팬|fan/i.test(words)) return "digital_out";
  if (/가변 ?저항|potentiometer|조도|cds|ldr|photo|아날로그|analog|수분|soil|가스|gas|mq-?\d/i.test(words)) return "analog";
  if (/dht|온습도/i.test(words)) return "single_wire";
  if (/ds18b20|1-?wire/i.test(words)) return "onewire";
  return "digital_in";
}

export interface ModulePinRole {
  label: string;
  role: LabelRole;
  hint?: string;
  /** 추론 근거가 약할 때 true */
  guessed?: boolean;
}

/** 모듈 핀 이름 목록 → 역할 (주변 핀을 보고 SDA/CLK/DO 같은 애매한 이름을 정리) */
export function inferPinRoles(labels: string[], iface?: SensorInterface, words = ""): ModulePinRole[] {
  const fileMap = loadPinLabels();
  const N = labels.map(normLabel);
  const has = (...xs: string[]) => xs.some((x) => N.includes(normLabel(x)));
  const spiCtx = iface === "spi" || has("MOSI", "MISO", "SDI", "SDO") || (has("SCK", "SCLK", "CLK", "D0") && has("CS", "SS", "CSN", "NSS") && !has("SDA")) || (has("D1") && has("DC")) || (has("MOSI") && has("SDA"));
  const i2cCtx = !spiCtx && (iface === "i2c" || (has("SDA") && has("SCL", "SCK", "CLK")));
  const encCtx = !spiCtx && (iface === "quadrature" || (has("CLK") && has("DT")));

  return labels.map((label, i) => {
    const n = N[i];
    const ctx = (role: LabelRole): ModulePinRole => ({ label, role, hint: fileMap.get(n)?.hint });
    // 1) 주변 핀으로 정해지는 경우
    if (spiCtx) {
      if (n === "SDA" && has("MOSI")) return { ...ctx("cs"), hint: "RC522 같은 SPI 모듈의 SDA는 CS(칩 선택)입니다" };
      if (n === "D0" && has("D1")) return { ...ctx("sck"), hint: "SPI 디스플레이의 D0 = SCK(클럭)" };
      if (n === "D1" && has("D0")) return { ...ctx("mosi"), hint: "SPI 디스플레이의 D1 = MOSI(데이터)" };
      if (n === "DO" || n === "SO") return ctx("miso");
      if (n === "DI" || n === "DIN" || n === "SI") return ctx("mosi");
      if (n === "CLK" || n === "SCL") return ctx("sck");
      if (n === "A0") return { ...ctx("digital_out"), hint: "SPI 디스플레이의 A0 = DC(데이터/명령 선택)" };
    }
    if (i2cCtx) {
      if (n === "SCK" || n === "CLK") return ctx("scl");
      if (n === "SDI" || n === "DA") return ctx("sda");
    }
    if (encCtx) {
      if (n === "CLK" || n === "A") return { ...ctx("enc_a"), hint: "엔코더 A 신호" };
      if (n === "DT" || n === "B") return { ...ctx("enc_b"), hint: "엔코더 B 신호" };
      if (n === "SW") return { ...ctx("button"), hint: "엔코더 축을 누르는 버튼" };
    }
    if (n === "G" && has("R") && has("B")) return { ...ctx("pwm"), hint: "RGB LED의 G = 초록(Green)" };
    // 신호등 모듈(R, Y, G, GND): 색마다 LED 하나 → 디지털 출력 (G는 GND가 아니다)
    if (has("R") && has("Y") && has("G") && ["R", "Y", "G"].includes(n))
      return { label, role: "digital_out", hint: `신호등 모듈의 ${n === "R" ? "빨강" : n === "Y" ? "노랑" : "초록"} LED (HIGH = 켜짐)` };
    if ((n === "COM" || n === "NO" || (n === "NC" && has("COM"))) && !spiCtx) return { label, role: "nc", hint: "릴레이 접점(스위치 쪽) — 보드가 아니라 켜고 끌 장치 쪽에 연결해요" };
    if ((n === "DATA" || n === "DAT") && iface === "single-wire") return ctx("single_wire");
    if ((n === "DATA" || n === "DAT" || n === "DQ") && iface === "onewire") return ctx("onewire");
    // 2) 지식 파일(pin-labels.json) → 3) 내장 표
    //    파일 역할이 뭉뚱그린 값(signal/other)이거나 내장 표가 더 구체적(button/interrupt/nc)이면 내장 표 사용
    const fromFile = fileMap.get(n);
    const builtin = BUILTIN_LABELS[n];
    let role: LabelRole | undefined;
    if (fromFile && builtin && builtin !== "signal" && (fromFile.role === "signal" || fromFile.role === "other" || ["button", "interrupt", "nc"].includes(builtin))) role = builtin;
    else role = fromFile?.role ?? builtin;
    if (role === "signal") return { label, role: signalDirection(iface, words), hint: fromFile?.hint, guessed: !iface };
    if (role === "sck" && !spiCtx) return { label, role: "sck", hint: fromFile?.hint, guessed: true };
    if (role) return { label, role, hint: fromFile?.hint };
    // 4) 모르는 이름
    if (/^A\d$/.test(n)) return { label, role: "analog", guessed: true };
    if (/^(D|IO|GPIO|P)\d+$/.test(n)) return { label, role: signalDirection(iface, words), guessed: true };
    if (/^(VCC|VDD|V)/.test(n)) return { label, role: "vcc", guessed: true };
    if (/^GND/.test(n)) return { label, role: "gnd", guessed: true };
    return { label, role: "other", guessed: true };
  });
}

const IFACE_TEMPLATE: Record<SensorInterface, string[]> = {
  "digital-in": ["VCC", "GND", "OUT"],
  "digital-out": ["VCC", "GND", "IN"],
  pwm: ["VCC", "GND", "SIG"],
  analog: ["VCC", "GND", "AO"],
  i2c: ["VCC", "GND", "SDA", "SCL"],
  spi: ["VCC", "GND", "SCK", "MOSI", "MISO", "CS"],
  uart: ["VCC", "GND", "TX", "RX"],
  onewire: ["VCC", "GND", "DQ"],
  "single-wire": ["VCC", "GND", "DATA"],
  ir: ["VCC", "GND", "OUT"],
  pulse: ["VCC", "TRIG", "ECHO", "GND"],
  quadrature: ["CLK", "DT", "SW", "+", "GND"],
};

const ROLE_KO: Record<LabelRole, string> = {
  vcc: "전원(+)",
  gnd: "접지(GND)",
  signal: "신호",
  digital_in: "디지털 출력 → 보드가 읽음",
  digital_out: "보드가 켜고 끄는 입력",
  pwm: "PWM 신호(보드 → 모듈)",
  analog: "아날로그 전압 → analogRead",
  sda: "I2C 데이터",
  scl: "I2C 클럭",
  mosi: "SPI 데이터(보드 → 모듈)",
  miso: "SPI 데이터(모듈 → 보드)",
  sck: "SPI 클럭",
  cs: "SPI 칩 선택(CS)",
  tx: "모듈 송신 → 보드 RX",
  rx: "모듈 수신 ← 보드 TX",
  trig: "트리거(보드 → 모듈)",
  echo: "에코(모듈 → 보드)",
  enc_a: "엔코더 A",
  enc_b: "엔코더 B",
  button: "버튼(누르면 LOW)",
  onewire: "1-Wire 데이터",
  single_wire: "단일선 데이터(전용 라이브러리)",
  interrupt: "인터럽트 알림(모듈 → 보드)",
  nc: "연결 안 함",
  other: "역할 확인 필요",
};

/* ====================================================================== */
/* 2. 카탈로그 매칭                                                          */
/* ====================================================================== */

function normName(s: string): string {
  return s.toLowerCase().replace(/[\s\-_.()/]/g, "");
}

export interface SensorMatch {
  entry?: SensorEntry;
  confidence: "exact" | "probable" | "none";
  candidates: SensorEntry[];
}

export function matchSensor(query: string | undefined): SensorMatch {
  if (!query || !query.trim()) return { confidence: "none", candidates: [] };
  let all: SensorEntry[] = [];
  try {
    all = sensors();
  } catch {
    return { confidence: "none", candidates: [] };
  }
  const q = normName(query);
  // "0x3C" 같은 I2C 주소로 물으면: 그 주소를 쓰는 센서를 후보로만 보여 준다 (같은 주소의 칩이 여럿일 수 있고, 0x6A는 보드 충전 IC)
  const addr = /^\s*0x[0-9a-f]{1,2}\s*$/i.test(query) ? parseI2cAddress(query) : undefined;
  if (addr !== undefined) return { confidence: "none", candidates: all.filter((e) => (e.i2c_addresses ?? []).some((x) => parseI2cAddress(x) === addr)).slice(0, 5) };
  const names = (e: SensorEntry) => [e.id, e.name, e.name_en ?? "", ...(e.aliases ?? [])].filter(Boolean);
  const exact = all.filter((e) => names(e).some((n) => normName(n) === q));
  if (exact.length === 1) return { entry: exact[0], confidence: "exact", candidates: exact };
  if (exact.length > 1) {
    // 수업 키트는 누코드 제품이라 'IMU'처럼 흔한 별칭이 겹치면 누코드 제품(id: nu-…)을 고르고, 다른 후보도 함께 알려 준다
    const nu = exact.filter((e) => /^nu-/i.test(e.id));
    if (nu.length === 1) return { entry: nu[0], confidence: "probable", candidates: [nu[0], ...exact.filter((e) => e !== nu[0])] };
  }
  // 질의 안에 모델명/별칭이 통째로 들어 있음 ("KY-015 온습도 모듈")
  const contained = all
    .map((e) => ({ e, len: Math.max(0, ...names(e).map((n) => normName(n)).filter((n) => n.length >= 4 && q.includes(n)).map((n) => n.length)) }))
    .filter((x) => x.len > 0)
    .sort((a, b) => b.len - a.len);
  if (contained.length && (contained.length === 1 || contained[0].len > contained[1].len)) return { entry: contained[0].e, confidence: "exact", candidates: contained.map((c) => c.e) };
  let ranked: { entry: SensorEntry; score: number }[] = [];
  // "모듈", "센서" 같은 흔한 단어는 모든 항목에 맞으므로 빼고 검색
  const core = query.replace(/모듈|센서|module|sensor|부품|키트|kit|이름|모를|모름|처음|보는|빨간|빨강|파란|파랑|검은|검정|하얀|흰|초록|노란|작은|큰|\S*색/gi, " ").trim();
  // '자이로 센서' → '자이로': 흔한 단어를 뗀 이름이 별칭과 정확히 같으면 그 센서 (여럿이면 누코드 키트 제품)
  const qc = normName(core);
  if (qc && qc !== q) {
    const ex2 = all.filter((e) => names(e).some((n) => normName(n) === qc));
    const nu2 = ex2.filter((e) => /^nu-/i.test(e.id));
    const pick = ex2.length === 1 ? ex2[0] : nu2.length === 1 ? nu2[0] : undefined;
    if (pick) return { entry: pick, confidence: "probable", candidates: [pick, ...ex2.filter((e) => e !== pick)] };
  }
  try {
    ranked = core ? searchSensors(core, 5).filter((r) => r.score >= 10) : [];
  } catch {
    ranked = [];
  }
  const cands = [...exact, ...ranked.map((r) => r.entry).filter((e) => !exact.includes(e))].slice(0, 5);
  if (ranked.length && ranked[0].score >= 30 && (ranked.length === 1 || ranked[0].score - ranked[1].score >= 15)) return { entry: ranked[0].entry, confidence: "probable", candidates: cands };
  return { confidence: "none", candidates: cands };
}

/** 학생 모듈의 신호 핀 이름이 카탈로그 센서의 핀 이름(또는 기본 배선 이름)에 모두 있는지 */
export function pinsCompatible(labels: string[], e: SensorEntry): boolean {
  const n = (x: string) => normLabel(x).replace(/^D0$/, "DO").replace(/^A0$/, "AO");
  const have = new Set([...(e.module_pins ?? []).map((p) => n(p.name)), ...(e.default_wiring ?? []).map((w) => n(w.module_pin))]);
  if (!have.size) return true;
  const roles = inferPinRoles(labels);
  return roles.filter((r) => r.role !== "vcc" && r.role !== "gnd" && r.role !== "nc").every((r) => have.has(n(r.label)));
}

/** 학생 모듈과 핀 이름 구성이 같은 카탈로그 센서 (순서 무관, D0/A0 같은 0/O 혼동 허용) */
export function samePinLayout(labels: string[]): SensorEntry[] {
  // 이름이 아니라 역할 구성으로 비교: VCC/GND/DO/AO 와 +/G/DO/AO 는 같은 구성
  const key = (xs: string[]) =>
    inferPinRoles(xs)
      .map((r) => r.role)
      .sort()
      .join("|");
  const want = key(labels);
  try {
    return sensors().filter((e) => (e.module_pins?.length ? key(e.module_pins.map((p) => p.name)) === want : false));
  } catch {
    return [];
  }
}

/* ====================================================================== */
/* 3. 배선 계획                                                              */
/* ====================================================================== */

export interface WireRow {
  module_pin: string;
  role: LabelRole;
  board: number | string; // GPIO 번호 또는 "3V3" | "GND" | "VBUS" | "-"
  signal?: string; // allocator 신호 이름
  note: string;
  analog?: string | null;
  changed?: boolean; // 기본 배선에서 바뀜
  /** Qwiic 케이블로 연결 (board는 코드에서 쓰는 번호 그대로: 3V3/GND/26/27) */
  qwiic?: boolean;
}

const BUS_SHARED_ROLES = new Set<LabelRole>(["sda", "scl", "mosi", "miso", "sck"]);

function roleToAlloc(role: LabelRole, ifaces: SensorInterface[] = []): PinRole | undefined {
  switch (role) {
    case "analog":
      return "analog";
    case "pwm":
      return "pwm";
    case "onewire":
      return "onewire";
    case "interrupt":
      return "interrupt";
    case "digital_in":
    case "digital_out":
    case "single_wire":
    case "button":
    case "cs":
    case "signal":
      return ifaces.includes("pwm") && role === "signal" ? "pwm" : "digital";
    case "other": // 역할을 모르는 핀은 GPIO에 연결하지 않는다
      return undefined;
    case "trig":
    case "echo":
    case "enc_a":
    case "enc_b":
      return "digital";
    default:
      return undefined;
  }
}

/** 모듈 핀 역할 목록 → 보드 핀 배정 */
export function planWiring(roles: ModulePinRole[], used: (string | number)[], vccTarget: "3V3" | "VBUS"): { rows: WireRow[]; warnings: string[]; busNames: Record<string, string> } {
  const reqs: AllocRequest[] = [];
  const reqOwner: { idx: number[]; kind: string }[] = [];
  const by = (r: LabelRole) => roles.map((x, i) => (x.role === r ? i : -1)).filter((i) => i >= 0);
  const busNames: Record<string, string> = {};

  const i2cIdx = [...by("sda"), ...by("scl")];
  if (i2cIdx.length) {
    reqs.push({ role: "i2c" });
    reqOwner.push({ idx: i2cIdx, kind: "i2c" });
  }
  const spiIdx = [...by("mosi"), ...by("miso"), ...by("sck"), ...by("cs")];
  if (spiIdx.length) {
    reqs.push({ role: "spi" });
    reqOwner.push({ idx: spiIdx, kind: "spi" });
    // CS가 여러 개면 추가 CS는 디지털로
    for (const extra of by("cs").slice(1)) {
      reqs.push({ role: "digital", label: roles[extra].label });
      reqOwner.push({ idx: [extra], kind: "single" });
    }
  }
  const uartIdx = [...by("tx"), ...by("rx")];
  if (uartIdx.length) {
    reqs.push({ role: "uart" });
    reqOwner.push({ idx: uartIdx, kind: "uart" });
  }
  const pulseIdx = [...by("trig"), ...by("echo")];
  if (by("trig").length && by("echo").length) {
    reqs.push({ role: "pulse" });
    reqOwner.push({ idx: pulseIdx, kind: "pulse" });
  }
  const encIdx = [...by("enc_a"), ...by("enc_b")];
  if (by("enc_a").length && by("enc_b").length) {
    reqs.push({ role: "quadrature" });
    reqOwner.push({ idx: encIdx, kind: "quadrature" });
  }
  const grouped = new Set([...i2cIdx, ...spiIdx, ...uartIdx, ...(by("trig").length && by("echo").length ? pulseIdx : []), ...(by("enc_a").length && by("enc_b").length ? encIdx : [])]);
  roles.forEach((r, i) => {
    if (grouped.has(i)) return;
    const a = roleToAlloc(r.role);
    if (a) {
      reqs.push({ role: a, label: r.label });
      reqOwner.push({ idx: [i], kind: "single" });
    }
  });

  const res = allocate(reqs, used);
  const rows: WireRow[] = roles.map((r) => ({ module_pin: r.label, role: r.role, board: "-", note: ROLE_KO[r.role] }));
  const warnings = [...res.warnings];
  let vccDone = false;
  roles.forEach((r, i) => {
    if (r.role === "vcc") {
      if (!vccDone) {
        rows[i].board = vccTarget;
        rows[i].note = vccTarget === "3V3" ? "전원 3.3V" : "전원 5V (USB VBUS)";
        vccDone = true;
      } else rows[i].note = "연결하지 않음 (모듈의 다른 전원 핀/전원 출력일 수 있음)";
    } else if (r.role === "gnd") {
      rows[i].board = "GND";
      rows[i].note = "접지";
    } else if (r.role === "nc") rows[i].note = "연결하지 않음";
    else if (r.role === "other") rows[i].note = "연결하지 않음 — 역할 확인 필요";
  });
  res.groups.forEach((g, gi) => {
    const own = reqOwner[gi];
    warnings.push(...g.warnings);
    if (g.bus) busNames[own.kind] = g.bus;
    const sigFor = (role: LabelRole): string | undefined =>
      ({ sda: "SDA", scl: "SCL", mosi: "MOSI", miso: "MISO", sck: "SCK", cs: "CS", tx: "RX", rx: "TX", trig: "TRIG", echo: "ECHO", enc_a: "A", enc_b: "B" } as Record<string, string>)[role];
    for (const i of own.idx) {
      const ap: AllocatedPin | undefined = own.kind === "single" ? g.pins[0] : g.pins.find((p) => p.signal === sigFor(roles[i].role));
      if (!ap) continue;
      rows[i].board = ap.pin;
      rows[i].signal = ap.signal;
      rows[i].analog = ap.analog;
      rows[i].note = ROLE_KO[roles[i].role] + (ap.shared ? " (버스 공유)" : "");
    }
  });
  return { rows, warnings: [...new Set(warnings)], busNames };
}

/* ====================================================================== */
/* 4. 코드 뼈대                                                              */
/* ====================================================================== */

export const TINYUSB_INCLUDE = "#include <Adafruit_TinyUSB.h>  // NU40DK: Serial(USB)·업로드 포트 유지에 꼭 필요";

/** 보드 → 모듈 방향이지만 깜빡이면 안 되는 제어 핀 */
const CONTROL_LABELS = new Set(["RST", "RES", "RESET", "EN", "ENA", "CE", "DC", "RS", "BL", "A0", "D/C", "CTRL", "CTL"].map(normLabel));

function constName(label: string, taken: Set<string>): string {
  let base = label
    .toUpperCase()
    .replace(/\+/g, "P")
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!base) base = "SIG";
  if (/^[0-9]/.test(base)) base = "P_" + base;
  let name = `${base}_PIN`;
  let k = 2;
  while (taken.has(name)) name = `${base}${k++}_PIN`;
  taken.add(name);
  return name;
}

export function sketchSkeleton(title: string, rows: WireRow[], opts: { include?: string; libName?: string; busNames?: Record<string, string>; i2cScan?: boolean } = {}): string {
  // NUCODE nrf52 코어: Serial(USB)과 업로드 포트 유지에 Adafruit_TinyUSB.h가 꼭 필요 (빠지면 링크 오류·COM 포트 사라짐)
  const inc = new Set<string>([TINYUSB_INCLUDE]);
  const globals: string[] = [];
  const setup: string[] = ["  Serial.begin(115200);", "  while (!Serial && millis() < 3000) delay(10);  // USB 시리얼 연결을 최대 3초 기다림", `  Serial.println("${title.replace(/"/g, "'")} 시작");`];
  const loop: string[] = [];
  const prints: [string, string][] = [];
  const taken = new Set<string>();
  const gpio = rows.filter((r) => typeof r.board === "number");
  const byRole = (rs: LabelRole[]) => gpio.filter((r) => rs.includes(r.role));
  if (opts.include) inc.add(`#include <${opts.include}>${opts.libName ? `  // 라이브러리: ${opts.libName}` : ""}`);

  const pinConst = (r: WireRow) => {
    const c = constName(r.module_pin, taken);
    const val = r.role === "analog" && r.analog ? r.analog : String(r.board);
    const p = resolvePin(r.board as number);
    globals.push(`const int ${c} = ${val};${" ".repeat(Math.max(1, 14 - c.length - val.length))}// 모듈 ${r.module_pin} → 보드 ${r.board}${p ? ` (${p.name})` : ""}`);
    return c;
  };

  // 버스
  const i2c = byRole(["sda", "scl"]);
  if (i2c.length) {
    inc.add("#include <Wire.h>");
    for (const r of i2c) globals.push(`// 모듈 ${r.module_pin} → 보드 ${r.board} (${r.signal}, Wire 기본 핀이라 코드에 번호를 안 써도 됨)`);
    setup.push("  Wire.begin();");
    if (opts.i2cScan) {
      setup.push("  // 연결 확인: I2C 주소 찾기 (주소를 i2c_lookup에 넣으면 어떤 칩인지 알려 줘요)");
      setup.push("  // 0x6A는 보드의 충전 IC라 항상 보여요 (정상). 그 밖의 주소가 내 센서입니다.");
      setup.push("  for (uint8_t a = 1; a < 127; a++) {");
      setup.push("    Wire.beginTransmission(a);");
      setup.push('    if (Wire.endTransmission() == 0) { Serial.print("I2C 장치 발견: 0x"); Serial.println(a, HEX); }');
      setup.push("  }");
    }
  }
  const spi = byRole(["mosi", "miso", "sck", "cs"]);
  if (spi.length) {
    inc.add("#include <SPI.h>");
    for (const r of spi.filter((x) => x.role !== "cs")) globals.push(`// 모듈 ${r.module_pin} → 보드 ${r.board} (${r.signal}, SPI 기본 핀)`);
    setup.push("  SPI.begin();");
    for (const r of byRole(["cs"])) {
      const c = pinConst(r);
      setup.push(`  pinMode(${c}, OUTPUT);`, `  digitalWrite(${c}, HIGH);  // CS는 평소 HIGH`);
    }
  }
  const uart = byRole(["tx", "rx"]);
  if (uart.length) {
    const ser = opts.busNames?.uart ?? "Serial1";
    for (const r of uart) globals.push(`// 모듈 ${r.module_pin} → 보드 ${r.board} (보드 ${r.signal}, ${ser})`);
    setup.push(`  ${ser}.begin(9600);  // 모듈 통신 속도에 맞추세요`);
    loop.push(`  while (${ser}.available()) Serial.write(${ser}.read());  // 모듈이 보낸 내용을 PC로`);
  }
  const trig = byRole(["trig"])[0];
  const echo = byRole(["echo"])[0];
  if (trig && echo) {
    const t = pinConst(trig);
    const e = pinConst(echo);
    setup.push(`  pinMode(${t}, OUTPUT);`, `  pinMode(${e}, INPUT);`);
    loop.push(
      `  digitalWrite(${t}, LOW); delayMicroseconds(2);`,
      `  digitalWrite(${t}, HIGH); delayMicroseconds(10);`,
      `  digitalWrite(${t}, LOW);`,
      `  long us = pulseIn(${e}, HIGH, 30000);  // 최대 30ms 기다림`,
      `  float cm = us / 58.0;`,
    );
    prints.push(["거리(cm)", "cm"]);
  }
  const ea = byRole(["enc_a"])[0];
  const eb = byRole(["enc_b"])[0];
  if (ea && eb) {
    const a = pinConst(ea);
    const b = pinConst(eb);
    globals.push("long position = 0;", "int lastA = HIGH;");
    setup.push(`  pinMode(${a}, INPUT_PULLUP);`, `  pinMode(${b}, INPUT_PULLUP);`);
    loop.push(`  int nowA = digitalRead(${a});`, "  if (nowA != lastA && nowA == LOW) {", `    position += (digitalRead(${b}) != nowA) ? 1 : -1;  // 방향 판단`, "  }", "  lastA = nowA;");
    prints.push(["위치", "position"]);
  }
  // 단일 핀들
  for (const r of gpio) {
    if (["sda", "scl", "mosi", "miso", "sck", "cs", "tx", "rx", "trig", "echo", "enc_a", "enc_b"].includes(r.role)) continue;
    const c = pinConst(r);
    // 변수 이름: val_do 처럼 접두어를 붙여 C++ 예약어(do, int ...)와 겹치지 않게
    const v = "val_" + c.replace(/_PIN$/, "").toLowerCase();
    switch (r.role) {
      case "analog":
        loop.push(`  int ${v} = analogRead(${c});  // 0~1023`);
        prints.push([r.module_pin, v]);
        break;
      case "digital_in":
      case "signal":
        setup.push(`  pinMode(${c}, INPUT);`);
        loop.push(`  int ${v} = digitalRead(${c});  // HIGH(1) 또는 LOW(0)`);
        prints.push([r.module_pin, v]);
        break;
      case "button":
        setup.push(`  pinMode(${c}, INPUT_PULLUP);`);
        loop.push(`  bool ${v} = (digitalRead(${c}) == LOW);  // 누르면 true`);
        prints.push([r.module_pin, v]);
        break;
      case "interrupt":
        globals.push(`volatile bool ${v}_flag = false;`, `void on_${v}() { ${v}_flag = true; }  // 인터럽트 함수는 짧게`);
        setup.push(`  pinMode(${c}, INPUT_PULLUP);`, `  attachInterrupt(digitalPinToInterrupt(${c}), on_${v}, FALLING);`);
        loop.push(`  if (${v}_flag) { ${v}_flag = false; Serial.println("${r.module_pin} 신호!"); }`);
        break;
      case "pwm":
        setup.push(`  pinMode(${c}, OUTPUT);`);
        loop.push(`  for (int v = 0; v <= 255; v += 15) { analogWrite(${c}, v); delay(30); }  // 0~255`);
        break;
      case "onewire":
        inc.add("#include <OneWire.h>  // 라이브러리: OneWire");
        globals.push(`OneWire ow(${c});`);
        setup.push('  Serial.println(ow.reset() ? "1-Wire 장치 응답 있음" : "1-Wire 장치 응답 없음 (배선·풀업 확인)");');
        break;
      case "single_wire":
        setup.push(`  // ${r.module_pin}: 전용 신호라 digitalRead로는 못 읽어요. 라이브러리(예: DHT sensor library)로 읽습니다.`);
        break;
      case "digital_out":
      case "other":
      default:
        setup.push(`  pinMode(${c}, OUTPUT);`);
        if (r.role === "other" || CONTROL_LABELS.has(normLabel(r.module_pin)))
          // 리셋·enable·DC 같은 제어 핀은 계속 깜빡이면 안 된다 → 한 번만 정하기
          setup.push(`  digitalWrite(${c}, HIGH);  // 제어 핀: 평소 상태는 라이브러리/데이터시트 확인`);
        else if (/LOW\s*=\s*(?:켜|ON|릴레이\s*ON)|액티브\s*로우|active[\s-]?low/i.test(r.note ?? "")) {
          // 액티브 로우 모듈(대부분의 릴레이): LOW = 켜짐. 켜지자마자 동작하지 않게 먼저 HIGH
          setup.push(`  digitalWrite(${c}, HIGH);  // 시작은 꺼짐 (이 모듈은 LOW = 켜짐)`);
          loop.push(`  digitalWrite(${c}, LOW);  delay(500);  // 켜기 (LOW)`, `  digitalWrite(${c}, HIGH); delay(500);  // 끄기 (HIGH)`);
        } else loop.push(`  digitalWrite(${c}, HIGH); delay(500);  // 켜기`, `  digitalWrite(${c}, LOW);  delay(500);  // 끄기`);
    }
  }
  if (opts.include) setup.push(`  // TODO: ${opts.libName ?? opts.include} 사용 코드는 아래 예제/스니펫을 참고하세요`);
  if (prints.length) {
    prints.forEach(([l, v], i) => loop.push(`  Serial.print("${i ? "  " : ""}${l.replace(/["\\]/g, "'")}="); Serial.print(${v});`));
    loop.push("  Serial.println();");
  }
  if (!loop.length) loop.push("  // 여기에 센서를 읽거나 동작시키는 코드를 넣어요");
  loop.push("  delay(200);");
  return ["// " + title + " — NU40DK 기본 뼈대 (핀 번호는 sensor_guide가 고른 값)", ...inc, "", ...globals, "", "void setup() {", ...setup, "}", "", "void loop() {", ...loop, "}"].join("\n");
}

/* ====================================================================== */
/* 5. sensor_guide 본체                                                      */
/* ====================================================================== */

export interface SensorGuideInput {
  sensor?: string;
  interface?: SensorInterface;
  module_pins?: string[];
  supply_voltage?: number;
  used_pins?: (string | number)[];
  purpose?: string;
  /** 연결 방법: auto(모듈에 Qwiic 커넥터가 있으면 Qwiic) | qwiic | header */
  connection?: "auto" | "qwiic" | "header";
}

export interface SensorGuideResult {
  text: string;
  plan: WiringPlan;
  known?: SensorEntry;
  rows: WireRow[];
  warnings: string[];
}

function slug(s: string): string {
  const v = s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return v || "module";
}

function interfaceGuide(ifaces: SensorInterface[]): string[] {
  const out: string[] = [];
  let files: string[] = [];
  try {
    files = listDocs()
      .map((d) => d.id)
      .filter((id) => id.startsWith("sensors/interfaces/"));
  } catch {
    files = [];
  }
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const syn: Record<string, string[]> = { onewire: ["onewire", "1wire"], "single-wire": ["singlewire", "dht"], ir: ["ir", "infrared"], pulse: ["pulse", "ultrasonic"], quadrature: ["quadrature", "encoder", "rotary"] };
  for (const iface of ifaces) {
    const wants = syn[iface] ?? [key(iface)];
    const id = files.find((f) => wants.some((w) => key(path.basename(f, ".md")) === w)) ?? files.find((f) => wants.some((w) => key(path.basename(f, ".md")).includes(w)));
    if (!id) continue;
    const md = readDoc(id);
    if (!md) continue;
    // 요약: 첫 문단 + '주의/전압' 섹션의 글머리표 3개 + 목차 (표는 빼고 짧게)
    const sections = md
      .replace(/^---\n[\s\S]*?\n---\n/, "")
      .replace(/^#\s+.+$/m, "")
      .split(/^(?=##\s)/m)
      .map((s) => ({ head: s.match(/^##\s+(.+)$/m)?.[1]?.trim() ?? "", body: s.replace(/^##\s+.+$/m, "").trim() }));
    const firstBody = sections.find((s) => s.body)?.body ?? "";
    const para = firstBody
      .split(/\n\s*\n/)
      .find((p) => !p.trim().startsWith("|"))
      ?.trim();
    const caution = sections.find((s) => /주의|전압|안전|caution|warning/i.test(s.head));
    const bullets = caution ? caution.body.split("\n").filter((l) => /^\s*[-*]\s/.test(l)).slice(0, 3) : [];
    const toc = sections.map((s) => s.head).filter(Boolean);
    out.push(
      [
        `**${iface} 일반 안내** (\`nu40://docs/${id}\`)`,
        para ? clip(para, 300) : "",
        bullets.length ? `${caution!.head}:\n${bullets.join("\n")}` : "",
        toc.length ? `더 읽을 거리: ${toc.join(" · ")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return out;
}

function interfacesFromRoles(roles: ModulePinRole[], explicit?: SensorInterface): SensorInterface[] {
  const s = new Set<SensorInterface>();
  if (explicit) s.add(explicit);
  for (const r of roles) {
    const m: Partial<Record<LabelRole, SensorInterface>> = {
      digital_in: "digital-in",
      button: "digital-in",
      digital_out: "digital-out",
      pwm: "pwm",
      analog: "analog",
      sda: "i2c",
      scl: "i2c",
      mosi: "spi",
      miso: "spi",
      sck: "spi",
      cs: "spi",
      tx: "uart",
      rx: "uart",
      trig: "pulse",
      echo: "pulse",
      enc_a: "quadrature",
      enc_b: "quadrature",
      onewire: "onewire",
      single_wire: "single-wire",
    };
    const v = m[r.role];
    if (v && !(explicit === "ir" && v === "digital-in")) s.add(v);
  }
  return [...s];
}

/** 카탈로그 module_pins 역할 → 내부 역할 */
function entryRole(role: string | undefined, ifaces: SensorInterface[]): LabelRole {
  switch (role) {
    case "vcc":
    case "gnd":
    case "sda":
    case "scl":
    case "mosi":
    case "miso":
    case "sck":
    case "cs":
    case "tx":
    case "rx":
    case "analog":
    case "trig":
    case "echo":
    case "other":
    case "nc":
      return role;
    case "digital":
    case "signal":
    default:
      return signalDirection(ifaces.find((i) => i !== "i2c" && i !== "spi" && i !== "uart" && i !== "analog") ?? ifaces[0], "");
  }
}

/** 검증 근거 한 줄: "검증: 컴파일 ✅ (예제 imu · 2026-12-04 · nucode:nrf52 1.0.2) / 실제 보드 ⚠️ 미확인" */
export function verificationText(e: SensorEntry): string {
  const v = e.verified ?? { compile: false, hardware: false };
  const c = [v.compile_method, v.compile_date, v.core].filter(Boolean).join(" · ");
  const h = [v.hardware_date, v.hardware_board].filter(Boolean).join(" · ");
  return `검증: 컴파일 ${v.compile ? `✅${c ? ` (${c})` : ""}` : "⚠️ 미확인"} / 실제 보드 ${v.hardware ? `✅${h ? ` (${h})` : ""}` : "⚠️ 미확인 (실제 배선으로 동작을 확인한 기록 없음)"}`;
}

/** 출처 한 줄: 문자열 또는 {title, section} */
export function sourceText(s: string | { title: string; url?: string; section?: string }): string {
  if (typeof s === "string") return s;
  return `${s.title}${s.section ? ` ${s.section}` : ""}`;
}

function boardLabel(b: number | string, analog?: string | null): string {
  if (typeof b !== "number") return b;
  const p = resolvePin(b);
  if (!p) return String(b);
  return analog || p.analog ? `**${p.analog} (=${b})** ${p.name}` : `**${b}** ${p.name}`;
}

/** Qwiic 케이블 선 (표준 색: 검정 GND, 빨강 3.3V, 파랑 SDA, 노랑 SCL) */
function qwiicCell(r: WireRow): string {
  if (r.role === "vcc") return "**Qwiic 3V3** (빨간 선)";
  if (r.role === "gnd") return "**Qwiic GND** (검은 선)";
  if (r.role === "sda") return `**Qwiic SDA** (파란 선, =${r.board})`;
  return `**Qwiic SCL** (노란 선, =${r.board})`;
}

function wiringTable(rows: WireRow[]): string {
  return mdTable(
    ["모듈 핀", "보드 핀", "위치 (USB 위쪽 기준)", "역할"],
    rows.map((r) => {
      if (r.qwiic) return [`\`${r.module_pin}\``, qwiicCell(r), "Qwiic 커넥터 (케이블)", r.role === "sda" || r.role === "scl" ? `I2C ${r.role.toUpperCase()}` : r.note];
      const p = typeof r.board === "number" ? resolvePin(r.board) : r.board !== "-" ? resolvePin(String(r.board)) : undefined;
      return [`\`${r.module_pin}\``, r.board === "-" ? "—" : boardLabel(r.board, r.analog) + (r.changed ? " 🔁" : ""), p ? pinPositionShort(p) : "-", r.note];
    }),
  );
}

export function buildSensorGuide(input: SensorGuideInput): SensorGuideResult {
  const used = input.used_pins ?? [];
  const words = [input.sensor, input.purpose].filter(Boolean).join(" ");
  const match = matchSensor(input.sensor);
  // 이름이 비슷하다는 추측(probable)은 학생이 읽어 준 핀 이름과 맞을 때만 받아들인다
  if (match.entry && match.confidence === "probable" && input.module_pins?.length && !pinsCompatible(input.module_pins, match.entry)) {
    match.candidates = [match.entry, ...match.candidates.filter((c) => c !== match.entry)];
    match.entry = undefined;
    match.confidence = "none";
  }
  const known = match.entry;
  const warnings: string[] = [];
  const safety: string[] = [];
  const out: string[] = [];
  let rows: WireRow[] = [];
  let busNames: Record<string, string> = {};
  let title: string;
  let moduleId: string;
  let modulePins: string[];
  let ifaces: SensorInterface[] = [];
  let pinHints: { label: string; hint: string }[] = [];
  const supply = input.supply_voltage;

  if (known) {
    /* ---------------- 카탈로그에 있는 센서 ---------------- */
    title = known.name;
    moduleId = slug(known.id);
    ifaces = [...(known.interface ?? [])];
    if (input.interface && !ifaces.includes(input.interface)) ifaces.unshift(input.interface);
    // 3.3V로 동작한다고 확인된 센서는 학생이 '5V'라고 해도 3V3에 연결한다 (그래야 출력 신호도 3.3V 이하라 안전)
    const vcc: "3V3" | "VBUS" =
      known.works_at_3v3 === "no" || known.supply?.recommended === "VBUS" ? "VBUS" : known.works_at_3v3 === "yes" ? "3V3" : (supply ?? 0) > 3.6 ? "VBUS" : "3V3";
    const entryPins = known.module_pins ?? [];
    const labels = input.module_pins?.length ? input.module_pins : entryPins.length ? entryPins.map((p) => p.name) : (known.default_wiring ?? []).map((w) => w.module_pin);
    modulePins = labels;
    const userRoles: ModulePinRole[] = input.module_pins?.length ? inferPinRoles(labels, ifaces[0], words) : labels.map((l) => ({ label: l, role: entryRole(entryPins.find((p) => p.name === l)?.role, ifaces) }));
    if (input.module_pins?.length) pinHints = userRoles.filter((r) => r.hint && r.role !== "vcc" && r.role !== "gnd").map((r) => ({ label: r.label, hint: r.hint! }));
    // 기본 배선을 먼저 적용하고, 겹치거나 금지된 핀만 다시 배정
    const usedSet = new Set<number>();
    for (const u of used) {
      const p = resolvePin(u);
      if (p?.arduino_pin != null) usedSet.add(p.arduino_pin);
    }
    const pm = pinmap();
    const sharedBus = new Set<number>([...(pm.buses?.i2c ?? []).flatMap((b) => [b.sda, b.scl]), ...(pm.buses?.spi ?? []).flatMap((b) => [b.mosi, b.miso, b.sck])]);
    const findWiring = (label: string, role: LabelRole) => {
      const w = known.default_wiring ?? [];
      const byName = w.find((x) => normLabel(x.module_pin) === normLabel(label));
      if (byName) return byName;
      // 학생 모듈의 핀 이름이 카탈로그와 다르면 역할로 맞추기
      const ep = entryPins.find((p) => entryRole(p.role, ifaces) === role || (role === "vcc" && p.role === "vcc") || (role === "gnd" && p.role === "gnd"));
      return ep ? w.find((x) => normLabel(x.module_pin) === normLabel(ep.name)) : undefined;
    };
    const pending: number[] = [];
    const oldPin = new Map<number, number>();
    rows = userRoles.map((r, i) => {
      const w = findWiring(r.label, r.role);
      const row: WireRow = { module_pin: r.label, role: r.role, board: "-", note: w?.note ?? ROLE_KO[r.role] };
      if (r.role === "vcc") {
        const cat = w && typeof w.board === "string" ? (w.board === "VIN" ? "VBUS" : w.board) : undefined;
        // 카탈로그가 전원을 나눠 둔 경우(예: 릴레이 VCC→3V3, JD-VCC→VBUS)는 그대로 따른다
        const splitSupply = labels.some(
          (l) => normLabel(l) !== normLabel(r.label) && (known.default_wiring ?? []).some((x) => normLabel(x.module_pin) === normLabel(l) && (x.board === "VBUS" || x.board === "VIN")),
        );
        row.board = cat && (cat === "VBUS" || splitSupply || vcc !== "VBUS") ? cat : vcc;
        // 카탈로그 배선을 바꿨으면 카탈로그 메모(예: '3.3V로 해야…')는 맞지 않으니 쓰지 않는다
        if (cat && row.board !== cat) row.note = row.board === "VBUS" ? "전원 5V (USB VBUS)" : "전원 3.3V";
      } else if (r.role === "gnd") row.board = "GND";
      else if (w && typeof w.board === "number") {
        const p = resolvePin(w.board);
        const collide = usedSet.has(w.board) && !(BUS_SHARED_ROLES.has(r.role) && sharedBus.has(w.board));
        if (!p || p.status === "reserved" || p.status === "onboard" || collide) {
          pending.push(i);
          row.changed = true;
          oldPin.set(i, w.board);
          warnings.push(`🔁 기본 배선의 ${w.board}번 핀이 ${collide ? "이미 사용 중" : p?.status === "onboard" ? "보드의 LED·버튼이 쓰는 핀" : "사용 금지 핀"}이라 다른 핀으로 바꿨어요 (${r.label}).`);
        } else {
          row.board = w.board;
          row.analog = p.analog && r.role === "analog" ? p.analog : null;
          // I2C/SPI 버스 핀을 원래 용도로 쓰는 'caution'은 정상 (예: 26/27은 I2C 전용)
          const intended = p.status === "caution" && BUS_SHARED_ROLES.has(r.role);
          if (p.status !== "free" && !intended) warnings.push(`⚠️ ${r.label} → ${w.board}: ${p.restrictions ?? p.status}`);
          usedSet.add(w.board);
        }
      } else if (w && typeof w.board === "string") row.board = w.board;
      else if (r.role !== "nc") pending.push(i);
      return row;
    });
    if (pending.length) {
      const sub = planWiring(
        pending.map((i) => userRoles[i]),
        [...usedSet],
        vcc,
      );
      sub.rows.forEach((sr, k) => {
        const i = pending[k];
        // 카탈로그 메모에 옛 핀 번호가 있으면 새 핀 번호로 (예: 'Echo─1kΩ─42─2kΩ─GND' → 41)
        const old = oldPin.get(i);
        const note = rows[i].note && old !== undefined && typeof sr.board === "number" ? rows[i].note!.replace(new RegExp(`(?<![\\d.])${old}(?![\\d.])`, "g"), String(sr.board)) : rows[i].note;
        rows[i] = { ...sr, changed: rows[i].changed, note: note ?? sr.note };
      });
      warnings.push(...sub.warnings);
      busNames = sub.busNames;
    }
    if (pm.buses?.uart?.[0]) busNames.uart = busNames.uart ?? pm.buses.uart[0].serial;
  } else {
    /* ---------------- 카탈로그에 없는 센서 ---------------- */
    const iface = input.interface ?? (input.module_pins?.length ? undefined : inferInterfaceFromText(words));
    let labels = input.module_pins?.filter((s) => String(s).trim()) ?? [];
    let assumed = false;
    if (!labels.length) {
      if (iface) labels = /joystick|조이스틱/i.test(words) ? ["GND", "+5V", "VRx", "VRy", "SW"] : [...IFACE_TEMPLATE[iface]];
      else labels = ["VCC", "GND", "S"];
      assumed = true;
    }
    modulePins = labels;
    const roles = inferPinRoles(labels, iface ?? input.interface ?? inferInterfaceFromText(words), words);
    ifaces = interfacesFromRoles(roles, iface);
    const sig = labels.filter((_, i) => !["vcc", "gnd", "nc"].includes(roles[i].role));
    title = input.sensor?.trim() || `새 모듈 (${sig.join("·") || labels.join("·")})`;
    moduleId = slug(input.sensor ?? "module");
    const vcc: "3V3" | "VBUS" = (supply ?? 0) > 3.6 ? "VBUS" : "3V3";
    const plan = planWiring(roles, used, vcc);
    rows = plan.rows;
    busNames = plan.busNames;
    warnings.push(...plan.warnings);
    if (assumed)
      warnings.push(
        iface
          ? `⚠️ 모듈 핀 이름을 몰라서 ${iface} 모듈의 일반적인 핀 배치(${labels.join(", ")})로 가정했어요. 모듈에 인쇄된 핀 이름을 알려 주면 더 정확해져요.`
          : "⚠️ 센서 종류와 핀 이름을 몰라서 가장 흔한 3핀 디지털 모듈(VCC, GND, S)로 가정했어요. 모듈에 인쇄된 핀 이름(module_pins)을 꼭 확인해 주세요.",
      );
    const guessed = roles.filter((r) => r.guessed && r.role !== "vcc" && r.role !== "gnd");
    if (guessed.length && !assumed) warnings.push(`⚠️ 추측한 핀: ${guessed.map((g) => `${g.label}→${ROLE_KO[g.role]}`).join(", ")} — 모듈 설명서나 판매 페이지로 확인하세요.`);
    const unknownRoles = roles.filter((r) => r.role === "other" && r.guessed);
    if (unknownRoles.length) warnings.push(`⚠️ 처음 보는 핀 이름: ${unknownRoles.map((r) => r.label).join(", ")} — 보드에 연결하지 않았어요. 역할을 확인한 뒤 다시 물어보세요.`);
    pinHints = roles.filter((r) => r.hint && r.role !== "vcc" && r.role !== "gnd").map((r) => ({ label: r.label, hint: r.hint! }));
  }

  /* ---------------- 안전 점검 ---------------- */
  const vccRow = rows.find((r) => r.role === "vcc" && r.board !== "-");
  const vccBoard = vccRow ? String(vccRow.board) : undefined;
  // 카탈로그 센서는 needs_level_shift(출력 신호가 5V가 되는지)를 따른다. 예: PIR(HC-SR501)은 5V 전원이지만 출력은 3.3V
  const highSupply = known
    ? known.needs_level_shift === true || (vccBoard === "VBUS" && known.needs_level_shift !== false)
    : (supply ?? 0) > 3.6 || vccBoard === "VBUS";
  const inputsToBoard = rows.filter((r) => typeof r.board === "number" && ["digital_in", "analog", "echo", "miso", "tx", "sda", "scl", "onewire", "single_wire", "interrupt", "signal", "button", "enc_a", "enc_b"].includes(r.role));
  if (known) {
    const s = known.supply;
    if (known.works_at_3v3 === "yes") {
      if (vccBoard === "VBUS") safety.push(`✅ 3.3V에서도 동작하는 모듈이지만 기본 배선은 VCC를 **VBUS(USB 5V)**에 연결해요 (모듈 전원 범위 ${s?.min_v ?? "?"}~${s?.max_v ?? "?"}V).`);
      else safety.push(`✅ 3.3V에서 동작해요 → VCC는 **3V3** 핀에 연결 (모듈 전원 범위 ${s?.min_v ?? "?"}~${s?.max_v ?? "?"}V)`);
      if ((supply ?? 0) > 3.6 && vccBoard !== "VBUS")
        safety.push(`💡 ${supply}V 모듈이라고 알려 줬지만, 이 모듈은 3.3V에서도 잘 동작해요. **3V3**에 연결해야 모듈이 보드로 보내는 신호도 3.3V를 넘지 않아 안전해요.`);
    }
    else if (known.works_at_3v3 === "maybe")
      safety.push(
        vccRow?.board === "VBUS"
          ? `⚠️ 전원 범위가 ${s?.min_v ?? "?"}~${s?.max_v ?? "?"}V라 VCC는 **VBUS(USB 5V)**에 연결했어요.${inputsToBoard.length ? " 보드로 들어오는 신호가 3.3V를 넘지 않는지 꼭 확인하세요." : ""}`
          : `⚠️ 3.3V 동작이 확실하지 않아요 (전원 범위 ${s?.min_v ?? "?"}~${s?.max_v ?? "?"}V). 먼저 3V3로 시험하고, 안 되면 강사에게 확인하세요.`,
      );
    else
      safety.push(
        known.needs_level_shift === false
          ? `⚠️ 이 모듈은 5V 전원이 필요해요 → VCC는 **VBUS(USB 5V)**. 신호선은 3.3V라 보드 핀에 바로 연결해도 돼요.`
          : `⛔ 이 모듈은 5V 전원이 필요해요 → VCC는 **VBUS(USB 5V)**. 모듈에서 보드로 오는 신호는 3.3V로 낮춰야 합니다.`,
      );
    // 릴레이: 3핀(VCC/GND/IN) 모듈은 JD-VCC 점퍼가 없어 카탈로그의 '전원 나누기' 방법을 쓸 수 없다
    if (/relay|릴레이/i.test(known.id + " " + known.name) && vccBoard === "VBUS" && !rows.some((r) => /^JD-?VCC$/i.test(r.module_pin)))
      safety.push(
        "⚠️ JD-VCC 핀이 없는 릴레이 모듈이라 VCC를 5V(VBUS)에 연결했어요. 이런 모듈은 보드의 HIGH(3.3V)로 릴레이가 완전히 꺼지지 않을 수 있어요. 꺼지지 않으면 강사에게 알려 **HIGH = 켜짐(하이 레벨 트리거)** 모듈이나 JD-VCC 점퍼가 있는 모듈로 바꾸세요.",
      );
    if (known.needs_level_shift) safety.push("⛔ 출력 신호가 5V가 될 수 있어요 → 분압 저항(예: 10kΩ+20kΩ)이나 레벨 시프터를 거쳐 연결하세요.");
    const addrs = (known.i2c_addresses ?? []).map((a) => parseI2cAddress(a)).filter((a): a is number => a !== undefined);
    const sel = known.i2c_address_select;
    const selRow = sel ? rows.find((r) => normLabel(r.module_pin) === normLabel(sel.pin)) : undefined;
    if (sel && selRow) {
      // 주소 선택 핀이 배선표에 있으면: 연결한 곳으로 실제 주소가 정해진다 (코드 주소만 바꿔서는 안 바뀜)
      const level = selRow.board === "GND" ? "low" : selRow.board === "-" ? "none" : "high";
      const addr = level === "high" ? sel.high : level === "low" ? sel.low : sel.default;
      if (parseI2cAddress(addr) === ONBOARD_CHARGER_ADDR)
        safety.push(`⛔ 이 연결이면 I2C 주소가 **${addr}** → 보드 충전 IC(BQ25186, 0x6A)와 겹쳐요. **${sel.pin}${josa(sel.pin, "을", "를")} 3V3에 연결**해 ${sel.high}로 바꾸세요${sel.alt ? ` (또는 ${sel.alt})` : ""}.`);
      else
        safety.push(
          `🧭 I2C 주소 **${addr}**: ${sel.pin} → ${selRow.board} 선이 주소를 정해요${sel.alt ? ` (다른 방법: ${sel.alt})` : ""}. 코드도 ${addr}로 쓰세요. ⚠️ 코드의 주소만 바꾸면 모듈 주소는 그대로예요.`,
        );
    } else if (addrs.includes(ONBOARD_CHARGER_ADDR)) {
      const others = addrs.filter((a) => a !== ONBOARD_CHARGER_ADDR).map(hex);
      safety.push(`⚠️ 이 센서의 I2C 주소 0x6A는 보드 충전 IC(BQ25186)와 겹쳐요 → ${others.length ? `주소 점퍼(SA0/SDO/ADDR)로 **${others.join(" 또는 ")}** 로 바꾸고 코드의 주소도 같이 바꾸세요` : "주소를 바꿀 수 있는지 모듈 설명서를 확인하세요"}.`);
    }
  } else {
    if (!rows.some((r) => r.role === "vcc")) safety.push("💡 전원(VCC) 핀이 없는 모듈이에요 → 신호 핀과 **GND**만 연결하면 돼요.");
    else if (supply === undefined) safety.push("💡 VCC는 먼저 **3V3** 핀에 연결하세요. 모듈에 '5V'라고만 적혀 있어도 3.3V로 동작하는 경우가 많고, 그래야 출력 신호도 3.3V를 넘지 않아요. 꼭 5V가 필요하면 supply_voltage=5로 다시 물어보세요.");
    else if (supply <= 3.6) safety.push(`✅ ${supply}V 모듈 → VCC는 **3V3** 핀. 신호 전압도 3.3V 이하라 안전해요.`);
    else if (supply <= 5.5) safety.push(`⚠️ ${supply}V 모듈 → VCC는 **VBUS(USB 5V)** 에 연결합니다. VBUS는 전원용으로만 쓰세요.`);
    else safety.push(`⛔ ${supply}V는 보드에서 줄 수 없어요. 외부 전원을 쓰고 **GND를 보드와 공통**으로 연결하세요.`);
  }
  const isI2c = ifaces.includes("i2c") || rows.some((r) => r.role === "sda" || r.role === "scl");
  const knownAddrs = (known?.i2c_addresses ?? []).map((a) => parseI2cAddress(a)).filter((a): a is number => a !== undefined);
  if (isI2c && !knownAddrs.includes(ONBOARD_CHARGER_ADDR))
    safety.push(
      known
        ? "💡 I2C 스캐너를 돌리면 이 센서 말고 **0x6A**도 보여요. 보드에 붙어 있는 충전 IC(BQ25186)라 정상이에요."
        : "💡 I2C 스캐너를 돌리면 **0x6A**가 항상 보여요. 보드에 붙어 있는 충전 IC(BQ25186)라 정상이에요. 내 센서 주소가 0x6A라면 주소 점퍼(SA0/SDO/ADDR)로 다른 주소(보통 0x6B)로 바꿔서 쓰세요.",
    );
  if (highSupply && inputsToBoard.length) {
    safety.push(`⛔ 5V로 동작하는 모듈의 출력(${inputsToBoard.map((r) => r.module_pin).join(", ")})을 보드 핀에 바로 넣으면 고장 날 수 있어요 → 분압 저항/레벨 시프터 필요 (NU40DK 핀은 최대 3.3V).`);
    const ao = inputsToBoard.filter((r) => r.role === "analog");
    if (ao.length) safety.push(`⛔ 아날로그 출력(${ao.map((r) => r.module_pin).join(", ")})이 3.3V를 넘을 수 있어요. VCC를 3V3로 바꾸거나 10kΩ/20kΩ 분압으로 낮추세요.`);
    if (inputsToBoard.some((r) => r.role === "sda" || r.role === "scl")) safety.push("⚠️ 5V I2C 모듈은 풀업 저항이 5V에 걸려 있을 수 있어요 → I2C 레벨 시프터 사용 권장.");
  }
  if (/모터|motor|릴레이|relay|솔레노이드|solenoid|펌프|pump|고출력|high ?power/i.test(words + " " + (known?.name ?? "")) && !(known && known.category === "actuator" && known.cautions?.length))
    safety.push("⛔ 모터·릴레이 코일·펌프는 GPIO로 직접 구동하지 마세요. 드라이버 모듈(트랜지스터/모터 드라이버)을 쓰고 GND는 공통으로.");
  const unconnected = rows.filter((r) => r.board === "-" && !["nc", "vcc", "other"].includes(r.role));
  if (unconnected.length) warnings.push(`⚠️ 핀을 배정하지 못한 모듈 핀: ${unconnected.map((r) => r.module_pin).join(", ")}`);
  const otherRows = rows.filter((r) => r.role === "other" && r.board === "-");
  if (otherRows.length && known) warnings.push(`💡 ${otherRows.map((r) => r.module_pin).join(", ")}: 보드에 연결하지 않아도 되는 핀이에요 (카탈로그 설명 참고).`);

  /* ---------------- Qwiic 커넥터 ---------------- */
  // 모듈에 Qwiic 커넥터가 있으면(카탈로그 qwiic=true) 케이블 하나로 연결하는 것이 기본.
  // 보드 Qwiic 커넥터는 I2C 26/27과 같은 선이고 전원은 3.3V뿐이라, 5V(VBUS) 모듈과 다른 핀으로 옮긴 SDA/SCL은 제외.
  const wantQwiic = input.connection === "qwiic" || (input.connection !== "header" && !!known?.qwiic);
  const qbus = (() => {
    try {
      return pinmap().buses?.i2c?.find((b) => b.qwiic);
    } catch {
      return undefined;
    }
  })();
  const useQwiic =
    wantQwiic &&
    isI2c &&
    !!qbus &&
    vccBoard !== "VBUS" &&
    rows.some((r) => r.role === "sda" && r.board === qbus.sda) &&
    rows.some((r) => r.role === "scl" && r.board === qbus.scl);
  if (useQwiic) {
    const qp = known?.qwiic_power_pin;
    for (const r of rows)
      if (["vcc", "gnd", "sda", "scl"].includes(r.role) && r.board !== "-") {
        r.qwiic = true;
        // Qwiic 전원(빨간 선)은 VCC가 아니라 모듈의 3.3V 핀으로 들어가는 모듈이 있다 (예: NU-IMU)
        if (r.role === "vcc" && qp && normLabel(qp) !== normLabel(r.module_pin)) {
          r.note = `Qwiic 전원 3.3V (모듈 ${qp} 핀 · ${r.module_pin}은 비워 둠)`;
          r.module_pin = qp;
        }
      }
    // 이름이 같은 '연결 안 함' 줄은 지운다 (예: NU-IMU '3.3V')
    rows = rows.filter((r) => !(r.board === "-" && rows.some((x) => x !== r && x.qwiic && normLabel(x.module_pin) === normLabel(r.module_pin))));
    if (qp && !modulePins.some((p) => normLabel(p) === normLabel(qp))) modulePins = [...modulePins, qp];
  } else if (wantQwiic)
    warnings.push(
      !isI2c
        ? "⚠️ Qwiic 커넥터는 I2C 모듈 전용이라 헤더 핀으로 안내했어요."
        : vccBoard === "VBUS"
          ? "⚠️ 보드의 Qwiic 커넥터 전원은 3.3V뿐이라, 5V 전원이 필요한 이 모듈은 헤더 핀으로 안내했어요."
          : "⚠️ SDA/SCL이 기본 I2C 핀(26/27)이 아니라 Qwiic 커넥터를 쓸 수 없어요. 헤더 핀으로 안내했어요.",
    );
  // Qwiic 케이블 말고 따로 꽂아야 하는 선 (예: NU-IMU 주소 선택 SDO → 3V3)
  const qwiicExtra = useQwiic ? rows.filter((r) => !r.qwiic && r.board !== "-" && r.role !== "nc") : [];
  const extraText = qwiicExtra.map((r) => `${r.module_pin} → ${r.board}`).join(", ");

  /* ---------------- 결과 조립 ---------------- */
  const head = known
    ? `## 🔌 ${known.name}${known.name_en ? ` (${known.name_en})` : ""} — NU40DK 연결 안내\n${match.confidence === "probable" ? `💡 '${input.sensor}'를 **${known.name}**(\`${known.id}\`)로 이해했어요. 다른 센서라면 정확한 모델명을 알려 주세요.${match.candidates.length > 1 ? ` (다른 후보: ${match.candidates.filter((c) => c !== known).slice(0, 3).map((c) => `${c.name} → sensor="${c.id}"`).join(", ")})` : ""}\n` : ""}✅ 누코드 센서 목록에 있는 센서예요 · ${verificationText(known)}`
    : `## 🔌 ${title} — NU40DK 연결 안내 (목록에 없는 센서)\n💡 누코드 센서 목록에는 없지만, 핀 이름과 인터페이스(${ifaces.join(", ") || "?"})로 안내할게요. 아래 **확인 체크리스트**를 꼭 함께 보세요.`;
  out.push(head);
  if (!known && match.candidates.length) out.push(`🔎 혹시 이 센서인가요? ${match.candidates.slice(0, 4).map((c) => `${c.name}(\`${c.id}\`)`).join(", ")} → 맞으면 sensor_guide(sensor="id")로 다시 물어보세요.`);
  if (!known && input.module_pins?.length) {
    const same = samePinLayout(input.module_pins).filter((e) => !match.candidates.includes(e));
    if (same.length) out.push(`🧩 핀 구성이 같은 목록 센서: ${same.slice(0, 6).map((c) => `${c.name}(\`${c.id}\`)`).join(", ")} — 생김새가 비슷하면 그 센서일 수 있어요.`);
  }
  if (useQwiic)
    out.push(
      [
        qwiicExtra.length
          ? `🔗 **Qwiic 케이블 + 점퍼선 ${qwiicExtra.length}개(${extraText})로 연결하세요.** 모듈의 Qwiic 커넥터와 보드의 Qwiic 커넥터(보드 가운데 오른쪽, BATT 커넥터 아래 흰색 4핀)를 케이블로 꽂으면 전원 3.3V·GND·SDA·SCL이 한 번에 연결돼요. **${extraText}** 선은 케이블에 없으니 따로 꽂아야 해요. 케이블은 USB를 뽑은 상태에서 꽂으세요.`
          : "🔗 **Qwiic 케이블 하나로 연결하세요.** 모듈의 Qwiic 커넥터와 보드의 Qwiic 커넥터(보드 가운데 오른쪽, BATT 커넥터 아래 흰색 4핀)를 케이블로 꽂으면 아래 4개가 한 번에 연결돼요. 점퍼선·납땜이 필요 없고 전원은 3.3V예요. 케이블은 USB를 뽑은 상태에서 꽂으세요.",
        `💡 Qwiic 케이블이 없을 때만 헤더 핀으로: VCC→3V3, GND→GND, SDA→${qbus!.sda}, SCL→${qbus!.scl}${qwiicExtra.length ? `, ${extraText}` : ""} (sensor_guide(connection="header")로 다시 물어보면 헤더 배선도를 그려 줘요).`,
      ].join("\n"),
    );
  else if (known?.qwiic && isI2c) out.push('💡 이 모듈은 **Qwiic 케이블**로도 연결할 수 있어요 (점퍼선 없이 케이블 하나) → sensor_guide(connection="qwiic")');
  out.push("### 1. 배선", wiringTable(rows));
  if (pinHints.length) out.push("💡 핀 설명 (누코드 핀 이름표)\n" + pinHints.map((h) => `- \`${h.label}\`: ${clip(h.hint, 160)}`).join("\n"));
  if (warnings.length) out.push([...new Set(warnings)].join("\n"));
  out.push("### 2. 전원·안전", safety.join("\n"));

  let libInclude: string | undefined;
  let libName: string | undefined;
  if (known) {
    const lib = known.library;
    if (lib) {
      libInclude = lib.include;
      libName = lib.name;
      let allow: ReturnType<typeof libraries> = [];
      try {
        allow = libraries();
      } catch {
        allow = [];
      }
      const allowed = allow.some((l) => l.name.toLowerCase() === lib.name.toLowerCase());
      out.push(
        [
          "### 3. 라이브러리",
          `- \`${lib.name}\`${lib.version ? ` ${lib.version}` : ""} → \`#include <${lib.include}>\` · NU40DK 컴파일 ${lib.verified_compile ? "✅ 확인" : "⚠️ 미확인"}`,
          !allow.length || allowed
            ? `- 설치: install_library 도구로 \`${lib.name}\` 설치 (학생 확인 필요)${allowed ? " · 허용 목록 ✅" : ""}`
            : `- ⚠️ 설치 허용 목록(nu40://libraries)에 없는 라이브러리예요. install_library 전에 강사에게 확인하세요.`,
          lib.alternatives?.length ? `- 함께/대신 쓰는 라이브러리: ${lib.alternatives.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } else out.push("### 3. 라이브러리\n- 필요 없음 (기본 함수 digitalRead/analogRead/analogWrite로 충분)");
  } else {
    const libHint: string[] = [];
    if (ifaces.includes("i2c") || ifaces.includes("spi")) libHint.push("- I2C/SPI 센서는 보통 칩 전용 라이브러리가 필요해요. 칩 이름을 확인한 뒤 nu40://libraries 허용 목록에서 찾아보세요.");
    if (ifaces.includes("onewire")) libHint.push("- 1-Wire: `OneWire` (+ DS18B20이면 `DallasTemperature`)");
    if (ifaces.includes("single-wire")) libHint.push("- DHT 계열이면 `DHT sensor library`");
    if (!libHint.length) libHint.push("- 대부분 기본 함수(digitalRead/analogRead/analogWrite)로 충분해요.");
    out.push("### 3. 라이브러리\n" + libHint.join("\n"));
  }

  // 코드: 검증 예제가 있고 핀이 그대로면 예제 코드가 곧 '고른 핀으로 된 스케치'. 아니면 뼈대 + 참고 코드
  const code: string[] = ["### 4. 코드"];
  const changed = rows.filter((r) => r.changed);
  const ex = known?.example
    ? (() => {
        try {
          return exampleByName(known.example!);
        } catch {
          return undefined;
        }
      })()
    : undefined;
  const exCode = ex ? (() => {
        try {
          return fs.readFileSync(ex.ino, "utf8").trim();
        } catch {
          return undefined;
        }
      })()
    : undefined;
  if (known?.example) code.push(ex ? `- 검증 예제: \`${ex.name}\` (${ex.title}) → open_example 도구 또는 \`nu40://examples/${ex.name}\`${ex.verified.compile || ex.verified.hardware ? ` · 컴파일 ${ex.verified.compile ? "✅" : "—"} / 실보드 ${ex.verified.hardware ? "✅" : "—"}` : ""}` :`- 예제 \`${known.example}\` (아직 예제 폴더에 없음)`);
  const remapNote = changed.length
    ? ` — ⚠️ 핀이 바뀌었으니 코드의 핀 번호를 배선 표 값(${changed.map((r) => `${r.module_pin}→${r.board}`).join(", ")})으로 고쳐 쓰세요`
    : " — 💡 핀 번호는 위 배선 표와 같은지 확인하세요";
  // 예제 코드가 배선 표의 핀 번호를 실제로 쓰는지 확인 (버스 핀은 Wire/SPI/Serial1 기본이라 제외)
  const exMatchesPins =
    !!exCode &&
    rows
      .filter((r) => typeof r.board === "number" && !["sda", "scl", "mosi", "miso", "sck", "tx", "rx"].includes(r.role))
      .every((r) => new RegExp(`\\b(${r.board}${r.analog ? `|${r.analog}` : ""})\\b`).test(exCode));
  if (exCode && !changed.length && exMatchesPins && exCode.length <= 2600) {
    code.push("**검증 예제 코드** (배선 표의 핀 그대로 — 이 코드로 시작하세요)", "```cpp", exCode, "```");
  } else {
    const usesI2c = rows.some((r) => r.role === "sda");
    code.push("**기본 뼈대** (고른 핀으로 작성)", "```cpp", sketchSkeleton(title, rows, { include: libInclude, libName, busNames, i2cScan: usesI2c && !known }), "```");
    if (known?.snippet) code.push(`**참고 스니펫 (카탈로그)**${remapNote}`, "```cpp", clip(known.snippet.trim(), 1200), "```");
    else if (exCode) code.push(`**참고: 검증 예제 코드**${remapNote}`, "```cpp", clip(exCode, 1800), "```");
  }
  out.push(code.join("\n"));

  // 주의·팁
  const notes: string[] = [];
  if (known) {
    for (const c of known.cautions ?? []) notes.push(`- ⚠️ ${c}`);
    if (known.beginner_tip) notes.push(`- 💡 ${known.beginner_tip}`);
    if (known.uno_conversion) notes.push(`- 🔁 Uno 매뉴얼 변환: ${known.uno_conversion}`);
    if (known.ideas?.length) notes.push(`- 🎨 응용: ${known.ideas.slice(0, 3).join(" / ")}`);
    for (const c of known.conflicts ?? []) notes.push(`- 🚧 알려진 충돌: ${c}`);
    const src = (known.source ?? []).map(sourceText).filter(Boolean);
    if (src.length) notes.push(`- 📚 근거: ${src.slice(0, 3).join(" · ")}`);
    if (notes.length) out.push("### 5. 주의·팁", notes.join("\n"));
  } else {
    const hasI2cScanner = (() => {
      try {
        return !!exampleByName("i2c_scanner");
      } catch {
        return false;
      }
    })();
    out.push(
      "### 5. 확인 체크리스트 (처음 보는 센서)",
      [
        "1. 🔍 모듈의 **칩(검은 IC) 위 글씨**와 기판 이름(KY-xxx, GY-xxx, HW-xxx 등)을 읽어 보세요 → 그 이름으로 find_sensor / sensor_guide를 다시 호출.",
        `2. 🧭 I2C 모듈이면 ${hasI2cScanner ? "예제 `i2c_scanner`(nu40://examples/i2c_scanner)" : "위 뼈대 코드의 I2C 스캔 부분"}을 업로드 → 나온 주소(예: 0x3C)를 i2c_lookup으로 확인.`,
        "3. 🔋 기판에 적힌 전압(3.3V / 5V / 3-5V)을 확인 → 5V 전용이면 supply_voltage=5로 다시 물어보기.",
        "4. 📄 '칩 이름 + datasheet'로 검색하거나 search_docs로 누코드 문서를 찾아 핀 역할을 확인.",
        "5. ✋ 확실하지 않은 핀은 연결하지 말고 강사에게 물어보기. 전원(VCC/GND)을 반대로 꽂으면 모듈이 망가질 수 있어요.",
      ].join("\n"),
    );
  }
  const guide = interfaceGuide(ifaces.slice(0, 2));
  if (guide.length) out.push("### 6. 인터페이스 안내", guide.join("\n\n"));
  else if (ifaces.length) out.push(`💡 인터페이스(${ifaces.join(", ")}) 일반 안내 문서는 search_docs(query="${ifaces[0]}", category="interfaces")로 찾을 수 있어요.`);

  // WiringPlan
  const plan: WiringPlan = {
    title: `${title} 배선 (NU40DK)`,
    modules: [
      {
        id: moduleId,
        label: title,
        pins: modulePins,
        // 카탈로그 센서는 핀 역할을 함께 넘긴다 → 'G'(초록 LED) 같은 짧은 이름을 GND로 오해하지 않음
        ...(known ? { sensor: known.id, roles: Object.fromEntries(rows.map((r) => [r.module_pin, r.role])) } : {}),
      },
    ],
    connections: rows
      .filter((r) => r.board !== "-")
      .map((r) => ({
        module: moduleId,
        module_pin: r.module_pin,
        // Qwiic 케이블은 render_wiring에서 "QWIIC_3V3" 같은 이름으로 그린다
        board_pin: r.qwiic ? `QWIIC_${r.role === "vcc" ? "3V3" : r.role === "gnd" ? "GND" : r.role.toUpperCase()}` : r.board,
        note: r.role === "analog" && r.analog ? `${r.note} (${r.analog})` : r.note,
      })),
    notes: [
      ...(useQwiic
        ? [
            qwiicExtra.length
              ? `🔗 Qwiic 케이블(전원 3.3V) + 점퍼선 ${extraText}. 케이블이 없으면 헤더: SDA→26, SCL→27`
              : "🔗 Qwiic 케이블 하나로 연결 (전원 3.3V, 점퍼선 필요 없음). 케이블이 없으면 헤더: SDA→26, SCL→27",
          ]
        : []),
      // 핀별 부품 연결법(예: 'Echo─1kΩ─42─2kΩ─GND')은 그림 메모 맨 앞에 — 배선도만 보고 연결하는 학생도 놓치지 않게
      ...rows.filter((r) => r.board !== "-" && r.note && /분압|저항|kΩ|레벨 ?시프터/i.test(r.note)).map((r) => `🔧 ${r.module_pin}: ${r.note}`),
      ...safety.filter((s) => s.startsWith("⛔") || s.startsWith("⚠️")).map((s) => s.replace(/\*\*/g, "")),
      ...(rows.some((r) => r.board === "-" && r.role !== "nc") ? ["연결하지 않은 핀이 있어요 — 표 참고"] : []),
    ]
      // render_wiring 입력 제한(메모 10개, 200자)에 맞춘다
      .map((n) => (n.length > 200 ? n.slice(0, 199) + "…" : n))
      .slice(0, 10),
  };
  if (!plan.notes?.length) delete plan.notes;
  out.push("### render_wiring 입력", "아래 JSON을 render_wiring에 그대로 넘기면 학생에게 배선도를 보여 줄 수 있어요.\n```json\n" + json(plan) + "\n```");
  out.push("➡️ 다음 순서: render_wiring(배선도 보여주기) → create_sketch → write_sketch(위 뼈대를 목적에 맞게 완성) → check_wiring → compile → upload → serial_read");
  return { text: out.filter(Boolean).join("\n\n"), plan, known, rows, warnings };
}

/* ====================================================================== */
/* 6. I2C 주소                                                               */
/* ====================================================================== */

interface AddrDevice {
  name: string;
  note?: string;
  sensor_id?: string;
  source: string;
}

const BUILTIN_I2C: Record<number, string[]> = {
  0x0d: ["QMC5883L 지자기(나침반)"],
  0x1e: ["HMC5883L 지자기(나침반)"],
  0x23: ["BH1750 조도 센서 (ADDR=LOW)"],
  0x27: ["PCF8574 I2C LCD 백팩 (1602/2004 LCD)"],
  0x29: ["VL53L0X 레이저 거리 센서", "TCS34725 컬러 센서"],
  0x38: ["AHT10/AHT20 온습도 센서"],
  0x39: ["APDS-9960 제스처·근접·컬러 센서"],
  0x3c: ["SSD1306 / SH1106 OLED 디스플레이"],
  0x3d: ["SSD1306 OLED 디스플레이 (주소 점퍼 변경)"],
  0x3f: ["PCF8574A I2C LCD 백팩"],
  0x40: ["INA219 전류 센서", "HTU21D / SHT21 온습도", "PCA9685 16채널 PWM(서보) 드라이버"],
  0x44: ["SHT30/SHT31 온습도 센서"],
  0x45: ["SHT30/SHT31 온습도 센서 (ADDR=HIGH)"],
  0x48: ["ADS1115/ADS1015 ADC", "TMP102 온도 센서", "PCF8591 ADC"],
  0x50: ["AT24Cxx EEPROM"],
  0x53: ["ADXL345 가속도 센서"],
  0x57: ["MAX30102 심박·산소포화도 센서", "AT24C32 EEPROM (DS3231 RTC 모듈)"],
  0x5a: ["MLX90614 비접촉 온도 센서", "CCS811 공기질 센서"],
  0x5c: ["BH1750 조도 센서 (ADDR=HIGH)", "AM2320 온습도"],
  0x62: ["SCD40/SCD41 CO2 센서"],
  0x68: ["MPU6050 / MPU9250 6·9축 IMU", "DS3231 / DS1307 RTC(시계)"],
  0x69: ["MPU6050 (AD0=HIGH)"],
  0x76: ["BME280 / BMP280 기압·온습도 센서 (SDO=LOW)"],
  0x77: ["BME280 / BMP280 (SDO=HIGH)", "BMP180 / BMP085 기압 센서"],
};

export function parseI2cAddress(a: string | number): number | undefined {
  if (typeof a === "number") return Number.isInteger(a) && a >= 0 && a <= 0xff ? a : undefined;
  const s = a.trim().toLowerCase();
  let m = s.match(/^0x([0-9a-f]{1,2})$/) || s.match(/^([0-9a-f]{1,2})h$/);
  if (m) return parseInt(m[1], 16);
  if (/^\d{1,3}$/.test(s)) {
    const n = parseInt(s, 10);
    return n <= 0xff ? n : undefined;
  }
  m = s.match(/^([0-9a-f]{1,2})$/);
  if (m) return parseInt(m[1], 16);
  return undefined;
}

function addrList(v: unknown): number[] {
  if (typeof v === "number") return [v];
  if (typeof v !== "string") return [];
  return v
    .split(/[\s,/|~]+|(?<=\w)-(?=0x)/i)
    .map((x) => parseI2cAddress(x))
    .filter((x): x is number => x !== undefined);
}

export function loadI2cAddresses(): Map<number, AddrDevice[]> {
  const map = new Map<number, AddrDevice[]>();
  const add = (addr: number, d: AddrDevice) => {
    const arr = map.get(addr) ?? [];
    if (!arr.some((x) => x.name === d.name)) arr.push(d);
    map.set(addr, arr);
  };
  const toDevices = (v: any, source: string): AddrDevice[] => {
    if (!v) return [];
    if (typeof v === "string") {
      // "BH1750 조도 센서 (bh1750)" 처럼 끝 괄호에 카탈로그 id를 적는 형식
      const m = v.match(/\(([a-z0-9][a-z0-9_-]*)\)\s*$/);
      return [{ name: v, sensor_id: m?.[1], source }];
    }
    if (Array.isArray(v)) return v.flatMap((x) => toDevices(x, source));
    if (typeof v === "object") {
      if (v.devices || v.device || v.candidates) return [...toDevices(v.devices ?? v.device ?? v.candidates, source)].map((d) => ({ ...d, note: d.note ?? v.note ?? v.notes }));
      const name = v.name ?? v.model ?? v.chip ?? v.title;
      if (typeof name === "string") return [{ name: [name, v.description ?? v.desc ?? ""].filter(Boolean).join(" — "), note: v.note ?? v.notes ?? v.condition, sensor_id: v.sensor_id ?? v.sensor ?? v.id ?? v.catalog, source }];
    }
    return [];
  };
  let roots: string[] = [];
  try {
    roots = allKnowledgeRoots();
  } catch {
    roots = [];
  }
  for (const root of roots) {
    const f = path.join(root, "sensors", "i2c-addresses.json");
    if (!fs.existsSync(f)) continue;
    let data: any;
    try {
      data = JSON.parse(fs.readFileSync(f, "utf8"));
    } catch {
      continue;
    }
    const src = "sensors/i2c-addresses.json";
    const handleArray = (arr: any[]) => {
      for (const e of arr) {
        if (!e || typeof e !== "object") continue;
        const addrs = addrList(e.address ?? e.addr ?? e.addresses?.join?.(",") ?? e.hex);
        const devs = toDevices(e.devices ?? e.device ?? e.candidates ?? e.names ?? (e.name ? { name: e.name, note: e.note, sensor_id: e.sensor_id ?? e.sensor ?? e.id } : undefined), src).map((d) => ({ ...d, note: d.note ?? e.note ?? e.notes }));
        for (const a of addrs) for (const d of devs) add(a, d);
      }
    };
    if (Array.isArray(data)) handleArray(data);
    else if (data && typeof data === "object") {
      const inner = data.addresses ?? data.devices ?? data.entries;
      if (Array.isArray(inner)) handleArray(inner);
      else {
        const obj = inner && typeof inner === "object" ? inner : data;
        for (const [k, v] of Object.entries(obj)) {
          const addrs = addrList(k);
          if (!addrs.length) continue;
          for (const a of addrs) for (const d of toDevices(v, src)) add(a, d);
        }
      }
    }
  }
  for (const [a, names] of Object.entries(BUILTIN_I2C)) for (const n of names) if (!(map.get(Number(a)) ?? []).length) add(Number(a), { name: n, source: "기본 목록" });
  return map;
}

const hex = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(2, "0");
/** NU40DK 온보드 충전 IC BQ25186 (I2C 26/27에 항상 연결) */
const ONBOARD_CHARGER_ADDR = 0x6a;

function safeSensors(): SensorEntry[] {
  try {
    return sensors();
  } catch {
    return [];
  }
}

function i2cLookupText(address: string | number): string {
  const a = parseI2cAddress(address);
  if (a === undefined) return `⚠️ '${address}'는 I2C 주소 형식이 아니에요. 예: "0x3C", "3C", 60`;
  const out: string[] = [`## I2C 주소 ${hex(a)} (10진수 ${a})`];
  if (typeof address === "string" && /^\d{2,3}$/.test(address.trim()) && parseInt(address, 16) <= 0x7f) out.push(`💡 10진수 ${a}로 읽었어요. 스캐너가 '0x${address.trim()}'처럼 16진수로 보여 줬다면 i2c_lookup("0x${address.trim()}")로 다시 물어보세요.`);
  const tryAddrs = [a];
  if (a > 0x77) {
    out.push(`⚠️ ${hex(a)}는 7비트 I2C 주소 범위(0x08~0x77)를 넘어요. 데이터시트의 8비트 주소일 수 있어 ${hex(a >> 1)}(= ${hex(a)} ÷ 2)도 함께 찾아볼게요. Arduino Wire는 7비트 주소를 씁니다.`);
    tryAddrs.push(a >> 1);
  } else if (a < 0x08) out.push("⚠️ 0x00~0x07은 예약된 주소예요. 보통 센서 주소가 아닙니다.");
  if (tryAddrs.includes(ONBOARD_CHARGER_ADDR))
    out.push(
      "✅ **0x6A는 NU40DK 보드에 붙어 있는 충전 IC(BQ25186)** 예요. I2C 스캐너를 돌리면 센서를 안 꽂아도 항상 보입니다 — 정상이에요.\n⚠️ 아래 표처럼 **0x6A를 쓰는 센서(NU-IMU 등)는 충전 IC와 주소가 겹쳐요.** 모듈의 주소 점퍼(SA0/SDO/ADDR)로 다른 주소(보통 0x6B)로 바꿔서 쓰세요.",
    );
  const table = loadI2cAddresses();
  const rows: string[][] = [];
  const catalogIds = new Set(safeSensors().map((s) => s.id));
  for (const t of tryAddrs) {
    for (const d of table.get(t) ?? []) rows.push([hex(t), d.name, d.note ?? "", d.sensor_id && catalogIds.has(d.sensor_id) ? `\`${d.sensor_id}\`` : "", d.source]);
    let cat: SensorEntry[] = [];
    try {
      cat = sensors().filter((s) => (s.i2c_addresses ?? []).some((x) => parseI2cAddress(x) === t));
    } catch {
      cat = [];
    }
    for (const s of cat) if (!rows.some((r) => r[3] === `\`${s.id}\``)) rows.push([hex(t), s.name, s.cautions?.[0] ?? "", `\`${s.id}\``, "센서 목록"]);
  }
  if (rows.length) {
    out.push(mdTable(["주소", "후보 장치", "메모", "센서 id", "출처"], rows));
    const ids = rows.map((r) => r[3]).filter(Boolean);
    if (ids.length) out.push(`➡️ 센서 id가 있으면 sensor_guide(sensor=${ids[0].replace(/`/g, '"')})로 배선·라이브러리·예제를 바로 받을 수 있어요.`);
    out.push("💡 같은 주소를 쓰는 칩이 여러 개일 수 있어요. 모듈의 칩 글씨로 최종 확인하세요.");
  } else {
    out.push("⚠️ 알려진 목록에 없는 주소예요.", "1. 모듈의 칩 이름을 읽고 '칩 이름 + I2C address'로 검색\n2. 주소 선택 점퍼(ADDR, AD0, SDO)가 있으면 다른 주소로 바뀔 수 있어요\n3. sensor_guide(interface=\"i2c\", module_pins=[...])로 배선 안내 받기");
  }
  out.push("🔌 I2C 배선: SDA→26, SCL→27, VCC→3V3, GND→GND (Qwiic 커넥터도 같은 선)");
  return out.join("\n\n");
}

/* ====================================================================== */
/* 7. find_sensor                                                            */
/* ====================================================================== */

const V33: Record<string, string> = { yes: "✅", maybe: "⚠️ 확인 필요", no: "⛔ 5V 필요" };

function findSensorText(query: string): string {
  let res: { entry: SensorEntry; score: number }[] = [];
  let total = 0;
  try {
    total = sensors().length;
    const m = matchSensor(query);
    res = searchSensors(query, 8);
    if (m.entry && !res.some((r) => r.entry.id === m.entry!.id)) res.unshift({ entry: m.entry, score: 999 });
  } catch {
    res = [];
  }
  if (!res.length) {
    const iface = inferInterfaceFromText(query);
    return [
      `⚠️ '${query}'와 맞는 센서를 누코드 센서 목록(${total}종)에서 찾지 못했어요.`,
      "괜찮아요! 목록에 없는 센서도 안내할 수 있어요:",
      `- sensor_guide(sensor="${query}", module_pins=[모듈에 인쇄된 핀 이름들]${iface ? `, interface="${iface}"` : ""})`,
      "- 핀 이름 예: [\"VCC\",\"GND\",\"DO\",\"AO\"], [\"VCC\",\"GND\",\"SDA\",\"SCL\"]",
      "- I2C 모듈이면 i2c_scanner 예제로 주소를 찾은 뒤 i2c_lookup",
    ].join("\n");
  }
  const rows = res.map(({ entry: e }) => [
    `**${e.name}**${e.name_en ? ` (${e.name_en})` : ""}`,
    `\`${e.id}\``,
    (e.interface ?? []).join(", "),
    V33[e.works_at_3v3] ?? e.works_at_3v3,
    e.library ? `${e.library.name}${e.library.verified_compile ? " ✅" : " ⚠️"}` : "기본 함수",
    `컴파일 ${e.verified?.compile ? "✅" : "—"} / 실보드 ${e.verified?.hardware ? "✅" : "—"}`,
  ]);
  return [
    `## '${query}' 센서 검색 결과 ${res.length}건`,
    mdTable(["센서", "id", "인터페이스", "3.3V", "라이브러리", "검증"], rows),
    `➡️ 배선·코드는 sensor_guide(sensor="${res[0].entry.id}")로 받으세요. (✅ 확인됨 · ⚠️ 확인 필요 · — 아직 미검증)`,
  ].join("\n\n");
}

/* ====================================================================== */
/* 등록                                                                     */
/* ====================================================================== */

const pinRef = z.union([z.string(), z.number()]);

export function registerSensorTools(server: McpServer): void {
  server.registerTool(
    "find_sensor",
    {
      title: "센서 찾기",
      description:
        "누코드 센서 목록(37종 키트, Qwiic, NU-IMU 등)에서 이름·모델명·키트 번호(KY-015)·한국어 이름으로 센서를 찾아 인터페이스, 3.3V 사용 가능 여부, 라이브러리, 검증 상태를 표로 보여 줍니다. 학생이 센서 이름을 말했지만 정확한 모델이 애매할 때, '온도 센서 뭐 있어?' 같은 질문에 사용하세요.",
      inputSchema: { query: z.string().min(1).describe("센서 이름/모델/키트 번호. 예: 'DHT11', '온습도', 'KY-015', '초음파'") },
      annotations: { title: "센서 찾기", ...READ_ONLY },
    },
    async ({ query }) => text(clip(findSensorText(query), 4000)),
  );

  server.registerTool(
    "sensor_guide",
    {
      title: "센서 연결 안내 (어떤 센서든)",
      description:
        "센서·모듈을 NU40DK에 연결하는 방법을 한 번에 안내합니다: 배선 표(자유 핀 자동 배정), 전원·5V 안전 점검, 라이브러리, 예제/코드 뼈대, 주의사항, 그리고 render_wiring에 바로 넣을 배선 JSON. 센서를 붙이거나 코드를 쓰기 전에 반드시 먼저 호출하세요. 목록에 없는 센서도 됩니다: 모듈에 인쇄된 핀 이름(module_pins)이나 interface만 알려 주면 역할을 추론해 안내합니다. 이미 쓰는 핀은 used_pins로 넘기세요. 모듈에 Qwiic 커넥터가 있으면(예: NU-IMU) Qwiic 케이블 연결을 기본으로 안내하고 배선 JSON도 Qwiic 커넥터로 만듭니다.",
      inputSchema: {
        sensor: z.string().optional().describe("센서 이름·모델명·키트 번호 (예: 'DHT11', 'KY-037', 'HC-SR04', '이름 모를 빨간 모듈')"),
        interface: z.enum(SENSOR_INTERFACES).optional().describe("알고 있다면 인터페이스: digital-in|digital-out|pwm|analog|i2c|spi|uart|onewire|single-wire|ir|pulse|quadrature"),
        module_pins: z.array(z.string()).optional().describe("모듈에 인쇄된 핀 이름 순서대로 (예: [\"VCC\",\"GND\",\"DO\",\"AO\"])"),
        supply_voltage: z.number().optional().describe("모듈 동작 전압(V)을 알면 (예: 3.3, 5)"),
        used_pins: z.array(pinRef).optional().describe("이미 다른 부품이 쓰는 핀 (예: [42, \"A1\", \"SDA\"])"),
        purpose: z.string().optional().describe("만들고 싶은 것 (예: '소리가 크면 LED 켜기') — 코드 뼈대와 방향 추론에 사용"),
        connection: z
          .enum(["auto", "qwiic", "header"])
          .optional()
          .describe("연결 방법: auto(기본 — 모듈에 Qwiic 커넥터가 있으면 Qwiic 케이블), qwiic(Qwiic 케이블로), header(핀 헤더에 점퍼선으로)"),
      },
      annotations: { title: "센서 연결 안내", ...READ_ONLY },
    },
    async (args) => {
      if (!args.sensor && !args.interface && !args.module_pins?.length && !args.purpose)
        return fail("⚠️ 센서 이름(sensor), 모듈 핀 이름(module_pins), 인터페이스(interface) 중 하나는 알려 주세요. 예: sensor_guide(sensor=\"DHT11\") 또는 sensor_guide(module_pins=[\"VCC\",\"GND\",\"DO\",\"AO\"])");
      try {
        const r = buildSensorGuide(args);
        return text(clip(r.text, 9000));
      } catch (e) {
        return fail(`⚠️ 센서 안내를 만들다 문제가 생겼어요: ${(e as Error).message}`);
      }
    },
  );

  server.registerTool(
    "i2c_lookup",
    {
      title: "I2C 주소로 장치 찾기",
      description:
        "I2C 스캐너(i2c_scanner 예제)에 나온 주소(예: 0x3C)로 어떤 칩·센서인지 후보를 알려 줍니다. 이름 모를 I2C 모듈을 확인할 때, 주소 충돌을 확인할 때 사용하세요.",
      inputSchema: { address: z.union([z.string(), z.number()]).describe("I2C 주소: \"0x3C\", \"3C\" 또는 60") },
      annotations: { title: "I2C 주소로 장치 찾기", ...READ_ONLY },
    },
    async ({ address }) => text(clip(i2cLookupText(address), 4000)),
  );
}
