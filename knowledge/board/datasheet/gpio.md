# GPIO: 디지털 입출력

출처: nRF52840 PS – GPIO (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/gpio.html), Pin assignments (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pin.html), NU-40 모듈 데이터시트 v1.0 표 5-3 GPIO electrical specification (https://nucode.gitbook.io/nuseries/downloads/nu-40), Nordic MDK `nrf52840_bitfields.h`(코어 1.0.2 동봉, PIN_CNF 값), NUCODE 코어 1.0.2 `wiring_digital.c`·`wiring_constants.h`·`WInterrupts.c`. 확인일 2026-12-04.

## 기본

- 포트 2개: P0(P0.00~P0.31), P1(P1.00~P1.15). Arduino 핀 번호 0~31 = P0.00~P0.31, 32~47 = P1.00~P1.15 (이 보드의 variant.cpp).
- 모든 핀은 3.3V 로직이다. 5V를 넣으면 안 된다 (`electrical.md`).
- 리셋 직후 GPIO는 입력, 풀업·풀다운 없음 상태다 (NU-40 데이터시트 표 2-2).
- SWDIO·SWDCLK(디버그 핀)는 일반 GPIO로 쓸 수 없다.

## 전기 사양 (NU-40 모듈 데이터시트 표 5-3)

| 항목 | 조건 | 최소 | 보통 | 최대 | 단위 |
| --- | --- | --- | --- | --- | --- |
| 입력 HIGH (VIH) | | 0.7 × VDD | | VDD | V |
| 입력 LOW (VIL) | | VSS | | 0.3 × VDD | V |
| 출력 HIGH (VOH) | 표준 구동, 0.5 mA | VDD − 0.4 | | VDD | V |
| 출력 LOW (VOL) | 표준 구동, 0.5 mA | VSS | | VSS + 0.4 | V |
| 출력 전류 IOH/IOL | 표준 구동(standard drive) | 1 | 2 | 4 | mA |
| 출력 전류 IOH/IOL | 고전류 구동(high drive), VDD ≥ 2.7 V | 6 | 9 | 14 | mA |
| 내부 풀업 (RPU) | | 11 | 13 | 16 | kΩ |
| 내부 풀다운 (RPD) | | 11 | 13 | 16 | kΩ |
| 핀 정전용량 (CPAD) | | | 3 | | pF |

- 출력 전류는 "핀 전압이 0.4 V만큼 떨어질 때 흘릴 수 있는 전류"다. 설계할 때는 **최소값**을 믿는다: 표준 구동 1 mA, 고전류 구동 6 mA.
- 일반 LED를 핀에 직접 달 때는 저항을 넣어 2 mA 안팎으로 쓴다. 밝게 켜야 하면 트랜지스터를 쓴다.
- 고전류 구동 핀을 동시에 몇 개까지 쓸 수 있는지, 모든 GPIO 전류 합의 최대값은 이번에 PS 원문에서 확인하지 못했다. 여러 핀을 고전류로 쓰는 설계는 PS를 다시 확인한다.
- 보드 3.3V 전원 자체의 한계는 `board/power.md`.

## 구동 방식 (PIN_CNF.DRIVE)

| 값 | 뜻 | Arduino `pinMode` 이름 |
| --- | --- | --- |
| S0S1 | LOW·HIGH 모두 표준 구동 | `OUTPUT` (= `OUTPUT_S0S1`) |
| H0S1 / S0H1 | LOW만 / HIGH만 고전류 | `OUTPUT_H0S1` / `OUTPUT_S0H1` |
| H0H1 | 둘 다 고전류 | `OUTPUT_H0H1` |
| S0D1 / H0D1 | LOW만 구동, HIGH는 끊김 (오픈 드레인, wired-AND, I2C용) | `OUTPUT_S0D1` / `OUTPUT_H0D1` |
| D0S1 / D0H1 | HIGH만 구동, LOW는 끊김 (wired-OR) | `OUTPUT_D0S1` / `OUTPUT_D0H1` |

- `pinMode(핀, OUTPUT)`은 표준 구동(S0S1)이다. 전류가 더 필요하면 `pinMode(핀, OUTPUT_H0H1)`. 단 고전류 구동은 아래 "저주파 전용 핀"이 아닌 핀(NU40DK 자유 핀 중 4~8, 17, 19~23, 32, 40, 41)에서만 쓴다.

## 입력 모드와 풀업

| Arduino | 칩 설정 |
| --- | --- |
| `INPUT` | 입력, 풀 없음 |
| `INPUT_PULLUP` | 입력 + 내부 풀업 (약 13 kΩ) |
| `INPUT_PULLDOWN` | 입력 + 내부 풀다운 (약 13 kΩ) |
| `INPUT_PULLUP_SENSE`, `INPUT_PULLDOWN_SENSE`, `INPUT_SENSE_HIGH`, `INPUT_SENSE_LOW` | 위와 같고 SENSE(깨우기 감지)까지 켬 |

- NU40DK 보드 버튼(11, 12, 24, 25)은 외부 풀업이 없다. `pinMode(PIN_BUTTONx, INPUT_PULLUP)`으로 쓰고, 누르면 LOW다.
- 내부 풀업은 약해서(13 kΩ) 긴 선이나 I2C 400 kHz에는 부족할 수 있다. 외부에 4.7~10 kΩ를 단다.

## SENSE와 DETECT (깨우기 신호)

- 핀마다 SENSE를 "HIGH 감지" 또는 "LOW 감지"로 설정할 수 있다.
- 조건이 맞으면 그 핀의 DETECT 신호가 올라가고, 포트의 모든 DETECT가 합쳐져 하나의 DETECT가 된다. 이 신호로 **System OFF에서 깨어나거나**(POWER) GPIOTE PORT 이벤트를 만든다 (System ON·OFF 모두 동작).
- LATCH 레지스터에 어떤 핀이 감지됐는지 남는다. CPU가 1을 써야 지워진다.
- SENSE를 켜기 전에 핀이 이미 감지 조건이면 바로 DETECT가 올라간다. 켜기 전에 반대 레벨로 두어야 한다.
- Arduino에서는 `systemOff(핀, 깨우는레벨)`이 이 기능을 쓴다 (`power.md`).

## 인터럽트 (attachInterrupt)

- `attachInterrupt(digitalPinToInterrupt(핀), 함수, RISING/FALLING/CHANGE)`. 이 코어에서 `digitalPinToInterrupt(P)`는 P 그대로이고, 아무 GPIO나 쓸 수 있다.
- 하드웨어 GPIOTE 채널을 쓰므로 **동시에 최대 8개 핀**까지 인터럽트를 걸 수 있다 (WInterrupts.c `NUMBER_OF_GPIO_TE 8`).
- 인터럽트 함수는 짧게: 변수에 표시만 하고 실제 처리는 loop()에서 한다.

## 저주파 전용 핀 (standard drive, low frequency I/O only)

nRF52840 PS(aQFN73 핀 표)는 아래 핀을 "표준 구동, 저주파 I/O 전용"으로 권장한다. 무선 성능을 지키기 위한 권장이다.

| MCU 핀 | Arduino 핀 | NU40DK 용도 |
| --- | --- | --- |
| P0.02, P0.03, P0.28~P0.31 | 2, 3, 28~31 | 아날로그 입력 A0~A7 일부 (아날로그로 쓰면 문제없음) |
| P0.09, P0.10 | 9, 10 | NFC1, NFC2 |
| P1.01~P1.07 | 33~39 | Serial1 RX(33)·TX(34) 포함 |
| P1.10~P1.15 | 42~47 | SPI SS(44)·MOSI(45)·MISO(46)·SCK(47) 포함 |

- 이 핀들에는 고전류 구동(high drive)을 쓰지 않고, 빠르게 토글하는 신호는 가능하면 다른 핀에 둔다.
- '저주파'의 정확한 기준 숫자는 이번에 PS에서 확인하지 못했다. UART 9600~115200 bps, SPI 수 MHz는 일반적으로 쓰이지만, BLE 거리가 줄면 속도를 낮춰 본다.

## NU40DK에서 미리 정해진 핀 (요약)

| 핀 | 용도 | 주의 |
| --- | --- | --- |
| 13~16 | LED1~LED4 | **LOW = 켜짐** (액티브 로우) |
| 11, 12, 24, 25 | 버튼 1~4 | `INPUT_PULLUP`, 누르면 LOW |
| 2 (A0, P0.02) | 배터리 전압 측정(분압 ×1.47) | 센서를 연결하지 않는다 |
| 26, 27 | I2C SDA, SCL | 충전 IC(BQ25186, 0x6A)가 연결됨 |
| 9, 10 | NFC 겸용 (보드에 NFC 안테나 없음) | 부트로더가 GPIO로 설정해 둔 것으로 보여 일반 핀으로 쓸 수 있다. 다른 빈 핀을 먼저 쓴다 (`nfct.md`) |
| 18 (P0.18) | RESET 버튼 | 사용 금지 (LOW가 되면 리셋) |

정확한 표는 `board/pinmap.json`, 온보드 장치는 `board/onboard.md`가 정답이다.
