# TWIM: I2C 마스터 (Wire)

출처: nRF52840 PS – TWIM (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/twim.html), NU-40 모듈 데이터시트 v1.0 §4.1.2·표 5-3 (https://nucode.gitbook.io/nuseries/downloads/nu-40), Nordic MDK `nrf52840_bitfields.h`(FREQUENCY 값, MAXCNT 16비트), NUCODE 코어 1.0.2 `libraries/Wire/Wire_nRF52.cpp`·`variant.h`, NU40-DK-Basic 회로도(4.7 kΩ 풀업, BQ25186), Zephyr `ti,bq25186` 바인딩 예시 주소 0x6A (https://docs.zephyrproject.org/latest/build/dts/api/bindings/charger/ti,bq25186.html). 확인일 2026-12-04.

## 칩 사양

| 항목 | 값 |
| --- | --- |
| 인스턴스 | TWIM0, TWIM1 (마스터 2개). 슬레이브용 TWIS0/1도 있음 |
| 속도 | 100 kbps, 250 kbps, 400 kbps (이 3가지뿐) |
| 데이터 전송 | EasyDMA (TXD 읽기, RXD 쓰기). 한 번에 최대 65,535 바이트 (MAXCNT 16비트) |
| 주소 | 7비트, 최대 127개 장치 |
| 핀 | 아무 GPIO나 지정 가능. 핀 설정: 입력, 구동 S0D1(오픈 드레인) |
| 클럭 스트레칭 | 지원 (단, 늘어난 뒤 첫 SCL 펄스가 I2C 규격보다 짧을 수 있다고 PS가 적고 있음) |
| 공유 자원 | TWIM0은 SPIM0·SPIS0·TWIS0과, TWIM1은 SPIM1·SPIS1·TWIS1과 같은 자리(ID)를 쓴다. 같은 번호는 동시에 하나만 |

- 마지막 줄은 코어의 인터럽트 이름 `SPIM0_SPIS0_TWIM0_TWIS0_SPI0_TWI0_IRQn`으로도 확인된다.
- 정확도는 사용하는 고속 클럭(HFCLK) 소스에 따라 다르다.

## 풀업 저항

- I2C 선(SDA, SCL)은 오픈 드레인이라 **풀업 저항이 꼭 필요**하다.
- 칩 내부 풀업은 11~16 kΩ(보통 13 kΩ)으로 약하다. NU-40 데이터시트도 "SCL·SDA에는 외부 풀업이 필요하다"고 적고 있다.
- NU40DK 보드에는 SDA·SCL마다 4.7 kΩ 풀업이 두 개씩(충전 IC 쪽 1개 + Qwiic 쪽 1개, 합성 약 2.35 kΩ) 달려 있다. 외부 모듈을 달 때 추가 풀업이 필요 없다.
- 풀업 값 고르기(일반 규칙): 100 kHz는 4.7~10 kΩ, 400 kHz는 2.2~4.7 kΩ. 모듈마다 풀업이 있으면 병렬로 합쳐져 작아진다.

## NU40DK·Arduino에서

| 항목 | 값 |
| --- | --- |
| 객체 | `Wire` 하나 (TWIM0). `Wire1`은 정의되어 있지 않다 (`WIRE_INTERFACES_COUNT 1`) |
| 핀 | SDA = 26 (P0.26), SCL = 27 (P0.27). Qwiic 커넥터와 같은 선 |
| 기본 속도 | 100 kHz |
| 속도 바꾸기 | `Wire.setClock(400000)` → 400 kHz. 100,000 이하 → 100k, 250,000 이하 → 250k, 그 이상 → 400k로 맞춰진다 |
| 내부 풀업 | `Wire.begin()`이 SDA·SCL에 내부 풀업을 켜고 S0D1(오픈 드레인)로 설정한다 |
| 보드 장치 | 충전 IC **BQ25186이 0x6A**로 항상 연결되어 있다 (스캔하면 보임) |

```cpp
#include <Wire.h>
Wire.begin();              // SDA 26, SCL 27
Wire.setClock(400000);     // 필요할 때만 400 kHz
Wire.beginTransmission(0x3C);
Wire.write(0x00);
uint8_t err = Wire.endTransmission();   // 0 = 성공, 2 = 주소 응답 없음(NACK)
```

- 0x6A를 쓰는 센서(LSM6DS3, NU-IMU 기본값)는 주소를 0x6B로 바꿔야 한다.
- 주소 스캐너 예제와 모듈 주소 표: `connect/i2c-spi.md`.

## 주의사항

- 3.3V 버스다. 5V 풀업이 달린 모듈은 레벨 시프터를 쓴다.
- 선이 길거나(수십 cm 이상) 장치가 많으면 100 kHz로 낮춘다.
- I2C 핀(26·27)을 쓰는 동안에는 같은 핀을 digitalWrite 등 다른 용도로 쓰지 않는다.
- 같은 주소의 장치 두 개는 같은 버스에 둘 수 없다.
