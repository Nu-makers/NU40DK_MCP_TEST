#!/usr/bin/env node
/**
 * NU40 MCP 연결 점검 (스모크 테스트)
 *
 * 실제 AI 도구처럼 MCP 클라이언트로 서버(node dist/index.js)를 띄워서
 *  - 연결(initialize)이 되는지
 *  - 도구·리소스·프롬프트 목록이 나오는지
 *  - doctor 도구가 있으면 실행해 결과를 보여줍니다.
 *
 * 보드에 업로드하거나 파일을 바꾸는 도구는 절대 호출하지 않습니다.
 *
 * 사용법:
 *   node test/smoke-client.mjs                 (server 폴더에서)
 *   node server/test/smoke-client.mjs          (저장소 루트에서)
 *   옵션: --entry=<index.js 경로>  --no-doctor  --strict(예정 도구가 빠지면 실패)  --quiet
 *
 * 종료 코드: 0 = 연결 성공, 1 = 연결/목록 실패, 2 = --strict 에서 빠진 도구 있음
 * installer(scripts/install.ps1, install.sh)와 CI(npm test)가 사용합니다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};

const entry = path.resolve(opt("entry") ?? path.join(serverDir, "dist", "index.js"));
const runDoctor = !flag("no-doctor");
const strict = flag("strict");
const quiet = flag("quiet");

/** 기획안·ARCHITECTURE.md 기준으로 있어야 할 이름들 (없으면 경고만) */
const EXPECTED_TOOLS = [
  "doctor", "list_boards", "setup_environment",
  "board_info", "get_pin_info", "find_pins", "search_docs", "troubleshoot",
  "create_sketch", "write_sketch", "read_sketch", "list_sketches", "list_examples", "open_example",
  "check_wiring", "compile", "upload", "serial_read", "serial_write", "install_library",
  "find_sensor", "sensor_guide", "i2c_lookup",
  "render_pinout", "render_wiring",
  "get_connection_guide",
];
const EXPECTED_PROMPTS = ["nu40-start", "nu40-sensor", "nu40-new-sensor", "nu40-debug", "nu40-ble", "nu40-pinout"];

const out = (s = "") => process.stdout.write(s + "\n");
const ok = (s) => out(`✅ ${s}`);
const warn = (s) => out(`⚠️  ${s}`);
const bad = (s) => out(`❌ ${s}`);

function short(list, max = 12) {
  if (list.length <= max) return list.join(", ");
  return `${list.slice(0, max).join(", ")} … (+${list.length - max})`;
}

