import { useEffect, useRef } from "react";
import { Activity } from "lucide-react";
import { useEvolve } from "../../context/EvolveContext";
import { ActivityEventRow } from "./ActivityEvent";

export function ActivityFeed() {
  const { activity, isConnected } = useEvolve();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom on new events.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Only auto-scroll if user is already near the bottom (within 100px).
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [activity]);

  return (
    <div className="flex flex-col rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
      <div className="flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 px-4 py-3">
        <Activity size={16} className="text-gray-600 dark:text-gray-400" />
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          Activity
        </h3>
        <span
          className={`ml-auto inline-flex items-center gap-1 text-xs ${
            isConnected ? "text-emerald-600" : "text-gray-400"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isConnected ? "bg-emerald-500" : "bg-gray-400"
            }`}
          />
          {isConnected ? "live" : "disconnected"}
        </span>
      </div>
      <div ref={scrollRef} className="h-[60vh] overflow-y-auto px-2 py-2">
        {activity.length === 0 ? (
          <div className="p-6 text-center text-sm text-gray-500">
            No activity yet. Hit Start.
          </div>
        ) : (
          activity.map((event) => <ActivityEventRow key={event.id} event={event} />)
        )}
      </div>
    </div>
  );
}
