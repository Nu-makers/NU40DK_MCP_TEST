# NU40DK 보드 부품 사용법 (LED · 버튼 · Qwiic · SWD · RESET)

> 기준: NU40-DK-Basic-V2 설계(2026-11-01) 넷리스트·BOM, NUCODE nrf52 코어 1.0.2 `variant.h`, NUCODE 공식 Arduino 예제.
> 지식 베이스 버전: 2026.12.04

## 코드에서 쓰는 이름 한눈에 보기

| 부품 | Arduino 번호 | 포트 | 코드 상수 | 동작 |
| --- | ---: | --- | --- | --- |
| LED1 (초록) | 13 | P0.13 | `PIN_LED1`, `LED_BUILTIN` | **LOW = 켜짐** |
| LED2 (초록) | 14 | P0.14 | `PIN_LED2`, `LED_CONN` | **LOW = 켜짐** |
| LED3 (초록) | 15 | P0.15 | `PIN_LED3` | **LOW = 켜짐** |
| LED4 (초록) | 16 | P0.16 | `PIN_LED4` | **LOW = 켜짐** |
| 버튼 S1 | 11 | P0.11 | `PIN_BUTTON1` | `INPUT_PULLUP`, 누르면 LOW |
| 버튼 S2 | 12 | P0.12 | `PIN_BUTTON2` | `INPUT_PULLUP`, 누르면 LOW |
| 버튼 S3 | 24 | P0.24 | `PIN_BUTTON3` | `INPUT_PULLUP`, 누르면 LOW |
| 버튼 S4 | 25 | P0.25 | `PIN_BUTTON4` | `INPUT_PULLUP`, 누르면 LOW |
| RESET 버튼 S5 | – | P0.18 | – | 코드로 읽을 수 없음 |
| 배터리 전압 | `A0` (2) | P0.02 | `A0` | 전압 × 0.68이 들어옴 (`power.md`) |
| Qwiic / I2C | 26, 27 | P0.26, P0.27 | `SDA`, `SCL`, `Wire` | 충전 IC `0x6A` 함께 연결 |

> **LED 극성: LOW = 켜짐 (액티브 로우)** — 실보드 확인(2026-12-09). 코어의 `LED_STATE_ON`·`ledOn()`은 반대로 동작하니 쓰지 마세요.

## LED 4개

- 색: 모두 초록(KT-0603G, 525 nm). 이름이 `LED_RED`, `LED_BLUE`인 상수도 있지만 실제 색과 관계없습니다.
- 그림(`pinout.png`)에는 LED0~LED3으로 적혀 있습니다. 코드의 `PIN_LED1`~`PIN_LED4`와 같은 LED입니다.
- 회로: GPIO → 100 Ω → 인버터(NC7WZ14) → NPN 트랜지스터(EMH60) → LED. 그래서 **LOW를 쓰면 켜집니다.**
- GPIO는 인버터 입력만 구동하므로 핀 전류는 거의 쓰지 않습니다.

### 꼭 알아 둘 점

- 코어의 `LED_STATE_ON`은 `1`로 되어 있어 **실제 회로와 반대**입니다. `LED_STATE_ON`, `ledOn()`, `ledOff()`를 쓰지 마세요.
- 그 때문에 스케치가 시작될 때 LED 4개가 **모두 켜진 상태**로 시작합니다. `setup()`에서 `HIGH`를 써서 끄세요.
- `analogWrite()`도 반대입니다. `0`이 가장 밝고 `255`가 꺼짐입니다.
- BLE(Bluefruit) 예제는 LED2를 연결 표시로 씁니다. 반대로 깜빡이면 `Bluefruit.autoConnLed(false);`로 끄세요.

### 예제: LED1 깜빡이기

```cpp
#include <Adafruit_TinyUSB.h>   // NU40DK: Serial 사용과 업로드 후 USB 포트 유지에 꼭 필요

// NU40DK LED는 LOW에서 켜집니다.
const int LED_ON  = LOW;
const int LED_OFF = HIGH;

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);   // LED_BUILTIN = 13 = P0.13
  digitalWrite(LED_BUILTIN, LED_OFF);
}

void loop() {
  digitalWrite(LED_BUILTIN, LED_ON);
  delay(500);
  digitalWrite(LED_BUILTIN, LED_OFF);
  delay(500);
}
```

### 예제: LED 4개 차례로 켜기

