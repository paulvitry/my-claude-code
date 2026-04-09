import * as path from "path";
import type { AgentRunContext } from "../context.js";

/**
 * Paths (relative to repo root / workspace root) the implementer agent
 * is forbidden from touching. These are the orchestrator's own source files —
 * if the agent could rewrite them, it could break the loop that's running it.
 *
 * Enforced in three places (defense in depth):
 *   1. file-tool factories — refuse reads/writes that resolve into these paths
 *   2. run-command factory — refuse command lines that mention these paths
 *   3. post-commit check in the orchestrator — `git diff --name-only` must
 *      not contain any of these
 */
export const SELF_EDIT_DENYLIST: readonly string[] = [
  "packages/backend/src/evolve",
  "packages/backend/src/graph/reviewer-agent.ts",
  "packages/backend/src/routes/evolve.ts",
  "packages/backend/src/context.ts",
  "scripts/evolve-runner.mjs",
];

/**
 * Resolve a (possibly relative) user-supplied path against the workspace root
 * and refuse anything that escapes the workspace boundary or lands in the
 * denylist.
 *
 * Throws on violation — callers should let the error bubble up so the agent
 * sees it as a tool error and learns to stop trying.
 */
export function resolveInWorkspace(ctx: AgentRunContext, p: string): string {
  const resolved = path.isAbsolute(p)
    ? path.resolve(p)
    : path.resolve(ctx.workspace, p);

  const workspaceWithSep = ctx.workspace.endsWith(path.sep)
    ? ctx.workspace
    : ctx.workspace + path.sep;

  if (resolved !== ctx.workspace && !resolved.startsWith(workspaceWithSep)) {
    throw new Error(
      `Path escapes workspace: ${p} → ${resolved} (workspace: ${ctx.workspace})`
    );
  }

  const rel = path.relative(ctx.workspace, resolved);
  for (const denied of SELF_EDIT_DENYLIST) {
    if (rel === denied || rel.startsWith(denied + path.sep) || rel.startsWith(denied + "/")) {
      throw new Error(
        `Path is on self-edit denylist (orchestrator source files): ${rel}`
      );
    }
  }

  return resolved;
}

/**
 * Defense-in-depth check for `run_command`: refuses any command line that
 * literally mentions a denylisted path. Blunt instrument — but it catches
 * the obvious cases of `sed -i ... evolve/orchestrator.ts`, `rm -rf evolve`,
 * `git checkout main -- src/evolve/...`, etc.
 */
export function commandReferencesDenylist(command: string): string | null {
  for (const denied of SELF_EDIT_DENYLIST) {
    if (command.includes(denied)) return denied;
    // also catch the basename for e.g. `vim orchestrator.ts` from inside src/evolve
    const base = path.basename(denied);
    if (base.endsWith(".ts") || base.endsWith(".mjs")) {
      // only refuse the basename if it's distinctive enough
      if (base !== "evolve" && command.includes(base)) return denied;
    }
  }
  return null;
}

/**
 * Used by the post-commit check in the orchestrator. Pass the list of
 * changed files (relative to repo root, e.g. from `git diff --name-only`)
 * and get back any that violated the denylist.
 */
export function findDenylistViolations(changedFiles: string[]): string[] {
  const violations: string[] = [];
  for (const f of changedFiles) {
    for (const denied of SELF_EDIT_DENYLIST) {
      if (f === denied || f.startsWith(denied + "/")) {
        violations.push(f);
        break;
      }
    }
  }
  return violations;
}
