# NU40DK 보드 개요

> 기준: NU40-DK-Basic-V2 설계(2026-11-01), BOM, NUCODE nrf52 코어 1.0.2, NUCODE WIKI.
> 지식 베이스 버전: 2026.12.04

NU40DK는 NUCODE의 NU-40 모듈(Nordic **nRF52840**)을 쓴 개발 보드입니다.
USB-C로 코드를 올리고, 블루투스(BLE)·센서·배터리 프로젝트를 만들 수 있습니다.
Arduino IDE와 arduino-cli에서 보드 이름 `NU40DK nRF52840`(FQBN `nucode:nrf52:nu40dk`)으로 씁니다.

## 처음 쓰는 사람이 먼저 알아야 할 것

1. **3.3V 보드입니다.** 핀에 5V 신호를 바로 넣지 마세요.
2. **LED 4개는 `LOW`에서 켜집니다.** `digitalWrite(LED_BUILTIN, LOW)`가 켜기입니다.
3. **버튼 4개는 `INPUT_PULLUP`으로 읽습니다.** 누르면 `LOW`입니다.
4. **`A0`은 배터리 전압 측정 전용입니다.** 아날로그 센서는 `A1`~`A7`에 연결하세요.
5. **I2C(26·27번, Qwiic)에는 충전 IC(주소 `0x6A`)가 이미 있습니다.** 스캐너에 `0x6A`가 보이면 정상입니다.
6. **USB 케이블은 데이터용이어야 합니다.** 업로드가 안 되면 RESET 버튼을 빠르게 두 번 누르세요.
7. **배터리를 꽂기 전에 커넥터 옆 `+`/`−` 표시를 확인하세요.** 보드 버전에 따라 극성이 반대입니다.

핀 번호는 `pinmap.md`, 전원은 `power.md`, LED·버튼 사용법은 `onboard.md`를 보세요.

## 주요 사양

| 항목 | 내용 |
| --- | --- |
| 모듈 | NUCODE NU-40 `NCRB40N01VC` (칩 안테나형, 보드 지정자 X1) |
| MCU | Nordic nRF52840 (QIAA), Arm Cortex-M4F 64 MHz, FPU |
| 메모리 | Flash 1 MB, RAM 256 KB |
| Arduino에서 쓸 수 있는 크기 | 프로그램 최대 815,104 바이트(약 796 KB), 변수 최대 237,568 바이트(약 232 KB) – SoftDevice·부트로더가 나머지를 사용 |
| 무선 | Bluetooth LE (Arduino 코어는 SoftDevice S140 6.1.1 사용), IEEE 802.15.4(Thread·Zigbee는 nRF Connect SDK 필요), 송신 출력 최대 +8 dBm |
| NFC | 칩에는 있으나 **보드에 NFC 안테나 없음** |
| USB | USB-C, nRF52840 내장 USB 2.0 Full Speed (별도 USB-시리얼 칩 없음) |
| USB ID | VID `0x239A`, 스케치 실행 중 PID `0x80AC`, 부트로더 PID `0x00DA`(실보드 확인) 또는 `0x00AC`(코어 1.0.2 hex) |
| 로직 전압 | 3.3 V (GPIO 최대 3.6 V) |
| GPIO | 48개(0~47번): 자유 32개, 주의 4개, 보드 부품 연결 9개, 사용 금지 3개(0, 1, 18). 0·1번(P0.00/P0.01)은 32 kHz 크리스털 전용이라 헤더의 같은 이름 패드는 MCU와 연결되어 있지 않음. 모든 GPIO에서 PWM 가능 |
| 아날로그 입력 | 8개(`A0`~`A7`, `A0`은 배터리 측정용). 기본 10비트, `analogReadResolution(12)`로 12비트. 기본 입력 범위 0~3.6 V |
| 통신 | I2C 1개(`Wire`, Qwiic), SPI 1개, UART 2개(`Serial1`, `Serial2`), USB `Serial` |
| 전원 입력 | USB-C 5 V, VIN(`VEXT`) 5~12 V, 1셀 리튬폴리머 배터리(1.25 mm 2핀) |
| 3.3V 출력 | TPS7A3701 LDO, 정격 1 A (보드 입력 제한 때문에 센서용으로는 300 mA 이하 권장) |
| 충전 | TI BQ25186 (I2C 0x6A), 기본 4.2 V 충전 |
| 크기 | 80.0 × 21.0 mm |
| 헤더 | 2.54 mm 31핀 × 2줄, 줄 간격 17.78 mm(700 mil), 캐스터레이티드 홀 |
| 기타 커넥터 | Qwiic(1.0 mm 4핀), SWD 보조 헤더(1.27 mm 5핀), Cortex 디버그(1.27 mm 2×5핀) |

## 보드 위 부품

