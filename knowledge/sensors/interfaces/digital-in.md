# 디지털 입력 (Digital In) 센서 연결 가이드

## 디지털 입력이란?

센서가 **HIGH(1) 또는 LOW(0)** 두 가지 값만 보내는 방식입니다.
"눌렸다/안 눌렸다", "있다/없다"처럼 켜짐·꺼짐만 알려 줍니다.
보드는 `digitalRead(핀)`으로 값을 읽습니다.

대표 모듈:

| 모듈 | 카탈로그 id | 출력 |
| --- | --- | --- |
| 버튼(키 스위치) | ky-004, push-button | 누르면 LOW 또는 HIGH |
| 장애물 감지 | ky-032 | 물체가 있으면 LOW |
| 라인 트래킹 | ky-033 | 검은 선 위에서 값이 바뀜 |
| 기울기·진동·리드 스위치 | ky-002, ky-017, ky-020, ky-021, ky-025 | 스위치 접점 열림/닫힘 |
| 홀 센서(디지털) | ky-003 | 자석이 있으면 LOW |
| 인체 감지(PIR) | hc-sr501 | 사람이 움직이면 HIGH |
| 소리·불꽃 센서의 DO 핀 | ky-037, ky-038, ky-026 | 기준값을 넘으면 HIGH/LOW |

## 모듈을 보고 알아보는 법

모듈에 인쇄된 핀 이름을 보세요.

- `S`, `SIG`, `OUT`, `DO`, `D0`, `DOUT` → 디지털 출력일 가능성이 높습니다.
- `AO`, `A0`가 함께 있으면 아날로그 출력도 있는 모듈입니다. 그때는 [analog.md](analog.md)도 보세요.
- 파란색 가변저항(작은 나사)이 달려 있으면 **감도 조절용**입니다. 드라이버로 돌려 기준값을 맞춥니다.
- 핀이 `+`, `-`, `S` 세 개면 보통 `+`=전원, `-`=GND, `S`=신호입니다.

## 전압 주의 (3.3V 로직)

- NU40DK 핀은 **3.3V까지만** 받을 수 있습니다. 5V 신호를 바로 넣으면 보드가 고장 날 수 있습니다.
- 모듈 VCC는 **3V3 핀**에 연결하세요. 그러면 출력 신호도 3.3V를 넘지 않습니다.
- 모듈이 5V를 꼭 필요로 하면(예: PIR 일부, HC-SR501) 출력 전압을 확인하세요. HC-SR501 출력은 3.3V라서 괜찮습니다.
- 5V가 나오는 출력은 저항 분압이 필요합니다. [5v-modules.md](5v-modules.md)를 보세요.
- `VBUS`는 USB 5V입니다. 모듈 **전원용으로만** 쓰고 절대 GPIO에 연결하지 마세요.

## NU40DK 추천 핀

외부 디지털 입력은 아래 순서로 고르세요. (모두 3.3V, 자유롭게 사용 가능)

| 순서 | Arduino 핀 | 포트 | 헤더 위치 |
| --- | --- | --- | --- |
| 1 | 42 | P1.10 | 오른쪽 R24 |
| 2 | 43 | P1.11 | 오른쪽 R23 |
| 3 | 40 | P1.08 | 오른쪽 R26 |
| 4 | 41 | P1.09 | 오른쪽 R25 |
| 5 | 35 | P1.03 | 오른쪽 R30 |
| 6 | 36 | P1.04 | 오른쪽 R31 |
| 7 | 32, 37, 38, 39, 7, 6, 8, 5 | | 다음 후보 |

온보드 버튼도 디지털 입력입니다. 따로 연결할 필요가 없습니다.

| 버튼 | Arduino 핀 | 설정 |
| --- | --- | --- |
| Button1 | 11 (`PIN_BUTTON1`) | `INPUT_PULLUP`, 누르면 LOW |
| Button2 | 12 (`PIN_BUTTON2`) | `INPUT_PULLUP`, 누르면 LOW |
| Button3 | 24 (`PIN_BUTTON3`) | `INPUT_PULLUP`, 누르면 LOW |
| Button4 | 25 (`PIN_BUTTON4`) | `INPUT_PULLUP`, 누르면 LOW |

추가 여유 핀: 17, 19, 20, 21, 22, 23 (QSPI Flash가 실장되지 않아 자유롭게 사용 가능). 위 추천 핀이 모자랄 때 쓰세요.

