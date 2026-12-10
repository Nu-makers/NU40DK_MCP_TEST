# NU40DK 오류 해결 모음 (troubleshooting)

출처: NUCODE WIKI NU-40 DK Troubleshooting (https://nucode.gitbook.io/nuseries/dks/nu-40-dk#troubleshooting, 글로 옮긴 사본 `wiki/dks__nu-40-dk__troubleshooting.md`), 기존 NU-40 DK 안내 자료(0-A, §4), arduino-cli 1.5.1 메시지 문자열, NUCODE 코어 `nucode:nrf52` 1.0.2 소스(platform.txt, boards.txt, variant.h), 2026-12-04 실제 컴파일 시험 결과.

읽는 법: 각 항목의 `패턴:` 줄에 있는 정규식(대소문자 무시)이 컴파일·업로드 로그에서 발견되면 그 항목이 해당한다. 로그에서는 **처음 나온 `error:` 줄**이 진짜 원인인 경우가 많다. 업로드 도구가 종료 코드 0을 돌려줘도 로그에 `Failed to upgrade target`이 있으면 실패다. 성공하면 로그에 `Device programmed`가 보인다.

## 시리얼 포트를 다른 프로그램이 사용 중
패턴: `Access is denied` | `PermissionError\(13` | `Serial port busy` | `Resource busy` | `Errno 16`
증상: 업로드나 시리얼 읽기를 하려는데 "Access is denied", "Serial port busy" 같은 말이 나오며 실패한다.
원인: 포트는 한 번에 한 프로그램만 열 수 있다. Arduino IDE의 시리얼 모니터·시리얼 플로터, 다른 터미널 프로그램, 진행 중인 serial_read가 포트를 잡고 있다.
해결: 1) Arduino IDE의 시리얼 모니터 탭(또는 창)을 닫는다. 2) 다른 시리얼 프로그램(PuTTY, 파이썬 스크립트 등)을 끈다. 3) 그래도 안 되면 USB 케이블을 뺐다 다시 꽂는다. 4) 다시 업로드한다.

## 업로드 포트가 없음 / 보드가 인식되지 않음
패턴: `no upload port provided` | `Serial port not found` | `FileNotFoundError` | `The system cannot find the file specified` | `No such file or directory: '/dev/cu` | `could not open port` | `\[not connected\]`
증상: 포트 목록에 보드가 없거나, 업로드할 때 포트를 찾을 수 없다고 나온다. Arduino IDE 왼쪽 아래에 `[not connected]`가 보인다.
원인: 충전 전용 USB 케이블을 썼거나, 포트를 고르지 않았거나, 포트 번호가 바뀌었다. 또는 지금 실행 중인 스케치에 `#include <Adafruit_TinyUSB.h>`가 없어서 보드가 USB 포트를 만들지 않는다(이 코어에서는 정상 동작, 아래 Serial 항목 참고).
해결: 1) 데이터 전송이 되는 USB 케이블인지 확인하고 다른 케이블·다른 USB 포트를 써 본다. 2) 보드의 RESET 버튼을 빠르게 두 번 누른다. 보드 위쪽 LED가 천천히 깜빡이면 부트로더 모드다. 3) 포트 목록을 다시 확인해 새로 생긴 포트를 고른다 (list_boards). 4) 포트가 여러 개면 보드를 뺐을 때 사라지는 포트가 NU40DK다. 5) 다시 업로드한다.

## 1200-bps 리셋 후 포트 번호가 바뀜
패턴: `No upload port found, using .* as fallback` | `Cannot perform port reset` | `Skipping 1200-bps touch reset` | `User-specified port has been disconnected`
증상: 업로드 중 "Waiting for upload port..." 다음에 새 포트를 못 찾았다고 나오거나, COM 번호(또는 /dev/cu.usbmodem 이름)가 업로드 전후로 바뀐다.
원인: 업로드할 때 arduino-cli가 포트를 1200 bps로 잠깐 열어 보드를 부트로더로 재시작시킨다(1200-bps touch). 부트로더는 다른 USB 장치라서 포트 번호가 바뀔 수 있다. 이것은 정상이다. 다만 스케치에 USB가 없으면(Adafruit_TinyUSB 미포함) 이 리셋이 먹히지 않는다.
해결: 1) 업로드 직전에 포트를 다시 검색한다 (예전 번호를 계속 쓰지 않는다). 2) 새 포트가 안 나타나면 RESET 버튼을 빠르게 두 번 눌러 부트로더 모드로 만든다. 3) 부트로더 포트가 보이면 그 포트로 바로 업로드한다. 4) 앞으로는 스케치 맨 위에 `#include <Adafruit_TinyUSB.h>`를 넣어 자동 리셋이 되게 한다.

