import { EvolveProvider } from "../context/EvolveContext";
import { EvolveDashboard } from "../components/Evolve/EvolveDashboard";

export function EvolveRoute() {
  return (
    <EvolveProvider>
      <EvolveDashboard />
    </EvolveProvider>
  );
}
