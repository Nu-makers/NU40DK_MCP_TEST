# RADIO: 2.4 GHz 무선과 BLE

출처: nRF52840 PS – RADIO (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/radio.html), Current consumption: Radio (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/_tmp/nrf52840/autodita/current/parameters.i_radio.html), Absolute maximum ratings (RF 입력 최대 10 dBm), NU-40 모듈 데이터시트 v1.0 §1.2·§6 (https://nucode.gitbook.io/nuseries/downloads/nu-40), NUCODE WIKI NU-40 (https://nucode.gitbook.io/nuseries/modules/nu-40), NUCODE 코어 1.0.2 `boards.txt`(SoftDevice S140 6.1.1), Bluefruit52Lib `bluefruit.h`·`BLEConnection.h`. 확인일 2026-12-04.

## 지원 모드 (RADIO MODE)

| 모드 | 속도 | 쓰임 |
| --- | --- | --- |
| Ble_1Mbit | 1 Mbps | 기본 BLE. 모든 스마트폰 지원 |
| Ble_2Mbit | 2 Mbps | 빠른 전송, 거리는 조금 짧음 |
| Ble_LR125Kbit / Ble_LR500Kbit | 125 / 500 kbps | Long Range(Coded PHY). 느리지만 멀리 |
| Ieee802154_250Kbit | 250 kbps | Thread, Zigbee (IEEE 802.15.4-2006, 채널 11~26 = 2405~2480 MHz) |
| Nrf_1Mbit / Nrf_2Mbit | 1 / 2 Mbps | Nordic 독자 프로토콜 (ESB 등) |

- 패킷 하나의 최대 크기: S0 + LENGTH + S1 + PAYLOAD 합쳐 258 바이트. 802.15.4는 PSDU 최대 127 바이트.

## 성능 (NU-40 모듈 데이터시트, nRF52840 사양 기준)

| 항목 | 값 |
| --- | --- |
| 송신 출력 | −20 ~ +8 dBm 조절 (레지스터에는 −40 dBm 설정도 있음) |
| 수신 감도 | −95 dBm (BLE 1 Mbps), −103 dBm (BLE 125 kbps Long Range) |
| RSSI 분해능 | 1 dB |
| 최대 RF 입력 | 10 dBm (절대 최대 정격) |
| 블루투스 | NU-40 데이터시트: "Bluetooth LE 5.4 compatible" |

- 모듈 안테나: 칩 안테나형(NCRB40N01VC)과 IPEX 외부 안테나형(NCRB40N01VI)이 있다 (NU-40 데이터시트 주문 정보). 실제 거리는 안테나, 케이스, 주변 환경에 따라 크게 달라진다.

## 무선 소비 전류 (PS 표, 대표값)

| 상태 | 조건 | 전류 |
| --- | --- | --- |
| 송신 +8 dBm, BLE 1 Mbps | DC/DC 사용 | 16.40 mA |
| 송신 0 dBm, BLE 1 Mbps | DC/DC 사용 | 6.40 mA |
| 송신 0 dBm, BLE 1 Mbps | DC/DC 미사용(LDO) | 10.80 mA |
| 송신 −40 dBm, BLE 1 Mbps | DC/DC 사용 | 3.83 mA |
| 수신 BLE 1 Mbps | DC/DC 사용 | 6.26 mA |
| 수신 BLE 1 Mbps | DC/DC 미사용(LDO) | 10.10 mA |
| 송신 0 dBm, 802.15.4 | DC/DC 사용 | 6.40 mA |
| 수신 802.15.4 | DC/DC 사용 | 6.53 mA |

- 이 표의 공통 시험 조건(VDD 전압, 온도)은 PS 전기 사양 첫 페이지에 있으나 이번에 확인하지 못했다. 실제 보드 전류는 LED, 레귤레이터, 충전 IC 때문에 더 크다.
- 이 코어는 DC/DC를 자동으로 켜지 않는다 (`power.md`). 그래서 Arduino 기본 상태는 "DC/DC 미사용" 줄에 가깝다.

## Arduino(Bluefruit)에서

| 항목 | 값 |
| --- | --- |
| 무선 스택 | Nordic SoftDevice **S140 6.1.1** (boards.txt) |
| 라이브러리 | Bluefruit52Lib (`#include <bluefruit.h>`) |
| 역할 | Peripheral, Central, 둘 다(Dual role) |
| 연결 수 | `Bluefruit.begin(Peripheral수, Central수)`. 라이브러리 최대 20 (`BLE_MAX_CONNECTION`). 연결이 늘면 RAM을 더 쓴다 |
| 송신 세기 | `Bluefruit.setTxPower(dBm)`: nRF52840은 −40, −20, −16, −12, −8, −4, 0, +2, +3, +4, +5, +6, +7, +8 |
| PHY | `Bluefruit.Connection(conn)->requestPHY(BLE_GAP_PHY_2MBPS)` 등으로 요청 가능 (상대 기기가 지원해야 함). 이 보드에서 시험하지는 않았다 |
| 서비스 예 | BLEUart(NUS), BLEDis, BLEBas, BLEHidAdafruit, BLEMidi, BLEBeacon, EddyStone, BLEDfu(OTA) |

- BLE Mesh, Thread, Zigbee, Matter는 Arduino(Bluefruit)에서 기본 제공되지 않는다. nRF Connect SDK(Zephyr)를 쓴다 (WIKI `orbital/nrf-connect-sdk`).
- 사용 예제: `connect/ble.md`.

## 주의사항

- 안테나 부분을 손·금속·배터리로 덮으면 거리가 크게 줄어든다.
- 2.4 GHz는 Wi-Fi, 다른 BLE 기기와 같은 대역이다. 교실처럼 기기가 많으면 연결이 늦거나 끊길 수 있다.
- 송신 세기를 올리면 거리는 늘지만 전류도 늘어난다 (위 표). 배터리 프로젝트는 0 dBm 이하를 먼저 써 본다.
- BLE는 블루투스 오디오(이어폰, 스피커)와 다른 기술이다. NU40DK로 블루투스 스피커처럼 소리를 보낼 수 없다.
- 무선 성능을 위해 저주파 전용 핀(`gpio.md`)에 빠른 신호를 두지 않는다.
