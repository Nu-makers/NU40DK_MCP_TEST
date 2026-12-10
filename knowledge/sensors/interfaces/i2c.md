# I2C (Qwiic) 센서 연결 가이드

## I2C란?

I2C는 **선 2개(SDA, SCL)**로 여러 센서와 대화하는 통신 방식입니다.
센서마다 **주소**(예: `0x3C`, `0x76`)가 있어서, 같은 선에 여러 개를 연결해도 구분됩니다.
Arduino에서는 `Wire` 라이브러리(코어 내장)를 씁니다.

대표 모듈:

| 모듈 | 카탈로그 id | 주소 |
| --- | --- | --- |
| OLED 128x64 | ssd1306, sh1106 | 0x3C (또는 0x3D) |
| 온습도·기압 | bme280, bmp280 | 0x76 (또는 0x77) |
| 온습도 | aht20 | 0x38 |
| 온습도 | sht31 | 0x44 (또는 0x45) |
| 6축 IMU | mpu6050 | 0x68 (또는 0x69) |
| NU-IMU (LSM6DS3TR-C) | nu-imu | **0x6B 사용**: SDO → 3V3 선(또는 뒷면 SB1 납땜). 기본 0x6A는 보드 충전 IC와 충돌 · **Qwiic 케이블 + SDO 점퍼선 1개** |
| 조도 | bh1750 | 0x23 (또는 0x5C) |
| 레이저 거리 | vl53l0x | 0x29 |
| LCD1602 I2C | lcd1602-i2c | 0x27 (또는 0x3F) |
| 심박·산소 | max30102 | 0x57 |
| 터치 12채널 | mpr121 | 0x5A |
| 서보 드라이버 16채널 | pca9685 | 0x40 |
| 전류·전압 | ina219 | 0x40 |

주소 목록 전체는 `knowledge/sensors/i2c-addresses.json` 또는 `i2c_lookup` 도구로 찾을 수 있습니다.

## 모듈을 보고 알아보는 법

- 핀에 `SDA`, `SCL`이 있으면 I2C입니다.
- `SDA/SDI`, `SCL/SCK`처럼 두 이름이 함께 쓰여 있으면 I2C와 SPI를 모두 지원하는 모듈입니다. 보통 I2C로 쓰면 편합니다.
- `ADDR`, `AD0`, `SDO`, `A0/A1/A2` 핀은 **주소 바꾸기 핀**입니다. 연결하지 않으면 기본 주소입니다.
- 검은색 4핀 작은 커넥터(JST-SH)가 있으면 **Qwiic/STEMMA QT** 모듈입니다. 케이블만 꽂으면 됩니다.

## NU40DK 연결 (기본 I2C = `Wire`)

| 모듈 핀 | NU40DK | 메모 |
| --- | --- | --- |
| VCC / VIN / 3V3 | 3V3 | 대부분 3.3V로 동작 |
| GND | GND | |
| SDA | 26 (P0.26, `SDA`) | 오른쪽 헤더 R7 |
| SCL | 27 (P0.27, `SCL`) | 오른쪽 헤더 R6 |

- **Qwiic 커넥터**에도 같은 26/27번이 연결되어 있습니다. Qwiic 케이블을 쓰면 점퍼선이 필요 없습니다.
- Qwiic 전원은 **3.3V**입니다.
- 코드에서 핀 번호를 따로 정할 필요가 없습니다. `Wire.begin();`만 쓰면 26/27번을 씁니다.
- 26/27번은 **I2C 전용**으로 쓰세요. 일반 디지털 입출력으로 쓰면 안 됩니다 (아래 온보드 장치 때문).

## NU40DK 온보드 I2C 장치 (꼭 알아두기)

- 보드 안의 **충전 IC BQ25186**이 같은 I2C 선(26/27)에 항상 연결되어 있습니다. 주소는 **0x6A**입니다.
  - 그래서 I2C 스캐너를 돌리면 센서를 하나도 안 꽂아도 **0x6A가 항상 보입니다.** 정상입니다.
  - **0x6A 주소를 쓰는 센서와 충돌**합니다. 대표적으로 **NU-IMU(LSM6DS3TR-C)의 기본 주소가 0x6A**입니다 → NU40DK에서는 NU-IMU를 **SDO 핀을 3V3에 연결**(또는 모듈 뒷면 SB1 솔더 브리지 납땜)해서 **0x6B**로 바꿔 쓰세요. 코드에 0x6B라고만 쓰면 모듈 주소는 0x6A 그대로라 `begin_I2C(0x6B)`가 실패합니다 (`nu-imu` 카탈로그 참고).
- 보드에 **4.7kΩ 풀업 저항이 2개씩**(합쳐서 약 2.35kΩ) 이미 달려 있습니다. **풀업 저항을 따로 달 필요가 없습니다.**

## 전압 주의