function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} 시간 초과 (${Math.round(ms / 1000)}초)`)), ms);
    }),
  ]);
}

async function main() {
  out("NU40 MCP 연결 점검");
  out("─".repeat(40));

  if (!fs.existsSync(entry)) {
    bad(`서버 파일이 없습니다: ${entry}`);
    out("   먼저 빌드하세요:  cd server  →  npm run build");
    return 1;
  }

  const stderrLines = [];
  const transport = new StdioClientTransport({
    command: process.execPath, // PATH에 node가 없어도 동작하도록 현재 node 절대 경로 사용
    args: [entry],
    cwd: path.dirname(entry),
    env: { ...process.env, NU40_NO_BROWSER: "1" },
    stderr: "pipe",
  });
  transport.stderr?.on("data", (d) => {
    for (const line of d.toString("utf8").split(/\r?\n/)) if (line.trim()) stderrLines.push(line);
    if (stderrLines.length > 200) stderrLines.splice(0, stderrLines.length - 200);
  });

  const client = new Client({ name: "nu40-smoke", version: "1.0.0" });
  let code = 0;
  let doctorResult;
  try {
    await withTimeout(client.connect(transport), 30_000, "서버 연결");
  } catch (e) {
    bad(`서버에 연결하지 못했습니다: ${e?.message ?? e}`);
    if (stderrLines.length) {
      out("   서버 로그 (마지막 10줄):");
      for (const l of stderrLines.slice(-10)) out(`   | ${l}`);
    }
    await client.close().catch(() => {});
    return 1;
  }

  try {
    const info = client.getServerVersion();
    const caps = client.getServerCapabilities() ?? {};
    ok(`서버 연결: ${info?.name ?? "?"} v${info?.version ?? "?"}${info?.title ? ` (${info.title})` : ""}`);
    const instr = client.getInstructions?.();
    if (instr) ok(`작업 순서 안내문: ${instr.length}자`);

    // 도구
    let toolNames = [];
    if (caps.tools) {
      const { tools } = await withTimeout(client.listTools(), 15_000, "도구 목록");
      toolNames = tools.map((t) => t.name);
      ok(`도구 ${toolNames.length}개: ${short(toolNames)}`);
    } else {
      warn("도구 0개 (아직 구현 전)");
    }
    const missingTools = EXPECTED_TOOLS.filter((n) => !toolNames.includes(n));
    if (missingTools.length) warn(`아직 없는 도구 ${missingTools.length}개: ${short(missingTools, 8)}`);

    // 리소스
    if (caps.resources) {
      const { resources } = await withTimeout(client.listResources(), 15_000, "리소스 목록");
      let templates = [];
      try {
        templates = (await withTimeout(client.listResourceTemplates(), 15_000, "리소스 템플릿 목록")).resourceTemplates;
      } catch {
        /* 템플릿이 없는 서버 */
      }
      ok(`리소스 ${resources.length}개 + 템플릿 ${templates.length}개${resources.length ? `: ${short(resources.map((r) => r.uri), 6)}` : ""}`);
    } else {
      warn("리소스 0개 (아직 구현 전)");
    }

    // 프롬프트
    let promptNames = [];
    if (caps.prompts) {
      const { prompts } = await withTimeout(client.listPrompts(), 15_000, "프롬프트 목록");
      promptNames = prompts.map((p) => p.name);
      ok(`프롬프트 ${promptNames.length}개: ${short(promptNames)}`);
    } else {
      warn("프롬프트 0개 (아직 구현 전)");
    }
    const missingPrompts = EXPECTED_PROMPTS.filter((n) => !promptNames.includes(n));
    if (missingPrompts.length && caps.prompts) warn(`아직 없는 프롬프트: ${missingPrompts.join(", ")}`);

    // doctor (읽기 전용 점검 도구) - upload 등 보드를 바꾸는 도구는 호출하지 않음
    if (runDoctor && toolNames.includes("doctor")) {
      out("");
      out("doctor 결과:");
      try {
        const res = await withTimeout(client.callTool({ name: "doctor", arguments: {} }), 120_000, "doctor");
        const text = (res.content ?? [])
          .filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n")
          .trim();
        const sc = res.structuredContent;
        if (sc && Array.isArray(sc.checks)) {
          // 구조화된 결과: 영역별 결론 + ❌·⚠️는 하나도 빼지 않고 출력 (quiet여도)
          const sw = sc.software;
          const board = {
            connected: `✅ 연결됨 (${sc.hardware.ports.join(", ")})`,
            "not-connected": "⚠️ 미연결 (수업 전에 USB-C로 연결)",
            multiple: `⚠️ 여러 개 (${sc.hardware.ports.join(", ")})`,
            unknown: "⚠️ 확인 못 함",
          }[sc.hardware.board];
          out(`   소프트웨어: ${sw.status === "ok" ? "✅ 준비됨" : sw.status === "warn" ? "⚠️ 확인 필요" : "❌ 고칠 것 있음"}`);
          out(`   서버 실행·도구 호출: ✅ 정상 (${sc.connection.client?.name ?? "?"})`);
          out(`   보드: ${board}`);
          out("   센서·배선: 확인 안 함 (설치 점검 범위 밖)");
          for (const c of sc.checks.filter((x) => x.status === "fail" || x.status === "warn")) out(`   ${c.status === "fail" ? "❌" : "⚠️"} ${c.item}: ${c.value} → ${c.fix}`);
          doctorResult = sc;
          if (!quiet) for (const l of text.split(/\r?\n/).slice(0, 60)) out(`   | ${l}`);
        } else {
          const lines = text.split(/\r?\n/);
          for (const l of lines.slice(0, 60)) out(`   ${l}`);
          if (lines.length > 60) out(`   … (${lines.length - 60}줄 생략)`);
        }
        if (res.isError) warn("doctor가 문제를 보고했습니다 (위 내용을 확인하세요)");
      } catch (e) {
        warn(`doctor 실행 실패: ${e?.message ?? e}`);
      }
    }

    out("─".repeat(40));
    if (strict && (missingTools.length || missingPrompts.length)) {
      bad("--strict: 예정된 도구/프롬프트가 빠져 있습니다");
      code = 2;
    } else {
      ok("서버 실행·도구 호출 점검 통과 (설치 프로그램의 시험 클라이언트로 확인)");
      if (doctorResult?.software?.status === "fail") warn("소프트웨어 문제(❌)가 남아 있습니다 - 위 목록을 먼저 고치세요");
      out("   AI 앱 연결은 아직 확인 전입니다: AI 앱을 완전히 종료했다가 다시 켠 뒤 \"nu40 doctor 실행해줘\"라고 하면");
      out("   그 앱에서 실제 호출이 되는지 확인됩니다 (doctor 결과의 '2. AI 앱 연결').");
    }
  } catch (e) {
    bad(`목록 조회 실패: ${e?.message ?? e}`);
    if (stderrLines.length) for (const l of stderrLines.slice(-10)) out(`   | ${l}`);
    code = 1;
  } finally {
    await client.close().catch(() => {});
  }
  return code;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    bad(`예상하지 못한 오류: ${e?.stack ?? e}`);
    process.exit(1);
  },
);
