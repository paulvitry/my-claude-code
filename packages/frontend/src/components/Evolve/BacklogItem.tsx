import { useState } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import type { Feature, FeatureStatus } from "../../lib/evolve-types";

const STATUS_COLOR: Record<FeatureStatus, string> = {
  pending: "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200",
  implementing: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
  reviewing: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  merged: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  failed_no_changes: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  failed_review: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  failed_tests: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  failed_budget: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  failed_at_migration: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
  skipped_self_edit: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-200",
};

export function BacklogItem({
  feature,
  active,
}: {
  feature: Feature;
  active: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const ratio = feature.impact_score / feature.effort_score;

  return (
    <div
      className={`px-4 py-3 ${active ? "bg-blue-50 dark:bg-blue-900/20" : ""}`}
    >
      <button
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-start gap-2 text-left"
      >
        <div className="mt-0.5 text-gray-400">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </div>
        <div className="w-6 shrink-0 text-center text-xs font-bold text-gray-500">
          #{feature.rank}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <div className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
              {feature.title}
            </div>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                STATUS_COLOR[feature.status]
              }`}
            >
              {feature.status}
            </span>
          </div>
          <div className="mt-0.5 flex gap-3 text-[11px] text-gray-500">
            <span>Impact {feature.impact_score}</span>
            <span>Effort {feature.effort_score}</span>
            <span>Ratio {ratio.toFixed(1)}</span>
            {feature.tokens_used > 0 && <span>{feature.tokens_used} tok</span>}
          </div>
        </div>
      </button>
      {expanded && (
        <div className="ml-8 mt-2 space-y-2 text-xs text-gray-600 dark:text-gray-400">
          <div>{feature.description}</div>
          <div className="italic">{feature.rationale}</div>
          {feature.acceptance_criteria.length > 0 && (
            <ul className="list-disc pl-4">
              {feature.acceptance_criteria.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
