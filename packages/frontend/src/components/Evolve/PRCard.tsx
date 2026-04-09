import { useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import type { PR, PrState, ReviewVerdict, RiskLevel } from "../../lib/evolve-types";

const STATE_COLOR: Record<PrState, string> = {
  draft: "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200",
  open: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  merged: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200",
  closed: "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200",
  failed: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200",
};

const VERDICT_COLOR: Record<ReviewVerdict, string> = {
  approve: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  request_changes: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
};

const RISK_COLOR: Record<RiskLevel, string> = {
  low: "text-emerald-600",
  med: "text-amber-600",
  high: "text-red-600",
};

export function PRCard({ pr }: { pr: PR }) {
  const [expanded, setExpanded] = useState(false);
  const r = pr.review_reasoning;

  return (
    <div className="px-4 py-3">
      <button
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-start gap-2 text-left"
      >
        <div className="mt-0.5 text-gray-400">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
              {pr.gh_number ? `#${pr.gh_number}` : `evolve PR ${pr.id}`}
            </span>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                STATE_COLOR[pr.state]
              }`}
            >
              {pr.state}
            </span>
            {pr.review_verdict && (
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  VERDICT_COLOR[pr.review_verdict]
                }`}
              >
                {pr.review_verdict}
              </span>
            )}
            {r?.risk_level && (
              <span className={`shrink-0 text-[10px] font-bold ${RISK_COLOR[r.risk_level]}`}>
                {r.risk_level} risk
              </span>
            )}
          </div>
          <div className="truncate text-xs text-gray-500">{pr.branch}</div>
          {pr.diff_stats && (
            <div className="text-[11px] text-gray-500">
              {pr.diff_stats.filesChanged} files,{" "}
              <span className="text-emerald-600">+{pr.diff_stats.additions}</span>{" "}
              <span className="text-red-600">-{pr.diff_stats.deletions}</span>
            </div>
          )}
        </div>
        {pr.url && (
          <a
            href={pr.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-gray-400 hover:text-blue-600"
            title="View on GitHub"
          >
            <ExternalLink size={14} />
          </a>
        )}
      </button>
      {expanded && r && (
        <div className="ml-6 mt-2 space-y-2 text-xs text-gray-600 dark:text-gray-400">
          <div className="italic">{r.summary}</div>
          {r.strengths.length > 0 && (
            <div>
              <div className="font-medium text-emerald-600">Strengths</div>
              <ul className="list-disc pl-4">
                {r.strengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {r.concerns.length > 0 && (
            <div>
              <div className="font-medium text-amber-600">Concerns</div>
              <ul className="list-disc pl-4">
                {r.concerns.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {r.requested_changes.length > 0 && (
            <div>
              <div className="font-medium text-red-600">Requested changes</div>
              <ul className="list-disc pl-4">
                {r.requested_changes.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {pr.test_output && (
            <details>
              <summary className="cursor-pointer text-gray-500">Test output</summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-gray-100 dark:bg-gray-900 p-2 text-[10px]">
                {pr.test_output}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
