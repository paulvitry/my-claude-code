import { getDb } from "./db.js";
import type { Credits } from "./types.js";

/**
 * Token budget tracking. Single-row `credits` table.
 *
 * The orchestrator calls `ensureBudget()` before every LLM invocation
 * (implementer + reviewer). When it throws, the loop catches and pauses.
 * Topping up via `addBudget()` automatically allows resume.
 */

export class BudgetExhaustedError extends Error {
  constructor() {
    super("Token budget exhausted");
    this.name = "BudgetExhaustedError";
  }
}

export function getCredits(): Credits {
  const row = getDb()
    .prepare("SELECT budget_tokens, used_tokens, updated_at FROM credits WHERE id = 1")
    .get() as Credits | undefined;
  return row ?? { budget_tokens: 0, used_tokens: 0, updated_at: 0 };
}

export function ensureBudget(): void {
  const c = getCredits();
  if (c.budget_tokens === 0 || c.used_tokens >= c.budget_tokens) {
    throw new BudgetExhaustedError();
  }
}

export function addUsage(
  featureId: number | null,
  usage: { input: number; output: number }
): void {
  const total = usage.input + usage.output;
  if (total <= 0) return;
  const db = getDb();
  const now = Date.now();
  db.prepare(
    "UPDATE credits SET used_tokens = used_tokens + ?, updated_at = ? WHERE id = 1"
  ).run(total, now);
  if (featureId != null) {
    db.prepare("UPDATE features SET tokens_used = tokens_used + ? WHERE id = ?").run(
      total,
      featureId
    );
  }
}

export function addBudget(tokens: number): Credits {
  const db = getDb();
  db.prepare(
    "UPDATE credits SET budget_tokens = budget_tokens + ?, updated_at = ? WHERE id = 1"
  ).run(tokens, Date.now());
  return getCredits();
}

export function setBudget(tokens: number): Credits {
  const db = getDb();
  db.prepare(
    "UPDATE credits SET budget_tokens = ?, updated_at = ? WHERE id = 1"
  ).run(tokens, Date.now());
  return getCredits();
}

export interface PerFeatureUsage {
  feature_id: number;
  title: string;
  tokens_used: number;
}

export function perFeatureUsage(): PerFeatureUsage[] {
  return getDb()
    .prepare(
      `SELECT id AS feature_id, title, tokens_used
       FROM features
       WHERE tokens_used > 0
       ORDER BY tokens_used DESC`
    )
    .all() as PerFeatureUsage[];
}
