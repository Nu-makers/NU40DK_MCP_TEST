# 로터리 엔코더 (Quadrature) 연결 가이드

## 로터리 엔코더란?

손잡이를 돌리면 **어느 방향으로 몇 칸 돌렸는지** 알려 주는 부품입니다.
가변저항과 달리 끝없이 돌릴 수 있고, 눌러서 버튼으로도 씁니다.
두 신호(A, B)가 조금씩 어긋나게 바뀌는 것(직교 신호, quadrature)을 보고 방향을 알아냅니다.

| 모듈 | 카탈로그 id |
| --- | --- |
| KY-040 로터리 엔코더 | ky-040 |

## 모듈을 보고 알아보는 법

KY-040 핀 (인쇄 이름이 헷갈립니다!):

| 인쇄 이름 | 실제 의미 |
| --- | --- |
| `CLK` | 엔코더 **A 신호** (SPI의 클럭이 아님!) |
| `DT` | 엔코더 **B 신호** |
| `SW` | 손잡이 누름 버튼 (누르면 LOW) |
| `+` | 전원 |
| `GND` | 접지 |

## 전압

- KY-040은 **3.3V에서 잘 동작**합니다. `+`를 **3V3**에 연결하세요.
- 모듈에 CLK/DT용 10kΩ 풀업 저항이 있습니다. SW에는 없는 경우가 많으니 `INPUT_PULLUP`을 쓰세요.

## NU40DK 추천 핀

| 모듈 핀 | NU40DK |
| --- | --- |
| CLK (A) | **42** (P1.10) |
| DT (B) | **43** (P1.11) |
| SW | **40** (P1.08) |
| + | 3V3 |
| GND | GND |

NU40DK는 **모든 핀에서 인터럽트**를 쓸 수 있어서 어떤 핀 조합이든 괜찮습니다.

## 라이브러리

- 코어에 **`RotaryEncoder`**(Adafruit, 하드웨어 QDEC 사용) 라이브러리가 내장되어 있습니다.
- 처음에는 아래처럼 **인터럽트로 직접 읽는 방법**이 가장 이해하기 쉽고, 라이브러리 설치도 필요 없습니다.

## 최소 예제 (인터럽트 방식)

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다

const int PIN_A  = 42;   // CLK
const int PIN_B  = 43;   // DT
const int PIN_SW = 40;   // SW

volatile long position = 0;

void onA() {
  // A가 바뀐 순간 B를 보고 방향 판단
  if (digitalRead(PIN_A) == digitalRead(PIN_B)) position++;
  else position--;
}

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  pinMode(PIN_A, INPUT_PULLUP);
  pinMode(PIN_B, INPUT_PULLUP);
  pinMode(PIN_SW, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_A), onA, CHANGE);
}

void loop() {
  static long last = 0;
  noInterrupts(); long p = position; interrupts();
  if (p != last) {
    Serial.print("위치: "); Serial.println(p);
    last = p;
  }
  if (digitalRead(PIN_SW) == LOW) {
    Serial.println("버튼 눌림 - 0으로 초기화");
    noInterrupts(); position = 0; interrupts();
    delay(300);
  }
}
```

- 한 칸(딸깍)에 2씩 바뀌면 `p / 2`로 쓰세요. 제품마다 한 칸당 신호 수가 다릅니다.
- 방향이 반대면 CLK와 DT 핀 번호를 서로 바꾸세요.

## 자주 하는 실수

- `CLK`를 SPI SCK(47번)에 연결 → 엔코더의 CLK는 일반 디지털 입력입니다.
- `delay()`가 긴 코드에서 `loop()`로만 읽음 → 회전을 놓칩니다. 인터럽트를 쓰세요.
- 값이 튀거나 거꾸로 감 → 접점 튐(바운스)입니다. 각 핀과 GND 사이에 0.01μF 콘덴서를 달거나, 인터럽트 안에서 1ms 이내 재진입을 무시하세요.
- 인터럽트 함수 안에서 `Serial.print` → 멈추거나 느려집니다. 변수만 바꾸세요.

## AI에게 이렇게 물어보세요

- "KY-040을 돌리면 LED 밝기가 바뀌고, 누르면 꺼지게 해줘."
- "엔코더로 메뉴를 고르고 OLED에 표시하는 코드 만들어줘."
