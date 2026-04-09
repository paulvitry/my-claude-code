import { execa, type ExecaError } from "execa";

/**
 * Typed wrapper around `gh` and `git` CLIs.
 *
 * - All methods take an explicit `cwd` so the same wrapper works for both
 *   the worktree (during implementation) and the main checkout (during
 *   migration).
 * - Methods throw GhError on non-zero exit unless explicitly tolerated;
 *   callers in the orchestrator catch and surface to the activity log.
 * - Never construct shell strings — always use execa argument arrays so
 *   user-provided fields (titles, branch names) cannot inject commands.
 */

export class GhError extends Error {
  exitCode: number;
  stdout: string;
  stderr: string;
  constructor(message: string, exitCode: number, stdout: string, stderr: string) {
    super(message);
    this.name = "GhError";
    this.exitCode = exitCode;
    this.stdout = stdout;
    this.stderr = stderr;
  }
}

function coerceString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v == null) return "";
  if (v instanceof Uint8Array) return Buffer.from(v).toString("utf-8");
  if (Array.isArray(v)) return v.map(coerceString).join("\n");
  return String(v);
}

async function run(
  cmd: string,
  args: string[],
  opts: { cwd: string; tolerateNonZero?: boolean }
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const result = await execa(cmd, args, { cwd: opts.cwd, reject: false });
    const stdout = coerceString(result.stdout);
    const stderr = coerceString(result.stderr);
    const exitCode = result.exitCode ?? -1;
    if (exitCode !== 0 && !opts.tolerateNonZero) {
      throw new GhError(
        `${cmd} ${args.join(" ")} failed with exit ${exitCode}: ${stderr || stdout}`,
        exitCode,
        stdout,
        stderr
      );
    }
    return { stdout, stderr, exitCode };
  } catch (err) {
    if (err instanceof GhError) throw err;
    const e = err as ExecaError;
    throw new GhError(
      `${cmd} ${args.join(" ")} threw: ${e.message}`,
      -1,
      coerceString((e as { stdout?: unknown }).stdout),
      coerceString((e as { stderr?: unknown }).stderr)
    );
  }
}

