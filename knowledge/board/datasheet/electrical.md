# 전기적 특성: 최대 정격과 동작 조건 (Electrical)

출처: nRF52840 PS – Absolute maximum ratings (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/abs_max_ratings.html), Recommended operating conditions (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/recommended_op_conditions.html), NU-40 모듈 데이터시트 v1.0 표 5-1~5-3 (https://nucode.gitbook.io/nuseries/downloads/nu-40, `NU40_DATASHEET-V1.0.pdf`). 확인일 2026-12-04.

## 핵심 한 줄

**NU40DK의 신호 핀은 3.3V다. 5V 신호를 직접 넣으면 안 된다 (5V tolerant 아님).** 핀에 넣을 수 있는 전압은 최대 VDD + 0.3 V이고, NU40DK는 VDD가 3.3V이므로 약 3.6V가 한계다.

## 절대 최대 정격 (Absolute maximum ratings)

이 값을 넘으면 칩이 영구적으로 망가질 수 있다. "이만큼까지 써도 된다"는 뜻이 아니다.

| 항목 | 최소 | 최대 | 단위 |
| --- | --- | --- | --- |
| VDD (주 전원) | −0.3 | +3.9 | V |
| VDDH (고전압 전원 입력) | −0.3 | +5.8 | V |
| VBUS (USB 전원) | −0.3 | +5.8 | V |
| I/O 핀 전압, VDD ≤ 3.6 V일 때 | −0.3 | VDD + 0.3 | V |
| I/O 핀 전압, VDD > 3.6 V일 때 | −0.3 | 3.9 | V |
| NFC 안테나 핀 전류 (NFC1/2) | | 80 | mA |
| 무선 입력 세기 (RF input level) | | 10 | dBm |
| 보관 온도 | −40 | +125 | °C |
| ESD HBM (aQFN73) | | 2 | kV |
| ESD CDM (aQFN73) | | 450 | V |
| Flash 쓰기/지우기 횟수 | | 10,000 | 회 |
| Flash 데이터 보존 (85 °C) | | 10 | 년 |

- NU-40 모듈은 aQFN73 패키지를 쓴다 (모듈 주문 정보: nRF52840-QIAA). ESD 값은 aQFN73 기준이다.
- Flash 수명: 같은 곳을 1만 번 넘게 지우고 쓰면 위험하다. 센서 값을 1초마다 Flash에 저장하는 코드는 피한다.

## 권장 동작 조건 (Recommended operating conditions)

| 기호 | 설명 | 최소 | 보통 | 최대 | 단위 |
| --- | --- | --- | --- | --- | --- |
| VDD | VDD 전원 (DC/DC 사용과 무관) | 1.7 | 3.0 | 3.6 | V |
| VDD_POR | 전원 켤 때 리셋(POR) 동안 필요한 VDD | 1.75 | | | V |
| VDDH | VDDH 전원 | 2.5 | 3.7 | 5.5 | V |
| VBUS | USB 전원 | 4.35 | 5.0 | 5.5 | V |
| tR_VDD | 전원 상승 시간 (0 → 1.7 V) | | | 60 | ms |
| tR_VDDH | 전원 상승 시간 (0 → 3.7 V) | | | 100 | ms |
| TA | 동작 온도 | −40 | 25 | 85 | °C |
| TJ | 접합부(칩 내부) 온도 | | | 90 | °C |

- 전원이 너무 천천히 올라오면 칩의 전원 리셋 회로가 제대로 동작하지 않을 수 있다 (PS 주석).
- NU40DK 보드는 보드 레귤레이터가 만든 3.3V를 VDD에 공급한다. 보드 입력 전원(USB, VIN, 배터리)과 3.3V 출력 한계는 `board/power.md`가 정답이다.

## 디지털 입력 전압 기준 (GPIO)

NU-40 모듈 데이터시트 표 5-3 기준 (nRF52840 GPIO 사양을 옮긴 값):

| 기호 | 뜻 | 최소 | 최대 |
| --- | --- | --- | --- |
| VIH | HIGH로 읽히는 입력 전압 | 0.7 × VDD (≈ 2.31 V) | VDD (3.3 V) |
| VIL | LOW로 읽히는 입력 전압 | VSS (0 V) | 0.3 × VDD (≈ 0.99 V) |
| VOH | 출력 HIGH (표준 구동, 0.5 mA) | VDD − 0.4 | VDD |
| VOL | 출력 LOW (표준 구동, 0.5 mA) | VSS | VSS + 0.4 |

- 괄호 안 숫자는 VDD = 3.3 V로 계산한 값이다.
- 0.99 V ~ 2.31 V 사이 전압은 HIGH인지 LOW인지 정해지지 않는다. 버튼·스위치는 풀업/풀다운으로 확실한 레벨을 만든다.
- 구동 전류·풀업 값은 `gpio.md`.

## 5V 장치와 함께 쓰기

| 상황 | 할 일 |
| --- | --- |
| 5V 센서 출력 → NU40DK 입력 | 분압 저항(예: 2.2 kΩ 직렬 + 3.3 kΩ GND → 약 3.0 V) 또는 레벨 시프터 |
| 5V 아날로그 센서 → A1~A7 | 센서 VCC를 3.3V에 연결하거나 분압. 아날로그 입력은 VDD를 넘으면 안 된다. A0은 배터리 측정 전용이라 쓰지 않는다 |
| 5V I2C 모듈 | 3.3V로 동작하는지 확인, 아니면 I2C 레벨 시프터(BSS138) |
| NU40DK 출력 → 5V 장치 입력 | 대부분 3.3V를 HIGH로 읽지만(예: Uno는 3.0 V 이상) 여유가 작다. 확실히 하려면 레벨 시프터 |
| 모터·릴레이·고출력 LED | 핀에 직접 연결 금지. MOSFET/트랜지스터·모터 드라이버 사용, GND 공통 |

## 확인하지 못한 것

- nRF52840 PS의 GPIO 전기 사양 표(원문)는 이번에 직접 열람하지 못했다 (사이트 접근 제한). 위 GPIO 값은 NUCODE NU-40 모듈 데이터시트 v1.0의 표를 따랐다.
