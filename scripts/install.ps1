<#
  NU40 MCP 설치 스크립트 (Windows, 관리자 권한 불필요)

  하는 일
    1. Node.js 20 이상 + npm 찾기 (npm이 실제로 실행되는 설치본만 사용 - AI 앱에 들어 있는 npm 없는 Node는 건너뜀)
       → 없으면 공식 zip(검증된 버전, SHA256 확인) → %LOCALAPPDATA%\Programs\nodejs
    2. arduino-cli 찾기 (Arduino IDE 2.x 내장본 / PATH) → 없으면 공식 zip(검증된 버전) → %LOCALAPPDATA%\Programs\arduino-cli
    3. 누코드 보드 주소 등록(기존 주소 유지) → 인덱스 갱신 → 보드 패키지 nucode:nrf52(검증된 버전) 설치(이미 있으면 건너뜀)
    4. server 폴더에서 npm ci + npm run build (npm은 'node npm-cli.js'로 실행)
    5. <문서>\NU40-Projects 폴더 만들기 (이미 있으면 그대로)
    6. AI 도구 설정에 nu40 서버 등록 (scripts\register-clients.mjs) - '등록'일 뿐, 실제 연결은 앱 재시작 후 doctor로 확인
    7. 서버 실행·도구 호출 점검 (server\test\smoke-client.mjs) 후 영역별 결과 출력

  검증된 버전은 scripts\versions.json 에 있습니다. -Latest 를 주면 최신 버전을 받습니다.
  다시 실행해도 안전합니다: 이미 된 단계는 건너뛰고, 설치 폴더에서 사용자가 고치거나 추가한 파일은
  덮어쓰기 전에 <설치 폴더>.backup-<날짜시간> 에 백업합니다. 설치 기록: <설치 폴더>\.nu40-install.json
  시험용 환경변수: NU40_NODE_HOME, NU40_CLI_HOME (Node·arduino-cli를 설치할 폴더), NU40_NODE (먼저 검사할 node.exe)

  사용법 (PowerShell)
    powershell -ExecutionPolicy Bypass -File scripts\install.ps1
    powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Clients all
    powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Offline E:\NU40-USB\offline
    powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -DryRun

  인터넷 한 줄 설치 (저장소를 %LOCALAPPDATA%\NU40-MCP 에 받아서 설치)
    irm https://raw.githubusercontent.com/Nu-makers/NU40DK_MCP_TEST/main/scripts/install.ps1 -OutFile "$env:TEMP\nu40-install.ps1"; powershell -ExecutionPolicy Bypass -File "$env:TEMP\nu40-install.ps1"

  PATH, 레지스트리는 바꾸지 않습니다. 이 파일은 UTF-8(BOM) 으로 저장해야 Windows PowerShell 5.1에서 한글이 깨지지 않습니다.
#>
param(
  [string]$Clients = "",       # auto | all | claude-desktop,claude-code,cursor,vscode,codex,gemini (비우면 물어봄)
  [string]$Offline = "",       # USB 오프라인 묶음의 offline 폴더 (node\, arduino-cli\, arduino15\)
  [string]$ProjectsDir = "",   # 학생 스케치 폴더 (기본: <문서>\NU40-Projects)
  [string]$InstallDir = "",    # 저장소를 복사해 둘 위치 (USB/한 줄 설치 시 기본: %LOCALAPPDATA%\NU40-MCP)
  [switch]$DryRun,             # 아무것도 바꾸지 않고 할 일만 출력
  [switch]$SkipCore,           # 보드 패키지 설치 건너뛰기
  [switch]$NoSmoke,            # 마지막 연결 점검 건너뛰기
  [switch]$Latest,             # 검증된 버전 대신 최신 Node LTS·arduino-cli·보드 패키지 설치
  [string]$RepoZipUrl = "https://github.com/Nu-makers/NU40DK_MCP_TEST/archive/refs/heads/main.zip"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # Invoke-WebRequest 속도 (5.1)
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
$script:OldOutputEncoding = [Console]::OutputEncoding
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}   # node/arduino-cli 한글 출력 (이 창에서만)

$BoardUrl = "https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json"
$CoreId = "nucode:nrf52"
# -Clients auto,chatgpt 처럼 따옴표 없이 쓰면 PowerShell이 배열로 바꿔 'auto chatgpt'가 된다 → 쉼표 목록으로 되돌린다
if ($Clients) { $Clients = (($Clients -split '[\s,;]+') | Where-Object { $_ }) -join ',' }
$NodeHome = if ($env:NU40_NODE_HOME) { [IO.Path]::GetFullPath($env:NU40_NODE_HOME) } else { Join-Path $env:LOCALAPPDATA "Programs\nodejs" }
$CliHome = if ($env:NU40_CLI_HOME) { [IO.Path]::GetFullPath($env:NU40_CLI_HOME) } else { Join-Path $env:LOCALAPPDATA "Programs\arduino-cli" }
$DefaultInstallDir = Join-Path $env:LOCALAPPDATA "NU40-MCP"
$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$StateName = ".nu40-install.json"
$script:Results = New-Object System.Collections.ArrayList
$script:StepNo = 0
$script:BackupDir = $null
$script:BackupCount = 0
$TotalSteps = 7

# 검증된 버전 (scripts\versions.json). install.ps1만 따로 받은 경우에는 기본값
function Get-NuVersions {
  $f = if ($PSScriptRoot) { Join-Path $PSScriptRoot "versions.json" } else { "" }
  if ($f -and (Test-Path -LiteralPath $f)) {
    try { return (Get-Content -Raw -Encoding UTF8 -LiteralPath $f | ConvertFrom-Json) } catch {}
  }
  return [pscustomobject]@{
    node = [pscustomobject]@{ version = "26.14.0"; min_major = 20 }
    arduino_cli = [pscustomobject]@{ version = "1.6.0" }
    core = [pscustomobject]@{ version = "1.0.2" }
  }
}
$Versions = Get-NuVersions

# ------------------------------------------------------------------ 출력 도우미
function Write-NuStep([string]$Msg) {
  $script:StepNo++
  Write-Host ""
  Write-Host ("[{0}/{1}] {2}" -f $script:StepNo, $TotalSteps, $Msg) -ForegroundColor Cyan
}
function Write-NuInfo([string]$Msg) { Write-Host "      $Msg" }
function Write-NuOk([string]$Msg) { Write-Host "  ✅ $Msg" -ForegroundColor Green }
function Write-NuWarn([string]$Msg) { Write-Host "  ⚠️  $Msg" -ForegroundColor Yellow }
function Write-NuFail([string]$Msg) { Write-Host "  ❌ $Msg" -ForegroundColor Red }
function Write-NuDry([string]$Msg) { Write-Host "      [dry-run] $Msg" -ForegroundColor DarkGray }
# Area: software(설치) / server(서버 실행) / connection(AI 앱 연결) / hardware(보드·배선) - 결과를 영역별로 따로 보여 준다
function Add-NuResult([string]$Status, [string]$Name, [string]$Detail, [string]$Area = "software") {
  [void]$script:Results.Add([pscustomobject]@{ Status = $Status; Name = $Name; Detail = $Detail; Area = $Area })
}

