import { createContext, useContext, type ReactNode } from "react";
import { useEvolveStream } from "../hooks/useEvolveStream";

type EvolveContextValue = ReturnType<typeof useEvolveStream>;

const EvolveContext = createContext<EvolveContextValue | null>(null);

export function EvolveProvider({ children }: { children: ReactNode }) {
  const value = useEvolveStream();
  return <EvolveContext.Provider value={value}>{children}</EvolveContext.Provider>;
}

export function useEvolve(): EvolveContextValue {
  const ctx = useContext(EvolveContext);
  if (!ctx) throw new Error("useEvolve must be used inside <EvolveProvider>");
  return ctx;
}