## 펌웨어 전송 실패 (Failed to upgrade target)
패턴: `Failed to upgrade target` | `Serial port could not be opened`
증상: 컴파일은 성공했는데 업로드 마지막에 "Failed to upgrade target. Error is: ..."가 나온다.
원인: 업로드 도구(adafruit-nrfutil)가 부트로더와 통신하지 못했다. "Error is:" 뒤에 이유가 있다. 포트가 사라졌거나(No such file), 다른 프로그램이 쓰고 있거나(Access is denied), 케이블 접촉이 나쁘다.
해결: 1) "Error is:" 뒤 문장을 읽고 위의 포트 항목을 먼저 확인한다. 2) RESET 버튼을 빠르게 두 번 눌러 LED가 천천히 깜빡이게 한다. 3) Arduino IDE 왼쪽 아래 `[not connected]`가 사라졌는지 확인한다. 4) 다시 업로드한다. 5) 종료 코드가 0이어도 이 문구가 있으면 실패로 본다.

## DFU 응답 시간 초과
패턴: `Timed out waiting for acknowledgement` | `No data received on serial port`
증상: 업로드가 진행되다가 멈추고 시간 초과 메시지가 나온다.
원인: 부트로더가 응답하지 않는다. USB 허브·긴 케이블, 업로드 중 케이블 흔들림, 부트로더가 아닌 일반 포트로 전송한 경우에 생긴다.
해결: 1) 보드를 PC 본체 USB 포트에 직접 꽂는다 (허브 빼기). 2) RESET 두 번 → 부트로더 모드 확인 후 다시 업로드한다. 3) 업로드 중에는 케이블을 건드리지 않는다. 4) 계속 실패하면 다른 PC에서 시험하고 강사에게 알린다.

## macOS: adafruit-nrfutil 실행 권한 없음
패턴: `adafruit-nrfutil: permission denied` | `fork/exec .*adafruit-nrfutil`
증상: 업로드 버튼을 누르면 `Compilation error: fork/exec .../adafruit-nrfutil: permission denied`가 나온다.
원인: macOS에서 보드 패키지 안의 업로드 도구 파일에 실행 권한이 없다.
해결: 1) 터미널을 연다. 2) `chmod +x ~/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos/adafruit-nrfutil` 를 실행한다. 3) Arduino IDE를 완전히 종료했다가 다시 연다. 4) 다시 업로드한다.

## macOS: Python ASCII 인코딩 오류
패턴: `configured to use ASCII as encoding` | `export LC_ALL=C\.UTF-8` | `Failed to execute script __main__`
증상: 업로드할 때 "Click will abort further execution because Python was configured to use ASCII as encoding..."과 `exit status 1`이 나온다.
원인: 보드 패키지에 들어 있는 adafruit-nrfutil 실행 파일이 macOS의 Python 문자 설정과 맞지 않는다.
해결: 1) 터미널에서 `python3 -m pip install --user adafruit-nrfutil` 2) `cd ~/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos` 3) `mv adafruit-nrfutil adafruit-nrfutil.old` (지우지 않고 보관) 4) `ln -s /Users/[사용자이름]/Library/Python/3.11/bin/adafruit-nrfutil adafruit-nrfutil` (Python 버전이 다르면 3.11을 바꾼다) 5) `./adafruit-nrfutil version` 결과가 `adafruit-nrfutil version 0.5.3.post16`처럼 나오면 성공. Arduino IDE를 다시 연다.