# 외부 프로그램 실행 후 출력 받기 (stderr 포함, 5.1의 NativeCommandError 방지)
function Invoke-NuCapture([string]$Exe, [string[]]$ArgList) {
  $ErrorActionPreference = "Continue"
  $out = & $Exe @ArgList 2>&1 | ForEach-Object { "$_" }
  return [pscustomobject]@{ Code = $LASTEXITCODE; Text = ($out -join "`n") }
}

# 외부 프로그램 실행 (출력은 화면으로). dry-run이면 출력만.
function Invoke-NuRun([string]$Exe, [string[]]$ArgList, [string]$Label = "") {
  $shown = ($ArgList | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join " "
  if ($DryRun) { Write-NuDry "$Label$(Split-Path $Exe -Leaf) $shown"; return 0 }
  $ErrorActionPreference = "Continue"
  & $Exe @ArgList | Out-Host   # 함수 반환값에 섞이지 않도록 화면으로 바로 보냄
  return $LASTEXITCODE
}

function Get-NuDownload([string]$Url, [string]$Dest) {
  $curl = Join-Path $env:SystemRoot "System32\curl.exe"
  if (Test-Path $curl) {
    $ErrorActionPreference = "Continue"
    & $curl -fL --retry 2 --progress-bar -o $Dest $Url | Out-Host
    if ($LASTEXITCODE -eq 0 -and (Test-Path $Dest)) { return }
    Write-NuWarn "curl 실패 (코드 $LASTEXITCODE) - PowerShell로 다시 받습니다"
  }
  Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Dest
}

function Test-NuSha256([string]$File, [string]$SumsFile, [string]$Name) {
  if (-not (Test-Path $SumsFile)) { return $null }
  $line = Get-Content -LiteralPath $SumsFile | Where-Object { $_ -match ("\s\*?" + [regex]::Escape($Name) + "$") } | Select-Object -First 1
  if (-not $line) { return $null }
  $expected = ($line -split "\s+")[0].ToLower()
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $File).Hash.ToLower()
  return ($expected -eq $actual)
}

function Expand-NuZip([string]$Zip, [string]$Dest) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  if (Test-Path $Dest) { Remove-Item -Recurse -Force -LiteralPath $Dest }
  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  [System.IO.Compression.ZipFile]::ExtractToDirectory($Zip, $Dest)
}

function New-NuTempDir([string]$Name) {
  $d = Join-Path ([IO.Path]::GetTempPath()) "nu40-$Name-$Stamp"
  if (-not $DryRun) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
  return $d
}

function Get-NuNodeMajor([string]$Exe) {
  if (-not $Exe -or -not (Test-Path -LiteralPath $Exe)) { return 0 }
  $r = Invoke-NuCapture $Exe @("-v")
  if ($r.Text -match "v(\d+)\.") { return [int]$Matches[1] }
  return 0
}

# 설치 폴더의 파일 해시 (.git, node_modules, server\dist, 설치 기록 제외) - '사용자가 고친 파일'을 찾는 기준
function Get-NuFileHashes([string]$Root) {
  $h = @{}
  if (-not $Root -or -not (Test-Path -LiteralPath $Root)) { return $h }
  $base = (Resolve-Path -LiteralPath $Root).Path.TrimEnd('\')
  $stack = New-Object System.Collections.Stack
  $stack.Push($base)
  while ($stack.Count) {
    $d = $stack.Pop()
    foreach ($it in @(Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue)) {
      $rel = $it.FullName.Substring($base.Length + 1)
      if ($it.PSIsContainer) {
        if ($it.Name -eq ".git" -or $it.Name -eq "node_modules" -or $rel -eq "server\dist") { continue }
        $stack.Push($it.FullName)
      } elseif ($rel -ne $StateName) {
        $h[$rel] = (Get-FileHash -Algorithm SHA256 -LiteralPath $it.FullName).Hash
      }
    }
  }
  return $h
}

# 지난 설치 기록 (.nu40-install.json)
function Read-NuState([string]$Root) {
  $f = Join-Path $Root $StateName
  if (-not (Test-Path -LiteralPath $f)) { return $null }
  try { return (Get-Content -Raw -Encoding UTF8 -LiteralPath $f | ConvertFrom-Json) } catch { return $null }
}

# 저장소 복사 (robocopy, 같은 폴더면 건너뜀).
# 다시 설치할 때: 지난 설치 뒤 사용자가 고친 파일·새로 만든 파일은 덮어쓰기 전에 <설치 폴더>.backup-<날짜시간> 으로 백업하고,
# 새로 만든 파일은 복사가 끝난 뒤 제자리에 되돌려 놓는다.
function Copy-NuRepo([string]$From, [string]$To, [switch]$KeepNodeModules) {
  $xd = @(".git")
  if ($KeepNodeModules) { $xd += "node_modules" }
  $added = @()
  if (Test-Path -LiteralPath $To) {
    $src = Get-NuFileHashes $From
    $dst = Get-NuFileHashes $To
    $prev = @{}
    $st = Read-NuState $To
    if ($st -and $st.files) { foreach ($p in $st.files.PSObject.Properties) { $prev[$p.Name] = $p.Value } }
    $save = @()
    foreach ($rel in $dst.Keys) {
      $mine = $prev.ContainsKey($rel) -and $prev[$rel] -eq $dst[$rel]   # 지난 설치 그대로 (사용자가 안 고침)
      if ($src.ContainsKey($rel)) {
        if ($src[$rel] -ne $dst[$rel] -and -not $mine) { $save += $rel }
      } elseif (-not $mine) {
        $save += $rel
        $added += $rel
      }
    }
    if ($save.Count) {
      $bk = "$($To.TrimEnd('\')).backup-$Stamp"
      Write-NuInfo "$(if ($prev.Count) { '사용자가 고쳤거나 새로 만든 파일' } else { '지난 설치 기록이 없어, 새 버전과 다른 파일' }) $($save.Count)개를 먼저 백업합니다 → $bk"
      foreach ($rel in ($save | Sort-Object | Select-Object -First 8)) { Write-NuInfo "  - $rel" }
      if ($save.Count -gt 8) { Write-NuInfo "  … 외 $($save.Count - 8)개" }
      if (-not $DryRun) {
        foreach ($rel in $save) {
          $dest = Join-Path $bk $rel
          New-Item -ItemType Directory -Force -Path (Split-Path $dest -Parent) | Out-Null
          Copy-Item -LiteralPath (Join-Path $To $rel) -Destination $dest -Force
        }
      }
      $script:BackupDir = $bk
      $script:BackupCount += $save.Count
      $script:BackupWhat = if ($prev.Count) { "사용자가 고쳤거나 만든 파일" } else { "지난 설치 기록이 없어 새 버전과 다른 파일" }
    }
  }
  $robo = @($From, $To, "/MIR", "/XD") + $xd + @("/XF", $StateName, "/R:1", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP")
  if ($DryRun) { Write-NuDry "robocopy $($robo -join ' ')"; return }
  $ErrorActionPreference = "Continue"
  & robocopy.exe @robo | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "저장소 복사 실패 (robocopy 코드 $LASTEXITCODE)" }
  # 사용자가 새로 만든 파일은 제자리로 (백업에도 남아 있음)
  foreach ($rel in $added) {
    $dest = Join-Path $To $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $dest -Parent) | Out-Null
    Copy-Item -LiteralPath (Join-Path $script:BackupDir $rel) -Destination $dest -Force
  }
}

