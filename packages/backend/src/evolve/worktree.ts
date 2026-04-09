import * as path from "path";
import * as fs from "fs";
import { execa } from "execa";

/**
 * Manages the sibling git worktree where the implementer agent does its work.
 *
 * Layout:
 *   /Users/.../my-claude-code             ← main checkout (running backend)
 *   /Users/.../my-claude-code-evolve      ← worktree, branch evolve/feat-*
 *
 * The orchestrator drives this — chat paths never touch it.
 */

export interface WorktreeConfig {
  /** Absolute path to the main checkout (the running backend's repo). */
  mainCheckout: string;
  /** Absolute path to the sibling worktree. */
  worktreePath: string;
}

function defaultWorktreeConfig(): WorktreeConfig {
  // packages/backend/dist/evolve/worktree.js → up 4 = repo root
  // packages/backend/src/evolve/worktree.ts (tsx) → up 4 = repo root
  // Use a robust strategy: walk up from cwd until we find a .git
  let dir = process.cwd();
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) break;
    dir = path.dirname(dir);
  }
  const mainCheckout = dir;
  const parent = path.dirname(mainCheckout);
  const baseName = path.basename(mainCheckout);
  const worktreePath = path.join(parent, `${baseName}-evolve`);
  return { mainCheckout, worktreePath };
}

let cachedConfig: WorktreeConfig | null = null;

export function getWorktreeConfig(): WorktreeConfig {
  if (!cachedConfig) cachedConfig = defaultWorktreeConfig();
  return cachedConfig;
}

export function setWorktreeConfig(c: WorktreeConfig) {
  cachedConfig = c;
}

async function run(cmd: string, args: string[], cwd: string) {
  const r = await execa(cmd, args, { cwd, reject: false });
  if (r.exitCode !== 0) {
    throw new Error(
      `${cmd} ${args.join(" ")} failed in ${cwd} (exit ${r.exitCode}): ${r.stderr || r.stdout}`
    );
  }
  return r;
}

/**
 * Make sure the worktree exists. If not, create it via `git worktree add`.
 * If it already exists, leave it alone — `resetWorktreeToMain` is the next
 * step before each feature.
 */
export async function ensureWorktree(): Promise<WorktreeConfig> {
  const cfg = getWorktreeConfig();

  if (fs.existsSync(cfg.worktreePath) && fs.existsSync(path.join(cfg.worktreePath, ".git"))) {
    return cfg;
  }

  // Make sure main is up to date in the main checkout first.
  await run("git", ["fetch", "origin", "main"], cfg.mainCheckout);

  // Create the worktree on a detached commit pointing at origin/main.
  // We'll create a feature branch from inside it later.
  await run(
    "git",
    ["worktree", "add", "--detach", cfg.worktreePath, "origin/main"],
    cfg.mainCheckout
  );

  // Install deps in the worktree (the worktree shares .git but not node_modules).
  // Use npm ci if a lockfile exists, else npm install.
  const lockExists = fs.existsSync(path.join(cfg.mainCheckout, "package-lock.json"));
  await run(
    "npm",
    [lockExists ? "ci" : "install"],
    cfg.worktreePath
  );

  return cfg;
}

/**
 * Reset the worktree to a clean origin/main: fetch, detach, hard reset, clean
 * untracked. Used at the start of every feature run so the previous feature's
 * branch (now merged or abandoned) doesn't leak in.
 *
 * Important: we deliberately stay on a **detached HEAD** at origin/main rather
 * than checking out a branch called `main`. The main checkout (the running
 * backend's repo) already owns the `main` branch, and git refuses to check out
 * the same branch in two worktrees at once. The next feature run creates a
 * fresh `evolve/feat-*` branch via gh.createBranch(), starting from this
 * detached point.
 */
export async function resetWorktreeToMain(): Promise<void> {
  const cfg = await ensureWorktree();
  await run("git", ["fetch", "origin", "main"], cfg.worktreePath);
  // Discard local mods FIRST so the next checkout doesn't fail with
  // "your local changes would be overwritten". This handles the case where
  // a previous feature run crashed mid-edit and left dirty files behind.
  // -f covers both unstaged changes and a dirty working tree on a feature branch.
  await run("git", ["reset", "--hard", "HEAD"], cfg.worktreePath);
  await run("git", ["clean", "-fd"], cfg.worktreePath);
  // Now safely move to a fresh detached HEAD on origin/main.
  await run("git", ["checkout", "-f", "--detach", "origin/main"], cfg.worktreePath);
  await run("git", ["reset", "--hard", "origin/main"], cfg.worktreePath);
  await run("git", ["clean", "-fd"], cfg.worktreePath);
}

/**
 * Remove the worktree entirely. Only used during dev/teardown — not in the
 * normal loop.
 */
export async function removeWorktree(): Promise<void> {
  const cfg = getWorktreeConfig();
  if (!fs.existsSync(cfg.worktreePath)) return;
  await run("git", ["worktree", "remove", "--force", cfg.worktreePath], cfg.mainCheckout);
}

export function worktreePath(): string {
  return getWorktreeConfig().worktreePath;
}

export function mainCheckoutPath(): string {
  return getWorktreeConfig().mainCheckout;
}
