# NU40DK로 무엇을 만들 수 있나 (기능별 안내와 프로젝트 아이디어)

출처: 기존 NU-40 DK 안내 자료 §12~§14 (기능별 설명, 추천 프로젝트), nRF52840 PS Key features (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/keyfeatures_html5.html), NUCODE WIKI NU-40 (https://nucode.gitbook.io/nuseries/modules/nu-40), NUCODE 코어 `nucode:nrf52` 1.0.2 (variant.h, 동봉 라이브러리: Bluefruit52Lib, Adafruit_TinyUSB_Arduino, PDM, RotaryEncoder, Servo, Adafruit_nRFCrypto, InternalFileSystem, BLEHomekit, SoftwareSerial), NU40-DK V2 회로도(하드웨어 담당 확인: LED 액티브 로우, A0 배터리 측정, QSPI 플래시 없음, I2C의 BQ25186 0x6A). 각 기능의 자세한 숫자는 `board/datasheet/`에 있다.

## 먼저 알아둘 공통 주의

- 모든 핀은 **3.3V**. 5V 신호 직접 입력 금지, 모터·릴레이·고출력 LED 직접 구동 금지, 외부 전원은 GND 공통.
- 보드 LED(13~16)는 **LOW = 켜짐**, 버튼(11, 12, 24, 25)은 `INPUT_PULLUP` + 누르면 LOW.
- A0(핀 2)은 배터리 전압 측정에 연결되어 있다. 아날로그 센서는 A1~A7에 연결하고 A0에는 연결하지 않는다.
- 스케치 첫 줄에 `#include <Adafruit_TinyUSB.h>` (USB 시리얼·자동 업로드).
- 핀 정답: `board/pinmap.json`. 보드 3.3V로 외부 센서에 주는 전류는 합쳐서 300 mA 미만 (`board/power.md`).

## GPIO (디지털 입출력)

- **무엇인지**: 핀을 HIGH(3.3V)/LOW(0V)로 켜고 끄거나, 버튼·스위치 상태를 읽는다. `pinMode`, `digitalWrite`, `digitalRead`, `attachInterrupt`(최대 8핀).
- **연결 가능한 부품**: LED(+저항), 푸시 버튼, 리드 스위치, 기울기 스위치, PIR 동작 센서, 적외선 장애물 센서, 능동 부저, 릴레이·모터 **드라이버 모듈**의 입력.
- **응용 사례**: 문 열림 감지기, 신호등, 반응속도 게임, 경보기, 4버튼 퀴즈 버저.
- **주의사항**: 핀 전류는 작다(표준 구동 최소 1 mA, 고전류 구동 최소 6 mA). 모터·릴레이는 직접 연결하지 말고 트랜지스터·드라이버를 쓴다. 0·1번(크리스털), 18번(RESET), SWD 핀은 쓰지 않고, 9·10번(NFC 겸용)은 핀이 모자랄 때만 쓴다.

## ADC (아날로그 입력)

- **무엇인지**: 0~3.3V 전압을 숫자로 바꾼다 (기본 10비트 0~1023, 최대 12/14비트). 입력 핀은 A0~A7 8개뿐.
- **연결 가능한 부품**: 가변저항, 조도 센서(CdS·포토트랜지스터 모듈), 토양 수분 센서, 조이스틱, 사운드 센서 아날로그 출력, 압력 센서(FSR-402, 분압 저항 필요).
- **응용 사례**: 밝기 따라 켜지는 무드등, 화분 물주기 알림, 조이스틱 게임 컨트롤러, 배터리 잔량 표시(A0).
- **주의사항**: 입력은 3.3V를 넘으면 안 된다 (5V 센서는 VCC를 3.3V로). 기본 측정 범위가 0~3.6V라 3.3V를 넣어도 1023이 아니라 약 938이 나온다. A0는 배터리 분압 회로에 연결되어 있다.

## PWM (밝기·속도 조절)

- **무엇인지**: 핀을 아주 빠르게 켰다 껐다 해서 평균 전력을 조절한다. `analogWrite(핀, 0~255)`, 아무 디지털 핀에서 가능, 최대 16핀. `tone()`으로 소리, `Servo`로 서보 각도.
- **연결 가능한 부품**: LED, RGB LED, 수동 부저, 서보 모터(SG90), DC 모터 드라이버(L9110, DRV8833) 입력, 진동 모터 모듈.
- **응용 사례**: RGB 무드등, 서보 잠금장치, 선풍기 속도 조절, 멜로디 알람, 햅틱(진동) 알림.
- **주의사항**: 고전류 부하는 MOSFET·드라이버를 거친다. 서보는 별도 5V 전원 + GND 공통. tone은 PWM2를 고정으로 써서 analogWrite를 많이 쓰면 충돌할 수 있다. 보드 LED 밝기는 `255 - 밝기`.

## TIMER / RTC / WDT (시간)

- **무엇인지**: TIMER는 정밀한 시간 측정, RTC는 저전력 시계·깨우기, WDT는 프로그램이 멈추면 자동 리셋.
- **연결 가능한 부품**: 초음파 거리 센서(HC-SR04, 3.3V 동작 모델 또는 Echo 분압), 로터리 엔코더, 외부 RTC 모듈(DS3231, 날짜·시각 필요 시).
- **응용 사례**: 초음파 거리계, 주기적으로 깨어나는 배터리 비콘, 멈추면 스스로 재시작하는 무인 센서, 타이머 스톱워치.
- **주의사항**: TIMER0·RTC0은 BLE 스택, RTC1은 시스템 시계가 쓴다. 쉬운 방법은 `millis()`와 `SoftwareTimer`. WDT는 켜면 끌 수 없다.

## UART (직렬 통신)

- **무엇인지**: TX·RX 두 선으로 데이터를 주고받는다. `Serial1`(RX 33, TX 34), `Serial2`(RX 8, TX 6), USB `Serial`.
- **연결 가능한 부품**: GPS 모듈(NEO-6M 등), CO₂·미세먼지 센서(UART형), 지문 센서, 다른 MCU(Arduino Uno, ESP32, NU-87).
- **응용 사례**: GPS 위치 비콘, 공기질 측정기, NU40DK + Wi-Fi 보드로 서버 전송, 디버그 로그.
- **주의사항**: TX↔RX 엇갈려 연결, GND 공통, 3.3V 로직(5V 보드 TX는 분압). 양쪽 baud를 같게. `connect/serial.md`, `connect/another-board.md`.

## I²C (두 선으로 여러 센서)

- **무엇인지**: SDA(26)·SCL(27) 두 선에 여러 장치를 주소로 구분해 연결한다. Qwiic 커넥터도 같은 선.
- **연결 가능한 부품**: OLED(SSD1306, 0x3C), 온습도(AHT20, SHT31, BME280), 조도(BH1750), IMU(MPU6050, NU-IMU LSM6DS3), 거리(VL53L0X), ADC 확장(ADS1115).
- **응용 사례**: BME280 + OLED 환경 모니터, IMU 낙상·충격 감지 웨어러블, 스마트 화분.
- **주의사항**: 보드 충전 IC가 **0x6A**를 이미 쓴다 → NU-IMU는 SDO → 3V3(또는 SB1 납땜)으로 0x6B로. 같은 주소 두 개 금지. 보드에 4.7 kΩ 풀업 두 쌍(합성 약 2.35 kΩ)이 있어 풀업 저항을 따로 달 필요가 없다. 5V 모듈은 레벨 시프터. `connect/i2c-spi.md`.

## SPI (빠른 장치 통신)

- **무엇인지**: SCK(47)·MOSI(45)·MISO(46)·CS(44)로 빠르게 통신한다. 기본 4 MHz, 최대 32 MHz(칩 기준).
- **연결 가능한 부품**: TFT LCD(ST7735, ST7789, ILI9341), microSD 모듈, RC522 RFID, 열전대 앰프(MAX31855), E-ink 디스플레이.
- **응용 사례**: TFT 센서 대시보드, microSD 데이터 로거, RFID 출입 확인기.
- **주의사항**: 장치마다 CS 핀을 따로, SPI 모드(0~3) 확인. 기본 SPI 핀(P1.12~P1.15)은 칩 권장상 저주파용이라 처음에는 1~8 MHz로. microSD 모듈은 3.3V 지원 여부 확인.

## QSPI (외부 플래시)

- **무엇인지**: 칩의 QSPI는 외부 플래시 메모리를 4선으로 빠르게 읽고 쓰는 기능이다.
- **연결 가능한 부품**: QSPI NOR 플래시 칩(사용자가 직접 연결하는 경우).
- **응용 사례**: 음성·이미지 저장, 긴 데이터 로그, OTA 이미지 보관.
- **주의사항**: **NU40DK 보드에는 QSPI 플래시가 없다.** variant.h의 QSPI 핀(17, 19~23)은 비어 있으므로 일반 GPIO(예: 추가 CS 핀)로 쓸 수 있다. 데이터를 저장하려면 내부 Flash 파일 시스템(InternalFileSystem 라이브러리, Flash 쓰기 횟수 1만 회 주의)이나 microSD를 쓴다.

## PDM / I²S (디지털 오디오)

- **무엇인지**: PDM은 디지털 MEMS 마이크 입력, I²S는 디지털 오디오 입출력(코덱·앰프)이다.
- **연결 가능한 부품**: PDM 마이크 모듈(MP34DT05 등), I²S 앰프(MAX98357A), I²S 마이크(INMP441).
- **응용 사례**: 박수 스위치, 소음 측정기, 이상음 감지, 알림 스피커.
- **주의사항**: 코어에 PDM 라이브러리가 있다 (`#include <PDM.h>`, 예제 PDMSerialPlotter). I²S는 코어에 Arduino 라이브러리가 없어 고급(레지스터·nRF Connect SDK) 작업이다. 스피커는 반드시 앰프를 거친다. 이 보드에서 오디오 예제는 아직 시험하지 않았다.

## QDEC (회전 엔코더)

- **무엇인지**: 로터리 엔코더의 A/B 신호를 하드웨어가 해석해 회전 방향과 칸 수를 센다.
- **연결 가능한 부품**: KY-040 같은 로터리 엔코더(3.3V 연결), 바퀴 회전 엔코더.
- **응용 사례**: 스마트 다이얼, 볼륨 노브, 메뉴 선택기, 로봇 바퀴 거리 측정.
- **주의사항**: 코어의 `RotaryEncoder` 라이브러리(예제 HwEncoderPoll·HwEncoderCallback)가 하드웨어 QDEC를 쓴다. 엔코더 모듈의 풀업이 5V에 연결되어 있으면 VCC를 3.3V로 준다.

## USB 장치

- **무엇인지**: USB 2.0 Full Speed **장치** 기능. 가상 COM 포트(Serial), 키보드·마우스(HID), MIDI, 저장장치 흉내가 가능하다 (Adafruit TinyUSB).
- **연결 가능한 부품**: PC, 스마트폰(OTG), 태블릿.
- **응용 사례**: 매크로 키패드, 프레젠테이션 리모컨(USB HID), MIDI 컨트롤러, 게임패드.
- **주의사항**: USB **호스트가 아니다** (USB 키보드·메모리를 꽂아 읽을 수 없다). HID 키보드 코드는 버튼을 눌렀을 때만 입력을 보내도록 짠다. `board/datasheet/usbd.md`.

## Bluetooth Low Energy (BLE)

- **무엇인지**: 스마트폰·PC·다른 보드와 무선으로 데이터를 주고받는다. 광고, 스캔, GATT, 알림(Notify), BLE HID, BLE MIDI, 비콘. Bluefruit 라이브러리 내장.
- **연결 가능한 부품**: 스마트폰(nRF Connect, Bluefruit Connect, App Inventor 앱), PC Chrome(Web Bluetooth), 다른 NU40DK.
- **응용 사례**: 스마트폰 센서 모니터, BLE 프레젠테이션 리모컨(BLE HID), 비콘 출석 체크, 두 보드 무선 버저.
- **주의사항**: BLE는 블루투스 오디오와 다르다. 교실에서는 보드 이름에 번호를 붙인다. 2M PHY는 빠르고 Long Range(Coded)는 느리지만 멀리 간다. `connect/ble.md`.

## BLE Mesh

- **무엇인지**: 여러 노드가 메시지를 중계하며 넓은 범위를 덮는 메시 네트워크.
- **연결 가능한 부품**: 여러 대의 NU40DK·nRF52 장치, 메시 조명.
- **응용 사례**: 교실·건물 그룹 조명, 여러 방의 센서 네트워크.
- **주의사항**: provisioning(가입)과 키 관리가 필요하다. Arduino(Bluefruit)에는 없고 **nRF Connect SDK** 권장 (WIKI `orbital/nrf-connect-sdk`).

## Thread / Zigbee / Matter

- **무엇인지**: Thread는 IPv6 기반 저전력 메시, Zigbee는 조명·센서용 메시, Matter는 스마트홈 표준. 칩의 IEEE 802.15.4 무선을 쓴다.
- **연결 가능한 부품**: Thread Border Router, Zigbee Coordinator(허브), Matter 지원 스마트홈 허브.
- **응용 사례**: 문 열림 센서, 조명 스위치, 온습도 센서를 스마트홈 앱에 연결.
- **주의사항**: Arduino에서는 안 된다. nRF Connect SDK(Zephyr)로 개발하고, 허브·commissioning이 필요하다. 고급 과제.

## NFC

- **무엇인지**: 스마트폰을 가까이 대면 13.56 MHz로 정보를 주는 NFC-A **태그** 기능. 리더 기능은 없다.
- **연결 가능한 부품**: NFC 안테나(코일) → NFC1(9)·NFC2(10).
- **응용 사례**: 탭 투 페어(폰을 대면 BLE 연결), 웹 주소 태그, 폰을 대면 깨어나는 장치.
- **주의사항**: **NU40DK 보드에는 NFC 안테나가 없다.** 부트로더가 9·10번을 일반 GPIO로 설정해 두므로(실보드 값 확인 필요) NFC 태그로 쓰려면 안테나 연결과 설정 변경이 필요하다. Arduino 코어에는 NFC 라이브러리가 없다(nRF Connect SDK 권장). 고급 과제. `board/datasheet/nfct.md`.

## 보안 (Security)

- **무엇인지**: 하드웨어 암호 가속기 CryptoCell-310(AES, SHA, HMAC, ECC, RSA), 하드웨어 난수 생성기.
- **연결 가능한 부품**: 없음 (칩 내부 기능).
- **응용 사례**: 위조 방지 데이터 서명, 안전한 BLE 페어링, 난수 기반 게임, secure DFU.
- **주의사항**: 코어에 `Adafruit_nRFCrypto` 라이브러리(예제 hash, hmac, random)가 있다. 암호 알고리즘보다 **키를 어디에 어떻게 저장·교체하는지**가 더 중요하다. 비밀번호를 코드에 그대로 적지 않는다.

## 저전력 (Low power)

- **무엇인지**: System ON 대기(약 1~3 µA), System OFF(약 0.4 µA, 칩 기준). RTC·GPIO·NFC·USB 연결로 깨어난다.
- **연결 가능한 부품**: 리튬폴리머 배터리(보드 커넥터), 저전력 센서.
- **응용 사례**: 몇 달 가는 문 센서, 주기적 BLE 비콘, 버튼을 누르면 깨어나는 리모컨.
- **주의사항**: 보드의 LED·레귤레이터·충전 IC·디버거 때문에 보드 전체 전류는 칩 수치보다 훨씬 크다. 부팅 때 켜지는 LED 4개를 끈다. `delay()`도 CPU를 쉬게 하지만 System OFF가 가장 적다. **배터리 커넥터(1.25 mm 2핀) 극성은 보드 V1/V2가 다르니 꽂기 전에 확인한다.**

## 디버깅 (Debugging)

- **무엇인지**: SWD(SWDIO, SWDCLK) 디버그 포트로 중단점(breakpoint), 변수 보기, 플래시 쓰기를 한다. 로그는 USB Serial, Serial1, Segger RTT로 낼 수 있다 (Arduino IDE Tools → Debug Level / Debug Output 메뉴).
- **연결 가능한 부품**: NU-DAP, J-Link, JTAG Adapter (WIKI `devices/nu-dap`, `devices/jtag-adapter`).
- **응용 사례**: 부트로더 복구, 실시간 변수 확인, 멈춘 원인 찾기, SystemView 성능 분석.
- **주의사항**: SWD로 칩을 지우면(erase) 부트로더와 프로그램이 모두 지워진다. 부트로더 복구는 강사와 함께 한다.

## 다음 프로젝트 추천

### 입문 (1~2시간, 보드만 또는 부품 1~2개)

1. **버튼 LED**: 버튼 1~4를 누르면 같은 번호 LED 켜기 (INPUT_PULLUP, LOW = 켜짐 익히기)
2. **LED 상태 표시기**: 4개 LED로 0~15 이진수 카운터
3. **가변저항 밝기 조절**: A1 값으로 LED 밝기(analogWrite) 바꾸기
4. **반응속도 게임**: 무작위 LED가 켜지면 버튼 누르기, millis()로 시간 재기
5. **I²C 온습도 + 시리얼**: AHT20/SHT31 값을 시리얼 모니터·플로터로 보기
6. **스마트폰으로 LED 켜기**: BLE UART 예제 + Bluefruit Connect

### 중급 (반나절~하루, 센서 + 통신)

1. **BLE 스마트폰 센서 모니터**: 온습도·조도를 BLE로 보내고 앱 Plotter로 그래프
2. **OLED 환경 대시보드**: BME280 + SSD1306, 버튼으로 화면 전환
3. **IMU 동작·낙상 감지기**: NU-IMU(0x6B)로 기울기·충격 감지 → 부저·BLE 알림
4. **BLE 프레젠테이션 리모컨**: 버튼 → BLE HID 키보드(→, ← 키)
5. **USB 매크로 키패드**: 버튼 4개를 단축키로 (USB HID)
6. **microSD 데이터 로거**: 1분마다 센서 값을 CSV로 저장
7. **웹 대시보드**: Web Bluetooth로 PC 크롬에 실시간 게이지
8. **두 보드 무선 버저**: BLE Central/Peripheral로 버튼 신호 주고받기

### 고급 (여러 날, 설계·최적화)

1. **초저전력 배터리 센서**: System OFF + RTC/버튼 깨우기, 실제 전류 측정
2. **TinyML 진동·동작 인식**: IMU 데이터 학습 모델을 보드에서 실행
3. **Thread/Matter 스마트홈 센서**: nRF Connect SDK로 문 센서 만들기
4. **BLE Mesh 조명 네트워크**: 여러 보드로 그룹 조명 제어
5. **보안 BLE 장치**: 페어링·암호화(SECMODE_ENC) + nRFCrypto 서명
6. **PDM 소리 분석기**: 마이크로 박수·이상음 감지

프로젝트를 고르면 AI 도구(NU40 MCP)에 "이 프로젝트를 하고 싶다"고 말한다. 부품, 배선(check_wiring), 핀, 코드, 컴파일·업로드까지 이어서 안내한다.
