# NU40DK와 다른 보드 연결하기 (UART, BLE)

출처: NUCODE 코어 `nucode:nrf52` 1.0.2 (variant.h Serial1 RX 33/TX 34, Bluefruit52Lib 예제 `Central/central_bleuart`), nRF52840 PS Absolute maximum ratings (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/abs_max_ratings.html: 입력 전압 최대 VDD + 0.3 V), NU-40 모듈 데이터시트 v1.0 (VIH 최소 0.7 × VDD), Microchip ATmega328P 데이터시트 (Uno 입력 HIGH 최소 0.6 × VCC), 기존 NU-40 DK 안내 자료 §3.3 (NU-87 TinyDK). 예제는 2026-12-04 컴파일 확인 (NU40DK: `nucode:nrf52:nu40dk`, Uno: `arduino:avr:uno`). 실제 두 보드 연결 시험은 아직이다.

## 어떤 방법을 쓸까

| 방법 | 선 | 거리 | 좋은 점 | 주의 |
| --- | --- | --- | --- | --- |
| UART (Serial1) | TX, RX, GND 3가닥 | 1 m 안팎 | 가장 쉽고 어떤 보드와도 된다 | 전압(3.3V/5V) 맞추기 |
| BLE (NU40DK ↔ NU40DK) | 없음 | 보통 10 m 안팎 | 무선 | 두 보드 모두 BLE 칩 필요 |
| I2C | SDA, SCL, GND | 짧게 | 여러 보드 | 한쪽을 슬레이브로 만들어야 해서 초보에게 어렵다 |

처음에는 **UART**를 추천한다.

## 전압부터 확인 (가장 중요)

| 보드 | 로직 전압 | NU40DK와 직접 연결 |
| --- | --- | --- |
| NU40DK, NU-87 TinyDK, ESP32, Raspberry Pi Pico, micro:bit | 3.3V | 된다 (TX↔RX, GND 공통) |
| Arduino Uno, Nano, Mega (5V) | 5V | **분압 또는 레벨 시프터 필요** |

- NU40DK 핀에 넣을 수 있는 전압은 최대 VDD + 0.3 V(약 3.6V)다. 5V를 직접 넣으면 칩이 고장 날 수 있다 (5V tolerant 아님).
- 반대 방향(NU40DK 3.3V → Uno 입력)은 보통 된다. Uno는 0.6 × 5V = 3.0V 이상을 HIGH로 본다. 하지만 여유가 작아서 선이 길거나 잡음이 많으면 레벨 시프터를 쓴다.

## 방법 1: NU40DK ↔ Arduino Uno (UART)

### 배선

| NU40DK | 연결 | Arduino Uno |
| --- | --- | --- |
| 34 (TX, P1.02) | 직접 | 2번 (SoftwareSerial RX) |
| 33 (RX, P1.01) | **분압**: Uno 3번 → 2.2 kΩ → NU40DK 33번, NU40DK 33번 → 3.3 kΩ → GND | 3번 (SoftwareSerial TX) |
| GND | 직접 | GND |

- 분압 계산: 5V × 3.3 / (2.2 + 3.3) = 3.0V → NU40DK의 HIGH 기준(0.7 × 3.3V ≈ 2.3V)보다 높고 3.3V보다 낮아 안전하다.
- 저항이 없으면 4채널 양방향 레벨 시프터 모듈(BSS138 방식)을 쓴다: LV = 3.3V(NU40DK 3V3), HV = 5V(Uno 5V), GND는 둘 다.
- Uno의 0·1번(하드웨어 Serial)은 USB 업로드에 쓰이므로 SoftwareSerial(2·3번)을 쓴다.
- 두 보드를 각각 USB로 PC에 꽂아 전원을 주면 편하다. 이때도 GND 선은 꼭 연결한다.

### NU40DK 쪽 코드

