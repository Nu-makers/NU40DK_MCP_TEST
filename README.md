# NU40 MCP — NU40DK 코딩 도우미

NU40 MCP는 **NUCODE NU40DK(Nordic nRF52840) 보드**로 처음 코딩하는 사람을 위한 로컬 MCP 서버입니다.
내 PC에 설치하면 Claude·Cursor·VS Code 같은 AI 도구가 NU40DK의 핀맵·전원·센서 정보를 **추측하지 않고 정확히 읽고**,
Arduino 코드를 내 프로젝트 폴더에 저장한 뒤 **컴파일 → 업로드 → 시리얼 확인**까지 함께 해 줍니다.
보드 정보와 안전 검사(금지 핀, 3.3V, 중복 사용)는 서버가 책임지고, 인터넷이 없어도 핵심 기능은 동작합니다.

AI에게 이렇게 말할 수 있어요.

- "NU40DK 처음이야. LED 깜빡이는 것부터 해 보자"
- "온습도 센서 DHT11을 붙이고 싶어. 몇 번 핀에 꽂아? 배선도도 보여줘"
- "I2C 쓸 수 있는 핀 알려줘" / "13번 핀은 뭐야?"
- "컴파일 오류 났어. 쉬운 말로 설명하고 고쳐줘"
- "스마트폰으로 온도를 보고 싶어 (BLE)"