## Serial 링크 오류 (undefined reference to Serial)
패턴: `undefined reference to .Serial.` | `undefined reference to .Adafruit_USBD_CDC` | `undefined reference to .SerialTinyUSB` | `undefined reference to .TinyUSB_`
증상: 컴파일 마지막(링크 단계)에서 "undefined reference to `Serial'", "undefined reference to `Adafruit_USBD_CDC::begin(unsigned long)'"가 나오고 실패한다.
원인: 이 보드의 USB 시리얼(`Serial`)은 Adafruit_TinyUSB 라이브러리 안에 있다. 스케치에서 이 라이브러리를 include하지 않으면 컴파일러가 라이브러리를 같이 빌드하지 않는다. (2026-12-04 코어 1.0.2 + arduino-cli 1.5.1로 확인: 없으면 실패, 넣으면 성공)
해결: 1) 스케치 맨 위 첫 줄에 `#include <Adafruit_TinyUSB.h>`를 추가한다. 2) 다시 컴파일한다. 3) Arduino IDE 예제(File > Examples)를 열었을 때도 Serial을 쓰면 같은 줄을 추가한다. 4) USB 없이 외부 장치와 통신하려면 `Serial1`(RX 33, TX 34)을 쓴다.

## USE_TINYUSB redefined 경고
패턴: `"?USE_TINYUSB"? redefined`
증상: 컴파일 중 `warning: "USE_TINYUSB" redefined`와 "this is the location of the previous definition"이 여러 번 나온다.
원인: 보드 설정(variant.h)과 빌드 옵션(platform.txt)이 같은 이름을 두 번 정의해서 생기는 경고다. 오류가 아니다.
해결: 1) 무시한다. 2) 마지막에 "Sketch uses ... bytes"가 나오면 컴파일 성공이다. 3) 진짜 오류는 `error:`로 시작하는 줄에서 찾는다.

## 라이브러리 헤더 파일이 없음
패턴: `fatal error: .*\.h: No such file or directory` | `compilation terminated`
증상: `fatal error: Adafruit_SSD1306.h: No such file or directory`처럼 .h 파일을 찾지 못한다.
원인: 그 라이브러리가 설치되어 있지 않거나, 이름(대소문자)이 틀렸거나, 다른 보드(AVR 등) 전용 헤더를 쓰고 있다.
해결: 1) 오류에 나온 .h 이름으로 필요한 라이브러리를 찾는다. 2) install_library 도구로 허용 목록(libraries.json) 안의 라이브러리를 설치한다. 3) 같은 기능의 nRF52 호환 라이브러리를 쓴다. 4) 센서 이름으로 find_sensor/sensor_guide를 먼저 확인한다.

## 같은 라이브러리가 여러 개
패턴: `Multiple libraries were found for` | `Not used: `
증상: "Multiple libraries were found for "Servo.h"" 다음에 Used:와 Not used: 경로가 나온다.
원인: 같은 이름의 헤더를 가진 라이브러리가 두 곳 이상 설치되어 있다. 보통은 경고이고, 보드 패키지에 들어 있는 것(Used)이 쓰인다.
해결: 1) 컴파일이 성공했다면 그냥 둔다. 2) 오류가 나면 Used: 경로가 `packages/nucode/hardware/nrf52/...` 쪽인지 확인한다. 3) 문서 폴더 Arduino/libraries에 있는 중복 라이브러리(예: AVR용 Servo)를 지우거나 이름을 바꾼다.

## 선언되지 않은 이름 (was not declared in this scope)
패턴: `was not declared in this scope` | `has not been declared`
증상: `error: 'D13' was not declared in this scope`, `'INTERNAL' was not declared`처럼 이름을 모른다고 한다.
원인: 오타·대소문자 실수, 라이브러리 include 누락, 또는 Arduino Uno 전용 이름을 썼다. 이 코어에는 `D13`, `A8`, `INTERNAL`, `DEFAULT`(analogReference용), `Serial3`, AVR 레지스터(`TCCR1A` 등)가 없다.
해결: 1) 오류 줄 번호의 이름 철자를 확인한다. 2) NU40DK 이름을 쓴다: LED는 `PIN_LED1`~`PIN_LED4`(또는 `LED_BUILTIN` = LED1, LOW = 켜짐), 버튼은 `PIN_BUTTON1`~`PIN_BUTTON4`(INPUT_PULLUP, 누르면 LOW), 아날로그 센서는 `A1`~`A7`(A0은 배터리 측정 전용이라 센서 연결 금지), 핀 번호는 숫자(예: 13). 3) 기준 전압은 `AR_DEFAULT`, `AR_INTERNAL_3_0` 등을 쓴다. 4) 라이브러리 객체라면 `#include`를 추가한다. 5) 핀은 get_pin_info로 확인한다.

