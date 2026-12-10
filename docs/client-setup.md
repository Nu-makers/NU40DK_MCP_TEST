# AI 도구 연결 방법 (자세히)

NU40 MCP 서버는 하나지만, AI 도구마다 설정 파일 위치와 형식이 조금씩 다릅니다.
**설치 스크립트가 아래 설정을 자동으로 해 줍니다.** 이 문서는 자동 등록이 안 됐거나, 직접 확인·수정하고 싶을 때 봅니다.

> 연령 안내: Claude 개인(소비자) 계정은 **만 18세 이상**만 사용할 수 있습니다. Cursor, GitHub Copilot, Codex, Gemini 등도 각자 연령·요금제 정책이 있으니 수업 전에 꼭 확인하세요.

## 먼저 알아 둘 것

- **설정에 등록했다고 연결된 것은 아닙니다.** 연결은 네 단계로 따로 확인합니다.
  1. 설정 등록 (설치 스크립트·register-clients가 설정 파일에 nu40을 적음)
  2. AI 앱 재시작 (완전히 종료했다가 다시 켜야 적용)
  3. 서버 실행 (Claude Code는 `claude mcp list`에서 `nu40 ... ✔ Connected`)
  4. **실제 도구 호출** - 앱에서 "NU40 doctor 실행해줘" → 결과의 `2. AI 앱 연결`이 ✅면 연결 완료
- 도구별 상태 한 번에 보기 (파일을 바꾸지 않음): `node scripts\register-clients.mjs --status`
  서버는 AI 앱이 도구를 실제로 호출할 때마다 앱 이름과 시각을 `~/.nu40/client-calls.json`에 남깁니다.
- 설치 스크립트를 다시 실행해도 안전합니다. 이미 된 단계는 건너뛰고, 설치 폴더에서 고친 파일은
  `<설치 폴더>.backup-<날짜시간>`에 백업한 뒤 새 버전으로 바꿉니다 (되돌리기: `robocopy <백업 폴더> <설치 폴더> /E`).
  학생 프로젝트 폴더(`NU40-Projects`)는 건드리지 않습니다.

- 설정에는 **node.exe의 전체 경로**를 씁니다. 학생 PC는 `node`가 PATH에 없는 경우가 많기 때문입니다.
- 설치 스크립트가 마지막에 **내 PC의 정확한 경로**를 출력합니다. 아래 예시의 `<사용자>`를 그 값으로 바꾸세요.

| 항목 | Windows 예시 경로 |
| --- | --- |
| node | `C:\Users\<사용자>\AppData\Local\Programs\nodejs\node.exe` |
| 서버 | `C:\Users\<사용자>\AppData\Local\NU40-MCP\server\dist\index.js` |
| 프로젝트 폴더 | `C:\Users\<사용자>\Documents\NU40-Projects` (OneDrive면 `OneDrive\문서\NU40-Projects`) |

- JSON 파일에서는 역슬래시를 **두 번**(`\\`) 씁니다.
- macOS는 설치 스크립트가 출력한 경로를 그대로 쓰세요. (예: node는 `/opt/homebrew/bin/node` 또는 스크립트가 받은 `~/.local/nu40/node/bin/node`, 서버는 `/Users/<사용자>/NU40-MCP/server/dist/index.js`)
- 내 PC 경로로 채워진 설정 예시를 한 번에 보려면: `node scripts/register-clients.mjs --show`

### 설정 파일 위치 한눈에 보기