피해야 할 핀: 0, 1(크리스털, 헤더에 연결 안 됨), 18(RESET), 2(A0, 배터리 전압 측정 전용), 11~16·24·25(온보드 버튼·LED), 26·27(I2C 전용). 9, 10(NFC 겸용)은 쓸 수는 있지만 다른 빈 핀을 먼저 쓰세요.

## 풀업(PULLUP)과 풀다운

- 신호선이 아무 데도 연결되지 않으면 값이 제멋대로 바뀝니다. 이것을 "떠 있다(floating)"고 합니다.
- 버튼처럼 모듈에 저항이 없으면 `pinMode(핀, INPUT_PULLUP)`을 쓰세요. 평소 HIGH, 누르면 LOW가 됩니다.
- KY 모듈 대부분은 저항이 이미 달려 있어서 `INPUT`으로 충분합니다.
- nRF52 코어는 `INPUT_PULLDOWN`도 지원합니다. 평소 LOW, 누르면 HIGH가 됩니다(버튼을 3V3 쪽에 연결).

## 최소 예제 (42번 핀 디지털 센서 + 온보드 LED1)

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다

const int SENSOR_PIN = 42;   // 센서 S/OUT/DO → P1.10
const int LED_PIN = LED_BUILTIN;  // 온보드 LED1 (13번). 온보드 LED는 LOW = 켜짐!

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);  // 시리얼 모니터 연결을 최대 3초 기다림
  pinMode(SENSOR_PIN, INPUT_PULLUP);  // 모듈에 저항이 있으면 INPUT도 OK
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  int v = digitalRead(SENSOR_PIN);
  Serial.println(v);                       // 0 또는 1
  if (v == LOW) digitalWrite(LED_PIN, LOW);   // 감지됨(LOW) → LED 켜기 (온보드 LED는 LOW = 켜짐)
  else          digitalWrite(LED_PIN, HIGH);  // 감지 안 됨 → LED 끄기
  delay(100);
}
```

## 버튼 튐(채터링) 줄이기

버튼은 한 번 눌러도 수 ms 동안 여러 번 바뀝니다.
값이 바뀐 뒤 20~50ms 기다렸다가 다시 확인하면 됩니다.

```cpp
if (digitalRead(42) == LOW) {
  delay(30);                       // 튐이 끝날 때까지 잠깐 대기
  if (digitalRead(42) == LOW) { /* 진짜 눌림 */ }
}
```

## 인터럽트로 빠르게 감지하기

진동·노크·적외선 차단처럼 아주 짧은 신호는 `loop()`에서 놓칠 수 있습니다.
NU40DK는 **모든 GPIO에서** `attachInterrupt()`를 쓸 수 있습니다.

```cpp
volatile bool hit = false;
void onHit() { hit = true; }       // 인터럽트 함수는 짧게!
// setup() 안에서:
attachInterrupt(digitalPinToInterrupt(42), onHit, FALLING);
```

## 자주 하는 실수

- `Adafruit_TinyUSB.h`를 빼먹음 → `undefined reference to Serial` 컴파일(링크) 오류. 또 업로드 후 COM 포트가 사라져 다음 업로드 때 RESET 버튼을 두 번 눌러야 합니다.
- Uno 예제의 `D2`, `D3` 핀 번호를 그대로 씀 → NU40DK 핀 번호로 바꿔야 합니다 (예: 3 → 42).
- 모듈 VCC를 VBUS(5V)에 연결 → 신호가 5V가 되어 위험합니다. 3V3을 쓰세요.
- 감지돼도 값이 안 바뀜 → 모듈의 가변저항(감도)을 돌려 보세요. 모듈 LED가 켜지는지 먼저 확인하세요.
- GND를 연결하지 않음 → 값이 불안정합니다. 보드와 모듈의 GND를 꼭 연결하세요.
- 온보드 LED가 반대로 켜짐 → NU40DK 온보드 LED(13~16)는 **LOW = 켜짐**입니다. 코어의 `LED_STATE_ON` 값(1)은 실제 회로와 반대이니 쓰지 마세요.

## AI에게 이렇게 물어보세요

- "KY-032 장애물 센서를 42번 핀에 연결했어. 물체가 있으면 LED1을 켜는 코드 만들어줘."
- "모듈에 VCC, GND, OUT 세 핀이 있어. 어떤 방식인지 알려주고 NU40DK에 연결하는 방법 알려줘."