## 문법 오류 (expected ';' 등)
패턴: `expected .;. before` | `expected .\). before` | `expected .\}. at end of input` | `expected unqualified-id`
증상: `error: expected ';' before '}' token` 같은 오류가 난다.
원인: 세미콜론(;), 괄호 (), 중괄호 {}가 빠졌거나 짝이 맞지 않는다.
해결: 1) 오류 줄 번호와 그 바로 윗줄을 본다 (빠진 ;는 보통 윗줄 끝). 2) 여는 괄호와 닫는 괄호 수를 센다. 3) Arduino IDE의 자동 정렬(Ctrl+T)로 들여쓰기를 맞추면 짝이 안 맞는 곳이 잘 보인다.

## 복사한 코드에 이상한 문자 (stray '\342')
패턴: `stray .\\[0-9]+. in program`
증상: `error: stray '\342' in program` 같은 오류가 여러 줄 나온다.
원인: 웹페이지·PPT·메신저에서 코드를 복사할 때 따옴표(“ ”, ‘ ’)나 공백이 다른 문자로 바뀌어 들어왔다.
해결: 1) 오류 줄의 따옴표를 키보드의 " 또는 '로 다시 친다. 2) 전각 공백·이상한 기호를 지운다. 3) 코드는 원본 .ino 파일이나 open_example 도구로 가져온다.

## setup/loop가 두 번 정의됨
패턴: `multiple definition of .setup.` | `multiple definition of .loop.` | `redefinition of .void setup`
증상: "multiple definition of `setup'" 또는 "redefinition of 'void setup()'" 오류가 난다.
원인: 스케치 폴더 안에 .ino 파일이 두 개 이상 있고 각각 setup()·loop()를 가지고 있다. Arduino는 폴더 안 .ino를 하나로 합쳐서 컴파일한다.
해결: 1) 스케치 폴더에 .ino가 하나만 있게 한다. 2) 예전 코드는 다른 폴더로 옮긴다. 3) list_sketches/read_sketch로 폴더 안 파일을 확인한다.

## 컴파일 실패 일반 (exit status 1)
패턴: `exit status 1` | `Compilation error` | `Error during build`
증상: 마지막에 "exit status 1" 또는 "Compilation error: exit status 1"만 크게 보인다.
원인: exit status 1은 "어딘가에서 실패했다"는 뜻일 뿐이다. 진짜 원인은 그 위에 있다.
해결: 1) 로그를 위로 올려 처음 나오는 `error:` 줄을 찾는다. 2) 그 줄의 파일 이름과 줄 번호를 본다. 3) 이 문서의 다른 항목(not declared, No such file 등)과 비교한다. 4) `warning:`과 `USE_TINYUSB redefined`는 원인이 아니다.

## 스케치가 너무 큼 / 메모리 부족
패턴: `Sketch too big` | `text section exceeds available space` | `Not enough memory` | `region .FLASH. overflowed` | `region .RAM. overflowed` | `will not fit in region`
증상: "Sketch too big" 또는 "region `RAM' overflowed" 오류가 난다.
원인: NU40DK의 Arduino 앱 영역은 Flash 최대 815,104 바이트, RAM 최대 237,568 바이트다 (boards.txt). 큰 배열·글꼴·이미지, 큰 버퍼를 쓰면 넘친다.
해결: 1) 큰 배열에 `const`를 붙여 Flash에 둔다. 2) 쓰지 않는 라이브러리 include를 지운다. 3) 디스플레이 글꼴·이미지 수를 줄인다. 4) 문자열이 많으면 짧게 줄인다. 5) 컴파일 결과의 "Sketch uses ... / Global variables use ..." 숫자를 확인한다.

