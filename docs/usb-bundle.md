# USB 오프라인 설치 묶음 만들기

교실에서는 **현장 다운로드에 의존하지 않습니다.** 보드 패키지의 컴파일러 묶음이 커서 25명이 동시에 받으면 학교망이 막힙니다.
인터넷이 되는 강사 PC에서 USB 묶음을 한 번 만들고, 교실 PC는 USB로 설치합니다.

관련 문서: [강사 체크리스트](./instructor-checklist.md) · [README](../README.md)

## 완성된 폴더 모양

설치 스크립트는 **정확히 이 구조**를 기대합니다.

```text
NU40-USB\
  설치하기.cmd              (선택) 학생용 더블클릭 파일, 아래 참고
  NU40-MCP\                 저장소 전체 복사본 (server\node_modules, server\dist 포함 권장 → 현장 npm 불필요)
  offline\
    node\                   node-v<버전>-win-x64.zip + SHASUMS256.txt
    arduino-cli\            arduino-cli_<버전>_Windows_64bit.zip (+ <버전>-checksums.txt)
    arduino15\              package_index.json(.sig), package_nuduino_index.json, library_index.json(.sig)
      staging\packages\     *.zip / *.tar.bz2 / *.tar.gz
      staging\libraries\    라이브러리 zip (선택)
    nu40.mcpb               (선택) Claude Desktop 더블클릭 설치용
```

