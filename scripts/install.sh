#!/usr/bin/env bash
# NU40 MCP 설치 스크립트 (macOS / Linux, sudo 불필요)
#
# 하는 일 (Windows용 install.ps1과 같은 순서)
#   1. Node.js 20 이상 찾기 → 없으면 공식 LTS tar.gz 내려받기(SHA256 확인) → ~/.local/nu40/node
#   2. arduino-cli 찾기 (Arduino IDE 2.x 내장본 / PATH) → 없으면 공식 tar.gz → ~/.local/nu40/arduino-cli
#   3. 누코드 보드 주소 등록(기존 주소 유지) → 인덱스 갱신 → 보드 패키지 nucode:nrf52 설치(이미 있으면 건너뜀)
#   4. server 폴더에서 npm ci + npm run build
#   5. ~/Documents/NU40-Projects 폴더 만들기
#   6. AI 도구에 nu40 서버 등록 (scripts/register-clients.mjs)
#   7. 연결 점검 (server/test/smoke-client.mjs) 후 체크리스트 출력
#
# 사용법
#   bash scripts/install.sh [--clients=auto|all|<id,id>] [--offline=<폴더>] [--projects-dir=<폴더>]
#                           [--install-dir=<폴더>] [--dry-run] [--skip-core] [--no-smoke]
#   한 줄 설치: curl -fsSL https://raw.githubusercontent.com/Nu-makers/NU40DK_MCP_TEST/main/scripts/install.sh | bash
#
# 셸 설정 파일(PATH)은 바꾸지 않습니다. AI 도구 설정에는 node 절대 경로를 씁니다.
set -euo pipefail

CLIENTS=""
OFFLINE=""
PROJECTS_DIR=""
INSTALL_DIR=""
DRY=0
SKIP_CORE=0
NO_SMOKE=0
REPO_TARBALL="${NU40_REPO_TARBALL:-https://github.com/Nu-makers/NU40DK_MCP_TEST/archive/refs/heads/main.tar.gz}"

for a in "$@"; do
  case "$a" in
    --clients=*) CLIENTS="${a#*=}" ;;
    --offline=*) OFFLINE="${a#*=}" ;;
    --projects-dir=*) PROJECTS_DIR="${a#*=}" ;;
    --install-dir=*) INSTALL_DIR="${a#*=}" ;;
    --dry-run) DRY=1 ;;
    --skip-core) SKIP_CORE=1 ;;
    --no-smoke) NO_SMOKE=1 ;;
    -h|--help) sed -n '2,20p' "$0" 2>/dev/null || true; exit 0 ;;
    *) echo "알 수 없는 옵션: $a" >&2; exit 1 ;;
  esac
done

BOARD_URL="https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json"
CORE_ID="nucode:nrf52"
NU40_LOCAL="$HOME/.local/nu40"
NODE_HOME="$NU40_LOCAL/node"
CLI_HOME="$NU40_LOCAL/arduino-cli"
DEFAULT_INSTALL_DIR="$HOME/NU40-MCP"
STAMP="$(date +%Y%m%d-%H%M%S)"
STEP=0
RESULTS=()
FAILS=0

c_cyan=$'\033[36m'; c_green=$'\033[32m'; c_yellow=$'\033[33m'; c_red=$'\033[31m'; c_dim=$'\033[2m'; c_off=$'\033[0m'
[ -t 1 ] || { c_cyan=""; c_green=""; c_yellow=""; c_red=""; c_dim=""; c_off=""; }

step() { STEP=$((STEP + 1)); printf '\n%s[%d/7] %s%s\n' "$c_cyan" "$STEP" "$1" "$c_off"; }
info() { printf '      %s\n' "$1"; }
ok()   { printf '  %s✅ %s%s\n' "$c_green" "$1" "$c_off"; }
warn() { printf '  %s⚠️  %s%s\n' "$c_yellow" "$1" "$c_off"; }
fail() { printf '  %s❌ %s%s\n' "$c_red" "$1" "$c_off"; }
dry()  { printf '      %s[dry-run] %s%s\n' "$c_dim" "$1" "$c_off"; }
result() { RESULTS+=("$1|$2|$3"); [ "$1" = "fail" ] && FAILS=$((FAILS + 1)); return 0; }
run() { # 명령 실행 (dry-run이면 출력만)
  if [ "$DRY" = 1 ]; then dry "$*"; return 0; fi
  "$@"
}

