# I2C·SPI로 외부 모듈 연결하기

출처: NUCODE 코어 `nucode:nrf52` 1.0.2 소스 (variant.h: `PIN_WIRE_SDA 26`, `PIN_WIRE_SCL 27`, `SS 44`, `PIN_SPI_MOSI 45`, `PIN_SPI_MISO 46`, `PIN_SPI_SCK 47`; Wire_nRF52.cpp: TWIM0, 기본 100 kHz, 내부 풀업 켬; SPI.cpp: SPIM3, 기본 4 MHz), nRF52840 PS TWIM (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/twim.html), SPIM (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/spim.html), Pin assignments (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pin.html), NU-40 모듈 데이터시트 v1.0 (내부 풀업 11~16 kΩ), NU40-DK-Basic 회로도(Qwiic 4.7 kΩ 풀업, BQ25186 충전 IC가 I2C에 연결), NU-IMU WIKI (https://nucode.gitbook.io/nuseries/devices/nu-imu). 예제는 2026-12-04 컴파일 확인.

## 공통 규칙 (먼저 읽기)

- NU40DK 핀은 **3.3V**다. 모듈 VCC는 3.3V에 연결하고, 5V 신호가 핀에 들어오지 않게 한다.
- 모든 장치의 **GND를 공통**으로 연결한다.
- 보드 3V3 핀에서 센서들에 주는 전류는 합쳐서 **300 mA 미만**으로 유지한다 (자세한 전원 한계는 `board/power.md`).
- 핀 번호는 Arduino 핀 번호(숫자)로 쓴다. 정답 표는 `board/pinmap.json`.

## I2C (Wire)

두 선(SDA 데이터, SCL 클럭)에 여러 장치를 매달고 **주소**로 구분한다.

| 신호 | Arduino 핀 | MCU 핀 | 비고 |
| --- | --- | --- | --- |
| SDA | 26 | P0.26 | Qwiic 커넥터와 같은 선 |
| SCL | 27 | P0.27 | Qwiic 커넥터와 같은 선 |
| 전원 | 3V3 | | Qwiic 커넥터도 3.3V |
| GND | GND | | |

- `Wire`는 칩의 TWIM0을 쓴다. I2C 버스는 1개만 정의되어 있다 (`Wire1` 없음).
- 속도: 기본 100 kHz. `Wire.setClock(400000);`으로 400 kHz, 250 kHz도 된다 (칩이 지원하는 값은 100/250/400 kHz 세 가지뿐이고, 다른 값은 가까운 값으로 맞춰진다).
- **풀업 저항**: I2C 선에는 풀업이 꼭 필요하다.
  - 코어의 `Wire.begin()`은 칩 내부 풀업을 켠다. 내부 풀업은 약 13 kΩ(11~16 kΩ)으로 **약해서** 이것만으로는 400 kHz나 긴 선에서 불안정하다.
  - NU40DK 보드에는 SDA·SCL마다 4.7 kΩ 풀업이 두 개씩(합성 약 2.35 kΩ) 이미 있다. 그래서 추가 풀업 없이 동작한다.
  - 풀업이 달린 모듈을 여러 개 연결하면 풀업이 너무 강해질 수 있다. 3개 이상이면 모듈의 풀업 점퍼를 끊는 것을 검토한다.
- **보드에 이미 있는 장치**: 배터리 충전 IC **BQ25186이 주소 0x6A**로 항상 같은 I2C 버스에 있다. 스캐너에 0x6A가 보이는 것은 정상이다.
- **선 길이**: Qwiic 케이블이나 짧은 점퍼선(수십 cm 이내)을 쓴다. 길어지면 속도를 100 kHz로 낮춘다.

### 주소 스캐너 (가장 먼저 해 볼 것)

```cpp
// I2C 주소 스캐너: SDA=26(P0.26), SCL=27(P0.27), Qwiic 커넥터와 같은 선
#include <Adafruit_TinyUSB.h>
#include <Wire.h>

void setup() {
  Serial.begin(115200);
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 3000) delay(10);
  Wire.begin();
}

void loop() {
  int found = 0;
  Serial.println("I2C 스캔 시작...");
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.print("  장치 발견: 0x");
      if (addr < 16) Serial.print('0');
      Serial.println(addr, HEX);
      found++;
    }
  }
  if (found == 0) Serial.println("  장치 없음: 배선(SDA/SCL/3.3V/GND)과 풀업을 확인하세요");
  Serial.println();
  delay(3000);
}
```

- 센서를 하나도 안 꽂아도 `0x6A`(보드의 충전 IC)가 나온다.
- 센서를 꽂고 새 주소가 나오면 배선 성공이다. 코드의 주소를 그 값으로 맞춘다.

### 자주 쓰는 I2C 모듈 주소

| 모듈 | 기본 주소 | 바꿀 수 있는 주소 | 메모 |
| --- | --- | --- | --- |
| SSD1306 OLED 128×64 | 0x3C | 0x3D | 뒷면 저항 위치로 선택 |
| BME280 / BMP280 | 0x76 | 0x77 | SDO 핀 |
| AHT20 / AHT10 | 0x38 | - | |
| SHT31 | 0x44 | 0x45 | |
| BH1750 조도 | 0x23 | 0x5C | ADDR 핀 |
| MPU6050 | 0x68 | 0x69 | AD0 핀, DS3231 RTC(0x68)와 충돌 |
| NU-IMU (LSM6DS3TR) | 0x6A | 0x6B (SDO → 3V3 또는 SB1 납땜) | **보드 충전 IC가 0x6A → 반드시 0x6B로** (코드 주소만으로는 안 바뀜) |
| VL53L0X 거리 | 0x29 | 소프트웨어로 변경 | |
| ADS1115 ADC | 0x48 | 0x49~0x4B | ADDR 핀 |
| PCF8574 LCD 백팩 | 0x27 | 0x3F 등 | 칩 종류에 따라 다름 |
| INA219 전류 | 0x40 | 0x41~0x45 | |

- 주소는 7비트 값으로 적는다 (데이터시트에 0xD4처럼 8비트로 적혀 있으면 오른쪽으로 1비트 밀어 0x6A).
- 모듈 정보는 센서 도감(find_sensor, i2c_lookup 도구)이 정답이다. 위 표는 흔한 기본값이다.

### 5V I2C 모듈을 쓸 때

- 5V 전용 모듈(풀업이 5V에 연결된 모듈)을 그대로 꽂으면 SDA·SCL이 5V로 올라가 NU40DK 핀을 망가뜨릴 수 있다.
- 방법: (1) 3.3V로 동작하는 모듈을 고른다 (대부분의 센서 브레이크아웃은 3.3V 가능), (2) I2C 레벨 시프터(BSS138 MOSFET 방식, 양방향)를 쓴다.

## SPI

빠른 통신이 필요한 디스플레이·SD카드·RFID 등에 쓴다. 선 4개(SCK, MOSI, MISO, CS) + 전원.

| 신호 | Arduino 핀 | MCU 핀 | 하는 일 |
| --- | --- | --- | --- |
| SS (CS) | 44 | P1.12 | 장치 선택. 장치마다 다른 핀을 써도 된다 |
| MOSI | 45 | P1.13 | 보드 → 장치 데이터 |
| MISO | 46 | P1.14 | 장치 → 보드 데이터 |
| SCK | 47 | P1.15 | 클럭 |

- `SPI` 객체는 칩의 SPIM3을 쓴다. `SPI.begin()` 기본 속도는 4 MHz, 모드 0, MSB 먼저.
- 속도는 `SPISettings(속도, MSBFIRST, SPI_MODE0)`로 정한다. 125 kHz~8 MHz, SPIM3은 16·32 MHz까지 칩이 지원한다.
- 칩 사양: P1.12~P1.15는 nRF52840 PS에서 "standard drive, low frequency I/O only"(저주파 신호 권장) 핀이다. 아주 빠른 클럭은 무선 성능에 영향을 줄 수 있으니 처음에는 1~8 MHz로 쓴다.
- **CS 핀**: 장치를 쓸 때 LOW, 안 쓸 때 HIGH. 장치가 여러 개면 SCK·MOSI·MISO는 같이 쓰고 CS만 따로 둔다. 보드에 QSPI 플래시가 없으므로 17, 19~23번 핀도 추가 CS로 쓸 수 있다 (`board/pinmap.json` 확인).
- **SPI 모드(0~3)**는 장치 데이터시트를 따른다. 대부분 모드 0. 값이 이상하면 모드를 의심한다.

### SPI 기본 사용 예 (루프백 시험)

```cpp
// SPI 기본 사용 예: 핀 SS=44(P1.12), MOSI=45(P1.13), MISO=46(P1.14), SCK=47(P1.15)
// MOSI(45)와 MISO(46)를 점퍼선으로 이으면 보낸 값이 그대로 돌아온다 (루프백 시험).
#include <Adafruit_TinyUSB.h>
#include <SPI.h>

const uint8_t CS_PIN = SS;  // 44. 장치가 여러 개면 장치마다 다른 CS 핀을 쓴다

void setup() {
  Serial.begin(115200);
  pinMode(CS_PIN, OUTPUT);
  digitalWrite(CS_PIN, HIGH);  // CS는 평소 HIGH (선택 안 됨)
  SPI.begin();
}

void loop() {
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));  // 1 MHz, 모드 0
  digitalWrite(CS_PIN, LOW);
  uint8_t rx = SPI.transfer(0xA5);
  digitalWrite(CS_PIN, HIGH);
  SPI.endTransaction();
  Serial.print("보냄 0xA5, 받음 0x");
  Serial.println(rx, HEX);
  delay(1000);
}
```

- MOSI와 MISO를 이으면 `받음 0xA5`, 아무것도 안 이으면 보통 `0x0` 또는 `0xFF`가 나온다.

### SPI 모듈 고를 때

| 모듈 | 주의 |
| --- | --- |
| TFT LCD (ST7735, ST7789, ILI9341) | 3.3V 로직 모듈 사용. DC·RST 핀이 추가로 필요. Adafruit GFX 계열 라이브러리 |
| microSD 카드 모듈 | 5V용 모듈(레귤레이터·레벨 시프터 포함)은 VCC 5V가 필요할 수 있다. 3.3V 직결형을 쓰거나 설명서 확인 |
| RC522 RFID | 3.3V 전용 칩이라 잘 맞는다 |
| MAX31855/MAX6675 열전대 | 읽기 전용(MISO)만 쓰는 경우가 많다 |

## I2C와 SPI 같이 쓰기

- `Wire`(TWIM0)와 `SPI`(SPIM3)는 서로 다른 하드웨어라서 동시에 쓸 수 있다.
- nRF52840에서는 TWIM0과 SPIM0, TWIM1과 SPIM1이 같은 하드웨어 자리를 나눠 쓴다. 기본 `Wire`+`SPI` 조합에서는 문제없지만, 직접 SPIM0을 쓰는 라이브러리를 추가하면 `Wire`와 충돌할 수 있다.
- 핀은 한 번에 한 기능만 쓴다. 예: 26·27번을 I2C로 쓰면서 동시에 digitalWrite 하지 않는다.

## 배선 점검표

1. VCC → 3V3, GND → GND (먼저 전원선 확인)
2. I2C: SDA → 26, SCL → 27 (바꿔 꽂는 실수가 가장 흔함)
3. SPI: SCK → 47, MOSI → 45(모듈의 SDA·DIN·SDI라고 적혀 있기도 함), MISO → 46(DO·SDO), CS → 44
4. 스캐너·루프백 예제로 먼저 확인하고, 그다음 센서 라이브러리 예제를 올린다
5. 안 되면 `troubleshooting.md`의 "I2C 장치를 찾지 못함", "I2C 스캐너에 0x6A가 보여요"