```cpp
// NU40DK <-> 다른 보드 UART 통신 (NU40DK 쪽)
// 배선: NU40DK TX(34, P1.02) -> 상대 RX, NU40DK RX(33, P1.01) <- 상대 TX(5V 보드면 분압 필요), GND <-> GND
// 1초마다 "T,<버튼1 상태>" 를 보내고, 상대가 보낸 한 줄을 USB 시리얼에 출력한다.
#include <Adafruit_TinyUSB.h>

unsigned long last = 0;
String rxLine;

void setup() {
  Serial.begin(115200);
  Serial1.begin(9600);                 // 양쪽 baud를 같게
  pinMode(PIN_BUTTON1, INPUT_PULLUP);  // 보드 버튼은 누르면 LOW
}

void loop() {
  if (millis() - last >= 1000) {
    last = millis();
    int pressed = (digitalRead(PIN_BUTTON1) == LOW) ? 1 : 0;
    Serial1.print("T,");
    Serial1.println(pressed);          // 줄 끝에 \r\n
  }
  while (Serial1.available()) {
    char c = Serial1.read();
    if (c == '\n') {
      rxLine.trim();
      Serial.print("상대 보드: ");
      Serial.println(rxLine);
      rxLine = "";
    } else {
      rxLine += c;
    }
  }
}
```

### Arduino Uno 쪽 코드

```cpp
// Arduino Uno 쪽 (5V 보드): SoftwareSerial로 NU40DK와 통신
// 배선: Uno 2번(RX) <- NU40DK 34번(TX)
//       Uno 3번(TX) -> 2.2k 저항 -> NU40DK 33번(RX), 33번에서 3.3k 저항 -> GND (분압, 약 3.0V)
//       Uno GND <-> NU40DK GND
#include <SoftwareSerial.h>

SoftwareSerial link(2, 3);  // RX, TX
String rxLine;
unsigned long last = 0;

void setup() {
  Serial.begin(9600);       // Uno USB 시리얼 모니터
  link.begin(9600);         // NU40DK와 같은 속도
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  // NU40DK가 보낸 "T,1" / "T,0" 줄 받기
  while (link.available()) {
    char c = link.read();
    if (c == '\n') {
      rxLine.trim();
      Serial.print("NU40DK: ");
      Serial.println(rxLine);
      if (rxLine == "T,1") digitalWrite(LED_BUILTIN, HIGH);  // NU40DK 버튼 누르면 Uno LED 켜기
      if (rxLine == "T,0") digitalWrite(LED_BUILTIN, LOW);
      rxLine = "";
    } else {
      rxLine += c;
    }
  }
  // 1초마다 Uno의 A0 값을 NU40DK로 보내기
  if (millis() - last >= 1000) {
    last = millis();
    link.print("UNO,");
    link.println(analogRead(A0));
  }
}
```

### 확인 순서

1. 두 보드에 각각 코드를 올린다 (NU40DK는 FQBN `nucode:nrf52:nu40dk`, Uno는 `arduino:avr:uno`).
2. NU40DK 시리얼 모니터(115200)에 `상대 보드: UNO,512` 같은 줄이 1초마다 나온다.
3. NU40DK 버튼1을 누르고 있으면 Uno의 L LED가 켜진다.
4. 안 되면: TX↔RX가 엇갈렸는지, GND가 연결됐는지, 양쪽 9600 baud인지 확인한다.

### 약속(프로토콜) 만들기 팁

- 한 줄에 한 메시지, 끝은 `\n`.
- 맨 앞에 종류를 적는다: `T,1`(버튼), `UNO,512`(값), `CMD,LED,ON`(명령).
- 값이 여러 개면 쉼표로 나눈다. 받는 쪽은 `indexOf(',')`나 `split`으로 자른다.
- 속도는 9600~115200. SoftwareSerial은 57600 이하가 안정적이다.

## 방법 2: NU40DK ↔ NU40DK (또는 3.3V 보드) UART

