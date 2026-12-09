import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerBuildTools } from "./build.js";
import { registerKnowledgeTools } from "./knowledge-tools.js";

/** ② 보드 지식·빌드 도구 */
export function registerBoardTools(server: McpServer): void {
  registerKnowledgeTools(server);
  registerBuildTools(server);
}