# ------------------------------------------------------------------ 0. 저장소 위치
function Resolve-NuRepo {
  $here = $PSScriptRoot
  $root = if ($here) { Split-Path $here -Parent } else { "" }
  if ($root -and (Test-Path (Join-Path $root "server\package.json"))) { return $root }
  return $null
}

function Invoke-NuBootstrap {
  # 저장소 없이 install.ps1만 받은 경우: GitHub에서 저장소 zip을 받아 설치 폴더에 풀고 그 안의 install.ps1 실행
  $target = if ($InstallDir) { $InstallDir } else { $DefaultInstallDir }
  Write-Host "NU40 MCP 저장소를 내려받아 설치합니다 → $target" -ForegroundColor Cyan
  if ($DryRun) {
    Write-NuDry "다운로드 $RepoZipUrl"
    Write-NuDry "압축 해제 → $target (기존 server\node_modules 유지)"
    Write-NuDry "$target\scripts\install.ps1 -DryRun 실행"
    return 0
  }
  $tmp = New-NuTempDir "repo"
  $zip = Join-Path $tmp "repo.zip"
  Get-NuDownload $RepoZipUrl $zip
  Expand-NuZip $zip (Join-Path $tmp "x")
  $top = Get-ChildItem -Directory (Join-Path $tmp "x") | Select-Object -First 1
  if (-not $top -or -not (Test-Path (Join-Path $top.FullName "server\package.json"))) { throw "내려받은 zip에 server\package.json이 없습니다: $RepoZipUrl" }
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Copy-NuRepo $top.FullName $target -KeepNodeModules
  Remove-Item -Recurse -Force -LiteralPath $tmp -ErrorAction SilentlyContinue
  $fwd = @{}
  if ($Clients) { $fwd.Clients = $Clients }
  if ($Offline) { $fwd.Offline = $Offline }
  if ($ProjectsDir) { $fwd.ProjectsDir = $ProjectsDir }
  if ($SkipCore) { $fwd.SkipCore = $true }
  if ($NoSmoke) { $fwd.NoSmoke = $true }
  if ($Latest) { $fwd.Latest = $true }
  $fwd.InstallDir = $target
  & (Join-Path $target "scripts\install.ps1") @fwd
  return $LASTEXITCODE
}

# ------------------------------------------------------------------ 1. Node.js
# npm-cli.js 위치: 공식 Windows zip/설치본은 <node 폴더>\node_modules\npm\bin\npm-cli.js
function Get-NuNpmCli([string]$NodeExe) {
  $dir = Split-Path $NodeExe -Parent
  foreach ($c in @((Join-Path $dir "node_modules\npm\bin\npm-cli.js"), (Join-Path (Split-Path $dir -Parent) "lib\node_modules\npm\bin\npm-cli.js"))) {
    if (Test-Path -LiteralPath $c) { return $c }
  }
  return $null
}

# Node.js 후보 검사: 20 이상 + npm이 실제로 실행되어야 통과
# (AI 앱에 들어 있는 Node는 npm이 없어 빌드가 실패한다 - 외부 검증 피드백 P0-1)
function Test-NuNodeCandidate([string]$Exe) {
  $major = Get-NuNodeMajor $Exe
  $min = [int]$Versions.node.min_major
  if ($major -lt $min) { return [pscustomobject]@{ Ok = $false; Exe = $Exe; Why = $(if ($major) { "v$major - $min 미만" } else { "실행 안 됨" }) } }
  $npmCli = Get-NuNpmCli $Exe
  if (-not $npmCli) { return [pscustomobject]@{ Ok = $false; Exe = $Exe; Why = "npm 없음" } }
  $r = Invoke-NuCapture $Exe @($npmCli, "-v")
  if ($r.Code -ne 0 -or $r.Text -notmatch "(?m)^\s*\d+\.\d+\.\d+\s*$") { return [pscustomobject]@{ Ok = $false; Exe = $Exe; Why = "npm 실행 실패" } }
  $ver = (Invoke-NuCapture $Exe @("-v")).Text.Trim()
  $npmVer = ([regex]::Match($r.Text, "\d+\.\d+\.\d+")).Value
  return [pscustomobject]@{ Ok = $true; Exe = (Resolve-Path -LiteralPath $Exe).Path; Major = $major; Version = $ver; NpmCli = $npmCli; NpmVersion = $npmVer }
}

# 쓸 수 있는 기존 설치본을 먼저 찾는다 (PATH의 node 전부 → NU40 설치 폴더 → Program Files)
function Find-NuNode {
  $cands = New-Object System.Collections.ArrayList
  if ($env:NU40_NODE) { [void]$cands.Add($env:NU40_NODE) }
  foreach ($cmd in @(Get-Command node -All -CommandType Application -ErrorAction SilentlyContinue)) { if ($cmd.Source) { [void]$cands.Add($cmd.Source) } }
  [void]$cands.Add((Join-Path $NodeHome "node.exe"))
  if ($env:ProgramFiles) { [void]$cands.Add((Join-Path $env:ProgramFiles "nodejs\node.exe")) }
  $script:NodeRejected = @()
  $seen = @{}
  foreach ($c in $cands) {
    if (-not $c -or -not (Test-Path -LiteralPath $c)) { continue }
    $key = (Resolve-Path -LiteralPath $c).Path.ToLower()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    $t = Test-NuNodeCandidate $c
    if ($t.Ok) { return $t }
    $script:NodeRejected += "$c ($($t.Why))"
  }
  return $null
}

