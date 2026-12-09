# PWM 출력 가이드 (LED 밝기·RGB·수동 부저·서보)

## PWM이란?

PWM은 핀을 아주 빠르게 켰다 껐다 해서 **평균 전압**을 조절하는 방법입니다.
켜진 시간 비율(듀티)을 바꾸면 LED 밝기, 모터 속도, 서보 각도를 조절할 수 있습니다.

- `analogWrite(핀, 0~255)` → 0은 꺼짐, 255는 최대 밝기.
- `tone(핀, 주파수)` → 수동 부저로 음 높이를 냅니다.
- `Servo` 라이브러리 → 서보 모터 각도(0~180°).

대표 모듈:

| 모듈 | 카탈로그 id | 사용법 |
| --- | --- | --- |
| RGB LED | ky-016, ky-009 | R/G/B 핀 3개에 analogWrite |
| 2색 LED | ky-011, ky-029 | 핀 2개에 analogWrite |
| 수동 부저 | ky-006 | `tone()` |
| 서보 모터 | sg90 | `Servo` (코어 내장) |
| LED 밝기 | led | `analogWrite` |
| 모터 드라이버 속도 | l298n, tb6612fng | ENA/ENB/PWM 핀에 analogWrite |

## NU40DK의 PWM 특징

- **모든 GPIO 핀**에서 `analogWrite()`를 쓸 수 있습니다. Uno처럼 `~` 표시 핀을 찾을 필요가 없습니다.
- 기본 해상도는 8비트(0~255)입니다. `analogWriteResolution(10)` 등으로 바꿀 수 있습니다.
- nRF52840에는 하드웨어 PWM 블록이 **4개**(블록당 4채널)만 있습니다.
  - `Servo`, `tone()`, NeoPixel(ws2812) 라이브러리가 각각 블록 1개씩 차지할 수 있습니다.
  - 그래서 서보 + 부저 + NeoPixel + RGB LED 여러 개를 한꺼번에 쓰면 PWM이 모자랄 수 있습니다.
  - 한 번에 `analogWrite`로 쓰는 핀은 **12개 이하**로 생각하세요.
- 출력 전압은 3.3V입니다. Uno(5V)보다 LED가 조금 어둡습니다.

## NU40DK 추천 핀

| 용도 | 추천 핀 |
| --- | --- |
| PWM 1개 (부저·서보·LED) | 42 (P1.10) |
| RGB LED (R, G, B) | 42, 43, 40 |
| 추가 PWM | 41, 35, 36, 32, 37, 38, 39, 7, 6, 8, 5 |
| 온보드 LED 밝기 | 13~16 (LED1~4)도 analogWrite 가능. **반대로 동작**: 0 = 가장 밝음, 255 = 꺼짐 |
| 추가 여유 핀 | 17, 19, 20, 21, 22, 23 (QSPI Flash 미실장) |

## 최소 예제 1: LED 밝기 서서히 바꾸기

```cpp
#include <Adafruit_TinyUSB.h>  // USB 포트 유지 + Serial 사용에 필요

const int LED_PIN = 42;   // LED(+저항) 또는 RGB의 R → P1.10

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  for (int b = 0; b <= 255; b++) { analogWrite(LED_PIN, b); delay(5); }  // 점점 밝게
  for (int b = 255; b >= 0; b--) { analogWrite(LED_PIN, b); delay(5); } // 점점 어둡게
}
```

## 최소 예제 2: 수동 부저 멜로디 (ky-006)

```cpp
#include <Adafruit_TinyUSB.h>

const int BUZZER_PIN = 42;   // 부저 S → P1.10, - → GND
int notes[] = {262, 294, 330, 349, 392, 440, 494, 523};  // 도레미파솔라시도

void setup() {
  for (int i = 0; i < 8; i++) {
    tone(BUZZER_PIN, notes[i], 300);  // 300ms 동안 소리
    delay(350);
  }
  noTone(BUZZER_PIN);
}

void loop() {}
```

## 최소 예제 3: 서보 (sg90)

```cpp
#include <Adafruit_TinyUSB.h>
#include <Servo.h>   // NU40DK 코어 내장 라이브러리 (설치 불필요)

Servo myServo;

void setup() {
  myServo.attach(42);   // 서보 신호선(주황/노랑) → 42
}

void loop() {
  myServo.write(0);   delay(1000);
  myServo.write(90);  delay(1000);
  myServo.write(180); delay(1000);
}
```

서보 전원(빨강)은 **VBUS(5V)**에 연결하는 것을 권장합니다. 3V3에 연결하면 힘이 약하고 보드가 리셋될 수 있습니다. GND(갈색)는 보드 GND와 공통으로 연결하세요.

## RGB LED 공통 양극/음극

- **공통 음극(Common Cathode, `-` 핀)**: `-`를 GND에 연결. `analogWrite(핀, 255)` = 가장 밝음.
- **공통 양극(Common Anode, `+` 핀)**: `+`를 3V3에 연결. `analogWrite(핀, 0)` = 가장 밝음 (값을 뒤집어야 함).
- KY-016, KY-009는 보통 공통 음극입니다. 색이 반대로 나오면 `255 - 값`으로 바꿔 보세요.

## 자주 하는 실수

- 수동 부저에 `digitalWrite`만 사용 → `tone()`을 쓰세요.
- 같은 핀에 `analogWrite`를 한 번 쓴 뒤 `digitalWrite`로 끄려고 함 → NU40DK 코어에서는 PWM이 핀을 계속 잡고 있어 `digitalWrite`가 먹지 않습니다. `analogWrite(핀, 0)`(끄기) / `analogWrite(핀, 255)`(켜기)를 쓰세요.
- 핀 하나로 LED·부저를 직접 켜면 어두움/작은 소리 → 기본 출력은 약 2mA입니다. 디지털 출력이면 `pinMode(핀, OUTPUT_H0H1)`(약 10mA, 40·41번처럼 고전류가 허용되는 핀에서만. 42~47번은 표준 구동 권장 핀), 그 이상은 트랜지스터를 쓰세요.
- 서보를 3V3 전원으로 돌림 → 떨리거나 보드가 재부팅됩니다. VBUS + 공통 GND.
- 서보·tone·NeoPixel·여러 analogWrite를 한 번에 → PWM 블록 부족으로 일부가 동작하지 않을 수 있습니다. 하나씩 시험하세요.
- RGB LED에 저항 없이 연결 → 각 색 핀마다 저항이 필요합니다(1kΩ 권장, 최소 220Ω. 모듈에 이미 있으면 생략).

## AI에게 이렇게 물어보세요

- "KY-016 RGB LED를 42, 43, 40에 연결했어. 무지개색으로 바뀌는 코드 만들어줘."
- "서보와 부저를 같이 쓰고 싶어. PWM 충돌 없이 핀을 정해줘."
