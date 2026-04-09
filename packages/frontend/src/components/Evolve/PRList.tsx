import { useState } from "react";
import { GitPullRequest } from "lucide-react";
import { useEvolve } from "../../context/EvolveContext";
import { PRCard } from "./PRCard";
import type { PrState } from "../../lib/evolve-types";

const FILTERS: { label: string; value: "all" | PrState }[] = [
  { label: "All", value: "all" },
  { label: "Open", value: "open" },
  { label: "Merged", value: "merged" },
  { label: "Failed", value: "failed" },
];

export function PRList() {
  const { prs } = useEvolve();
  const [filter, setFilter] = useState<"all" | PrState>("all");
  const visible = filter === "all" ? prs : prs.filter((p) => p.state === filter);

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
      <div className="flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 px-4 py-3">
        <GitPullRequest size={16} className="text-gray-600 dark:text-gray-400" />
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          Pull requests
        </h3>
        <span className="ml-auto text-xs text-gray-500">{visible.length}</span>
      </div>
      <div className="flex gap-1 border-b border-gray-200 dark:border-gray-700 px-2 py-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={`rounded px-2 py-0.5 text-xs ${
              filter === f.value
                ? "bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                : "text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700/50"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {visible.length === 0 ? (
        <div className="p-6 text-center text-sm text-gray-500">No PRs yet.</div>
      ) : (
        <div className="max-h-[60vh] divide-y divide-gray-100 dark:divide-gray-700 overflow-y-auto">
          {visible.map((pr) => (
            <PRCard key={pr.id} pr={pr} />
          ))}
        </div>
      )}
    </div>
  );
}