OS="$(uname -s)"; ARCH="$(uname -m)"
case "$OS" in
  Darwin) PLAT="darwin" ;;
  Linux) PLAT="linux" ;;
  *) echo "이 스크립트는 macOS/Linux용입니다. Windows에서는 scripts\\install.ps1을 쓰세요." >&2; exit 1 ;;
esac
case "$ARCH" in
  arm64|aarch64) NARCH="arm64" ;;
  x86_64|amd64) NARCH="x64" ;;
  *) NARCH="$ARCH" ;;
esac

sha256_of() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'; else sha256sum "$1" | awk '{print $1}'; fi; }
download() { curl -fL --retry 2 --progress-bar -o "$2" "$1"; }
check_sum() { # $1 파일, $2 체크섬 목록, $3 파일 이름 → 0 맞음 / 1 틀림 / 2 확인 불가
  [ -f "$2" ] || return 2
  local exp; exp="$(grep -E "[[:space:]]\*?$3\$" "$2" | head -n1 | awk '{print $1}')"
  [ -n "$exp" ] || return 2
  [ "$(sha256_of "$1")" = "$exp" ] && return 0 || return 1
}
node_major() { [ -x "$1" ] || { echo 0; return; }; "$1" -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0; }

printf '%s==============================================%s\n' "$c_cyan" "$c_off"
printf '%s  NU40 MCP 설치 (NU40DK + AI 코딩 도우미)%s\n' "$c_cyan" "$c_off"
[ "$DRY" = 1 ] && printf '%s  dry-run: 아무것도 바꾸지 않고 할 일만 보여줍니다%s\n' "$c_dim" "$c_off"
printf '%s==============================================%s\n' "$c_cyan" "$c_off"

# ------------------------------------------------------------------ 0. 저장소 위치
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; fi
REPO=""
if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/../server/package.json" ]; then REPO="$(cd "$SCRIPT_DIR/.." && pwd)"; fi

if [ -z "$REPO" ]; then
  # curl | bash 로 실행: 저장소를 받아서 그 안의 install.sh 실행
  TARGET="${INSTALL_DIR:-$DEFAULT_INSTALL_DIR}"
  echo "NU40 MCP 저장소를 내려받아 설치합니다 → $TARGET"
  if [ "$DRY" = 1 ]; then dry "다운로드 $REPO_TARBALL → $TARGET 에 풀기 (server/node_modules 유지) → install.sh --dry-run"; exit 0; fi
  TMP="$(mktemp -d)"
  download "$REPO_TARBALL" "$TMP/repo.tar.gz"
  mkdir -p "$TMP/x" "$TARGET"
  tar -xzf "$TMP/repo.tar.gz" -C "$TMP/x" --strip-components=1
  [ -f "$TMP/x/server/package.json" ] || { echo "내려받은 파일에 server/package.json이 없습니다: $REPO_TARBALL" >&2; exit 1; }
  if command -v rsync >/dev/null 2>&1; then rsync -a --delete --exclude .git --exclude node_modules "$TMP/x/" "$TARGET/"; else cp -R "$TMP/x/." "$TARGET/"; fi
  rm -rf "$TMP"
  FWD=(--install-dir="$TARGET")
  [ -n "$CLIENTS" ] && FWD+=(--clients="$CLIENTS")
  [ -n "$OFFLINE" ] && FWD+=(--offline="$OFFLINE")
  [ -n "$PROJECTS_DIR" ] && FWD+=(--projects-dir="$PROJECTS_DIR")
  [ "$SKIP_CORE" = 1 ] && FWD+=(--skip-core)
  [ "$NO_SMOKE" = 1 ] && FWD+=(--no-smoke)
  if [ -r /dev/tty ]; then exec bash "$TARGET/scripts/install.sh" "${FWD[@]}" </dev/tty; else exec bash "$TARGET/scripts/install.sh" "${FWD[@]}"; fi