> **연령 안내**: Claude 개인(소비자) 계정은 **만 18세 이상**만 쓸 수 있습니다([약관](https://www.anthropic.com/legal/consumer-terms)).
> 만 18세 미만 수업에서는 학교 계정 등 학생이 쓸 수 있는 AI 도구를 먼저 정하세요. 다른 도구도 각자의 연령·요금 정책을 확인해야 합니다.

---

## 목차

1. [5분 설치](#5분-설치)
2. [AI 도구 연결](#ai-도구-연결)
3. [첫 걸음](#첫-걸음)
4. [기능 목록 (도구·리소스·프롬프트)](#기능-목록)
5. [확장하기](#확장하기)
6. [환경변수](#환경변수)
7. [문제 해결](#문제-해결)
8. [개발자용](#개발자용)
9. [라이선스](#라이선스)

문서: [학생 가이드](docs/student-guide.md) · [강사 체크리스트](docs/instructor-checklist.md) · [AI 도구 연결 자세히](docs/client-setup.md) · [USB 오프라인 묶음](docs/usb-bundle.md) · [구조와 확장](docs/ARCHITECTURE.md)

---

## 5분 설치

설치 스크립트가 아래 일을 **관리자 권한 없이** 한 번에 합니다. 여러 번 실행해도 안전합니다.

1. Node.js 20 이상 찾기 → 없으면 공식 LTS를 받아 `%LOCALAPPDATA%\Programs\nodejs`에 설치 (SHA256 확인, PATH는 바꾸지 않음)
2. arduino-cli 찾기 (Arduino IDE 2.x 내장본 우선) → 없으면 공식 파일을 `%LOCALAPPDATA%\Programs\arduino-cli`에 설치
3. 누코드 보드 주소 등록 + 보드 패키지 `nucode:nrf52` 설치 (Arduino IDE와 같은 Arduino15 폴더 사용)
4. MCP 서버 설치·빌드 (`server/`)
5. 학생 프로젝트 폴더 `문서\NU40-Projects` 만들기 (Arduino IDE에서 그대로 열림)
6. PC에 있는 AI 도구를 찾아 `nu40` 서버 등록 (설정 파일은 먼저 백업)
7. 연결 점검 후 ✅ 체크리스트 출력

### Windows — 한 줄 설치 (인터넷 필요)

**시작 메뉴 → PowerShell** 을 열고 아래 한 줄을 붙여 넣으세요. 저장소를 `%LOCALAPPDATA%\NU40-MCP`에 받아 설치합니다.

```powershell
irm https://raw.githubusercontent.com/Nu-makers/NU40DK_MCP_TEST/main/scripts/install.ps1 -OutFile "$env:TEMP\nu40-install.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\nu40-install.ps1"
```

### Windows — 저장소를 받아서 설치

1. GitHub에서 **Code → Download ZIP** 으로 받아 압축을 풉니다 (또는 `git clone`).
2. `scripts\install.cmd` 를 **더블클릭**합니다.
   PowerShell에서 직접 실행해도 됩니다.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

| 옵션 | 뜻 |
| --- | --- |
| `-Clients all` | 지원하는 AI 도구 전부 등록 (`auto` = 설치된 것만, 또는 `claude-desktop,claude-code,cursor,vscode,codex,gemini`) |
| `-Offline E:\NU40-USB\offline` | 인터넷 없이 USB 묶음으로 설치 ([만드는 법](docs/usb-bundle.md)) |
| `-ProjectsDir D:\NU40-Projects` | 프로젝트 폴더 바꾸기 |
| `-DryRun` | 아무것도 바꾸지 않고 할 일만 보기 |
| `-SkipCore` / `-NoSmoke` | 보드 패키지 설치 / 마지막 점검 건너뛰기 |

### macOS / Linux

```bash
curl -fsSL https://raw.githubusercontent.com/Nu-makers/NU40DK_MCP_TEST/main/scripts/install.sh | bash
# 또는 저장소 안에서
bash scripts/install.sh            # 옵션: --clients=all --offline=<폴더> --dry-run
```

macOS는 저장소를 `~/NU40-MCP`, Node·arduino-cli를 `~/.local/nu40/`에 둡니다.
Linux는 시리얼 포트 권한(`dialout` 그룹)과 `adafruit-nrfutil`이 필요하며, 스크립트가 방법을 알려 줍니다.

### 수동 설치 (직접 하고 싶을 때)

1. [Node.js](https://nodejs.org) 20 이상, [Arduino IDE 2.x](https://www.arduino.cc/en/software) (arduino-cli 포함)를 설치합니다.
2. Arduino IDE **파일 → 기본 설정 → 추가 보드 관리자 URL**에 아래 주소를 추가하고, 보드 관리자에서 **NUBoards nRF52**(`nucode:nrf52`)를 설치합니다.
   ```text
   https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json
   ```
3. 서버를 빌드합니다.
   ```bash
   cd server
   npm ci
   npm run build
   node test/smoke-client.mjs      # 연결 점검
   ```
4. AI 도구를 등록합니다: `node scripts/register-clients.mjs` (또는 아래 [AI 도구 연결](#ai-도구-연결)의 설정을 직접 붙여 넣기)

### 교실(여러 PC)에서

- 수업 전날 전 PC에 설치하고 점검 화면을 캡처하세요 → [강사 체크리스트](docs/instructor-checklist.md)
- 학교망에서 25대가 동시에 보드 패키지(약 300MB)를 받으면 막힙니다. **USB 오프라인 묶음**을 쓰세요 → [USB 묶음 만들기](docs/usb-bundle.md)

---

## AI 도구 연결

설치 스크립트가 자동으로 등록합니다. 직접 하려면 아래 설정을 복사하세요. 자세한 화면 안내는 [docs/client-setup.md](docs/client-setup.md)에 있습니다.

- 학생 PC는 `node`가 PATH에 없는 경우가 많아서 **node.exe 전체 경로**를 씁니다.
- `<사용자>` 부분은 내 PC 값으로 바꾸세요. **내 PC 경로로 채워진 설정**은 이 명령으로 볼 수 있습니다.
  ```powershell
  node scripts\register-clients.mjs --show
  ```
- 설정을 바꾼 뒤에는 AI 도구를 **완전히 종료했다가 다시 켜야** 합니다.

<details open>
<summary><b>Claude Desktop</b></summary>

**방법 A — 더블클릭 (.mcpb 번들)**: `dist/nu40.mcpb` 파일을 더블클릭 → **설치**. (만들기: `node scripts/build-mcpb.mjs`)
번들에는 Node가 필요 없지만, arduino-cli와 보드 패키지는 따로 준비해야 합니다 (설치 스크립트 또는 Arduino IDE).

**방법 B — 설정 파일**: Claude Desktop **설정 → 개발자 → 설정 편집** 으로 `claude_desktop_config.json`을 열어 추가합니다.
(Windows: `%APPDATA%\Claude\`, Microsoft Store판: `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\`, macOS: `~/Library/Application Support/Claude/`)

```json
{
  "mcpServers": {
    "nu40": {
      "command": "C:\\Users\\<사용자>\\AppData\\Local\\Programs\\nodejs\\node.exe",
      "args": ["C:\\Users\\<사용자>\\AppData\\Local\\NU40-MCP\\server\\dist\\index.js"]
    }
  }
}
```
</details>

<details>
<summary><b>Claude Code</b> (터미널)</summary>

```powershell
claude mcp add --scope user nu40 -- "C:\Users\<사용자>\AppData\Local\Programs\nodejs\node.exe" "C:\Users\<사용자>\AppData\Local\NU40-MCP\server\dist\index.js"
```

```bash
# macOS / Linux
claude mcp add --scope user nu40 -- "$(command -v node)" "$HOME/NU40-MCP/server/dist/index.js"
```

확인: `claude mcp list` → `nu40 ... ✓ Connected`
</details>

<details>
<summary><b>Cursor</b> — <code>~/.cursor/mcp.json</code> (모든 프로젝트) 또는 프로젝트의 <code>.cursor/mcp.json</code></summary>

```json
{
  "mcpServers": {
    "nu40": {
      "command": "C:\\Users\\<사용자>\\AppData\\Local\\Programs\\nodejs\\node.exe",
      "args": ["C:\\Users\\<사용자>\\AppData\\Local\\NU40-MCP\\server\\dist\\index.js"]
    }
  }
}
```

확인: **Settings → MCP** 에서 `nu40`이 초록색인지 봅니다.
</details>

<details>
<summary><b>VS Code + GitHub Copilot</b> — 사용자 <code>mcp.json</code> 또는 프로젝트의 <code>.vscode/mcp.json</code></summary>

명령 팔레트(`Ctrl+Shift+P`) → **MCP: Open User Configuration** (Windows 파일 위치: `%APPDATA%\Code\User\mcp.json`).
VS Code는 `mcpServers`가 아니라 **`servers`** 와 **`"type": "stdio"`** 를 씁니다.

```json
{
  "servers": {
    "nu40": {
      "type": "stdio",
      "command": "C:\\Users\\<사용자>\\AppData\\Local\\Programs\\nodejs\\node.exe",
      "args": ["C:\\Users\\<사용자>\\AppData\\Local\\NU40-MCP\\server\\dist\\index.js"]
    }
  }
}
```

Copilot 채팅을 **에이전트(Agent) 모드**로 바꾸고, 도구 버튼에서 `nu40` 도구가 켜져 있는지 확인합니다.
</details>

<details>
<summary><b>Codex CLI</b> — <code>~/.codex/config.toml</code></summary>

```toml
[mcp_servers.nu40]
command = 'C:\Users\<사용자>\AppData\Local\Programs\nodejs\node.exe'
args = ['C:\Users\<사용자>\AppData\Local\NU40-MCP\server\dist\index.js']
```

작은따옴표 문자열은 역슬래시를 그대로 씁니다. 확인: `codex mcp list`
</details>

<details>
<summary><b>Gemini CLI</b> — <code>~/.gemini/settings.json</code></summary>

```json
{
  "mcpServers": {
    "nu40": {
      "command": "C:\\Users\\<사용자>\\AppData\\Local\\Programs\\nodejs\\node.exe",
      "args": ["C:\\Users\\<사용자>\\AppData\\Local\\NU40-MCP\\server\\dist\\index.js"]
    }
  }
}
```

확인: Gemini CLI에서 `/mcp`
</details>

등록 해제: `node scripts/register-clients.mjs --uninstall --clients=all` (고치기 전 파일은 `*.bak-날짜시간`으로 남습니다)

---

## 첫 걸음

1. 보드를 USB-C로 연결합니다.
2. AI 도구에서 **"NU40 doctor 실행해줘"** 라고 말합니다. 모든 줄이 ✅면 준비 완료입니다.
3. 프롬프트(시작 메뉴) **`nu40-start`** 를 고르거나 이렇게 말해 보세요.

| 해 볼 말 | 일어나는 일 |
| --- | --- |
| "보드에 있는 LED를 1초마다 깜빡이게 해줘" | 스케치 만들기 → 핀 확인 → 컴파일 → (확인 후) 업로드 |
| "핀맵 그림 보여줘" | 핀 배치 그림 (`nu40-pinout`) |
| "조도 센서로 어두우면 LED 켜기 만들고 싶어" | 센서 추천 → 배선도 → 코드 (`nu40-sensor`) |
| "이 센서 핀이 VCC, GND, SDA, SCL이야. 뭐야?" | 목록에 없는 센서 연결 (`nu40-new-sensor`) |
| "시리얼에 뭐라고 나오는지 읽어줘" | 시리얼 출력 몇 초 읽기 |
| "오류 났어" + 오류 메시지 붙여넣기 | 원인 설명과 수정 (`nu40-debug`) |

AI가 만든 코드는 `문서\NU40-Projects\<스케치 이름>\` 에 저장되어 **Arduino IDE에서 그대로 열립니다.**
마지막에는 "코드 핵심 3줄"을 내 말로 설명해 보세요 → [학생 가이드](docs/student-guide.md)

---

## 기능 목록

MCP의 세 가지 구성 요소를 모두 씁니다. **도구(Tools)** 는 AI가 실행하는 동작, **리소스(Resources)** 는 AI가 읽는 보드 지식, **프롬프트(Prompts)** 는 사람이 고르는 시작 메뉴입니다.

### 도구 (Tools)

| 역할 | 도구 | 하는 일 |
| --- | --- | --- |
| ① 개발환경 | `doctor` | 수업 준비 점검: Node, arduino-cli, 보드 패키지, 포트, 프로젝트 폴더 |
| | `list_boards` | 연결된 NU40DK와 포트 찾기 (부트로더 모드 여부 포함) |
| | `setup_environment` ⚠️ | 보드 주소 등록, 보드 패키지·검증 라이브러리 설치 |
| ② 보드 지식 | `board_info` | 보드 소개·전원·온보드 LED/버튼 요약 |
| | `get_pin_info` | 핀 하나의 번호·위치·기능·제한과 코드 예시 |
| | `find_pins` | "아날로그 핀 2개", "I2C 핀"처럼 용도에 맞는 핀 추천 |
| | `search_docs` / `read_doc` | NUCODE 위키·매뉴얼·데이터시트 검색과 읽기 |
| | `troubleshoot` | 오류 메시지·증상으로 원인과 해결법 찾기 |
| ② 코드·빌드 | `create_sketch` / `write_sketch` / `read_sketch` / `list_sketches` | 프로젝트 폴더 안에서만 스케치 만들기·저장·읽기·목록 |
| | `list_examples` / `open_example` | 누코드 검증 예제 보기·내 폴더로 복사 |
| | `check_wiring` | 코드의 핀 사용을 핀맵과 대조 (금지 핀, 중복, Uno 습관, 전압) |
| | `compile` | 컴파일, 오류는 줄 번호·원인·힌트로 짧게 |
| | `upload` ⚠️ | 배선 검사 통과 시에만 업로드 (기존 프로그램을 바꿈) |
| | `serial_read` / `serial_write` | 시리얼 출력 읽기 / 보내기 |
| | `install_library` ⚠️ | 허용 목록(`nu40://libraries`) 안의 라이브러리만 설치 |
| ② 센서 | `find_sensor` | 이름·모델명·키트 번호로 센서 찾기 |
| | `sensor_guide` | 배선 표·전압 점검·라이브러리·코드 뼈대를 한 번에 |
| | `i2c_lookup` | I2C 주소(예: 0x3C)로 장치 후보 찾기 |
| ② 그림 | `render_pinout` / `render_wiring` | 핀맵 그림 / 센서 배선도 — 둘 다 **NUCODE 공식 보드 그림**에 코드 번호·꽂을 위치를 표시한 그림을 함께 보여 줌 |
| ③ 연동 | `get_connection_guide` | 스마트폰 앱·PC·웹·다른 보드와 연결하는 방법 (BLE, 시리얼) |

⚠️ 표시는 PC나 보드를 바꾸는 도구라서 AI 도구가 실행 전에 사용자 확인을 받습니다. 임의 셸 명령 도구는 없고, 파일 쓰기는 프로젝트 폴더 안으로 제한됩니다.

### 리소스 (Resources)

| URI | 내용 |
| --- | --- |
| `nu40://board/overview` | 칩, 메모리, 무선, 전원, 크기 — 모든 대화의 시작점 |
| `nu40://board/pinmap` · `nu40://board/pinmap.json` | 핀맵 (표 / JSON) — 정답 데이터 |
| `nu40://board/power` | 전원·배터리·3.3V 출력 한계 |
| `nu40://board/datasheet/{section}` | nRF52840 데이터시트 섹션별 요약 |
| `nu40://sensors` · `nu40://sensors/{id}` | 센서 도감 목록 / 센서별 배선·라이브러리·주의사항 |
| `nu40://examples/{name}` | 누코드 검증 예제 스케치 |
| `nu40://libraries` | 검증된 라이브러리와 버전 (설치 허용 목록) |
| `nu40://troubleshooting` | 자주 나는 오류와 해결법 |
| `nu40://setup/guide` | 설치 안내 |
| `nu40://connect/{topic}` | 외부 연동 안내 (ble, serial, i2c-spi …) |
| `nu40://wiki/{page}` | NUCODE WIKI 스냅샷 |
| `nu40://docs/{path}` | `knowledge/` 아래 모든 문서 |

### 프롬프트 (Prompts)

| 프롬프트 | 입력 | 용도 |
| --- | --- | --- |
| `nu40-start` | — | 보드 소개와 첫 Blink 업로드 |
| `nu40-sensor` | 만들고 싶은 것 | 센서 선택 → 핀 → 배선도 → 코드 → 업로드 |
| `nu40-new-sensor` | 센서 이름, 모듈 핀 | 목록에 없는 센서·모듈을 안전하게 연결 |
| `nu40-debug` | 오류 메시지 | 컴파일·업로드 오류를 쉽게 설명하고 고치기 |
| `nu40-ble` | 목표 | 스마트폰과 BLE로 데이터 주고받기 |
| `nu40-pinout` | — | 핀 배치 그림과 써도 되는 핀 |

---

## 확장하기

지식을 늘릴 때 **서버 코드를 고칠 필요가 없습니다.** 구조와 규칙은 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)를 보세요.

| 하고 싶은 것 | 방법 |
| --- | --- |
| 센서 추가 | `knowledge/sensors/catalog/<id>.json` 파일 하나 추가 (형식: `server/src/core/types.ts`의 `SensorEntry`) |
| 예제 추가 | `knowledge/examples/<이름>/<이름>.ino` + `meta.json` → `node scripts/compile-examples.mjs <이름>` 으로 확인 |
| 문서 추가 | `knowledge/` 아래 아무 `.md` → `search_docs`와 `nu40://docs/...`에 자동 포함 |
| 내 PC에서만 쓰는 센서·예제 | `문서\NU40-Projects\.nu40\knowledge\` 에 같은 구조로 두기 |
| 다른 지식 폴더 붙이기 | 환경변수 `NU40_EXTRA_KNOWLEDGE` |
| 새 도구 | `server/src/tools/<그룹>/` 에 register 함수 → `server/src/index.ts`의 `GROUPS`에 추가 |

센서 JSON 예시 (필드 설명은 `SensorEntry` 참고):

```json
{
  "id": "light-sensor",
  "name": "조도 센서",
  "aliases": ["photoresistor", "KY-018", "빛 센서"],
  "category": "light",
  "interface": ["analog"],
  "supply": { "min_v": 3.3, "max_v": 5, "recommended": "3V3" },
  "works_at_3v3": "yes",
  "needs_level_shift": false,
  "module_pins": [
    { "name": "S", "role": "analog" },
    { "name": "+", "role": "vcc" },
    { "name": "-", "role": "gnd" }
  ],
  "default_wiring": [
    { "module_pin": "S", "board": 3 },
    { "module_pin": "+", "board": "3V3" },
    { "module_pin": "-", "board": "GND" }
  ],
  "library": null,
  "cautions": ["VCC는 반드시 3V3에 연결 (ADC 입력은 3.3V를 넘으면 안 됨)"],
  "beginner_tip": "밝을수록 값이 작아지는지 커지는지 먼저 시리얼로 확인해 보세요.",
  "verified": { "compile": false, "hardware": false }
}
```

> `"board": 3`은 Arduino 핀 3번 = **A1 (P0.03)** 입니다. 핀을 고를 때는 `nu40://board/pinmap` 또는 `find_pins`로 확인하세요 (A0(2번)는 보드 안에서 배터리 전압 측정에 쓰이므로 센서에 쓰지 않습니다).

---

## 환경변수

AI 도구 설정의 `env`에 넣거나 (예: `"env": { "NU40_PROJECTS_DIR": "D:\\NU40-Projects" }`) 시스템 환경변수로 지정합니다. 보통은 필요 없습니다.

| 이름 | 기본값 | 뜻 |
| --- | --- | --- |
| `NU40_PROJECTS_DIR` | `문서\NU40-Projects` (Arduino IDE 스케치북의 상위 폴더 기준, OneDrive 문서 폴더 대응) | 학생 스케치 폴더. 파일 쓰기는 이 안으로 제한 |
| `NU40_ARDUINO_CLI` | 자동 (PATH → Arduino IDE 2.x 내장본) | arduino-cli 실행 파일 경로 |
| `NU40_ARDUINO_CONFIG` | `~/.arduinoIDE/arduino-cli.yaml` (있으면) | arduino-cli 설정 파일 (IDE와 Arduino15 공유) |
| `NU40_KNOWLEDGE_DIR` | 저장소의 `knowledge/` | 지식 베이스 폴더 |
| `NU40_EXTRA_KNOWLEDGE` | — | 추가 지식 폴더 (여러 개는 Windows `;`, macOS/Linux `:`) |
| `NU40_FQBN` | `nucode:nrf52:nu40dk` | 보드 설정(FQBN) |
| `NU40_NO_BROWSER` | — | `1`이면 그림을 브라우저로 자동으로 열지 않음 (테스트·원격용) |

---

## 문제 해결

| 증상 | 해결 |
| --- | --- |
| AI 도구에 `nu40`이 안 보여요 | AI 도구를 **완전히 종료**(트레이 아이콘까지) 후 다시 켜기. 그래도 없으면 `node scripts\register-clients.mjs --dry-run` 으로 설정 위치 확인 |
| 서버가 시작되지 않아요 | `node server\test\smoke-client.mjs` 실행 → 메시지 확인. `server\dist\index.js`가 없으면 `cd server && npm run build` |
| `node`를 찾을 수 없어요 | 정상입니다. 설정에는 `node.exe` 전체 경로를 씁니다 (`--show`로 확인) |
| 스크립트 실행이 막혀요 (실행 정책) | `powershell -ExecutionPolicy Bypass -File ...` 형태로 실행하거나 `scripts\install.cmd` 더블클릭 |
| doctor에서 보드 패키지 ❌ | 설치 스크립트를 다시 실행하거나 AI에게 "개발 환경 설치해줘" (`setup_environment`) |
| 업로드할 때 포트 사용 중 | **Arduino IDE 시리얼 모니터를 닫기**. 포트는 한 프로그램만 쓸 수 있습니다 |
| 보드가 안 잡혀요 | 데이터용 USB-C 케이블인지 확인 → 다른 포트에 꽂기 → 리셋 버튼 두 번(부트로더 모드) |
| 학교망이라 다운로드가 안 돼요 | [USB 오프라인 묶음](docs/usb-bundle.md)으로 설치 |

더 많은 사례는 AI에게 "troubleshoot" 하거나 `knowledge/troubleshooting.md`를 보세요.

---

## 개발자용

```bash
cd server
npm ci
npm run build          # TypeScript → dist/
npm test               # 빌드 + 단위 테스트 (node --test)
node test/smoke-client.mjs        # 실제 MCP 클라이언트로 연결 점검 (업로드 안 함)

node scripts/compile-examples.mjs [이름...] [--install-libs]   # 예제 일괄 컴파일 표
node scripts/build-mcpb.mjs                                    # dist/nu40.mcpb (Claude Desktop 번들)
node scripts/register-clients.mjs --dry-run --clients=all      # 바뀔 설정만 보기
node scripts/register-clients.mjs --home=<임시폴더> --clients=all   # 가짜 홈 폴더로 테스트
```

- CI(`.github/workflows/ci.yml`): 서버 빌드·테스트, 연결 점검, 설정 스크립트 테스트, `.mcpb` 빌드, 보드 패키지 설치 후 예제 일괄 컴파일
- 서버는 stdio 전용입니다. stdout은 MCP 프로토콜만, 로그는 stderr로 씁니다.

```text
NU40DK/
├─ server/        MCP 서버 (TypeScript, @modelcontextprotocol/sdk)
├─ knowledge/     지식 베이스 원본 (핀맵, 센서, 예제, 연동, 위키 스냅샷)
├─ scripts/       install.ps1 / install.sh / register-clients.mjs / build-mcpb.mjs / compile-examples.mjs
├─ mcpb/          Claude Desktop 번들 manifest
├─ firmware/      NU40DK 부트로더 안내 (강사용, hex 파일은 설치된 코어 안에 있음)
└─ docs/          학생 가이드, 강사 체크리스트, AI 도구 연결, USB 묶음, 구조
```

---

## 라이선스

- 소스 코드: [MIT](LICENSE) © NUCODE
- `knowledge/` 중 NUCODE WIKI(<https://nucode.gitbook.io/nuseries>)에서 가져온 문서와 NU40DK 자료는 © NUCODE 입니다. 다른 곳에 다시 쓰려면 NUCODE에 문의하세요.
- 데이터시트 발췌·요약(Nordic nRF52840, 센서 모듈 등)의 권리는 각 제조사에 있습니다.
- 설치 스크립트가 받는 Node.js, arduino-cli, 보드 패키지, Arduino 라이브러리는 각자의 라이선스를 따릅니다.
