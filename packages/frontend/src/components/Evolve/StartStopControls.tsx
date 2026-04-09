import { Play, Square, RefreshCw } from "lucide-react";
import { useEvolve } from "../../context/EvolveContext";

export function StartStopControls() {
  const { status, start, stop, regenerateBacklog } = useEvolve();
  const running = status?.running ?? false;
  const state = status?.state ?? "idle";
  const canRegenerate = state === "idle" || state === "paused";

  return (
    <div className="flex items-center gap-2">
      {running ? (
        <button
          onClick={() => stop()}
          className="flex items-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700"
        >
          <Square size={14} /> Stop
        </button>
      ) : (
        <button
          onClick={() => start()}
          className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Play size={14} /> Start
        </button>
      )}
      <button
        onClick={() => regenerateBacklog()}
        disabled={!canRegenerate}
        className="flex items-center gap-1.5 rounded-md border border-gray-300 dark:border-gray-600 px-3 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed"
        title={canRegenerate ? "Regenerate backlog" : "Stop the loop first"}
      >
        <RefreshCw size={14} /> Regenerate
      </button>
    </div>
  );
}