## 보드 FQBN이 틀림 / 보드 패키지 미설치
패턴: `platform not installed` | `Platform .nucode:nrf52. not found` | `Invalid FQBN` | `Unknown FQBN` | `Error resolving FQBN` | `board nucode:nrf52:.* not found`
증상: 컴파일을 시작하자마자 플랫폼이나 FQBN을 찾을 수 없다고 한다.
원인: NUCODE 보드 패키지(NUBoards nRF52)가 설치되지 않았거나, FQBN을 잘못 적었다. 정답 FQBN은 `nucode:nrf52:nu40dk`다.
해결: 1) doctor 도구로 보드 패키지 설치 상태를 확인한다. 2) 보드 매니저 URL `https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json`이 등록됐는지 확인한다. 3) `NUBoards nRF52`를 설치한다 (setup_environment). 4) FQBN을 `nucode:nrf52:nu40dk`로 고친다.

## 보드 매니저에 NUBoards nRF52가 안 보임
패턴: `Error downloading index` | `package_nuduino_index` | `Error loading index`
증상: Boards Manager에서 NUBoards nRF52를 검색해도 나오지 않고, Tools > Board에도 없다.
원인: Preferences의 보드 매니저 URL에 공백·오타가 있거나, 인터넷(학교망)이 막혀 인덱스를 못 받았다.
해결: 1) URL을 다시 복사해 붙여 넣는다 (앞뒤 공백 없이). 2) Arduino IDE를 완전히 종료하고 다시 연다. 3) 학교망이 막혀 있으면 강사가 준비한 오프라인 설치 폴더를 쓴다.

## analogWrite·tone·Servo가 동작하지 않음
패턴: `Unable to find a free PWM peripheral` | `Unable to acquire PWM peripheral`
증상: analogWrite로 밝기 조절이 안 되거나, tone 소리가 안 나거나, Servo가 안 움직인다. (오류 문구는 Debug Level을 올렸을 때만 보인다)
원인: nRF52840의 PWM은 4개 유닛 × 4채널 = 최대 16핀이다. analogWrite, Servo, tone이 유닛을 나눠 쓴다. tone()은 PWM2를 고정으로 쓴다. 0·1번(32 kHz 크리스털 전용, 헤더 패드가 MCU와 연결 안 됨), 18번(RESET), SWD 핀처럼 쓸 수 없는 핀을 고르면 동작하지 않는다. (17, 19~23번은 QSPI 플래시가 없어 일반 핀이라 PWM으로 써도 된다.)
해결: 1) PWM 핀 수를 16개 이하로 줄인다. 2) tone과 analogWrite를 동시에 많이 쓰지 않는다. 3) 쓸 수 없는 핀 대신 자유 핀(예: 40~43)을 쓴다 (find_pins로 "PWM" 검색). 4) LED 밝기는 `analogWrite(핀, 0~255)`로 조절한다.

## I2C 장치를 찾지 못함
패턴: `Could not find a valid` | `allocation failed` | `Failed to find .* chip` | `No I2C devices found` | `장치 없음` | `I2C.*not found`
증상: 센서·OLED 초기화에 실패하거나, I2C 스캐너에 장치가 안 나온다.
원인: SDA·SCL을 바꿔 꽂았거나, 3.3V·GND가 빠졌거나, 주소가 다르다(OLED 0x3C/0x3D, BME280 0x76/0x77). 긴 선·풀업 부족도 원인이다. NU40DK의 I2C는 SDA = 26(P0.26), SCL = 27(P0.27)이고 Qwiic 커넥터와 같은 선이다.
해결: 1) 배선을 확인한다: SDA→26, SCL→27, VCC→3.3V, GND→GND. 2) I2C 스캐너 예제(`connect/i2c-spi.md`)로 주소를 확인하고 코드의 주소를 맞춘다. 3) 같은 주소의 장치가 두 개 있지 않은지 본다. 보드의 충전 IC BQ25186이 항상 0x6A를 쓰므로 0x6A를 쓰는 센서(NU-IMU/LSM6DS3 기본값)는 0x6B로 바꿔야 한다. 4) 선을 짧게 한다. 보드 I2C 선에는 이미 풀업이 있으니 풀업이 있는 모듈을 여러 개 겹쳐 달지 않는다.

