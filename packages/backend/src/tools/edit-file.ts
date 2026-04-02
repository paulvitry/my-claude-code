import { tool } from "@langchain/core/tools";
import { z } from "zod";
import * as fs from "fs/promises";
import * as path from "path";

export const editFileTool = tool(
  async ({ filePath, oldText, newText }) => {
    try {
      const resolved = path.resolve(filePath);
      const content = await fs.readFile(resolved, "utf-8");

      if (!content.includes(oldText)) {
        return `Error: oldText not found in file. Make sure you provide the exact text to replace.`;
      }

      const occurrences = content.split(oldText).length - 1;
      if (occurrences > 1) {
        return `Error: oldText found ${occurrences} times. Provide a more specific string to match exactly once.`;
      }

      const updated = content.replace(oldText, newText);
      await fs.writeFile(resolved, updated, "utf-8");

      // Generate a simple diff
      const oldLines = oldText.split("\n");
      const newLines = newText.split("\n");
      const diff = [
        `--- ${filePath}`,
        `+++ ${filePath}`,
        ...oldLines.map((l) => `- ${l}`),
        ...newLines.map((l) => `+ ${l}`),
      ].join("\n");

      return `File edited successfully.\n\n${diff}`;
    } catch (err: any) {
      return `Error editing file: ${err.message}`;
    }
  },
  {
    name: "edit_file",
    description:
      "Edit a file by replacing an exact string match. The oldText must appear exactly once in the file. Use this for surgical edits instead of rewriting entire files.",
    schema: z.object({
      filePath: z.string().describe("Path to the file to edit"),
      oldText: z
        .string()
        .describe("The exact text to find and replace (must be unique in the file)"),
      newText: z.string().describe("The replacement text"),
    }),
  }
);
