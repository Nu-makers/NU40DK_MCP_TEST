import type { ToolTextResult } from "./types.js";

/** 도구 결과: 짧은 텍스트 (설계 원칙: 결과는 짧게, 학생 눈높이로) */
export function text(t: string): ToolTextResult {
  return { content: [{ type: "text", text: t }] };
}

export function fail(t: string): ToolTextResult {
  return { content: [{ type: "text", text: t }], isError: true };
}

export function json(obj: unknown): string {
  return JSON.stringify(obj, null, 2);
}

/** 마크다운 표 만들기 */
export function mdTable(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const esc = (v: unknown) => (v === null || v === undefined || v === "" ? "-" : String(v).replace(/\|/g, "\\|").replace(/\n/g, " "));
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`),
  ].join("\n");
}

/** 긴 로그 줄이기 (토큰 절약) */
export function clip(s: string, max = 1500): string {
  if (s.length <= max) return s;
  return s.slice(0, Math.floor(max * 0.4)) + "\n…(중략)…\n" + s.slice(-Math.floor(max * 0.6));
}

/** 공통 도구 주석 프리셋 */
export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
export const LOCAL_WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
/** 보드 펌웨어 교체, 라이브러리 설치처럼 사용자 확인이 필요한 작업 */
export const NEEDS_CONFIRM = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } as const;
