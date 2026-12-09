# TIMER, RTC, WDT: 시간 관련 주변장치

출처: nRF52840 PS – TIMER (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/timer.html), RTC (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/rtc.html), WDT (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/wdt.html), Nordic MDK `nrf52840_bitfields.h`, NUCODE 코어 1.0.2 `FreeRTOSConfig.h`(tick 1024 Hz), `portmacro_cmsis.h`(FreeRTOS가 RTC1 사용), `wiring.c`, `utility/SoftwareTimer.h`. 예제는 2026-12-04 컴파일 확인. 확인일 2026-12-04.

## 한눈에 보기

| 장치 | 개수 | 클럭 | 크기 | 주 용도 |
| --- | --- | --- | --- | --- |
| TIMER | 5 (TIMER0~4) | 16 MHz 기반 (HFCLK) | 8/16/24/32비트 | 정밀한 시간 측정, 펄스 폭, 빠른 주기 |
| RTC | 3 (RTC0~2) | 32.768 kHz (LFCLK) | 24비트 카운터 | 저전력 시계, 긴 주기 깨우기 |
| WDT | 1 | 32.768 kHz | 32비트 CRV | 프로그램 멈춤 시 자동 리셋 |

## TIMER

- 개수: 5개. TIMER0·1·2는 비교 레지스터(CC) 4개, TIMER3·4는 6개.
- 비트 폭: 8/16/24/32비트 (BITMODE, 기본 16비트).
- 주파수: fTIMER = 16 MHz ÷ 2^PRESCALER, PRESCALER 0~9 (기본 4 → 1 MHz). 가장 느리면 16 MHz ÷ 512 = 31.25 kHz.
- 모드: Timer(시간 세기), Counter(이벤트 개수 세기).
- **TIMER0은 SoftDevice(BLE 스택)가 쓴다.** Arduino 코어는 TIMER1~4를 쓰지 않는다 (코어 소스 기준. 단 TIMER2의 CC[0]은 부팅 때 부트로더 버전을 읽는 데만 쓴다).
- Arduino에는 TIMER를 쉽게 쓰는 함수가 없다. 직접 레지스터(`NRF_TIMER1->...`)나 nrfx 드라이버를 쓴다 (고급).

## RTC

- 개수: 3개. RTC0은 CC 3개, RTC1·RTC2는 CC 4개.
- 24비트 카운터, 12비트 프리스케일러. fRTC = 32.768 kHz ÷ (PRESCALER + 1).

| PRESCALER | 한 칸 시간 | 한 바퀴(오버플로) |
| --- | --- | --- |
| 0 | 30.517 µs | 512 초 |
| 255 (2^8 − 1) | 7812.5 µs | 131,072 초 |
| 4095 (2^12 − 1) | 125 ms | 582.542 시간 |

- 저전력: RTC는 System ON 대기 중에도 동작한다 (RTC로 깨우는 대기 전류 약 1.5~3.2 µA, `power.md`).
- **이 보드에서의 사용**: RTC0은 SoftDevice, **RTC1은 FreeRTOS 시계(tick 1024 Hz)** 가 쓴다. 사용자가 쓸 수 있는 것은 RTC2다.
- 코어는 저속 클럭으로 32.768 kHz 크리스털(LFXO)을 쓰도록 설정되어 있다 (variant.h `USE_LFXO`). 크리스털 클럭은 내부 RC보다 정확하다.
- RTC는 "달력 시계"가 아니다. 날짜·시각을 알려면 BLE로 폰 시간을 받거나 DS3231 같은 RTC 모듈을 쓴다.

## Arduino의 시간 함수

| 함수 | 설명 |
| --- | --- |
| `millis()`, `delay()` | FreeRTOS tick(RTC1, 1024 Hz) 기반. delay 중에는 CPU가 자동으로 쉰다 |
| `micros()`, `delayMicroseconds()` | 짧은 시간 측정·대기 |
| `SoftwareTimer` | FreeRTOS 소프트웨어 타이머. loop와 따로 일정 주기로 함수 실행 |

### SoftwareTimer 예제

```cpp
// SoftwareTimer 예: loop()와 상관없이 0.5초마다 LED2를 토글한다.
#include <Adafruit_TinyUSB.h>

SoftwareTimer blinkTimer;

void onBlink(TimerHandle_t xTimerID) {
  (void) xTimerID;
  digitalToggle(PIN_LED2);
}

void setup() {
  pinMode(PIN_LED2, OUTPUT);
  digitalWrite(PIN_LED2, HIGH);
  blinkTimer.begin(500, onBlink);     // 500 ms마다 반복
  blinkTimer.start();
}

void loop() {
  delay(1000);                        // delay 중에는 CPU가 쉬어도 타이머는 동작
}
```

- 콜백 함수는 짧게 작성한다 (delay, Serial 대량 출력 금지).

## WDT (워치독)

- 32.768 kHz로 거꾸로 센다. 시간 = (CRV + 1) ÷ 32768 초. CRV는 0xF 이상. 설정 가능 범위 약 458 µs ~ 36 시간.
- "밥 주기": 켜 둔 RR 레지스터(RR[0]~RR[7])에 `0x6E524635`(`WDT_RR_RR_Reload`)를 써야 다시 처음부터 센다.
- 시간 안에 밥을 못 주면 **칩 전체가 리셋**된다. 리셋 이유는 RESETREAS 비트 1(0x2).
- **한 번 시작하면 리셋 전까지 끌 수 없다.** 설정(CRV, RREN, CONFIG)도 시작 후에는 바꿀 수 없다.
- CONFIG로 "잠잘 때 계속 셀지(SLEEP)", "디버거로 멈췄을 때 셀지(HALT)"를 정한다. PS 설명과 리셋 기본값이 헷갈리게 적혀 있으므로 코드에서 직접 설정하는 것이 안전하다.

### WDT 예제

```cpp
// WDT(워치독) 예: 5초 안에 "밥 주기"를 못 하면 보드가 자동으로 리셋된다.
#include <Adafruit_TinyUSB.h>

void setup() {
  Serial.begin(115200);
  delay(2000);
  Serial.print("리셋 이유(RESETREAS) = 0x");
  Serial.println(readResetReason(), HEX);   // 비트1(0x2)이 켜져 있으면 워치독 리셋

  NRF_WDT->CONFIG = (WDT_CONFIG_SLEEP_Run << WDT_CONFIG_SLEEP_Pos)    // 잠잘 때도 센다
                  | (WDT_CONFIG_HALT_Pause << WDT_CONFIG_HALT_Pos);   // 디버거 정지 중에는 멈춤
  NRF_WDT->CRV = 5 * 32768 - 1;                                       // 5초 = (CRV + 1) / 32768
  NRF_WDT->RREN = WDT_RREN_RR0_Enabled << WDT_RREN_RR0_Pos;           // RR[0] 사용
  NRF_WDT->TASKS_START = 1;                                           // 시작하면 리셋 전까지 끌 수 없다
}

void loop() {
  NRF_WDT->RR[0] = WDT_RR_RR_Reload;   // 밥 주기 (0x6E524635)
  delay(1000);                         // 이 줄을 delay(6000)으로 바꾸면 리셋이 일어난다
}
```

- 주의: 워치독을 켠 스케치는 업로드 중 멈추면 리셋될 수 있다. 시간은 넉넉히(수 초) 잡는다.
- 응용: 무인 센서가 멈췄을 때 자동 복구, 통신이 끊겨 멈춘 상태에서 다시 시작.
