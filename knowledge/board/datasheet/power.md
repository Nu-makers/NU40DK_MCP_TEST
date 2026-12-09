# 칩 전원 관리와 소비 전류 (POWER)

출처: nRF52840 PS – POWER (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/power.html), Current consumption: Sleep (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/_tmp/nrf52840/autodita/current/parameters.i_sleep.html), Current consumption: Radio (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/_tmp/nrf52840/autodita/current/parameters.i_radio.html), Recommended operating conditions (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/recommended_op_conditions.html), Nordic MDK `nrf52840_bitfields.h`(REGOUT0, DCDCEN, POFCON, RESETREAS 값과 설명), NUCODE 코어 1.0.2 `wiring.c`(systemOff, waitForEvent, readResetReason, DC/DC 설정 없음), `FreeRTOSConfig.h`(tickless idle). 확인일 2026-12-04.

이 문서는 **칩(nRF52840)** 의 전원 기능이다. 보드의 전원 입력(USB, VIN, 배터리), 3.3V 레귤레이터, 충전 IC, 보드 전체 소비 전류는 `board/power.md`가 정답이다.

## 전원 공급 방식 두 가지

| 방식 | 전원 핀 | 범위 | 설명 |
| --- | --- | --- | --- |
| Normal voltage mode | VDD | 1.7 ~ 3.6 V | VDD에 바로 전원을 준다 |
| High voltage mode | VDDH | 2.5 ~ 5.5 V | 내부 REG0가 VDDH를 낮춰 VDD를 만든다 |

- High voltage mode에서 REG0 출력(VDD) 전압은 UICR.REGOUT0으로 정한다: 1.8, 2.1, 2.4, 2.7, 3.0, 3.3 V. **기본값 1.8 V** (MDK: `UICR_REGOUT0_VOUT_DEFAULT` = 1.8 V).
- 칩 안에서 다시 REG1이 코어 전압을 만든다. REG0·REG1은 각각 LDO 또는 DC/DC로 동작할 수 있다 (`POWER.DCDCEN0`, `POWER.DCDCEN`).
- DC/DC는 효율이 좋지만 칩 밖에 인덕터 같은 부품이 있어야 한다. 부품이 없는데 켜면 동작이 불안정해질 수 있다.
- NU40DK 보드는 보드 레귤레이터가 만든 3.3 V를 VDD에 공급한다 (보드 세부는 `board/power.md`).
- **이 코어는 DC/DC를 켜지 않는다** (wiring.c, Bluefruit 소스에 DC/DC 설정 없음). NU-40 모듈에 DC/DC용 인덕터가 있는지는 이번에 확인하지 못했으므로, 확인 전에는 DC/DC를 켜지 않는다.
- USB PHY는 VBUS(5 V)에서 전용 레귤레이터로 따로 전원을 받는다.

## 동작 상태

| 상태 | 뜻 | 깨어나는 방법 |
| --- | --- | --- |
| System ON, 실행 중 | CPU가 코드를 실행 | - |
| System ON, 대기(idle) | CPU가 쉬고 주변장치·타이머가 깨움 | 아무 인터럽트·이벤트 |
| System OFF | 가장 깊은 잠. 시계·CPU 모두 멈춤 | GPIO DETECT(SENSE), LPCOMP, NFC 필드, VBUS 연결, RESET 핀, 디버거 |

- System OFF에서 깨어나면 **리셋**되어 프로그램이 처음(setup)부터 다시 시작한다. RAM 내용은 원래 지워지고, 설정하면 일부를 보존할 수 있다.
- 리셋 이유는 RESETREAS 레지스터로 알 수 있다.

## 대기 전류 (PS Sleep 표, 대표값)

| 상태 | 전류 |
| --- | --- |
| System OFF, RAM 보존 없음, 리셋으로 깨움 | 0.40 µA |
| System OFF, RAM 보존 없음, LPCOMP로 깨움 | 0.86 µA |
| System OFF, RAM 256 KB 전체 보존 | 1.86 µA |
| System ON, RAM 보존 없음, 이벤트로 깨움 | 0.97 µA |
| System ON, RAM 256 KB 보존, 이벤트로 깨움 | 2.35 µA |
| System ON, RAM 보존 없음, RTC(LFRC)로 깨움 | 1.50 µA |
| System ON, RAM 256 KB 보존, RTC(LFRC)로 깨움 | 3.16 µA |
| System ON, RAM 보존, GPIOTE 입력(이벤트 모드)로 깨움 | 17.37 µA |
| System ON, RAM 보존, GPIOTE PORT 이벤트로 깨움 | 2.36 µA |
| System OFF, VDDH 5 V, REG0 3.3 V | 0.95 µA |
| System ON, VDDH 5 V, REG0 3.3 V | 1.29 µA |

