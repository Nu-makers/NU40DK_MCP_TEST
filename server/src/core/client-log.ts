/**
 * AI 앱 → nu40 도구 호출 기록 (실제 연결 증거)
 *
 * 설정 파일에 서버를 등록했다고 연결된 것은 아니다. AI 앱이 도구를 실제로 호출하면
 * 앱 이름(clientInfo)·도구·시각을 ~/.nu40/client-calls.json에 남긴다.
 * doctor와 설치 스크립트(register-clients --status)가 이 기록으로 "등록됨"과 "실제 호출 성공"을 구분한다.
 * 기록 실패는 도구 결과에 영향을 주지 않는다.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SERVER_VERSION = "0.1.0";

/** 설치 프로그램이 쓰는 시험용 클라이언트 (AI 앱 연결 증거로 치지 않음) */
export const TEST_CLIENTS = new Set(["nu40-smoke"]);

export interface ClientCallRecord {
  name: string;
  version: string;
  first_seen: string;
  last_seen: string;
  last_tool: string;
  calls: number;
  errors: number;
  server_version: string;
}

export function stateDir(): string {
  return process.env.NU40_STATE_DIR ? path.resolve(process.env.NU40_STATE_DIR) : path.join(os.homedir(), ".nu40");
}

export function clientLogPath(): string {
  return path.join(stateDir(), "client-calls.json");
}

export function readClientLog(): Record<string, ClientCallRecord> {
  try {
    const j = JSON.parse(fs.readFileSync(clientLogPath(), "utf8"));
    return j && typeof j.clients === "object" && j.clients ? j.clients : {};
  } catch {
    return {};
  }
}

export function recordClientCall(client: { name?: string; version?: string } | undefined, tool: string, isError: boolean): void {
  try {
    const name = (client?.name || "unknown").slice(0, 80);
    const now = new Date().toISOString();
    const all = readClientLog();
    const prev = all[name];
    all[name] = {
      name,
      version: (client?.version || "").slice(0, 40),
      first_seen: prev?.first_seen ?? now,
      last_seen: now,
      last_tool: tool,
      calls: (prev?.calls ?? 0) + 1,
      errors: (prev?.errors ?? 0) + (isError ? 1 : 0),
      server_version: SERVER_VERSION,
    };
    fs.mkdirSync(stateDir(), { recursive: true });
    const f = clientLogPath();
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ about: "AI 앱이 nu40 도구를 실제로 호출한 기록 (doctor·register-clients --status가 읽음)", clients: all }, null, 2));
    fs.renameSync(tmp, f);
  } catch {
    /* 기록 실패는 무시 */
  }
}

/** "2026-12-10 14:03" (로컬 시각) */
export function shortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
