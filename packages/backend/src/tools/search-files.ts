import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { execFile } from "child_process";
import { promisify } from "util";
import * as path from "path";
import type { AgentRunContext } from "../context.js";
import { resolveInWorkspace } from "../evolve/guards.js";

const execFileAsync = promisify(execFile);

export const searchFilesTool = tool(
  async ({ pattern, dirPath = ".", glob }) => {
    try {
      const resolved = path.resolve(dirPath);
      const args = ["-rn", "--color=never"];

      if (glob) {
        args.push(`--include=${glob}`);
      }

      // Exclude common noisy dirs
      args.push("--exclude-dir=node_modules");
      args.push("--exclude-dir=.git");
      args.push("--exclude-dir=dist");

      args.push(pattern, resolved);

      const { stdout } = await execFileAsync("grep", args, {
        maxBuffer: 1024 * 1024,
        timeout: 10000,
      });

      const lines = stdout.split("\n").filter(Boolean);
      if (lines.length > 50) {
        return lines.slice(0, 50).join("\n") + `\n\n... (${lines.length - 50} more matches)`;
      }

      return lines.join("\n") || "No matches found.";
    } catch (err: any) {
      if (err.code === 1) return "No matches found.";
      return `Error searching: ${err.message}`;
    }
  },
  {
    name: "search_files",
    description:
      "Search for a pattern in files using grep. Returns matching lines with file paths and line numbers. Supports regex patterns.",
    schema: z.object({
      pattern: z.string().describe("Regex pattern to search for"),
      dirPath: z
        .string()
        .optional()
        .describe("Directory to search in. Defaults to current directory."),
      glob: z
        .string()
        .optional()
        .describe("File glob pattern to filter (e.g., '*.ts', '*.py')"),
    }),
  }
);

export function createSearchFilesTool(ctx: AgentRunContext) {
  return tool(
    async ({ pattern, dirPath = ".", glob }) => {
      ctx.callbacks.onStep?.();
      if (ctx.abortSignal.aborted) return "Aborted.";
      try {
        const resolved = resolveInWorkspace(ctx, dirPath);
        const args = ["-rn", "--color=never"];
        if (glob) args.push(`--include=${glob}`);
        args.push("--exclude-dir=node_modules");
        args.push("--exclude-dir=.git");
        args.push("--exclude-dir=dist");
        args.push(pattern, resolved);
        const { stdout } = await execFileAsync("grep", args, {
          maxBuffer: 1024 * 1024,
          timeout: 10000,
        });
        const lines = stdout.split("\n").filter(Boolean);
        if (lines.length > 50) {
          return lines.slice(0, 50).join("\n") + `\n\n... (${lines.length - 50} more matches)`;
        }
        return lines.join("\n") || "No matches found.";
      } catch (err: any) {
        if (err.code === 1) return "No matches found.";
        return `Error searching: ${err.message}`;
      }
    },
    {
      name: "search_files",
      description:
        "Search for a regex pattern inside the evolve worktree using grep. Returns matching lines.",
      schema: z.object({
        pattern: z.string().describe("Regex pattern"),
        dirPath: z.string().optional().describe("Directory (relative to worktree). Defaults to '.'."),
        glob: z.string().optional().describe("File glob filter (e.g. '*.ts')"),
      }),
    }
  );
}
