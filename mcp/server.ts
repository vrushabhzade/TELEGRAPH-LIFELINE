/**
 * Telegraph Lifeline MCP server (stdio). Developer tool for tests and demos;
 * the PWA never uses it.
 *
 *   npm run mcp
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { resolve } from 'node:path';
import { SIMULATE_DESCRIPTION, runSimulate, simulateInputShape } from './simulate-tool.ts';

export function createServer(): McpServer {
  const server = new McpServer({ name: 'telegraph-lifeline', version: '0.1.0' });
  server.registerTool(
    'simulate_channel',
    {
      title: 'Simulate the acoustic channel',
      description: SIMULATE_DESCRIPTION,
      inputSchema: simulateInputShape,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      try {
        const out = runSimulate(input);
        return {
          content: [{ type: 'text', text: JSON.stringify(out, null, 2) }],
          structuredContent: out as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: `simulate_channel failed: ${(err as Error).message}` }] };
      }
    },
  );
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
  console.error('telegraph-lifeline MCP server running on stdio');
}
