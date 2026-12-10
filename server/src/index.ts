#!/usr/bin/env node
/**
 * NU40 MCP 서버 진입점 (stdio)
 *
 * 역할 3축 (기획안 확정 사항 #6)
 *  ① 개발환경 셋팅   → tools/setup
 *  ② 보드 지식 베이스 → tools/board, tools/sensor, tools/visual, resources
 *  ③ 외부 장치·앱 연동 → tools/connect
 *
 * 새 기능 추가 방법: tools/<그룹>/ 에 register 함수를 만들고 아래 GROUPS 배열에 한 줄 추가.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { INSTRUCTIONS } from "./instructions.js";
import { registerSetupTools } from "./tools/setup/index.js";
import { registerBoardTools } from "./tools/board/index.js";
import { registerSensorTools } from "./tools/sensor/index.js";
import { registerVisualTools } from "./tools/visual/index.js";
import { registerConnectTools } from "./tools/connect/index.js";
import { registerResources } from "./resources/index.js";
import { registerPrompts } from "./prompts/index.js";

import { recordClientCall, SERVER_VERSION } from "./core/client-log.js";

export { SERVER_VERSION };

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "nu40", title: "NU40DK 코딩 도우미", version: SERVER_VERSION },
    { instructions: INSTRUCTIONS, capabilities: { logging: {} } },
  );
  // 도구가 실제로 호출되면 AI 앱 이름(clientInfo)을 기록한다 → "설정 등록"과 "실제 호출 성공"을 구분하는 증거
  const register = server.registerTool.bind(server) as (...a: any[]) => any;
  (server as any).registerTool = (name: string, config: unknown, cb: (...a: any[]) => any) =>
    register(name, config, async (...args: any[]) => {
      const r = await cb(...args);
      recordClientCall(server.server.getClientVersion(), name, !!r?.isError);
      return r;
    });
  const GROUPS: ((s: McpServer) => void)[] = [
    registerSetupTools,
    registerBoardTools,
    registerSensorTools,
    registerVisualTools,
    registerConnectTools,
    registerResources,
    registerPrompts,
  ];
  for (const g of GROUPS) g(server);
  return server;
}

async function main() {
  const server = createServer();
  await server.connect(new StdioServerTransport());
  // stdout은 MCP 프로토콜 전용. 로그는 stderr로만.
  console.error(`[nu40] NU40 MCP 서버 v${SERVER_VERSION} 시작 (stdio)`);
}

const isDirect = process.argv[1] && /index\.(js|ts)$/.test(process.argv[1]) && !process.env.NU40_NO_AUTOSTART;
if (isDirect) {
  main().catch((e) => {
    console.error("[nu40] 시작 실패:", e);
    process.exit(1);
  });
}
