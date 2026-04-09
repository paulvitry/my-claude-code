import { TamagotchiHeader } from "./TamagotchiHeader";
import { StartStopControls } from "./StartStopControls";
import { CreditsMeter } from "./CreditsMeter";
import { BacklogList } from "./BacklogList";
import { ActivityFeed } from "./ActivityFeed";
import { PRList } from "./PRList";
import { MigrationLog } from "./MigrationLog";
import { useEvolve } from "../../context/EvolveContext";

export function EvolveDashboard() {
  const { error } = useEvolve();

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4">
      {error && (
        <div className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/20">
          {error}
        </div>
      )}
      <div className="mb-4 flex items-center gap-4">
        <div className="flex-1">
          <TamagotchiHeader />
        </div>
        <StartStopControls />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-3 space-y-4">
          <BacklogList />
          <CreditsMeter />
        </div>
        <div className="lg:col-span-5">
          <ActivityFeed />
        </div>
        <div className="lg:col-span-4 space-y-4">
          <PRList />
          <MigrationLog />
        </div>
      </div>
    </div>
  );
}