## I2C 스캐너에 0x6A가 보여요
패턴: `0x6A` | `장치 발견: 0x6A`
증상: 아무 센서도 연결하지 않았는데 I2C 스캐너에 0x6A 장치가 나온다. 또는 0x6A 주소 센서가 이상한 값을 준다.
원인: NU40DK 보드에 있는 배터리 충전 IC(TI BQ25186)가 I2C 버스(SDA 26, SCL 27)에 항상 연결되어 있고 주소가 0x6A다. 정상이다.
해결: 1) 0x6A는 보드 자체 장치로 생각하고 무시한다. 2) 같은 0x6A를 쓰는 센서(NU-IMU, LSM6DS3 기본 주소)는 주소 선택 핀으로 0x6B로 바꾸고(NU-IMU: SDO → 3V3 선, 또는 뒷면 SB1 납땜), 코드에서도 0x6B로 연다. 코드의 주소만 바꾸면 모듈 주소는 그대로다 — I2C 스캐너에 0x6B가 보이는지 확인한다. 3) 0x6A 레지스터에 함부로 쓰지 않는다 (충전 설정이 바뀔 수 있다).

## LED가 반대로 켜짐 / 아무것도 안 했는데 LED 4개가 켜져 있음
패턴: `LED_STATE_ON` | `LED.*반대` | `LED.*다 켜져` | `LED 4개`
증상: `digitalWrite(13, HIGH)`를 했는데 LED가 꺼지고 LOW에서 켜진다. LED를 쓰지 않는 스케치를 올리면 LED 4개가 모두 켜져 있다. 예전 LED 테스트 코드에서 LED 3개가 켜지고 1개만 꺼지는 식으로 반대로 보인다.
원인: NU40DK 보드 LED(13~16번 핀)는 액티브 로우(LOW = 켜짐)다. 그런데 코어 1.0.2의 variant.h에는 `LED_STATE_ON = 1`(HIGH = 켜짐)로 잘못 적혀 있다. 그래서 `LED_STATE_ON`, `ledOn()`, `ledOff()`를 쓰면 반대로 동작하고, 코어가 부팅할 때 LED를 "끈다"면서 LOW를 써서 4개가 모두 켜진다.
해결: 1) LED는 `digitalWrite(핀, LOW)` = 켜기, `digitalWrite(핀, HIGH)` = 끄기로 직접 쓴다. 2) `LED_STATE_ON`, `ledOn()`, `ledOff()`는 쓰지 않는다. 3) LED를 안 쓰는 스케치도 setup()에서 13~16번 핀을 OUTPUT으로 두고 HIGH로 꺼 둔다. 4) BLE 스케치는 `Bluefruit.autoConnLed(false);`로 자동 연결 LED(LED2)를 끈다.

## DHT 온습도 값이 NaN
패턴: `Failed to read from DHT` | `\bnan\b`
증상: 온도·습도가 nan으로 나오거나 "Failed to read from DHT sensor!"가 반복된다.
원인: 데이터 핀 번호가 코드와 다르거나, DHT11/DHT22 종류 설정이 틀렸거나, 읽는 간격이 너무 짧다(2초 미만). 풀업이 없는 센서(모듈이 아닌 4핀 센서)도 실패한다.
해결: 1) 코드의 핀 번호와 실제 배선을 맞춘다. 2) `DHT dht(핀, DHT11)`의 종류를 센서에 맞춘다. 3) loop에서 2초 이상 간격으로 읽는다. 4) 센서 VCC를 3.3V에 연결하고, 맨 센서라면 데이터선에 10 kΩ 풀업을 단다. 5) 라이브러리가 이 보드에서 검증됐는지 sensor_guide로 확인한다.

