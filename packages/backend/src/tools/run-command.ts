import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { spawn } from "child_process";
import * as path from "path";

export const runCommandTool = tool(
  async ({ command, cwd, timeout = 30000 }) => {
    const resolved = cwd ? path.resolve(cwd) : process.cwd();

    return new Promise<string>((resolve) => {
      let output = "";
      let killed = false;

      const proc = spawn("sh", ["-c", command], {
        cwd: resolved,
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      });

      const timer = setTimeout(() => {
        killed = true;
        proc.kill("SIGTERM");
        setTimeout(() => {
          if (!proc.killed) proc.kill("SIGKILL");
        }, 5000);
      }, timeout);

      proc.stdout.on("data", (data) => {
        output += data.toString();
      });

      proc.stderr.on("data", (data) => {
        output += data.toString();
      });

      proc.on("close", (code) => {
        clearTimeout(timer);
        if (killed) {
          resolve(`Command timed out after ${timeout}ms.\n\nPartial output:\n${output}`);
        } else {
          const header = `Exit code: ${code}\n\n`;
          // Truncate very long output
          if (output.length > 50000) {
            resolve(
              header +
                output.slice(0, 25000) +
                "\n\n... (output truncated) ...\n\n" +
                output.slice(-25000)
            );
          } else {
            resolve(header + output);
          }
        }
      });

      proc.on("error", (err) => {
        clearTimeout(timer);
        resolve(`Error running command: ${err.message}`);
      });
    });
  },
  {
    name: "run_command",
    description:
      "Run a shell command and return its output (stdout + stderr). Use this to run tests, build commands, git operations, etc. Commands time out after 30 seconds by default.",
    schema: z.object({
      command: z.string().describe("The shell command to execute"),
      cwd: z
        .string()
        .optional()
        .describe("Working directory for the command. Defaults to current directory."),
      timeout: z
        .number()
        .optional()
        .describe("Timeout in milliseconds. Defaults to 30000 (30s)."),
    }),
  }
);
