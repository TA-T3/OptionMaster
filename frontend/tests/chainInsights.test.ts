import test from "node:test";
import assert from "node:assert/strict";
import type { OptionChainRow } from "../src/types.ts";
import {
  computeChainInsights,
  computeExpectedMove,
  computeMaxPain,
  computePutCallAndWalls,
  resolveTargetMaturity,
} from "../src/utils/chainInsights.ts";

function makeRow(overrides: Partial<OptionChainRow> = {}): OptionChainRow {
  return {
    ua_ins_code: "UA1",
    d_even: 20261129,
    end_date: 20261208,
    dte: 9,
    strike_price: 1600,
    contract_size: 1000,
    underlying_price: 1635,
    call_ins_code: "C1600",
    call_symbol: "ضملت9046",
    call_close: 120,
    call_last: 125,
    call_volume: 100,
    call_trades: 10,
    call_value: 125_000_000,
    call_bid: 120,
    call_ask: 125,
    call_oi: 500,
    call_moneyness: "ITM",
    put_ins_code: "P1600",
    put_symbol: "طملت9046",
    put_close: 45,
    put_last: 50,
    put_volume: 60,
    put_trades: 5,
    put_value: 30_000_000,
    put_bid: 45,
    put_ask: 50,
    put_oi: 300,
    put_moneyness: "OTM",
    ...overrides,
  };
}

test("resolveTargetMaturity selects explicit expiry or nearest active dte >= 1", () => {
  const rows: OptionChainRow[] = [
    makeRow({ end_date: 20261129, dte: 0, strike_price: 1500 }),
    makeRow({
      end_date: 20261205,
      dte: 6,
      strike_price: 1550,
      call_oi: 0,
      put_oi: 0,
      call_volume: 0,
      put_volume: 0,
      call_last: 0,
      put_last: 0,
      call_bid: 0,
      call_ask: 0,
      put_bid: 0,
      put_ask: 0,
    }),
    makeRow({ end_date: 20261208, dte: 9, strike_price: 1600 }),
    makeRow({ end_date: 20270114, dte: 46, strike_price: 1700 }),
  ];

  // Auto mode skips expired dte=0 and inactive dte=6, picking nearest active dte=9
  const nearest = resolveTargetMaturity(rows, "ALL");
  assert.ok(nearest);
  assert.equal(nearest.endDate, 20261208);
  assert.equal(nearest.dte, 9);
  assert.equal(nearest.isAutoNearest, true);

  // Explicit mode uses the chosen expiry
  const explicit = resolveTargetMaturity(rows, 20270114);
  assert.ok(explicit);
  assert.equal(explicit.endDate, 20270114);
  assert.equal(explicit.dte, 46);
  assert.equal(explicit.isAutoNearest, false);

  // Only expired contracts in ALL mode returns null
  assert.equal(
    resolveTargetMaturity([makeRow({ end_date: 20261129, dte: 0 })], "ALL"),
    null
  );
});

test("computeMaxPain computes exact intrinsic payout minimum and handles zero OI", () => {
  const rows: OptionChainRow[] = [
    makeRow({ strike_price: 1500, call_oi: 100, put_oi: 500 }),
    makeRow({ strike_price: 1600, call_oi: 300, put_oi: 400 }),
    makeRow({ strike_price: 1700, call_oi: 600, put_oi: 100 }),
  ];
  // Pain(1500) = [100*400 + 200*100] * 1000 = 60,000,000
  // Pain(1600) = [100*100 (call@1500) + 100*100 (put@1700)] * 1000 = 20,000,000
  // Pain(1700) = [200*100 + 100*300] * 1000 = 50,000,000
  const res = computeMaxPain(rows, 1635);
  assert.equal(res.maxPainStrike, 1600);
  assert.equal(res.minTotalPain, 20_000_000);
  assert.equal(res.totalOi, 2000);
  assert.ok(res.maxPainDiffPct !== null);
  assert.ok(Math.abs(res.maxPainDiffPct - ((1600 - 1635) / 1635) * 100) < 1e-9);

  // Zero OI across entire maturity returns null
  const zeroRows = rows.map((r) => ({ ...r, call_oi: 0, put_oi: 0 }));
  const zeroRes = computeMaxPain(zeroRows, 1635);
  assert.equal(zeroRes.maxPainStrike, null);
  assert.equal(zeroRes.maxPainDiffPct, null);
  assert.equal(zeroRes.minTotalPain, null);
  assert.equal(zeroRes.totalOi, 0);
});

