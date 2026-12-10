# NUCODE WIKI 스냅샷 안내

출처: https://nucode.gitbook.io/nuseries (NUCODE WIKI, GitBook) · 목록: https://nucode.gitbook.io/nuseries/llms.txt

## 여기에 있는 것

- NUCODE WIKI에서 NU-40, NU-40 DK와 관련 도구(NU-DAP, NU-IMU, JTAG Adapter, Arduino IDE, nRF Connect SDK) 페이지를 받아 마크다운으로 정리한 사본이다.
- 파일 하나 = WIKI 페이지 하나. 파일 이름은 페이지 주소의 `/`를 `__`로 바꾼 것이다. 예: `dks/nu-40-dk` → `dks__nu-40-dk.md`.
- 각 파일 맨 위 YAML에 `source`(원본 주소), `fetched`(받은 날짜), `title`이 있다. 본문은 영어 원문 그대로이고, 메뉴·목차 같은 탐색용 글만 뺐다.
- 표와 그림 링크(절대 주소)는 남겼다. 첨부 파일(PDF, STEP, ZIP)은 실제 내려받기 주소로 바꿔 두었다.
- `index.json`: 스냅샷 목록 `[{slug, url, title}]`. 동기화 스크립트가 이 목록을 읽는다.

| 파일 | 내용 |
| --- | --- |
| `dks__nu-40-dk.md` | NU-40 DK 대표 페이지: 외형, 핀 레이아웃 그림, Arduino IDE·VSCode 설치, 문제 해결(그림) |
| `dks__nu-40-dk__troubleshooting.md` | 위 페이지의 문제 해결 그림 9장을 글로 옮긴 것 (사람이 작성, 자동 갱신 안 됨) |
| `downloads__nu-40-dk.md` | 시작 가이드 PDF(KR/EN), 회로도 `NU40-DK-Basic.pdf`, 부트로더, 데모 코드, Device tree, 3D |
| `modules__nu-40.md` | NU-40 모듈 기능·응용·모듈 핀 표 |
| `downloads__nu-40.md` | NU-40 모듈 인증서, 데이터시트 `NU40_DATASHEET-V1.0.pdf`, 풋프린트, 3D |
| `module-comparison.md` | NU-32/40/54/54V/87 비교표 |
| `orbital__*.md` | Arduino IDE, nRF Connect SDK 시작 안내 |
| `devices__*.md`, `downloads__nu-dap.md` 등 | NU-DAP(디버거), NU-IMU(LSM6DS3TR, I2C 0x6A/0x6B), JTAG Adapter |
| `*-1*.md` | WIKI의 이전 메뉴(`dks-1`, `downloads-1`, `modules-1`) 페이지. 내용이 조금 다르다(V1 핀 그림 등) |

## 주의

- WIKI 내용이 바뀌면 이 사본은 오래된 정보가 된다. 각 파일의 `fetched` 날짜를 확인한다.
- 그림 안의 글자(핀 그림, 문제 해결 카드)는 자동으로 옮겨지지 않는다. 핀 정보의 정답은 `knowledge/board/pinmap.json`이다.
- `dks/nu-54v-dk`는 NU-40 DK 설치 절차를 링크만 하므로 넣지 않았다. `matter-module-and-dk`는 NU-40과 관계없어 뺐다.

## WIKI 내용과 실제 보드가 다른 곳 (스냅샷은 고치지 않음)

스냅샷 파일은 WIKI 원문 그대로 둔다. 아래 항목은 V2 PCB 넷리스트·BOM·실보드 시험으로 확인한 `knowledge/board/pinmap.json`을 따른다.

