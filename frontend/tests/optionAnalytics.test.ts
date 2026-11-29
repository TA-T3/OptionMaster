import test from "node:test";
import assert from "node:assert/strict";
import {
  blackScholes,
  computeHistoricalVolatility,
  computeMoneyness,
  computeOptionAnalytics,
  computeSpreadMetrics,
  DEFAULT_HIST_VOLATILITY,
  formatBsDiffPct,
  normCdf,
  normPdf,
  resolveOptionPrice,
  solveImpliedVolatility,
} from "../src/utils/optionAnalytics.ts";

test("normPdf and normCdf match standard normal properties", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.9599639845) - 0.975) < 1e-6);
  assert.ok(Math.abs(normCdf(-1.9599639845) - 0.025) < 1e-6);
  assert.ok(Math.abs(normCdf(2.5) + normCdf(-2.5) - 1) < 1e-12);
  assert.equal(normCdf(12), 1);
  assert.equal(normCdf(-12), 0);
  assert.ok(Math.abs(normPdf(0) - 1 / Math.sqrt(2 * Math.PI)) < 1e-10);
});

test("Black-Scholes matches classic reference and Put-Call parity", () => {
  // Classic textbook case: S=100, K=100, T=1, r=0.05, sigma=0.20 => Call ~ 10.4506, Put ~ 5.5735
  const call = blackScholes(100, 100, 1, 0.05, 0.2, "call");
  const put = blackScholes(100, 100, 1, 0.05, 0.2, "put");
  assert.ok(call && put);
  assert.ok(Math.abs(call.price - 10.45058357) < 1e-3);
  assert.ok(Math.abs(put.price - 5.57352602) < 1e-3);
  assert.ok(Math.abs(call.delta - 0.63683065) < 1e-4);
  assert.ok(Math.abs(call.delta - put.delta - 1) < 1e-6);
  assert.ok(Math.abs(call.gamma - 0.018762) < 1e-5);
  assert.ok(Math.abs(call.gamma - put.gamma) < 1e-12);
  assert.ok(Math.abs(call.vegaPer1Pct - 0.37524) < 1e-4);
  assert.ok(Math.abs(call.vegaPer1Pct - call.vega / 100) < 1e-12);
  assert.ok(Math.abs(put.vegaPer1Pct - call.vegaPer1Pct) < 1e-12);
  assert.ok(call.thetaPerDay < 0);

  // Put-call parity at TSE rate r=0.30
  const s = 1635;
  const k = 1600;
  const t = 45 / 365;
  const r = 0.3;
  const cTse = blackScholes(s, k, t, r, 0.45, "call");
  const pTse = blackScholes(s, k, t, r, 0.45, "put");
  assert.ok(cTse && pTse);
  const parityDiff = cTse.price - pTse.price - (s - k * Math.exp(-r * t));
  assert.ok(Math.abs(parityDiff) < 1e-6);
  assert.ok(Math.abs(cTse.delta - pTse.delta - 1) < 1e-6);
  assert.ok(cTse.delta > 0 && cTse.delta < 1);
  assert.ok(pTse.delta < 0 && pTse.delta > -1);
});

test("Implied volatility round-trips bs(iv) == price across regimes", () => {
  const scenarios: Array<{
    s: number;
    k: number;
    dte: number;
    r: number;
    vol: number;
    type: "call" | "put";
  }> = [
    { s: 1635, k: 1600, dte: 45, r: 0.3, vol: 0.54, type: "call" },
    { s: 1635, k: 1600, dte: 45, r: 0.3, vol: 0.54, type: "put" },
    { s: 1635, k: 1000, dte: 30, r: 0.3, vol: 0.65, type: "call" }, // deep ITM call
    { s: 1635, k: 2400, dte: 30, r: 0.3, vol: 0.65, type: "call" }, // deep OTM call
    { s: 1635, k: 2400, dte: 60, r: 0.3, vol: 0.72, type: "put" }, // deep ITM put
    { s: 1635, k: 1000, dte: 60, r: 0.3, vol: 0.72, type: "put" }, // deep OTM put
    { s: 5000, k: 5100, dte: 3, r: 0.3, vol: 0.12, type: "call" }, // short DTE low vol
    { s: 5000, k: 5100, dte: 180, r: 0.3, vol: 1.85, type: "put" }, // long DTE high vol
  ];

  for (const sc of scenarios) {
    const bs = blackScholes(sc.s, sc.k, sc.dte / 365, sc.r, sc.vol, sc.type);
    assert.ok(bs && bs.price > 0);
    const solvedIv = solveImpliedVolatility(sc.s, sc.k, bs.price, sc.dte, sc.r, sc.type);
    assert.notEqual(solvedIv, null, `IV failed to converge for ${JSON.stringify(sc)}`);
    const repriced = blackScholes(sc.s, sc.k, sc.dte / 365, sc.r, solvedIv!, sc.type);
    assert.ok(repriced);
    assert.ok(Math.abs(repriced.price - bs.price) < 1e-2);
    assert.ok(Math.abs(solvedIv! - sc.vol) < 1e-3);
  }
});