- 저항 없이 직접: A의 34(TX) → B의 33(RX), A의 33(RX) ← B의 34(TX), GND ↔ GND.
- 두 보드 모두 위 "NU40DK 쪽 코드"를 쓰면 서로 `T,0`/`T,1`을 주고받는다.
- NU-87 TinyDK(Wi-Fi 보드)와 연결하면 NU40DK 센서 값을 Wi-Fi로 서버에 보낼 수 있다. NU-87은 핀 이름 체계가 다르니 NU-87 문서의 UART 핀을 따로 확인한다 (https://nucode.gitbook.io/nuseries/dks/nu-87-tinydk).

## 방법 3: NU40DK ↔ NU40DK (BLE, 무선)

- 보드 A(Peripheral): `ble.md`의 BLE UART 예제(`NU40DK-UART`)를 올린다.
- 보드 B(Central): 아래 코드를 올린다. B가 A를 찾아 자동으로 연결하고, A가 보낸 줄을 B의 시리얼 모니터에 출력한다. B의 시리얼 모니터에 친 글자는 A로 간다 (`1`을 보내면 A의 LED3가 켜진다).

```cpp
// NU40DK 두 대 연결: 이 보드(Central)가 "NU40DK-UART" 같은 BLE UART 장치를 찾아 연결하고
// 받은 글자를 USB 시리얼 모니터에 출력한다. 시리얼 모니터에 입력한 글자는 상대 보드로 보낸다.
#include <Adafruit_TinyUSB.h>
#include <bluefruit.h>

BLEClientUart clientUart;

void onRx(BLEClientUart& uart) {
  while (uart.available()) Serial.write((char)uart.read());
}

void onScan(ble_gap_evt_adv_report_t* report) {
  if (Bluefruit.Scanner.checkReportForService(report, clientUart)) {
    Bluefruit.Central.connect(report);   // UART 서비스를 광고하는 장치에 연결
  } else {
    Bluefruit.Scanner.resume();          // 계속 스캔
  }
}

void onConnect(uint16_t conn_handle) {
  if (clientUart.discover(conn_handle)) {
    clientUart.enableTXD();              // 상대의 TX 알림 켜기
    Serial.println("연결 완료");
  } else {
    Bluefruit.disconnect(conn_handle);
  }
}

void onDisconnect(uint16_t conn_handle, uint8_t reason) {
  Serial.println("연결 끊김, 다시 스캔");
}

void setup() {
  Serial.begin(115200);
  Bluefruit.autoConnLed(false);
  Bluefruit.begin(0, 1);                 // Peripheral 0개, Central 1개
  Bluefruit.setName("NU40DK-Central");
  clientUart.begin();
  clientUart.setRxCallback(onRx);
  Bluefruit.Central.setConnectCallback(onConnect);
  Bluefruit.Central.setDisconnectCallback(onDisconnect);
  Bluefruit.Scanner.setRxCallback(onScan);
  Bluefruit.Scanner.restartOnDisconnect(true);
  Bluefruit.Scanner.setInterval(160, 80);   // 단위 0.625 ms
  Bluefruit.Scanner.useActiveScan(false);
  Bluefruit.Scanner.start(0);
}

void loop() {
  if (Bluefruit.Central.connected() && clientUart.discovered()) {
    while (Serial.available()) clientUart.write((uint8_t)Serial.read());
  }
}
```

- 교실에 BLE UART 보드가 여러 개면 B는 **가장 먼저 찾은** 보드에 연결한다. 특정 보드에만 연결하려면 `onScan`에서 이름이나 주소를 비교하는 코드를 추가한다.
- 컴파일 결과(2026-12-04): Flash 126,388 바이트(15%).

## 공통 주의

- GND 공통 연결을 잊으면 신호가 이상하게 들어온다.
- 서로 다른 전원(배터리, USB)을 쓸 때도 GND는 잇고, 3V3·5V 전원선끼리는 잇지 않는다.
- 모터·릴레이 보드와 연결할 때는 잡음이 크니 전원을 따로 쓰고 GND만 공통으로 한다.
