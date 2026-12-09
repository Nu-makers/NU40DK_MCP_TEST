# nRF52840 주요 사양 (Key features)

출처: Nordic nRF52840 Product Specification – Key features (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/keyfeatures_html5.html), Recommended operating conditions (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/recommended_op_conditions.html), NU-40 모듈 데이터시트 v1.0 (NUCODE, https://nucode.gitbook.io/nuseries/downloads/nu-40 의 `NU40_DATASHEET-V1.0.pdf`), NUCODE WIKI Module Comparison (https://nucode.gitbook.io/nuseries/module-comparison), NUCODE 코어 `nucode:nrf52` 1.0.2 boards.txt. 확인일 2026-12-04.

NU40DK의 두뇌는 NUCODE **NU-40 모듈**이고, 모듈 안의 칩이 Nordic **nRF52840**(nRF52840-QIAA, aQFN73 패키지)이다.

## 한눈에 보기

| 항목 | 사양 | 비고 |
| --- | --- | --- |
| CPU | Arm Cortex-M4F, 64 MHz | FPU(실수 연산 하드웨어), DSP 명령 |
| Flash | 1 MB | Arduino 앱이 쓸 수 있는 최대 815,104 바이트 (boards.txt, 나머지는 SoftDevice·부트로더) |
| RAM | 256 KB | Arduino 앱 최대 237,568 바이트 (boards.txt) |
| 무선 | 2.4 GHz: Bluetooth LE, IEEE 802.15.4(Thread·Zigbee), Nordic 독자 1/2 Mbps | NU-40 데이터시트: BLE 5.4 호환, 송신 −20 ~ +8 dBm |
| 수신 감도 | −95 dBm (BLE 1 Mbps), −103 dBm (125 kbps Long Range) | NU-40 데이터시트·WIKI |
| USB | USB 2.0 Full Speed(12 Mbps) device | 호스트 기능 없음 |
| NFC | NFC-A 태그(listen) | 안테나 외부 연결 |
| 보안 | Arm CryptoCell-310, AES 하드웨어(ECB, CCM, AAR), 난수 생성기(RNG) | |
| GPIO | 최대 48개 (aQFN73) | NU40DK 헤더에 나온 핀은 `board/pinmap.json` |
| ADC | SAADC 12비트(오버샘플링 14비트), 입력 8채널 | NU-40 데이터시트: 최대 200 ksps |
| PWM | 4개 유닛 × 4채널 | |
| 타이머 | TIMER 32비트 5개, RTC 24비트 3개, WDT 1개 | |
| 직렬 통신 | UARTE 2개, SPIM 4개(1개는 32 MHz), TWIM(I2C) 2개, QSPI, I2S, PDM | 핀은 소프트웨어로 지정 가능 |
| 기타 | QDEC(로터리 엔코더), COMP/LPCOMP(비교기), TEMP(칩 온도), PPI, GPIOTE, EasyDMA | |
| 전원 | 1.7 ~ 5.5 V (VDD 1.7~3.6 V, VDDH 2.5~5.5 V) | 칩 내부 LDO·DC/DC |
| 동작 온도 | −40 ~ 85 °C | |

## 무선 (Radio)

- 지원 모드: BLE 1 Mbps, BLE 2 Mbps, BLE Long Range 125 kbps·500 kbps, IEEE 802.15.4-2006 250 kbps, Nordic 독자 1 Mbps·2 Mbps.
- BLE Mesh, Thread, Zigbee, Matter는 칩이 할 수 있지만 **Arduino(Bluefruit)에서는 BLE만** 쉽게 쓴다. 나머지는 nRF Connect SDK(Zephyr)로 개발한다.
- 자세히: `radio-ble.md`.

## Arduino 환경에서의 차이

- NUCODE 코어는 Adafruit nRF52 코어 기반이다. 무선 스택은 SoftDevice S140 6.1.1, 운영체제는 FreeRTOS다 (`loop()`가 하나의 태스크로 돈다).
- SoftDevice와 부트로더가 Flash·RAM 일부와 TIMER0, RTC0, RADIO 등을 쓰므로 앱이 쓸 수 있는 양은 물리 용량보다 작다.
- 핀 기능 대부분(UART, SPI, I2C, PWM)은 아무 GPIO에나 지정할 수 있지만, Arduino 코어는 variant.h에 정한 기본 핀을 쓴다. 아날로그 입력은 AIN0~AIN7 핀에서만 된다.

## 이 폴더의 문서

| 파일 | 내용 |
| --- | --- |
| `electrical.md` | 절대 최대 정격, 권장 동작 조건, 입력 전압 (5V 불가) |
| `gpio.md` | 구동 전류, 풀업, SENSE, 저주파 전용 핀 |
| `saadc.md` | 아날로그 입력, analogRead 사용법, 배터리 측정 |
| `pwm.md` | PWM, analogWrite·tone·Servo |
| `twim.md`, `spim.md`, `uarte.md` | I2C, SPI, UART |
| `usbd.md` | USB 장치 |
| `radio-ble.md` | 무선·BLE |
| `nfct.md` | NFC |
| `power.md` | 칩 전원, 소비 전류, 절전 |
| `timers-rtc-wdt.md` | TIMER, RTC, 워치독 |

보드 단위의 정보(핀맵, 전원 회로, 온보드 LED·버튼)는 `knowledge/board/`의 다른 문서가 정답이다.