test("Boundary safety: dte<=0, price=0, arbitrage violations return null without NaN", () => {
  const expired = computeOptionAnalytics({
    spot: 1635,
    strike: 1500,
    optionPrice: 140,
    dte: 0,
    type: "call",
    bestBid: 138,
    bestAsk: 140,
  });
  assert.equal(expired.bsPrice, null);
  assert.equal(expired.bsDiffPct, null);
  assert.equal(expired.impliedVolatility, null);
  assert.equal(expired.delta, null);
  assert.equal(expired.thetaPerDay, null);
  assert.equal(expired.effectiveLeverage, null);
  assert.equal(expired.breakEven, 1640);
  assert.ok(expired.spreadPct !== null && expired.spreadPct < 2);

  const zeroPrice = computeOptionAnalytics({
    spot: 1635,
    strike: 1600,
    optionPrice: 0,
    dte: 30,
    type: "call",
  });
  assert.equal(zeroPrice.breakEven, null);
  assert.equal(zeroPrice.impliedVolatility, null);
  assert.equal(zeroPrice.effectiveLeverage, null);
  assert.equal(zeroPrice.bsDiffPct, null);
  assert.ok(zeroPrice.bsPrice !== null && zeroPrice.bsPrice > 0);
  // Greeks still computed via HV fallback when optionPrice == 0
  assert.equal(zeroPrice.greeksVolSource, "hv");
  assert.ok(zeroPrice.delta !== null && !Number.isNaN(zeroPrice.delta));

  // Arbitrage lower-bound violation: discounted intrinsic > market price
  const t = 45 / 365;
  const r = 0.3;
  const discountedIntrinsic = 1635 - 1000 * Math.exp(-r * t);
  const arbCall = computeOptionAnalytics({
    spot: 1635,
    strike: 1000,
    optionPrice: Math.floor(discountedIntrinsic - 5),
    dte: 45,
    type: "call",
    riskFreeRate: r,
  });
  assert.equal(arbCall.impliedVolatility, null);
  assert.equal(arbCall.greeksVolSource, "hv");
  assert.ok(arbCall.delta !== null && Number.isFinite(arbCall.delta));

  // Price >= upper bound (S for Call)
  const aboveUpper = solveImpliedVolatility(1635, 1600, 1700, 30, 0.3, "call");
  assert.equal(aboveUpper, null);
});

test("Spread classification, moneyness, HV calculation, and price basis fallback", () => {
  assert.equal(computeSpreadMetrics(100, 101).liquidityStatus, "tight");
  assert.equal(computeSpreadMetrics(100, 104).liquidityStatus, "moderate");
  assert.equal(computeSpreadMetrics(100, 110).liquidityStatus, "wide");
  assert.deepEqual(computeSpreadMetrics(100, 0), { spreadPct: null, liquidityStatus: "no_ask" });
  assert.deepEqual(computeSpreadMetrics(0, 100), { spreadPct: null, liquidityStatus: "no_bid" });
  assert.deepEqual(computeSpreadMetrics(0, 0), { spreadPct: null, liquidityStatus: "no_quotes" });

  assert.equal(computeMoneyness(1000, 1015, "call"), "ATM");
  assert.equal(computeMoneyness(1000, 985, "put"), "ATM");
  assert.equal(computeMoneyness(1000, 950, "call"), "ITM");
  assert.equal(computeMoneyness(1000, 1050, "call"), "OTM");
  assert.equal(computeMoneyness(1000, 1050, "put"), "ITM");
  assert.equal(computeMoneyness(1000, 950, "put"), "OTM");

  const shortSample = computeHistoricalVolatility([100, 102, 101, 104]);
  assert.equal(shortSample.isFallback, true);
  assert.equal(shortSample.hv, DEFAULT_HIST_VOLATILITY);

  // Synthetic oscillating daily closes -> measurable positive HV
  const closes = Array.from({ length: 30 }, (_, i) => 1000 * Math.exp((i % 2 === 0 ? 1 : -1) * 0.015));
  const hv = computeHistoricalVolatility(closes);
  assert.equal(hv.isFallback, false);
  assert.ok(hv.hv > 0.2 && hv.hv < 1.0);

  assert.deepEqual(resolveOptionPrice(110, 115, "ask"), { price: 115, usedBasis: "ask" });
  assert.deepEqual(resolveOptionPrice(110, 0, "ask"), { price: 110, usedBasis: "last" });
  assert.deepEqual(resolveOptionPrice(110, 115, "last"), { price: 110, usedBasis: "last" });
});

test("Extreme BS% values are guarded and capped safely", () => {
  // Deep OTM short-DTE contract with bsPrice < 0.5 Rial -> bsDiffPct is null
  const tinyBs = computeOptionAnalytics({
    spot: 1635,
    strike: 3200,
    optionPrice: 5,
    dte: 10,
    type: "call",
    riskFreeRate: 0.3,
    histVolatility: 0.35,
  });
  assert.ok(tinyBs.bsPrice !== null && tinyBs.bsPrice < 0.5);
  assert.equal(tinyBs.bsDiffPct, null);

  assert.equal(formatBsDiffPct(null), "—");
  assert.equal(formatBsDiffPct(6176589.2), "> +999%");
  assert.equal(formatBsDiffPct(-1500), "< -999%");
  assert.equal(formatBsDiffPct(0.01), "0.0%");
  assert.equal(formatBsDiffPct(-3.24), "-3.2%");
  assert.equal(formatBsDiffPct(63.54), "+63.5%");
});
