# 처음 보는 센서 알아내기 체크리스트

## 이 문서는 언제 보나요?

- 센서 카탈로그(`find_sensor`)에 없는 모듈을 받았을 때.
- 모듈 이름을 모르고 핀 이름만 보일 때.
- AI가 "이 센서는 목록에 없어요"라고 답했을 때.

아래 7단계를 순서대로 따라가면 대부분의 센서를 NU40DK에 연결할 수 있습니다.

## 1단계: 모듈에 인쇄된 글자 읽기

- 모듈 앞·뒤의 **모델명**을 찾으세요. 예: `KY-018`, `GY-521`, `HW-201`, `DHT11`, `HC-SR04`.
- **핀 이름**을 모두 적으세요. 예: `VCC GND SCL SDA`, `+ - S`, `VCC TRIG ECHO GND`.
- 전압 표시를 찾으세요. 예: `3.3V`, `5V`, `3-5V`, `VIN`.
- 사진을 찍어 AI에게 보여 주면 더 정확합니다.

## 2단계: 칩(IC) 이름 찾기

- 모듈 위의 가장 큰 검은 칩을 확대해서 보세요 (휴대폰 카메라 확대가 편합니다).
- 칩 이름 예: `BME280`, `MPU-6050`, `SSD1306`, `PCF8574`, `LM393`, `HX711`, `ADS1115`.
- `LM393` 칩이 있으면 → **비교기 모듈**입니다. 센서 + 가변저항(감도) + DO 디지털 출력 구조입니다.
- 작은 칩에는 2~4글자 코드만 있습니다. 모듈 모델명으로 찾는 것이 빠릅니다.

## 3단계: 데이터시트·판매 페이지 찾기

- 검색어: `칩이름 datasheet`, `모듈이름 pinout`, `모듈이름 arduino`.
- 확인할 것: **동작 전압**, **통신 방식**, **I2C 주소**, **출력 전압 범위**.
- MCP의 `search_docs` 도구로 지식 베이스를 먼저 검색해 보세요.

## 4단계: 전압 확인 (가장 중요!)

| 표시 | 연결 |
| --- | --- |
| 3.3V, 3V3, 1.8~3.6V | **3V3** |
| 3.3~5V, 3-5V, 2.7~5.5V | **3V3** (신호도 3.3V가 됨) |
| 5V만 | **VBUS** + 모듈 출력 신호를 **분압** ([5v-modules.md](5v-modules.md)) |
| 12V, 24V | NU40DK로 직접 전원 공급 불가 — 외부 전원 + 공통 GND |

- 모르면 **3V3부터** 시도하세요. 3.3V로 시작하면 보드가 망가질 일은 없습니다.
- 아날로그 출력 센서는 **무조건 3V3**에 연결하세요.

## 5단계: 통신 방식 정하기 (핀 이름 → 방식 표)

| 핀 이름 | 방식 | 가이드 | NU40DK 추천 핀 |
| --- | --- | --- | --- |
| `SDA`, `SCL` (그리고 VCC, GND만) | I2C | [i2c.md](i2c.md) | 26(SDA), 27(SCL) / Qwiic |
| `MOSI`, `MISO`, `SCK`, `CS` | SPI | [spi.md](spi.md) | 45, 46, 47, 44 |
| `SDA`, `SCL` + `DC`, `RES`, `CS` | SPI 화면 | [spi.md](spi.md) | SDA→45, SCL→47 |
| `TX`, `RX` | UART | [uart.md](uart.md) | Serial1: 33(RX), 34(TX) |
| `AO`, `A0`, `VRx`, `VRy` | 아날로그 | [analog.md](analog.md) | A1(3), A2(4), A3(5), A4(28), A5(29), A6(30), A7(31) |
| `DO`, `D0`, `OUT`, `S` (스위치형) | 디지털 입력 | [digital-in.md](digital-in.md) | 42, 43, 40... |
| `IN`, `S` (LED·부저·릴레이) | 디지털 출력/PWM | [digital-out.md](digital-out.md), [pwm.md](pwm.md) | 42, 43, 40... |
| `TRIG`, `ECHO` | 펄스 | [pulse.md](pulse.md) | 42(TRIG), 43(ECHO, 분압) |
| `CLK`, `DT`, `SW` (돌리는 손잡이) | 엔코더 | [quadrature.md](quadrature.md) | 42, 43, 40 |
| `DQ` (DS18B20) | 1-Wire | [onewire.md](onewire.md) | 42 + 4.7kΩ 풀업 |
| `DATA` (DHT11/22) | DHT 단일선 | [single-wire.md](single-wire.md) | 42 |
| 검은 반구 수신기 + `S` | 적외선 | [ir.md](ir.md) | 42 |
| `CLK`, `DIO` (TM1637 숫자 표시) | 전용 2선 | (tm1637 카탈로그) | 42(CLK), 43(DIO) |
| `DT`, `SCK` (HX711 무게) | 전용 2선 | (hx711 카탈로그) | 42(DT), 43(SCK) |
| `DIN` (LED 띠, WS2812) | NeoPixel | (ws2812 카탈로그) | 42 |

