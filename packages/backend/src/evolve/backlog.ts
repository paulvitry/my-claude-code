import * as fs from "fs";
import * as path from "path";
import { ChatAnthropic } from "@langchain/anthropic";
import { HumanMessage } from "@langchain/core/messages";
import { config } from "../config.js";
import { BacklogSchema, type Backlog } from "./schemas.js";
import { TokenTrackerCallback, type TokenUsage } from "./token-tracker.js";
import { mainCheckoutPath } from "./worktree.js";

/**
 * Generate a 20-feature backlog by snapshotting the repo and asking the
 * model for a structured proposal. One LLM call. Token usage is forwarded
 * via the supplied callback so the orchestrator can bill it as overhead
 * (no feature_id at this point — credit decrement only).
 */

const MAX_TREE_ENTRIES = 600;

function safeReadFile(p: string, maxBytes = 4000): string | null {
  try {
    const stat = fs.statSync(p);
    if (!stat.isFile()) return null;
    const buf = fs.readFileSync(p, "utf-8");
    return buf.length > maxBytes ? buf.slice(0, maxBytes) + "\n…(truncated)" : buf;
  } catch {
    return null;
  }
}

function snapshotTree(root: string): string[] {
  const entries: string[] = [];
  const SKIP = new Set(["node_modules", ".git", "dist", "data", "coverage", ".vscode"]);

  function walk(dir: string, prefix: string) {
    if (entries.length >= MAX_TREE_ENTRIES) return;
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (item.name.startsWith(".")) continue;
      if (SKIP.has(item.name)) continue;
      const rel = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.isDirectory()) {
        walk(path.join(dir, item.name), rel);
      } else {
        entries.push(rel);
        if (entries.length >= MAX_TREE_ENTRIES) return;
      }
    }
  }

  walk(root, "");
  return entries;
}

export async function generateBacklog(opts: {
  onTokens: (usage: TokenUsage) => void;
  signal?: AbortSignal;
}): Promise<Backlog> {
  const root = mainCheckoutPath();
  const tree = snapshotTree(root);

  const rootPkg = safeReadFile(path.join(root, "package.json"), 2000) ?? "";
  const backendPkg =
    safeReadFile(path.join(root, "packages/backend/package.json"), 2000) ?? "";
  const frontendPkg =
    safeReadFile(path.join(root, "packages/frontend/package.json"), 2000) ?? "";
  const readme = safeReadFile(path.join(root, "README.md"), 4000) ?? "(no README)";

  const treeBlock = tree.slice(0, MAX_TREE_ENTRIES).join("\n");

  const prompt = `You are proposing the next 20 features for this open-source project.

# Repo overview

## File tree (truncated to ${MAX_TREE_ENTRIES} entries)
${treeBlock}

## Root package.json
${rootPkg}

## Backend package.json
${backendPkg}

## Frontend package.json
${frontendPkg}

## README
${readme}

# Your task

Propose **exactly 20** concrete, shippable features for this project. Each feature MUST be:

- **Independently mergeable in a single PR** touching no more than ~10 files.
- **Concretely scoped** — no architectural overhauls, no "rewrite X", no multi-week initiatives.
- **User-visible or DX-improving** — focus on UI improvements, performance wins,
  developer ergonomics, tests, docs, error handling, missing edge cases.
- **Implementable by an autonomous coding agent** with read/write/edit/grep/run-command
  tools, no human in the loop.

For each feature provide:
- title (≤120 chars)
- slug (lowercase kebab-case, ≤80 chars, unique)
- description (2–3 sentences explaining what changes)
- rationale (why this matters)
- acceptance_criteria (1–10 short bullet points the implementer must satisfy)
- estimated_files_touched (integer 1–30)
- impact_score (1–10, higher = more user value)
- effort_score (1–10, higher = more work)

Avoid: anything touching the orchestrator/evolve subsystem, anything that needs a
new external service or API key, anything that requires database migrations beyond
trivial column additions, anything that touches CI/CD config.`;

  const model = new ChatAnthropic({
    model: config.modelName,
    anthropicApiKey: config.anthropicApiKey,
    callbacks: [new TokenTrackerCallback(opts.onTokens)],
  });

  const structured = model.withStructuredOutput(BacklogSchema, {
    name: "backlog_proposal",
  });

  const result = (await structured.invoke([new HumanMessage(prompt)], {
    signal: opts.signal,
  })) as Backlog;

  return result;
}
