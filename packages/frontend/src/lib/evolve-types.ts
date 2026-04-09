/**
 * Frontend-side mirror of packages/backend/src/evolve/types.ts.
 * Keep in sync by hand — small enough that a code generator is overkill.
 */

export type OrchestratorState =
  | "idle"
  | "generating_backlog"
  | "picking_next"
  | "implementing"
  | "reviewing"
  | "pushing_pr"
  | "merging"
  | "migrating"
  | "rolling_back"
  | "paused"
  | "error";

export type FeatureStatus =
  | "pending"
  | "implementing"
  | "reviewing"
  | "merged"
  | "failed_no_changes"
  | "failed_review"
  | "failed_tests"
  | "failed_budget"
  | "failed_at_migration"
  | "skipped_self_edit";

export type PrState = "draft" | "open" | "merged" | "closed" | "failed";
export type ReviewVerdict = "approve" | "request_changes";
export type RiskLevel = "low" | "med" | "high";

export type MigrationStatus =
  | "pending"
  | "building"
  | "testing"
  | "restarting"
  | "succeeded"
  | "failed"
  | "rolled_back";

export interface Feature {
  id: number;
  slug: string;
  title: string;
  description: string;
  rationale: string;
  acceptance_criteria: string[];
  impact_score: number;
  effort_score: number;
  rank: number;
  status: FeatureStatus;
  iteration: number;
  tokens_used: number;
  created_at: number;
  started_at: number | null;
  completed_at: number | null;
}

export interface ReviewReasoning {
  summary: string;
  strengths: string[];
  concerns: string[];
  requested_changes: string[];
  risk_level: RiskLevel;
}

export interface DiffStats {
  filesChanged: number;
  additions: number;
  deletions: number;
}

export interface PR {
  id: number;
  feature_id: number;
  branch: string;
  gh_number: number | null;
  url: string | null;
  head_sha: string | null;
  state: PrState;
  review_verdict: ReviewVerdict | null;
  review_reasoning: ReviewReasoning | null;
  diff_stats: DiffStats | null;
  test_output: string | null;
  merged_at: number | null;
  created_at: number;
}

export type ActivityLevel = "info" | "warn" | "error";

export type ActivityEventType =
  | "state_change"
  | "backlog_generated"
  | "feature_started"
  | "tool_call"
  | "tool_result"
  | "llm_tokens"
  | "commit"
  | "pr_opened"
  | "review_posted"
  | "merge"
  | "build_started"
  | "build_result"
  | "test_result"
  | "migration_started"
  | "migration_succeeded"
  | "migration_failed"
  | "rollback"
  | "budget_exhausted"
  | "error";

export interface ActivityEvent {
  id: number;
  timestamp: number;
  level: ActivityLevel;
  event_type: ActivityEventType;
  payload: unknown;
  feature_id: number | null;
}

export interface Credits {
  budget_tokens: number;
  used_tokens: number;
  updated_at: number;
  per_feature?: PerFeatureUsage[];
}

export interface PerFeatureUsage {
  feature_id: number;
  title: string;
  tokens_used: number;
}

export interface Migration {
  id: number;
  from_sha: string | null;
  to_sha: string | null;
  status: MigrationStatus;
  test_output: string | null;
  error: string | null;
  feature_id: number | null;
  created_at: number;
  completed_at: number | null;
}

export interface OrchestratorSnapshot {
  state: OrchestratorState;
  running: boolean;
  current_feature_id: number | null;
  current_pr_id: number | null;
  current_iteration: number;
  last_error: string | null;
  updated_at: number;
}
