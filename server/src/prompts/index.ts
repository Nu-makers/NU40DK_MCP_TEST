/**
 * Prompts (수업용 시작 메뉴): 학생이 /nu40-start 처럼 고르면, AI에게 "어떤 도구를 어떤 순서로" 쓸지 알려 주는 첫 메시지를 만든다.
 * 순서는 instructions.ts의 작업 순서와 같게 유지한다.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { z } from "zod";
import { sensors } from "../core/knowledge.js";

const LEARNING_STEP = [
  "## 마지막: 핵심 3줄 설명하기 (학습 단계)",
  "끝나면 AI가 쓴 코드에서 **가장 중요한 3줄**을 골라 보여 주고, 학생이 각 줄이 무슨 일을 하는지 **자기 말로** 설명해 보게 하세요.",
  "정답을 먼저 말하지 말고 힌트로 도와주세요. 복사·붙여넣기로 끝나지 않게 하는 단계입니다.",
].join("\n");

const STYLE = [
  "## 설명 방식",
  "- 학생은 처음 코딩하는 초보자입니다. 한 번에 한 단계씩, 짧은 문장으로 설명하세요.",
  "- 전문 용어(PWM, I2C, 풀업 등)는 처음 나올 때 한 줄로 풀어 주세요.",
  "- 도구 결과를 통째로 붙이지 말고 핵심만 정리하세요. ✅/⚠️/⛔ 표시는 그대로 살려 주세요.",
  "- LED가 켜졌는지처럼 눈으로 확인할 것은 학생에게 물어보세요.",
  "- 업로드는 보드의 기존 프로그램을 바꾸므로 upload 전에 학생에게 알리고 확인을 받으세요.",
].join("\n");

const BUILD_STEPS = [
  "create_sketch로 학생 프로젝트 폴더에 스케치 만들기 (보드 설정 nucode:nrf52:nu40dk 고정)",
  "write_sketch로 코드 저장 — 맨 위에 `#include <Adafruit_TinyUSB.h>` 필수(Serial·업로드 포트 유지). Arduino IDE에서 그대로 열 수 있다고 알려 주기",
  "check_wiring으로 금지 핀·중복 사용·전압 문제 확인",
  "compile → 오류가 나면 troubleshoot로 원인 찾기",
  "upload (학생 확인 후)",
  "serial_read로 결과 확인 (값이 나오면 학생과 함께 해석)",
];

function numbered(steps: string[], start = 1): string {
  return steps.map((s, i) => `${start + i}. ${s}`).join("\n");
}

function msg(textBody: string) {
  return { messages: [{ role: "user" as const, content: { type: "text" as const, text: textBody } }] };
}

const sensorNames = (v: string): string[] => {
  try {
    const q = (v ?? "").toLowerCase();
    const seen = new Set<string>();
    return sensors()
      .flatMap((s) => [s.id, ...(s.aliases ?? []).slice(0, 2)])
      .filter((n) => {
        const k = n.toLowerCase();
        if (!k.includes(q) || seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 30);
  } catch {
    return [];
  }
};

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "nu40-start",
    { title: "NU40DK 시작하기", description: "보드 소개와 첫 LED 깜빡이기(Blink) 업로드까지 함께 해요." },
    () =>
      msg(
        [
          "NU40DK 보드를 처음 써 봐요. 보드를 소개해 주고, 첫 LED 깜빡이기(Blink)를 업로드할 때까지 한 단계씩 도와주세요.",
          "",
          "## 진행 순서 (NU40 MCP 도구 사용)",
          numbered([
            "board_info(topic=\"overview\")로 보드를 3~4줄로 소개 (칩, 블루투스, 3.3V, 온보드 LED·버튼)",
            "render_pinout으로 보드 핀 그림 보여 주기 → 온보드 LED1(PIN_LED1) 위치 짚어 주기",
            "doctor로 개발 환경 점검, list_boards로 보드 연결(포트) 확인 — 문제가 있으면 설치 안내(nu40://setup/guide)",
            "get_pin_info(pin=\"LED_BUILTIN\")으로 LED 핀 확인 (다른 보드 핀 번호를 쓰지 않기)",
            "create_sketch(\"blink\") → write_sketch: PIN_LED1(13)을 500ms마다 켜고 끄는 코드. ⚠️ NU40DK LED는 **LOW = 켜짐, HIGH = 꺼짐** (코어의 LED_STATE_ON 값은 회로와 반대라 쓰지 않기), 맨 위에 `#include <Adafruit_TinyUSB.h>` — 검증 예제 `blink`(nu40://examples/blink)를 그대로 참고",
            "check_wiring → compile → upload (학생 확인 후) → 학생에게 'LED가 깜빡이나요?' 물어보기",
            "성공하면 delay 값을 바꿔 속도를 바꿔 보게 하기 (스스로 고쳐 보는 경험)",
          ]),
          "",
          STYLE,
          "",
          LEARNING_STEP,
        ].join("\n"),
      ),
  );

  server.registerPrompt(
    "nu40-sensor",
    {
      title: "작품 만들기 (센서)",
      description: "만들고 싶은 작품을 말하면 센서 선택 → 핀 → 배선도 → 코드 → 업로드까지 안내해요.",
      argsSchema: { idea: z.string().describe("만들고 싶은 작품 (예: '어두워지면 켜지는 무드등', '물 주기 알림 화분')") },
    },
    ({ idea }) =>
      msg(
        [
          `NU40DK로 이런 걸 만들고 싶어요: **${idea}**`,
          "필요한 센서와 부품을 정하고, 배선 그림과 코드까지 함께 완성해 주세요.",
          "",
          "## 진행 순서 (NU40 MCP 도구 사용)",
          numbered([
            "아이디어를 '입력(센서) → 판단(코드) → 출력(LED/부저/화면)'으로 나눠 학생과 확인",
            "find_sensor로 키트에 있는 센서 후보 찾기 → 학생과 하나 고르기 (3.3V 사용 가능 ✅ 우선)",
            "부품마다 sensor_guide(sensor=..., purpose=아이디어, used_pins=앞에서 쓴 핀들) 호출 → 핀이 겹치지 않게 used_pins를 꼭 누적",
            "sensor_guide가 준 'render_wiring 입력' JSON을 합쳐 render_wiring으로 배선도 보여 주기 → 학생이 실제로 연결",
            "필요한 라이브러리는 install_library (학생 확인 후, 허용 목록만)",
            "sensor_guide의 코드 뼈대(또는 검증 예제)를 바탕으로 작품 코드 완성 — 핀 번호는 배선 표와 같게",
            ...BUILD_STEPS,
          ]),
          "",
          "⚠️ 5V 모듈·모터·릴레이가 나오면 sensor_guide의 ⛔/⚠️ 안전 안내를 학생에게 꼭 먼저 설명하세요.",
          "",
          STYLE,
          "",
          LEARNING_STEP,
        ].join("\n"),
      ),
  );

  server.registerPrompt(
    "nu40-new-sensor",
    {
      title: "처음 보는 센서 연결",
      description: "갑자기 붙인 센서·모듈(목록에 없어도)을 핀 이름으로 알아보고 안전하게 연결해요.",
      argsSchema: {
        sensor: completable(z.string().describe("센서 이름·모델명·기판 글씨 (모르면 '모름' 또는 생김새)"), sensorNames),
        module_pins: z.string().optional().describe("모듈에 인쇄된 핀 이름, 쉼표로 (예: VCC,GND,DO,AO)"),
      },
    },
    ({ sensor, module_pins }) => {
      const pins = (module_pins ?? "")
        .split(/[,\s/]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return msg(
        [
          `이 센서(모듈)를 NU40DK에 연결하고 싶어요: **${sensor}**`,
          pins.length ? `모듈에 적힌 핀 이름: ${pins.map((p) => `\`${p}\``).join(", ")}` : "모듈에 적힌 핀 이름은 아직 몰라요.",
          "",
          "## 진행 순서 (NU40 MCP 도구 사용)",
          numbered([
            "find_sensor로 누코드 센서 목록에 있는지 먼저 찾기",
            pins.length
              ? `sensor_guide(sensor="${sensor}", module_pins=${JSON.stringify(pins)}) 호출 — 목록에 없어도 핀 이름으로 역할을 추론해 줘요`
              : "학생에게 모듈에 인쇄된 핀 이름(예: VCC, GND, S, DO, AO, SDA, SCL)과 기판의 전압 표기(3.3V/5V)를 읽어 달라고 하기 → sensor_guide(sensor, module_pins, supply_voltage) 호출",
            "sensor_guide의 '확인 체크리스트'를 학생과 함께 진행: 칩 글씨 읽기, 전압 확인, I2C면 i2c_scanner 예제로 주소 찾기 → i2c_lookup",
            "모르는 칩은 search_docs로 누코드 문서를 찾고, 그래도 모르면 '칩 이름 + datasheet' 검색을 권하기 (추측으로 연결하지 않기)",
            "⛔/⚠️ 안전 안내(5V 출력, 아날로그 3.3V 초과, 전원 반대 연결)를 학생에게 먼저 설명",
            "'render_wiring 입력' JSON으로 render_wiring 배선도 보여 주기 → 학생이 연결",
            "코드 뼈대로 '값이 읽히는지'부터 확인하는 테스트 코드를 만들기",
            ...BUILD_STEPS,
          ]),
          "",
          STYLE,
          "",
          LEARNING_STEP,
        ].join("\n"),
      );
    },
  );

  server.registerPrompt(
    "nu40-debug",
    {
      title: "오류 해결",
      description: "컴파일·업로드 오류를 학생 눈높이로 설명하고 함께 고쳐요.",
      argsSchema: { error: z.string().describe("오류 메시지 또는 증상 (예: 'was not declared in this scope', '보드가 안 잡혀요')") },
    },
    ({ error }) =>
      msg(
        [
          "NU40DK 코드에서 이런 문제가 생겼어요:",
          "```",
          error.length > 3000 ? error.slice(0, 3000) + "\n…(생략)" : error,
          "```",
          "",
          "## 진행 순서 (NU40 MCP 도구 사용)",
          numbered([
            "troubleshoot(error_text=위 오류)로 누코드 문제 해결 문서에서 원인 찾기",
            "맞는 항목이 없으면 search_docs로 검색, 스케치를 봐야 하면 read_sketch",
            "학생에게 '무엇이 왜 잘못됐는지' 한두 문장으로 설명 (오류 메시지의 첫 error 줄과 줄 번호를 함께 짚기)",
            "핀 문제로 보이면 get_pin_info / check_wiring으로 확인 (다른 보드 핀 번호를 쓰지 않았는지)",
            "고칠 곳을 학생이 먼저 찾아보게 힌트 → write_sketch로 수정",
            "compile → (필요하면) upload → serial_read로 다시 확인",
            "업로드 문제면: Arduino IDE 시리얼 모니터 닫기, 데이터용 USB 케이블, list_boards로 포트 재확인, RESET 두 번(부트로더) 순서로 안내",
          ]),
          "",
          STYLE,
          "",
          LEARNING_STEP.replace("AI가 쓴 코드에서", "고친 코드에서").replace("각 줄이 무슨 일을 하는지", "무엇이 틀렸고 어떻게 고쳤는지"),
        ].join("\n"),
      ),
  );

  server.registerPrompt(
    "nu40-ble",
    {
      title: "스마트폰과 BLE 통신",
      description: "NU40DK와 스마트폰을 블루투스(BLE)로 연결해 데이터를 주고받아요.",
      argsSchema: { goal: z.string().describe("하고 싶은 것 (예: '스마트폰에서 온도 보기', '앱 버튼으로 LED 켜기')") },
    },
    ({ goal }) =>
      msg(
        [
          `NU40DK와 스마트폰을 블루투스(BLE)로 연결하고 싶어요: **${goal}**`,
          "",
          "## 진행 순서 (NU40 MCP 도구 사용)",
          numbered([
            `get_connection_guide(target="smartphone-app", transport="ble", goal="${goal.replace(/"/g, "'")}")로 NU40DK 쪽 코드와 앱 쪽 사용법 확인`,
            "BLE가 무엇인지(선 없이 가까운 거리에서 데이터를 주고받는 방식) 한 줄로 설명하고, 데이터가 '보드 → 앱'인지 '앱 → 보드'인지 학생과 정하기",
            "센서가 필요하면 sensor_guide → render_wiring으로 배선 먼저",
            "보드 이름을 학생마다 다르게 정하기 (교실에서 서로 헷갈리지 않게, 예: NU40-학번)",
            ...BUILD_STEPS,
            "스마트폰 테스트 앱(nRF Connect 또는 Bluefruit Connect 등 연동 문서에 나온 앱)에서 보드 이름을 찾아 연결 → 데이터 확인",
          ]),
          "",
          STYLE,
          "",
          LEARNING_STEP,
        ].join("\n"),
      ),
  );

  server.registerPrompt(
    "nu40-pinout",
    { title: "핀맵 보기", description: "NU40DK 핀 배치를 그림으로 보고, 어떤 핀을 써도 되는지 알아봐요." },
    () =>
      msg(
        [
          "NU40DK의 핀 배치를 그림으로 보여 주고, 어떤 핀을 자유롭게 써도 되는지 알려 주세요.",
          "",
          "## 진행 순서 (NU40 MCP 도구 사용)",
          numbered([
            "render_pinout으로 핀맵 그림 보여 주기 — 핀 위치는 첫 번째 그림(NUCODE 공식 보드 그림)을 기준으로, 검은 칸 = 코드 번호라고 알려 주기",
            "board_info(topic=\"pinmap\")으로 요약: ✅ 자유 핀, 💡 온보드 LED·버튼, ⚠️ 주의 핀, ⛔ 사용 금지 핀",
            "아날로그 입력(A1~A7, A0은 배터리 측정 전용), I2C(SDA 26/SCL 27 + Qwiic 커넥터), SPI, UART 위치를 그림에서 짚어 주기 (find_pins 활용)",
            "3V3 / VBUS(5V) / GND의 차이와 'GPIO는 3.3V까지만' 규칙 설명",
            "학생이 궁금한 핀은 get_pin_info로 바로 확인",
          ]),
          "",
          STYLE,
          "",
          "## 마지막: 핵심 3줄 설명하기 (학습 단계)",
          "학생이 '내가 LED를 연결한다면 어느 핀에, 왜?', '5V 센서 신호를 바로 꽂으면 안 되는 이유', 'Qwiic 커넥터는 무엇과 같은 선인지'를 자기 말로 3줄로 설명해 보게 하세요.",
        ].join("\n"),
      ),
  );
}
