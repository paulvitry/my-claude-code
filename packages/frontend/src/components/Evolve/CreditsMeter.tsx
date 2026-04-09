import { useState } from "react";
import { Coins } from "lucide-react";
import { useEvolve } from "../../context/EvolveContext";
import { TopUpModal } from "./TopUpModal";

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function CreditsMeter() {
  const { credits } = useEvolve();
  const [modalOpen, setModalOpen] = useState(false);

  const budget = credits?.budget_tokens ?? 0;
  const used = credits?.used_tokens ?? 0;
  const remaining = Math.max(0, budget - used);
  const pct = budget > 0 ? Math.min(100, (used / budget) * 100) : 0;

  const barColor =
    pct >= 100
      ? "bg-red-500"
      : pct >= 80
      ? "bg-orange-500"
      : pct >= 50
      ? "bg-yellow-500"
      : "bg-emerald-500";

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
          <Coins size={16} /> Credits
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="rounded-md bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700"
        >
          Top up
        </button>
      </div>
      <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
        {fmt(remaining)}{" "}
        <span className="text-sm font-normal text-gray-500">/ {fmt(budget)}</span>
      </div>
      <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        {fmt(used)} tokens used
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
        <div className={`h-full ${barColor} transition-all`} style={{ width: `${pct}%` }} />
      </div>
      {credits?.per_feature && credits.per_feature.length > 0 && (
        <div className="mt-3 max-h-32 overflow-y-auto text-xs">
          <div className="mb-1 font-medium text-gray-600 dark:text-gray-400">Per feature</div>
          {credits.per_feature.map((p) => (
            <div key={p.feature_id} className="flex justify-between text-gray-500">
              <span className="truncate">{p.title}</span>
              <span className="ml-2 tabular-nums">{fmt(p.tokens_used)}</span>
            </div>
          ))}
        </div>
      )}
      {modalOpen && <TopUpModal onClose={() => setModalOpen(false)} />}
    </div>
  );
}
