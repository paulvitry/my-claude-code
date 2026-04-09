import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { getDb } from "../evolve/db.js";
import { orchestrator } from "../evolve/orchestrator.js";
import {
  log,
  recent as recentEvents,
  subscribe as subscribeActivity,
} from "../evolve/activity-log.js";
import {
  getCredits,
  addBudget,
  setBudget,
  perFeatureUsage,
} from "../evolve/credits.js";
import type {
  Feature,
  PR,
  Migration,
  ActivityEvent,
  ReviewReasoning,
  DiffStats,
} from "../evolve/types.js";

/**
 * Hono sub-app mounted at `/api/evolve` from packages/backend/src/index.ts.
 *
 * Read endpoints are simple SQL → JSON. Mutating endpoints (start/stop/budget)
 * delegate to the singleton orchestrator. The activity stream is SSE,
 * subscribed to the in-process EventEmitter from activity-log.ts.
 */

export const evolveRoutes = new Hono();

// ─── Status & control ───────────────────────────────────────────────────────

evolveRoutes.get("/status", (c) => {
  return c.json(orchestrator.snapshot());
});

evolveRoutes.post("/start", async (c) => {
  let body: { budgetTokens?: number } = {};
  try {
    body = await c.req.json();
  } catch {
    // empty body is fine
  }
  if (body.budgetTokens && body.budgetTokens > 0) {
    setBudget(body.budgetTokens);
  }
  const snap = orchestrator.start();
  return c.json(snap);
});

evolveRoutes.post("/stop", (c) => {
  return c.json(orchestrator.stop());
});

// ─── Backlog ────────────────────────────────────────────────────────────────

evolveRoutes.get("/backlog", (c) => {
  const rows = getDb()
    .prepare(
      `SELECT id, slug, title, description, rationale, acceptance_criteria,
              impact_score, effort_score, rank, status, iteration, tokens_used,
              created_at, started_at, completed_at
       FROM features
       ORDER BY rank ASC`
    )
    .all() as Array<Omit<Feature, "acceptance_criteria"> & { acceptance_criteria: string }>;

  const features: Feature[] = rows.map((r) => ({
    ...r,
    acceptance_criteria: r.acceptance_criteria ? JSON.parse(r.acceptance_criteria) : [],
  }));
  return c.json({ features });
});

evolveRoutes.post("/backlog/regenerate", (c) => {
  const snap = orchestrator.snapshot();
  if (snap.state !== "idle" && snap.state !== "paused") {
    return c.json(
      { error: `Cannot regenerate while state is ${snap.state}. Stop first.` },
      400
    );
  }
  // Drop all pending features; keep history (merged / failed_*).
  getDb().prepare(`DELETE FROM features WHERE status = 'pending'`).run();
  log({ event_type: "state_change", payload: { message: "backlog cleared by user" } });
  return c.json({ ok: true });
});

// ─── PRs ────────────────────────────────────────────────────────────────────

evolveRoutes.get("/prs", (c) => {
  const rows = getDb()
    .prepare(
      `SELECT id, feature_id, branch, gh_number, url, head_sha, state,
              review_verdict, review_reasoning, diff_stats, test_output,
              merged_at, created_at
       FROM prs
       ORDER BY id DESC`
    )
    .all() as Array<
      Omit<PR, "review_reasoning" | "diff_stats"> & {
        review_reasoning: string | null;
        diff_stats: string | null;
      }
    >;

  const prs: PR[] = rows.map((r) => ({
    ...r,
    review_reasoning: r.review_reasoning
      ? (JSON.parse(r.review_reasoning) as ReviewReasoning)
      : null,
    diff_stats: r.diff_stats ? (JSON.parse(r.diff_stats) as DiffStats) : null,
  }));
  return c.json({ prs });
});

evolveRoutes.get("/prs/:id", (c) => {
  const id = parseInt(c.req.param("id"), 10);
  const row = getDb()
    .prepare(
      `SELECT id, feature_id, branch, gh_number, url, head_sha, state,
              review_verdict, review_reasoning, diff_stats, test_output,
              merged_at, created_at
       FROM prs WHERE id = ?`
    )
    .get(id) as
    | (Omit<PR, "review_reasoning" | "diff_stats"> & {
        review_reasoning: string | null;
        diff_stats: string | null;
      })
    | undefined;
  if (!row) return c.json({ error: "Not found" }, 404);
  const pr: PR = {
    ...row,
    review_reasoning: row.review_reasoning
      ? (JSON.parse(row.review_reasoning) as ReviewReasoning)
      : null,
    diff_stats: row.diff_stats ? (JSON.parse(row.diff_stats) as DiffStats) : null,
  };
  return c.json(pr);
});

// ─── Credits ────────────────────────────────────────────────────────────────

evolveRoutes.get("/credits", (c) => {
  return c.json({
    ...getCredits(),
    per_feature: perFeatureUsage(),
  });
});

evolveRoutes.post("/budget", async (c) => {
  const body = await c.req.json<{ addTokens?: number; setTokens?: number }>();
  let credits = getCredits();
  if (typeof body.addTokens === "number" && body.addTokens > 0) {
    credits = addBudget(body.addTokens);
  } else if (typeof body.setTokens === "number" && body.setTokens >= 0) {
    credits = setBudget(body.setTokens);
  } else {
    return c.json({ error: "Provide addTokens or setTokens (positive number)" }, 400);
  }
  log({ event_type: "state_change", payload: { message: "budget updated", ...credits } });
  // Auto-resume if we were paused on exhaustion
  orchestrator.maybeResume();
  return c.json(credits);
});

// ─── Migrations history ─────────────────────────────────────────────────────

evolveRoutes.get("/migrations", (c) => {
  const rows = getDb()
    .prepare(
      `SELECT id, from_sha, to_sha, status, test_output, error, feature_id,
              created_at, completed_at
       FROM migrations_history
       ORDER BY id DESC
       LIMIT 50`
    )
    .all() as Migration[];
  return c.json({ migrations: rows });
});

// ─── Activity stream ────────────────────────────────────────────────────────

evolveRoutes.get("/activity/history", (c) => {
  const limit = parseInt(c.req.query("limit") ?? "200", 10);
  return c.json({ events: recentEvents(limit) });
});

evolveRoutes.get("/activity", (c) => {
  return streamSSE(c, async (stream) => {
    // Send a hello event so the client knows we're connected.
    await stream.writeSSE({
      event: "hello",
      data: JSON.stringify({ ok: true, snapshot: orchestrator.snapshot() }),
    });

    // Subscribe to the activity bus and forward each event.
    const queue: ActivityEvent[] = [];
    let resolver: (() => void) | null = null;

    const unsubscribe = subscribeActivity((event) => {
      queue.push(event);
      if (resolver) {
        resolver();
        resolver = null;
      }
    });

    // Heartbeat to keep the connection alive through proxies.
    const heartbeat = setInterval(() => {
      stream
        .writeSSE({ event: "heartbeat", data: String(Date.now()) })
        .catch(() => {
          /* will be cleaned up on close */
        });
    }, 15000);

    stream.onAbort(() => {
      unsubscribe();
      clearInterval(heartbeat);
      if (resolver) resolver();
    });

    try {
      while (!stream.aborted) {
        if (queue.length === 0) {
          await new Promise<void>((resolve) => {
            resolver = resolve;
          });
          continue;
        }
        const ev = queue.shift()!;
        await stream.writeSSE({
          event: "activity",
          id: String(ev.id),
          data: JSON.stringify(ev),
        });
      }
    } finally {
      unsubscribe();
      clearInterval(heartbeat);
    }
  });
});