```cpp
#include <Adafruit_TinyUSB.h>   // NU40DK: Serial 사용과 업로드 후 USB 포트 유지에 꼭 필요

const uint8_t LEDS[] = {PIN_LED1, PIN_LED2, PIN_LED3, PIN_LED4};  // 13, 14, 15, 16

void setup() {
  for (uint8_t pin : LEDS) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, HIGH);      // 모두 끄기
  }
}

void loop() {
  for (uint8_t pin : LEDS) {
    digitalWrite(pin, LOW);       // 켜기
    delay(300);
    digitalWrite(pin, HIGH);      // 끄기
  }
}
```

### 예제: LED 밝기 조절 (PWM)

```cpp
#include <Adafruit_TinyUSB.h>   // NU40DK: Serial 사용과 업로드 후 USB 포트 유지에 꼭 필요

void setup() {
  pinMode(PIN_LED1, OUTPUT);
}

void loop() {
  for (int b = 0; b <= 255; b++) {      // b = 원하는 밝기 (0 = 꺼짐, 255 = 최대)
    analogWrite(PIN_LED1, 255 - b);      // 회로가 반대라 255 - b
    delay(5);
  }
}
```

## 전원 표시 LED (코드로 제어 불가)

| LED | 색 | 켜지는 조건 |
| --- | --- | --- |
| D4 (`PWR`) | 빨강 | 3.3 V 전원이 있을 때 |
| D6 | 주황 | USB 또는 VIN 외부 전원이 정상일 때 (충전 IC `/PG`). 충전 완료 표시가 아님 |

## 버튼 S1~S4

- 버튼을 누르면 핀이 GND에 연결됩니다.
- 보드에 **풀업 저항이 없습니다.** 반드시 `INPUT_PULLUP`을 쓰세요. `INPUT`만 쓰면 값이 제멋대로 바뀝니다.
- 누르면 `LOW`, 떼면 `HIGH`입니다.
- 그림 표기 S4(P0.25)는 PCB 부품 번호로는 SW5입니다. 코드에서는 `PIN_BUTTON4`(25)를 쓰면 됩니다.

### 예제: 버튼을 누르는 동안 LED 켜기

```cpp
#include <Adafruit_TinyUSB.h>   // NU40DK: Serial 사용과 업로드 후 USB 포트 유지에 꼭 필요

void setup() {
  pinMode(PIN_BUTTON1, INPUT_PULLUP);   // 11 = P0.11 (S1)
  pinMode(PIN_LED1, OUTPUT);
  digitalWrite(PIN_LED1, HIGH);         // LED 끄기
}

void loop() {
  if (digitalRead(PIN_BUTTON1) == LOW) {   // 눌림
    digitalWrite(PIN_LED1, LOW);           // LED 켜기
  } else {
    digitalWrite(PIN_LED1, HIGH);          // LED 끄기
  }
}
```

### 예제: 인터럽트로 버튼 누름 세기

```cpp
#include <Adafruit_TinyUSB.h>   // NU40DK: Serial 사용과 업로드 후 USB 포트 유지에 꼭 필요

volatile int count = 0;

void onPress() {
  count++;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON2, INPUT_PULLUP);                     // 12 = P0.12 (S2)
  attachInterrupt(digitalPinToInterrupt(PIN_BUTTON2), onPress, FALLING);
}

void loop() {
  Serial.println(count);   // 버튼 떨림 때문에 한 번에 2 이상 늘 수 있습니다
  delay(500);
}
```

- `attachInterrupt()`는 동시에 최대 8개 핀까지 쓸 수 있습니다.

## RESET 버튼 S5 (P0.18)

| 누르는 방법 | 결과 |
| --- | --- |
| 한 번 | 보드가 다시 시작하고 올린 스케치가 처음부터 실행됩니다 |
| 빠르게 두 번 | 부트로더(DFU) 모드로 들어갑니다. PC에 `NRF52BOOT` 드라이브와 새 COM 포트가 나타납니다 |

- 업로드가 계속 실패하면 RESET을 빠르게 두 번 누른 뒤 새로 생긴 포트로 다시 업로드하세요.
- P0.18은 10 kΩ 풀업(R24)이 달린 RESET 전용 핀입니다. 코드에서 쓰지 마세요.
- 같은 RESET 신호가 SWD 보조 헤더 5번(RST)과 디버그 커넥터 10번에도 연결되어 있습니다.
- 부트로더 자세한 내용은 `firmware/bootloader/README.md`를 보세요.

## Qwiic 커넥터 (J3)

