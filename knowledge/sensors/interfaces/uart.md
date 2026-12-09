# UART (시리얼) 모듈 연결 가이드 (GPS·블루투스 모듈 등)

## UART란?

UART는 **TX(보내기)**와 **RX(받기)** 두 선으로 글자를 주고받는 통신입니다.
GPS 모듈, 지문 센서, 미세먼지 센서, 다른 보드와 통신할 때 씁니다.

- 양쪽의 **통신 속도(baud rate)**가 같아야 합니다. 예: 9600, 115200.
- **TX는 상대의 RX에, RX는 상대의 TX에** 교차로 연결합니다.

대표 모듈:

| 모듈 | 카탈로그 id | 기본 속도 |
| --- | --- | --- |
| NEO-6M GPS | neo-6m | 9600 |
| PMS5003/PMS7003 미세먼지 | (목록 외) | 9600 |
| HC-05/HC-06 블루투스 | (목록 외, NU40DK는 BLE 내장) | 9600 |

## NU40DK의 시리얼 포트 3가지

| 이름 | 연결 | 핀 | 용도 |
| --- | --- | --- | --- |
| `Serial` | USB (PC) | 없음 | 시리얼 모니터 출력 |
| `Serial1` | 하드웨어 UART | RX=33 (P1.01), TX=34 (P1.02) | **외부 모듈 연결 추천** |
| `Serial2` | 하드웨어 UART | RX=8 (P0.08), TX=6 (P0.06) | 두 번째 UART. NU40DK에서는 일반 핀이라 모듈 2개를 쓸 때 사용 |

- `Serial`은 USB라서 핀이 없습니다. 외부 모듈은 **`Serial1`**을 쓰세요.
- **중요:** USB `Serial`은 스케치 맨 위에 `#include <Adafruit_TinyUSB.h>`가 없으면 컴파일(링크) 오류가 납니다.
- 하드웨어 UART가 모자라면 `SoftwareSerial`(코어 내장)도 쓸 수 있지만, 속도는 9600 이하를 권장합니다.

## 모듈을 보고 알아보는 법

- `TX`, `RX`, `TXD`, `RXD`, `TXO`, `RXI` 핀이 있으면 UART입니다.
- `TXO`(TX Out) / `RXI`(RX In)처럼 방향이 표시된 경우도 있습니다.

## 연결 방법 (교차 연결!)

| 모듈 핀 | NU40DK 핀 |
| --- | --- |
| VCC | 3V3 (모듈이 5V 전용이면 VBUS) |
| GND | GND |
| TX (모듈이 보냄) | **33 (Serial1 RX)** |
| RX (모듈이 받음) | **34 (Serial1 TX)** |

## 전압 주의

- 모듈 TX 출력이 **5V**이면 33번 핀에 바로 넣으면 안 됩니다. **저항 분압**(1kΩ + 2kΩ)을 넣으세요. [5v-modules.md](5v-modules.md) 참고.
- NEO-6M GPS 모듈(GY-GPS6MV2)은 보드에 3.3V 레귤레이터가 있어 3V3 또는 VBUS 전원 모두 쓸 수 있고, 신호는 3.3V입니다.
- 보드의 TX(3.3V) → 5V 모듈 RX는 대부분 그대로 인식됩니다.

## 최소 예제 (모듈이 보낸 글자를 PC로 전달)

```cpp
#include <Adafruit_TinyUSB.h>  // USB Serial을 쓰려면 꼭 필요합니다

void setup() {
  Serial.begin(115200);                          // PC (시리얼 모니터)
  while (!Serial && millis() < 3000) delay(10);
  Serial1.begin(9600);                           // 모듈 (RX=33, TX=34)
  Serial.println("Serial1 수신 대기 중...");
}

void loop() {
  while (Serial1.available()) Serial.write(Serial1.read());  // 모듈 → PC
  while (Serial.available())  Serial1.write(Serial.read());  // PC → 모듈
}
```

GPS를 연결하면 `$GPGGA,...` 같은 문장(NMEA)이 보입니다. 해석은 `TinyGPSPlus` 라이브러리를 쓰세요.

## 자주 하는 실수

- TX↔TX, RX↔RX로 연결 → 아무것도 안 옵니다. **교차**로 연결하세요.
- 속도가 다름 → 깨진 글자(`??@#`)가 나옵니다. 모듈 속도(보통 9600)에 맞추세요.
- 외부 모듈에 `Serial`을 사용 → `Serial`은 USB입니다. `Serial1`을 쓰세요.
- Uno 예제의 `SoftwareSerial(2, 3)` 핀을 그대로 씀 → NU40DK에서는 `Serial1`(33/34)을 쓰세요.
- GPS가 위치를 못 잡음 → 실내에서는 어렵습니다. 창가나 실외에서 1~5분 기다리세요.

## AI에게 이렇게 물어보세요

- "NEO-6M GPS를 Serial1에 연결했어. 위도·경도를 출력하는 코드 만들어줘."
- "TX, RX, VCC, GND 핀이 있는 모듈이야. 5V 모듈인지 어떻게 확인해?"