## 5V 모듈이 3.3V 보드에서 동작하지 않음
패턴: `5 ?V 모듈` | `릴레이` | `relay` | `level shift`
증상: Arduino Uno용 모듈(릴레이, 일부 센서, LCD)이 반응하지 않거나 값이 이상하다.
원인: NU40DK의 GPIO는 3.3V 로직이다. 5V 전용 모듈은 3.3V 신호를 HIGH로 못 알아듣거나, 3.3V 전원으로는 동작하지 않는다. 반대로 5V 신호를 NU40DK 핀에 넣으면 칩이 고장 날 수 있다 (5V tolerant 아님).
해결: 1) 모듈 설명서에서 동작 전압(3.3V 가능 여부)을 확인한다. 2) 3.3V 지원 모듈을 고른다. 3) 5V 모듈 출력을 NU40DK에 넣을 때는 분압 저항이나 레벨 시프터를 쓴다. 4) 릴레이·모터는 트랜지스터/MOSFET 드라이버가 있는 모듈을 쓰고 GND를 공통으로 연결한다.

## 빵판(브레드보드)에서 LED·버튼·센서가 동작하지 않음
패턴: `빵판` | `브레드보드` | `breadboard` | `버튼이 (계속|항상) 눌` | `전원 레일`
증상: 빵판에 꽂았더니 LED가 안 켜지거나, 버튼이 항상 눌린 것으로 나오거나, 센서 값이 튀거나 가끔 0이 된다.
원인: 빵판은 같은 번호 줄의 5칸(a~e, f~j)만 하나로 연결된다. 부품의 두 다리를 같은 줄에 꽂았거나(부품이 없는 것과 같음), 버튼이 가운데 홈을 가로지르지 않았거나, 핀이 한 칸 밀렸거나, 전원 레일이 가운데에서 끊긴 빵판이거나, 핀이 덜 들어갔다.
해결: 1) USB를 뽑는다. 2) 부품 두 다리가 서로 다른 줄인지 본다. 3) 버튼은 홈을 가로질러 꽂고 대각선 다리(GPIO ↔ GND)를 쓴다(`INPUT_PULLUP`, 눌림 = LOW). 4) 보드 핀 위치와 빵판 줄 번호를 다시 센다(USB 쪽 맨 위 핀을 1번 줄에 꽂았다면 줄 번호 = 헤더 위치). 5) 레일 중간이 끊긴 빵판이면 점퍼선으로 잇는다. 6) 핀을 끝까지 눌러 넣고 다른 구멍에 꽂아 본다. 자세한 요령은 `connect/breadboard.md`.

## 업로드는 성공했는데 보드가 동작하지 않음
패턴: `업로드.*됐는데` | `Device programmed.*안` | `동작하지 않`
증상: 로그에 `Device programmed`가 나왔는데 LED가 깜빡이지 않는다.
원인: 프로그램이 다시 시작되지 않았거나, 다른 예제를 올렸거나, 다른 보드·포트를 골랐거나, 전원이 부족하다. `while(!Serial)`로 PC 연결을 무한히 기다리는 코드도 멈춘 것처럼 보인다. LED 켜기·끄기가 반대(액티브 로우)라서 안 깜빡이는 것처럼 보일 수도 있다.
해결: 1) RESET 버튼을 한 번 누른다. 2) 올린 코드가 맞는지 확인한다. 3) 보드(NU40DK nRF52840)와 포트가 맞는지 확인한다. 4) 보드에 전원이 들어오는지 본다. 5) `while(!Serial)`은 `while(!Serial && millis() < 3000)`처럼 시간 제한을 둔다. 6) LED는 LOW가 켜짐이다 (위 LED 항목).

