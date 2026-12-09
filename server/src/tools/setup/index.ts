/**
 * ① 개발환경 셋팅 도구: doctor, list_boards, setup_environment
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  BOARD_INDEX_URL,
  CORE_ID,
  FQBN,
  cliVersion,
  findArduinoCli,
  findCliConfig,
  listPorts,
  runCli,
  runCliJson,
  type DetectedPort,
} from "../../core/arduino.js";
import { libraries, manifest, pinmap, type LibraryInfo } from "../../core/knowledge.js";
import { ensureDir, projectsDir } from "../../core/paths.js";
import { clip, fail, mdTable, NEEDS_CONFIRM, READ_ONLY, text } from "../../core/util.js";

type Mark = "✅" | "⚠️" | "❌";
interface Check {
  mark: Mark;
  item: string;
  value: string;
  fix: string;
}

function progress(extra: any): (msg: string) => Promise<void> {
  let n = 0;
  const token = extra?._meta?.progressToken;
  return async (message: string) => {
    console.error(`[nu40] ${message}`);
    if (token === undefined || typeof extra?.sendNotification !== "function") return;
    n++;
    try {
      await extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: n, message } });
    } catch {
      /* ignore */
    }
  };
}

async function boardUrls(): Promise<string[] | null> {
  const r = await runCliJson<string[] | null>(["config", "get", "board_manager.additional_urls"], 20_000);
  if (!r.ok) return null;
  return Array.isArray(r.data) ? r.data : [];
}

async function installedCore(): Promise<{ version?: string; latest?: string } | null> {
  const r = await runCliJson<{ platforms?: { id: string; installed_version?: string; latest_version?: string }[] }>(["core", "list"], 30_000);
  if (!r.ok) return null;
  const p = (r.data?.platforms ?? []).find((x) => x.id === CORE_ID);
  return p ? { version: p.installed_version, latest: p.latest_version } : {};
}

async function installedLibNames(): Promise<Map<string, string> | null> {
  const r = await runCliJson<{ installed_libraries?: { library: { name: string; version: string } }[] }>(["lib", "list"], 30_000);
  if (!r.ok) return null;
  const m = new Map<string, string>();
  for (const l of r.data?.installed_libraries ?? []) m.set(l.library.name.toLowerCase(), l.library.version);
  return m;
}

/** 허용 라이브러리 중 따로 설치해야 하는 것 (bundled=true는 보드 패키지에 들어 있어 설치 불필요) */
function safeLibs(): LibraryInfo[] | null {
  try {
    return libraries().filter((l) => !(l as LibraryInfo & { bundled?: boolean }).bundled);
  } catch {
    return null;
  }
}

function portTable(ports: DetectedPort[]): string {
  return mdTable(
    ["포트", "USB VID:PID", "NU40DK?", "상태", "판단 근거"],
    ports.map((p) => [
      p.address,
      p.vid ? `${p.vid}:${p.pid ?? "?"}` : "-",
      p.likelyNu40 ? "✅ 추정" : "-",
      p.mode === "bootloader" ? "부트로더(업로드 대기)" : p.mode === "app" ? "프로그램 실행 중" : "-",
      p.reason,
    ]),
  );
}

const NO_BOARD_ADVICE = [
  "1. USB-C 케이블이 **데이터용**인지 확인 (충전 전용 케이블이면 포트가 안 생겨요)",
  "2. 케이블을 뽑았다 다시 꽂기, PC의 다른 USB 포트에 꽂기",
  "3. 보드 전원 LED가 켜지는지 확인",
  "4. 보드의 **RESET 버튼을 빠르게 두 번** 눌러 부트로더 모드로 (NRF52BOOT 드라이브가 보이면 성공)",
  "5. 그 다음 list_boards를 다시 실행",
].join("\n");