fi

# USB 묶음 자동 감지: <저장소>/../offline
if [ -z "$OFFLINE" ] && [ -d "$REPO/../offline/arduino15" ]; then OFFLINE="$(cd "$REPO/../offline" && pwd)"; echo "USB 오프라인 묶음을 찾았습니다: $OFFLINE"; fi
if [ -n "$OFFLINE" ]; then OFFLINE="$(cd "$OFFLINE" && pwd)"; fi

ROOT="$REPO"
TARGET=""
if [ -n "$INSTALL_DIR" ]; then TARGET="$INSTALL_DIR"
elif [ -n "$OFFLINE" ] || [[ "$REPO" == /Volumes/* || "$REPO" == /media/* || "$REPO" == /run/media/* ]]; then TARGET="$DEFAULT_INSTALL_DIR"; fi
if [ -n "$TARGET" ] && [ "$TARGET" != "$REPO" ]; then
  echo ""
  echo "저장소를 이 컴퓨터로 복사합니다: $REPO → $TARGET"
  if [ "$DRY" = 1 ]; then dry "rsync -a --delete --exclude .git $REPO/ $TARGET/"
  else
    mkdir -p "$TARGET"
    if command -v rsync >/dev/null 2>&1; then rsync -a --delete --exclude .git "$REPO/" "$TARGET/"; else cp -R "$REPO/." "$TARGET/"; fi
    ROOT="$(cd "$TARGET" && pwd)"
  fi
fi
echo "설치 폴더: $ROOT"

# ------------------------------------------------------------------ 1. Node.js
step "Node.js 20 이상 + npm 확인"
# npm이 실제로 실행되는 Node만 쓴다 (AI 앱에 들어 있는 Node는 npm이 없어 빌드가 실패함)
npm_cli_of() { local d; d="$(cd "$(dirname "$1")/.." 2>/dev/null && pwd)"; for p in "$d/lib/node_modules/npm/bin/npm-cli.js" "$(dirname "$1")/node_modules/npm/bin/npm-cli.js"; do [ -f "$p" ] && { echo "$p"; return; }; done; }
NODE=""; NPM_CLI=""
for c in "${NU40_NODE:-}" "$(command -v node 2>/dev/null || true)" "$NODE_HOME/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
  [ -n "$c" ] && [ -x "$c" ] || continue
  if [ "$(node_major "$c")" -ge 20 ] 2>/dev/null; then
    nc="$(npm_cli_of "$c")"
    if [ -n "$nc" ] && "$c" "$nc" -v >/dev/null 2>&1; then NODE="$c"; NPM_CLI="$nc"; break; fi
    info "쓰지 않음: $c (npm 없음 또는 실행 실패)"
  fi
done
if [ -n "$NODE" ]; then
  ok "기존 설치본 사용: Node.js $("$NODE" -v) + npm $("$NODE" "$NPM_CLI" -v 2>/dev/null) ($NODE)"
else
  if [ "$PLAT" = darwin ]; then NFILE_OS="darwin"; NKEY="osx-$NARCH-tar"; else NFILE_OS="linux"; NKEY="linux-$NARCH"; fi
  TGZ=""; SUMS=""; NAME=""
  if [ -n "$OFFLINE" ]; then
    TGZ="$(ls -1 "$OFFLINE"/node/node-v*-"$NFILE_OS-$NARCH".tar.gz 2>/dev/null | sort | tail -n1 || true)"
    [ -n "$TGZ" ] || { fail "오프라인 폴더에 node-v*-$NFILE_OS-$NARCH.tar.gz 가 없습니다: $OFFLINE/node"; exit 1; }
    NAME="$(basename "$TGZ")"; SUMS="$(dirname "$TGZ")/SHASUMS256.txt"
    info "USB에서 설치: $NAME"
  else
    info "nodejs.org에서 최신 LTS 버전을 확인합니다..."
    VER="$(curl -fsSL https://nodejs.org/dist/index.json | tr '}' '\n' | grep -F "\"$NKEY\"" | grep -v '"lts":false' | head -n1 | sed -E 's/.*"version":"(v[0-9.]+)".*/\1/')"
    [ -n "$VER" ] || { fail "Node.js LTS 버전을 찾지 못했습니다"; exit 1; }
    NAME="node-$VER-$NFILE_OS-$NARCH.tar.gz"
    info "Node.js $VER (LTS) 내려받는 중... (약 45MB)"
    if [ "$DRY" = 1 ]; then dry "다운로드 https://nodejs.org/dist/$VER/$NAME + SHASUMS256.txt, SHA256 확인, $NODE_HOME 에 풀기"
    else
      TMP="$(mktemp -d)"; TGZ="$TMP/$NAME"; SUMS="$TMP/SHASUMS256.txt"
      download "https://nodejs.org/dist/$VER/$NAME" "$TGZ"
      download "https://nodejs.org/dist/$VER/SHASUMS256.txt" "$SUMS"
    fi
  fi
  if [ "$DRY" = 0 ]; then
    set +e; check_sum "$TGZ" "$SUMS" "$NAME"; rc=$?; set -e
    [ $rc = 1 ] && { fail "Node.js 파일의 SHA256이 맞지 않습니다: $TGZ"; exit 1; }
    [ $rc = 2 ] && warn "SHASUMS256.txt가 없어 SHA256 확인을 건너뜁니다" || info "SHA256 확인 완료"
    [ -d "$NODE_HOME" ] && mv "$NODE_HOME" "$NODE_HOME.old-$STAMP"
    mkdir -p "$NODE_HOME"
    tar -xzf "$TGZ" -C "$NODE_HOME" --strip-components=1
  fi
  NODE="$NODE_HOME/bin/node"
  NPM_CLI="$NODE_HOME/lib/node_modules/npm/bin/npm-cli.js"
  ok "Node.js 설치: $NODE"
fi
NODE_DIR="$(dirname "$NODE")"
export PATH="$NODE_DIR:$PATH"   # 이 스크립트 안에서만
result ok "Node.js $([ -x "$NODE" ] && "$NODE" -v || echo '(설치 예정)')" "$NODE"

# ------------------------------------------------------------------ 2. arduino-cli
step "arduino-cli 확인"
CLI=""; CLI_FOR_ENV=""
IDE_REL="Contents/Resources/app/lib/backend/resources/arduino-cli"
for c in "${NU40_ARDUINO_CLI:-}" "$(command -v arduino-cli 2>/dev/null || true)" "/Applications/Arduino IDE.app/$IDE_REL" "$HOME/Applications/Arduino IDE.app/$IDE_REL" "$CLI_HOME/arduino-cli"; do
  if [ -n "$c" ] && [ -x "$c" ]; then CLI="$c"; break; fi
done
if [ -n "$CLI" ]; then
  ok "arduino-cli 사용: $CLI"
  case "$CLI" in "$CLI_HOME"/*|"${NU40_ARDUINO_CLI:-//}") CLI_FOR_ENV="$CLI" ;; esac
else
  if [ "$PLAT" = darwin ]; then [ "$NARCH" = arm64 ] && CSUF="macOS_ARM64" || CSUF="macOS_64bit"; else [ "$NARCH" = arm64 ] && CSUF="Linux_ARM64" || CSUF="Linux_64bit"; fi
  TGZ=""; SUMS=""; NAME=""
  if [ -n "$OFFLINE" ]; then
    TGZ="$(ls -1 "$OFFLINE"/arduino-cli/arduino-cli_*_"$CSUF".tar.gz 2>/dev/null | sort | tail -n1 || true)"
    [ -n "$TGZ" ] || { fail "오프라인 폴더에 arduino-cli_*_$CSUF.tar.gz 가 없습니다: $OFFLINE/arduino-cli"; exit 1; }
    NAME="$(basename "${TGZ:-x}")"; SUMS="$(ls -1 "$OFFLINE"/arduino-cli/*checksums.txt 2>/dev/null | head -n1 || true)"
  else
    CVER="$(curl -fsSL -H 'User-Agent: nu40-installer' https://api.github.com/repos/arduino/arduino-cli/releases/latest 2>/dev/null | grep -m1 '"tag_name"' | sed -E 's/.*"v?([0-9.]+)".*/\1/' || true)"
    if [ -n "$CVER" ]; then NAME="arduino-cli_${CVER}_$CSUF.tar.gz"; SUMURL="https://github.com/arduino/arduino-cli/releases/download/v$CVER/$CVER-checksums.txt"
    else NAME="arduino-cli_latest_$CSUF.tar.gz"; SUMURL=""; warn "최신 버전 확인 실패 - latest 주소 사용 (SHA256 확인 생략)"; fi
    info "arduino-cli ${CVER:-latest} 내려받는 중..."
    if [ "$DRY" = 1 ]; then dry "다운로드 https://downloads.arduino.cc/arduino-cli/$NAME → $CLI_HOME"
    else
      TMP="$(mktemp -d)"; TGZ="$TMP/$NAME"
      download "https://downloads.arduino.cc/arduino-cli/$NAME" "$TGZ"
      if [ -n "$SUMURL" ]; then SUMS="$TMP/checksums.txt"; download "$SUMURL" "$SUMS" || SUMS=""; fi
    fi
  fi
  if [ "$DRY" = 0 ] && [ -n "$TGZ" ] && [ -f "$TGZ" ]; then
    set +e; check_sum "$TGZ" "${SUMS:-/nonexistent}" "$NAME"; rc=$?; set -e
    [ $rc = 1 ] && { fail "arduino-cli 파일의 SHA256이 맞지 않습니다"; exit 1; }
    mkdir -p "$CLI_HOME"
    tar -xzf "$TGZ" -C "$CLI_HOME" arduino-cli
  fi
  CLI="$CLI_HOME/arduino-cli"; CLI_FOR_ENV="$CLI"
  ok "arduino-cli 설치: $CLI"
fi
if [ -x "$CLI" ]; then result ok "arduino-cli $("$CLI" version 2>/dev/null | sed -E 's/.*Version: *([^ ]+).*/\1/')" "$CLI"; else result ok "arduino-cli" "(설치 예정)"; fi

# ------------------------------------------------------------------ 3. 보드 패키지
step "누코드 보드 패키지 ($CORE_ID)"
if [ "$SKIP_CORE" = 1 ]; then warn "--skip-core: 건너뜀"; result skip "보드 패키지" "--skip-core"
elif [ ! -x "$CLI" ]; then
  if [ "$DRY" = 1 ]; then dry "보드 주소 등록 → core update-index → core install $CORE_ID"; result ok "보드 패키지" "(설치 예정)"
  else fail "arduino-cli가 없어 건너뜀"; result fail "보드 패키지" "arduino-cli 없음"; fi
else
  CFG=()
  IDE_CFG="$HOME/.arduinoIDE/arduino-cli.yaml"
  if [ -n "${NU40_ARDUINO_CONFIG:-}" ] && [ -f "$NU40_ARDUINO_CONFIG" ]; then CFG=(--config-file "$NU40_ARDUINO_CONFIG")
  elif [ -f "$IDE_CFG" ]; then CFG=(--config-file "$IDE_CFG"); info "Arduino IDE 설정을 함께 씁니다: $IDE_CFG"
  else
    if [ "$PLAT" = darwin ]; then DEF_CFG="$HOME/Library/Arduino15/arduino-cli.yaml"; else DEF_CFG="$HOME/.arduino15/arduino-cli.yaml"; fi
    [ -f "$DEF_CFG" ] || { info "arduino-cli 설정 파일을 만듭니다: $DEF_CFG"; run "$CLI" config init; }
  fi
  core_ok=1
  DUMP="$("$CLI" ${CFG[@]+"${CFG[@]}"} config dump 2>/dev/null || true)"
  if case "$DUMP" in *"$BOARD_URL"*) true ;; *) false ;; esac; then info "누코드 보드 주소: 이미 등록됨"
  else info "누코드 보드 주소 등록"; run "$CLI" ${CFG[@]+"${CFG[@]}"} config add board_manager.additional_urls "$BOARD_URL" || core_ok=0; fi
  DATA="$("$CLI" ${CFG[@]+"${CFG[@]}"} config get directories.data 2>/dev/null || true)"
  [ -n "$DATA" ] || { [ "$PLAT" = darwin ] && DATA="$HOME/Library/Arduino15" || DATA="$HOME/.arduino15"; }
  if [ -n "$OFFLINE" ]; then
    info "USB에서 보드 패키지 파일 복사 → $DATA"
    if [ "$DRY" = 1 ]; then dry "$OFFLINE/arduino15/*.json(.sig), staging/ → $DATA (이미 있는 파일은 유지)"
    else
      mkdir -p "$DATA/staging"
      for f in "$OFFLINE"/arduino15/*.json "$OFFLINE"/arduino15/*.sig; do [ -f "$f" ] && { [ -f "$DATA/$(basename "$f")" ] && [ "$DATA/$(basename "$f")" -nt "$f" ] || cp "$f" "$DATA/"; }; done
      [ -d "$OFFLINE/arduino15/staging" ] && cp -Rn "$OFFLINE/arduino15/staging/." "$DATA/staging/" 2>/dev/null || true
    fi
  else
    info "보드 목록 갱신 (core update-index)"
    run "$CLI" ${CFG[@]+"${CFG[@]}"} core update-index || warn "인덱스 갱신 실패 - 인터넷 연결을 확인하세요"
  fi
  CORE_VER="$("$CLI" ${CFG[@]+"${CFG[@]}"} core list 2>/dev/null | awk '$1=="nucode:nrf52"{print $2}' || true)"
  if [ -n "$CORE_VER" ]; then info "보드 패키지 $CORE_ID $CORE_VER: 이미 설치됨"
  else
    info "보드 패키지 $CORE_ID 설치 중... (컴파일러 포함 약 300MB, 몇 분 걸립니다)"
    run "$CLI" ${CFG[@]+"${CFG[@]}"} core install "$CORE_ID" || core_ok=0
    [ "$DRY" = 1 ] || CORE_VER="$("$CLI" ${CFG[@]+"${CFG[@]}"} core list 2>/dev/null | awk '$1=="nucode:nrf52"{print $2}' || true)"
  fi
  if [ "$core_ok" = 1 ]; then ok "보드 패키지 준비: $CORE_ID ${CORE_VER:-(설치 예정)}"; result ok "보드 패키지 $CORE_ID ${CORE_VER:-(설치 예정)}" "FQBN nucode:nrf52:nu40dk"
  else fail "보드 패키지 설치 실패"; result fail "보드 패키지" "위 메시지를 확인하세요"; fi
  if [ "$PLAT" = linux ] && ! id -nG 2>/dev/null | grep -qw dialout; then
    warn "Linux: 시리얼 포트를 쓰려면 한 번만 실행 후 다시 로그인하세요 →  sudo usermod -aG dialout \$USER"
  fi
  # Linux용 보드 패키지는 컴파일 마지막 단계(DFU zip 만들기)에서 PATH의 adafruit-nrfutil을 부른다
  if [ "$PLAT" = linux ] && ! command -v adafruit-nrfutil >/dev/null 2>&1; then
    if command -v pipx >/dev/null 2>&1; then info "adafruit-nrfutil 설치 (pipx)"; run pipx install adafruit-nrfutil || warn "adafruit-nrfutil 설치 실패"
    else warn "Linux: 컴파일·업로드에 adafruit-nrfutil이 필요합니다 →  pipx install adafruit-nrfutil  (또는 pip3 install --user adafruit-nrfutil)"; fi
  fi
fi

# ------------------------------------------------------------------ 4. 서버 빌드
step "MCP 서버 설치·빌드 (server/)"
SERVER_DIR="$ROOT/server"
ENTRY="$SERVER_DIR/dist/index.js"
# npm은 확인을 통과한 Node의 npm-cli.js로 실행 (PATH의 다른 npm을 쓰지 않음)
npm_run() { "$NODE" "$NPM_CLI" "$@"; }
NPM=npm_run
build_ok=1
SDK="$SERVER_DIR/node_modules/@modelcontextprotocol/sdk/package.json"
HIDDEN="$SERVER_DIR/node_modules/.package-lock.json"
if [ -f "$SDK" ] && [ -f "$HIDDEN" ] && { [ ! -f "$SERVER_DIR/package-lock.json" ] || [ ! "$SERVER_DIR/package-lock.json" -nt "$HIDDEN" ]; }; then
  info "패키지: 이미 설치됨 (npm 건너뜀)"
elif [ -n "$OFFLINE" ] && [ -f "$SDK" ]; then
  info "패키지: USB 복사본 사용 (npm 건너뜀)"
else
  SUB=install; [ -f "$SERVER_DIR/package-lock.json" ] && SUB=ci
  info "npm $SUB (처음 한 번은 1~2분 걸립니다)"
  OFFARG=(); [ -n "$OFFLINE" ] && OFFARG=(--offline)
  if ! (cd "$SERVER_DIR" && run "$NPM" "$SUB" --no-audit --no-fund ${OFFARG[@]+"${OFFARG[@]}"}); then
    warn "npm $SUB 실패 - npm install로 다시 시도합니다"
    (cd "$SERVER_DIR" && run "$NPM" install --no-audit --no-fund ${OFFARG[@]+"${OFFARG[@]}"}) || build_ok=0
  fi
fi
if [ "$build_ok" = 1 ]; then
  if [ -d "$SERVER_DIR/node_modules/typescript" ]; then (cd "$SERVER_DIR" && run "$NPM" run build) || build_ok=0
  elif [ -f "$ENTRY" ]; then info "TypeScript가 없어 미리 빌드된 dist를 사용합니다"
  elif [ "$DRY" = 0 ]; then build_ok=0; fi
fi
if [ "$build_ok" = 1 ]; then ok "서버 준비: $ENTRY"; result ok "MCP 서버 빌드" "$ENTRY"; else fail "서버 설치/빌드 실패"; result fail "MCP 서버 빌드" "server 폴더에서 npm ci && npm run build"; fi

# ------------------------------------------------------------------ 5. 프로젝트 폴더
step "학생 프로젝트 폴더"
if [ -z "$PROJECTS_DIR" ]; then
  DOCS="$HOME/Documents"
  IDE_CFG="$HOME/.arduinoIDE/arduino-cli.yaml"
  if [ -f "$IDE_CFG" ]; then
    U="$(grep -E '^[[:space:]]*user:' "$IDE_CFG" | head -n1 | sed -E "s/^[[:space:]]*user:[[:space:]]*//; s/^[\"']//; s/[\"'][[:space:]]*$//" || true)"
    [ -n "$U" ] && [ -d "$(dirname "$U")" ] && DOCS="$(dirname "$U")"
  fi
  [ -d "$DOCS" ] || DOCS="$HOME"
  PROJECTS_DIR="$DOCS/NU40-Projects"
