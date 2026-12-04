/**
 * The Model Context Protocol side, built on the official SDK: one server
 * object that offers the tools in `tools.ts` and nothing else.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ASSISTANT_TOOLS, type AssistantTool, type AssistantToolOutcome } from './tools';

export interface McpContext {
  appVersion: string;
  /** Runs one tool call whose arguments the SDK has already validated. */
  callTool: (tool: AssistantTool, args: Record<string, unknown>) => Promise<AssistantToolOutcome>;
}

const INSTRUCTIONS =
  'X-Dispatch is a flight planner and launcher for the X-Plane flight simulator, for simulation only. ' +
  'Tools that change something do it in the app window, where the pilot sees it. Call get_state first. ' +
  'You can prepare a flight (airport, start position, route and procedures, SimBrief plan, taxi route, aircraft, fuel, payload, weather, time), ' +
  'launch it, read live data from the running simulator, and read the logbook. ' +
  'Lists are short on purpose: use the filters a tool offers instead of asking for everything. ' +
  'Ask the pilot before launch_flight unless they already asked for it.';

export function toolResult(outcome: AssistantToolOutcome): CallToolResult {
  if (!outcome.ok) {
    return { content: [{ type: 'text', text: outcome.error }], isError: true };
  }
  if ('image' in outcome) {
    return {
      content: [{ type: 'image', data: outcome.image.base64, mimeType: outcome.image.mimeType }],
    };
  }
  return { content: [{ type: 'text', text: JSON.stringify(outcome.data) }] };
}

export function createMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer(
    { name: 'x-dispatch', title: 'X-Dispatch', version: ctx.appVersion },
    { instructions: INSTRUCTIONS }
  );
  for (const tool of ASSISTANT_TOOLS) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.schema,
        annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, openWorldHint: false },
      },
      async (args) => toolResult(await ctx.callTool(tool, args as Record<string, unknown>))
    );
  }
  return server;
}
