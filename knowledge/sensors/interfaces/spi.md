# SPI 모듈 연결 가이드 (TFT·microSD 등)

## SPI란?

SPI는 **빠른 통신**이 필요한 장치(컬러 TFT 화면, microSD 카드, 일부 센서)에 쓰는 방식입니다.
선이 4개 이상 필요합니다.

| 신호 | 뜻 | 방향 |
| --- | --- | --- |
| MOSI (SDA/DIN/SDI/SI) | 보드 → 장치 데이터 | 출력 |
| MISO (SDO/DO/SO) | 장치 → 보드 데이터 | 입력 |
| SCK (SCL/CLK/SCLK) | 시계(클럭) | 출력 |
| CS (SS/CE/NSS) | 장치 선택 (LOW면 선택) | 출력 |

화면 모듈은 `DC`(데이터/명령), `RST`(리셋), `BL`(백라이트) 핀이 더 있습니다.
Arduino에서는 `SPI` 라이브러리(코어 내장)를 씁니다.

대표 모듈:

| 모듈 | 카탈로그 id | 메모 |
| --- | --- | --- |
| ST7789 TFT (240x240 등) | st7789 | MISO 없음 |
| ILI9341 TFT (320x240) | ili9341 | 터치 있는 제품도 있음 |
| microSD 모듈 | microsd | 3.3V 전용 모듈인지 확인 |

## 모듈을 보고 알아보는 법

- `MOSI`, `MISO`, `SCK`, `CS`가 있으면 SPI입니다.
- 화면 모듈에 `SCL`, `SDA`가 쓰여 있어도 **`DC`, `RES`, `CS`가 함께 있으면 SPI**입니다. 이때 `SDA`=MOSI, `SCL`=SCK입니다.
- `A0` 또는 `RS`가 있는 화면은 그 핀이 `DC`입니다.

## NU40DK 추천 핀 (기본 SPI)

| 모듈 핀 | NU40DK 핀 | 포트 |
| --- | --- | --- |
| MOSI / SDA / DIN | 45 (`MOSI`) | P1.13 |
| MISO / SDO | 46 (`MISO`) | P1.14 |
| SCK / SCL / CLK | 47 (`SCK`) | P1.15 |
| CS / SS | 44 (`SS`) | P1.12 |
| DC / A0 / RS | 42 | P1.10 |
| RST / RES | 43 | P1.11 |
| BL / BLK / LED | 3V3 (항상 켜짐) 또는 40 (밝기 조절) | |
| VCC | 3V3 | |
| GND | GND | |

- SPI 장치를 2개 쓰면 MOSI/MISO/SCK는 **함께 공유**하고, **CS만 다른 핀**(예: 41)을 씁니다.
- 45~47번은 SPI 전용으로 남겨 두세요.

## 전압 주의

- NU40DK는 3.3V 로직입니다. 대부분의 TFT 모듈은 3.3V에서 동작합니다.
- 일부 microSD 모듈은 **5V 전용**(레귤레이터+레벨 시프터 내장)입니다. 이런 모듈은 VCC를 VBUS(5V)에 연결해야 합니다. 3.3V 전용 모듈인지 꼭 확인하세요.
- 화면 백라이트(BL)는 전류가 20~80mA입니다. 핀 대신 3V3에 직접 연결하는 것이 안전합니다.

## 최소 예제 (ST7789 TFT, Adafruit ST7735 and ST7789 Library)

```cpp
#include <Adafruit_TinyUSB.h>  // USB 포트 유지 + Serial 사용에 필요
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>

const int TFT_CS  = 44;   // CS  → P1.12
const int TFT_DC  = 42;   // DC  → P1.10
const int TFT_RST = 43;   // RST → P1.11
// MOSI=45, SCK=47 은 하드웨어 SPI가 자동으로 사용

Adafruit_ST7789 tft(TFT_CS, TFT_DC, TFT_RST);

void setup() {
  tft.init(240, 240);          // 화면 크기에 맞게 (240x320이면 240, 320)
  tft.fillScreen(ST77XX_BLACK);
  tft.setTextColor(ST77XX_WHITE);
  tft.setTextSize(3);
  tft.setCursor(20, 100);
  tft.print("NU40DK!");
}

void loop() {}
```

## microSD 예제 핵심

```cpp
#include <SD.h>
const int SD_CS = 44;
// setup()에서:
if (!SD.begin(SD_CS)) { /* 카드 없음 또는 배선 오류 */ }
File f = SD.open("log.txt", FILE_WRITE);
f.println("hello");
f.close();
```

- 카드는 **FAT32**로 포맷하세요. 32GB 이하가 안전합니다.
- 화면과 SD를 함께 쓰면 SD의 CS를 41번 등 다른 핀으로 바꾸세요.

## 자주 하는 실수

- 화면 핀 `SDA`/`SCL`을 I2C 핀(26/27)에 연결 → SPI 화면이면 45/47에 연결해야 합니다.
- CS를 연결 안 함 → 화면이 하얗게만 나옵니다.
- 화면 크기(240x240, 240x320, 135x240)를 잘못 설정 → 화면이 밀리거나 깨집니다.
- Uno 예제의 `10, 11, 12, 13`번 핀을 그대로 씀 → NU40DK는 44, 45, 46, 47입니다. 13번은 온보드 LED1입니다.
- `Adafruit_TinyUSB.h` 누락 → Serial 링크 오류, 업로드 후 COM 포트 사라짐.

## AI에게 이렇게 물어보세요

- "핀이 GND, VCC, SCL, SDA, RES, DC, BLK인 1.3인치 화면이 있어. I2C야 SPI야? 어떻게 연결해?"
- "ST7789 화면에 조도 센서 값을 크게 표시하는 코드 만들어줘."
