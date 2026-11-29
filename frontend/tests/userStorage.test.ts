import test from "node:test";
import assert from "node:assert/strict";
import type { StrategyLeg } from "../src/utils/payoffCalculator.ts";
import {
  deleteSavedStrategy,
  isInWatchlist,
  loadSavedStrategies,
  loadWatchlist,
  removeWatchlistItem,
  SAVED_STRATEGIES_STORAGE_KEY,
  saveSavedStrategies,
  saveWatchlist,
  type StorageLike,
  suggestStrategyName,
  toggleWatchlistItem,
  upsertSavedStrategy,
  WATCHLIST_STORAGE_KEY,
} from "../src/utils/userStorage.ts";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
  };
}

test("Watchlist helpers persist, deduplicate Persian/Arabic glyphs, and recover from corrupt JSON", () => {
  const storage = createMemoryStorage();

  // Corrupt JSON safely falls back to []
  storage.setItem(WATCHLIST_STORAGE_KEY, "{not valid json");
  assert.deepEqual(loadWatchlist(storage), []);

  let list = toggleWatchlistItem([], { optionSymbol: "ضملت9046", underlying: "وبملت", insCode: "C1" }, 1000);
  assert.equal(list.length, 1);
  assert.equal(isInWatchlist(list, "ضملت9046"), true);
  // Arabic kaf/ye normalization check
  assert.equal(isInWatchlist(list, "ضملت٩٠٤٦"), false); // numerals remain digits; Arabic ي/ك matches:
  const arabicTest = toggleWatchlistItem([], { optionSymbol: "ضملتي", underlying: "ملي" }, 1001);
  assert.equal(isInWatchlist(arabicTest, "ضملتی"), true);

  saveWatchlist(list, storage);
  const reloaded = loadWatchlist(storage);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].optionSymbol, "ضملت9046");
  assert.equal(reloaded[0].underlying, "وبملت");

  // Toggling again removes it
  list = toggleWatchlistItem(reloaded, { optionSymbol: "ضملت9046", underlying: "وبملت" });
  assert.equal(list.length, 0);

  // Explicit removal works
  const withTwo = toggleWatchlistItem(
    toggleWatchlistItem([], { optionSymbol: "A", underlying: "U1" }),
    { optionSymbol: "B", underlying: "U2" }
  );
  assert.equal(removeWatchlistItem(withTwo, "A").length, 1);
});

test("Saved strategies helpers save, reload, suggest names, and delete cleanly", () => {
  const storage = createMemoryStorage();
  storage.setItem(SAVED_STRATEGIES_STORAGE_KEY, "invalid-json");
  assert.deepEqual(loadSavedStrategies(storage), []);

  const bullCallLegs: StrategyLeg[] = [
    {
      id: "l1",
      instrumentType: "call",
      side: "long",
      symbol: "ضملت9046",
      strike: 1600,
      premium: 150,
      quantity: 1,
      contractSize: 1000,
      dte: 15,
      iv: 0.5,
    },
    {
      id: "l2",
      instrumentType: "call",
      side: "short",
      symbol: "ضملت9048",
      strike: 1800,
      premium: 60,
      quantity: 1,
      contractSize: 1000,
      dte: 15,
      iv: 0.5,
    },
  ];

  const suggested = suggestStrategyName(bullCallLegs, "وبملت");
  assert.ok(suggested.includes("کال اسپرد"));
  assert.ok(suggested.includes("وبملت"));

  const records = upsertSavedStrategy(
    [],
    {
      id: "s1",
      name: suggested,
      underlying: "وبملت",
      legs: bullCallLegs,
      includeFees: true,
    },
    2000
  );
  saveSavedStrategies(records, storage);

  const reloaded = loadSavedStrategies(storage);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].name, suggested);
  assert.equal(reloaded[0].legs.length, 2);
  assert.equal(reloaded[0].includeFees, true);

  const afterDelete = deleteSavedStrategy(reloaded, "s1");
  assert.equal(afterDelete.length, 0);
});