function Install-NuNode {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64" -or $env:PROCESSOR_ARCHITEW6432 -eq "ARM64") { "arm64" } else { "x64" }
  $zip = $null; $sums = $null; $name = $null
  if ($Offline) {
    $f = Get-ChildItem -Path (Join-Path $Offline "node") -Filter "node-v*-win-$arch.zip" -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $f) { throw "오프라인 폴더에 node-v*-win-$arch.zip 이 없습니다: $Offline\node" }
    $zip = $f.FullName; $name = $f.Name; $sums = Join-Path $f.DirectoryName "SHASUMS256.txt"
    Write-NuInfo "USB에서 설치: $name"
  } else {
    $want = if ($Latest) { $null } else { "v" + $Versions.node.version }
    Write-NuInfo "nodejs.org에서 버전을 확인합니다..."
    $index = Invoke-RestMethod -UseBasicParsing -Uri "https://nodejs.org/dist/index.json"
    $rel = $null
    if ($want) {
      $rel = $index | Where-Object { $_.version -eq $want -and ($_.files -contains "win-$arch-zip") } | Select-Object -First 1
      if (-not $rel) { Write-NuWarn "검증된 버전 $want 을 찾지 못해 최신 LTS를 받습니다" }
    }
    if (-not $rel) { $rel = $index | Where-Object { $_.lts -and ($_.files -contains "win-$arch-zip") } | Select-Object -First 1 }
    if (-not $rel) { throw "Node.js 버전을 찾지 못했습니다" }
    $v = $rel.version; $name = "node-$v-win-$arch.zip"
    Write-NuInfo "Node.js $v $(if ($v -eq $want) { '(검증된 버전)' } else { '(최신 LTS)' }) 내려받는 중... (약 35MB)"
    if ($DryRun) { Write-NuDry "다운로드 https://nodejs.org/dist/$v/$name + SHASUMS256.txt, SHA256 확인, $NodeHome 에 풀기"; return (Join-Path $NodeHome "node.exe") }
    $tmp = New-NuTempDir "node"
    $zip = Join-Path $tmp $name; $sums = Join-Path $tmp "SHASUMS256.txt"
    Get-NuDownload "https://nodejs.org/dist/$v/$name" $zip
    Get-NuDownload "https://nodejs.org/dist/$v/SHASUMS256.txt" $sums
  }
  if ($DryRun) { Write-NuDry "SHA256 확인 후 $NodeHome 에 풀기"; return (Join-Path $NodeHome "node.exe") }
  $check = Test-NuSha256 $zip $sums $name
  if ($check -eq $false) { throw "Node.js 파일의 SHA256이 맞지 않습니다. 파일이 손상되었을 수 있습니다: $zip" }
  if ($null -eq $check) { Write-NuWarn "SHASUMS256.txt가 없어 SHA256 확인을 건너뜁니다" } else { Write-NuInfo "SHA256 확인 완료" }
  $x = New-NuTempDir "node-x"
  Expand-NuZip $zip $x
  $inner = Get-ChildItem -Directory $x | Select-Object -First 1
  if (Test-Path $NodeHome) {
    $old = "$NodeHome.old-$Stamp"
    Write-NuInfo "기존 폴더를 보관합니다: $old"
    Move-Item -LiteralPath $NodeHome -Destination $old
  }
  New-Item -ItemType Directory -Force -Path (Split-Path $NodeHome -Parent) | Out-Null
  Move-Item -LiteralPath $inner.FullName -Destination $NodeHome
  return (Join-Path $NodeHome "node.exe")
}

# ------------------------------------------------------------------ 2. arduino-cli
function Find-NuArduinoCli {
  $ideRel = "resources\app\lib\backend\resources\arduino-cli.exe"
  $list = @()
  if ($env:NU40_ARDUINO_CLI) { $list += [pscustomobject]@{ Path = $env:NU40_ARDUINO_CLI; Kind = "env" } }
  $cmd = Get-Command arduino-cli -ErrorAction SilentlyContinue
  if ($cmd) { $list += [pscustomobject]@{ Path = $cmd.Source; Kind = "path" } }
  foreach ($base in @($env:ProgramFiles, (Join-Path $env:LOCALAPPDATA "Programs"), ${env:ProgramFiles(x86)})) {
    if ($base) { $list += [pscustomobject]@{ Path = (Join-Path $base "Arduino IDE\$ideRel"); Kind = "ide" } }
  }
  $list += [pscustomobject]@{ Path = (Join-Path $CliHome "arduino-cli.exe"); Kind = "nu40" }
  foreach ($c in $list) { if ($c.Path -and (Test-Path -LiteralPath $c.Path)) { return $c } }
  return $null
}

function Install-NuArduinoCli {
  $zip = $null; $sums = $null; $name = $null
  if ($Offline) {
    $f = Get-ChildItem -Path (Join-Path $Offline "arduino-cli") -Filter "arduino-cli_*_Windows_64bit.zip" -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $f) { throw "오프라인 폴더에 arduino-cli_*_Windows_64bit.zip 이 없습니다: $Offline\arduino-cli" }
    $zip = $f.FullName; $name = $f.Name
    $sums = Get-ChildItem -Path $f.DirectoryName -Filter "*checksums.txt" | Select-Object -First 1 | ForEach-Object { $_.FullName }
    Write-NuInfo "USB에서 설치: $name"
  } else {
    $ver = $null
    if (-not $Latest -and $Versions.arduino_cli.version) { $ver = [string]$Versions.arduino_cli.version }
    else {
      try {
        $rel = Invoke-RestMethod -UseBasicParsing -Uri "https://api.github.com/repos/arduino/arduino-cli/releases/latest" -Headers @{ "User-Agent" = "nu40-installer" }
        $ver = $rel.tag_name.TrimStart("v")
      } catch { Write-NuWarn "GitHub에서 최신 버전을 확인하지 못했습니다 (latest 주소 사용, SHA256 확인 생략)" }
    }
    if ($ver) {
      $name = "arduino-cli_${ver}_Windows_64bit.zip"
      $url = "https://downloads.arduino.cc/arduino-cli/$name"
      $sumUrl = "https://github.com/arduino/arduino-cli/releases/download/v$ver/$ver-checksums.txt"
    } else {
      $name = "arduino-cli_latest_Windows_64bit.zip"
      $url = "https://downloads.arduino.cc/arduino-cli/$name"; $sumUrl = $null
    }
    Write-NuInfo "arduino-cli $ver 내려받는 중... (약 15MB)"
    if ($DryRun) { Write-NuDry "다운로드 $url, SHA256 확인, $CliHome 에 풀기"; return (Join-Path $CliHome "arduino-cli.exe") }
    $tmp = New-NuTempDir "cli"
    $zip = Join-Path $tmp $name
    Get-NuDownload $url $zip
    if ($sumUrl) { $sums = Join-Path $tmp "checksums.txt"; try { Get-NuDownload $sumUrl $sums } catch { $sums = $null } }
  }
  if ($DryRun) { Write-NuDry "$CliHome 에 풀기"; return (Join-Path $CliHome "arduino-cli.exe") }
  if ($sums) {
    $check = Test-NuSha256 $zip $sums $name
    if ($check -eq $false) { throw "arduino-cli 파일의 SHA256이 맞지 않습니다: $zip" }
    if ($check) { Write-NuInfo "SHA256 확인 완료" }
  }
  $x = New-NuTempDir "cli-x"
  Expand-NuZip $zip $x
  New-Item -ItemType Directory -Force -Path $CliHome | Out-Null
  Copy-Item -Force -LiteralPath (Join-Path $x "arduino-cli.exe") -Destination (Join-Path $CliHome "arduino-cli.exe")
  return (Join-Path $CliHome "arduino-cli.exe")
}