## 시리얼 모니터를 열었더니 보드가 멈추고 포트가 바뀜 (1200 bps)
패턴: `1200` | `Serial\.begin\(1200\)` | `시리얼 모니터.*멈`
증상: Arduino IDE 시리얼 모니터(또는 다른 프로그램)에서 속도를 1200으로 골라 열었다 닫았더니, 프로그램이 멈추고 LED가 천천히 숨 쉬듯 깜빡이며 COM 포트 번호가 바뀐다.
원인: 1200 bps로 포트를 열었다 닫는 것은 "업로드할 테니 부트로더로 들어가라"는 신호(1200-bps touch)다. NU40DK는 이 신호를 받으면 업로드 대기(부트로더) 모드로 바뀐다 (실보드 확인 2026-12-09).
해결: 1) RESET 버튼을 한 번 누르면 원래 프로그램이 다시 실행된다 (또는 upload). 2) 시리얼 모니터 속도는 115200으로 쓴다. NU40DK의 USB 시리얼은 속도 값과 관계없이 동작하므로 1200만 피하면 된다. 3) MCP의 serial_read는 1200을 받으면 자동으로 115200으로 바꿔 읽는다.

## 배터리를 안 꽂았는데 배터리 전압이 4.1V로 나와요
패턴: `배터리.*4\.1` | `배터리 없는데` | `충전 완료.*배터리 없`
증상: 배터리를 연결하지 않았는데 A0으로 읽은 배터리 전압이 약 4.1V이고, 충전 IC 상태가 "충전 완료"로 나온다.
원인: USB만 연결하면 충전 IC(BQ25186)가 배터리 단자에 전압을 걸어 두기 때문이다. 배터리가 있다는 뜻이 아니다 (실보드 확인 2026-12-09).
해결: 1) 배터리 측정 실습은 배터리를 꽂은 상태에서 한다. 2) 배터리 없이 4.1V 근처가 나오면 정상이다. 3) `PIN_VBAT`(A7)로 읽은 값은 틀리니 A0을 쓴다.

## 포트가 여러 개라 어느 것인지 모름
패턴: `어느 포트` | `포트가 여러`
증상: 포트 목록에 COM 포트(또는 /dev/cu.*)가 여러 개 보인다.
원인: PC에 다른 USB 장치·블루투스 가상 포트가 있다. macOS의 `/dev/cu.debug-console`, `/dev/cu.Bluetooth-Incoming-Port`는 보드가 아니다.
해결: 1) 보드를 꽂았을 때와 뺐을 때 목록을 비교한다. 2) 뺐을 때 사라지는 포트가 NU40DK다. 3) list_boards 도구는 USB VID `0x239A` 장치를 찾아 준다.

## 보드가 먹통 (복구 방법)
패턴: `먹통` | `응답이 없` | `부트로더.*안` | `bricked`
증상: 어떤 업로드도 안 되고, 포트도 안 보이고, LED도 반응이 없다.
원인: 잘못된 펌웨어가 바로 멈추거나 USB를 끄는 경우가 많다. 아주 드물게 부트로더가 지워졌다.
해결: 1) USB를 다시 꽂고 RESET 버튼을 빠르게 두 번 눌러 부트로더 모드(LED 천천히 깜빡임)로 만든다. 2) 부트로더 포트가 보이면 Blink 같은 간단한 스케치를 올려 복구한다. 3) 전원 LED도 안 켜지면 케이블·USB 포트를 바꾼다. 4) 부트로더 모드가 안 되면 강사에게 알린다: NU-DAP(SWD)로 부트로더를 다시 써야 한다 (강사용 안내: `firmware/bootloader/README.md`. 보드에 들어 있는 부트로더 파일은 설치된 코어 1.0.2 안에 있다).

## 스마트폰 앱에서 보드가 안 보임 (BLE)
패턴: `BLE.*안 보` | `스캔.*안 ` | `광고.*안 `
증상: nRF Connect나 Bluefruit Connect 앱에서 스캔해도 NU40DK가 목록에 없다.
원인: BLE 스케치가 업로드되지 않았거나 광고(advertising)를 시작하지 않았다. 다른 폰에 이미 연결되어 광고가 멈췄을 수도 있다. 스마트폰 블루투스·위치 권한이 꺼져 있다.
해결: 1) 스케치에 `Bluefruit.Advertising.start(0)`가 있는지 본다. 2) 다른 기기 연결을 끊는다. 3) 폰의 블루투스와 위치(안드로이드) 권한을 켠다. 4) 앱에서 이름(예: NU40DK-UART)으로 필터한다. 5) 자세한 방법은 `connect/ble.md`.
