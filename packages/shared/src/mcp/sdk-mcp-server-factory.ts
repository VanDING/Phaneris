/**
 * In-process MCP Server 工厂
 *
 * 使用 @modelcontextprotocol/server 的 McpServer 高層 API。
 */
import { McpServer } from '@modelcontextprotocol/server';
import { z, type ZodRawShape } from 'zod/v4';


export interface SdkMcpToolEntry {
  name: string;
  description: string;
  inputSchema: ZodRawShape;
  handler: (args: Record<string, unknown>) => Promise<{
    content: Array<{ type: 'text'; text: string }>;
    isError?: boolean;
  }>;
  annotations?: { readOnlyHint?: boolean };
}

export function createInProcessMcpServer(options: {
  name: string;
  version: string;
  tools: SdkMcpToolEntry[];
}): McpServer {
  const server = new McpServer(
    { name: options.name, version: options.version },
    { capabilities: { tools: {} } },
  );

  for (const tool of options.tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: z.object(tool.inputSchema),
        ...(tool.annotations?.readOnlyHint ? { annotations: { readOnlyHint: true } } : {}),
      },
      tool.handler,
    );
  }

  return server;
}