export function registerSetupTools(server: McpServer): void {
  /* ---------------- doctor ---------------- */
  server.registerTool(
    "doctor",
    {
      title: "수업 준비 점검",
      description:
        "NU40DK 수업 환경을 점검합니다: OS, Node, arduino-cli, 보드 패키지 URL·코어(nucode:nrf52), FQBN, 연결된 포트, 프로젝트 폴더, 지식 베이스 버전, 허용 라이브러리. 항목마다 ✅/⚠️/❌와 해결 방법 한 줄을 보여줘요.",
      inputSchema: {},
      annotations: { title: "수업 준비 점검", ...READ_ONLY },
    },
    async (_args, extra) => {
      const say = progress(extra);
      await say("환경 점검 중");
      const checks: Check[] = [];

      // OS / Node
      const osName = process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : process.platform;
      checks.push({ mark: "✅", item: "운영체제", value: `${osName} ${os.release()} (${process.arch})`, fix: "-" });
      const nodeMajor = Number(process.versions.node.split(".")[0]);
      checks.push({
        mark: nodeMajor >= 20 ? "✅" : "❌",
        item: "Node.js",
        value: process.version,
        fix: nodeMajor >= 20 ? "-" : "Node.js 20 이상(LTS)을 설치하세요.",
      });

      // arduino-cli
      const cli = findArduinoCli();
      if (!cli) {
        checks.push({ mark: "❌", item: "arduino-cli", value: "찾지 못함", fix: "Arduino IDE 2.x를 설치하거나 NU40_ARDUINO_CLI 환경변수로 경로를 지정하세요." });
      }
      const [ver, urls, core, details, portsRes, libsInstalled] = cli
        ? await Promise.all([
            cliVersion(),
            boardUrls(),
            installedCore(),
            runCliJson<{ fqbn?: string; name?: string }>(["board", "details", "-b", FQBN], 30_000),
            listPorts(),
            installedLibNames(),
          ])
        : [null, null, null, null, { ports: [] as DetectedPort[], error: "arduino-cli 없음" }, null];

      if (cli) {
        checks.push({ mark: ver ? "✅" : "❌", item: "arduino-cli", value: `${ver ?? "실행 실패"} · ${cli}`, fix: ver ? "-" : "arduino-cli 실행 파일이 손상됐을 수 있어요. Arduino IDE를 다시 설치하세요." });
      }
      const cfg = findCliConfig();
      checks.push({
        mark: cfg ? "✅" : "⚠️",
        item: "설정 파일",
        value: cfg ?? "arduino-cli 기본 설정 사용",
        fix: cfg ? "-" : "Arduino IDE 2.x를 한 번 실행하면 ~/.arduinoIDE/arduino-cli.yaml이 생겨 IDE와 보드 패키지를 공유해요.",
      });

      if (cli) {
        const hasUrl = !!urls?.some((u) => u.trim() === BOARD_INDEX_URL);
        checks.push({
          mark: hasUrl ? "✅" : "❌",
          item: "보드 매니저 URL",
          value: hasUrl ? "NUCODE URL 등록됨" : urls === null ? "확인 실패" : `미등록 (현재 ${urls.length}개)`,
          fix: hasUrl ? "-" : "setup_environment를 실행하세요 (기존 URL은 그대로 둬요).",
        });
        const coreOk = !!core?.version;
        checks.push({
          mark: coreOk ? (core?.latest && core.latest !== core.version ? "⚠️" : "✅") : "❌",
          item: `보드 패키지 ${CORE_ID}`,
          value: coreOk ? `${core!.version}${core?.latest && core.latest !== core.version ? ` (최신 ${core.latest})` : ""}` : "설치 안 됨",
          fix: coreOk ? (core?.latest && core.latest !== core.version ? "setup_environment(upgrade=true)로 업데이트할 수 있어요 (수업 중엔 그대로 둬도 돼요)." : "-") : "setup_environment를 실행하세요 (인터넷 필요, 수 분 소요).",
        });
        const fqbnOk = !!(details && details.ok && details.data?.fqbn === FQBN);
        checks.push({
          mark: fqbnOk ? "✅" : "❌",
          item: "보드 FQBN",
          value: fqbnOk ? `${FQBN} (${details!.data?.name ?? "NU40DK"})` : `${FQBN} 없음`,
          fix: fqbnOk ? "-" : "보드 패키지 설치 후 다시 점검하세요 (setup_environment).",
        });
      }

      // 포트
      const ports = portsRes.ports;
      const nu = ports.filter((p) => p.likelyNu40);
      checks.push({
        mark: nu.length === 1 ? "✅" : nu.length > 1 ? "⚠️" : "⚠️",
        item: "연결된 보드",
        value:
          nu.length === 1
            ? `${nu[0].address} (VID ${nu[0].vid}:${nu[0].pid}${nu[0].mode === "bootloader" ? ", 부트로더 모드" : nu[0].mode === "app" ? ", 프로그램 실행 중" : ""})`
            : nu.length > 1
              ? `NU40DK 추정 ${nu.length}개: ${nu.map((p) => p.address).join(", ")}`
              : `NU40DK 없음 (전체 포트 ${ports.length}개${ports.length ? ": " + ports.map((p) => p.address).join(", ") : ""})`,
        fix: nu.length === 1 ? "-" : nu.length > 1 ? "보드를 한 개만 연결하세요." : "데이터용 USB-C 케이블로 연결, 안 되면 RESET 두 번 (list_boards 참고).",
      });

      // 프로젝트 폴더
      const pdir = projectsDir();
      let writable = false;
      try {
        ensureDir(pdir);
        const probe = path.join(pdir, `.nu40-write-test-${process.pid}`);
        fs.writeFileSync(probe, "ok");
        fs.unlinkSync(probe);
        writable = true;
      } catch {
        writable = false;
      }
      checks.push({ mark: writable ? "✅" : "❌", item: "프로젝트 폴더", value: pdir, fix: writable ? "-" : "폴더 쓰기 권한이 없어요. NU40_PROJECTS_DIR 환경변수로 다른 폴더를 지정하세요." });

      // 지식 베이스
      try {
        const m = manifest();
        let pmv = "";
        try {
          pmv = ` · 핀맵 ${pinmap().version}`;
        } catch {
          pmv = " · 핀맵 없음";
        }
        checks.push({ mark: pmv.includes("없음") ? "❌" : "✅", item: "지식 베이스", value: `${m.version}${m.updated ? ` (${m.updated})` : ""}${pmv}`, fix: pmv.includes("없음") ? "knowledge/board/pinmap.json이 필요해요. 저장소를 다시 받으세요." : "-" });
      } catch (e) {
        checks.push({ mark: "❌", item: "지식 베이스", value: "읽기 실패", fix: `knowledge 폴더를 찾지 못했어요: ${(e as Error).message}` });
      }

      // 라이브러리
      const allow = safeLibs();
      if (!allow || !allow.length) {
        checks.push({ mark: "✅", item: "허용 라이브러리", value: "허용 목록 없음 (필요할 때 추가)", fix: "-" });
      } else if (!libsInstalled) {
        checks.push({ mark: "⚠️", item: "허용 라이브러리", value: `${allow.length}개 중 설치 여부 확인 실패`, fix: "arduino-cli lib list 실행이 실패했어요." });
      } else {
        const missing = allow.filter((l) => !libsInstalled.has(l.name.toLowerCase()));
        checks.push({
          mark: missing.length ? "⚠️" : "✅",
          item: "허용 라이브러리",
          value: missing.length ? `${allow.length - missing.length}/${allow.length} 설치 · 없음: ${missing.slice(0, 6).map((l) => l.name).join(", ")}${missing.length > 6 ? " …" : ""}` : `${allow.length}개 모두 설치됨`,
          fix: missing.length ? "센서 수업 전에 setup_environment(install_libraries=true) 또는 install_library" : "-",
        });
      }

      const table = mdTable(["", "항목", "결과", "해결 방법"], checks.map((c) => [c.mark, c.item, c.value, c.fix]));
      const bad = checks.filter((c) => c.mark === "❌");
      const warn = checks.filter((c) => c.mark === "⚠️");
      let verdict: string;
      if (bad.length) verdict = `⛔ 아직 준비가 안 됐어요. 먼저 고칠 것: **${bad[0].item}** → ${bad[0].fix}`;
      else if (warn.some((w) => w.item === "연결된 보드")) verdict = `⚠️ 소프트웨어는 준비됐어요. 보드 연결만 확인하세요 → ${warn.find((w) => w.item === "연결된 보드")!.fix}`;
      else verdict = `✅ 수업 준비 완료${warn.length ? ` (⚠️ ${warn.length}개는 확인 권장)` : ""}`;
      return text(`## NU40DK 수업 준비 점검\n${table}\n\n${verdict}`);
    },
  );

  /* ---------------- list_boards ---------------- */
  server.registerTool(
    "list_boards",
    {
      title: "연결된 보드 찾기",
      description: "PC에 연결된 시리얼 포트를 보여주고 어느 것이 NU40DK인지 추정합니다 (USB VID 0x239A). 부트로더 모드인지도 알려줘요.",
      inputSchema: {},
      annotations: { title: "연결된 보드 찾기", ...READ_ONLY },
    },
    async () => {
      const { ports, error } = await listPorts();
      if (error && !ports.length) return fail(`⛔ 포트를 검색하지 못했어요.\n\`\`\`text\n${clip(error, 500)}\n\`\`\`\ndoctor로 arduino-cli 상태를 확인하세요.`);
      const nu = ports.filter((p) => p.likelyNu40);
      const lines: string[] = ["## 연결된 포트"];
      lines.push(ports.length ? portTable(ports) : "(시리얼 포트가 하나도 없어요)");
      lines.push("");
      if (nu.length === 1) {
        const p = nu[0];
        lines.push(`✅ NU40DK: **${p.address}**${p.mode === "bootloader" ? " · 부트로더(업로드 대기) 모드 — 바로 upload 할 수 있어요. 프로그램을 실행하려면 RESET 한 번." : p.mode === "app" ? " · 프로그램 실행 중" : ""}`);
        lines.push("upload / serial_read는 이 포트를 자동으로 써요.");
      } else if (nu.length > 1) {
        lines.push(`⚠️ NU40DK로 보이는 포트가 ${nu.length}개예요: ${nu.map((p) => p.address).join(", ")}\n어느 보드인지 학생에게 확인하고 upload(port=...)로 지정하세요. 헷갈리면 하나만 남기고 뽑아 보세요.`);
      } else {
        lines.push("⛔ NU40DK를 찾지 못했어요.", NO_BOARD_ADVICE);
      }
      return text(lines.join("\n"));
    },
  );

  /* ---------------- setup_environment ---------------- */
  server.registerTool(
    "setup_environment",
    {
      title: "개발 환경 설치",
      description:
        "NU40DK 개발 환경을 설치합니다: NUCODE 보드 매니저 URL 추가(기존 URL 유지), 보드 목록 갱신, 보드 패키지 nucode:nrf52 설치, 선택: 허용 라이브러리 설치. 이미 된 단계는 건너뛰어요. 인터넷이 필요하고 처음엔 수 분 걸려요.",
      inputSchema: {
        install_libraries: z.boolean().default(false).describe("허용 목록 라이브러리도 설치"),
        upgrade: z.boolean().default(false).describe("이미 설치된 보드 패키지를 최신으로 업데이트"),
      },
      annotations: { title: "개발 환경 설치", ...NEEDS_CONFIRM },
    },
    async ({ install_libraries, upgrade }, extra) => {
      const say = progress(extra);
      if (!findArduinoCli()) {
        return fail("⛔ arduino-cli를 찾지 못했어요. 먼저 Arduino IDE 2.x를 설치하세요 (https://www.arduino.cc/en/software). 설치 후 다시 실행하면 나머지를 자동으로 해요.");
      }
      const steps: string[] = [];
      let failed = false;

      // 0) 설정 파일이 없으면 만들기
      if (!findCliConfig()) {
        const init = await runCli(["config", "init"], { timeoutMs: 20_000 });
        steps.push(init.code === 0 ? "✅ arduino-cli 설정 파일 생성" : "ℹ️ 기본 설정 파일 사용");
      }

      // 1) URL
      await say("보드 매니저 URL 확인");
      const urls = await boardUrls();
      if (urls?.some((u) => u.trim() === BOARD_INDEX_URL)) {
        steps.push("✅ 보드 매니저 URL: 이미 등록돼 있어요");
      } else {
        const r = await runCli(["config", "add", "board_manager.additional_urls", BOARD_INDEX_URL], { timeoutMs: 20_000 });
        const after = await boardUrls();
        if (r.code === 0 && after?.includes(BOARD_INDEX_URL)) steps.push(`✅ 보드 매니저 URL 추가 (기존 ${urls?.length ?? 0}개 유지)`);
        else {
          failed = true;
          steps.push(`❌ 보드 매니저 URL 추가 실패: ${clip((r.stderr || r.stdout).trim(), 300)}`);
        }
      }

      // 2) index
      await say("보드 목록 갱신 (core update-index)");
      const idx = await runCli(["core", "update-index"], { timeoutMs: 180_000 });
      const before = await installedCore();
      if (idx.code === 0) steps.push("✅ 보드 목록 갱신");
      else steps.push(`⚠️ 보드 목록 갱신 실패 (인터넷 확인): ${clip((idx.stderr || idx.stdout).trim(), 200)}${before?.version ? " — 이미 설치된 패키지는 그대로 쓸 수 있어요" : ""}`);

      // 3) core
      if (before?.version && !upgrade) {
        steps.push(`✅ 보드 패키지 ${CORE_ID} ${before.version}: 이미 설치돼 있어요${before.latest && before.latest !== before.version ? ` (최신 ${before.latest}, upgrade=true로 업데이트 가능)` : ""}`);
      } else {
        await say(`${CORE_ID} 설치 중 (수 분 걸릴 수 있어요)`);
        const args = before?.version ? ["core", "upgrade", CORE_ID] : ["core", "install", CORE_ID];
        const r = await runCli(args, { timeoutMs: 900_000 });
        const now = await installedCore();
        if (now?.version) steps.push(`✅ 보드 패키지 ${CORE_ID} ${now.version} ${before?.version ? (before.version === now.version ? "(이미 최신)" : `(업데이트: ${before.version} → ${now.version})`) : "설치 완료"}`);
        else {
          failed = true;
          const log = `${r.stdout}\n${r.stderr}`;
          const offline = /no such host|dial tcp|timeout|network|connection/i.test(log);
          steps.push(`❌ 보드 패키지 설치 실패${offline ? " (인터넷 연결 문제)" : ""}: ${clip(log.trim(), 400)}`);
        }
      }

      // 4) FQBN 확인
      const det = await runCliJson<{ fqbn?: string; name?: string }>(["board", "details", "-b", FQBN], 30_000);
      if (det.ok && det.data?.fqbn === FQBN) steps.push(`✅ 보드 확인: ${det.data.name ?? "NU40DK"} (${FQBN})`);
      else {
        failed = true;
        steps.push(`❌ ${FQBN} 보드를 찾지 못했어요`);
      }

      // 5) libraries
      if (install_libraries) {
        const allow = safeLibs() ?? [];
        if (!allow.length) steps.push("ℹ️ 허용 라이브러리 목록이 없어 건너뛰었어요");
        else {
          const have = (await installedLibNames()) ?? new Map<string, string>();
          for (const l of allow) {
            if (have.has(l.name.toLowerCase())) {
              steps.push(`✅ 라이브러리 ${l.name} ${have.get(l.name.toLowerCase())}: 이미 설치`);
              continue;
            }
            await say(`라이브러리 설치: ${l.name}`);
            const spec = l.version ? `${l.name}@${l.version}` : l.name;
            const r = await runCli(["lib", "install", spec], { timeoutMs: 300_000 });
            if (r.code === 0) steps.push(`✅ 라이브러리 ${spec} 설치`);
            else steps.push(`⚠️ 라이브러리 ${spec} 설치 실패: ${clip((r.stderr || r.stdout).trim(), 160)}`);
          }
        }
      }

      const verdict = failed ? "⛔ 일부 단계가 실패했어요. 위 ❌ 줄을 먼저 해결하고 다시 실행하세요 (이미 된 단계는 건너뛰어요)." : "✅ 환경 설치 완료. doctor로 전체 점검 → 보드를 연결하고 list_boards.";
      return (failed ? fail : text)(`## NU40DK 개발 환경 설치\n${steps.map((s) => `- ${s}`).join("\n")}\n\n${verdict}`);
    },
  );
}