# ------------------------------------------------------------------ 3. 보드 패키지
function Get-NuCliDataDir([string]$Cli, [string[]]$Cfg) {
  $r = Invoke-NuCapture $Cli ($Cfg + @("config", "dump", "--format", "json"))
  try {
    $j = $r.Text | ConvertFrom-Json
    $c = if ($j.config) { $j.config } else { $j }
    if ($c.directories.data) { return $c.directories.data }
  } catch {}
  return (Join-Path $env:LOCALAPPDATA "Arduino15")
}

function Install-NuCore([string]$Cli) {
  $ideCfg = Join-Path $HOME ".arduinoIDE\arduino-cli.yaml"
  $cfg = @()
  if ($env:NU40_ARDUINO_CONFIG -and (Test-Path $env:NU40_ARDUINO_CONFIG)) { $cfg = @("--config-file", $env:NU40_ARDUINO_CONFIG) }
  elseif (Test-Path $ideCfg) { $cfg = @("--config-file", $ideCfg); Write-NuInfo "Arduino IDE 설정을 함께 씁니다: $ideCfg" }
  else {
    $defCfg = Join-Path $env:LOCALAPPDATA "Arduino15\arduino-cli.yaml"
    if (-not (Test-Path $defCfg)) {
      Write-NuInfo "arduino-cli 설정 파일을 만듭니다: $defCfg"
      [void](Invoke-NuRun $Cli @("config", "init"))
    }
  }

  # (a) 보드 주소 등록 - 기존 주소는 그대로 둠
  $dump = (Invoke-NuCapture $Cli ($cfg + @("config", "dump"))).Text
  if ($dump -match [regex]::Escape($BoardUrl)) { Write-NuInfo "누코드 보드 주소: 이미 등록됨" }
  else {
    Write-NuInfo "누코드 보드 주소 등록"
    $code = Invoke-NuRun $Cli ($cfg + @("config", "add", "board_manager.additional_urls", $BoardUrl))
    if ($code -ne 0) { throw "보드 주소 등록 실패 (코드 $code)" }
  }

  # (b) 오프라인: 인덱스와 내려받은 파일(staging)을 Arduino15에 복사
  $data = Get-NuCliDataDir $Cli $cfg
  if ($Offline) {
    $src = Join-Path $Offline "arduino15"
    if (-not (Test-Path $src)) { throw "오프라인 폴더에 arduino15 폴더가 없습니다: $src" }
    Write-NuInfo "USB에서 보드 패키지 파일 복사 → $data"
    if ($DryRun) { Write-NuDry "$src\*.json(.sig) 와 staging\ 을 $data 로 복사 (이미 있는 파일은 유지)" }
    else {
      New-Item -ItemType Directory -Force -Path $data | Out-Null
      $ErrorActionPreference = "Continue"
      # 인덱스(*.json, *.sig): 이 PC에 없거나 USB 쪽이 더 새것일 때만 복사
      & robocopy.exe $src $data "*.json" "*.sig" /XO /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "인덱스 복사 실패 (robocopy 코드 $LASTEXITCODE)" }
      if (Test-Path (Join-Path $src "staging")) {
        & robocopy.exe (Join-Path $src "staging") (Join-Path $data "staging") /E /XC /XN /XO /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "staging 복사 실패 (robocopy 코드 $LASTEXITCODE)" }
      }
    }
  } else {
    Write-NuInfo "보드 목록 갱신 (core update-index)"
    $code = Invoke-NuRun $Cli ($cfg + @("core", "update-index"))
    if ($code -ne 0) { Write-NuWarn "인덱스 갱신 실패 (코드 $code) - 인터넷 연결을 확인하세요. 기존 목록으로 계속합니다" }
  }

  # (c) 보드 패키지 설치
  $list = (Invoke-NuCapture $Cli ($cfg + @("core", "list"))).Text
  if ($list -match "(?m)^nucode:nrf52\s+(\S+)") {
    $script:CoreVersion = $Matches[1]
    Write-NuInfo "보드 패키지 $CoreId $($Matches[1]): 이미 설치됨 (그대로 둠)"
    return
  }
  $spec = if ($Latest) { $CoreId } else { "$CoreId@$($Versions.core.version)" }
  Write-NuInfo "보드 패키지 $spec 설치 중... (컴파일러 포함 약 300MB, 몇 분 걸립니다)"
  $code = Invoke-NuRun $Cli ($cfg + @("core", "install", $spec))
  if ($code -ne 0 -and $spec -ne $CoreId) {
    Write-NuWarn "검증된 버전($spec) 설치 실패 - 최신 버전으로 다시 시도합니다"
    $code = Invoke-NuRun $Cli ($cfg + @("core", "install", $CoreId))
  }
  if ($code -ne 0) { throw "보드 패키지 설치 실패 (코드 $code)" }
  if (-not $DryRun) {
    $list = (Invoke-NuCapture $Cli ($cfg + @("core", "list"))).Text
    if ($list -match "(?m)^nucode:nrf52\s+(\S+)") { $script:CoreVersion = $Matches[1] }
  }
}

# ------------------------------------------------------------------ 5. 프로젝트 폴더
function Get-NuProjectsDir {
  if ($ProjectsDir) { return [IO.Path]::GetFullPath($ProjectsDir) }
  # 서버(core/paths.ts)와 같은 규칙: Arduino IDE 스케치북의 상위(=문서) 폴더, 없으면 [문서]
  $ideCfg = Join-Path $HOME ".arduinoIDE\arduino-cli.yaml"
  if (Test-Path $ideCfg) {
    $txt = [IO.File]::ReadAllText($ideCfg, [Text.Encoding]::UTF8)
    if ($txt -match "(?m)^\s*user:\s*(.+)$") {
      $user = $Matches[1].Trim().Trim('"', "'")
      $docs = Split-Path $user -Parent
      if ($docs -and (Test-Path -LiteralPath $docs)) { return (Join-Path $docs "NU40-Projects") }
    }
  }
  $docs = [Environment]::GetFolderPath("MyDocuments")
  if (-not $docs) { $docs = $HOME }
  return (Join-Path $docs "NU40-Projects")
}