export const gh = {
  // ─── Preflight ────────────────────────────────────────────────────────────
  async ensureAuth(): Promise<void> {
    await run("gh", ["auth", "status"], { cwd: process.cwd() });
  },

  async ensureRemote(cwd: string): Promise<string> {
    const { stdout } = await run("git", ["remote", "get-url", "origin"], { cwd });
    return stdout.trim();
  },

  // ─── Branch / commit ──────────────────────────────────────────────────────
  async currentSha(cwd: string): Promise<string> {
    const { stdout } = await run("git", ["rev-parse", "HEAD"], { cwd });
    return stdout.trim();
  },

  async createBranch(name: string, cwd: string): Promise<void> {
    // -B forces creation/reset; safe because the caller has already ensured
    // the worktree is reset to clean main.
    await run("git", ["checkout", "-B", name], { cwd });
  },

  async checkout(ref: string, cwd: string): Promise<void> {
    await run("git", ["checkout", ref], { cwd });
  },

  async add(paths: string[], cwd: string): Promise<void> {
    await run("git", ["add", "--", ...paths], { cwd });
  },

  async addAll(cwd: string): Promise<void> {
    await run("git", ["add", "-A"], { cwd });
  },

  async commit(message: string, cwd: string): Promise<string> {
    await run("git", ["commit", "-m", message], { cwd });
    return this.currentSha(cwd);
  },

  async hasChanges(cwd: string): Promise<boolean> {
    const { stdout } = await run("git", ["status", "--porcelain"], { cwd });
    return stdout.trim().length > 0;
  },

  /**
   * Returns true if the worktree has any meaningful diff against the given
   * base ref — counting BOTH uncommitted modifications and commits the agent
   * may have made on its own. This is the right check for "did the
   * implementer accomplish anything?" because the prompt asks the agent not
   * to commit, but agents being agents, they sometimes do anyway.
   */
  async hasChangesAgainst(base: string, cwd: string): Promise<boolean> {
    const { stdout: workingDiff } = await run("git", ["status", "--porcelain"], { cwd });
    if (workingDiff.trim().length > 0) return true;
    const { stdout: committedDiff } = await run(
      "git",
      ["diff", "--name-only", `${base}...HEAD`],
      { cwd }
    );
    return committedDiff.trim().length > 0;
  },

  async push(branch: string, cwd: string): Promise<void> {
    await run("git", ["push", "-u", "origin", branch], { cwd });
  },

  // ─── Diff ────────────────────────────────────────────────────────────────
  async diffAgainst(base: string, cwd: string): Promise<string> {
    const { stdout } = await run("git", ["diff", `${base}...HEAD`], { cwd });
    return stdout;
  },

  async changedFiles(base: string, cwd: string): Promise<string[]> {
    const { stdout } = await run("git", ["diff", "--name-only", `${base}...HEAD`], { cwd });
    return stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  },

  async diffStats(base: string, cwd: string): Promise<{ filesChanged: number; additions: number; deletions: number }> {
    const { stdout } = await run("git", ["diff", "--shortstat", `${base}...HEAD`], { cwd });
    // e.g. " 3 files changed, 42 insertions(+), 7 deletions(-)"
    const filesMatch = stdout.match(/(\d+) files? changed/);
    const addMatch = stdout.match(/(\d+) insertions?\(\+\)/);
    const delMatch = stdout.match(/(\d+) deletions?\(-\)/);
    return {
      filesChanged: filesMatch ? parseInt(filesMatch[1], 10) : 0,
      additions: addMatch ? parseInt(addMatch[1], 10) : 0,
      deletions: delMatch ? parseInt(delMatch[1], 10) : 0,
    };
  },

  // ─── PRs ─────────────────────────────────────────────────────────────────
  async openPr(opts: {
    title: string;
    body: string;
    base: string;
    head: string;
    cwd: string;
  }): Promise<{ number: number; url: string }> {
    const { stdout } = await run(
      "gh",
      [
        "pr",
        "create",
        "--title",
        opts.title,
        "--body",
        opts.body,
        "--base",
        opts.base,
        "--head",
        opts.head,
      ],
      { cwd: opts.cwd }
    );
    // gh prints the PR URL on success
    const url = stdout.trim().split("\n").pop() ?? "";
    const numMatch = url.match(/\/pull\/(\d+)$/);
    if (!numMatch) {
      throw new GhError(`Could not parse PR number from gh output: ${stdout}`, 0, stdout, "");
    }
    return { number: parseInt(numMatch[1], 10), url };
  },

  async getPrState(number: number, cwd: string): Promise<string> {
    const { stdout } = await run(
      "gh",
      ["pr", "view", String(number), "--json", "state", "-q", ".state"],
      { cwd }
    );
    return stdout.trim();
  },

  async commentPr(number: number, body: string, cwd: string): Promise<void> {
    await run("gh", ["pr", "comment", String(number), "--body", body], { cwd });
  },

  async mergePr(
    number: number,
    method: "squash" | "merge" | "rebase",
    cwd: string
  ): Promise<string> {
    const flag = method === "squash" ? "--squash" : method === "rebase" ? "--rebase" : "--merge";
    // Detach the worktree first so `gh pr merge --delete-branch` can safely
    // remove the local branch (gh refuses to delete a checked-out branch and
    // throws — but only AFTER the remote merge has already succeeded, leaving
    // us in a half-state where GitHub says merged and the DB says open).
    await run("git", ["checkout", "--detach"], { cwd });
    await run("gh", ["pr", "merge", String(number), flag, "--delete-branch"], { cwd });
    // The merge is now on origin/main. Fetch and return that SHA.
    await run("git", ["fetch", "origin", "main"], { cwd });
    const { stdout } = await run("git", ["rev-parse", "origin/main"], { cwd });
    return stdout.trim();
  },

  // ─── Main checkout ops (used by migration) ───────────────────────────────
  async fetchMain(cwd: string): Promise<void> {
    await run("git", ["fetch", "origin", "main"], { cwd });
  },

  async pullMain(cwd: string): Promise<void> {
    await run("git", ["checkout", "main"], { cwd });
    await run("git", ["pull", "--ff-only", "origin", "main"], { cwd });
  },

  async revertMerge(mergeSha: string, cwd: string): Promise<void> {
    await run(
      "git",
      ["revert", "-m", "1", "--no-edit", mergeSha],
      { cwd }
    );
    await run("git", ["push", "origin", "main"], { cwd });
  },

  async resetHard(sha: string, cwd: string): Promise<void> {
    await run("git", ["reset", "--hard", sha], { cwd });
  },

  async cleanFd(cwd: string): Promise<void> {
    await run("git", ["clean", "-fd"], { cwd });
  },
};

export type Gh = typeof gh;
