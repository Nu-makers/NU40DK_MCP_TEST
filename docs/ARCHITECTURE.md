# NU40 MCP 구조와 확장 방법

## 실행 환경 (개발 PC 기준)

| 항목 | 값 |
| --- | --- |
| Node.js | `%LOCALAPPDATA%\Programs\nodejs\node.exe` (v26 LTS, PATH 미등록 시 절대 경로 사용) |
| arduino-cli | Arduino IDE 2.x 내장본 `C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe` |
| arduino-cli 설정 | `~/.arduinoIDE/arduino-cli.yaml` (IDE와 Arduino15 폴더 공유) |
| 보드 패키지 | `nucode:nrf52` 1.0.2, FQBN `nucode:nrf52:nu40dk` |
| 보드 코어 소스 | `%LOCALAPPDATA%\Arduino15\packages\nucode\hardware\nrf52\1.0.2` |
| 연결된 보드 | USB VID `0x239A` 시리얼 포트 (예: COM64) |

빌드: `cd server && npm run build` (Node가 PATH에 없으면 `export PATH="$LOCALAPPDATA/Programs/nodejs:$PATH"`)

## 폴더와 담당

```text
server/src/
  index.ts              진입점. GROUPS 배열에 register 함수를 추가하면 기능이 늘어난다
  instructions.ts       서버 안내문 (작업 순서 규칙)
  core/types.ts         공용 데이터 형식 (pinmap, sensor, WiringPlan) ← 지식 파일은 반드시 이 형식
  core/paths.ts         knowledge/·프로젝트 폴더 경로, 안전 경로 검사
  core/arduino.ts       arduino-cli 찾기·실행(셸 없이), 포트 탐색, 사용량 파싱
  core/knowledge.ts     지식 로더: pinmap(), resolvePin(), sensors(), searchSensors(), listDocs(), searchDocs(), examples(), libraries()
  core/util.ts          text()/fail()/mdTable()/clip(), 도구 주석 프리셋
  tools/setup/          ① doctor, list_boards, setup_environment
  tools/board/          ② knowledge-tools.ts: board_info, get_pin_info, find_pins, search_docs, read_doc, troubleshoot
                           build.ts: create_sketch, write_sketch, read_sketch, list_sketches, list_examples, open_example,
                                     check_wiring, compile, upload, serial_read, serial_write, install_library
  tools/sensor/         ② find_sensor, sensor_guide, i2c_lookup
  tools/visual/         ② render_pinout, render_wiring   (render/ 의 SVG 렌더러 사용)
  tools/connect/        ③ get_connection_guide
  render/               보드·배선 SVG/HTML 렌더러 (외부 의존성 없이 문자열로 생성, PNG는 선택)
  resources/            nu40:// 리소스
  prompts/              nu40-start, nu40-sensor, nu40-new-sensor, nu40-debug, nu40-ble, nu40-pinout

knowledge/
  manifest.json         지식 베이스 버전 (doctor에 표시)
  board/                pinmap.json(정답), pinmap.md, overview.md, power.md, onboard.md, datasheet/*.md
  sensors/catalog/      센서 1개 = JSON 1개 (SensorEntry 형식)
  sensors/interfaces/   인터페이스별 일반 안내 (목록에 없는 센서용): digital-in.md, analog.md, i2c.md ...
  sensors/i2c-addresses.json
  connect/              ble.md, serial.md, i2c-spi.md, ...
  examples/<name>/      <name>.ino + meta.json (실제 컴파일 확인본)
  wiki/                 NUCODE WIKI(nucode.gitbook.io/nuseries) 스냅샷 (출처 URL 포함)
  libraries.json        설치 허용 라이브러리 목록
  troubleshooting.md, setup.md
```

## 규칙

- 도구 이름은 기획안 표기(snake_case, 접두어 없음)를 따른다. 클라이언트가 `nu40` 서버 이름을 붙여 구분한다.
- 도구 결과는 짧은 한국어 마크다운. 로그 전체를 넘기지 않는다 (`clip()` 사용).
- 사용자 확인이 필요한 도구(upload, install_library, setup_environment)는 `NEEDS_CONFIRM` 주석.
- 임의 셸 명령 도구는 만들지 않는다. 외부 프로그램은 `runCli()`로 arduino-cli만 실행.
- 파일 쓰기는 `projectsDir()` 안으로 제한 (`isInside()` 검사).
- stdout은 MCP 전용. 디버그 로그는 `console.error`.

## 확장 방법 (코드 수정 없이)

1. **센서 추가**: `knowledge/sensors/catalog/<id>.json` 파일 하나 추가 (형식: `core/types.ts`의 `SensorEntry`).
   개인 PC에서만 쓰려면 `<문서>/NU40-Projects/.nu40/knowledge/sensors/catalog/`에 두면 된다.
2. **예제 추가**: `knowledge/examples/<name>/<name>.ino` + `meta.json`.
3. **문서 추가**: `knowledge/` 아래 아무 `.md` → `search_docs`와 `nu40://docs/{path}` 리소스에 자동 포함.
4. **추가 지식 폴더**: 환경변수 `NU40_EXTRA_KNOWLEDGE`에 폴더 경로 (여러 개는 `;`).

## 확장 방법 (코드)

`server/src/tools/<새그룹>/index.ts`에 `export function registerXxx(server: McpServer)` 작성 후 `index.ts`의 `GROUPS`에 추가.
