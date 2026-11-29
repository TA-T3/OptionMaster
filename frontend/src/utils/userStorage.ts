import type { StrategyLeg } from "./payoffCalculator.ts";
import { normalizeSymbolKey } from "./routerUtils.ts";

export const WATCHLIST_STORAGE_KEY = "tsetmc-options-watchlist";
export const SAVED_STRATEGIES_STORAGE_KEY = "tsetmc-options-saved-strategies";

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface WatchlistItem {
  optionSymbol: string;
  underlying: string;
  insCode?: string;
  addedAt: number;
}

export interface SavedStrategyRecord {
  id: string;
  name: string;
  underlying: string;
  legs: StrategyLeg[];
  includeFees: boolean;
  savedAt: number;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadWatchlist(storage: StorageLike | null = getDefaultStorage()): WatchlistItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const clean: WatchlistItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const optionSymbol = typeof item.optionSymbol === "string" ? item.optionSymbol.trim() : "";
      const underlying = typeof item.underlying === "string" ? item.underlying.trim() : "";
      if (!optionSymbol) continue;
      const key = normalizeSymbolKey(optionSymbol);
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push({
        optionSymbol,
        underlying,
        insCode: typeof item.insCode === "string" ? item.insCode : undefined,
        addedAt: typeof item.addedAt === "number" && Number.isFinite(item.addedAt) ? item.addedAt : Date.now(),
      });
    }
    return clean;
  } catch {
    return [];
  }
}

export function saveWatchlist(
  items: readonly WatchlistItem[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function isInWatchlist(
  items: readonly WatchlistItem[],
  optionSymbol: string | null | undefined
): boolean {
  if (!optionSymbol) return false;
  const key = normalizeSymbolKey(optionSymbol);
  if (!key) return false;
  return items.some((item) => normalizeSymbolKey(item.optionSymbol) === key);
}

export function toggleWatchlistItem(
  items: readonly WatchlistItem[],
  candidate: { optionSymbol: string; underlying: string; insCode?: string },
  now = Date.now()
): WatchlistItem[] {
  const cleanSym = candidate.optionSymbol.trim();
  if (!cleanSym) return [...items];
  const key = normalizeSymbolKey(cleanSym);
  const exists = items.some((item) => normalizeSymbolKey(item.optionSymbol) === key);
  if (exists) {
    return items.filter((item) => normalizeSymbolKey(item.optionSymbol) !== key);
  }
  const nextItem: WatchlistItem = {
    optionSymbol: cleanSym,
    underlying: candidate.underlying.trim(),
    insCode: candidate.insCode,
    addedAt: now,
  };
  return [nextItem, ...items];
}

export function removeWatchlistItem(
  items: readonly WatchlistItem[],
  optionSymbol: string
): WatchlistItem[] {
  const key = normalizeSymbolKey(optionSymbol);
  return items.filter((item) => normalizeSymbolKey(item.optionSymbol) !== key);
}

export function loadSavedStrategies(
  storage: StorageLike | null = getDefaultStorage()
): SavedStrategyRecord[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SAVED_STRATEGIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const clean: SavedStrategyRecord[] = [];
    for (const rec of parsed) {
      if (!rec || typeof rec !== "object") continue;
      const id = typeof rec.id === "string" ? rec.id.trim() : "";
      const name = typeof rec.name === "string" ? rec.name.trim() : "";
      const underlying = typeof rec.underlying === "string" ? rec.underlying.trim() : "";
      if (!id || !name || !Array.isArray(rec.legs) || rec.legs.length === 0) continue;
      clean.push({
        id,
        name,
        underlying,
        legs: rec.legs as StrategyLeg[],
        includeFees: typeof rec.includeFees === "boolean" ? rec.includeFees : true,
        savedAt: typeof rec.savedAt === "number" && Number.isFinite(rec.savedAt) ? rec.savedAt : Date.now(),
      });
    }
    return clean;
  } catch {
    return [];
  }
}

export function saveSavedStrategies(
  records: readonly SavedStrategyRecord[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SAVED_STRATEGIES_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function upsertSavedStrategy(
  records: readonly SavedStrategyRecord[],
  input: {
    id?: string;
    name: string;
    underlying: string;
    legs: StrategyLeg[];
    includeFees: boolean;
  },
  now = Date.now()
): SavedStrategyRecord[] {
  const cleanName = input.name.trim();
  if (!cleanName || input.legs.length === 0) return [...records];
  const id = input.id?.trim() || `strat_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const clonedLegs: StrategyLeg[] = input.legs.map((leg) => ({ ...leg }));
  const next: SavedStrategyRecord = {
    id,
    name: cleanName,
    underlying: input.underlying.trim(),
    legs: clonedLegs,
    includeFees: input.includeFees,
    savedAt: now,
  };
  const filtered = records.filter((r) => r.id !== id);
  return [next, ...filtered];
}

export function deleteSavedStrategy(
  records: readonly SavedStrategyRecord[],
  id: string
): SavedStrategyRecord[] {
  return records.filter((r) => r.id !== id);
}

/**
 * Generate a helpful Persian default strategy name based on legs and underlying symbol.
 */
export function suggestStrategyName(legs: readonly StrategyLeg[], underlying: string): string {
  const ua = underlying.trim() || "سهم";
  const optLegs = legs.filter((l) => l.instrumentType !== "stock");
  const stockLegs = legs.filter((l) => l.instrumentType === "stock");

  let kindLabel = "استراتژی ترکیبی";
  if (legs.length === 1 && optLegs.length === 1) {
    const l = optLegs[0];
    kindLabel =
      l.side === "long"
        ? l.instrumentType === "call"
          ? "خرید کال"
          : "خرید پوت"
        : l.instrumentType === "call"
        ? "فروش کال"
        : "فروش پوت";
  } else if (
    stockLegs.length === 1 &&
    stockLegs[0].side === "long" &&
    optLegs.length === 1 &&
    optLegs[0].instrumentType === "call" &&
    optLegs[0].side === "short"
  ) {
    kindLabel = "کاور کال";
  } else if (
    legs.length === 2 &&
    optLegs.length === 2 &&
    optLegs.every((l) => l.instrumentType === "call") &&
    optLegs.some((l) => l.side === "long") &&
    optLegs.some((l) => l.side === "short")
  ) {
    kindLabel = "کال اسپرد";
  } else if (
    legs.length === 2 &&
    optLegs.length === 2 &&
    optLegs.every((l) => l.instrumentType === "put") &&
    optLegs.some((l) => l.side === "long") &&
    optLegs.some((l) => l.side === "short")
  ) {
    kindLabel = "پوت اسپرد";
  } else if (
    legs.length === 2 &&
    optLegs.length === 2 &&
    optLegs.some((l) => l.instrumentType === "call") &&
    optLegs.some((l) => l.instrumentType === "put")
  ) {
    kindLabel = "استردل/استرانگل";
  }

  const strikePart = optLegs.length > 0 && optLegs[0].strike > 0 ? ` ${optLegs[0].strike}` : "";
  return `${kindLabel} ${ua}${strikePart}`.trim();
}