| 핀 | 신호 | 보드 연결 |
| --- | --- | --- |
| 1 | GND | GND |
| 2 | 3.3 V | 3V3 |
| 3 | SDA | P0.26 (26) |
| 4 | SCL | P0.27 (27) |

- 커넥터: ACES 50228-0040N-001, 1.0 mm 4핀(Qwiic/STEMMA QT 규격 케이블).
- 전원은 **3.3 V**입니다. 5 V 전용 모듈은 Qwiic으로 쓰지 마세요.
- 헤더의 26·27번과 같은 선입니다. 둘 중 한 곳에 연결하면 됩니다.
- 보드에 4.7 kΩ 풀업이 두 쌍 있어(합성 약 2.35 kΩ) 별도 풀업 저항이 필요 없습니다. 풀업이 달린 모듈을 여러 개 연결하면 통신이 불안정해질 수 있습니다.
- 충전 IC BQ25186이 같은 버스에 주소 **`0x6A`**로 있습니다. 같은 주소의 센서는 주소를 바꿔서 쓰세요.

### 예제: I2C 스캐너

```cpp
#include <Adafruit_TinyUSB.h>   // NU40DK: Serial 사용과 업로드 후 USB 포트 유지에 꼭 필요
#include <Wire.h>

void setup() {
  Serial.begin(115200);
  while (!Serial) delay(10);
  Wire.begin();                 // SDA 26, SCL 27
}

void loop() {
  Serial.println("I2C scan:");
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.print("  0x");
      Serial.print(addr, HEX);
      if (addr == 0x6A) Serial.print(" (보드 충전 IC BQ25186)");
      Serial.println();
    }
  }
  delay(3000);
}
```

## SWD 디버그 연결

부트로더를 다시 쓰거나 디버깅할 때만 씁니다. 평소 수업에서는 쓰지 않습니다.

### SWD 보조 헤더 P3 (1.27 mm 5핀)

| 핀 | 신호 |
| --- | --- |
| 1 | 3V3 (VTref) |
| 2 | SWDIO |
| 3 | GND |
| 4 | SWCLK |
| 5 | RST (P0.18) |

- USB를 위로 두면 1번(3V3)이 아래쪽 끝입니다.

### Cortex 디버그 커넥터 J4 (1.27 mm 2×5핀)

| 핀 | 신호 | 핀 | 신호 |
| --- | --- | --- | --- |
| 1 | 3V3 (VTref) | 2 | SWDIO |
| 3 | GND | 4 | SWCLK |
| 5 | GND | 6 | SWO (P1.00, SB17 경유) |
| 7 | 연결 없음(키) | 8 | 연결 없음 |
| 9 | GND | 10 | nRESET (P0.18, SB18 경유) |

- NU-DAP의 10핀 SWD 케이블을 J4에 꽂습니다. 1번 핀 방향을 맞추세요.
- 왼쪽 헤더 L30(SWCLK), L31(SWDIO)도 같은 신호입니다.
- NU-DAP 점퍼 캡을 끼우면 NU-DAP이 3.3 V를 보드에 공급합니다. 보드에 USB를 따로 꽂았다면 점퍼 캡을 빼는 것을 권장합니다.
- 디버거를 쓰지 않을 때 P1.00(32번)은 일반 핀으로 써도 됩니다.

## 근거

- LED: V2 PCB 넷 `P0.13→R23→U4(NC7WZ14)→Q2(EMH60)→D7`, 회로도 블록도 `LED1 (Active Low)`, Pinmap.png `Negative logic`, NUCODE 공식 예제 `Arduino-Blinky`의 "NU40DK LEDs are active low".
- 버튼: V2 PCB 넷에서 SW1~SW3, SW5가 P0.11/P0.12/P0.24/P0.25와 GND 사이에만 연결(풀업 저항 없음), 회로도 `SW1 (Use internal pullup)`.
- Qwiic·SWD·J4 핀 순서: V2 PCB 패드 넷(J3, P3, J4).
- 색: BOM KT-0603G(초록), KT-0603R(빨강), KT-0603O(주황).

## 확인 필요

- LED 켜짐 방향과 부팅 직후 LED 4개가 켜지는 현상은 회로와 코어 코드로 판단했습니다. 실제 보드에서 한 번 확인하세요.
- RESET 두 번 누르기 외에 버튼을 누른 채 리셋해서 DFU에 들어가는 방법은 부트로더 빌드 설정을 몰라 확인하지 못했습니다.