| WIKI 스냅샷 | WIKI 내용 | 실제(정답) |
| --- | --- | --- |
| `dks__nu-40-dk.md` | "NU-40 DK V1과 V2는 핀 배치·연결이 같다" | 헤더·Qwiic·SWD는 같지만 **배터리 커넥터(J2) 극성이 반대**다. V2: 1번 = `+`, V1: 1번 = `−`. 꽂기 전에 실크의 `+`/`−`를 확인 (`board/power.md`) |
| `dks__nu-40-dk.md` 핀 그림(Pinmap.png) | 헤더에 `P0.00`, `P0.01` 표기 | 이 두 헤더 패드는 MCU와 **연결되어 있지 않다**(32 kHz 크리스털 전용). LED 그림 표기 LED0~LED3 = 코드 `PIN_LED1`~`PIN_LED4` |
| `dks__nu-40-dk.md` 핀 그림 | `VIN`, `3V3` | 보드 실크는 `VEXT`, `VMOD`(같은 핀). VIN 5~12 V, 3V3 센서 합계 300 mA 미만 |
| `devices__nu-imu.md` | I2C 주소 `0x6A`(기본값) | NU40DK I2C 버스에는 충전 IC BQ25186이 항상 `0x6A`로 있다 → NU-IMU는 반드시 **`0x6B`**로 바꿔 쓴다 (SDO → 3V3 선 또는 SB1 납땜, 매뉴얼 KR v1.0 §6) |
| `modules__nu-40.md`, `module-comparison.md` | Supply/Operating voltage 1.7 V ~ 5.5 V | 칩 전원(VDDH) 범위일 뿐이다. NU40DK의 **GPIO는 3.3 V 전용**이며 5 V를 넣으면 안 된다 |
| `downloads__nu-40-dk.md`, `downloads-1__nu-40-dk.md` | 부트로더 = `github.com/chcbaram/Adafruit_nRF52_Bootloader` | 그 저장소의 NU40 보드는 PID `0x00B4`인데, 코어 1.0.2에 든 부트로더는 `Board-ID: NU40DK-v2`, PID `0x00AC`다. 복구는 설치된 코어의 hex를 쓴다 (`firmware/bootloader/README.md`) |
| `orbital__arduino-ide.md`, `dks__nu-40-dk.md` 설치 안내 | 스케치 작성 규칙 언급 없음 | 모든 스케치 맨 위에 `#include <Adafruit_TinyUSB.h>` 필수. 보드 LED는 LOW = 켜짐, 버튼은 `INPUT_PULLUP`(누르면 LOW), `A0`은 배터리 측정 전용 |
| `modules__nu-40.md` 모듈 핀 표 | P0.09/P0.10 = NFC1/NFC2 | NU40DK 보드에는 NFC 안테나가 없다. 9·10번은 일반 핀(주의)으로 쓴다 |

## 갱신하는 방법

Node.js 20 이상이 필요하다 (외부 패키지 없음). 저장소 루트에서 실행한다.

```bash
node scripts/sync-wiki.mjs --dry-run      # 무엇이 바뀌는지 먼저 보기 (파일 안 씀)
node scripts/sync-wiki.mjs                # index.json의 모든 페이지 다시 받기
node scripts/sync-wiki.mjs --discover     # llms.txt에서 "40"이 들어간 새 페이지를 찾아 index.json에 추가 후 받기
node scripts/sync-wiki.mjs --only dks__nu-40-dk,downloads__nu-40-dk   # 일부만
```

- 페이지를 새로 넣으려면 `index.json`에 `{ "slug": "...", "url": "https://nucode.gitbook.io/nuseries/...", "title": "..." }`를 추가하고 스크립트를 실행한다.
- `title`은 검색 결과에 보이는 제목이다. 같은 이름의 페이지가 여러 개라서 구분되게 지었다.
- 받기에 실패한 페이지는 기존 사본을 그대로 두고, 스크립트가 종료 코드 1을 돌려준다.
- `dks__nu-40-dk__troubleshooting.md`처럼 `index.json`에 없는 파일은 스크립트가 건드리지 않는다. WIKI 그림이 바뀌면 사람이 다시 옮겨 적는다.
- Windows에서 Node가 PATH에 없으면: `"%LOCALAPPDATA%\Programs\nodejs\node.exe" scripts\sync-wiki.mjs`
