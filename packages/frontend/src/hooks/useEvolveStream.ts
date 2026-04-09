import { useEffect, useRef, useState, useCallback } from "react";
import type {
  ActivityEvent,
  Credits,
  Feature,
  Migration,
  OrchestratorSnapshot,
  PR,
} from "../lib/evolve-types";

/**
 * Single source of truth for the /evolve dashboard.
 *
 * - On mount, hydrates from /api/evolve/{status,backlog,prs,credits,migrations,activity/history}.
 * - Opens an EventSource on /api/evolve/activity for live updates.
 * - Each incoming event mutates the relevant slice (and re-fetches the
 *   relevant collection if needed).
 * - Exposes start/stop/topUp/regenerateBacklog actions.
 */

interface EvolveState {
  status: OrchestratorSnapshot | null;
  backlog: Feature[];
  prs: PR[];
  credits: Credits | null;
  migrations: Migration[];
  activity: ActivityEvent[];
  isConnected: boolean;
  error: string | null;
}

const initialState: EvolveState = {
  status: null,
  backlog: [],
  prs: [],
  credits: null,
  migrations: [],
  activity: [],
  isConnected: false,
  error: null,
};

const ACTIVITY_BUFFER = 500;

export function useEvolveStream() {
  const [state, setState] = useState<EvolveState>(initialState);
  const sourceRef = useRef<EventSource | null>(null);

  // ─── Fetch helpers ────────────────────────────────────────────────────────
  const refetchAll = useCallback(async () => {
    try {
      const [status, backlog, prs, credits, migrations, activity] = await Promise.all([
        fetch("/api/evolve/status").then((r) => r.json()),
        fetch("/api/evolve/backlog").then((r) => r.json()),
        fetch("/api/evolve/prs").then((r) => r.json()),
        fetch("/api/evolve/credits").then((r) => r.json()),
        fetch("/api/evolve/migrations").then((r) => r.json()),
        fetch("/api/evolve/activity/history?limit=200").then((r) => r.json()),
      ]);
      setState((s) => ({
        ...s,
        status,
        backlog: backlog.features ?? [],
        prs: prs.prs ?? [],
        credits,
        migrations: migrations.migrations ?? [],
        activity: activity.events ?? [],
        error: null,
      }));
    } catch (err: any) {
      setState((s) => ({ ...s, error: err.message }));
    }
  }, []);

  const refetchSlice = useCallback(async (slice: keyof EvolveState) => {
    try {
      switch (slice) {
        case "status": {
          const status = await fetch("/api/evolve/status").then((r) => r.json());
          setState((s) => ({ ...s, status }));
          break;
        }
        case "backlog": {
          const data = await fetch("/api/evolve/backlog").then((r) => r.json());
          setState((s) => ({ ...s, backlog: data.features ?? [] }));
          break;
        }
        case "prs": {
          const data = await fetch("/api/evolve/prs").then((r) => r.json());
          setState((s) => ({ ...s, prs: data.prs ?? [] }));
          break;
        }
        case "credits": {
          const credits = await fetch("/api/evolve/credits").then((r) => r.json());
          setState((s) => ({ ...s, credits }));
          break;
        }
        case "migrations": {
          const data = await fetch("/api/evolve/migrations").then((r) => r.json());
          setState((s) => ({ ...s, migrations: data.migrations ?? [] }));
          break;
        }
      }
    } catch (err) {
      // ignore — next event will retry
    }
  }, []);

  // ─── SSE subscription ─────────────────────────────────────────────────────
  useEffect(() => {
    refetchAll();

    const source = new EventSource("/api/evolve/activity");
    sourceRef.current = source;

    source.addEventListener("hello", () => {
      setState((s) => ({ ...s, isConnected: true }));
    });

    source.addEventListener("activity", (e) => {
      const event = JSON.parse((e as MessageEvent).data) as ActivityEvent;
      setState((s) => ({
        ...s,
        activity: [...s.activity.slice(-(ACTIVITY_BUFFER - 1)), event],
      }));

      // Targeted re-fetches for events that change collections.
      switch (event.event_type) {
        case "state_change":
          refetchSlice("status");
          break;
        case "backlog_generated":
        case "feature_started":
          refetchSlice("backlog");
          refetchSlice("status");
          break;
        case "pr_opened":
        case "review_posted":
        case "merge":
          refetchSlice("prs");
          refetchSlice("backlog");
          break;
        case "migration_started":
        case "migration_succeeded":
        case "migration_failed":
        case "rollback":
          refetchSlice("migrations");
          refetchSlice("status");
          break;
        case "llm_tokens":
        case "budget_exhausted":
          refetchSlice("credits");
          break;
      }
    });

    source.addEventListener("heartbeat", () => {
      // keepalive only
    });

    source.onerror = () => {
      setState((s) => ({ ...s, isConnected: false }));
      // EventSource auto-reconnects; nothing else to do
    };

    return () => {
      source.close();
      sourceRef.current = null;
    };
  }, [refetchAll, refetchSlice]);

  // ─── Actions ──────────────────────────────────────────────────────────────
  const start = useCallback(
    async (budgetTokens?: number) => {
      const body = budgetTokens ? { budgetTokens } : {};
      await fetch("/api/evolve/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      refetchSlice("status");
    },
    [refetchSlice]
  );

  const stop = useCallback(async () => {
    await fetch("/api/evolve/stop", { method: "POST" });
    refetchSlice("status");
  }, [refetchSlice]);

  const topUp = useCallback(
    async (addTokens: number) => {
      await fetch("/api/evolve/budget", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addTokens }),
      });
      refetchSlice("credits");
      refetchSlice("status");
    },
    [refetchSlice]
  );

  const regenerateBacklog = useCallback(async () => {
    await fetch("/api/evolve/backlog/regenerate", { method: "POST" });
    refetchSlice("backlog");
  }, [refetchSlice]);

  return {
    ...state,
    start,
    stop,
    topUp,
    regenerateBacklog,
    refetchAll,
  };
}
