# 적외선 (IR) 리모컨 수신·송신 가이드

## 적외선 통신이란?

TV 리모컨처럼 **눈에 보이지 않는 빛(적외선)**을 깜빡여서 신호를 보내는 방식입니다.
리모컨 버튼마다 고유한 코드가 있어서, 그 코드를 받아 보드를 조종할 수 있습니다.

| 모듈 | 카탈로그 id | 역할 |
| --- | --- | --- |
| IR 수신기 (VS1838B 등) | ky-022 | 리모컨 신호 받기 |
| IR 송신 LED | ky-005 | 리모컨 신호 보내기 |

장애물 감지(ky-032), 라인 트래킹(ky-033), 포토 인터럽터(ky-010)도 적외선을 쓰지만 **단순 디지털 입력**입니다. [digital-in.md](digital-in.md)를 보세요.

## 모듈을 보고 알아보는 법

- **수신기(KY-022)**: 검은색 반구 모양 부품(3다리). 핀 `S`(신호), 가운데 `+`(전원), `-`(GND).
- **송신기(KY-005)**: 투명하거나 보라빛 LED 1개. 핀 `S`, `+`(없을 수 있음), `-`.

## 전압

- 수신기(VS1838B)는 2.7V~5.5V에서 동작합니다. **3V3**에 연결하세요.
- 송신 LED는 핀에서 직접 켜면 거리가 1m 정도로 짧습니다. 멀리 보내려면 트랜지스터로 구동하세요.

## NU40DK 추천 핀

| 모듈 | 모듈 핀 | NU40DK |
| --- | --- | --- |
| IR 수신 (ky-022) | S | **42** (P1.10) |
| | + | 3V3 |
| | - | GND |
| IR 송신 (ky-005) | S | **43** (P1.11) |
| | - | GND |

## 라이브러리

- `IRremote` (Armin Joachimsmeyer, 4.x 버전)
- 4.x는 예전 3.x와 코드가 다릅니다. `#include <IRremote.hpp>`, `IrReceiver.begin(핀)`을 씁니다.
- 인터넷의 옛 예제(`IRrecv irrecv(11); decode_results results;`)는 4.x에서 그대로 안 됩니다.
- NU40DK(nRF52)에서의 컴파일 결과는 카탈로그 `ky-022`의 `library.verified_compile` 값을 확인하세요.

## 최소 예제 (리모컨 코드 읽기)

```cpp
#include <Adafruit_TinyUSB.h>  // NU40DK에서 Serial을 쓰려면 꼭 필요합니다
#include <IRremote.hpp>

const int IR_RECEIVE_PIN = 42;    // KY-022 S → P1.10

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  IrReceiver.begin(IR_RECEIVE_PIN, ENABLE_LED_FEEDBACK);
  Serial.println("리모컨 버튼을 눌러 보세요");
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.print("명령 코드: 0x");
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();   // 다음 신호 받을 준비
  }
}
```

1. 위 코드로 리모컨 버튼마다 **명령 코드**를 확인해 적어 두세요.
2. `if (IrReceiver.decodedIRData.command == 0x45) { ... }`처럼 버튼별 동작을 만듭니다.

## 송신 예제 핵심 (KY-005)

```cpp
#include <IRremote.hpp>
// setup()에서:
IrSender.begin(43);               // 송신 LED S → 43
// 보낼 때 (NEC 방식, 주소 0x00, 명령 0x45):
IrSender.sendNEC(0x00, 0x45, 0);
```

## 자주 하는 실수

- 형광등·햇빛 아래에서 이상한 코드가 들어옴 → 노이즈입니다. 그늘에서 시험하세요.
- `FFFFFFFF` 또는 0만 나옴 → 버튼을 길게 눌러서 생긴 "반복 코드"입니다. `IrReceiver.decodedIRData.flags`로 반복을 걸러 내세요.
- 옛 IRremote 2.x/3.x 예제를 복사 → 4.x 형식으로 바꿔야 합니다.
- 수신기 `+`와 `-`를 반대로 연결 → 수신기가 뜨거워지고 고장 납니다. 인쇄를 확인하세요.
- Uno 예제의 `11`번 핀을 그대로 씀 → NU40DK에서 11번은 **온보드 Button1**입니다. 42번을 쓰세요.

## AI에게 이렇게 물어보세요

- "리모컨 1, 2, 3 버튼으로 LED1, LED2, LED3을 켜는 코드 만들어줘."
- "IR 수신기에서 아무 값도 안 나와. 무엇을 확인해야 해?"
