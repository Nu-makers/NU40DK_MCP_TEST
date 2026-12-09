# SAADC: 아날로그 입력 (analogRead)

출처: nRF52840 PS – SAADC (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/saadc.html), Pin assignments (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pin.html), NU-40 모듈 데이터시트 v1.0 표 4-7·4-8 (https://nucode.gitbook.io/nuseries/downloads/nu-40), NUCODE 코어 1.0.2 `wiring_analog_nRF52.c`·`wiring_analog.h`·`variant.h`, NU40-DK-Basic 회로도(배터리 분압 470 kΩ/1 MΩ, 하드웨어 담당 확인: ×1.47). 확인일 2026-12-04.

## 칩 사양 (SAADC)

| 항목 | 값 |
| --- | --- |
| 종류 | SAADC (축차 비교형, Successive Approximation) |
| 해상도 | 8 / 10 / 12 비트, 오버샘플링으로 14 비트 |
| 최대 샘플링 속도 | 200 ksps (NU-40 데이터시트. PS SAADC 페이지는 fSAMPLE < 1/(tACQ + tCONV) 식만 제시) |
| 입력 | AIN0~AIN7, 그리고 칩 내부 VDD, VDDH/5 |
| 채널 | 단일 입력(single-ended) 8개 또는 차동(differential) 4개 |
| 기준 전압 | 내부 0.6 V 또는 VDD/4 (채널마다 선택) |
| 이득(gain) | 1/6 ~ 4 |
| 입력 범위 | (±0.6 V 또는 ±VDD/4) ÷ gain. 단, 핀 전압은 **VSS~VDD를 넘으면 안 된다** |
| 보정 | 사용 전 한 번, 그리고 온도가 10 °C 넘게 바뀌면 다시 보정(PS 권장) |

### 핀 대응

| Arduino | MCU 핀 | SAADC 입력 | NU40DK 비고 |
| --- | --- | --- | --- |
| A0 (2) | P0.02 | AIN0 | **배터리 전압 측정 분압 회로에 연결** (VBAT = A0 전압 × 1.47) |
| A1 (3) | P0.03 | AIN1 | |
| A2 (4) | P0.04 | AIN2 | |
| A3 (5) | P0.05 | AIN3 | |
| A4 (28) | P0.28 | AIN4 | |
| A5 (29) | P0.29 | AIN5 | |
| A6 (30) | P0.30 | AIN6 | |
| A7 (31) | P0.31 | AIN7 | variant.h의 `PIN_VBAT`(=A7)는 다른 보드에서 온 값이라 NU40DK와 맞지 않는다 |

- 이 8개 핀 말고 다른 핀에서 `analogRead()`를 하면 코어가 그냥 0을 돌려준다 (오류 없음).
- variant.h의 `NUM_ANALOG_INPUTS`는 6으로 적혀 있지만 A0~A7 8개가 모두 동작한다 (코어 analogRead가 8개 핀을 처리).
- 일반 센서는 **A1~A7**을 쓴다. A0에는 이미 배터리 분압 회로가 붙어 있어 센서 값이 섞인다.

### 입력 저항과 측정 시간 (TACQ)

센서 출력 저항이 클수록 측정 시간을 늘려야 정확하다 (PS 표).

| 측정 시간 TACQ | 허용 최대 소스 저항 |
| --- | --- |
| 3 µs (코어 기본) | 10 kΩ |
| 5 µs | 40 kΩ |
| 10 µs | 100 kΩ |
| 15 µs | 200 kΩ |
| 20 µs | 400 kΩ |
| 40 µs | 800 kΩ |

- 가변저항 10 kΩ은 기본값으로 충분하다. 큰 저항 분압(예: 100 kΩ 이상)을 쓰면 `analogSampleTime(10)` 이상으로 늘린다.

## Arduino에서 쓰는 법 (이 코어)

| 함수 | 설명 |
| --- | --- |
| `analogRead(A1)` | 값 읽기. **기본 10비트 (0~1023)** |
| `analogReadResolution(비트)` | 8, 10, 12, 14 중 선택. 12 → 0~4095. 14를 고르면 코어가 14비트 설정을 쓰는데, PS는 14비트를 "오버샘플링과 함께" 쓰는 해상도로 설명하므로 `analogOversampling()`도 같이 켠다 |
| `analogReference(기준)` | 측정 범위 바꾸기 (아래 표) |
| `analogOversampling(n)` | n = 1, 2, 4, ..., 256번 평균. 잡음 감소 (속도는 느려짐) |
| `analogSampleTime(µs)` | 3, 5, 10, 15, 20, 40 µs |
| `analogReadVDD()` | 칩 전원 VDD 전압을 읽음 (현재 기준·해상도로) |
| `analogCalibrateOffset()` | 오프셋 보정 실행 |

### 기준 전압(analogReference)과 측정 범위

| 값 | 기준 | 범위 (0 ~ 최대) |
| --- | --- | --- |
| `AR_DEFAULT` / `AR_INTERNAL` (기본) | 내부 0.6 V, gain 1/6 | 0 ~ 3.6 V (단, 핀은 VDD = 3.3 V까지만) |
| `AR_INTERNAL_3_0` | 내부 0.6 V, gain 1/5 | 0 ~ 3.0 V |
| `AR_INTERNAL_2_4` | 내부 0.6 V, gain 1/4 | 0 ~ 2.4 V |
| `AR_INTERNAL_1_8` | 내부 0.6 V, gain 1/3 | 0 ~ 1.8 V |
| `AR_INTERNAL_1_2` | 내부 0.6 V, gain 1/2 | 0 ~ 1.2 V |
| `AR_VDD4` | VDD/4, gain 1/4 | 0 ~ VDD (약 3.3 V) |

- Arduino Uno의 `DEFAULT`, `INTERNAL`, `EXTERNAL` 이름은 이 코어에 없다 (컴파일 오류).
- AREF 핀 같은 외부 기준 전압 입력은 없다.

### 값 → 전압 바꾸기

- 기본 설정(10비트, AR_DEFAULT): `전압 = 값 × 3.6 / 1023`
- 12비트 + AR_DEFAULT: `전압 = 값 × 3.6 / 4095`
- AR_VDD4: `전압 = 값 × 3.3 / 최대값` (VDD가 3.3 V일 때)
- 주의: 기본 범위가 3.6 V라서, 3.3 V를 넣으면 1023이 아니라 약 938이 나온다. Uno 코드처럼 `map(값, 0, 1023, ...)`을 쓰면 범위가 조금 다르다.

### 배터리 전압 읽기 (A0)

```cpp
// 배터리 전압 읽기: A0(P0.02)는 보드 안에서 배터리 분압 회로에 연결 (VBAT = A0 전압 x 1.47)
#include <Adafruit_TinyUSB.h>

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);           // 0~4095
}

void loop() {
  int raw = analogRead(A0);
  float vA0 = raw * 3.6f / 4095.0f;   // 기본 기준(내부 0.6V, gain 1/6) -> 측정 범위 0~3.6V
  float vbat = vA0 * 1.47f;           // 분압 비율 (회로도 470k / 1M)
  Serial.print("A0 = ");
  Serial.print(vA0, 3);
  Serial.print(" V, 배터리 = ");
  Serial.print(vbat, 2);
  Serial.println(" V");
  delay(1000);
}
```

- 배터리를 연결하지 않으면 이 값은 의미가 없다.
- 분압 저항이 커서(약 1 MΩ) 값이 흔들리면 `analogSampleTime(40)`과 `analogOversampling(8)`을 써 본다. 실제 보드 측정으로 계수(1.47)를 보정하면 더 정확하다.
- 리튬폴리머 배터리는 대략 4.2 V(완충) ~ 3.3 V(거의 방전)다. 이 범위로 잔량을 대략 추정할 수 있다.

## 주의사항

- 아날로그 핀에 **VDD(3.3 V)보다 높은 전압을 넣지 않는다.** 5V 센서는 VCC를 3.3V에 연결하거나 분압한다.
- 단일 입력 모드는 보드 GND 잡음의 영향을 받는다. 값이 흔들리면 오버샘플링·평균을 쓰고, 센서 GND를 보드 GND에 짧게 연결한다.
- 큰 전류가 흐르는 모터·LED와 같은 GND를 쓰면 값이 튄다.
