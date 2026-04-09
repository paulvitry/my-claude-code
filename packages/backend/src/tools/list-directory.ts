import { tool } from "@langchain/core/tools";
import { z } from "zod";
import * as fs from "fs/promises";
import * as path from "path";
import type { AgentRunContext } from "../context.js";
import { resolveInWorkspace } from "../evolve/guards.js";

export const listDirectoryTool = tool(
  async ({ dirPath, recursive = false }) => {
    try {
      const resolved = path.resolve(dirPath);

      if (recursive) {
        const entries: string[] = [];
        async function walk(dir: string, prefix: string) {
          const items = await fs.readdir(dir, { withFileTypes: true });
          for (const item of items) {
            if (item.name.startsWith(".") || item.name === "node_modules") continue;
            const relative = prefix ? `${prefix}/${item.name}` : item.name;
            if (item.isDirectory()) {
              entries.push(`${relative}/`);
              await walk(path.join(dir, item.name), relative);
            } else {
              entries.push(relative);
            }
          }
        }
        await walk(resolved, "");
        return entries.join("\n") || "(empty directory)";
      }

      const items = await fs.readdir(resolved, { withFileTypes: true });
      const result = items
        .filter((i) => !i.name.startsWith("."))
        .map((i) => (i.isDirectory() ? `${i.name}/` : i.name))
        .join("\n");

      return result || "(empty directory)";
    } catch (err: any) {
      return `Error listing directory: ${err.message}`;
    }
  },
  {
    name: "list_directory",
    description:
      "List files and directories in a given path. Directories are suffixed with /. Hidden files and node_modules are excluded.",
    schema: z.object({
      dirPath: z.string().describe("Path to the directory to list"),
      recursive: z
        .boolean()
        .optional()
        .describe("If true, list recursively. Defaults to false."),
    }),
  }
);

export function createListDirectoryTool(ctx: AgentRunContext) {
  return tool(
    async ({ dirPath, recursive = false }) => {
      ctx.callbacks.onStep?.();
      if (ctx.abortSignal.aborted) return "Aborted.";
      try {
        const resolved = resolveInWorkspace(ctx, dirPath);
        if (recursive) {
          const entries: string[] = [];
          async function walk(dir: string, prefix: string) {
            const items = await fs.readdir(dir, { withFileTypes: true });
            for (const item of items) {
              if (item.name.startsWith(".") || item.name === "node_modules") continue;
              const relative = prefix ? `${prefix}/${item.name}` : item.name;
              if (item.isDirectory()) {
                entries.push(`${relative}/`);
                await walk(path.join(dir, item.name), relative);
              } else {
                entries.push(relative);
              }
            }
          }
          await walk(resolved, "");
          return entries.join("\n") || "(empty directory)";
        }
        const items = await fs.readdir(resolved, { withFileTypes: true });
        const result = items
          .filter((i) => !i.name.startsWith("."))
          .map((i) => (i.isDirectory() ? `${i.name}/` : i.name))
          .join("\n");
        return result || "(empty directory)";
      } catch (err: any) {
        return `Error listing directory: ${err.message}`;
      }
    },
    {
      name: "list_directory",
      description:
        "List files and directories inside the evolve worktree. Hidden files and node_modules excluded.",
      schema: z.object({
        dirPath: z.string().describe("Path (relative to worktree). Use '.' for the worktree root."),
        recursive: z.boolean().optional().describe("List recursively"),
      }),
    }
  );
}