| 지정자 | 부품 | 역할 |
| --- | --- | --- |
| X1 | NCRB40N01VC | NU-40 모듈 (nRF52840 + 칩 안테나) |
| Y1 | DF2032K76812001 | 32.768 kHz 크리스털 (P0.00/P0.01 사용) |
| J1 | TYPE-C-31-M-12 | USB-C 커넥터 (CC 5.1 kΩ 풀다운 R4/R5) |
| U2 | USBLC6-2P6 | USB 데이터선 정전기 보호 |
| FB1 | 1608 페라이트 비드 (1000 Ω@100 MHz) | USB 5V 노이즈 필터 |
| D1, D3 | SBR2U60S1F-7 (60 V 2 A) | VIN·USB 전원 역류 방지 다이오드 |
| D5 | CDSOD323-T15LC | VIN 서지 보호 (15 V TVS) |
| U3 | BQ25186DLHR | 배터리 충전 + 전원 경로 IC (I2C 0x6A) |
| D2 | ESD9B5.0ST5G | 배터리 단자 정전기 보호 |
| U1 | TPS7A3701DRVR | 3.3 V LDO 레귤레이터 (1 A) |
| J2 | ACES 50273-00201-001 | 배터리 커넥터 (1.25 mm 2핀, 잠금형) |
| J3 | ACES 50228-0040N-001 | Qwiic 커넥터 (1.0 mm 4핀) |
| J4 | HX JN1.27-2x5 | Cortex 디버그 커넥터 (NU-DAP 10핀 케이블) |
| P3 | 1.27 mm 5핀 | SWD 보조 헤더 (3V3, SWDIO, GND, SWCLK, RST) |
| D7~D10 | KT-0603G (초록 525 nm) | 사용자 LED1~LED4 (P0.13~P0.16) |
| U4, U5 / Q2, Q3 | NC7WZ14P6X / EMH60T2R | LED 구동 회로 (인버터 + NPN, 그래서 LOW = 켜짐) |
| D4 | KT-0603R (빨강) | 전원 LED (3.3 V가 있으면 켜짐) |
| D6 | KT-0603O (주황) | 외부 전원(USB/VIN) 정상 표시 (충전 IC `/PG`) |
| Q1 | DMG1029SV-7 | 전원 LED·주황 LED 스위치 |
| SW1~SW5 | YZA-042-1.5 | 사용자 버튼 S1~S4 + RESET 버튼 S5 |
| SB1~SB18 | 솔더브리지 (0 Ω) | 회로 선택용. 실장: SB4/5/6/9/10/14/15/16/17/18 |

## 보드 버전 (V1 / V2)

- WIKI에는 NU-40 DK V1과 V2가 있으며 "핀 배치는 같다"고 적혀 있습니다.
- 설계 파일 비교 결과 헤더·Qwiic·SWD·모듈 연결은 같습니다.
- **배터리 커넥터(J2) 극성만 반대입니다.** 실크로 버전을 구분하세요.
  - V2 실크: `NU40DK-Basic-V2` 문구와 `+`/`−` 표시
  - V1 실크: `BAT+`/`BAT−` 표시
- 저장소의 `schematic.pdf`는 공개 자료 ZIP의 회로도(2026-07-02 출력, V1)입니다.

## 실크 이름과 코드 이름

| 보드 실크 | 그림(pinout.png) | 코드·문서 |
| --- | --- | --- |
| `VEXT` | VIN | VIN |
| `VMOD` | 3V3 | 3V3 |
| `P0.13`~`P0.16` (LED 옆) | LED0~LED3 | `PIN_LED1`~`PIN_LED4` |
| `RESET P0.18` | S5 RESET | RESET |

## Arduino 개발 환경 정보

| 항목 | 값 |
| --- | --- |
| 보드 패키지 | `NUBoards nRF52` 1.0.2 (`nucode:nrf52`) |
| 보드 이름 / FQBN | `NU40DK nRF52840` / `nucode:nrf52:nu40dk` |
| 업로드 방식 | USB 시리얼 DFU (adafruit-nrfutil, 1200bps 터치로 부트로더 진입) |
| 부트로더 | Adafruit nRF52 UF2 부트로더 0.9.2 기반 (`firmware/bootloader/README.md`) |
| 32 kHz 클록 | 외부 크리스털 사용(`USE_LFXO`) |

## 처음 해 볼 것

1. USB-C 케이블로 PC에 연결합니다. 빨간 전원 LED가 켜지는지 봅니다.
2. Blink 예제를 올립니다. 이때 `LOW`가 켜기라는 점만 기억하세요.
3. 버튼 S1(11번)을 `INPUT_PULLUP`으로 읽어 LED를 켜 봅니다.
4. Qwiic 센서를 연결하고 I2C 스캐너로 주소를 확인합니다(`0x6A`는 보드 충전 IC).

## 근거

- 회로·부품: NU40-DK-Basic-V2 PcbDoc 넷리스트, BOM(Default, NU40-DK-C), 보드 외곽 Gerber.
- 코어 정보: `variant.h`, `boards.txt`, 부트로더 hex 문자열(`Model: NUCODE nRF52840 DK`, `Board-ID: NU40DK-v2`).
- 모듈 사양: NUCODE WIKI `modules/nu-40`.

## 확인 필요

- 수업에 쓰는 보드가 V1인지 V2인지 (배터리 극성 때문에 중요).
- 보드 자체 소모 전류 실측값.
