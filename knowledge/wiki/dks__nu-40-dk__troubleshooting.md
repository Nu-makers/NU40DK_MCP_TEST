---
title: "NU-40 DK 문제 해결 카드 9종 (WIKI 그림 옮김)"
source: https://nucode.gitbook.io/nuseries/dks/nu-40-dk#troubleshooting
transcribed: 2026-12-04
note: "WIKI의 Troubleshooting 그림 9장을 사람이 글로 옮긴 파일. sync-wiki.mjs가 갱신하지 않는다."
---
# NU-40 DK 문제 해결 카드 9종 (WIKI 그림 옮김)

> 원본: https://nucode.gitbook.io/nuseries/dks/nu-40-dk#troubleshooting (그림 9장, 영어). 옮긴 날: 2026-12-04.
> 그림 속 글을 그대로 옮기고, 괄호 안에 짧은 한국어 설명을 붙였다. 오류 메시지별 정리는 `knowledge/troubleshooting.md`에 있다.

## 1. The LED Is Not Lighting Up (부트로더 모드 LED가 천천히 깜빡이지 않음)

- Problem: The LED at the top of the board is not slowly pulsing.
- Solution: Quickly press the RESET button twice. The board should enter Bootloader Mode. Check that the LED at the top of the board is slowly pulsing.
- **Before uploading code, make sure the board is in Bootloader Mode and the LED is slowly pulsing.**
- (RESET 버튼을 빠르게 두 번 누르면 부트로더 모드가 된다. 보드 위쪽 LED가 천천히 숨쉬듯 깜빡이면 성공. 업로드 전에 이 상태인지 확인하라는 뜻이다.)

## 2. The Board Is Not Powering On (전원이 안 들어옴)

- Problem: None of the LEDs turn on, and the board does not respond when connected to your computer.
- Solution:
  - Disconnect and reconnect the USB-C cable.
  - Try a different USB cable.
  - Connect the board to another USB port.
  - Make sure you are using a USB cable that supports data transfer, not just charging.
  - Press the RESET button once.

## 3. The Board Does Not Appear in Arduino IDE (보드 목록에 NUBoards nRF52가 없음)

- Problem: You cannot find NUBoards nRF52 in the Arduino IDE. It does not appear in Boards Manager. It does not appear under Tools > Board.
- Solution: Check the NUCODE board package URL entered in Preferences for any spaces or typos. After entering the URL, completely close Arduino IDE and restart it.
- (그림에는 Boards Manager에서 `NUBoards nRF52 by NUCODE` 1.0.2, 보드 `NU40DK nRF52840`이 보인다.)

## 4. The Port Does Not Appear in the List (포트가 안 보임)

- Problem: No ports appear under Tools > Port. Arduino IDE displays `[not connected]` in the bottom-left corner.
- Solution:
  - Make sure you are using a USB cable that supports data transfer, not just charging.
  - Quickly press the RESET button on the board twice.

## 5. I Don't Know Which Port to Select (어느 포트인지 모름)

- Problem: Multiple ports appear in the port list, and you're not sure which one to select.
- Solution: Compare the port list when the NU-40 DK is connected to your computer with the list when it is disconnected. Select the port that disappears from the list when the NU-40 DK is disconnected.
- (그림 예: macOS에서 `/dev/cu.usbmodem11201`이 NU-40 DK. `/dev/cu.debug-console`, `/dev/cu.Bluetooth-Incoming-Port`는 보드가 아니다.)

## 6. Permission denied (macOS, adafruit-nrfutil 실행 권한)

- Problem: When you click the Upload button in Arduino IDE, the following error appears:
  `Compilation error: fork/exec /Users/[username]/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos/adafruit-nrfutil: permission denied`
- Solution: Open Terminal on your computer. Copy and paste the following command into Terminal, then press Enter.

  ```bash
  chmod +x ~/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos/adafruit-nrfutil
  ```

  Once the command has been executed, completely close Arduino IDE and restart it.
- (그림의 출력 창에는 `warning: "USE_TINYUSB" redefined` 경고도 함께 보인다. 이 경고는 무시해도 된다.)

## 7. ASCII Encoding Error (macOS, Python 인코딩 오류)

- Problem: When you click the Upload button in Arduino IDE, the following error appears:

  ```text
  RuntimeError: Click will abort further execution because Python was configured to use ASCII as encoding for the environment. Consult https://click.palletsprojects.com/unicode-support/ for mitigation steps.

  This system supports the C.UTF-8 locale which is recommended. You might be able to resolve your issue by exporting the following environment variables:

      export LC_ALL=C.UTF-8
      export LANG=C.UTF-8
  [79130] Failed to execute script __main__
  exit status 1

  Compilation error: exit status 1
  ```

- Solution (Terminal에서 한 줄씩 실행):

  ```bash
  python3 -m pip install --user adafruit-nrfutil
  cd ~/Library/Arduino15/packages/nucode/hardware/nrf52/1.0.2/tools/adafruit-nrfutil/macos
  mv adafruit-nrfutil adafruit-nrfutil.old
  ln -s /Users/[Username]/Library/Python/3.11/bin/adafruit-nrfutil adafruit-nrfutil
  ls -l adafruit-nrfutil
  ./adafruit-nrfutil version
  ```

  - Replace `[Username]` with your computer's username.
  - `ls -l` 결과가 `adafruit-nrfutil -> /Users/[Username]/Library/Python/3.11/bin/adafruit-nrfutil` 이면 정상.
  - `./adafruit-nrfutil version` 결과가 `adafruit-nrfutil version 0.5.3.post16` 이면 정상.
  - (Python이 3.11이 아니면 경로의 `3.11`을 실제 버전으로 바꾼다.)

## 8. Permission denied / Failed to upgrade target (포트 열기 실패)

- Problem: When you click the Upload button in Arduino IDE, the following error appears:

  ```text
  Failed to upgrade target. Error is: Serial port could not be opened on /dev/cu.usbmodem.... Reason: [Errno 2] could not open port /dev/cu.usbmodem...: [Errno 2] No such file or directory: '/dev/cu.usbmodem...'
  Traceback (most recent call last):
    File ".../site-packages/serial/serialposix.py", line 322, in open
      self.fd = os.open(self.portstr, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
  FileNotFoundError: [Errno 2] No such file or directory: '/dev/cu.usbmodem...'
  ```

- Solution: The port may not be connected properly. Make sure you are using a USB cable that supports data transfer, not just charging. Quickly press the RESET button on the board twice. When `[not connected]` disappears from the bottom-left corner of Arduino IDE, try uploading the code again.
- (그림의 빌드 결과: `Sketch uses 21348 bytes (2%) of program storage space. Maximum is 815104 bytes.`)

## 9. Upload Succeeded, but the Board Is Not Working (업로드는 됐는데 동작 안 함)

- Problem: Arduino IDE displays `Device programmed`, but the LED does not blink.
- Solution:
  - Press the RESET button once to restart the program.
  - Make sure you uploaded the correct example code.
  - Check that the correct board or port is selected.
  - Make sure the NU-40 DK is receiving power.
