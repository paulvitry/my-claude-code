import { useEvolve } from "../../context/EvolveContext";
import type { OrchestratorState } from "../../lib/evolve-types";

const STATE_INFO: Record<
  OrchestratorState,
  { emoji: string; mood: string; color: string }
> = {
  idle: { emoji: "😴", mood: "Sleeping", color: "text-gray-500" },
  generating_backlog: { emoji: "🧠", mood: "Brainstorming", color: "text-purple-500" },
  picking_next: { emoji: "👀", mood: "Choosing", color: "text-blue-500" },
  implementing: { emoji: "⌨️", mood: "Coding", color: "text-blue-600" },
  reviewing: { emoji: "🔍", mood: "Reviewing", color: "text-amber-600" },
  pushing_pr: { emoji: "📤", mood: "Pushing", color: "text-indigo-500" },
  merging: { emoji: "🔀", mood: "Merging", color: "text-emerald-500" },
  migrating: { emoji: "🚀", mood: "Migrating", color: "text-rose-500" },
  rolling_back: { emoji: "⏪", mood: "Rolling back", color: "text-orange-600" },
  paused: { emoji: "⏸️", mood: "Paused", color: "text-yellow-600" },
  error: { emoji: "💥", mood: "Errored", color: "text-red-600" },
};

export function TamagotchiHeader() {
  const { status } = useEvolve();
  const state = status?.state ?? "idle";
  const info = STATE_INFO[state];

  return (
    <div className="flex items-center gap-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
      <div className="text-5xl select-none" aria-hidden>
        {info.emoji}
      </div>
      <div className="flex-1">
        <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
          Tamagotchi
        </div>
        <div className={`text-xl font-bold ${info.color}`}>{info.mood}</div>
        <div className="text-xs text-gray-500 dark:text-gray-400">
          state: <code>{state}</code>
          {status?.running ? " · running" : " · stopped"}
          {status?.last_error ? ` · ${status.last_error}` : ""}
        </div>
      </div>
    </div>
  );
}
