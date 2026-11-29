import { useCallback, useEffect, useState } from "react";
import { StrategyLeg } from "../utils/payoffCalculator";
import {
  deleteSavedStrategy,
  loadSavedStrategies,
  SAVED_STRATEGIES_STORAGE_KEY,
  SavedStrategyRecord,
  saveSavedStrategies,
  upsertSavedStrategy,
} from "../utils/userStorage";

export function useSavedStrategies() {
  const [strategies, setStrategies] = useState<SavedStrategyRecord[]>(() =>
    loadSavedStrategies()
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleStorage = (e: StorageEvent) => {
      if (e.key === SAVED_STRATEGIES_STORAGE_KEY) {
        setStrategies(loadSavedStrategies());
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const saveStrategy = useCallback(
    (input: {
      id?: string;
      name: string;
      underlying: string;
      legs: StrategyLeg[];
      includeFees: boolean;
    }) => {
      setStrategies((prev) => {
        const next = upsertSavedStrategy(prev, input);
        saveSavedStrategies(next);
        return next;
      });
    },
    []
  );

  const removeStrategy = useCallback((id: string) => {
    setStrategies((prev) => {
      const next = deleteSavedStrategy(prev, id);
      saveSavedStrategies(next);
      return next;
    });
  }, []);

  return {
    strategies,
    saveStrategy,
    removeStrategy,
  };
}
