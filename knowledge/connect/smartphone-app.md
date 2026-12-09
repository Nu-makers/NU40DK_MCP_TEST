# 스마트폰 앱으로 NU40DK 다루기 (앱 고르기)

출처: Nordic nRF Connect for Mobile 소개 (https://www.nordicsemi.com/Products/Development-tools/nRF-Connect-for-mobile), Adafruit Bluefruit LE Connect 안내 (https://learn.adafruit.com/bluefruit-le-connect), MIT App Inventor BluetoothLE 확장 (https://mit-cml.github.io/extensions/), Web Bluetooth (https://developer.chrome.com/docs/capabilities/bluetooth), NUCODE 코어 1.0.2 Bluefruit52Lib 예제. 앱의 메뉴 이름·지원 OS는 바뀔 수 있으므로 설치 전에 스토어에서 확인한다.

## 먼저 정할 것

1. **시험만 할까, 나만의 앱을 만들까?** 시험은 무료 앱(nRF Connect, Bluefruit Connect)으로 충분하다.
2. **데이터 형식**: 글자(BLE UART) 또는 숫자(사용자 GATT 서비스). 처음에는 BLE UART를 추천한다 (`ble.md`).
3. **폰 종류**: 안드로이드와 아이폰 모두 BLE는 된다. 웹(Web Bluetooth)은 아이폰 Safari에서 안 된다.

## 앱 비교

| 앱 | 만드는 사람 | 쓰는 곳 | 좋은 점 | 아쉬운 점 |
| --- | --- | --- | --- | --- |
| nRF Connect for Mobile | Nordic | Android, iOS | 모든 서비스·특성을 보고 읽기·쓰기·알림 가능. 문제 찾기에 최고 | 화면이 전문가용, 그래프 없음 |
| Bluefruit Connect | Adafruit | Android, iOS | BLE UART 채팅, Plotter(그래프), Controller(버튼 패드·색상 선택) | BLE UART(NUS) 장치 위주 |
| MIT App Inventor + BluetoothLE 확장 | MIT | Android (iOS는 제한적) | 블록 코딩으로 내 앱 만들기 | 확장 설치와 권한 설정이 필요 |
| 웹 페이지 (Web Bluetooth) | Chrome | PC Chrome·Edge, Android Chrome | 설치 없이 웹 주소로 실행, 대시보드 만들기 쉬움 | 아이폰 불가, HTTPS 또는 localhost 필요 |
| 직접 만든 앱 (Flutter, Kotlin, Swift) | - | 모두 | 마음대로 | 배우는 데 시간이 걸림 |

## 목적별 추천

| 하고 싶은 일 | 추천 |
| --- | --- |
| 보드가 BLE로 보이는지, 값이 오는지 확인 | nRF Connect |
| 센서 값을 글자·그래프로 보기 | Bluefruit Connect (UART, Plotter) |
| 폰 버튼으로 LED·모터 제어 | Bluefruit Connect Controller 또는 App Inventor |
| 우리 팀만의 앱 화면 | App Inventor (안드로이드) 또는 웹 페이지 |
| 여러 명이 같은 화면 보기 | 웹 페이지 (PC 크롬) |

## nRF Connect로 확인하는 순서

1. 보드에 `ble.md`의 예제를 업로드한다.
2. 앱 SCANNER에서 이름(예: `NU40DK-UART`)을 찾고 CONNECT.
3. 서비스를 펼쳐 TX 특성의 Notify(화살표 여러 개)를 누르면 값이 들어온다.
4. RX 특성의 Write(위 화살표)로 TEXT `1`을 보내면 LED3가 켜진다.
5. 안 보이면: 폰 블루투스 켜기, 안드로이드는 "근처 기기"·위치 권한 허용, 다른 폰이 이미 연결했는지 확인.

## Bluefruit Connect로 보는 순서

1. 앱에서 `NU40DK-UART`에 연결한다.
2. UART: 보드가 보낸 줄을 본다. 입력 칸에 글자를 쳐서 보낸다.
3. Plotter: 보드가 `값1,값2\n` 형식으로 보내면 선 그래프가 그려진다.
4. Controller → Control Pad: 버튼을 누르면 `!B51`+체크섬 같은 5바이트 패킷이 온다. 4번째 글자가 `1`이면 누름, `0`이면 뗌이다.

## MIT App Inventor로 내 앱 만들기 (안드로이드)

1. App Inventor(https://appinventor.mit.edu)에서 새 프로젝트를 만든다.
2. BluetoothLE 확장(.aix)을 받아 Extension으로 가져온다 (https://mit-cml.github.io/extensions/).
3. 화면에 버튼(Scan, Connect), 레이블(값 표시)을 놓는다.
4. 블록 흐름:
   - Scan 버튼 → `BluetoothLE.StartScanning`
   - 장치 찾으면 이름이 `NU40DK-UART`인 장치에 `ConnectWithDeviceIndex` 또는 주소로 연결
   - 연결되면 `RegisterForStrings`(서비스 UUID `6E400001-B5A3-F393-E0A9-E50E24DCCA9E`, 특성 UUID `6E400003-B5A3-F393-E0A9-E50E24DCCA9E`)로 알림 구독
   - `StringsReceived` 이벤트에서 받은 글자를 레이블에 표시
   - LED 버튼 → `WriteStrings`(특성 `6E400002-B5A3-F393-E0A9-E50E24DCCA9E`, 값 `"1"`)
5. 앱을 폰에 설치할 때 블루투스·위치 권한을 허용한다.
6. 확장 블록 이름은 버전에 따라 조금 다를 수 있다. 확장 문서를 함께 본다.

## 웹 페이지로 만들기

- `web.md`에 복사해서 바로 쓰는 HTML 예제가 있다 (Web Bluetooth와 Web Serial).
- PC Chrome에서 파일을 열거나 `localhost`로 띄우면 된다. 인터넷에 올릴 때는 HTTPS 주소가 필요하다.

## 앱과 보드가 약속해야 하는 것

| 약속 | 예 |
| --- | --- |
| 장치 이름 | `NU40DK-UART` (팀마다 다르게: `NU40DK-TEAM3`) |
| 서비스·특성 UUID | NUS 표준 또는 내가 만든 UUID |
| 데이터 형식 | `"온도,습도\n"` 글자, 또는 int16 ×100 |
| 명령 | `"1"` = LED 켜기, `"0"` = 끄기, `"M90"` = 서보 90도 등 |
| 보내는 간격 | 0.5~1초 (너무 빠르면 앱이 버벅인다) |

이 표를 README나 발표 자료에 적어 두면 팀원이 앱과 보드를 따로 만들어도 잘 맞는다.

## 수업에서 주의할 점

- 교실에 보드가 25개면 이름이 모두 같아 헷갈린다. `Bluefruit.setName("NU40DK-07")`처럼 번호를 붙인다.
- 한 보드에는 기본적으로 폰 1대만 연결된다. 친구 폰이 먼저 연결하면 내 폰에서는 안 보인다.
- BLE는 보통 10 m 안팎에서 쓰고, 사람·벽이 많으면 짧아진다.
- 페어링(비밀번호)은 기본 예제에 없다. 누구나 연결할 수 있으니 위험한 장치(전원 제어 등)는 다루지 않는다.