| AI 도구 | Windows | macOS | 형식 |
| --- | --- | --- | --- |
| Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json`<br>스토어(MSIX)판: `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\claude_desktop_config.json` | `~/Library/Application Support/Claude/claude_desktop_config.json` | JSON `mcpServers` |
| Claude Code | `claude mcp add` 명령 (사용자 범위) | 같음 | 명령 |
| Cursor | `%USERPROFILE%\.cursor\mcp.json` 또는 프로젝트의 `.cursor\mcp.json` | `~/.cursor/mcp.json` | JSON `mcpServers` |
| VS Code (Copilot) | `%APPDATA%\Code\User\mcp.json` 또는 프로젝트의 `.vscode\mcp.json` | `~/Library/Application Support/Code/User/mcp.json` | JSON `servers` + `"type": "stdio"` |
| Codex CLI · ChatGPT 데스크톱 앱 | `%USERPROFILE%\.codex\config.toml` | `~/.codex/config.toml` | TOML `[mcp_servers.nu40]` |
| Gemini CLI | `%USERPROFILE%\.gemini\settings.json` | `~/.gemini/settings.json` | JSON `mcpServers` |

### 자동 등록 다시 하기 / 지우기

```powershell
cd $env:LOCALAPPDATA\NU40-MCP
& "$env:LOCALAPPDATA\Programs\nodejs\node.exe" scripts\register-clients.mjs --clients=auto
```

- 무엇이 바뀌는지만 보기: `--dry-run`
- 특정 도구만: `--clients=claude-desktop,cursor` (`claude-desktop`, `claude-code`, `cursor`, `vscode`, `codex`, `gemini`, `all`)
- 등록 지우기: `--uninstall --clients=all`
- 프로젝트 폴더 지정: `--projects-dir="D:\NU40-Projects"`
- 내 PC 경로로 만든 설정 예시만 출력 (파일은 안 바꿈): `--show`

### 백업과 되돌리기

스크립트는 파일을 고치기 전에 항상 `원래이름.bak-YYYYMMDD-HHMMSS` 백업을 만들고, 다른 MCP 서버 설정은 그대로 둡니다.
되돌리려면 AI 도구를 끄고 백업 파일을 원래 이름으로 복사하면 됩니다.

```powershell
Copy-Item "$env:APPDATA\Claude\claude_desktop_config.json.bak-20261204-093000" "$env:APPDATA\Claude\claude_desktop_config.json"
```

---

## 1. Claude Desktop

### 방법 A: .mcpb 번들 (더블클릭)

1. `nu40.mcpb` 파일을 더블클릭합니다. (USB 묶음의 `offline\nu40.mcpb` 또는 `node scripts/build-mcpb.mjs`로 만든 `dist\nu40.mcpb`)
2. Claude Desktop에 설치 화면이 뜨면 **설치**를 누릅니다.
3. 설정 칸:
   - **프로젝트 폴더**: 비워 두면 `문서\NU40-Projects`를 씁니다.
   - **arduino-cli 경로**: 보통 비워 둡니다. (Arduino IDE 2.x가 있으면 자동으로 찾음)

[스크린샷 자리: .mcpb 설치 화면과 설정 칸]

> .mcpb는 Node를 따로 설치하지 않아도 되지만, **arduino-cli와 NU40DK 보드 패키지는 따로 필요합니다.** 설치 스크립트를 한 번 실행하거나 Arduino IDE에서 보드 패키지를 설치하세요.

### 방법 B: JSON 직접 편집

**설정 → 개발자(Developer) → 설정 편집(Edit Config)** 을 누르면 설정 파일이 열립니다.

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

이미 다른 서버가 있으면 `"mcpServers"` 안에 `"nu40": {...}` 부분만 추가합니다. (쉼표 주의)

**Microsoft Store(MSIX)판 주의**: 스토어에서 설치한 Claude는 `%LOCALAPPDATA%\Packages\Claude_<글자>\LocalCache\Roaming\Claude\claude_desktop_config.json`을 읽습니다. 자동 등록 스크립트는 두 위치 모두 처리합니다.

### 확인

1. Claude Desktop을 **완전히 종료**합니다. (작업 표시줄 트레이 아이콘 → 종료. 창만 닫으면 안 됨)
2. 다시 켜고, 입력창의 도구 메뉴(🔨 아이콘 또는 "검색 및 도구")에 `nu40` 도구가 보이는지 확인합니다.
3. "NU40 doctor 실행해줘"라고 말해 봅니다.

[스크린샷 자리: 입력창 도구 메뉴에 nu40이 보이는 화면]

---

## 2. Claude Code (터미널)

```powershell
claude mcp add --scope user nu40 -- "C:\Users\<사용자>\AppData\Local\Programs\nodejs\node.exe" "C:\Users\<사용자>\AppData\Local\NU40-MCP\server\dist\index.js"
```

프로젝트 폴더를 지정하려면 `nu40` 뒤에 `-e NU40_PROJECTS_DIR="D:\NU40-Projects"`를 넣습니다.

- 확인: `claude mcp list` → `nu40 ... ✓ Connected`, 또는 Claude Code 안에서 `/mcp`
- 지우기: `claude mcp remove --scope user nu40`

[스크린샷 자리: claude mcp list 결과]

---

## 3. Cursor

**전체(모든 프로젝트)**: `%USERPROFILE%\.cursor\mcp.json`
**이 프로젝트만**: 프로젝트 폴더의 `.cursor\mcp.json`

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

### 확인

1. **Cursor Settings → MCP**(또는 Tools & Integrations)에서 `nu40`이 초록색인지 확인합니다. 꺼져 있으면 켭니다.
2. 채팅을 **Agent** 모드로 두고 "NU40 doctor 실행해줘"라고 말합니다.

[스크린샷 자리: Cursor Settings의 MCP 목록]

---

## 4. VS Code + GitHub Copilot

VS Code는 다른 도구와 형식이 다릅니다: 최상위 키가 `"servers"`이고 `"type": "stdio"`가 필요합니다.

**사용자 설정(모든 폴더)**: 명령 팔레트(`Ctrl+Shift+P`) → **MCP: Open User Configuration**
**이 폴더만**: 작업 폴더의 `.vscode\mcp.json`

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

### 확인

1. 명령 팔레트 → **MCP: List Servers** → `nu40` → **Start**(시작)
2. Copilot 채팅을 **에이전트(Agent) 모드**로 바꿉니다. (MCP 도구는 에이전트 모드에서만 쓸 수 있습니다)
3. 채팅창의 도구 아이콘을 눌러 `nu40` 도구들이 체크되어 있는지 확인합니다.
4. "NU40 doctor 실행해줘"

[스크린샷 자리: Copilot 에이전트 모드와 도구 선택 창]

> 학교·회사 계정은 관리자가 MCP 사용을 막아 둘 수 있습니다. 이때는 계정 관리자에게 문의하세요.

---

## 5. Codex CLI · ChatGPT 데스크톱 앱

ChatGPT 데스크톱 앱(2026년 7월 Codex 앱과 합쳐짐)은 Codex와 **같은 설정 파일**(`~/.codex/config.toml`)을 씁니다.
설치 스크립트에서 `-Clients chatgpt`(또는 `codex`)로 등록하면 두 곳에서 함께 보입니다.

- ChatGPT 웹(브라우저)은 PC의 설정 파일을 읽지 않아서 연결할 수 없습니다. 데스크톱 앱을 쓰세요.
- 앱 안에서 직접 추가할 수도 있습니다: **설정 → MCP servers → Add server → STDIO** 선택, 명령에 아래 `command`·`args`를 넣고 저장 → **Restart**.
- 로컬 MCP 도구는 **Work** 모드에서 쓰는 것으로 알려져 있습니다(채팅 위 Chat/Work 전환). 학생 계정(무료·Plus)에서 되는지는 수업 전에 한 대로 먼저 확인하세요.

`%USERPROFILE%\.codex\config.toml` 맨 아래에 추가합니다.

```toml
[mcp_servers.nu40]
command = 'C:\Users\<사용자>\AppData\Local\Programs\nodejs\node.exe'
args = ['C:\Users\<사용자>\AppData\Local\NU40-MCP\server\dist\index.js']
startup_timeout_sec = 30
tool_timeout_sec = 900   # 기본 60초면 첫 컴파일·업로드가 끊김

