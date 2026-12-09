# 시리얼 통신: USB Serial과 Serial1 (PC·외부 장치)

출처: NUCODE 코어 `nucode:nrf52` 1.0.2 소스 (variant.h: `PIN_SERIAL1_RX 33`, `PIN_SERIAL1_TX 34`, `PIN_SERIAL2_RX 8`, `PIN_SERIAL2_TX 6`; Uart.cpp: Serial1 = UARTE0, Serial2 = UARTE1; Adafruit_TinyUSB_Arduino: USB `Serial`), nRF52840 PS UARTE (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/uarte.html), nRF52840 PS Pin assignments (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pin.html), pySerial 문서 (https://pyserial.readthedocs.io), 기존 NU-40 DK 안내 자료(USB Serial 링크 문제 경고). 예제는 2026-12-04 FQBN `nucode:nrf52:nu40dk`로 컴파일 확인.

## NU40DK의 시리얼 3가지

| 이름 | 연결 | 핀 | 용도 |
| --- | --- | --- | --- |
| `Serial` | USB (USB CDC, 가상 COM 포트) | USB-C 커넥터 | PC 시리얼 모니터, Python, 웹 시리얼 |
| `Serial1` | 하드웨어 UART (UARTE0) | RX = 33 (P1.01), TX = 34 (P1.02) | GPS, 블루투스 모듈, 다른 보드 |
| `Serial2` | 하드웨어 UART (UARTE1) | RX = 8 (P0.08), TX = 6 (P0.06) | 두 번째 UART가 필요할 때 |

- variant.h에는 Serial2가 "J-Link CDC에 연결"이라고 적혀 있지만, 이는 다른 보드(PCA10056)에서 가져온 주석이다. NU40DK에서는 헤더의 일반 핀 P0.08/P0.06이다 (`board/pinmap.json` 확인).
- 모든 UART 핀은 **3.3V 로직**이다. 5V 장치의 TX를 바로 연결하면 안 된다 (`another-board.md`의 분압 회로 참고).

## USB Serial 쓰기: 꼭 첫 줄에 include

이 코어에서 `Serial`(USB)은 Adafruit_TinyUSB 라이브러리 안에 있다. 스케치 맨 위에 `#include <Adafruit_TinyUSB.h>`가 없으면 아래처럼 링크 오류가 난다 (2026-12-04 직접 확인).

```text
undefined reference to `Adafruit_USBD_CDC::begin(unsigned long)'
undefined reference to `Serial'
```

이것이 기존 안내 자료에서 말한 "USB Serial 링크 문제"다. include 한 줄이면 해결된다. `Serial`을 쓰지 않는 스케치도 이 줄이 없으면 업로드 후 USB 포트가 사라져 다음 업로드 때 RESET을 두 번 눌러야 하므로(실보드 확인), 모든 스케치 맨 위에 넣는다. `#include <bluefruit.h>`를 쓰는 BLE 스케치는 이 라이브러리를 함께 불러오므로 그대로 된다.

```cpp
// USB 시리얼 기본 예제: 1초마다 숫자를 보내고, PC에서 보낸 글자에 따라 LED1을 켜고 끈다.
#include <Adafruit_TinyUSB.h>  // 꼭 필요: 이 줄이 없으면 "undefined reference to `Serial'" 링크 오류

unsigned long last = 0;
int count = 0;

void setup() {
  Serial.begin(115200);              // USB CDC는 속도 값과 상관없이 동작하지만 115200으로 맞춰 둔다
  pinMode(PIN_LED1, OUTPUT);
  digitalWrite(PIN_LED1, HIGH);      // 보드 LED는 HIGH = 꺼짐, LOW = 켜짐
  // PC가 포트를 열 때까지 최대 3초만 기다린다 (무한 대기하면 USB 없이 전원만 줄 때 멈춤)
  unsigned long t0 = millis();
  while (!Serial && millis() - t0 < 3000) delay(10);
  Serial.println("NU40DK USB Serial 준비 완료. '1' = LED 켜기, '0' = 끄기");
}

void loop() {
  if (millis() - last >= 1000) {
    last = millis();
    Serial.print("count=");
    Serial.println(count++);
  }
  if (Serial.available()) {
    char c = Serial.read();
    if (c == '1') digitalWrite(PIN_LED1, LOW);   // 켜기
    if (c == '0') digitalWrite(PIN_LED1, HIGH);  // 끄기
  }
}
```

### 알아둘 점

- USB Serial은 실제 전선 속도가 아니라 USB로 보낸다. `Serial.begin()`의 숫자는 크게 상관없지만 PC 쪽과 같은 115200으로 맞추는 습관을 들인다.
- `while (!Serial);`처럼 **무한 대기**하면 PC 없이(배터리로) 켰을 때 프로그램이 시작되지 않는다. 위 예제처럼 시간 제한을 둔다.
- 보드를 리셋하거나 새로 업로드하면 USB 포트가 잠깐 사라졌다 다시 생긴다. 시리얼 모니터는 다시 연결해야 할 수 있다.
- `Serial.printf("T=%.1f\n", t);`처럼 printf도 쓸 수 있다 (이 코어는 float printf를 지원한다).

## PC에서 보기 1: Arduino IDE 시리얼 모니터

1. Tools → Port에서 NU40DK 포트를 고른다.
2. Tools → Serial Monitor(오른쪽 위 돋보기)를 연다.
3. 오른쪽 아래 속도를 **115200 baud**로 맞춘다.
4. 줄 끝(Line ending)은 "New Line"이 무난하다. 보드 코드가 `\n`을 기다리면 꼭 맞춘다.
5. 숫자 여러 개를 쉼표·공백으로 보내면 Serial Plotter로 그래프를 볼 수 있다.
6. **업로드 전에는 시리얼 모니터를 닫는다.** 포트를 잡고 있으면 업로드가 "Access is denied"/"Serial port busy"로 실패한다. AI 도구의 serial_read와도 동시에 쓸 수 없다.

## PC에서 보기 2: Python (pySerial)

설치: `pip install pyserial`

```python
"""nu40_serial.py : NU40DK 포트를 찾아 LED 켜기 명령을 보내고, 보드가 보낸 줄을 계속 출력한다"""
import sys
import serial
import serial.tools.list_ports

def find_nu40():
    for p in serial.tools.list_ports.comports():
        if p.vid == 0x239A:          # NU40DK(Adafruit 계열 USB VID)
            return p.device
    return None

port = sys.argv[1] if len(sys.argv) > 1 else find_nu40()
if not port:
    sys.exit("NU40DK 포트를 찾지 못했습니다. 케이블과 시리얼 모니터(닫기)를 확인하세요.")

with serial.Serial(port, 115200, timeout=1) as ser:
    print("연결:", port)
    ser.write(b"1")                  # LED 켜기 명령 보내기
    while True:
        line = ser.readline().decode("utf-8", errors="replace").strip()
        if line:
            print(line)              # 예: count=12
```

- 실행: `python nu40_serial.py` (포트를 직접 주려면 `python nu40_serial.py COM7`)
- 값을 저장하려면 `print` 대신 CSV 파일에 쓰면 된다 (`open("log.csv","a")`).
- Arduino IDE 시리얼 모니터와 이 스크립트를 동시에 열 수 없다.

## PC에서 보기 3: 웹 브라우저

Chrome·Edge의 Web Serial로 웹 페이지에서 바로 읽을 수 있다. 예제는 `web.md`.

## Serial1: 외부 장치와 통신 (핀 33·34)

배선 규칙: **TX ↔ RX를 엇갈려** 연결하고 GND를 공통으로 잇는다.

| NU40DK | 외부 장치 |
| --- | --- |
| 34 (P1.02, TX) | RX |
| 33 (P1.01, RX) | TX (3.3V 신호만, 5V면 분압) |
| GND | GND |
| 3V3 | VCC (장치가 3.3V용이고 전류가 작을 때만) |

예제: 외부 장치와 PC 사이의 다리 (GPS 문장을 시리얼 모니터로 보기 등).

```cpp
// Serial1(하드웨어 UART: RX=33 P1.01, TX=34 P1.02) <-> USB Serial 다리
// GPS, 블루투스 모듈, 다른 보드와 통신할 때 받은 내용을 시리얼 모니터로 본다.
#include <Adafruit_TinyUSB.h>

void setup() {
  Serial.begin(115200);   // PC 쪽 (USB)
  Serial1.begin(9600);    // 외부 장치 쪽. 상대 장치의 baud에 맞춘다 (GPS는 보통 9600)
}

void loop() {
  while (Serial1.available()) Serial.write(Serial1.read());  // 장치 -> PC
  while (Serial.available()) Serial1.write(Serial.read());   // PC -> 장치
}
```

### Serial1 설정 정보

- 속도: 1200 ~ 1,000,000 bps. 코드에 적은 값보다 같거나 큰 표준 속도 중 가장 가까운 값으로 맞춰진다 (Uart.cpp). 많이 쓰는 값: 9600, 38400, 57600, 115200.
- 형식: 기본 8N1. `Serial1.begin(9600, SERIAL_8E1)`(짝수 패리티), `SERIAL_8N2`(정지 비트 2개)도 된다. 홀수 패리티는 하드웨어가 지원하지 않는다 (nRF52840 UARTE는 짝수 패리티만).
- 하드웨어 흐름 제어(RTS/CTS)는 칩에 있지만 이 코어의 기본 Serial1은 쓰지 않는다.
- 양쪽 속도(baud)가 다르면 글자가 깨져 보인다 (예: `⸮⸮⸮`). 먼저 속도를 확인한다.
- 칩 사양: nRF52840 PS는 P1.01·P1.02를 "standard drive, low frequency I/O only"(저주파 신호 권장) 핀으로 표시한다. 일반 UART 속도(9600~115200)는 흔히 쓰지만, 무선(BLE) 성능을 위해 아주 빠른 속도는 피한다. '저주파'의 정확한 기준 숫자는 이번에 PS에서 확인하지 못했다.

## 3.3V 로직 주의

- NU40DK의 HIGH는 약 3.3V다. 5V Arduino Uno는 3.3V를 대개 HIGH로 읽지만, Uno의 5V TX를 NU40DK RX에 바로 넣으면 안 된다 (5V tolerant 아님).
- 5V 장치와 잇는 방법(분압 저항, 레벨 시프터)은 `another-board.md`.
- USB-TTL 변환기(CP2102, CH340 등)로 Serial1을 PC에 이을 때는 3.3V 모드(점퍼)로 둔다.

## 자주 묻는 것

- **시리얼 모니터에 아무것도 안 나와요** → `#include <Adafruit_TinyUSB.h>`가 있는지, 포트·baud(115200)가 맞는지, 보드가 리셋되며 포트가 바뀌었는지 확인.
- **글자가 깨져요** → 양쪽 baud가 같은지, 한글은 시리얼 모니터에서 UTF-8로 잘 보이지만 일부 터미널 프로그램은 깨질 수 있다.
- **업로드가 안 돼요** → 시리얼 모니터·Python·웹 페이지가 포트를 잡고 있지 않은지 확인 (`troubleshooting.md`).