# ------------------------------------------------------------------ 메인
function Invoke-NuInstall {
  Write-Host ""
  Write-Host "==============================================" -ForegroundColor Cyan
  Write-Host "  NU40 MCP 설치 (NU40DK + AI 코딩 도우미)" -ForegroundColor Cyan
  if ($DryRun) { Write-Host "  dry-run: 아무것도 바꾸지 않고 할 일만 보여줍니다" -ForegroundColor DarkGray }
  Write-Host "==============================================" -ForegroundColor Cyan

  $repo = Resolve-NuRepo
  if (-not $repo) { return (Invoke-NuBootstrap) }
  Write-Host "검증된 버전: Node v$($Versions.node.version) · arduino-cli $($Versions.arduino_cli.version) · $CoreId $($Versions.core.version)$(if ($Latest) { '  (-Latest: 새로 받는 것은 최신 버전)' })"

  # USB 묶음 자동 감지: <저장소>\..\offline
  if (-not $Offline) {
    $auto = Join-Path (Split-Path $repo -Parent) "offline"
    if (Test-Path (Join-Path $auto "arduino15")) { $script:Offline = (Resolve-Path $auto).Path; Write-Host "USB 오프라인 묶음을 찾았습니다: $script:Offline" }
  }
  if ($Offline) { $script:Offline = [IO.Path]::GetFullPath($Offline) }

  # 설치 위치: USB나 오프라인 묶음에서 실행하면 로컬로 복사 (AI 도구 설정이 USB를 가리키지 않게)
  $root = $repo
  $removable = $false
  try { $removable = ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($repo))).DriveType -eq "Removable" } catch {}
  $target = $null
  if ($InstallDir) { $target = [IO.Path]::GetFullPath($InstallDir) }
  elseif ($Offline -or $removable) { $target = $DefaultInstallDir }
  if ($target -and ($target.TrimEnd("\") -ne $repo.TrimEnd("\"))) {
    Write-Host ""
    Write-Host "저장소를 이 PC로 복사합니다: $repo → $target"
    Copy-NuRepo $repo $target
    if (-not $DryRun) { $root = $target }
  }
  Write-Host "설치 폴더: $root"
  $prevState = Read-NuState $root
  if ($prevState) {
    $prevFail = @($prevState.steps | Where-Object { $_.status -eq "fail" } | ForEach-Object { $_.name })
    Write-Host "지난 설치: $($prevState.installed_at)$(if ($prevFail.Count) { ' - 실패했던 단계: ' + ($prevFail -join ', ') + ' (이번에 다시 시도)' } else { ' - 모두 성공 (이미 된 단계는 건너뜀)' })"
  }

  # 1. Node.js -----------------------------------------------------------
  Write-NuStep "Node.js 20 이상 + npm 확인"
  $node = Find-NuNode
  foreach ($rj in $script:NodeRejected) { Write-NuInfo "쓰지 않음: $rj" }
  if ($node) {
    Write-NuOk "기존 설치본 사용: Node.js $($node.Version) + npm $($node.NpmVersion) ($($node.Exe))"
  } else {
    try {
      $exe = Install-NuNode
      if ($DryRun) {
        $node = [pscustomobject]@{ Exe = $exe; Version = "(설치 예정)"; NpmCli = (Join-Path (Split-Path $exe -Parent) "node_modules\npm\bin\npm-cli.js"); NpmVersion = "(설치 예정)" }
      } else {
        $node = Test-NuNodeCandidate $exe
        if (-not $node.Ok) { throw "설치한 Node.js를 쓸 수 없습니다: $exe ($($node.Why))" }
      }
      Write-NuOk "Node.js 설치 완료: $($node.Version) + npm $($node.NpmVersion) ($($node.Exe))"
    } catch {
      Write-NuFail "Node.js 설치 실패: $($_.Exception.Message)"
      Add-NuResult "fail" "Node.js + npm" $_.Exception.Message
      return 1
    }
  }
  $nodeExe = $node.Exe
  $npmCli = $node.NpmCli
  $nodeDir = Split-Path $nodeExe -Parent
  $env:Path = "$nodeDir;$env:Path"   # 이 창에서만 (사용자 PATH는 바꾸지 않음)
  $nodeNote = if ($DryRun -or $node.Version -eq "v$($Versions.node.version)") { "" } else { " · 검증 버전 v$($Versions.node.version)과 다르지만 20 이상이라 그대로 사용" }
  Add-NuResult "ok" "Node.js $($node.Version) + npm $($node.NpmVersion)" "$nodeExe$nodeNote"

  # 2. arduino-cli ---------------------------------------------------------
  Write-NuStep "arduino-cli 확인"
  $cliPath = $null; $cliForEnv = $null
  $found = Find-NuArduinoCli
  if ($found) {
    $cliPath = (Resolve-Path -LiteralPath $found.Path).Path
    $kind = @{ env = "NU40_ARDUINO_CLI"; path = "PATH"; ide = "Arduino IDE 내장"; nu40 = "NU40 설치본" }[$found.Kind]
    Write-NuOk "arduino-cli 사용 ($kind): $cliPath"
    if ($found.Kind -eq "nu40" -or $found.Kind -eq "env") { $cliForEnv = $cliPath }
  } else {
    try {
      $cliPath = Install-NuArduinoCli
      $cliForEnv = $cliPath
      Write-NuOk "arduino-cli 설치 완료: $cliPath"
    } catch {
      Write-NuFail "arduino-cli 설치 실패: $($_.Exception.Message)"
      Add-NuResult "fail" "arduino-cli" $_.Exception.Message
    }
  }
  $cliVer = $null
  if ($cliPath) {
    $cliVer = if (Test-Path $cliPath) { ((Invoke-NuCapture $cliPath @("version")).Text -replace "(?s).*Version:\s*(\S+).*", '$1') } else { "(설치 예정)" }
    $okVers = @([string]$Versions.arduino_cli.version) + @($Versions.arduino_cli.also_verified)
    $cliNote = if ($DryRun -or ($okVers -contains $cliVer)) { "" } else { " · 검증 버전 $($Versions.arduino_cli.version)과 다름 (기존 설치본 그대로 사용)" }
    Add-NuResult "ok" "arduino-cli $cliVer" "$cliPath$cliNote"
  }

  # 3. 보드 패키지 ---------------------------------------------------------
  Write-NuStep "누코드 보드 패키지 ($CoreId)"
  if ($SkipCore) { Write-NuWarn "-SkipCore: 건너뜀"; Add-NuResult "skip" "보드 패키지" "-SkipCore" }
  elseif (-not $cliPath -or (-not $DryRun -and -not (Test-Path $cliPath))) { Write-NuWarn "arduino-cli가 없어 건너뜀"; Add-NuResult "fail" "보드 패키지" "arduino-cli 없음" }
  elseif ($DryRun -and -not (Test-Path $cliPath)) { Write-NuDry "arduino-cli 설치 후 보드 주소 등록 → core update-index → core install $CoreId"; Add-NuResult "ok" "보드 패키지" "(설치 예정)" }
  else {
    try {
      $script:CoreVersion = $null
      Install-NuCore $cliPath
      $v = if ($script:CoreVersion) { $script:CoreVersion } else { "(설치 예정)" }
      Write-NuOk "보드 패키지 준비: $CoreId $v"
      $coreNote = if (-not $script:CoreVersion -or $script:CoreVersion -eq $Versions.core.version) { "" } else { " · 검증 버전 $($Versions.core.version)과 다름 (그대로 둠. 맞추려면: arduino-cli core install $CoreId@$($Versions.core.version))" }
      Add-NuResult "ok" "보드 패키지 $CoreId $v" "FQBN nucode:nrf52:nu40dk$coreNote"
    } catch {
      Write-NuFail "$($_.Exception.Message)"
      Add-NuResult "fail" "보드 패키지" $_.Exception.Message
    }
  }

  # 4. 서버 빌드 -----------------------------------------------------------
  Write-NuStep "MCP 서버 설치·빌드 (server\)"
  $serverDir = Join-Path $root "server"
  $entry = Join-Path $serverDir "dist\index.js"
  # npm은 확인을 통과한 Node와 같은 폴더의 npm-cli.js로 실행 (PATH의 다른 npm.cmd를 쓰지 않음)
  try {
    $sdk = Join-Path $serverDir "node_modules\@modelcontextprotocol\sdk\package.json"
    $lock = Join-Path $serverDir "package-lock.json"
    $hidden = Join-Path $serverDir "node_modules\.package-lock.json"
    $fresh = (Test-Path $sdk) -and (Test-Path $hidden) -and (-not (Test-Path $lock) -or ((Get-Item $hidden).LastWriteTime -ge (Get-Item $lock).LastWriteTime))
    if ($fresh -or ($Offline -and (Test-Path $sdk))) {
      Write-NuInfo "패키지: 이미 설치됨 (npm 건너뜀)"
    } else {
      $sub = if (Test-Path $lock) { "ci" } else { "install" }
      Write-NuInfo "npm $sub (처음 한 번은 1~2분 걸립니다)"
      Push-Location $serverDir
      try {
        $offArgs = if ($Offline) { @("--offline") } else { @() }
        $code = Invoke-NuRun $nodeExe (@($npmCli, $sub, "--no-audit", "--no-fund") + $offArgs) "npm: "
        if ($code -ne 0 -and $sub -eq "ci") {
          Write-NuWarn "npm ci 실패 - npm install로 다시 시도합니다"
          $code = Invoke-NuRun $nodeExe (@($npmCli, "install", "--no-audit", "--no-fund") + $offArgs) "npm: "
        }
      } finally { Pop-Location }
      if ($code -ne 0) { throw "npm 패키지 설치 실패 (코드 $code)" }
    }
    if (Test-Path (Join-Path $serverDir "node_modules\typescript")) {
      Push-Location $serverDir
      try { $code = Invoke-NuRun $nodeExe @($npmCli, "run", "build") "npm: " } finally { Pop-Location }
      if ($code -ne 0) { throw "빌드 실패 (npm run build 코드 $code)" }
    } elseif (Test-Path $entry) {
      Write-NuInfo "TypeScript가 없어 미리 빌드된 dist를 사용합니다"
    } elseif (-not $DryRun) { throw "빌드 도구(typescript)도, 미리 빌드된 dist\index.js도 없습니다" }
    Write-NuOk "서버 준비: $entry"
    Add-NuResult "ok" "MCP 서버 빌드" $entry
  } catch {
    Write-NuFail $_.Exception.Message
    Add-NuResult "fail" "MCP 서버 빌드" $_.Exception.Message
  }

  # 5. 프로젝트 폴더 -------------------------------------------------------
  Write-NuStep "학생 프로젝트 폴더"
  $proj = Get-NuProjectsDir
  if (Test-Path -LiteralPath $proj) { Write-NuOk "이미 있음: $proj" }
  elseif ($DryRun) { Write-NuDry "폴더 만들기 $proj" }
  else { New-Item -ItemType Directory -Force -Path $proj | Out-Null; Write-NuOk "만들었습니다: $proj" }
  Add-NuResult "ok" "프로젝트 폴더" $proj

  # 6. AI 도구 등록 --------------------------------------------------------
  Write-NuStep "AI 도구 설정에 nu40 서버 등록"
  $reg = Join-Path $root "scripts\register-clients.mjs"
  $spec = $Clients
  if (-not $spec -and -not $DryRun -and (Test-Path $nodeExe)) {
    # 어떤 도구를 연결할지 묻기 (Read-Host가 안 되는 환경이면 설치된 도구 전부)
    & $nodeExe $reg "--detect" | Out-Host
    try { $ans = ([string](Read-Host "      번호나 이름을 쉼표로 입력 (엔터 = 설치된 도구 전부, a = 전부, 0 = 건너뛰기)")).Trim() } catch { $ans = "" }
    if ($ans -eq "") { $spec = "auto" }
    elseif ($ans -match "^(a|all)$") { $spec = "all" }
    elseif ($ans -eq "0") { $spec = "none" }
    else { $spec = $ans -replace "\s+", "" }
  }
  if (-not $spec) { $spec = "auto" }
  $regArgs = @($reg, "--clients=$spec", "--projects-dir=$proj", "--node=$nodeExe", "--server=$entry")
  if ($cliForEnv) { $regArgs += "--arduino-cli=$cliForEnv" }
  if ($DryRun) { $regArgs += "--dry-run" }
  if (Test-Path $nodeExe) {
    $ErrorActionPreference = "Continue"
    & $nodeExe @regArgs | Out-Host
    $code = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($spec -eq "none") { Add-NuResult "skip" "AI 앱 설정 등록" "건너뜀 (-Clients none)" "connection" }
    elseif ($code -eq 0) { Add-NuResult "ok" "AI 앱 설정 등록" "설정 파일에 nu40을 적었습니다 (앱을 다시 시작해야 적용)" "connection" }
    else { Add-NuResult "warn" "AI 앱 설정 등록" "일부 도구는 수동 설정 필요 → docs\client-setup.md" "connection" }
  } else {
    Write-NuDry "node register-clients.mjs $($regArgs[1..($regArgs.Count-1)] -join ' ')"
    Add-NuResult "ok" "AI 앱 설정 등록" "(설치 예정)" "connection"
  }
  if ($spec -ne "none") {
    Add-NuResult "info" "AI 앱 → nu40 실제 도구 호출" "미검증 - AI 앱을 완전히 종료했다가 다시 켜고 `"nu40 doctor 실행해줘`" → doctor의 '2. AI 앱 연결'이 ✅면 연결 완료 (상태 보기: node scripts\register-clients.mjs --status)" "connection"
  }

  # 7. 연결 점검 -----------------------------------------------------------
  Write-NuStep "서버 실행·도구 호출 점검 (읽기 전용)"
  $smoke = Join-Path $serverDir "test\smoke-client.mjs"
  if ($NoSmoke) { Write-NuWarn "-NoSmoke: 건너뜀"; Add-NuResult "skip" "연결 점검" "-NoSmoke" }
  elseif ((Test-Path $nodeExe) -and (Test-Path $entry) -and (Test-Path $smoke)) {
    $ErrorActionPreference = "Continue"
    & $nodeExe $smoke "--quiet" | Out-Host
    $code = $LASTEXITCODE
    $ErrorActionPreference = "Stop"
    if ($code -eq 0) { Add-NuResult "ok" "서버 실행·도구 호출 점검 통과" "설치 프로그램의 시험 클라이언트(nu40-smoke)로 확인 - AI 앱 연결과는 별개" "server" }
    else { Add-NuResult "fail" "서버 실행·도구 호출 점검" "node server\test\smoke-client.mjs 결과를 확인하세요" "server" }
  } else {
    if ($DryRun) { Write-NuDry "node server\test\smoke-client.mjs --quiet" } else { Write-NuWarn "서버 또는 점검 파일이 없어 건너뜀" }
    Add-NuResult ($(if ($DryRun) { "ok" } else { "warn" })) "서버 실행·도구 호출 점검" "(건너뜀)" "server"
  }
  Add-NuResult "info" "보드·센서·배선" "설치 단계에서는 확인하지 않음 → AI 앱에서 doctor(보드 연결), 배선은 사진·serial_read로 확인" "hardware"

  # 설치 기록: 다음 실행 때 '이미 된 단계'와 '사용자가 고친 파일'을 판단하는 기준
  if (-not $DryRun) {
    try {
      $state = [ordered]@{
        installed_at = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
        verified_versions = [ordered]@{ node = $Versions.node.version; arduino_cli = $Versions.arduino_cli.version; core = $Versions.core.version }
        latest_mode = [bool]$Latest
        node = [ordered]@{ exe = $nodeExe; version = $node.Version; npm = $node.NpmVersion }
        arduino_cli = [ordered]@{ path = $cliPath; version = $cliVer }
        core = $script:CoreVersion
        steps = @($script:Results | ForEach-Object { [ordered]@{ area = $_.Area; status = $_.Status; name = $_.Name; detail = $_.Detail } })
        backup = $script:BackupDir
        files = (Get-NuFileHashes $root)
      }
      [IO.File]::WriteAllText((Join-Path $root $StateName), ($state | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding($false)))
    } catch { Write-NuWarn "설치 기록($StateName)을 쓰지 못했습니다: $($_.Exception.Message)" }
  }

  # 결과 -------------------------------------------------------------------
  Write-Host ""
  Write-Host "==============================================" -ForegroundColor Cyan
  Write-Host "  NU40 MCP 설치 결과$(if ($DryRun) { ' (dry-run)' })" -ForegroundColor Cyan
  Write-Host "==============================================" -ForegroundColor Cyan
  $fail = 0
  $areas = [ordered]@{ software = "소프트웨어 (설치)"; server = "서버 실행"; connection = "AI 앱 연결"; hardware = "하드웨어 (보드·배선)" }
  foreach ($a in $areas.Keys) {
    $rs = @($script:Results | Where-Object { $_.Area -eq $a })
    if (-not $rs.Count) { continue }
    Write-Host $areas[$a] -ForegroundColor Cyan
    foreach ($r in $rs) {
      $icon = @{ ok = "✅"; warn = "⚠️ "; fail = "❌"; skip = "➖"; info = "⚪" }[$r.Status]
      $color = @{ ok = "Green"; warn = "Yellow"; fail = "Red"; skip = "DarkGray"; info = "Gray" }[$r.Status]
      Write-Host ("  {0} {1}" -f $icon, $r.Name) -ForegroundColor $color
      if ($r.Detail) { Write-Host "       $($r.Detail)" -ForegroundColor DarkGray }
      if ($r.Status -eq "fail") { $fail++ }
    }
  }
  if ($script:BackupDir) {
    Write-Host ""
    Write-Host "백업: 설치 폴더에서 $($script:BackupWhat) $($script:BackupCount)개 → $($script:BackupDir)" -ForegroundColor Yellow
    Write-Host "  되돌리기: robocopy `"$($script:BackupDir)`" `"$root`" /E" -ForegroundColor Yellow
  }
  Write-Host ""
  Write-Host "Claude Code를 쓴다면 (터미널):"
  Write-Host "  claude mcp add --scope user nu40 -- `"$nodeExe`" `"$entry`""
  Write-Host ""
  if ($fail -eq 0) {
    Write-Host "다음 단계: AI 도구를 완전히 껐다 켜고, 이렇게 말해 보세요 →  `"NU40 doctor 실행해줘`"" -ForegroundColor Green
    Write-Host "  doctor 결과의 '2. AI 앱 연결'이 ✅여야 연결 완료입니다 (설정 등록만으로는 연결 확인이 아닙니다)." -ForegroundColor Green
    Write-Host "학생 가이드: docs\student-guide.md" -ForegroundColor Green
  } else {
    Write-Host "실패한 항목이 있습니다. 위 메시지를 확인하고 다시 실행하세요 (다시 실행해도 안전합니다)." -ForegroundColor Yellow
    Write-Host "도움말: docs\instructor-checklist.md, docs\usb-bundle.md" -ForegroundColor Yellow
  }
  return $(if ($fail -gt 0) { 1 } else { 0 })
}

$exitCode = 1
try {
  $exitCode = Invoke-NuInstall
  if ($exitCode -is [array]) { $exitCode = $exitCode[-1] }   # 혹시 섞여 나온 출력은 버리고 마지막 값(종료 코드)만
  if ($exitCode -isnot [int]) { $exitCode = 1 }
} catch {
  Write-Host ""
  Write-Host "❌ 설치 중 오류: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "   다시 실행해도 안전합니다. 계속 실패하면 이 화면을 캡처해 강사에게 보여주세요." -ForegroundColor Red
  $exitCode = 1
} finally {
  try { [Console]::OutputEncoding = $script:OldOutputEncoding } catch {}
}
if ($PSCommandPath) { exit $exitCode }
