import { ListChecks } from "lucide-react";
import { useEvolve } from "../../context/EvolveContext";
import { BacklogItem } from "./BacklogItem";

export function BacklogList() {
  const { backlog, status } = useEvolve();
  const currentId = status?.current_feature_id;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
      <div className="flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 px-4 py-3">
        <ListChecks size={16} className="text-gray-600 dark:text-gray-400" />
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          Backlog
        </h3>
        <span className="ml-auto text-xs text-gray-500">{backlog.length} features</span>
      </div>
      {backlog.length === 0 ? (
        <div className="p-6 text-center text-sm text-gray-500">
          No features yet. Hit Start to generate the backlog.
        </div>
      ) : (
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700">
          {backlog.map((f) => (
            <BacklogItem key={f.id} feature={f} active={f.id === currentId} />
          ))}
        </div>
      )}
    </div>
  );
}