[mcp_servers.nu40.env]
NU40_PROJECTS_DIR = 'C:\Users\<사용자>\Documents\NU40-Projects'
```

TOML에서 작은따옴표(`'...'`)는 역슬래시를 그대로 씁니다. 큰따옴표를 쓰면 `\\`로 두 번 써야 합니다.
`[mcp_servers.nu40.env]` 부분은 생략해도 됩니다.

- 확인: `codex mcp list`, 또는 Codex 안에서 `/mcp`
- 이미 `[mcp_servers.nu40]`가 있으면 **중복으로 넣지 마세요**. TOML 오류가 납니다.

[스크린샷 자리: codex mcp list 결과]

---

## 6. Gemini CLI

`%USERPROFILE%\.gemini\settings.json`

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

- 확인: Gemini CLI 안에서 `/mcp` → `nu40`이 연결됨(Ready)으로 보이는지 확인
- 요금제 안내: 기획안 기준, 2026년 6월부터 무료 개인 요금제는 Antigravity CLI로 옮겨졌습니다. 사용 중인 요금제를 확인하세요.

[스크린샷 자리: Gemini CLI /mcp 결과]

---

## 환경변수 (선택)

설정의 `"env"`(TOML은 `[mcp_servers.nu40.env]`)에 넣습니다. 보통은 넣지 않아도 됩니다.

| 이름 | 뜻 |
| --- | --- |
| `NU40_PROJECTS_DIR` | 학생 스케치 폴더 (기본: 문서\NU40-Projects) |
| `NU40_ARDUINO_CLI` | arduino-cli.exe 경로 (Arduino IDE가 없고 따로 받았을 때) |
| `NU40_ARDUINO_CONFIG` | arduino-cli 설정 파일 (기본: Arduino IDE 설정 공유) |
| `NU40_KNOWLEDGE_DIR` | knowledge 폴더 위치 |
| `NU40_EXTRA_KNOWLEDGE` | 추가 지식 폴더 (여러 개는 Windows `;`, macOS `:`) |
| `NU40_NO_BROWSER` | `1`이면 배선도를 브라우저로 열지 않음 |
| `NU40_FQBN` | 보드 설정 (기본 `nucode:nrf52:nu40dk`) |

## 연결이 안 될 때

| 증상 | 확인할 것 |
| --- | --- |
| 도구 목록에 nu40이 없음 | AI 도구를 **완전히 종료** 후 다시 켜기 |
| 서버 시작 실패 / spawn 오류 | `command`의 node.exe 경로가 실제로 있는지, 역슬래시를 두 번 썼는지 |
| `Cannot find module ...index.js` | 서버 경로 확인. 설치 폴더에서 `npm run build`가 됐는지 |
| JSON 오류 | 쉼표·괄호 확인. 백업 파일(`.bak-...`)로 되돌린 뒤 자동 등록 다시 실행 |
| 도구는 보이는데 컴파일 실패 | AI에게 "NU40 doctor 실행해줘" → arduino-cli·보드 패키지 상태 확인 |

더 많은 내용: [README](../README.md) · [학생 가이드](./student-guide.md) · [구조와 확장](./ARCHITECTURE.md)