fi
if [ -d "$PROJECTS_DIR" ]; then ok "이미 있음: $PROJECTS_DIR"
elif [ "$DRY" = 1 ]; then dry "폴더 만들기 $PROJECTS_DIR"
else mkdir -p "$PROJECTS_DIR"; ok "만들었습니다: $PROJECTS_DIR"; fi
result ok "프로젝트 폴더" "$PROJECTS_DIR"

# ------------------------------------------------------------------ 6. AI 도구 등록
step "AI 도구에 nu40 서버 등록"
REG="$ROOT/scripts/register-clients.mjs"
SPEC="$CLIENTS"
if [ -z "$SPEC" ] && [ "$DRY" = 0 ] && [ -x "$NODE" ] && [ -r /dev/tty ]; then
  "$NODE" "$REG" --detect
  printf '      번호나 이름을 쉼표로 입력 (엔터 = 설치된 도구 전부, a = 전부, 0 = 건너뛰기): '
  ANS=""; read -r ANS </dev/tty || ANS=""
  ANS="$(echo "$ANS" | tr -d '[:space:]')"
  case "$ANS" in "") SPEC=auto ;; a|all) SPEC=all ;; 0) SPEC=none ;; *) SPEC="$ANS" ;; esac
fi
SPEC="${SPEC:-auto}"
REG_ARGS=("$REG" "--clients=$SPEC" "--projects-dir=$PROJECTS_DIR" "--node=$NODE" "--server=$ENTRY")
[ -n "$CLI_FOR_ENV" ] && REG_ARGS+=("--arduino-cli=$CLI_FOR_ENV")
[ "$DRY" = 1 ] && REG_ARGS+=("--dry-run")
if [ -x "$NODE" ]; then
  if "$NODE" "${REG_ARGS[@]}"; then result ok "AI 앱 설정 등록" "설정 파일에 nu40을 적음 (앱 재시작 필요) · 실제 도구 호출은 미검증 → 앱에서 \"nu40 doctor 실행해줘\""
  else result warn "AI 앱 설정 등록" "일부 도구는 수동 설정 필요 → docs/client-setup.md"; fi