- 무선을 켜면 mA 단위로 늘어난다: 송신 0 dBm 약 6.4 mA(DC/DC)·10.8 mA(LDO), 수신 약 6.3 mA(DC/DC)·10.1 mA(LDO). 자세히 `radio-ble.md`.
- 위 값은 칩만의 전류다. 보드는 LED, 레귤레이터, 충전 IC, USB 회로가 더 쓴다. 특히 보드 LED 4개는 부팅 때 켜져 있으니(LOW = 켜짐) 절전 프로젝트에서는 HIGH로 꺼 둔다.
- 공통 시험 조건(VDD, 온도)은 PS 전기 사양 첫 페이지에 있으나 이번에 확인하지 못했다.

## 전원 감시 (Power-fail comparator, POF)

- VDD가 설정 값보다 내려가면 경고 이벤트를 낸다. 설정 가능한 문턱: VDD 1.7 ~ 2.8 V (0.1 V 단위), VDDH 2.7 ~ 4.2 V (0.1 V 단위) (MDK POFCON 값).
- 배터리 전압이 낮을 때 데이터를 저장하고 끄는 용도로 쓴다.

## Arduino에서 절전하기 (이 코어)

| 방법 | 설명 |
| --- | --- |
| `delay(ms)` | FreeRTOS의 tickless idle이 켜져 있어서(`configUSE_TICKLESS_IDLE 1`) delay 동안 CPU가 자동으로 쉰다 |
| `waitForEvent()` | 다음 이벤트·인터럽트까지 CPU를 재운다 (SoftDevice가 켜져 있으면 `sd_app_evt_wait`) |
| `systemOff(핀, 깨울레벨)` | 지정한 핀이 그 레벨이 되면 깨어나는 System OFF. 깨면 리셋 |
| `readResetReason()` | 부팅할 때의 RESETREAS 값 |

### System OFF 예제 (버튼으로 깨우기)

```cpp
// System OFF 예: LED1을 3초 켰다가 가장 깊은 잠(System OFF)에 들어간다.
// 버튼1(핀 11, 누르면 LOW)을 누르면 깨어나며 리셋되어 setup()부터 다시 시작한다.
#include <Adafruit_TinyUSB.h>

void setup() {
  for (uint8_t p = PIN_LED1; p <= PIN_LED4; p++) {
    pinMode(p, OUTPUT);
    digitalWrite(p, HIGH);            // LED 끄기 (LOW = 켜짐)
  }
  digitalWrite(PIN_LED1, LOW);
  delay(3000);
  digitalWrite(PIN_LED1, HIGH);
  systemOff(PIN_BUTTON1, LOW);        // 버튼1이 LOW가 되면 깨어남 (내부 풀업 사용)
}

void loop() {
}
```

- `systemOff(핀, LOW)`는 그 핀에 내부 풀업 + LOW 감지를, `systemOff(핀, HIGH)`는 내부 풀다운 + HIGH 감지를 설정한다 (wiring.c).
- System OFF 동안에는 USB 포트도 사라진다. 다음 업로드는 버튼으로 깨운 직후 하거나 RESET 두 번(부트로더)으로 한다.

### 리셋 이유 읽기 (RESETREAS 비트)

| 비트 | 값 | 이유 |
| --- | --- | --- |
| 0 | 0x1 | RESET 핀 |
| 1 | 0x2 | 워치독(WDT) |
| 2 | 0x4 | 소프트 리셋 (예: 업로드 후 재시작) |
| 3 | 0x8 | CPU lock-up |
| 16 | 0x10000 | System OFF에서 GPIO DETECT로 깸 |
| 17 | 0x20000 | System OFF에서 LPCOMP로 깸 |
| 18 | 0x40000 | System OFF에서 디버그 인터페이스로 깸 |
| 19 | 0x80000 | System OFF에서 NFC 필드로 깸 |
| 20 | 0x100000 | System OFF에서 VBUS 연결로 깸 |

값이 0이면 전원을 처음 켠 것(power-on reset)이다.

## 절전 팁

1. 쓰지 않는 LED를 끈다 (HIGH).
2. 센서는 필요할 때만 켠다 (센서 전원을 GPIO로 켜고 끌 수 있는 작은 센서에 한해).
3. BLE 광고 간격을 늘리고 송신 세기를 낮춘다 (`Bluefruit.Advertising.setInterval`, `setTxPower`).
4. 오래 쉴 때는 `delay()`보다 System OFF가 훨씬 적게 쓴다.
5. `while(!Serial)`처럼 USB를 기다리는 코드는 배터리 동작에서 지운다.