test("computeExpectedMove supports OI-weighted, volume-weighted, simple mean, HV fallback, and DTE=0", () => {
  const r1 = makeRow({ strike_price: 1500, call_oi: 300, put_oi: 100, call_volume: 10, put_volume: 40 });
  const r2 = makeRow({ strike_price: 1600, call_oi: 100, put_oi: 0, call_volume: 50, put_volume: 0 });

  // 1) OI-weighted: (0.4*300 + 0.8*100 + 0.6*100) / 500 = 260 / 500 = 0.52
  const oiRes = computeExpectedMove(
    [
      { row: r1, callIv: 0.4, putIv: 0.8 },
      { row: r2, callIv: 0.6, putIv: null },
    ],
    2000,
    9,
    0.45
  );
  assert.equal(oiRes.wivSource, "oi_weighted");
  assert.ok(oiRes.wiv !== null && Math.abs(oiRes.wiv - 0.52) < 1e-9);
  const expected = 2000 * 0.52 * Math.sqrt(9 / 365);
  assert.ok(oiRes.expectedMove !== null && Math.abs(oiRes.expectedMove - expected) < 1e-9);
  assert.ok(oiRes.lowerBound !== null && Math.abs(oiRes.lowerBound - (2000 - expected)) < 1e-9);
  assert.ok(oiRes.upperBound !== null && Math.abs(oiRes.upperBound - (2000 + expected)) < 1e-9);

  // 2) Volume-weighted when OI=0: (0.4*10 + 0.8*40 + 0.6*50) / 100 = 66 / 100 = 0.66
  const volRes = computeExpectedMove(
    [
      { row: { ...r1, call_oi: 0, put_oi: 0 }, callIv: 0.4, putIv: 0.8 },
      { row: { ...r2, call_oi: 0, put_oi: 0 }, callIv: 0.6, putIv: null },
    ],
    2000,
    9,
    0.45
  );
  assert.equal(volRes.wivSource, "volume_weighted");
  assert.ok(volRes.wiv !== null && Math.abs(volRes.wiv - 0.66) < 1e-9);

  // 3) Simple average when OI=0 and volume=0: (0.4 + 0.8 + 0.6) / 3 = 0.6
  const avgRes = computeExpectedMove(
    [
      {
        row: { ...r1, call_oi: 0, put_oi: 0, call_volume: 0, put_volume: 0 },
        callIv: 0.4,
        putIv: 0.8,
      },
      {
        row: { ...r2, call_oi: 0, put_oi: 0, call_volume: 0, put_volume: 0 },
        callIv: 0.6,
        putIv: null,
      },
    ],
    2000,
    9,
    0.45
  );
  assert.equal(avgRes.wivSource, "simple_avg");
  assert.ok(avgRes.wiv !== null && Math.abs(avgRes.wiv - 0.6) < 1e-9);

  // 4) HV fallback when no valid IV exists; clamp lowerBound at 0 on extreme DTE/HV
  const hvRes = computeExpectedMove(
    [{ row: r1, callIv: null, putIv: null }],
    100,
    500,
    1.2
  );
  assert.equal(hvRes.wivSource, "hv_fallback");
  assert.equal(hvRes.wiv, 1.2);
  assert.equal(hvRes.lowerBound, 0);
  assert.ok(hvRes.upperBound !== null && hvRes.upperBound > 100);

  // 5) DTE = 0 returns null bounds
  const expiredRes = computeExpectedMove([{ row: r1, callIv: 0.5, putIv: 0.5 }], 2000, 0, 0.45);
  assert.equal(expiredRes.expectedMove, null);
  assert.equal(expiredRes.lowerBound, null);
  assert.equal(expiredRes.upperBound, null);
});

test("computePutCallAndWalls finds Put/Call OI & Volume ratios and peak OI walls", () => {
  const rows: OptionChainRow[] = [
    makeRow({ strike_price: 1500, call_oi: 200, put_oi: 950, call_volume: 50, put_volume: 100 }),
    makeRow({ strike_price: 1600, call_oi: 400, put_oi: 350, call_volume: 150, put_volume: 80 }),
    makeRow({ strike_price: 1800, call_oi: 1200, put_oi: 100, call_volume: 300, put_volume: 20 }),
  ];

  const res = computePutCallAndWalls(rows);
  assert.equal(res.totalCallOI, 1800);
  assert.equal(res.totalPutOI, 1400);
  assert.ok(res.pcrOI !== null && Math.abs(res.pcrOI - 1400 / 1800) < 1e-9);
  assert.equal(res.totalCallVolume, 500);
  assert.equal(res.totalPutVolume, 200);
  assert.ok(res.pcrVolume !== null && Math.abs(res.pcrVolume - 200 / 500) < 1e-9);
  assert.equal(res.peakCallOIStrike, 1800);
  assert.equal(res.peakCallOI, 1200);
  assert.equal(res.peakPutOIStrike, 1500);
  assert.equal(res.peakPutOI, 950);

  // Zero call OI & volume avoids division by zero
  const zeroCalls = computePutCallAndWalls([
    makeRow({ strike_price: 1500, call_oi: 0, call_volume: 0, put_oi: 100, put_volume: 50 }),
  ]);
  assert.equal(zeroCalls.pcrOI, null);
  assert.equal(zeroCalls.pcrVolume, null);
  assert.equal(zeroCalls.peakCallOIStrike, null);
  assert.equal(zeroCalls.peakPutOIStrike, 1500);
});

test("computeChainInsights scopes metrics to target maturity and finds nearestSpotStrike", () => {
  const rNear1 = makeRow({
    end_date: 20261208,
    dte: 9,
    strike_price: 1600,
    call_oi: 500,
    put_oi: 900,
  });
  const rNear2 = makeRow({
    end_date: 20261208,
    dte: 9,
    strike_price: 1700,
    call_oi: 1100,
    put_oi: 200,
  });
  const rFar = makeRow({
    end_date: 20270114,
    dte: 46,
    strike_price: 2000,
    call_oi: 5000,
    put_oi: 5000,
  });

  const insights = computeChainInsights({
    entries: [
      { row: rNear1, callIv: 0.55, putIv: 0.6 },
      { row: rNear2, callIv: 0.5, putIv: 0.65 },
      { row: rFar, callIv: 0.9, putIv: 0.9 },
    ],
    selectedExpiry: "ALL",
    spot: 1635,
    histVolatility: 0.45,
  });

  assert.ok(insights.targetMaturity);
  assert.equal(insights.targetMaturity.endDate, 20261208);
  assert.equal(insights.nearestSpotStrike, 1600);
  assert.equal(insights.putCallAndWalls.peakCallOIStrike, 1700);
  assert.equal(insights.putCallAndWalls.peakPutOIStrike, 1600);
  // Far maturity OI=5000 must NOT bleed into nearest maturity totals (500+1100=1600)
  assert.equal(insights.putCallAndWalls.totalCallOI, 1600);
  assert.equal(insights.maxPain.maxPainStrike, 1600);
});
