import { tool } from "@langchain/core/tools";
import { z } from "zod";
import * as fs from "fs/promises";
import * as path from "path";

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
