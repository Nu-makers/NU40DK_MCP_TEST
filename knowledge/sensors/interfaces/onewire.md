# 1-Wire (원와이어) 센서 연결 가이드 (DS18B20)

## 1-Wire란?

1-Wire는 **신호선 1개**로 데이터를 주고받는 통신입니다.
대표 센서는 디지털 온도 센서 **DS18B20**입니다.
센서마다 고유 번호(64비트 ROM 주소)가 있어서, 한 선에 여러 개를 연결할 수 있습니다.

| 모듈 | 카탈로그 id |
| --- | --- |
| DS18B20 온도 센서 모듈 (KY-001) | ds18b20 |
| DS18B20 방수 프로브(케이블형) | ds18b20 |

DHT11/DHT22도 선 1개를 쓰지만 **다른 방식**입니다. [single-wire.md](single-wire.md)를 보세요.

## 모듈을 보고 알아보는 법

- 칩에 `DS18B20`이라고 쓰여 있습니다 (트랜지스터처럼 생긴 검은 3다리 부품).
- 핀 이름: `DQ`, `DAT`, `S`, `DATA` = 데이터, `VDD`/`+` = 전원, `GND`/`-` = 접지.
- 방수 프로브: **빨강 = VCC, 검정 = GND, 노랑(또는 흰색) = DATA**.

## 전압과 풀업 저항

- DS18B20은 **3.0V~5.5V**에서 동작합니다. NU40DK에서는 **3V3**에 연결하세요.
- 데이터선에 **4.7kΩ 풀업 저항**(DATA ↔ 3V3)이 꼭 필요합니다.
  - KY-001 모듈에는 보통 저항이 달려 있습니다.
  - 방수 프로브(선만 있는 것)는 저항을 직접 달아야 합니다.
- 선이 길면(3m 이상) 저항을 2.2kΩ으로 낮춰 보세요.

## NU40DK 추천 핀

| 모듈 핀 | NU40DK |
| --- | --- |
| VCC / + / VDD | 3V3 |
| GND / - | GND |
| DQ / S / DATA | **42** (P1.10) — 다음 후보 43, 40, 41 |

## 필요한 라이브러리

- `OneWire` (Paul Stoffregen)
- `DallasTemperature` (Miles Burton)

설치: `install_library` 도구 또는 Arduino IDE 라이브러리 매니저.

## 최소 예제

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다
#include <OneWire.h>
#include <DallasTemperature.h>

const int ONE_WIRE_PIN = 42;      // DQ → P1.10 (+ 4.7kΩ 풀업 → 3V3)

OneWire oneWire(ONE_WIRE_PIN);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  sensors.begin();
  Serial.print("찾은 센서 수: ");
  Serial.println(sensors.getDeviceCount());
}

void loop() {
  sensors.requestTemperatures();          // 측정 요청 (약 750ms)
  float t = sensors.getTempCByIndex(0);   // 첫 번째 센서
  if (t == DEVICE_DISCONNECTED_C) {
    Serial.println("센서 없음 - 배선과 풀업 저항 확인");
  } else {
    Serial.print(t); Serial.println(" C");
  }
  delay(1000);
}
```

## 여러 개 연결하기

- 모든 센서의 DATA를 같은 42번 핀에 연결합니다 (풀업 저항은 1개만).
- `getTempCByIndex(0)`, `getTempCByIndex(1)` ... 으로 각각 읽습니다.

## 자주 하는 실수

- 온도가 **-127°C**로 나옴 → 센서를 못 찾은 것입니다. 풀업 저항, DATA 핀 번호, GND를 확인하세요.
- 온도가 **85°C**로 나옴 → 측정이 끝나기 전에 읽은 값입니다. 전원이 불안정할 수도 있습니다.
- 센서를 반대로 꽂음 → 센서가 뜨거워집니다! 바로 전원을 빼세요. 평평한 면을 보고 왼쪽부터 GND, DQ, VDD입니다.
- Uno 예제의 `ONE_WIRE_BUS 2`를 그대로 씀 → NU40DK에서는 42 등으로 바꾸세요 (2번은 A0, 배터리 전압 측정 전용이라 쓰면 안 됨).

## AI에게 이렇게 물어보세요

- "DS18B20 방수 센서를 42번에 연결했어. 30도가 넘으면 부저를 울리는 코드 만들어줘."
