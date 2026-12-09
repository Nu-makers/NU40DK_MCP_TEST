# PWM: analogWrite, tone, Servo

출처: nRF52840 PS – PWM (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pwm.html), NUCODE 코어 1.0.2 `HardwarePWM.h/.cpp`(PWM 유닛 4개, 기본 16 MHz·최대값 255·up 모드), `wiring_analog.cpp`(analogWrite), `Tone.cpp`(PWM2 고정, 20~25,000 Hz), `libraries/Servo`(HardwarePWM 사용), Nordic MDK `nrf52840_bitfields.h`. 확인일 2026-12-04.

## 칩 사양

| 항목 | 값 |
| --- | --- |
| PWM 유닛 | 4개 (PWM0~PWM3) |
| 채널 | 유닛마다 4개 (OUT[0]~OUT[3]). 한 유닛의 4채널은 **주기(주파수)를 공유**, 듀티는 각각 |
| 카운터 | 15비트. COUNTERTOP 3 ~ 32767 |
| 클럭 | PWM_CLK = 16 MHz ÷ 2^PRESCALER (DIV_1 = 16 MHz, DIV_2 = 8 MHz, ... DIV_128 = 125 kHz) |
| 모드 | Up(가장자리 정렬): 주기 = COUNTERTOP ÷ PWM_CLK / Up-and-down(가운데 정렬): 주기 = 2 × COUNTERTOP ÷ PWM_CLK |
| 출력 핀 | 아무 GPIO나 지정 가능 |
| 데이터 | RAM의 시퀀스(값 목록)를 EasyDMA로 읽어 파형을 만든다. 값의 15번째 비트가 극성 |

- 최대 **16핀**(4 × 4)까지 동시에 PWM을 낼 수 있다.
- PRESCALER DIV_128 값은 MDK 헤더(`PWM_PRESCALER_PRESCALER_DIV_128`)와 코어 `setClockDiv()`에서 확인했다.

## analogWrite (이 코어)

- `analogWrite(핀, 값)`: 기본 8비트(0~255). 0 = 항상 LOW, 255 = 항상 HIGH.
- 내부 동작: 비어 있는 PWM 유닛을 하나 가져와 그 핀을 채널로 추가한다. 한 유닛에 4핀까지 넣고, 차면 다음 유닛을 가져온다.
- 기본 주파수: 16 MHz ÷ 255 ≈ **62.7 kHz** (Up 모드, COUNTERTOP = 255). 사람 눈·귀에는 깜빡임·소리가 없다.
- `analogWriteResolution(비트)`: 최대값이 2^비트 − 1로 바뀐다 (최대 15비트). 주파수도 함께 바뀐다: 16 MHz ÷ (2^비트 − 1). 예: 10비트 → 약 15.6 kHz, 12비트 → 약 3.9 kHz.
- 아무 디지털 핀에서나 된다 (Uno처럼 ~ 표시 핀만 되는 것이 아니다). 단 보드 전용 핀(NFC 9·10, SWD)은 피한다.

### 보드 LED 밝기 조절 (액티브 로우)

NU40DK LED(13~16)는 LOW = 켜짐이라 값이 반대다.

```cpp
analogWrite(PIN_LED1, 255 - 밝기);   // 밝기 0 = 꺼짐, 255 = 최대
```

## HardwarePWM으로 주파수 직접 정하기

코어는 `HwPWM0`~`HwPWM3` 객체를 준다. 모터 드라이버처럼 특정 주파수가 필요할 때 쓴다.

```cpp
// HardwarePWM으로 주파수 정하기: 핀 4(P0.04)에 1 kHz, 듀티 25%
#include <Adafruit_TinyUSB.h>  // USB 포트 유지 (다음 업로드 자동 리셋)

void setup() {
  HwPWM1.addPin(4);
  HwPWM1.begin();
  HwPWM1.setClockDiv(PWM_PRESCALER_PRESCALER_DIV_16);  // 16 MHz / 16 = 1 MHz
  HwPWM1.setMaxValue(1000);                            // 1 MHz / 1000 = 1 kHz (COUNTERTOP)
  HwPWM1.writePin(4, 250);                             // 250/1000 = 25%
}

void loop() {
}
```

- 주파수 = (16 MHz ÷ 분주) ÷ 최대값. 최대값은 3~32767.
- 같은 유닛의 다른 채널도 같은 주파수가 된다.

## tone()

- `tone(핀, 주파수)`, `tone(핀, 주파수, 시간ms)`, `noTone(핀)`.
- 주파수 범위 20 ~ 25,000 Hz. 범위를 벗어나면 무시된다.
- **PWM2 유닛을 고정으로** 쓴다. analogWrite나 Servo가 PWM2를 먼저 가져가면 tone이 실패한다 (Debug 로그: "Unable to acquire PWM peripheral"). tone을 쓸 때는 analogWrite 핀 수를 줄이거나 tone을 먼저 호출한다.
- 수동 부저(passive buzzer)는 tone으로 음을 낸다. 능동 부저(active buzzer)는 digitalWrite HIGH/LOW만으로 소리가 난다.

## Servo

- 코어에 nRF52용 Servo 라이브러리가 들어 있다 (`#include <Servo.h>`). 내부적으로 HardwarePWM 유닛을 사용한다.
- 펄스 폭 544~2400 µs, 주기 20 ms(50 Hz)가 기본값이다 (Servo.h).
- 서보 전원(특히 SG90 이상)은 보드 3.3V가 아니라 별도 5V 전원에서 주고, GND를 공통으로 연결한다. 신호선(3.3V)은 대부분의 서보가 인식한다.

## PWM 유닛 나눠 쓰기 정리

| 기능 | 쓰는 유닛 |
| --- | --- |
| analogWrite | 비어 있는 유닛을 차례로 가져감 (유닛당 4핀) |
| Servo | 비어 있는 유닛을 가져감 (서보끼리 유닛 공유) |
| tone | PWM2 고정 |
| HwPWMx 직접 사용 | 지정한 유닛 |

- 한 유닛은 한 용도(analogWrite / Servo / tone)만 가진다. 예: analogWrite 핀 5개 + Servo 1개 + tone → 유닛 4개를 모두 쓴다.
- 오류는 보통 화면에 안 나오고 "그냥 안 됨"으로 보인다. 쓰는 PWM 핀 수를 세어 본다.

## 주의사항

- PWM 핀으로 모터·고출력 LED를 직접 돌리지 않는다. MOSFET이나 모터 드라이버(예: L9110, DRV8833)의 입력으로만 쓴다.
- 핀 전류 한계는 `gpio.md` (표준 구동 최소 1 mA, 고전류 구동 최소 6 mA).
