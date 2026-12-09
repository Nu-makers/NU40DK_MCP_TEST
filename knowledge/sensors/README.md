# 센서 지식 베이스 사용법과 센서 추가 방법

이 폴더는 `find_sensor`, `sensor_guide`, `i2c_lookup` 도구와 배선 그림(render_wiring)이 읽는 센서 정보입니다.
서버 코드를 고치지 않고 JSON 파일 하나만 추가하면 새 센서가 검색됩니다.

## 폴더 구성

| 경로 | 내용 |
| --- | --- |
| `catalog/<id>.json` | 센서/모듈 1개 = 파일 1개 (`SensorEntry` 형식, `server/src/core/types.ts`) |
| `interfaces/*.md` | 목록에 없는 센서를 위한 인터페이스별 안내 (digital-in, analog, i2c, spi ...) |
| `pin-labels.json` | 모듈에 인쇄된 핀 이름 → 역할(vcc, gnd, sda ...) 자동 추론표 |
| `i2c-addresses.json` | I2C 주소 → 장치 이름 (i2c_scanner 결과 해석용) |
| `_template.json` | 새 센서를 만들 때 복사할 견본 (catalog 밖에 있어 검색되지 않음) |

예제 스케치는 `knowledge/examples/<이름>/`, 설치 허용 라이브러리는 `knowledge/libraries.json` 에 있습니다.

## 새 센서 추가 순서

1. `_template.json` 을 `catalog/<id>.json` 으로 복사합니다.
   - `id` 는 파일 이름과 똑같이, 소문자와 `-` 만 씁니다. 예: `ky-018`, `bme280`, `hc-sr04`
2. 모듈에 **인쇄된 핀 이름 그대로** `module_pins` 를 적습니다. 역할은 `pin-labels.json` 을 참고하세요.
3. `default_wiring` 을 아래 핀 규칙대로 정합니다. 핀 번호는 `knowledge/board/pinmap.json` 에서 `status: "free"` 인지 확인하세요.
4. 라이브러리가 있으면 `arduino-cli lib search` 에 나오는 **정확한 이름**을 `library.name` 에 적습니다.
5. `snippet` 을 완전한 스케치로 쓰고 실제로 컴파일합니다.
   ```bash
   arduino-cli compile --fqbn nucode:nrf52:nu40dk <스케치폴더>
   ```
   성공하면 `verified.compile` 과 `library.verified_compile` 을 `true` 로 바꿉니다.
   실배선으로 동작을 확인했으면 `verified.hardware` 도 `true` 로 바꾸고 `note` 에 날짜를 적습니다.
6. 개인 PC 에서만 쓰려면 `<문서>/NU40-Projects/.nu40/knowledge/sensors/catalog/` 에 두면 됩니다.

## NU40DK 핀 규칙 (default_wiring)

| 용도 | 추천 핀 (앞에서부터 사용) |
| --- | --- |
| 아날로그 입력 | A1(3), A2(4), A3(5), A4(28), A5(29), A6(30), A7(31) — **A0(2)는 배터리 측정 전용이라 금지** |
| 디지털 입출력·PWM·1-Wire·IR·펄스 | 42, 43, 40, 41, 35, 36, 32, 37, 38, 39, 7, 6, 8, 5 |
| I2C (Qwiic) | SDA 26, SCL 27 (보드에 풀업 저항과 충전 IC 0x6A 가 항상 연결됨) |
| SPI | MOSI 45, MISO 46, SCK 47, CS 44 (+ DC/RST 는 디지털 목록에서) |
| UART | Serial1 RX 33, TX 34 (모듈 TX → 33, 모듈 RX → 34) |
| 전원 | 기본 `3V3`. 정말 5V 가 필요한 모듈만 `VBUS`(USB 5V) |

- 쓰지 말 것: 0·1(크리스털), 2(A0, 배터리 측정), 18(RESET), 9·10(NFC, 가능하면 피하기), 11·12·24·25(온보드 버튼), 13~16(온보드 LED).
- **온보드 LED(13~16)는 LOW = 켜짐, HIGH = 꺼짐** 입니다. 코어의 `LED_STATE_ON` 값은 회로와 반대이니 쓰지 마세요.
- **온보드 버튼(11, 12, 24, 25)** 은 `INPUT_PULLUP`, 누르면 `LOW` 입니다.
- 모듈 출력이 5V 가 될 수 있으면(`VBUS` 전원) `needs_level_shift: true` 로 하고 `cautions` 에 분압 저항(예: 1kΩ/2kΩ)이나 레벨 시프터를 적으세요.

