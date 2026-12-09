/**
 * ③ 외부 장치·앱 연동 도구: get_connection_guide
 *
 * "스마트폰 앱에서 온도를 보고 싶어요" 같은 요청에 NU40DK 쪽(펌웨어)과 상대 쪽(앱/PC/웹/모듈)을 함께 설명한다.
 * knowledge/connect/*.md 를 대상·통신 방식으로 골라 읽고, 없으면 search_docs 와 내장 요약으로 대신한다.
 */
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { exampleByName, listDocs, readDoc } from "../../core/knowledge.js";
import { pinmap } from "../../core/knowledge.js";
import { clip, READ_ONLY, text } from "../../core/util.js";
import { brief, findDocs } from "../board/knowledge-tools.js";

export const CONNECT_TARGETS = ["smartphone-app", "pc-program", "web-page", "external-module", "another-board"] as const;
export const CONNECT_TRANSPORTS = ["ble", "serial", "i2c", "spi", "uart"] as const;
type Target = (typeof CONNECT_TARGETS)[number];
type Transport = (typeof CONNECT_TRANSPORTS)[number];

const TARGET_KO: Record<Target, string> = {
  "smartphone-app": "스마트폰 앱",
  "pc-program": "PC 프로그램",
  "web-page": "웹 페이지",
  "external-module": "외부 모듈",
  "another-board": "다른 보드",
};

const DEFAULT_TRANSPORT: Record<Target, Transport> = {
  "smartphone-app": "ble",
  "pc-program": "serial",
  "web-page": "ble",
  "external-module": "i2c",
  "another-board": "uart",
};

/** 파일 이름·제목 점수용 키워드 */
const TARGET_KW: Record<Target, RegExp> = {
  "smartphone-app": /phone|smartphone|app|mobile|스마트폰|앱|모바일|nrf ?connect|bluefruit/i,
  "pc-program": /\bpc\b|computer|python|processing|desktop|컴퓨터|파이썬|프로그램/i,
  "web-page": /web|browser|웹|브라우저|html|javascript/i,
  "external-module": /module|i2c|spi|uart|qwiic|모듈|센서/i,
  "another-board": /board|board-to-board|another|두 ?보드|보드 ?간|다른 ?보드|central|peripheral/i,
};
const TRANSPORT_KW: Record<Transport, RegExp> = {
  ble: /ble|bluetooth|블루투스|bluefruit/i,
  serial: /serial|usb|시리얼|cdc/i,
  i2c: /i2c|qwiic|wire/i,
  spi: /\bspi\b/i,
  uart: /uart|serial1|tx|rx/i,
};

function connectDocs(): { id: string; title: string }[] {
  try {
    return listDocs()
      .filter((d) => d.id.startsWith("connect/"))
      .map((d) => ({ id: d.id, title: d.title }));
  } catch {
    return [];
  }
}

