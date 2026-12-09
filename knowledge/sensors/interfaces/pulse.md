# 펄스 측정 (초음파 거리 센서 HC-SR04 등) 가이드

## 펄스 측정이란?

센서가 **신호가 HIGH로 유지된 시간(펄스 폭)**으로 값을 알려 주는 방식입니다.
보드는 `pulseIn(핀, HIGH)`로 그 시간을 μs(마이크로초) 단위로 잽니다.

대표 모듈:

| 모듈 | 카탈로그 id | 메모 |
| --- | --- | --- |
| HC-SR04 초음파 거리 센서 | hc-sr04 | **5V 전원, ECHO 5V 출력 → 분압 필수** |
| RCWL-1601 / HC-SR04P | (hc-sr04 참고) | 3.3V~5V 겸용 제품, 3V3에서 바로 사용 가능 |

## HC-SR04 동작 원리

1. 보드가 `TRIG`에 10μs 짧은 펄스를 보냅니다.
2. 센서가 초음파를 쏘고, 돌아오면 `ECHO`를 그 시간만큼 HIGH로 만듭니다.
3. 거리(cm) = 시간(μs) ÷ 58 (소리가 갔다 오는 시간이라 2로 나눈 값).

## 모듈을 보고 알아보는 법

- 은색 원통 2개(눈처럼 생김)가 달려 있습니다.
- 핀: `VCC`, `Trig`, `Echo`, `GND`.

## 전압 주의 (아주 중요!)

- 일반 **HC-SR04는 5V 전용**입니다. 3.3V에서는 동작하지 않거나 불안정합니다. VCC를 **VBUS(5V)**에 연결하세요.
- 이때 **ECHO 출력은 5V**입니다. NU40DK 핀에 바로 연결하면 안 됩니다.
- ECHO에 **저항 분압**을 넣어 3.3V로 낮추세요.

```text
HC-SR04 ECHO ──[1kΩ]──┬── NU40DK 42번 핀
                      │
                    [2kΩ]   (2kΩ가 없으면 1kΩ 2개 직렬, 또는 10kΩ/20kΩ)
                      │
                     GND
```

  5V × 2k / (1k + 2k) = 3.3V

- `TRIG`는 보드 → 센서 방향이라 3.3V로도 대부분 동작합니다. 분압이 필요 없습니다.
- 겸용 제품(HC-SR04P, RCWL-1601)이면 3V3 전원으로 쓰고 분압 없이 연결해도 됩니다. 제품 이름을 확인하세요.

## NU40DK 추천 핀

| 모듈 핀 | NU40DK | 메모 |
| --- | --- | --- |
| VCC | VBUS (5V) | 겸용 제품이면 3V3 |
| GND | GND | |
| Trig | **43** (P1.11) | 직접 연결 |
| Echo | **42** (P1.10) | **1kΩ/2kΩ 분압 후 연결** |

## 최소 예제

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다

const int TRIG_PIN = 43;   // Trig → P1.11
const int ECHO_PIN = 42;   // Echo → (분압) → P1.10

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10);   // 10us 펄스
  digitalWrite(TRIG_PIN, LOW);

  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000);   // 최대 30ms 기다림 (약 5m)
  if (us == 0) {
    Serial.println("측정 실패 (너무 멀거나 배선 확인)");
  } else {
    float cm = us / 58.0;
    Serial.print(cm); Serial.println(" cm");
  }
  delay(100);   // 60ms 이상 간격을 두세요
}
```

## 정확도 높이기

- 측정 범위는 약 2cm~400cm입니다. 너무 가까우면 잘 안 됩니다.
- 부드러운 천, 비스듬한 면은 소리를 흡수·반사해서 값이 튈 수 있습니다.
- 여러 번 재서 중간값(median)을 쓰면 안정적입니다.

## 자주 하는 실수

- ECHO를 분압 없이 연결 → 5V가 GPIO에 들어가 보드가 손상될 수 있습니다.
- VCC를 3V3에 연결(일반 HC-SR04) → 값이 0이거나 엉뚱하게 나옵니다.
- `pulseIn`에 시간 제한(세 번째 값)을 안 줌 → 물체가 없으면 1초씩 멈춥니다.
- 초음파 센서 2개를 동시에 쏨 → 서로 간섭합니다. 번갈아 측정하세요.

## AI에게 이렇게 물어보세요

- "HC-SR04로 20cm 안에 물체가 오면 부저를 울리는 코드 만들어줘. 분압 배선도 그려줘."
