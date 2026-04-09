import { useState } from "react";
import { X } from "lucide-react";
import { useEvolve } from "../../context/EvolveContext";

const PRESETS = [
  { label: "100k", value: 100_000 },
  { label: "500k", value: 500_000 },
  { label: "1M", value: 1_000_000 },
  { label: "5M", value: 5_000_000 },
];

export function TopUpModal({ onClose }: { onClose: () => void }) {
  const { topUp } = useEvolve();
  const [custom, setCustom] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const apply = async (n: number) => {
    if (n <= 0 || submitting) return;
    setSubmitting(true);
    try {
      await topUp(n);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-96 rounded-lg bg-white dark:bg-gray-800 p-6 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            Top up credits
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X size={20} />
          </button>
        </div>
        <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
          Add tokens to the budget. The orchestrator will auto-resume if it was
          paused on exhaustion.
        </p>
        <div className="mb-4 grid grid-cols-2 gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.value}
              onClick={() => apply(p.value)}
              disabled={submitting}
              className="rounded-md border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50"
            >
              + {p.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="number"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="Custom amount"
            className="flex-1 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-gray-100"
          />
          <button
            onClick={() => apply(parseInt(custom, 10) || 0)}
            disabled={submitting || !custom}
            className="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}
