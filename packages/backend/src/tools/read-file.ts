import { tool } from "@langchain/core/tools";
import { z } from "zod";
import * as fs from "fs/promises";
import * as path from "path";
import type { AgentRunContext } from "../context.js";
import { resolveInWorkspace } from "../evolve/guards.js";

export const readFileTool = tool(
  async ({ filePath, startLine, endLine }) => {
    try {
      const resolved = path.resolve(filePath);
      const content = await fs.readFile(resolved, "utf-8");
      const lines = content.split("\n");

      const start = startLine ? startLine - 1 : 0;
      const end = endLine ? endLine : lines.length;
      const slice = lines.slice(start, end);

      const numbered = slice
        .map((line, i) => `${start + i + 1}\t${line}`)
        .join("\n");

      return numbered;
    } catch (err: any) {
      return `Error reading file: ${err.message}`;
    }
  },
  {
    name: "read_file",
    description:
      "Read the contents of a file. Returns the file content with line numbers. Optionally specify startLine and endLine to read a specific range.",
    schema: z.object({
      filePath: z.string().describe("Path to the file to read"),
      startLine: z
        .number()
        .optional()
        .describe("Start line number (1-based, inclusive)"),
      endLine: z
        .number()
        .optional()
        .describe("End line number (1-based, inclusive)"),
    }),
  }
);

/**
 * Factory variant scoped to ctx.workspace. Relative paths resolve against
 * the worktree, absolute paths are accepted only if they fall inside it.
 * Denylisted orchestrator files are refused.
 */
export function createReadFileTool(ctx: AgentRunContext) {
  return tool(
    async ({ filePath, startLine, endLine }) => {
      ctx.callbacks.onStep?.();
      if (ctx.abortSignal.aborted) return "Aborted.";
      try {
        const resolved = resolveInWorkspace(ctx, filePath);
        const content = await fs.readFile(resolved, "utf-8");
        const lines = content.split("\n");
        const start = startLine ? startLine - 1 : 0;
        const end = endLine ? endLine : lines.length;
        const slice = lines.slice(start, end);
        return slice.map((line, i) => `${start + i + 1}\t${line}`).join("\n");
      } catch (err: any) {
        return `Error reading file: ${err.message}`;
      }
    },
    {
      name: "read_file",
      description:
        "Read a file inside the evolve worktree. Returns content with line numbers. Optionally pass startLine/endLine to read a range.",
      schema: z.object({
        filePath: z
          .string()
          .describe("Path to the file (relative to the worktree, or absolute inside it)"),
        startLine: z.number().optional().describe("Start line (1-based, inclusive)"),
        endLine: z.number().optional().describe("End line (1-based, inclusive)"),
      }),
    }
  );
}
