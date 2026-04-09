import { readFileTool, createReadFileTool } from "./read-file.js";
import { writeFileTool, createWriteFileTool } from "./write-file.js";
import { editFileTool, createEditFileTool } from "./edit-file.js";
import { listDirectoryTool, createListDirectoryTool } from "./list-directory.js";
import { searchFilesTool, createSearchFilesTool } from "./search-files.js";
import { runCommandTool, createRunCommandTool } from "./run-command.js";
import { spawnAgentTool } from "./spawn-agent.js";
import type { AgentRunContext } from "../context.js";

/**
 * Default tool list used by the unscoped chat path (`/api/chat`).
 * Tools resolve paths against `process.cwd()`. Unchanged behavior.
 */
export const coreTools = [
  readFileTool,
  writeFileTool,
  editFileTool,
  listDirectoryTool,
  searchFilesTool,
  runCommandTool,
  spawnAgentTool,
];

/**
 * Factory used by the evolve orchestrator. Returns a fresh tool array
 * scoped to the per-run context: every file operation is forced inside
 * `ctx.workspace`, the orchestrator's own source files are denied,
 * and tool invocations honour the abort signal + step counter.
 *
 * Note: `spawn_agent` is intentionally NOT included — sub-agent
 * recursion in an autonomous loop is a budget liability.
 */
export function createCoreTools(ctx: AgentRunContext) {
  return [
    createReadFileTool(ctx),
    createWriteFileTool(ctx),
    createEditFileTool(ctx),
    createListDirectoryTool(ctx),
    createSearchFilesTool(ctx),
    createRunCommandTool(ctx),
  ];
}
