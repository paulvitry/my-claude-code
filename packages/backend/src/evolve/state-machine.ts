import type { OrchestratorState } from "./types.js";

/**
 * Pure state-machine for the evolve orchestrator.
 *
 * No I/O. The orchestrator (orchestrator.ts) drives this between side
 * effects: it computes the next state, persists it, then performs the
 * effect for that new state.
 *
 * Tested via the unit-test-friendly transition() function.
 */

export type StateEvent =
  | { type: "START" }
  | { type: "BACKLOG_NEEDED" } // existing pending features = 0
  | { type: "BACKLOG_GENERATED" }
  | { type: "FEATURE_PICKED" }
  | { type: "BACKLOG_EXHAUSTED" }
  | { type: "IMPLEMENTATION_DONE" }
  | { type: "IMPLEMENTATION_FAILED" }
  | { type: "IMPLEMENTATION_NO_CHANGES" }
  | { type: "REVIEW_APPROVED" }
  | { type: "REVIEW_REQUEST_CHANGES" }
  | { type: "REVIEW_EXHAUSTED" } // out of iterations
  | { type: "PR_OPENED" }
  | { type: "MERGE_DONE" }
  | { type: "MERGE_FAILED" }
  | { type: "MIGRATION_DONE" }
  | { type: "MIGRATION_FAILED" }
  | { type: "ROLLBACK_DONE" }
  | { type: "BUDGET_EXHAUSTED" }
  | { type: "STOP" }
  | { type: "ERROR"; message: string }
  | { type: "RESUME" };

export interface TransitionResult {
  next: OrchestratorState;
  /** True if the orchestrator loop should keep running after this transition. */
  keepRunning: boolean;
}

export function transition(
  current: OrchestratorState,
  event: StateEvent
): TransitionResult {
  // Universal events (apply from any state)
  if (event.type === "STOP") {
    return { next: "paused", keepRunning: false };
  }
  if (event.type === "BUDGET_EXHAUSTED") {
    return { next: "paused", keepRunning: false };
  }
  if (event.type === "ERROR") {
    return { next: "error", keepRunning: false };
  }

  switch (current) {
    case "idle":
    case "paused":
    case "error":
      if (event.type === "START" || event.type === "RESUME") {
        return { next: "picking_next", keepRunning: true };
      }
      if (event.type === "BACKLOG_NEEDED") {
        return { next: "generating_backlog", keepRunning: true };
      }
      break;

    case "generating_backlog":
      if (event.type === "BACKLOG_GENERATED") {
        return { next: "picking_next", keepRunning: true };
      }
      break;

    case "picking_next":
      if (event.type === "FEATURE_PICKED") {
        return { next: "implementing", keepRunning: true };
      }
      if (event.type === "BACKLOG_EXHAUSTED") {
        return { next: "idle", keepRunning: false };
      }
      if (event.type === "BACKLOG_NEEDED") {
        return { next: "generating_backlog", keepRunning: true };
      }
      break;

    case "implementing":
      if (event.type === "IMPLEMENTATION_DONE") {
        return { next: "reviewing", keepRunning: true };
      }
      if (
        event.type === "IMPLEMENTATION_FAILED" ||
        event.type === "IMPLEMENTATION_NO_CHANGES"
      ) {
        return { next: "picking_next", keepRunning: true };
      }
      break;

    case "reviewing":
      if (event.type === "REVIEW_APPROVED") {
        return { next: "pushing_pr", keepRunning: true };
      }
      if (event.type === "REVIEW_REQUEST_CHANGES") {
        return { next: "implementing", keepRunning: true };
      }
      if (event.type === "REVIEW_EXHAUSTED") {
        return { next: "picking_next", keepRunning: true };
      }
      break;

    case "pushing_pr":
      if (event.type === "PR_OPENED") {
        return { next: "merging", keepRunning: true };
      }
      break;

    case "merging":
      if (event.type === "MERGE_DONE") {
        return { next: "migrating", keepRunning: true };
      }
      if (event.type === "MERGE_FAILED") {
        return { next: "rolling_back", keepRunning: true };
      }
      break;

    case "migrating":
      if (event.type === "MIGRATION_DONE") {
        return { next: "picking_next", keepRunning: true };
      }
      if (event.type === "MIGRATION_FAILED") {
        return { next: "rolling_back", keepRunning: true };
      }
      break;

    case "rolling_back":
      if (event.type === "ROLLBACK_DONE") {
        return { next: "picking_next", keepRunning: true };
      }
      break;
  }

  // No transition matched — stay put.
  return { next: current, keepRunning: true };
}

/**
 * Whether the orchestrator should perform side-effects in this state
 * (i.e. the loop body should call doX() for it).
 */
export function isActiveState(s: OrchestratorState): boolean {
  return (
    s !== "idle" &&
    s !== "paused" &&
    s !== "error"
  );
}
