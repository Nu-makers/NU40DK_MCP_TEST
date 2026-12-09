# 싱글 와이어 (DHT 온습도 센서) 연결 가이드

## DHT 방식이란?

DHT11, DHT22(AM2302) 온습도 센서는 **신호선 1개**로 온도와 습도를 보냅니다.
1-Wire(DS18B20)와 비슷해 보이지만 **전혀 다른 방식**이라서 전용 라이브러리를 씁니다.

| 모듈 | 카탈로그 id | 범위 | 정확도 | 읽기 간격 |
| --- | --- | --- | --- | --- |
| DHT11 (파란색) | dht11 (KY-015) | 0~50°C, 20~90%RH | ±2°C, ±5% | 1초 이상 |
| DHT22 / AM2302 (흰색) | dht22 | -40~80°C, 0~100%RH | ±0.5°C, ±2% | 2초 이상 |

## 모듈을 보고 알아보는 법

- 파란색(DHT11) 또는 흰색(DHT22) 격자 모양 플라스틱 케이스입니다.
- 모듈형: 핀 3개 `S`(또는 `DATA`/`OUT`), `+`(VCC), `-`(GND). 순서는 제품마다 다르니 **인쇄를 꼭 확인**하세요.
- 센서만 있는 4핀 제품: 왼쪽부터 VCC, DATA, NC(연결 안 함), GND.

## 전압과 풀업 저항

- DHT11: 3.3V~5.5V, DHT22: 3.3V~6V → NU40DK에서는 **3V3**에 연결하세요.
- DATA 선에 **10kΩ 풀업 저항**(DATA ↔ VCC)이 필요합니다. 모듈형은 대부분 달려 있습니다.
- 3.3V에서 선이 길면(1m 이상) 읽기 실패가 늘어납니다. 선을 짧게 하세요.

## NU40DK 추천 핀

| 모듈 핀 | NU40DK |
| --- | --- |
| + / VCC | 3V3 |
| - / GND | GND |
| S / DATA / OUT | **42** (P1.10) — 다음 후보 43, 40 |

## 필요한 라이브러리

- `DHT sensor library` (Adafruit)
- `Adafruit Unified Sensor` (의존 라이브러리, 함께 설치)

## 최소 예제

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다
#include <DHT.h>

const int DHT_PIN = 42;          // S/DATA → P1.10
#define DHT_TYPE DHT11            // DHT22면 DHT22로 바꾸세요

DHT dht(DHT_PIN, DHT_TYPE);

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  dht.begin();
}

void loop() {
  delay(2000);                    // DHT는 천천히 읽어야 합니다
  float h = dht.readHumidity();
  float t = dht.readTemperature(); // 섭씨
  if (isnan(h) || isnan(t)) {
    Serial.println("읽기 실패 - 배선/핀 번호/DHT 종류를 확인하세요");
    return;
  }
  Serial.print("온도: "); Serial.print(t); Serial.print(" C  ");
  Serial.print("습도: "); Serial.print(h); Serial.println(" %");
}
```

## 자주 하는 실수

- `nan`(읽기 실패)이 계속 나옴 →
  - DHT11인데 `DHT22`로 설정했는지 확인하세요.
  - 핀 번호가 맞는지 확인하세요 (Uno 예제의 `2`번을 그대로 쓰면 안 됨).
  - 풀업 저항이 없는 4핀 센서라면 10kΩ을 달아 주세요.
- 너무 자주 읽음 → DHT11은 1초, DHT22는 2초 간격 이상으로 읽으세요.
- 모듈 핀 순서를 착각 → `S`, `+`, `-` 인쇄를 다시 보세요. 제품마다 가운데 핀이 다릅니다.
- BLE(Bluefruit)와 함께 쓰면 가끔 읽기 실패가 날 수 있습니다 → 실패하면 다음 주기에 다시 읽도록 코드를 짜세요.

## AI에게 이렇게 물어보세요

- "DHT11을 42번에 연결했어. 온도와 습도를 OLED에 표시해줘."
- "습도가 70%가 넘으면 LED2를 켜는 코드 만들어줘."
