import { MultiServerMCPClient } from "@langchain/mcp-adapters";
import { loadMCPConfig, MCPServerConfig } from "./config.js";

let mcpClient: MultiServerMCPClient | null = null;

function toClientConfig(servers: Record<string, MCPServerConfig>) {
  const clientConfig: Record<string, any> = {};

  for (const [name, server] of Object.entries(servers)) {
    if (server.transport === "stdio" && server.command) {
      clientConfig[name] = {
        transport: "stdio" as const,
        command: server.command,
        args: server.args || [],
      };
    } else if (server.transport === "sse" && server.url) {
      clientConfig[name] = {
        transport: "sse" as const,
        url: server.url,
      };
    }
  }

  return clientConfig;
}

export async function getMCPTools() {
  const config = await loadMCPConfig();

  if (Object.keys(config.mcpServers).length === 0) {
    return [];
  }

  try {
    mcpClient = new MultiServerMCPClient(toClientConfig(config.mcpServers));
    const tools = await mcpClient.getTools();
    return tools;
  } catch (err: any) {
    console.error("Failed to load MCP tools:", err.message);
    return [];
  }
}

export async function closeMCPClient() {
  if (mcpClient) {
    await mcpClient.close();
    mcpClient = null;
  }
}

export function getMCPServerNames(): Promise<string[]> {
  return loadMCPConfig().then((config) =>
    Object.keys(config.mcpServers)
  );
}
