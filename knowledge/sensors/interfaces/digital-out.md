# 디지털 출력 (Digital Out) 모듈 연결 가이드

## 디지털 출력이란?

보드가 핀을 **HIGH(3.3V) 또는 LOW(0V)**로 만들어 모듈을 켜고 끄는 방식입니다.
`digitalWrite(핀, HIGH)`로 켜고, `digitalWrite(핀, LOW)`로 끕니다.

대표 모듈:

| 모듈 | 카탈로그 id | 메모 |
| --- | --- | --- |
| LED + 저항 | led | 저항 필수 (기본 출력 1kΩ, 강한 출력 OUTPUT_H0H1이면 330Ω 이상) |
| 2색 LED | ky-011, ky-029 | 색마다 핀 1개 |
| 7색 자동 점멸 LED | ky-034 | 켜기만 하면 스스로 색이 바뀜 |
| 능동 부저 | ky-012 | HIGH면 "삐—" 소리 |
| 레이저 | ky-008 | 눈에 비추지 마세요 |
| 릴레이 | ky-019, relay-module | 코일 전원은 보통 5V |
| 진동 모터 모듈 | vibration-motor | 트랜지스터 내장 모듈만 직접 연결 |
| 적외선 송신 LED | ky-005 | 리모컨 신호는 [ir.md](ir.md) |

밝기를 조절하거나 소리 높낮이를 바꾸려면 [pwm.md](pwm.md)를 보세요.

## 모듈을 보고 알아보는 법

- `S`, `SIG`, `IN`, `DIN`, `CTRL` → 보드가 신호를 보내는 입력 핀입니다.
- `R`, `G`, `B`, `Y` → LED 색깔별 입력 핀입니다. (`G`는 GND일 수도 있으니 주의! 모듈 그림을 확인하세요.)
- 릴레이는 `IN`(신호)과 `COM`, `NO`, `NC`(스위치 단자)가 있습니다. `COM/NO/NC`는 보드에 연결하지 않습니다.

## 전압·전류 주의

- NU40DK 핀은 **3.3V**를 냅니다. 5V로 동작하던 Uno보다 LED가 조금 어둡게 보일 수 있습니다.
- 핀 하나로 흘릴 수 있는 전류는 작습니다. 기본 설정에서 **핀 1개당 약 2mA**까지 안정적입니다 (`knowledge/board/power.md`).
- LED는 반드시 저항과 함께 연결하세요. 기본 `OUTPUT`이면 **1kΩ**(약 1~2mA)을 권장합니다. 더 밝게 하려면 `pinMode(핀, OUTPUT_H0H1)`(강한 출력, 약 10mA) + 330Ω을 쓰되, 강한 출력은 40·41번처럼 허용되는 핀에서만 쓰세요(42~47번은 표준 출력 권장 핀, `board/datasheet/gpio.md`).
- 모터, 릴레이 코일, 큰 부저는 핀으로 직접 구동하지 마세요. 트랜지스터나 드라이버가 달린 모듈을 쓰세요.
- 릴레이 모듈 대부분은 **VCC 5V(VBUS)**가 필요합니다. `IN` 신호는 3.3V로 켜지는지 꼭 시험하세요. [5v-modules.md](5v-modules.md) 참고.
- 전류 계산은 [power-budget.md](power-budget.md)를 보세요.

## NU40DK 추천 핀

| 순서 | Arduino 핀 | 포트 |
| --- | --- | --- |
| 1 | 42 | P1.10 |
| 2 | 43 | P1.11 |
| 3 | 40 | P1.08 |
| 4 | 41 | P1.09 |
| 5 | 35 | P1.03 |
| 6 | 36 | P1.04 |
| 다음 | 32, 37, 38, 39, 7, 6, 8, 5 | |
| 추가 여유 | 17, 19, 20, 21, 22, 23 | QSPI Flash 미실장이라 자유 핀 |

외부 LED(42번 등)는 **HIGH = 켜짐**입니다.

온보드 LED 4개는 연결 없이 바로 쓸 수 있습니다. 단, 온보드 LED는 **LOW = 켜짐, HIGH = 꺼짐**(active-low)입니다.
코어의 `LED_STATE_ON` 값(1)은 실제 회로와 반대이니 쓰지 말고 `LOW`/`HIGH`를 직접 쓰세요.

| LED | Arduino 핀 | 이름 |
| --- | --- | --- |
| LED1 | 13 | `PIN_LED1`, `LED_BUILTIN` |
| LED2 | 14 | `PIN_LED2` |
| LED3 | 15 | `PIN_LED3` |
| LED4 | 16 | `PIN_LED4` |

## 최소 예제 (42번 핀 LED/능동 부저 깜빡이기)

```cpp
#include <Adafruit_TinyUSB.h>  // USB 포트 유지 + Serial 사용에 필요

const int OUT_PIN = 42;   // 모듈 S/IN → P1.10

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  pinMode(OUT_PIN, OUTPUT);
  pinMode(LED_BUILTIN, OUTPUT);   // 온보드 LED1도 함께
}

void loop() {
  digitalWrite(OUT_PIN, HIGH);      // 외부 모듈: HIGH = 켜짐
  digitalWrite(LED_BUILTIN, LOW);   // 온보드 LED는 LOW = 켜짐
  Serial.println("ON");
  delay(500);
  digitalWrite(OUT_PIN, LOW);       // 외부 모듈 끄기
  digitalWrite(LED_BUILTIN, HIGH);  // 온보드 LED 끄기 (HIGH = 꺼짐)
  Serial.println("OFF");
  delay(500);
}
```

## 릴레이 사용 팁

- 릴레이 모듈은 `IN`이 LOW일 때 켜지는 제품(Low-level trigger)이 많습니다. 반대로 동작하면 HIGH/LOW를 바꾸세요.
- 220V 전기는 학생 실습에서 절대 연결하지 마세요. LED·작은 모터(5V 이하)로만 시험합니다.
- 릴레이가 "딸깍" 소리는 나는데 안 켜지면 COM/NO 배선을 확인하세요.

## 자주 하는 실수

- LED를 저항 없이 연결 → LED나 핀이 망가질 수 있습니다.
- LED 다리 방향 반대 → 긴 다리(+)가 신호 쪽, 짧은 다리(-)가 GND 쪽입니다.
- 온보드 LED를 `HIGH`로 켜려고 함 → 온보드 LED는 반대로 `LOW`가 켜짐입니다.
- 수동 부저(ky-006)에 `digitalWrite`만 씀 → 소리가 거의 안 납니다. `tone()`을 쓰세요 ([pwm.md](pwm.md)).
- 진동 모터를 핀에 직접 연결 → 전류가 너무 큽니다. 트랜지스터 모듈을 쓰세요.
- `Adafruit_TinyUSB.h` 누락 → Serial 링크 오류, 업로드 후 COM 포트 사라짐.

## AI에게 이렇게 물어보세요

- "릴레이 모듈(VCC, GND, IN)을 NU40DK에 연결하려고 해. 전원은 어디에 꽂아야 해?"
- "LED 3개를 42, 43, 40번 핀에 연결해서 신호등처럼 켜는 코드 만들어줘."
