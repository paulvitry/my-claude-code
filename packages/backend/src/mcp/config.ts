import * as fs from "fs/promises";
import * as path from "path";

export interface MCPServerConfig {
  transport: "stdio" | "sse";
  command?: string;
  args?: string[];
  url?: string;
}

export interface MCPConfig {
  mcpServers: Record<string, MCPServerConfig>;
}

export async function loadMCPConfig(
  configPath?: string
): Promise<MCPConfig> {
  const filePath = configPath || path.resolve(process.cwd(), ".mcp.json");

  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw) as MCPConfig;
  } catch {
    return { mcpServers: {} };
  }
}
