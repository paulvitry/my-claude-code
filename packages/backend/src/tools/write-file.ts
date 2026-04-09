import { tool } from "@langchain/core/tools";
import { z } from "zod";
import * as fs from "fs/promises";
import * as path from "path";
import type { AgentRunContext } from "../context.js";
import { resolveInWorkspace } from "../evolve/guards.js";

export const writeFileTool = tool(
  async ({ filePath, content }) => {
    try {
      const resolved = path.resolve(filePath);
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, content, "utf-8");
      return `File written successfully: ${resolved}`;
    } catch (err: any) {
      return `Error writing file: ${err.message}`;
    }
  },
  {
    name: "write_file",
    description:
      "Write content to a file. Creates the file if it doesn't exist, overwrites if it does. Creates parent directories as needed.",
    schema: z.object({
      filePath: z.string().describe("Path to the file to write"),
      content: z.string().describe("Content to write to the file"),
    }),
  }
);

export function createWriteFileTool(ctx: AgentRunContext) {
  return tool(
    async ({ filePath, content }) => {
      ctx.callbacks.onStep?.();
      if (ctx.abortSignal.aborted) return "Aborted.";
      try {
        const resolved = resolveInWorkspace(ctx, filePath);
        await fs.mkdir(path.dirname(resolved), { recursive: true });
        await fs.writeFile(resolved, content, "utf-8");
        return `File written successfully: ${path.relative(ctx.workspace, resolved)}`;
      } catch (err: any) {
        return `Error writing file: ${err.message}`;
      }
    },
    {
      name: "write_file",
      description:
        "Write content to a file inside the evolve worktree. Creates parent directories. Refuses paths outside the worktree or on the orchestrator denylist.",
      schema: z.object({
        filePath: z.string().describe("Path (relative to worktree)"),
        content: z.string().describe("Content to write"),
      }),
    }
  );
}