헷갈리는 핀 이름은 `knowledge/sensors/pin-labels.json`에 설명이 있습니다. 예: `G`는 GND일 수도, 초록(Green)일 수도 있습니다.

## 6단계: I2C라면 스캐너부터

1. VCC→3V3, GND→GND, SDA→26, SCL→27 (또는 Qwiic 케이블).
2. `knowledge/examples/i2c_scanner` 예제를 업로드합니다.
3. 시리얼 모니터에 나온 주소(예: `0x76`)를 `i2c_lookup` 도구에 넣으세요. 후보 센서를 알려 줍니다.
4. **0x6A는 항상 보입니다.** 보드 안의 충전 IC(BQ25186)입니다. 센서 주소가 아니니 빼고 보세요.
   - 내 센서가 0x6A를 쓰는 칩(NU-IMU, LSM6DS 계열)이면 충돌합니다 → 주소 핀(SA0/ADDR)으로 **0x6B**로 바꾸세요.
5. 0x6A 말고 아무것도 안 나오면: SDA/SCL 바꿔 꽂음, 전원 미연결, 5V 전용 모듈, 납땜 불량을 확인하세요.
6. 보드에 I2C 풀업 저항이 이미 있으니 따로 달 필요는 없습니다.

## 7단계: 가장 간단한 테스트 스케치

라이브러리를 쓰기 전에 **값이 변하는지만** 먼저 확인하세요.

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다

const int DIGITAL_PIN = 42;   // DO/OUT/S 를 연결했다면
const int ANALOG_PIN  = A1;   // AO 를 연결했다면

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  pinMode(DIGITAL_PIN, INPUT_PULLUP);
}

void loop() {
  Serial.print("digital=");
  Serial.print(digitalRead(DIGITAL_PIN));
  Serial.print("  analog=");
  Serial.println(analogRead(ANALOG_PIN));   // 0~1023
  delay(200);
}
```

센서를 손으로 가리거나, 흔들거나, 소리를 내면서 값이 바뀌는지 보세요.
바뀌는 쪽이 그 센서의 출력 방식입니다.

## MCP 도구 활용 순서

| 순서 | 도구 | 하는 일 |
| --- | --- | --- |
| 1 | `find_sensor` | 모델명·별명·한국어 이름으로 카탈로그 검색 (예: "조도", "GY-521", "KY-040") |
| 2 | `sensor_guide` | 찾은 센서의 배선·전압·라이브러리·예제 코드 안내 |
| 3 | `i2c_lookup` | 스캐너로 찾은 I2C 주소 → 후보 센서 |
| 4 | `search_docs` | 이 가이드들과 보드 문서에서 키워드 검색 (예: "분압", "PWM 블록") |
| 5 | `check_wiring` | 내가 정한 핀이 NU40DK에서 안전한지 확인 |
| 6 | `render_wiring` | 배선 그림 만들기 |
| 7 | `compile` → `upload` → `serial_read` | 테스트 스케치 실행과 결과 확인 |

## NU40DK에서 피해야 할 핀 (모든 센서 공통)

| 핀 | 이유 |
| --- | --- |
| 0, 1 | 32kHz 크리스털 (헤더 패드는 MCU와 연결 안 됨) |
| 18 | RESET |
| 2 (A0) | 배터리 전압 측정 전용 (분압 저항 연결) |
| 11, 12, 24, 25 | 온보드 버튼 1~4 (INPUT_PULLUP, 누르면 LOW) |
| 13~16 | 온보드 LED 1~4 (**LOW = 켜짐**) |
| 26, 27 | I2C 전용 (충전 IC 0x6A + 풀업 저항 연결) |
| 9, 10 | NFC 겸용. 쓸 수는 있지만 다른 빈 핀을 먼저 |

참고: 17, 19, 20, 21, 22, 23번은 QSPI Flash가 실장되지 않아 **자유롭게 쓸 수 있는 여유 핀**입니다. A7(31번)도 센서용으로 쓸 수 있습니다.

## 자주 하는 실수

- 모르는 모듈을 5V에 먼저 연결 → 항상 3V3부터.
- Uno 예제 핀 번호(2, 3, 11, 13, A0, A4, A5)를 그대로 씀 → NU40DK 핀으로 바꾸세요. 13번은 LED1, 11번은 Button1, A0(2번)은 배터리 측정 전용입니다.
- `Adafruit_TinyUSB.h`를 빼먹음 → `undefined reference to Serial` 오류. 또 업로드 후 COM 포트가 사라져 다음 업로드 때 RESET 버튼을 두 번 눌러 부트로더로 들어가야 합니다.

## AI에게 이렇게 물어보세요

- "핀이 VCC, GND, SCL, SDA, XDA, XCL, AD0, INT인 모듈이야. 뭐야? 어떻게 연결해?"
- "I2C 스캐너에서 0x68이 나왔어. 무슨 센서일까?"
- "칩에 LM393이라고 쓰여 있고 DO, AO 핀이 있어. 어떻게 써?"