macOS용은 `node\`에 `node-v*-darwin-arm64.tar.gz`(또는 `darwin-x64`), `arduino-cli\`에 `*_macOS_ARM64.tar.gz`를 넣고, `arduino15\staging`은 **Mac에서 따로** 준비합니다. (컴파일러 묶음이 OS마다 다릅니다)

## 크기 예상

| 항목 | 대략 크기 |
| --- | --- |
| 컴파일러 gcc-arm-none-eabi | 약 150MB |
| ARM CMSIS | 약 117MB |
| NU40DK 보드 패키지 + 기타 도구 | 약 40MB |
| Node.js zip | 약 35MB |
| arduino-cli zip | 약 30MB 이하 |
| 저장소(node_modules 포함) | 약 20–40MB |
| **합계** | **약 350–500MB** (1GB 이상 USB 권장) |

---

## 1단계: 강사 PC 준비 (인터넷 필요)

1. 강사 PC에서 설치 스크립트를 평소처럼 한 번 실행합니다. 이때 보드 패키지 압축 파일이 `%LOCALAPPDATA%\Arduino15\staging\packages`에 쌓입니다.

   ```powershell
   irm https://raw.githubusercontent.com/Nu-makers/NU40DK_MCP_TEST/main/scripts/install.ps1 -OutFile "$env:TEMP\nu40-install.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\nu40-install.ps1"
   ```

2. 서버를 빌드해 둡니다. (USB에 `node_modules`와 `dist`를 넣으면 교실에서 npm이 필요 없습니다)

   ```powershell
   cd $env:LOCALAPPDATA\NU40-MCP\server
   npm ci
   npm run build
   ```

   (Node가 PATH에 없으면 먼저 `$env:Path = "$env:LOCALAPPDATA\Programs\nodejs;$env:Path"` — 이 창에서만 적용됩니다)

## 2단계: USB에 복사

아래에서 `E:`는 USB 드라이브 문자입니다. 내 PC에 맞게 바꾸세요.

```powershell
$usb = "E:\NU40-USB"
New-Item -ItemType Directory -Force "$usb\offline\node", "$usb\offline\arduino-cli", "$usb\offline\arduino15\staging\packages" | Out-Null
```

### 2-1. 저장소

```powershell
robocopy "$env:LOCALAPPDATA\NU40-MCP" "$usb\NU40-MCP" /E /XD .git /XF *.bak-*
```

### 2-2. Node.js (LTS)

```powershell
$v = (Invoke-RestMethod https://nodejs.org/dist/index.json | Where-Object { $_.lts } | Select-Object -First 1).version
Invoke-WebRequest "https://nodejs.org/dist/$v/node-$v-win-x64.zip" -OutFile "$usb\offline\node\node-$v-win-x64.zip"
Invoke-WebRequest "https://nodejs.org/dist/$v/SHASUMS256.txt"      -OutFile "$usb\offline\node\SHASUMS256.txt"
```

(브라우저로 받아도 됩니다: https://nodejs.org/dist/ 의 `latest-v<주버전>.x/` 폴더에서 `win-x64.zip`과 `SHASUMS256.txt`)

### 2-3. arduino-cli

```powershell
$tag = (Invoke-RestMethod https://api.github.com/repos/arduino/arduino-cli/releases/latest).tag_name
$ver = $tag.TrimStart('v')
Invoke-WebRequest "https://downloads.arduino.cc/arduino-cli/arduino-cli_${ver}_Windows_64bit.zip" -OutFile "$usb\offline\arduino-cli\arduino-cli_${ver}_Windows_64bit.zip"
Invoke-WebRequest "https://github.com/arduino/arduino-cli/releases/download/$tag/$ver-checksums.txt" -OutFile "$usb\offline\arduino-cli\$ver-checksums.txt"
```

(브라우저: https://github.com/arduino/arduino-cli/releases/latest)

> 교실 PC에 Arduino IDE 2.x가 이미 설치되어 있으면 IDE 안의 arduino-cli를 쓰므로 이 폴더는 없어도 됩니다.

### 2-4. 보드 패키지 (Arduino15)

```powershell
$a15 = "$env:LOCALAPPDATA\Arduino15"
$dst = "$usb\offline\arduino15"
Copy-Item "$a15\package_index.json*", "$a15\package_nuduino_index.json", "$a15\library_index.json*" $dst
Copy-Item "$a15\staging\packages\*" "$dst\staging\packages\"
if (Test-Path "$a15\staging\libraries") {
  New-Item -ItemType Directory -Force "$dst\staging\libraries" | Out-Null
  Copy-Item "$a15\staging\libraries\*" "$dst\staging\libraries\"
}
```

- Arduino IDE 설정에서 데이터 폴더를 바꿨다면 `%USERPROFILE%\.arduinoIDE\arduino-cli.yaml`의 `directories: data:` 경로를 쓰세요.
- `staging\packages`에 다른 보드(AVR 등) 파일이 있어도 괜찮습니다. 용량을 줄이려면 NU40DK에 필요한 것만 남깁니다:
  `NUduino_nRF52-*.zip`, `gcc-arm-none-eabi-*`, `ARM.CMSIS.*`, `nrfjprog-*`, `openocd-*`, `serial-discovery_*`, `mdns-discovery_*`, `serial-monitor_*`, `ctags-*`, `dfu-discovery_*`

### 2-5. (선택) Claude Desktop 번들

```powershell
cd $env:LOCALAPPDATA\NU40-MCP
node scripts\build-mcpb.mjs
Copy-Item dist\nu40.mcpb "$usb\offline\"
```

### 2-6. (선택) 학생용 더블클릭 파일

`NU40-USB\설치하기.cmd` 파일을 만들고 아래 두 줄을 넣습니다.

```bat
@echo off
call "%~dp0NU40-MCP\scripts\install.cmd" %*
```

## 무결성 확인

설치 스크립트는 Node zip을 `SHASUMS256.txt`, arduino-cli zip을 `checksums.txt`와 대조합니다. 값이 다르면 설치를 멈춥니다.
직접 확인하려면:

```powershell
Get-FileHash "$usb\offline\node\node-*-win-x64.zip" -Algorithm SHA256
Select-String -Path "$usb\offline\node\SHASUMS256.txt" -Pattern "win-x64.zip"
```

두 값이 같으면 정상입니다. 보드 패키지 압축 파일은 arduino-cli가 설치할 때 index의 체크섬으로 확인합니다.

---

## 3단계: 교실 PC에서 설치

USB를 꽂고 **`NU40-USB\NU40-MCP\scripts\install.cmd`를 더블클릭**합니다. (`설치하기.cmd`를 만들었다면 그것)
스크립트가 옆의 `offline` 폴더를 자동으로 찾습니다.

명령으로 실행하려면:

```powershell
powershell -ExecutionPolicy Bypass -File E:\NU40-USB\NU40-MCP\scripts\install.ps1 -Offline E:\NU40-USB\offline
```

- 저장소는 먼저 `%LOCALAPPDATA%\NU40-MCP`로 복사됩니다. AI 도구 설정이 USB를 가리키지 않으므로 **설치가 끝나면 USB를 뽑아도 됩니다.**
- 모든 AI 도구를 등록하려면 `-Clients all`을 붙입니다.
- 마지막에 ✅ 체크리스트가 모두 통과하면 완료입니다. 이 화면을 캡처해 두세요.

## 4단계: 리허설 (꼭 하기)

1. 깨끗한 PC(또는 새 Windows 사용자 계정)를 준비합니다. **관리자가 아닌 계정**이면 더 좋습니다.
2. **랜선을 뽑고 Wi-Fi를 끕니다.**
3. USB로 설치합니다. 시간을 잽니다. (목표: 10분 이내)
4. 보드를 꽂고 AI 도구에서 Blink를 업로드합니다. (AI 도구는 인터넷이 필요하므로 이 단계에서만 네트워크를 다시 켭니다)
5. 실패한 부분은 [강사 체크리스트](./instructor-checklist.md)의 오류 기록표에 적습니다.

---

## 문제 해결

| 증상 | 원인 | 해결 |
| --- | --- | --- |
| "이 시스템에서 스크립트를 실행할 수 없으므로…" | PowerShell 실행 정책 | `install.cmd`로 실행하거나 `powershell -ExecutionPolicy Bypass -File ...` 사용. 그룹 정책으로 막혀 있으면 담당 교사·전산 담당에게 문의 |
| "Windows의 PC 보호" 파란 창 (SmartScreen) | 인터넷에서 받은 파일 표시 | **추가 정보 → 실행**. 미리 해제하려면 `Get-ChildItem E:\NU40-USB -Recurse \| Unblock-File` |
| 백신이 파일을 삭제·차단 (V3, 알약 등) | arduino-cli, 컴파일러, nrfjprog, adafruit-nrfutil 오탐 | 담당 교사와 함께 `%LOCALAPPDATA%\Arduino15`, `%LOCALAPPDATA%\NU40-MCP`, `%LOCALAPPDATA%\Programs` 예외 등록 후 다시 설치 |
| 프로젝트 폴더가 `OneDrive\문서`에 생김 | 문서 폴더가 OneDrive로 옮겨진 PC | 정상입니다. 동기화 때문에 느리거나 파일 잠금 오류가 나면 `-ProjectsDir C:\NU40-Projects`로 다시 실행 |
| 사용자 이름이 한글(`C:\Users\홍길동`)이고 컴파일 오류 | 일부 도구가 한글 경로를 못 읽음 | 리허설에서 먼저 확인. 오류가 나면 `-ProjectsDir C:\NU40-Projects`처럼 영문 경로 사용, 그래도 안 되면 영문 이름 Windows 계정 사용 |
| 보드 패키지 설치가 인터넷 다운로드를 시도함 | `staging\packages`에 필요한 파일이 빠짐, 또는 index 파일 버전 불일치 | 강사 PC에서 2-4단계를 다시 복사 (index json과 staging을 **같은 시점**에 복사) |
| USB 드라이브 문자가 PC마다 다름 | — | `install.cmd` 더블클릭을 쓰면 위치를 자동으로 찾습니다 |
| PC 재부팅 후 설치가 사라짐 | PC 복원 프로그램 | 담당 교사에게 복원 해제 요청, 또는 수업 당일 아침 설치 |