/** 대상·방식에 맞는 connect 문서 고르기 (점수 높은 순) */
export function pickConnectDocs(target: Target, transport: Transport): { id: string; title: string; score: number }[] {
  return connectDocs()
    .map((d) => {
      const name = path.basename(d.id, ".md");
      const hay = `${name} ${d.title}`;
      let score = 0;
      if (TRANSPORT_KW[transport].test(name)) score += 10;
      else if (TRANSPORT_KW[transport].test(d.title)) score += 6;
      if (TARGET_KW[target].test(name)) score += 8;
      else if (TARGET_KW[target].test(d.title)) score += 4;
      if (name === target) score += 10;
      // i2c-spi.md 처럼 합친 파일
      if ((transport === "i2c" || transport === "spi") && /i2c.*spi|spi.*i2c/i.test(name)) score += 4;
      if (transport === "uart" && /serial/i.test(hay) && target === "another-board") score += 3;
      return { ...d, score };
    })
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** 문서 안에서 'NU40DK 쪽' / '앱·PC 쪽' 섹션을 우선해 뽑기 */
function relevantSections(md: string, target: Target, goal: string | undefined, max: number): string {
  const parts = md.split(/^(?=#{2,3}\s)/m);
  const intro = parts[0].replace(/^#\s+.+$/m, "").trim();
  const sideRe = /NU40|보드|펌웨어|firmware|arduino|코드|아두이노/i;
  const otherRe = TARGET_KW[target];
  const goalToks = (goal ?? "")
    .toLowerCase()
    .split(/[^0-9a-z가-힣]+/)
    .filter((t) => t.length >= 2);
  const scored = parts.slice(1).map((p, i) => {
    const h = p.match(/^#{2,3}\s+(.+)$/m)?.[1] ?? "";
    let s = 0;
    if (sideRe.test(h)) s += 5;
    if (otherRe.test(h)) s += 5;
    if (/주의|문제|trouble|안전|테스트|확인/i.test(h)) s += 2;
    for (const t of goalToks) if (p.toLowerCase().includes(t)) s += 1;
    return { p, s, i };
  });
  const chosen = scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 4)
    .sort((a, b) => a.i - b.i);
  const body = [intro ? brief(intro, 400) : "", ...(chosen.length ? chosen : scored.slice(0, 3)).map((x) => x.p.trim())].filter(Boolean).join("\n\n");
  return brief(body, max);
}

/** 지식 문서가 없을 때 쓰는 내장 요약 (Adafruit nRF52 코어 기준 일반 지식) */
function builtinGuide(target: Target, transport: Transport): string {
  let uart = { rx: 33, tx: 34, serial: "Serial1" };
  let i2c = { sda: 26, scl: 27 };
  try {
    const b = pinmap().buses;
    if (b?.uart?.[0]) uart = b.uart[0];
    if (b?.i2c?.[0]) i2c = b.i2c[0];
  } catch {
    /* 기본값 */
  }
  switch (transport) {
    case "ble":
      return [
        "**NU40DK 쪽 (BLE 주변기기)**\n- 보드 패키지에 들어 있는 `bluefruit.h`(Bluefruit 라이브러리)를 씁니다. 별도 설치 불필요.\n- 가장 쉬운 방법은 **BLE UART(BLEUart)**: 시리얼처럼 문자열을 주고받아요.",
        "```cpp\n#include <Adafruit_TinyUSB.h>  // NU40DK: USB 포트 유지에 필요\n#include <bluefruit.h>\nBLEUart bleuart;\nvoid setup() {\n  Bluefruit.autoConnLed(false);       // 코어의 LED 극성이 반대라 연결 LED 끄기\n  Bluefruit.begin();\n  Bluefruit.setName(\"NU40-내이름\");   // 앱에서 보이는 이름\n  bleuart.begin();\n  Bluefruit.Advertising.addService(bleuart);\n  Bluefruit.Advertising.start(0);     // 계속 광고\n}\nvoid loop() {\n  bleuart.print(\"temp=25.1\\n\");       // 앱으로 보내기\n  delay(1000);\n}\n```",
        target === "web-page"
          ? "**웹 페이지 쪽**\n- Chrome/Edge의 **Web Bluetooth**(`navigator.bluetooth.requestDevice`)로 Nordic UART 서비스(UUID 6E400001-B5A3-F393-E0A9-E50E24DCCA9E)에 연결해 notify 값을 읽어요. https 또는 localhost 페이지에서만 동작합니다."
          : "**스마트폰 쪽**\n- 테스트 앱: **nRF Connect**(Nordic) 또는 **Bluefruit Connect**(Adafruit) → 기기 목록에서 보드 이름 선택 → UART 화면에서 데이터 확인.\n- 직접 앱을 만들면 Nordic UART 서비스(6E400001-…)의 TX 특성 notify를 구독합니다.",
        "⚠️ 데이터는 짧은 문자열(한 번에 20바이트 안팎)로 나눠 보내는 게 안전해요. 수업 중엔 보드 이름을 학생마다 다르게!",
      ].join("\n\n");
    case "serial":
      return [
        "**NU40DK 쪽 (USB 시리얼)**",
        "```cpp\n#include <Adafruit_TinyUSB.h>  // NU40DK: Serial(USB)에 꼭 필요\nvoid setup() { Serial.begin(115200); }\nvoid loop() {\n  Serial.println(analogRead(A1));   // 한 줄에 값 하나 (CSV면 쉼표로)\n  delay(100);\n}\n```",
        target === "web-page"
          ? "**웹 페이지 쪽**\n- Chrome/Edge의 **Web Serial**(`navigator.serial.requestPort()`)로 같은 속도(115200)에 연결해 줄 단위로 읽어요."
          : "**PC 쪽**\n- Python: `pip install pyserial` → `serial.Serial('COM5', 115200)`로 한 줄씩 `readline()`.\n- 포트 이름은 list_boards 도구로 확인. ⚠️ Arduino IDE 시리얼 모니터가 열려 있으면 다른 프로그램이 포트를 못 열어요.",
      ].join("\n\n");
    case "uart":
      return [
        `**NU40DK 쪽 (하드웨어 UART ${uart.serial})**: RX=${uart.rx}, TX=${uart.tx}`,
        `- 선은 엇갈려: 상대 TX → 보드 RX(${uart.rx}), 상대 RX → 보드 TX(${uart.tx}), **GND 공통**.`,
        `\`\`\`cpp\n#include <Adafruit_TinyUSB.h>  // NU40DK: Serial(USB)에 꼭 필요\nvoid setup() { Serial.begin(115200); ${uart.serial}.begin(9600); }\nvoid loop() {\n  if (${uart.serial}.available()) Serial.write(${uart.serial}.read());\n  if (Serial.available()) ${uart.serial}.write(Serial.read());\n}\n\`\`\``,
        "⛔ 상대가 5V 보드(Arduino Uno 등)면 그쪽 TX(5V) → NU40DK RX 사이에 분압 저항이 필요해요.",
      ].join("\n\n");
    case "i2c":
      return [
        `**I2C (Wire)**: SDA=${i2c.sda}, SCL=${i2c.scl} · Qwiic 커넥터와 같은 선`,
        "- 여러 모듈을 같은 두 선에 함께 연결하고 주소로 구분해요. 주소 확인: i2c_scanner 예제 → i2c_lookup.",
        "- 모듈 배선·코드는 sensor_guide(interface=\"i2c\", module_pins=[...])로 받으세요.",
      ].join("\n\n");
    case "spi":
      return ["**SPI**: MOSI/MISO/SCK는 공용, 장치마다 CS 핀을 하나씩.", "- 핀 추천: find_pins(need=\"spi\"), 배선·코드: sensor_guide(interface=\"spi\", module_pins=[...])."].join("\n\n");
  }
}

function guideText(target: Target, transport: Transport | undefined, goal: string | undefined): string {
  const tr = transport ?? DEFAULT_TRANSPORT[target];
  const out: string[] = [`## ${TARGET_KO[target]} ↔ NU40DK 연결 (${tr.toUpperCase()})${goal ? `\n목표: ${goal}` : ""}`];
  if (!transport) {
    const why: Record<Target, string> = {
      "smartphone-app": "스마트폰은 선 없이 BLE(블루투스 저전력)로 연결하는 게 가장 쉬워요. nRF52840은 BLE를 기본 지원해요.",
      "pc-program": "PC는 USB 케이블 하나로 시리얼 통신을 할 수 있어요.",
      "web-page": "웹 페이지는 Chrome의 Web Bluetooth(무선) 또는 Web Serial(USB)로 연결해요. 여기서는 BLE를 기본으로 안내해요.",
      "external-module": "센서·모듈은 대부분 I2C로 연결해요 (Qwiic 커넥터 사용 가능). SPI·UART 모듈이면 transport를 바꿔 다시 물어보세요.",
      "another-board": "보드끼리는 UART(TX/RX 엇갈림 + GND 공통)가 가장 간단해요. 무선이면 transport=ble.",
    };
    out.push(`💡 ${why[target]}`);
  }
  const docs = pickConnectDocs(target, tr).slice(0, 2);
  if (docs.length) {
    let budget = 3200;
    for (const d of docs) {
      const md = readDoc(d.id);
      if (!md) continue;
      const part = relevantSections(md, target, goal, Math.min(budget, docs.length > 1 ? 2000 : 3200));
      budget -= part.length;
      out.push(`### 📘 ${d.title}\n${part}\n\n📖 전체: \`nu40://connect/${path.basename(d.id, ".md")}\``);
      if (budget < 400) break;
    }
  } else {
    out.push(builtinGuide(target, tr));
    out.push("💡 (knowledge/connect/ 문서가 아직 없어 기본 요약으로 안내했어요.)");
  }
  // 목표와 관련된 다른 문서
  const q = [goal, tr === "ble" ? "BLE" : tr, TARGET_KO[target]].filter(Boolean).join(" ");
  const extra = findDocs(q, { limit: 4 }).filter((h) => !docs.some((d) => d.id === h.id));
  if (extra.length) out.push("**관련 문서**\n" + extra.slice(0, 3).map((h) => `- ${h.title} › ${h.heading} — \`nu40://docs/${h.id}\``).join("\n"));
  // BLE는 검증 예제(ble_uart_sensor)로 시작하는 게 가장 안전하다 (위 발췌에는 보드 코드가 잘려 있을 수 있음)
  let bleEx = false;
  try {
    bleEx = tr === "ble" && !!exampleByName("ble_uart_sensor");
  } catch {
    bleEx = false;
  }
  out.push(
    [
      "➡️ 진행 순서:",
      bleEx
        ? '1. NU40DK 쪽 코드: 검증 예제 open_example(example="ble_uart_sensor")로 시작 (보드 이름은 학생마다 다르게) → check_wiring → compile → upload'
        : "1. NU40DK 쪽 코드: create_sketch → write_sketch → compile → upload",
      tr === "ble" ? "2. 상대 쪽: 앱/웹에서 보드 이름을 찾아 연결 → 값이 오는지 확인" : tr === "serial" ? "2. 상대 쪽: serial_read로 먼저 값 확인 → PC/웹 프로그램 연결 (IDE 시리얼 모니터는 닫기)" : "2. 배선: sensor_guide / render_wiring로 그림 확인 후 연결 (GND 공통)",
      "3. 학생에게 '데이터가 어느 쪽에서 어느 쪽으로 가는지' 한 문장으로 설명하게 하기",
    ].join("\n"),
  );
  return out.join("\n\n");
}

export function registerConnectTools(server: McpServer): void {
  server.registerTool(
    "get_connection_guide",
    {
      title: "외부 장치·앱 연동 안내",
      description:
        "NU40DK를 스마트폰 앱·PC 프로그램·웹 페이지·외부 모듈·다른 보드와 연결하는 방법을 NU40DK 쪽(펌웨어 코드)과 상대 쪽(앱/PC/웹 설정)으로 나눠 안내합니다. '스마트폰으로 온도 보기', 'PC로 데이터 보내기', '웹에서 LED 켜기', '보드 두 개 통신' 같은 요청에 코드를 쓰기 전에 사용하세요.",
      inputSchema: {
        target: z.enum(CONNECT_TARGETS).describe("연결 상대: smartphone-app | pc-program | web-page | external-module | another-board"),
        transport: z.enum(CONNECT_TRANSPORTS).optional().describe("통신 방식 (모르면 생략 → 대상에 맞게 자동 선택): ble | serial | i2c | spi | uart"),
        goal: z.string().optional().describe("하고 싶은 것 (예: '스마트폰에서 온도 보기', '버튼 누르면 PC에 알림')"),
      },
      annotations: { title: "외부 장치·앱 연동 안내", ...READ_ONLY },
    },
    async ({ target, transport, goal }) => text(clip(guideText(target, transport, goal), 6000)),
  );
}
