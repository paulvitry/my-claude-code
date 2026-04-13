import dotenv from "dotenv";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load .env from project root (3 levels up from src/)
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

export const config = {
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
  modelName: process.env.MODEL_NAME || "claude-sonnet-4-20250514",
  port: parseInt(process.env.PORT || "3001", 10),
  workingDirectory: process.env.WORKING_DIRECTORY || process.cwd(),
  /**
   * Which agent loop to use for /api/chat:
   *   "langchain" – LangGraph prebuilt ReAct agent (default, existing behavior)
   *   "homemade"  – Raw Anthropic SDK loop with manual tool dispatch
   *
   * Set via AGENT_LOOP env var.
   */
  agentLoop: (process.env.AGENT_LOOP || "langchain") as "langchain" | "homemade",
};

// Mutable workspace directory that can be changed at runtime
let currentWorkspace = config.workingDirectory;

export function getWorkspace() {
  return currentWorkspace;
}

export function setWorkspace(dir: string) {
  currentWorkspace = dir;
  process.chdir(dir);
}
