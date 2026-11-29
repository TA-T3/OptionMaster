import test from "node:test";
import assert from "node:assert/strict";
import {
  computeBreakEvens,
  computePayoffSummary,
  evaluateLegExpiryPnl,
  evaluateLegScenarioPnl,
  generatePayoffCurve,
  type StrategyLeg,
} from "../src/utils/payoffCalculator.ts";

test("Long Call payoff, break-even, unlimited profit, and T+0 time value", () => {
  const leg: StrategyLeg = {
    id: "c1",
    instrumentType: "call",
    side: "long",
    strike: 1600,
    premium: 110,
    quantity: 1,
    contractSize: 1000,
    dte: 30,
    iv: 0.6,
  };

  assert.equal(evaluateLegExpiryPnl(leg, 1500), -110_000);
  assert.equal(evaluateLegExpiryPnl(leg, 1710), 0);
  assert.equal(evaluateLegExpiryPnl(leg, 2000), 290_000);

  const summary = computePayoffSummary([leg], 1635, 1635, 0, 0, 0.3);
  assert.equal(summary.isUnlimitedProfit, true);
  assert.equal(summary.maxProfit, null);
  assert.equal(summary.isUnlimitedLoss, false);
  assert.equal(summary.maxLoss, -110_000);
  assert.equal(summary.breakEvens.length, 1);
  assert.ok(Math.abs(summary.breakEvens[0].price - 1710) < 1e-6);
  assert.equal(summary.netPremium, -110_000);
  assert.equal(summary.hasShortOption, false);

  // T+0 scenario should include positive time value above intrinsic PnL
  assert.ok(summary.scenarioT0Pnl > summary.scenarioExpiryPnl);

  // Higher IV increases T+0 Long Call value
  const higherIvPnl = evaluateLegScenarioPnl(leg, 1635, 0, 0.2, 0.3);
  assert.ok(higherIvPnl > summary.scenarioT0Pnl);

  // At expiry (daysElapsed === dte), T+0 converges to expiry payoff
  const atExpiryPnl = evaluateLegScenarioPnl(leg, 1700, 30, 0, 0.3);
  assert.equal(atExpiryPnl, evaluateLegExpiryPnl(leg, 1700));
});

test("Short Put payoff and exact break-even", () => {
  const leg: StrategyLeg = {
    id: "p1",
    instrumentType: "put",
    side: "short",
    strike: 1600,
    premium: 90,
    quantity: 2,
    contractSize: 1000,
    dte: 25,
    iv: 0.5,
  };

  assert.equal(evaluateLegExpiryPnl(leg, 1800), 180_000);
  assert.equal(evaluateLegExpiryPnl(leg, 1510), 0);
  assert.equal(evaluateLegExpiryPnl(leg, 0), -(1600 - 90) * 2000);

  const summary = computePayoffSummary([leg], 1635, 1635, 0, 0, 0.3);
  assert.equal(summary.isUnlimitedProfit, false);
  assert.equal(summary.maxProfit, 180_000);
  assert.equal(summary.isUnlimitedLoss, false);
  assert.equal(summary.maxLoss, -3_020_000);
  assert.equal(summary.hasShortOption, true);
  assert.equal(summary.netPremium, 180_000);
  assert.equal(summary.breakEvens.length, 1);
  assert.ok(Math.abs(summary.breakEvens[0].price - 1510) < 1e-6);
});

test("Bull Call Spread finite maxProfit, maxLoss, and exact break-even", () => {
  const legs: StrategyLeg[] = [
    {
      id: "long_c",
      instrumentType: "call",
      side: "long",
      strike: 1600,
      premium: 150,
      quantity: 1,
      contractSize: 1000,
      dte: 45,
      iv: 0.5,
    },
    {
      id: "short_c",
      instrumentType: "call",
      side: "short",
      strike: 1800,
      premium: 60,
      quantity: 1,
      contractSize: 1000,
      dte: 45,
      iv: 0.5,
    },
  ];

  // Net debit = 90 => BE = 1690, Max loss = -90,000, Max profit = (200 - 90)*1000 = +110,000
  const summary = computePayoffSummary(legs, 1635, 1750, 10, 0, 0.3);
  assert.equal(summary.isUnlimitedProfit, false);
  assert.equal(summary.isUnlimitedLoss, false);
  assert.equal(summary.maxProfit, 110_000);
  assert.equal(summary.maxLoss, -90_000);
  assert.equal(summary.netPremium, -90_000);
  assert.equal(summary.breakEvens.length, 1);
  assert.ok(Math.abs(summary.breakEvens[0].price - 1690) < 1e-6);
});

test("Covered Call and Long Straddle multi-leg structures", () => {
  const coveredCall: StrategyLeg[] = [
    {
      id: "stk",
      instrumentType: "stock",
      side: "long",
      strike: 0,
      premium: 1635,
      quantity: 1000,
      contractSize: 1,
      dte: 30,
      iv: 0.45,
    },
    {
      id: "short_c",
      instrumentType: "call",
      side: "short",
      strike: 1800,
      premium: 55,
      quantity: 1,
      contractSize: 1000,
      dte: 30,
      iv: 0.45,
    },
  ];

  const ccSummary = computePayoffSummary(coveredCall, 1635, 1800, 0, 0, 0.3);
  // Max profit = (1800 - 1635 + 55)*1000 = 220,000; BE = 1635 - 55 = 1580
  assert.equal(ccSummary.isUnlimitedProfit, false);
  assert.equal(ccSummary.maxProfit, 220_000);
  assert.equal(ccSummary.maxLoss, -1_580_000);
  assert.equal(ccSummary.breakEvens.length, 1);
  assert.ok(Math.abs(ccSummary.breakEvens[0].price - 1580) < 1e-6);

  const straddle: StrategyLeg[] = [
    {
      id: "c",
      instrumentType: "call",
      side: "long",
      strike: 1600,
      premium: 110,
      quantity: 1,
      contractSize: 1000,
      dte: 30,
      iv: 0.5,
    },
    {
      id: "p",
      instrumentType: "put",
      side: "long",
      strike: 1600,
      premium: 70,
      quantity: 1,
      contractSize: 1000,
      dte: 30,
      iv: 0.5,
    },
  ];
  const bes = computeBreakEvens(straddle, 1635);
  assert.equal(bes.length, 2);
  assert.ok(Math.abs(bes[0].price - 1420) < 1e-6);
  assert.ok(Math.abs(bes[1].price - 1780) < 1e-6);

  const curve = generatePayoffCurve(straddle, 1635, 5, 0, 0.3, 80);
  assert.ok(curve.length >= 80);
  assert.ok(curve.every((pt) => Number.isFinite(pt.expiryPnl) && Number.isFinite(pt.scenarioPnl)));

  // Empty strategy guard
  const empty = computePayoffSummary([], 1635, 1635, 0, 0, 0.3);
  assert.equal(empty.maxProfit, 0);
  assert.equal(empty.maxLoss, 0);
  assert.equal(empty.breakEvens.length, 0);
});
