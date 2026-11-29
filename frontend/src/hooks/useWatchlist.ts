import { useCallback, useEffect, useState } from "react";
import {
  isInWatchlist,
  loadWatchlist,
  removeWatchlistItem,
  saveWatchlist,
  toggleWatchlistItem,
  WATCHLIST_STORAGE_KEY,
  WatchlistItem,
} from "../utils/userStorage";

export function useWatchlist() {
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>(() => loadWatchlist());

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleStorage = (e: StorageEvent) => {
      if (e.key === WATCHLIST_STORAGE_KEY) {
        setWatchlist(loadWatchlist());
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const toggleWatch = useCallback(
    (candidate: { optionSymbol: string; underlying: string; insCode?: string }) => {
      setWatchlist((prev) => {
        const next = toggleWatchlistItem(prev, candidate);
        saveWatchlist(next);
        return next;
      });
    },
    []
  );

  const removeWatch = useCallback((optionSymbol: string) => {
    setWatchlist((prev) => {
      const next = removeWatchlistItem(prev, optionSymbol);
      saveWatchlist(next);
      return next;
    });
  }, []);

  const isWatched = useCallback(
    (optionSymbol: string | null | undefined) => isInWatchlist(watchlist, optionSymbol),
    [watchlist]
  );

  return {
    watchlist,
    toggleWatch,
    removeWatch,
    isWatched,
  };
}
