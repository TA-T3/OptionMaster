import test from "node:test";
import assert from "node:assert/strict";
import type { ScreenerContract } from "../src/types.ts";
import { computeMarketPulse } from "../src/utils/marketPulse.ts";

function makeContract(overrides: Partial<ScreenerContract> = {}): ScreenerContract {
  return {
    ins_code: "C1",
    symbol: "ضملت9046",
    option_type: "call",
    ua_ins_code: "UA1",
    ua_symbol: "وبملت",
    ua_price: 1635,
    ua_change_pct: 1.5,
    strike_price: 1600,
    end_date: 20261208,
    dte: 15,
    contract_size: 1000,
    last_price: 140,
    closing_price: 138,
    change_pct: 5.0,
    volume: 500,
    trades: 20,
    value: 70_000_000,
    open_interest: 1000,
    bid: 138,
    ask: 140,
    moneyness: "ITM",
    ...overrides,
  };
}

test("computeMarketPulse computes option & underlying breadth and 9-bucket histogram", () => {
  const items: ScreenerContract[] = [
    makeContract({ ins_code: "1", symbol: "c1", ua_ins_code: "U1", ua_symbol: "وبملت", ua_change_pct: 2.0, change_pct: -25, value: 100_000_000 }),
    makeContract({ ins_code: "2", symbol: "c2", ua_ins_code: "U1", ua_symbol: "وبملت", ua_change_pct: 2.0, change_pct: -15, value: 100_000_000 }),
    makeContract({ ins_code: "3", symbol: "c3", ua_ins_code: "U2", ua_symbol: "فولاد", ua_change_pct: -1.2, change_pct: -5, value: 100_000_000 }),
    makeContract({ ins_code: "4", symbol: "c4", ua_ins_code: "U2", ua_symbol: "فولاد", ua_change_pct: -1.2, change_pct: -1.5, value: 100_000_000 }),
    makeContract({ ins_code: "5", symbol: "c5", ua_ins_code: "U3", ua_symbol: "اهرم", ua_change_pct: 0, change_pct: 0, value: 100_000_000 }),
    makeContract({ ins_code: "6", symbol: "c6", ua_ins_code: "U4", ua_symbol: "خودرو", ua_change_pct: 0.8, change_pct: 2.5, value: 100_000_000 }),
    makeContract({ ins_code: "7", symbol: "c7", ua_ins_code: "U4", ua_symbol: "خودرو", ua_change_pct: 0.8, change_pct: 8.0, value: 100_000_000 }),
    makeContract({ ins_code: "8", symbol: "c8", ua_ins_code: "U5", ua_symbol: "شستا", ua_change_pct: 3.1, change_pct: 15.0, value: 100_000_000 }),
    makeContract({ ins_code: "9", symbol: "c9", ua_ins_code: "U5", ua_symbol: "شستا", ua_change_pct: 3.1, change_pct: 24.5, value: 100_000_000 }),
  ];

  const report = computeMarketPulse(items);
  assert.equal(report.tradedContractsCount, 9);
  assert.equal(report.underlyingsCount, 5);

  // Breadth: 4 positive, 4 negative, 1 unchanged
  assert.equal(report.optionBreadth.positive, 4);
  assert.equal(report.optionBreadth.negative, 4);
  assert.equal(report.optionBreadth.unchanged, 1);

  // Underlying breadth deduplicated by ua_ins_code: U1(+), U2(-), U3(0), U4(+), U5(+) => 3 pos, 1 neg, 1 unch
  assert.equal(report.underlyingBreadth.total, 5);
  assert.equal(report.underlyingBreadth.positive, 3);
  assert.equal(report.underlyingBreadth.negative, 1);
  assert.equal(report.underlyingBreadth.unchanged, 1);

  // Histogram has exact 9 buckets with 1 contract in each bucket
  assert.equal(report.histogram.length, 9);
  for (const bucket of report.histogram) {
    assert.equal(bucket.count, 1, `Expected 1 item in bucket ${bucket.id}`);
  }
});

test("computeMarketPulse aggregates Call/Put, Top 10 underlyings, and filters noisy low-value movers", () => {
  const items: ScreenerContract[] = [
    makeContract({
      ins_code: "C_HIGH",
      symbol: "ضوبملت1",
      option_type: "call",
      ua_ins_code: "U1",
      ua_symbol: "وبملت",
      value: 400_000_000,
      volume: 2000,
      open_interest: 3000,
      change_pct: 12.4,
    }),
    makeContract({
      ins_code: "P_MID",
      symbol: "طوبملت1",
      option_type: "put",
      ua_ins_code: "U1",
      ua_symbol: "وبملت",
      last_price: 80,
      closing_price: 80,
      strike_price: 1500,
      value: 200_000_000,
      volume: 1000,
      open_interest: 1500,
      change_pct: -8.5,
    }),
    // Tiny 1-Rial / low-value contract (2M Rials < 50M threshold) must NOT pollute Top Gainers/Losers
    makeContract({
      ins_code: "TINY_FAKE",
      symbol: "ضتست99",
      option_type: "call",
      ua_ins_code: "U2",
      ua_symbol: "فولاد",
      last_price: 1,
      value: 2_000_000,
      volume: 2000,
      open_interest: 10,
      change_pct: 80.0,
    }),
  ];

  // Add 10 extra underlyings to verify Top 10 truncation
  for (let i = 3; i <= 13; i += 1) {
    items.push(
      makeContract({
        ins_code: `EX_${i}`,
        symbol: `ضنماد${i}`,
        ua_ins_code: `U${i}`,
        ua_symbol: `سهم${i}`,
        value: i * 10_000_000,
        open_interest: 100,
        change_pct: i % 2 === 0 ? 1.5 : -1.5,
      })
    );
  }

  const report = computeMarketPulse(items);
  assert.equal(report.topUnderlyings.length, 10);
  assert.equal(report.topUnderlyings[0].uaSymbol, "وبملت");
  assert.equal(report.topUnderlyings[0].totalValue, 600_000_000);

  // Put / Call summary checks
  assert.equal(report.callPutSummary.putValue, 200_000_000);
  assert.ok(report.callPutSummary.pcrValue !== null && report.callPutSummary.pcrValue > 0);
  assert.ok(report.callPutSummary.pcrOi !== null && report.callPutSummary.pcrOi > 0);
  assert.ok(
    report.callPutSummary.weightedMarketIv === null ||
      Number.isFinite(report.callPutSummary.weightedMarketIv)
  );

  // Top gainers excludes TINY_FAKE (+80% with 2M value) and puts ضوبملت1 first (+12.4%)
  assert.equal(report.topGainers.some((g) => g.symbol === "ضتست99"), false);
  assert.equal(report.topGainers[0].symbol, "ضوبملت1");

  // Top losers includes طوبملت1 (-8.5% with 200M value)
  assert.equal(report.topLosers[0].symbol, "طوبملت1");
  assert.equal(report.topByValue[0].symbol, "ضوبملت1");

  // Empty array returns safe zero state with zero NaNs
  const empty = computeMarketPulse([]);
  assert.equal(empty.totalContracts, 0);
  assert.equal(empty.histogram.length, 9);
  assert.equal(empty.callPutSummary.pcrOi, null);
  assert.equal(empty.callPutSummary.weightedMarketIv, null);
  assert.equal(empty.topUnderlyings.length, 0);
});
