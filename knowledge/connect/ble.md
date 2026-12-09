# BLE로 스마트폰과 데이터 주고받기 (Bluefruit 라이브러리)

출처: NUCODE 코어 `nucode:nrf52` 1.0.2에 들어 있는 Bluefruit52Lib 소스와 예제 (`%LOCALAPPDATA%\Arduino15\packages\nucode\hardware\nrf52\1.0.2\libraries\Bluefruit52Lib\examples\Peripheral\bleuart`, `nrf_blinky`, `custom_htm`, `controller`, `Central\central_bleuart`), Adafruit Bluefruit nRF52 API 문서 (https://learn.adafruit.com/bluefruit-nrf52-feather-learning-guide), Nordic UART Service UUID (BLEUart.cpp). 이 문서의 예제 코드는 2026-12-04에 FQBN `nucode:nrf52:nu40dk`로 컴파일을 확인했다 (실제 보드 동작 시험은 아직).

## BLE가 뭔가요

- BLE(Bluetooth Low Energy)는 전기를 적게 쓰는 블루투스다. 스마트폰과 센서 값을 주고받을 때 쓴다.
- 이어폰 같은 "클래식 블루투스(오디오)"와는 다르다. NU40DK로 블루투스 스피커처럼 소리를 보낼 수는 없다.
- 역할 두 가지:
  - **Peripheral(주변기기)**: 광고(advertising)를 하며 연결을 기다린다. NU40DK가 보통 이 역할이다.
  - **Central(중앙)**: 주변을 스캔해서 연결한다. 스마트폰이 보통 이 역할이다. NU40DK도 Central이 될 수 있다 (`another-board.md`).
- 데이터는 **GATT** 구조로 정리된다: 서비스(Service) 안에 특성(Characteristic)이 있고, 특성마다 UUID와 속성(Read, Write, Notify)이 있다.

## NU40DK에서 BLE를 쓰는 방법

- NUCODE 코어에 **Bluefruit52Lib**가 들어 있다. 따로 설치하지 않는다. `#include <bluefruit.h>` 한 줄이면 된다.
- 무선 스택은 Nordic SoftDevice **S140 6.1.1**이다 (boards.txt). BLE 5 기능 일부를 지원한다.
- `Bluefruit.begin()`을 먼저 부르고, 서비스·특성 설정 → 광고 시작 순서로 쓴다.
- `bluefruit.h`는 USB 라이브러리(Adafruit_TinyUSB)도 함께 불러오므로 BLE 스케치에서는 `Serial`이 그대로 된다. 그래도 다른 스케치와 똑같이 맨 위에 `#include <Adafruit_TinyUSB.h>`를 꼭 적는다(이 보드의 규칙).
- **LED 주의**: Bluefruit는 연결 상태를 LED2(`LED_CONN`)로 자동 표시하는데, 이 보드 LED는 LOW = 켜짐이라 표시가 반대로 된다. `Bluefruit.autoConnLed(false);`로 끄고 필요하면 직접 켠다.

## 방법 1: BLE UART (가장 쉬움)

글자를 주고받는 "무선 시리얼"이다. Nordic UART Service(NUS) 표준 UUID를 쓰므로 많은 앱이 바로 알아본다.

| 이름 | UUID | 방향 |
| --- | --- | --- |
| UART 서비스 | `6E400001-B5A3-F393-E0A9-E50E24DCCA9E` | |
| RX 특성 (Write) | `6E400002-B5A3-F393-E0A9-E50E24DCCA9E` | 폰 → 보드 |
| TX 특성 (Notify) | `6E400003-B5A3-F393-E0A9-E50E24DCCA9E` | 보드 → 폰 |

예제: 1초마다 "칩 온도,A1 값"을 한 줄로 보내고, 폰에서 `1`을 보내면 LED3 켜기, `0`을 보내면 끄기.

```cpp
// NU40DK BLE UART 예제: 1초마다 "온도,A1" 한 줄을 스마트폰으로 보내고,
// 스마트폰에서 '1'을 보내면 LED3 켜기, '0'을 보내면 끄기.
#include <Adafruit_TinyUSB.h>  // USB Serial(시리얼 모니터)용
#include <bluefruit.h>

BLEUart bleuart;  // Nordic UART Service (NUS)
BLEDis  bledis;   // Device Information Service

const uint8_t CMD_LED = PIN_LED3;  // 보드 LED는 LOW = 켜짐 (액티브 로우)
unsigned long lastSend = 0;

void startAdv() {
  Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
  Bluefruit.Advertising.addTxPower();
  Bluefruit.Advertising.addService(bleuart);   // 앱이 UART 장치로 알아보게 UUID 포함
  Bluefruit.ScanResponse.addName();            // 이름은 스캔 응답에
  Bluefruit.Advertising.restartOnDisconnect(true);
  Bluefruit.Advertising.setInterval(32, 244);  // 단위 0.625 ms (20 ms ~ 152.5 ms)
  Bluefruit.Advertising.setFastTimeout(30);
  Bluefruit.Advertising.start(0);              // 0 = 연결될 때까지 계속 광고
}

void onConnect(uint16_t conn_handle) {
  Serial.println("BLE 연결됨");
}

void onDisconnect(uint16_t conn_handle, uint8_t reason) {
  Serial.print("BLE 연결 끊김, reason = 0x");
  Serial.println(reason, HEX);
}

void setup() {
  Serial.begin(115200);
  for (uint8_t p = PIN_LED1; p <= PIN_LED4; p++) {  // 부팅 때 4개 LED가 켜져 있으므로 끈다
    pinMode(p, OUTPUT);
    digitalWrite(p, HIGH);                          // HIGH = 꺼짐
  }
  Bluefruit.autoConnLed(false);      // 자동 연결 LED 끄기 (코어 설정이 LED 극성과 반대)
  Bluefruit.begin();
  Bluefruit.setTxPower(4);           // dBm
  Bluefruit.setName("NU40DK-UART");  // 앱 목록에 보이는 이름
  Bluefruit.Periph.setConnectCallback(onConnect);
  Bluefruit.Periph.setDisconnectCallback(onDisconnect);

  bledis.setManufacturer("NUCODE");
  bledis.setModel("NU40DK");
  bledis.begin();

  bleuart.begin();
  startAdv();
  Serial.println("광고 시작: 앱에서 NU40DK-UART를 찾으세요");
}

void loop() {
  // 1) 1초마다 센서 값 보내기 (CSV 한 줄: 온도,A1)
  if (millis() - lastSend >= 1000) {
    lastSend = millis();
    float tempC = readCPUTemperature();  // nRF52840 칩 내부 온도 (실내 온도와 다를 수 있음)
    int a1 = analogRead(A1);             // 0~1023 (기본 10비트). A0는 배터리 측정에 연결됨
    char line[32];
    snprintf(line, sizeof(line), "%.2f,%d\n", tempC, a1);
    if (Bluefruit.connected() && bleuart.notifyEnabled()) {
      bleuart.print(line);
    }
    Serial.print(line);
  }

  // 2) 스마트폰에서 온 글자 처리
  while (bleuart.available()) {
    char c = (char)bleuart.read();
    if (c == '1') digitalWrite(CMD_LED, LOW);   // 켜기
    if (c == '0') digitalWrite(CMD_LED, HIGH);  // 끄기
    Serial.print("받음: ");
    Serial.println(c);
  }
}
```

컴파일 결과(2026-12-04): Flash 130,976 바이트(16%), RAM 15,740 바이트(6%).

### 실제 센서 값으로 바꾸기

- `readCPUTemperature()` 자리에 센서 읽기 코드를 넣는다. 예: DHT 온도, `analogRead(A1)` 조도 센서.
- 값이 여러 개면 쉼표로 이어서 한 줄로 보낸다: `"25.3,61.0,512\n"`. Bluefruit Connect 앱의 Plotter가 쉼표로 나뉜 숫자를 그래프로 그린다.
- 한 번에 보내는 글자는 짧게(20바이트 안팎) 유지하면 어떤 폰에서도 잘 된다. 긴 글은 여러 번에 나뉘어 도착할 수 있으므로 받는 쪽은 줄바꿈(`\n`)까지 모아서 처리한다.

## 방법 2: 나만의 GATT 서비스 (센서 값 전용)

앱이나 웹 페이지에서 값을 "숫자"로 바로 받고 싶을 때 쓴다.

| 특성 | UUID | 속성 | 형식 |
| --- | --- | --- | --- |
| 서비스 | `9a2e0001-5b6c-4f1d-8e3a-7c4b2d1e0f90` | | |
| Temperature | `9a2e0002-5b6c-4f1d-8e3a-7c4b2d1e0f90` | Read, Notify | int16, 리틀엔디언, 단위 0.01 °C (2450 → 24.50 °C) |
| LED | `9a2e0003-5b6c-4f1d-8e3a-7c4b2d1e0f90` | Read, Write | uint8 (1 = LED3 켜기, 0 = 끄기) |

- 위 UUID는 이 문서용으로 만든 예시다. 내 프로젝트에서는 UUID 생성기(예: https://www.uuidgenerator.net)로 새로 만들어 쓴다. `0000xxxx-0000-1000-8000-00805F9B34FB` 꼴(블루투스 표준 기본 UUID)은 쓰지 않는다.
- 코드에는 128비트 UUID를 **바이트를 거꾸로(LSB 먼저)** 적는다. 예: `9a2e0001-5b6c-...-2d1e0f90` → `{0x90,0x0f,0x1e,0x2d, ... ,0x01,0x00,0x2e,0x9a}`.
- `서비스.begin()`을 먼저, 그다음 그 서비스의 `특성.begin()`을 부른다. 순서가 바뀌면 특성이 엉뚱한 서비스에 들어간다.

```cpp
// NU40DK 사용자 정의 GATT 서비스 예제
// - Temperature 특성: 읽기 + 알림(Notify), int16 리틀엔디언, 단위 0.01 °C (2450 = 24.50 °C)
// - LED 특성: 쓰기, 1바이트 (0x01 = LED3 켜기, 0x00 = 끄기)
#include <Adafruit_TinyUSB.h>
#include <bluefruit.h>

// 128비트 UUID는 바이트를 거꾸로(LSB 먼저) 적는다.
// 서비스      9a2e0001-5b6c-4f1d-8e3a-7c4b2d1e0f90
// Temperature 9a2e0002-5b6c-4f1d-8e3a-7c4b2d1e0f90
// LED         9a2e0003-5b6c-4f1d-8e3a-7c4b2d1e0f90
const uint8_t UUID_SVC[16]  = {0x90,0x0f,0x1e,0x2d,0x4b,0x7c,0x3a,0x8e,0x1d,0x4f,0x6c,0x5b,0x01,0x00,0x2e,0x9a};
const uint8_t UUID_TEMP[16] = {0x90,0x0f,0x1e,0x2d,0x4b,0x7c,0x3a,0x8e,0x1d,0x4f,0x6c,0x5b,0x02,0x00,0x2e,0x9a};
const uint8_t UUID_LED[16]  = {0x90,0x0f,0x1e,0x2d,0x4b,0x7c,0x3a,0x8e,0x1d,0x4f,0x6c,0x5b,0x03,0x00,0x2e,0x9a};

BLEService        sensorSvc(UUID_SVC);
BLECharacteristic tempChr(UUID_TEMP);
BLECharacteristic ledChr(UUID_LED);

unsigned long lastSend = 0;

void onLedWrite(uint16_t conn_hdl, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
  if (len < 1) return;
  digitalWrite(PIN_LED3, data[0] ? LOW : HIGH);  // 보드 LED는 LOW = 켜짐
  Serial.print("LED 명령: ");
  Serial.println(data[0]);
}

void setupService() {
  sensorSvc.begin();  // 서비스 begin()을 특성 begin()보다 먼저!

  tempChr.setProperties(CHR_PROPS_READ | CHR_PROPS_NOTIFY);
  tempChr.setPermission(SECMODE_OPEN, SECMODE_NO_ACCESS);
  tempChr.setFixedLen(2);
  tempChr.setUserDescriptor("Temperature x100");
  tempChr.begin();
  tempChr.write16(0);

  ledChr.setProperties(CHR_PROPS_READ | CHR_PROPS_WRITE | CHR_PROPS_WRITE_WO_RESP);
  ledChr.setPermission(SECMODE_OPEN, SECMODE_OPEN);
  ledChr.setFixedLen(1);
  ledChr.setUserDescriptor("LED3 on/off");
  ledChr.setWriteCallback(onLedWrite);
  ledChr.begin();
  ledChr.write8(0);
}

void startAdv() {
  Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
  Bluefruit.Advertising.addTxPower();
  Bluefruit.Advertising.addService(sensorSvc);
  Bluefruit.ScanResponse.addName();
  Bluefruit.Advertising.restartOnDisconnect(true);
  Bluefruit.Advertising.setInterval(32, 244);
  Bluefruit.Advertising.setFastTimeout(30);
  Bluefruit.Advertising.start(0);
}

void setup() {
  Serial.begin(115200);
  for (uint8_t p = PIN_LED1; p <= PIN_LED4; p++) {  // 부팅 때 켜져 있는 LED 4개 끄기
    pinMode(p, OUTPUT);
    digitalWrite(p, HIGH);
  }

  Bluefruit.autoConnLed(false);
  Bluefruit.begin();
  Bluefruit.setName("NU40DK-Sensor");
  setupService();
  startAdv();
}

void loop() {
  if (millis() - lastSend >= 1000) {
    lastSend = millis();
    int16_t t100 = (int16_t)(readCPUTemperature() * 100);
    tempChr.write16((uint16_t)t100);              // 읽기(Read)용 값 갱신
    if (tempChr.notifyEnabled()) {
      tempChr.notify16((uint16_t)t100);           // 구독 중인 앱에 알림
    }
    Serial.println(t100);
  }
}
```

컴파일 결과(2026-12-04): Flash 126,364 바이트(15%), RAM 15,552 바이트(6%).

### 자주 쓰는 Bluefruit 특성 함수

| 함수 | 하는 일 |
| --- | --- |
| `setProperties(CHR_PROPS_READ \| CHR_PROPS_WRITE \| CHR_PROPS_NOTIFY ...)` | 읽기·쓰기·알림 가능 여부. `CHR_PROPS_INDICATE`, `CHR_PROPS_WRITE_WO_RESP`도 있다 |
| `setPermission(읽기권한, 쓰기권한)` | `SECMODE_OPEN`(누구나), `SECMODE_NO_ACCESS`(금지), `SECMODE_ENC_NO_MITM`(페어링 필요) |
| `setFixedLen(n)` / `setMaxLen(n)` | 값 길이 (고정/최대 바이트) |
| `write8/write16/write32/writeFloat/write(문자열)` | 읽기용 값 저장 |
| `notify8/notify16/notify32/notify(문자열)` | 구독한 앱에 알림 보내기 (구독 안 했으면 false) |
| `notifyEnabled()` | 앱이 알림을 켰는지 |
| `setWriteCallback(함수)` | 앱이 값을 쓰면 불리는 함수 등록: `void f(uint16_t conn, BLECharacteristic* chr, uint8_t* data, uint16_t len)` |
| `setUserDescriptor("이름")` | nRF Connect 앱에 보이는 설명 |
| `Bluefruit.setTxPower(dBm)` | 송신 세기. nRF52840: -40, -20, -16, -12, -8, -4, 0, 2~8 dBm |

## 데이터 형식 고르기

| 방식 | 예 | 장점 | 단점 |
| --- | --- | --- | --- |
| 글자(텍스트) | `"24.50,512\n"` | 사람이 읽기 쉽고 앱·웹에서 다루기 쉽다 | 길이가 길다, 끝(`\n`)을 찾아 잘라야 한다 |
| 정수 배율 | int16 `2450` = 24.50 °C | 짧고 빠르다, 소수 문제 없음 | 받는 쪽에서 ÷100을 해야 한다 |
| float32 | `notify32(24.5f)` | 그대로 소수 | 받는 쪽에서 4바이트 리틀엔디언 float로 풀어야 한다 |

- nRF52840과 스마트폰은 둘 다 리틀엔디언으로 읽는 것이 보통이다: 2450 = `0x0992` → 바이트 순서 `92 09`.
- 처음에는 BLE UART + 글자 방식을 추천한다.

## 스마트폰 앱으로 시험하기

### nRF Connect for Mobile (Nordic, Android·iOS 무료)

1. 앱을 열고 SCANNER 탭에서 스캔한다. `NU40DK-UART` 또는 `NU40DK-Sensor`가 보이면 CONNECT.
2. 서비스 목록에서 UART(`6E400001…`) 또는 사용자 서비스(`9A2E0001…`)를 펼친다.
3. **알림 받기**: TX 특성(`6E400003…`) 또는 Temperature 특성 옆의 화살표 여러 개 아이콘(Notify)을 누른다. 값이 1초마다 바뀐다.
   - Temperature는 바이트로 보인다 (예: `0x9209`). 값 형식을 SINT16(또는 UINT16)으로 바꿔 보고 ÷100 한다.
4. **값 쓰기**: RX 특성(`6E400002…`)의 위쪽 화살표(Write)를 누르고 TEXT로 `1`을 보내면 LED3가 켜진다. LED 특성에는 BYTE(또는 UINT8)로 `01`/`00`을 쓴다.
5. 안드로이드는 위치 권한·블루투스 권한을 허용해야 스캔된다.

### Bluefruit Connect (Adafruit, Android·iOS 무료)

1. 앱에서 `NU40DK-UART`를 골라 연결한다 (UART 서비스를 광고하는 장치만 바로 연결된다).
2. **UART** 모듈: 보드가 보낸 줄이 채팅처럼 보인다. 아래 칸에 `1` 또는 `0`을 쳐서 보낸다.
3. **Plotter** 모듈: `24.50,512` 같은 숫자 줄을 그래프로 그린다.
4. **Controller** 모듈: 컨트롤 패드 버튼을 누르면 `!B` + 버튼번호 + `1`(눌림)/`0`(뗌) + 체크섬 1바이트, 총 5바이트 패킷이 BLE UART로 온다. 코드에서 `bleuart.read()`로 받아 `buf[1]=='B'`이면 `buf[2]-'0'`이 버튼 번호다 (Bluefruit52Lib 예제 `controller` 참고).

### 웹 페이지(Chrome)

`web.md`의 Web Bluetooth 예제로 PC나 안드로이드 Chrome에서 같은 UART 서비스에 연결할 수 있다.

## 자주 하는 실수

- 광고를 시작하지 않음 → `Bluefruit.Advertising.start(0)` 확인.
- 광고 데이터에 서비스 UUID를 넣지 않음 → Bluefruit Connect가 UART 장치로 알아보지 못한다 (`addService(bleuart)`).
- 이름이 안 보임 → 128비트 UUID를 넣으면 광고 패킷이 꽉 차므로 이름은 `ScanResponse.addName()`으로 넣는다.
- 한 번에 많이 보냄 → 알림은 짧게, 10~20 ms 이상 간격으로 보낸다. 1초에 몇 번이면 충분하다.
- `while(!Serial)`로 무한 대기 → 배터리로만 켜면 PC가 없어 BLE가 시작되지 않는다. 시간 제한을 두거나 지운다.
- 여러 폰이 동시에 연결하려 함 → 기본 설정은 Peripheral 연결 1개다. 늘리려면 `Bluefruit.begin(연결수, 0)`.
- 연결 끊김 이유는 `onDisconnect`의 reason 값으로 본다 (예: `0x13` = 상대가 끊음, `0x08` = 연결 시간 초과).

## 더 보기

- 보드 두 대를 BLE로 잇기: `another-board.md`
- 앱 고르기: `smartphone-app.md`
- 웹 페이지에서 연결: `web.md`
- 무선 성능 숫자(송신 세기, 감도): `board/datasheet/radio-ble.md`
- Bluefruit 예제 원본: Arduino IDE → File → Examples → Adafruit Bluefruit nRF52 Libraries
