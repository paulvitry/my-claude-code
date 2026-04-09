import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { spawn } from "child_process";
import * as path from "path";
import type { AgentRunContext } from "../context.js";
import { commandReferencesDenylist } from "../evolve/guards.js";

/**
 * Shared shell-runner. Used by both the global tool (free cwd) and the
 * factory variant (cwd locked to ctx.workspace, with denylist + abort signal).
 */
function runShell(opts: {
  command: string;
  cwd: string;
  timeout: number;
  signal?: AbortSignal;
}): Promise<string> {
  const { command, cwd, timeout, signal } = opts;
  return new Promise((resolve) => {
    let output = "";
    let killed = false;

    const proc = spawn("sh", ["-c", command], {
      cwd,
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

    const onAbort = () => {
      killed = true;
      proc.kill("SIGTERM");
      setTimeout(() => {
        if (!proc.killed) proc.kill("SIGKILL");
      }, 2000);
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    proc.stdout.on("data", (data) => {
      output += data.toString();
    });
    proc.stderr.on("data", (data) => {
      output += data.toString();
    });

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      if (killed) {
        resolve(`Command aborted/timed out.\n\nPartial output:\n${output}`);
      } else {
        const header = `Exit code: ${code}\n\n`;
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
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve(`Error running command: ${err.message}`);
    });
  });
}

export const runCommandTool = tool(
  async ({ command, cwd, timeout = 30000 }) => {
    const resolved = cwd ? path.resolve(cwd) : process.cwd();

    return runShell({ command, cwd: resolved, timeout });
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

/**
 * Factory variant used by the evolve orchestrator. Locks `cwd` to the
 * worktree, refuses any command line that mentions denylisted orchestrator
 * paths, and respects the run's abort signal so the kill-switch can stop
 * a runaway shell.
 */
export function createRunCommandTool(ctx: AgentRunContext) {
  return tool(
    async ({ command, timeout = 30000 }) => {
      ctx.callbacks.onStep?.();
      if (ctx.abortSignal.aborted) {
        return "Aborted: run was cancelled before this command could run.";
      }
      const violation = commandReferencesDenylist(command);
      if (violation) {
        return `Refused: command references denylisted orchestrator path "${violation}". Pick a different approach that does not touch evolve internals.`;
      }
      return runShell({
        command,
        cwd: ctx.workspace,
        timeout: Math.min(timeout, 120_000),
        signal: ctx.abortSignal,
      });
    },
    {
      name: "run_command",
      description:
        "Run a shell command inside the evolve worktree. Use this to run tests, build commands, git operations, etc. Commands time out after 30s by default (max 120s). The working directory is locked to the worktree — do not try to cd elsewhere.",
      schema: z.object({
        command: z.string().describe("The shell command to execute"),
        timeout: z
          .number()
          .optional()
          .describe("Timeout in milliseconds. Defaults to 30000 (30s), max 120000."),
      }),
    }
  );
}