- 대부분의 I2C 브레이크아웃 모듈은 3.3V에서 잘 동작합니다.
- **LCD1602 I2C(PCF8574)**처럼 5V가 필요한 모듈은 VCC를 VBUS(5V)에 연결해야 합니다.
  - 이때 모듈의 풀업 저항이 SDA/SCL을 5V로 끌어올릴 수 있습니다. **양방향 레벨 시프터(BSS138)**를 쓰는 것이 안전합니다. [5v-modules.md](5v-modules.md) 참고.
- I2C는 풀업 저항이 필요하지만 NU40DK 보드에 이미 있습니다. 모듈에 달린 풀업도 그대로 두면 됩니다.
  - 모듈을 아주 많이 연결하면 풀업이 너무 강해져 통신이 불안정할 수 있습니다. 3~4개 이하는 대체로 괜찮습니다.

## 1단계: I2C 스캐너로 주소 확인하기

센서를 연결한 뒤 가장 먼저 **I2C 스캐너**를 실행하세요.
`knowledge/examples/i2c_scanner` 예제를 써도 됩니다.

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다
#include <Wire.h>

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  Wire.begin();   // SDA=26, SCL=27 (Qwiic)
  Serial.println("I2C 스캔 시작");
}

void loop() {
  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.print("찾음: 0x");
      if (addr < 16) Serial.print("0");
      Serial.print(addr, HEX);
      if (addr == 0x6A) Serial.print("  (보드 충전 IC BQ25186 - 항상 보임)");
      Serial.println();
      if (addr != 0x6A) found++;
    }
  }
  if (found == 0) Serial.println("외부 센서 없음 - 배선(SDA/SCL/전원)을 확인하세요");
  Serial.println("---");
  delay(3000);
}
```

찾은 주소를 `i2c_lookup` 도구에 넣으면 어떤 센서인지 알려 줍니다.
0x6A는 보드 충전 IC이므로 센서 목록에서 빼고 보세요.

## 2단계: 센서 라이브러리 사용

센서 칩 이름(BME280, SSD1306 등)을 알면 라이브러리를 설치해 씁니다.
`sensor_guide` 도구가 라이브러리 이름과 예제를 알려 줍니다.

```cpp
// 예: BME280 (Adafruit BME280 Library)
#include <Adafruit_TinyUSB.h>
#include <Wire.h>
#include <Adafruit_BME280.h>

Adafruit_BME280 bme;

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  if (!bme.begin(0x76)) {               // 스캐너에서 찾은 주소
    Serial.println("BME280을 찾을 수 없어요");
    while (1) delay(10);
  }
}

void loop() {
  Serial.print(bme.readTemperature()); Serial.println(" C");
  delay(1000);
}
```

## 주소가 겹칠 때

- 같은 주소의 센서 2개는 그대로 함께 쓸 수 없습니다.
- **0x6A는 보드 충전 IC가 이미 쓰고 있습니다.** 0x6A 센서(NU-IMU, LSM6DS 계열)는 주소를 0x6B로 바꾸세요.
- 모듈의 `ADDR`/`AD0`/`SDO`/`SA0` 핀을 3V3이나 GND로 바꾸면 주소가 바뀌는 제품이 많습니다 (예: BME280 0x76↔0x77, MPU6050 0x68↔0x69, LSM6DS3 0x6A↔0x6B).
- 주소를 못 바꾸면 **TCA9548A I2C 멀티플렉서**(0x70)를 씁니다.

## 자주 하는 실수

- SDA와 SCL을 바꿔 꽂음 → 스캐너에 외부 센서가 안 나옵니다(0x6A 충전 IC만 보임). 26=SDA, 27=SCL.
- 스캐너의 0x6A를 내 센서로 착각 → 0x6A는 보드 충전 IC입니다. 센서를 빼도 보이면 보드 것입니다.
- NU-IMU를 기본 주소(0x6A)로 씀 → 충전 IC와 충돌해 값이 이상합니다. SDO를 3V3에 연결(또는 SB1 납땜)해 0x6B로 바꾸세요.
- 코드만 `begin_I2C(0x6B)`로 바꾸고 SDO 선을 안 꽂음 → 모듈은 여전히 0x6A라 "찾지 못했습니다"가 나옵니다. I2C 스캐너에 0x6B가 보여야 합니다.
- 예제 코드의 주소가 다름 → 0x3C/0x3D, 0x76/0x77처럼 제품마다 다릅니다. 스캐너 결과를 쓰세요.
- Uno 예제의 `A4`(SDA), `A5`(SCL) 배선을 따라 함 → NU40DK에서 A4/A5는 I2C가 아닙니다. 26/27을 쓰세요.
- 5V 모듈을 레벨 시프터 없이 연결 → 동작하더라도 보드에 무리가 갈 수 있습니다.
- `Adafruit_TinyUSB.h` 누락 → `undefined reference to Serial` 오류.

## AI에게 이렇게 물어보세요

- "I2C 스캐너를 돌렸더니 0x3C랑 0x76이 나왔어. 무슨 센서야?"
- "Qwiic으로 OLED를 연결했어. 화면에 온도를 표시하는 코드 만들어줘."
