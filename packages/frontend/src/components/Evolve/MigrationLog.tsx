import { Rocket } from "lucide-react";
import { useEvolve } from "../../context/EvolveContext";
import type { MigrationStatus } from "../../lib/evolve-types";

const STATUS_COLOR: Record<MigrationStatus, string> = {
  pending: "text-gray-500",
  building: "text-blue-500",
  testing: "text-blue-500",
  restarting: "text-purple-500",
  succeeded: "text-emerald-600",
  failed: "text-red-600",
  rolled_back: "text-orange-600",
};

function shortSha(sha: string | null): string {
  return sha ? sha.slice(0, 7) : "—";
}

export function MigrationLog() {
  const { migrations } = useEvolve();
  const current = migrations.find((m) => m.status === "succeeded");

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
      <div className="flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 px-4 py-3">
        <Rocket size={16} className="text-gray-600 dark:text-gray-400" />
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          Migrations
        </h3>
      </div>
      <div className="p-4 text-xs">
        <div className="mb-2 text-gray-500">
          Current deployed:{" "}
          <code className="text-gray-900 dark:text-gray-100">
            {shortSha(current?.to_sha ?? null)}
          </code>
        </div>
        {migrations.length === 0 ? (
          <div className="text-gray-500">No migrations yet.</div>
        ) : (
          <div className="max-h-48 space-y-1 overflow-y-auto">
            {migrations.slice(0, 20).map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-gray-50 dark:hover:bg-gray-700/40"
              >
                <span className="tabular-nums text-gray-400">
                  {new Date(m.created_at).toLocaleTimeString()}
                </span>
                <span className="font-mono text-gray-500">
                  {shortSha(m.from_sha)} → {shortSha(m.to_sha)}
                </span>
                <span className={`font-medium ${STATUS_COLOR[m.status]}`}>
                  {m.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
