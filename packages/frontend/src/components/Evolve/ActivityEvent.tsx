import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Coins,
  GitCommit,
  GitMerge,
  GitPullRequest,
  ListPlus,
  PlayCircle,
  RefreshCw,
  Rocket,
  Search,
  Wrench,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { ActivityEvent, ActivityEventType } from "../../lib/evolve-types";

const ICON: Record<ActivityEventType, LucideIcon> = {
  state_change: Activity,
  backlog_generated: ListPlus,
  feature_started: PlayCircle,
  tool_call: Wrench,
  tool_result: CheckCircle2,
  llm_tokens: Brain,
  commit: GitCommit,
  pr_opened: GitPullRequest,
  review_posted: Search,
  merge: GitMerge,
  build_started: Wrench,
  build_result: CheckCircle2,
  test_result: CheckCircle2,
  migration_started: Rocket,
  migration_succeeded: CheckCircle2,
  migration_failed: XCircle,
  rollback: RefreshCw,
  budget_exhausted: Coins,
  error: AlertTriangle,
};

function summarize(event: ActivityEvent): string {
  const p: any = event.payload ?? {};
  switch (event.event_type) {
    case "state_change":
      if (p.from && p.to) return `${p.from} → ${p.to}${p.event ? ` (${p.event})` : ""}`;
      if (p.message) return p.message;
      return "state changed";
    case "backlog_generated":
      return `Generated ${p.count ?? "?"} features${p.source === "stub" ? " (stub)" : ""}`;
    case "feature_started":
      return `Started: ${p.title ?? p.id}`;
    case "tool_call":
      return `Tool: ${p.tool ?? "?"}${p.message ? ` — ${p.message}` : ""}`;
    case "tool_result":
      return `Tool result: ${p.tool ?? "?"}${p.ok === false ? " (failed)" : ""}`;
    case "llm_tokens":
      return `Tokens: +${(p.input ?? 0) + (p.output ?? 0)}`;
    case "commit":
      return `Commit: ${p.message ?? "?"}`;
    case "pr_opened":
      return `PR opened${p.number ? ` #${p.number}` : ""}`;
    case "review_posted":
      return `Review: ${p.verdict ?? "?"} (${p.risk_level ?? "?"} risk) — ${p.summary ?? ""}`;
    case "merge":
      return `Merged${p.number ? ` PR #${p.number}` : ""}`;
    case "build_started":
      return "Build started";
    case "build_result":
      return `Build: ${p.passed ? "passed" : "failed"}`;
    case "test_result":
      return `Tests: ${p.passed ? "passed" : "failed"}`;
    case "migration_started":
      return "Migration started";
    case "migration_succeeded":
      return "Migration succeeded";
    case "migration_failed":
      return `Migration failed: ${p.error ?? ""}`;
    case "rollback":
      return "Rollback";
    case "budget_exhausted":
      return "Budget exhausted";
    case "error":
      return `Error: ${p.message ?? "?"}`;
  }
}

export function ActivityEventRow({ event }: { event: ActivityEvent }) {
  const Icon = ICON[event.event_type] ?? Activity;
  const time = new Date(event.timestamp).toLocaleTimeString();
  const colorClass =
    event.level === "error"
      ? "text-red-600 dark:text-red-400"
      : event.level === "warn"
      ? "text-amber-600 dark:text-amber-400"
      : "text-gray-700 dark:text-gray-300";

  return (
    <div className="group flex gap-2 px-2 py-1 text-xs hover:bg-gray-50 dark:hover:bg-gray-700/30 rounded">
      <div className="mt-0.5 text-gray-400 shrink-0">
        <Icon size={12} />
      </div>
      <div className="w-16 shrink-0 tabular-nums text-gray-400">{time}</div>
      <div className={`flex-1 min-w-0 ${colorClass}`}>
        <span className="break-words">{summarize(event)}</span>
        {event.feature_id != null && (
          <span className="ml-1 text-gray-400">#{event.feature_id}</span>
        )}
      </div>
    </div>
  );
}
