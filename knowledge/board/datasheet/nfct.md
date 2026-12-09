# NFCT: NFC 태그 기능

출처: nRF52840 PS – NFCT (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/nfc.html), Pin assignments (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pin.html), Absolute maximum ratings (NFC 핀 전류 80 mA), NU-40 모듈 데이터시트 v1.0 §4.4·§6.4 (https://nucode.gitbook.io/nuseries/downloads/nu-40), NUCODE 코어 1.0.2 `variant.h`(`PIN_NFC1 9`, `PIN_NFC2 10`), `system_nrf52840.c`(CONFIG_NFCT_PINS_AS_GPIOS), `boards.txt`. 확인일 2026-12-04.

## 칩 사양

| 항목 | 값 |
| --- | --- |
| 종류 | NFC Forum 호환 **NFC-A 듣기 장치(태그)** |
| 주파수 / 속도 | 13.56 MHz / 106 kbps |
| 리더 기능 | 없음 (다른 NFC 카드를 읽을 수 없다. 스마트폰이 NU40DK를 읽는 방향) |
| 안테나 | NFC1·NFC2 핀 사이에 외부 안테나(코일)를 차동으로 연결 |
| 핀 | NFC1 = P0.09 (Arduino 9), NFC2 = P0.10 (Arduino 10) |
| 깨우기 | SENSE 모드에서 NFC 필드를 감지하면 System ON·System OFF에서 깨어난다. System OFF에서 깨면 **리셋**되고, NFCT는 다시 켜야 한다 |
| 핀 전류 한계 | NFC1/2 최대 80 mA (절대 최대 정격) |

## NFC 핀을 GPIO로 쓰기

- UICR의 NFCPINS 레지스터 PROTECT 값이 핀 용도를 정한다.
  - **PROTECT = NFC (지운 칩의 기본값)**: 강한 필드에서 두 핀 전압 차가 약 2 V를 넘으면 보호 회로가 두 핀을 단락시킨다. 이때 **GPIO 기능은 꺼진다** → `digitalWrite(9, ...)`가 동작하지 않는다.
  - **PROTECT = Disabled**: 9·10번을 GPIO로 쓸 수 있다. 대신 NFCT는 동작하지 않는다.
- Nordic 시작 코드(`system_nrf52840.c`)는 `CONFIG_NFCT_PINS_AS_GPIOS`가 정의되어 있으면 UICR을 바꿔 GPIO로 만든다. NU40DK 코어 설정(boards.txt)에는 이 정의가 없지만, **보드에 들어 있는 부트로더(Adafruit 0.9.2 기반)의 기본 빌드가 UICR NFCPINS를 GPIO로 설정**한다. NUCODE 공식 데모도 9·10번을 OLED I2C 선으로 쓴다. → 9·10번은 일반 GPIO로 쓸 수 있는 것으로 본다(실보드 UICR 값은 확인 필요, `board/pinmap.json` 상태 ⚠️ 주의).
- GPIO로 쓸 때는 핀 용량이 크고, 두 핀을 서로 다른 레벨로 두면 누설 전류가 늘 수 있다. 절전 모드 전에는 두 핀을 같은 레벨로 둔다.
- UICR은 지우기 전까지 남는 설정이다. 초보 단계에서는 다른 빈 핀이 남아 있으면 그쪽을 먼저 쓰고, 9·10번은 핀이 모자랄 때 쓴다.
- 이 칩의 aQFN73 핀 표에서 P0.09·P0.10은 "standard drive, low frequency I/O only" 핀이다.

## Arduino에서

- NUCODE 코어(Bluefruit 포함)에는 NFC 태그용 Arduino 라이브러리가 들어 있지 않다. NFC 태그(예: URL 태그, 탭 투 페어)는 nRF Connect SDK의 NFC 라이브러리로 만드는 것이 일반적이다.
- 외부 NFC 안테나가 연결되어 있어야 한다. **NU40DK 보드에는 NFC 안테나가 없다**(V2 PCB: 9·10번은 헤더와 모듈에만 연결). NFC 태그로 쓰려면 안테나 코일을 9·10번에 직접 연결하고, UICR을 NFC 모드로 되돌려야 한다(고급).

## 응용

- 스마트폰을 대면 웹 주소 열기 (NDEF URL 태그)
- 탭 투 페어: 폰을 대면 BLE 연결 시작
- NFC 필드로 System OFF에서 깨우기 (배터리 장치)