## 모든 스케치의 공통 규칙 (nucode:nrf52 1.0.2)

- 맨 위에 `#include <Adafruit_TinyUSB.h>` 를 넣습니다.
  - 없으면 `Serial` 이 링크 오류(`undefined reference to 'Serial'`)가 납니다.
  - `Serial` 을 안 써도 넣어야 업로드 후 USB 포트가 살아 있어, 다음 업로드 때 RESET 두 번 누르기가 필요 없습니다.
- `Serial.begin(115200);` 뒤에 `while (!Serial && millis() < 3000) delay(10);` 를 쓰면 시작 메시지를 놓치지 않습니다.
- 아날로그 기본 기준전압은 내부 3.6V 입니다. `analogReference(AR_VDD4);` 를 쓰면 0~3.3V 가 0~1023 이 됩니다.
- Servo, Wire, SPI, RotaryEncoder, Bluefruit52Lib, SoftwareSerial 은 코어 내장이라 설치하지 않습니다.

## 필드 설명

| 필드 | 뜻 |
| --- | --- |
| `id` | 고유 ID. 파일 이름과 같아야 함 |
| `name` / `name_en` | 한국어 표시 이름 / 영어 이름 |
| `aliases` | 검색어: 키트 번호(KY-018), 모델명(DHT11), 한국어·영어 별명 |
| `category` | environment, light, sound, motion, distance, input, output, display, actuator, communication, power, other |
| `kits` | 포함된 키트 (예: `keyes-37`) |
| `interface` | digital-in, digital-out, pwm, analog, i2c, spi, uart, onewire, single-wire, ir, pulse, quadrature |
| `supply` | 모듈 전원 범위(`min_v`, `max_v`)와 NU40DK 권장 전원 핀(`3V3` / `VBUS` / `VIN`) |
| `works_at_3v3` | 3.3V 에서 동작: `yes` / `no` / `maybe` (maybe·no 는 이유를 cautions 에) |
| `needs_level_shift` | 모듈 출력이 5V 가 될 수 있어 분압·레벨 시프터가 필요한지 |
| `module_pins` | 모듈에 인쇄된 핀 이름과 역할(role), 설명 |
| `default_wiring` | 추천 배선. `board` 는 Arduino 핀 번호(숫자) 또는 `"3V3"`, `"GND"`, `"VBUS"`, `"VIN"` |
| `i2c_addresses` | I2C 주소 목록 (`"0x76"` 형식) |
| `library` | `name`(arduino-cli 설치 이름), `include`, `version`, `verified_compile`, `alternatives` / 없으면 `null` |
| `example` | `knowledge/examples/` 안의 예제 폴더 이름 / 없으면 `null` |
| `snippet` | 기본 배선 핀을 쓰는 짧은 완전한 스케치 |
| `uno_conversion` | Uno 매뉴얼 핀 → NU40DK 핀 바꾸기 안내 (KY 키트) |
| `cautions` | 학생용 주의사항 (한국어, 짧게) |
| `beginner_tip` | 처음 쓰는 학생을 위한 한 줄 팁 |
| `ideas` | 응용 작품 아이디어 |
| `verified` | `compile`(실제 컴파일 결과), `hardware`(실배선 확인), `note` |
| `source` | 근거 자료 (데이터시트, 매뉴얼, URL) |

## 목록에 없는 센서를 만났을 때

1. `interfaces/identify-unknown-sensor.md` 의 순서대로 칩 이름·전압·인터페이스를 확인합니다.
2. I2C 센서라면 `examples/i2c_scanner` 로 주소를 찾고 `i2c-addresses.json` 에서 이름을 찾습니다.
3. 핀 이름은 `pin-labels.json` 으로 역할을 추론합니다 (예: `CLK` 는 SPI 클럭일 수도, 엔코더 A상일 수도 있음).
4. 동작을 확인했으면 이 README 의 순서대로 `catalog/` 에 추가해 다음 학생도 쓸 수 있게 합니다.