else dry "node ${REG_ARGS[*]}"; result ok "AI 도구 등록" "(설치 예정)"; fi

# ------------------------------------------------------------------ 7. 연결 점검
step "연결 점검 (읽기 전용)"
SMOKE="$SERVER_DIR/test/smoke-client.mjs"
if [ "$NO_SMOKE" = 1 ]; then warn "--no-smoke: 건너뜀"; result skip "연결 점검" "--no-smoke"
elif [ -x "$NODE" ] && [ -f "$ENTRY" ] && [ -f "$SMOKE" ]; then
  if "$NODE" "$SMOKE" --quiet; then result ok "서버 실행·도구 호출 점검 통과" "설치 시험 클라이언트로 확인 - AI 앱 연결과는 별개"; else result fail "서버 실행·도구 호출 점검" "node server/test/smoke-client.mjs 결과를 확인하세요"; fi
else
  [ "$DRY" = 1 ] && dry "node server/test/smoke-client.mjs --quiet" || warn "서버 또는 점검 파일이 없어 건너뜀"
  result warn "MCP 연결 점검" "(건너뜀)"
fi

# ------------------------------------------------------------------ 결과
printf '\n%s==============================================%s\n' "$c_cyan" "$c_off"
printf '%s  NU40 MCP 설치 결과%s%s\n' "$c_cyan" "$([ "$DRY" = 1 ] && echo ' (dry-run)')" "$c_off"
printf '%s==============================================%s\n' "$c_cyan" "$c_off"
for r in "${RESULTS[@]}"; do
  IFS='|' read -r st name detail <<<"$r"
  case "$st" in ok) icon="✅"; col="$c_green" ;; warn) icon="⚠️ "; col="$c_yellow" ;; fail) icon="❌"; col="$c_red" ;; *) icon="➖"; col="$c_dim" ;; esac
  printf '%s%s %s%s\n' "$col" "$icon" "$name" "$c_off"
  [ -n "$detail" ] && printf '     %s%s%s\n' "$c_dim" "$detail" "$c_off"
done
echo ""
echo "Claude Code를 쓴다면 (터미널):"
echo "  claude mcp add --scope user nu40 -- \"$NODE\" \"$ENTRY\""
echo ""
if [ "$FAILS" = 0 ]; then
  printf '%s다음 단계: AI 도구를 완전히 껐다 켜고, 이렇게 말해 보세요 →  "NU40 doctor 실행해줘"%s\n' "$c_green" "$c_off"
  printf '%s  doctor 결과의 "2. AI 앱 연결"이 ✅여야 연결 완료입니다 (설정 등록만으로는 연결 확인이 아님).%s\n' "$c_green" "$c_off"
  printf '%s학생 가이드: docs/student-guide.md%s\n' "$c_green" "$c_off"
  exit 0
else
  printf '%s실패한 항목이 있습니다. 위 메시지를 확인하고 다시 실행하세요 (다시 실행해도 안전합니다).%s\n' "$c_yellow" "$c_off"
  exit 1
fi
