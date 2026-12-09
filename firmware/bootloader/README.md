# NU40DK 부트로더

> 이 문서는 강사·관리자용입니다. 학생은 보통 부트로더를 다시 쓸 필요가 없습니다.
> 이 문서의 명령은 작성 중 **실행하지 않았습니다.** 수업 전에 보드 1대로 먼저 확인하세요.
> 지식 베이스 버전: 2026.12.04

## 보드에 들어 있는 부트로더

| 항목 | 값 |
| --- | --- |
| 종류 | Adafruit nRF52 UF2 부트로더 기반 (USB 시리얼 DFU + UF2 드라이브) |
| 버전 문자열 | `UF2 Bootloader 0.9.2-29-g6a9a6a3-dirty` |
| 모델 / 보드 ID | `Model: NUCODE nRF52840 DK` / `Board-ID: NU40DK-v2` |
| SoftDevice | S140 6.1.1 (BLE 스택, hex에 포함) |
| USB ID | VID `0x239A`, 부트로더 PID `0x00DA`(실보드 확인 2026-12-04) 또는 `0x00AC`(코어 1.0.2 hex), 스케치 실행 중 PID `0x80AC` |
| DFU 드라이브 이름 | `NRF52BOOT` (안에 `INFO_UF2.TXT`, `CURRENT.UF2`) |
| 메모리 배치 | MBR `0x00000`, SoftDevice `0x01000`~, 부트로더 `0xF4000`~, UICR `BOOTLOADERADDR = 0xF4000` |
| 리셋 핀 | 부트로더가 P0.18을 nRESET으로 설정 (`CONFIG_GPIO_AS_PINRESET`) |
| NFC 핀 | 부트로더 기본 빌드 옵션이 P0.09/P0.10을 GPIO로 설정 (`CONFIG_NFCT_PINS_AS_GPIOS`) – **실보드 확인 완료(2026-12-09)**: UICR NFCPINS = GPIO 모드 (`knowledge/examples/board_selftest`) |

근거: 설치 코어의 hex 파일 문자열·UICR 레코드, `boards.txt`, Adafruit_nRF52_Bootloader 커밋 `6a9a6a3`의 Makefile.

## 파일 위치 (설치된 코어 안)

```text
%LOCALAPPDATA%\Arduino15\packages\nucode\hardware\nrf52\1.0.2\bootloader\NU40DK_nRF52840\
  NU40DK_nRF52840_bootloader-0.9.2_s140_6.1.1.hex   ← MBR + SoftDevice + 부트로더 + UICR (SWD로 쓰는 전체 이미지)
  NU40DK_nRF52840_bootloader-0.9.2_s140_6.1.1.zip   ← 시리얼 DFU용 패키지 (adafruit-nrfutil)
  update-NU40DK_nRF52840_bootloader-0.9.2_nosd.uf2  ← 부트로더만 바꾸는 UF2 (NRF52BOOT 드라이브에 복사)
```

- 이 파일들은 저장소에 복사하지 않습니다. 설치된 코어에서 바로 사용합니다.
- NUCODE WIKI는 부트로더 소스로 `github.com/chcbaram/Adafruit_nRF52_Bootloader`를 안내합니다. 이 저장소의 `baram_nu40_devkit` 보드는 PID `0x00B4`, 이름 `BARAM-NU40`이라 설치된 hex(`NU40DK-v2`, PID `0x00AC`)와 다릅니다. 설치 hex의 정확한 빌드 소스는 **확인 필요**입니다.

## DFU(부트로더) 모드로 들어가는 방법

| 방법 | 설명 |
| --- | --- |
| RESET 두 번 | RESET 버튼(S5)을 0.5초 안에 빠르게 두 번 누릅니다. 가장 확실한 방법입니다 |
| Arduino 업로드 | 업로드할 때 1200bps 터치로 자동 진입합니다(`use_1200bps_touch=true`) |
| 스케치가 없을 때 | 올바른 스케치가 없으면 부트로더에 머뭅니다 |
| 버튼 누른 채 리셋 | Adafruit 부트로더는 보통 BUTTON_1(이 보드에서는 S1, P0.11로 추정)을 누른 채 리셋하면 DFU에 들어갑니다. NUCODE 빌드 설정을 몰라 **확인 필요** |

DFU 모드가 되면:

- PC에 `NRF52BOOT` USB 드라이브가 나타납니다.
- 새 COM 포트(Windows) 또는 `/dev/cu.usbmodem*`(macOS)가 생깁니다. 포트 이름이 바뀔 수 있으니 다시 찾으세요.
- `INFO_UF2.TXT`를 열면 부트로더 버전과 `Board-ID: NU40DK-v2`를 확인할 수 있습니다.
- LED 표시 방식은 확인 필요입니다(LED가 LOW에서 켜지는 회로).

## 방법 1: USB만으로 부트로더 업데이트 (디버거 불필요)

부트로더가 살아 있을 때만 됩니다.

1. RESET을 두 번 눌러 `NRF52BOOT` 드라이브를 띄웁니다.
2. `update-NU40DK_nRF52840_bootloader-0.9.2_nosd.uf2` 파일을 드라이브에 복사합니다.
3. 복사가 끝나면 보드가 스스로 다시 시작합니다. 드라이브가 다시 나타날 때까지 USB를 빼지 마세요.

## 방법 2: J-Link로 전체 다시 쓰기

부트로더가 망가졌거나 새 보드일 때 씁니다. **칩 전체가 지워집니다**(스케치 포함).

준비:

- J-Link 소프트웨어: `C:\Program Files\SEGGER\JLink_V982\` (이 PC에 설치됨)
- nrfjprog: 코어에 포함된 `%LOCALAPPDATA%\Arduino15\packages\nucode\tools\nrfjprog\9.4.0\nrfjprog.exe` (오래된 버전이라 동작이 안 되면 Nordic nRF Command Line Tools 또는 nRF Util 최신판 사용)
- 연결: J-Link → 보드 J4(Cortex 10핀) 또는 P3(SWD 5핀: 3V3, SWDIO, GND, SWCLK, RST). 보드는 USB로 전원 공급.

nrfjprog 명령 (PowerShell, 한 줄씩):

```powershell
$HEX = "$env:LOCALAPPDATA\Arduino15\packages\nucode\hardware\nrf52\1.0.2\bootloader\NU40DK_nRF52840\NU40DK_nRF52840_bootloader-0.9.2_s140_6.1.1.hex"
$NRFJPROG = "$env:LOCALAPPDATA\Arduino15\packages\nucode\tools\nrfjprog\9.4.0\nrfjprog.exe"
& $NRFJPROG -f nrf52 --program $HEX --chiperase --verify
& $NRFJPROG -f nrf52 --reset
```

연결이 거부되면(칩 보호 APPROTECT 상태) 아래 명령으로 보호를 풀고 다시 씁니다. 이 명령도 **전체를 지웁니다.**

```powershell
& $NRFJPROG -f nrf52 --recover
```

J-Link Commander로 쓰는 방법 (nrfjprog가 안 될 때):

`flash_bootloader.jlink` 파일을 만들고 아래 내용을 넣습니다. 경로는 실제 hex 경로로 바꾸세요.

```text
erase
loadfile "C:\Users\<사용자>\AppData\Local\Arduino15\packages\nucode\hardware\nrf52\1.0.2\bootloader\NU40DK_nRF52840\NU40DK_nRF52840_bootloader-0.9.2_s140_6.1.1.hex"
r
g
exit
```

```powershell
& "C:\Program Files\SEGGER\JLink_V982\JLink.exe" -device NRF52840_XXAA -if SWD -speed 4000 -autoconnect 1 -CommandFile flash_bootloader.jlink
```

## 방법 3: NU-DAP으로 다시 쓰기

NU-DAP은 DAPLink(CMSIS-DAP) 방식 디버거입니다.

연결:

1. NU-DAP 10핀 SWD 케이블을 보드 J4에 꽂습니다(1번 핀 방향 확인).
2. 보드 전원: NU-DAP 점퍼 캡을 끼우면 NU-DAP이 3.3 V를 공급합니다. 보드에 USB를 따로 꽂는다면 점퍼 캡을 빼세요.
3. NU-DAP 드라이브의 `DETAILS.TXT`에 `Target Detect: nRF52840`, `Target Voltage: Present`가 보이는지 확인합니다.

쓰기 (OpenOCD, Arduino에 설치된 것 사용):

```powershell
$OCD  = "$env:LOCALAPPDATA\Arduino15\packages\arduino\tools\openocd\0.11.0-arduino2"
$CORE = "$env:LOCALAPPDATA\Arduino15\packages\nucode\hardware\nrf52\1.0.2"
$HEX  = "$CORE/bootloader/NU40DK_nRF52840/NU40DK_nRF52840_bootloader-0.9.2_s140_6.1.1.hex" -replace '\\','/'
& "$OCD\bin\openocd.exe" -s "$OCD\share\openocd\scripts" -f "$CORE\scripts\openocd\daplink_nrf52.cfg" `
  -c "init; halt; nrf5 mass_erase; program {$HEX} verify; reset run; shutdown"
```

- `daplink_nrf52.cfg`는 코어에 들어 있는 설정 파일입니다(cmsis-dap + SWD + nrf52).
- hex에는 UICR(부트로더 주소) 데이터가 들어 있어 반드시 함께 써야 합니다. OpenOCD 0.11의 nrf52 설정은 UICR을 쓸 수 있는 것으로 알려져 있지만 **확인 필요**입니다.
- NU-DAP 드라이브에 hex를 끌어다 놓는 방식은 UICR이 써지지 않거나 전체 삭제가 되지 않을 수 있어 **권장하지 않습니다**(확인 필요).

## 다시 쓴 뒤 확인

1. USB를 다시 꽂으면 스케치가 없으므로 `NRF52BOOT` 드라이브가 나타나야 합니다.
2. `INFO_UF2.TXT`에서 `Board-ID: NU40DK-v2`를 확인합니다.
3. Arduino IDE 또는 arduino-cli로 Blink 예제를 올립니다(FQBN `nucode:nrf52:nu40dk`).
4. 업로드 로그에 `Device programmed` 같은 성공 메시지가 있는지 확인합니다.

## Arduino IDE의 "부트로더 굽기"

- `programmers.txt`에는 J-Link(nrfjprog) 프로그래머가 정의되어 있습니다.
- 하지만 `platform.txt`의 부트로더 경로가 `{variant}_bootloader-0.9.1_s140_6.1.1`로 되어 있어 실제 파일(`NU40DK_nRF52840_bootloader-0.9.2_...`)과 이름이 다릅니다.
- 그래서 IDE 메뉴로는 파일을 찾지 못할 가능성이 큽니다(미실행). 위의 명령을 쓰세요.

## 주의

- SWD로 쓰면 스케치와 저장된 데이터가 모두 지워집니다.
- 쓰는 중에 케이블이나 전원을 빼지 마세요.
- 다른 보드용 부트로더를 쓰면 핀·USB ID가 달라져 업로드가 안 될 수 있습니다.
- 교육용 보드 전체에 쓰기 전에 1대로 끝까지 확인하세요.
