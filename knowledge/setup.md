# NU40DK 개발 환경 설치 가이드

출처: NUCODE WIKI NU-40 DK Arduino IDE Setup (https://nucode.gitbook.io/nuseries/dks/nu-40-dk#arduino-ide-setup), NU-40 DK 기존 안내 자료(0-A 자동 설정 절차, §4·§6), NUCODE 보드 패키지 인덱스 (https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json), 코어 `nucode:nrf52` 1.0.2의 boards.txt·platform.txt, 2026-12-04 컴파일 시험. LED 극성·A0 배터리 연결은 NU40-DK V2 회로도(하드웨어 담당 확인) 기준.

이 문서는 학생이 Windows 또는 macOS PC에 NU40DK 개발 환경을 처음 만들 때 따라 하는 순서다. AI 도구(NU40 MCP)를 쓰면 doctor → setup_environment → list_boards → compile → upload 순서로 같은 일을 대신해 준다.

## 한눈에 보기

| 항목 | 값 |
| --- | --- |
| 프로그램 | Arduino IDE 2.x (안에 arduino-cli가 들어 있다) |
| 보드 매니저 URL | `https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json` |
| 설치할 보드 패키지 | `NUBoards nRF52` (by NUCODE), 확인 버전 1.0.2 |
| 보드 이름 | `NU40DK nRF52840` |
| FQBN | `nucode:nrf52:nu40dk` |
| USB 장치 | VID `0x239A` (PID `0x80AC` 앱 / `0x00DA` 또는 `0x00AC` 부트로더) |
| 업로드 방식 | USB 시리얼 DFU (adafruit-nrfutil, 115200 bps, single bank) |

## 준비물

- NU40DK 보드
- 데이터 통신이 되는 USB-C 케이블 (충전 전용 케이블은 안 된다)
- 인터넷 (처음 설치할 때. 학교망이 막혀 있으면 강사가 준 오프라인 설치 폴더 사용)
- Windows 10/11 또는 macOS (Intel·Apple Silicon 모두 가능)

## 1단계: Arduino IDE 설치

- 다운로드: https://www.arduino.cc/en/software
- 이미 설치되어 있으면 다시 설치하지 않는다. Help → About에서 버전을 확인한다 (2.x 권장).

### Windows

1. 위 주소에서 Windows 설치 파일을 받아 실행한다. 관리자 권한을 물으면 허용한다.
2. 명령어로 설치하려면: `winget install ArduinoSA.IDE.stable` (이름이 바뀌었으면 `winget search arduino`로 찾는다).
3. 설치 중 USB 드라이버 설치를 물으면 "설치"를 누른다. NU40DK는 Windows 10/11 기본 드라이버(USB 시리얼)로 잡힌다.

### macOS

1. 위 주소에서 macOS용(Apple Silicon 또는 Intel)을 받아 Applications 폴더로 옮긴다.
2. Homebrew가 있으면: `brew install --cask arduino-ide`
3. 처음 열 때 "인터넷에서 받은 앱" 경고가 나오면 "열기"를 누른다.
4. Arduino IDE에서 복사·붙여넣기 단축키가 안 되면 마우스 오른쪽 버튼 메뉴를 쓴다.

## 2단계: 보드 매니저 URL 등록

1. Arduino IDE 메뉴를 연다.
   - Windows: File → Preferences
   - macOS: Arduino IDE → Settings(Preferences)
2. **Additional boards manager URLs** 칸에 아래 주소를 붙여 넣는다.

   ```text
   https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json
   ```

3. 이미 다른 주소가 있으면 지우지 말고 새 줄(또는 쉼표)로 추가한다.
4. 앞뒤 공백이 없는지 확인하고 OK를 누른다. GitHub 저장소 주소가 아니라 `.json` 파일 주소여야 한다.

## 3단계: 보드 패키지 설치

1. Tools → Board → Boards Manager를 연다.
2. `NUBoards` 또는 `nucode`로 검색한다.
3. **NUBoards nRF52 by NUCODE**를 설치한다 (2026-12-04 기준 최신 1.0.2). 컴파일러 등 도구를 함께 받으므로 몇 분 걸린다.
4. 목록에 안 나오면 URL 오타를 확인하고 Arduino IDE를 완전히 껐다 켠다.

## 4단계: 보드 선택

1. Tools → Board → NUBoards nRF52 → **NU40DK nRF52840**을 고른다.
2. FQBN은 `nucode:nrf52:nu40dk`다. AI 도구나 arduino-cli에서는 이 값을 쓴다.

## 5단계: USB 연결과 포트 찾기

1. NU40DK를 USB-C 케이블로 PC에 연결한다. 전원 LED가 켜지는지 본다.
2. Tools → Port에서 포트를 고른다.
   - Windows: `COM3`, `COM7` 같은 이름
   - macOS: `/dev/cu.usbmodem…` 이름 (`/dev/cu.Bluetooth-Incoming-Port`, `/dev/cu.debug-console`은 보드가 아니다)
3. 포트가 여러 개면 보드를 뺐다 꽂아서 사라졌다 나타나는 포트를 고른다.
4. 포트가 안 보이면 아래 순서로 해 본다.
   1. 데이터 전송용 케이블인지 확인, 다른 케이블·다른 USB 포트 사용
   2. RESET 버튼 한 번 누르기
   3. RESET 버튼을 **빠르게 두 번** 누르기 → 보드 위쪽 LED가 천천히 깜빡이면 부트로더 모드
   4. 포트 목록 다시 보기 (부트로더 모드에서는 포트 번호가 다를 수 있다)

> 부트로더 모드: 새 프로그램을 받을 준비가 된 상태다. 지금 올라가 있는 스케치가 USB를 쓰지 않으면(아래 "Adafruit_TinyUSB" 설명) 평소에는 포트가 안 보이고, 이 모드에서만 포트가 생긴다.

## 6단계: 첫 테스트 (LED 1 → 2 → 3 → 4)

업로드하면 보드에 있던 기존 프로그램은 이 테스트 프로그램으로 바뀐다.

1. File → New Sketch로 새 스케치를 만들고 `NU40_Basic_Test`로 저장한다.
2. 아래 코드를 그대로 붙여 넣는다.

```cpp
// NU40DK 첫 테스트: LED 1 -> 2 -> 3 -> 4 순서로 0.5초씩 켜기
// 보드 LED는 액티브 로우: LOW = 켜짐, HIGH = 꺼짐
#include <Adafruit_TinyUSB.h>  // USB 포트를 살려 두는 줄. 있으면 다음 업로드가 자동으로 된다

const uint8_t LED_PINS[] = {PIN_LED1, PIN_LED2, PIN_LED3, PIN_LED4};  // 13, 14, 15, 16
const uint8_t LED_COUNT = sizeof(LED_PINS) / sizeof(LED_PINS[0]);
const unsigned long STEP_MS = 500;

void setup() {
  for (uint8_t i = 0; i < LED_COUNT; i++) {
    pinMode(LED_PINS[i], OUTPUT);
    digitalWrite(LED_PINS[i], HIGH);  // 처음에는 모두 끄기
  }
}

void loop() {
  for (uint8_t i = 0; i < LED_COUNT; i++) {
    digitalWrite(LED_PINS[i], LOW);   // 켜기
    delay(STEP_MS);
    digitalWrite(LED_PINS[i], HIGH);  // 끄기
  }
}
```

3. 확인(✓) 버튼으로 컴파일한다. 아래처럼 나오면 성공이다 (숫자는 조금 다를 수 있다).

   ```text
   Sketch uses 52xxx bytes (6%) of program storage space. Maximum is 815104 bytes.
   Global variables use 87xx bytes (3%) of dynamic memory, leaving ... Maximum is 237568 bytes.
   ```

   `warning: "USE_TINYUSB" redefined` 경고는 무시해도 된다.
4. 업로드(→) 버튼을 누른다. 로그 끝에 `Device programmed`가 보이면 성공이다.
5. 보드의 LED가 1 → 2 → 3 → 4 순서로 0.5초씩 하나씩 켜지는지 눈으로 확인한다.

### 왜 LOW가 켜짐인가

- NU40DK의 LED 4개(핀 13, 14, 15, 16)는 **액티브 로우**다. `digitalWrite(핀, LOW)` = 켜짐, `HIGH` = 꺼짐.
- 코어 1.0.2의 `LED_STATE_ON` 값은 1(HIGH)로 되어 있어 이 보드와 반대다. 그래서 `LED_STATE_ON`을 쓰는 예전 테스트 코드는 LED 3개가 켜지고 1개만 꺼지는 식으로 거꾸로 보인다. LED는 LOW/HIGH를 직접 쓴다.
- LED를 전혀 다루지 않는 스케치를 올리면 부팅 때 LED 4개가 모두 켜진 채로 있다. 끄려면 setup()에서 HIGH로 쓴다.

### 왜 `#include <Adafruit_TinyUSB.h>`를 넣는가

- 이 보드의 USB 시리얼(`Serial`)과 USB 연결 기능은 Adafruit_TinyUSB 라이브러리에 있다.
- 이 줄이 **있으면**: 스케치가 돌아가는 동안에도 PC에 포트가 보인다. `Serial.println()`을 쓸 수 있고, 다음 업로드 때 자동 리셋(1200-bps touch)이 되어 버튼을 누를 필요가 없다.
- 이 줄이 **없으면**: `Serial`을 쓰는 순간 `undefined reference to 'Serial'` 링크 오류가 난다. Serial을 안 쓰면 컴파일은 되지만, 보드가 USB 포트를 만들지 않아 다음 업로드 전에 RESET을 두 번 눌러 부트로더 모드로 만들어야 한다.
- 2026-12-04에 코어 1.0.2 + arduino-cli 1.5.1로 직접 컴파일해 확인했다.

## 7단계: 업로드 결과 읽기

| 로그에 보이는 말 | 뜻 |
| --- | --- |
| `Performing 1200-bps touch reset on serial port COMx` | 보드를 부트로더로 재시작시키는 중 (정상) |
| `Waiting for upload port...` / `Upload port found on COMy` | 부트로더 포트를 찾음. 번호가 바뀔 수 있다 (정상) |
| `Upgrading target on COMy with DFU package ...` | 펌웨어 전송 시작 |
| `Device programmed.` | 성공 |
| `Failed to upgrade target. Error is: ...` | 실패. 종료 코드가 0이어도 실패로 본다 |
| `No upload port found, using COMx as fallback` | 새 포트를 못 찾음. RESET 두 번 후 다시 |

## 8단계: 업로드가 안 될 때 복구

1. Arduino IDE의 시리얼 모니터가 열려 있으면 닫는다 (포트를 잡고 있으면 업로드 실패).
2. RESET 버튼을 빠르게 두 번 눌러 부트로더 모드로 만든다 (LED가 천천히 깜빡임).
3. Tools → Port에서 새로 생긴 포트를 다시 고른다. 예전 포트 번호를 그대로 쓰지 않는다.
4. 다시 업로드한다. 부트로더 포트가 이미 보이면 RESET을 또 누를 필요는 없다.
5. 그래도 안 되면 USB 케이블을 다시 꽂거나 다른 포트에 꽂는다.
6. 고급: 업로드 도구를 직접 실행할 수도 있다. 컴파일하면 빌드 폴더에 `<스케치>.ino.zip`(DFU 패키지)이 생긴다.

   ```text
   adafruit-nrfutil --verbose dfu serial -pkg <빌드폴더>/NU40_Basic_Test.ino.zip -p COM7 -b 115200 --singlebank
   ```

   adafruit-nrfutil 위치: Windows `%LOCALAPPDATA%\Arduino15\packages\nucode\hardware\nrf52\1.0.2\tools\adafruit-nrfutil\win32\adafruit-nrfutil.exe`, macOS `~/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos/adafruit-nrfutil`
7. 부트로더 모드조차 안 되면 강사에게 알린다. NU-DAP(SWD)로 부트로더를 다시 써야 한다.

자세한 오류별 해결은 `troubleshooting.md`를 본다.

## 9단계: macOS에서만 생기는 문제

- `fork/exec .../adafruit-nrfutil: permission denied` → 터미널에서 실행 권한 주기:

  ```bash
  chmod +x ~/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos/adafruit-nrfutil
  ```

  그다음 Arduino IDE를 완전히 껐다 켠다.
- `Python was configured to use ASCII as encoding` → pip로 adafruit-nrfutil을 설치하고 보드 패키지 안 파일을 링크로 바꾼다:

  ```bash
  python3 -m pip install --user adafruit-nrfutil
  cd ~/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos
  mv adafruit-nrfutil adafruit-nrfutil.old
  ln -s /Users/[사용자이름]/Library/Python/3.11/bin/adafruit-nrfutil adafruit-nrfutil
  ./adafruit-nrfutil version
  ```

  `[사용자이름]`은 macOS 계정 이름, `3.11`은 실제 Python 버전으로 바꾼다. `adafruit-nrfutil version 0.5.3.post16`처럼 나오면 성공.

## 명령줄(arduino-cli)로 하기

Arduino IDE 2.x 안에 arduino-cli가 들어 있다 (Windows: `C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe`). 따로 설치하려면 Windows `winget install ArduinoSA.CLI`, macOS `brew install arduino-cli`.

```bash
arduino-cli config add board_manager.additional_urls https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json
arduino-cli core update-index
arduino-cli core install nucode:nrf52
arduino-cli board list                      # NU40DK 포트 확인 (VID 0x239A)
arduino-cli compile -b nucode:nrf52:nu40dk NU40_Basic_Test
arduino-cli upload  -b nucode:nrf52:nu40dk -p COM7 NU40_Basic_Test
```

- Arduino IDE와 같은 설정을 쓰려면 `--config-file ~/.arduinoIDE/arduino-cli.yaml`을 붙인다.
- `arduino-cli config add`는 기존 URL을 지우지 않고 추가한다.

## 꼭 알아둘 것

- NU40DK의 입출력 핀은 **3.3V**다. 5V 신호를 바로 넣으면 안 된다 (5V tolerant 아님).
- 모터·릴레이·고출력 LED는 핀에 바로 연결하지 않는다. 드라이버 모듈을 쓴다.
- 외부 전원을 쓸 때는 GND를 서로 연결한다.
- LED(13~16)는 LOW = 켜짐. 버튼(11, 12, 24, 25)은 `INPUT_PULLUP`으로 쓰고 누르면 LOW.
- `A0`(핀 2, P0.02)는 보드 안에서 배터리 전압 측정용 분압 회로에 연결되어 있다. A0에는 센서를 연결하지 말고, 아날로그 센서는 A1~A7에 연결한다.
- 배터리 커넥터(1.25 mm 2핀)는 보드 V1/V2에 따라 극성이 다르다. 배터리를 꽂기 전에 +/− 표시를 반드시 확인한다. 전원 관련 자세한 내용은 `board/power.md`.
- 보드 핀 정보의 정답은 `board/pinmap.json`이다. 다른 보드(Uno 등)의 핀 번호를 그대로 쓰지 않는다.
