# SPIM: SPI 마스터 (SPI)

출처: nRF52840 PS – SPIM (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/spim.html), Pin assignments (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pin.html), NU-40 모듈 데이터시트 v1.0 §4.1.1 (https://nucode.gitbook.io/nuseries/downloads/nu-40), Nordic MDK `nrf52840_bitfields.h`, NUCODE 코어 1.0.2 `libraries/SPI/SPI.cpp`·`variant.h`. 확인일 2026-12-04.

## 칩 사양

| 항목 | 값 |
| --- | --- |
| 인스턴스 | SPIM0, SPIM1, SPIM2, SPIM3 (마스터 4개). 슬레이브용 SPIS0~2도 있음 |
| 속도(FREQUENCY) | 125 k, 250 k, 500 k, 1 M, 2 M, 4 M, 8 M, 16 M, 32 Mbps |
| 8 Mbps 초과 | **SPIM3만** 가능. SPIM0~2는 8 Mbps까지 |
| SPI 모드 | 0~3 (CPOL, CPHA) |
| 데이터 전송 | EasyDMA (TXD, RXD). 한 번에 최대 65,535 바이트 (MAXCNT 16비트) |
| SPIM3 추가 기능 | 하드웨어 CSN 제어, DCX(디스플레이 데이터/명령 핀), CSN 극성, 타이밍 설정 |
| 핀 | 아무 GPIO나 지정 가능 |
| 공유 자원 | SPIM0은 TWIM0과, SPIM1은 TWIM1과 같은 자리(ID)를 쓴다. SPIM2·SPIM3은 I2C와 겹치지 않는다 |

- 속도 정확도는 고속 클럭(HFCLK) 소스에 따라 다르다.
- NU-40 데이터시트는 "높은 비트율에서는 GPIO를 고전류 구동(high drive)으로 설정해야 할 수 있다"고 적고 있다.

## NU40DK·Arduino에서

| 항목 | 값 |
| --- | --- |
| 객체 | `SPI` 하나, 칩의 **SPIM3** 사용 (32 MHz 가능 인스턴스) |
| 핀 | SS = 44 (P1.12), MOSI = 45 (P1.13), MISO = 46 (P1.14), SCK = 47 (P1.15) |
| 기본 설정 | `SPI.begin()` 후 4 MHz, 모드 0, MSB 먼저 |
| 속도 설정 | `SPI.beginTransaction(SPISettings(속도, MSBFIRST, SPI_MODE0))` |
| CS | 코어는 CS를 자동으로 움직이지 않는다. `digitalWrite(CS, LOW)` … `HIGH`로 직접 제어 |

- `SPI.setClockDivider()`를 쓰는 옛 코드는 DIV2/DIV4가 SPIM3에서 32/16 MHz로, 나머지는 125 kHz~8 MHz로 바뀐다 (SPI.cpp).
- I2C(`Wire` = TWIM0)와 SPI(SPIM3)는 서로 다른 하드웨어라 함께 쓸 수 있다.

## 핀 주의 (저주파 전용 핀)

- SPI 기본 핀 P1.12~P1.15는 nRF52840 PS에서 "standard drive, low frequency I/O only"로 권장된 핀이다. 무선 성능을 위해 고속 신호를 피하라는 뜻이다.
- 처음에는 1~8 MHz로 쓰고, BLE 거리가 줄거나 데이터가 깨지면 속도를 낮춘다. 16·32 MHz가 꼭 필요하면 저주파 전용이 아닌 핀으로 옮긴 SPIClass를 만드는 방법이 있지만 고급 사용이다.
- '저주파'의 정확한 숫자 기준은 이번에 PS에서 확인하지 못했다.

## 예제와 모듈

- 루프백 시험 예제와 모듈별 주의(TFT, microSD, RFID): `connect/i2c-spi.md`.
- 장치가 여러 개면 SCK·MOSI·MISO는 공유하고 CS만 따로. 보드에 QSPI 플래시가 없어서 17, 19~23번 핀도 CS로 쓸 수 있다 (`board/pinmap.json` 확인).
