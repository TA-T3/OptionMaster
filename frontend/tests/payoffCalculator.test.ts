import test from "node:test";
import assert from "node:assert/strict";
import {
  computeBreakEvens,
  computePayoffSummary,
  computeSingleContractNakedMargin,
  computeStrategyEntryFee,
  computeStrategyGreeks,
  computeStrategyMargin,
  DEFAULT_FEES,
  evaluateLegExpiryPnl,
  evaluateLegScenarioPnl,
  generateGreeksCurve,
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

test("Official TSE margin covers naked short, Covered Call, and Vertical Spreads without double-counting", () => {
  // 1) Naked Short Call (OTM: S=1635, K=1800 => L=165; 0.20*1635 - 165 = 162 < 0.10*1800 = 180 => floor wins)
  const otmShortCallMargin = computeSingleContractNakedMargin("call", 1635, 1800, 1000);
  assert.equal(otmShortCallMargin, 180_000);

  // ATM/ITM Short Call: S=1635, K=1600 => L=0; 0.20*1635 = 327 > 0.10*1600 = 160 => 327,000
  const atmShortCallMargin = computeSingleContractNakedMargin("call", 1635, 1600, 1000);
  assert.equal(atmShortCallMargin, 327_000);

  // Short Put (OTM: S=1635, K=1400 => L=235; 0.20*1635 - 235 = 92 < 0.10*1400 = 140 => 140,000)
  const otmShortPutMargin = computeSingleContractNakedMargin("put", 1635, 1400, 1000);
  assert.equal(otmShortPutMargin, 140_000);

  const nakedShortCall: StrategyLeg = {
    id: "sc",
    instrumentType: "call",
    side: "short",
    strike: 1600,
    premium: 120,
    quantity: 2,
    contractSize: 1000,
    dte: 30,
    iv: 0.5,
  };
  const nakedRes = computeStrategyMargin([nakedShortCall], 1635, { includeFees: false });
  assert.equal(nakedRes.initialMargin, 654_000);
  assert.equal(nakedRes.maintenanceMargin, Math.round(654_000 * 0.7));
  assert.equal(nakedRes.uncoveredShortContracts, 2);
  assert.equal(nakedRes.totalRequiredCapital, 654_000);

  // 2) Covered Call: 1000 shares cover 1 Short Call (0 margin), 2 Short Calls leave 1 uncovered
  const coveredOne = computeStrategyMargin(
    [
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
      { ...nakedShortCall, quantity: 1 },
    ],
    1635,
    { includeFees: false }
  );
  assert.equal(coveredOne.initialMargin, 0);
  assert.equal(coveredOne.maintenanceMargin, 0);
  assert.equal(coveredOne.uncoveredShortContracts, 0);
  assert.equal(coveredOne.totalRequiredCapital, 1_635_000);

  const coveredPartial = computeStrategyMargin(
    [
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
      { ...nakedShortCall, quantity: 2 },
    ],
    1635,
    { includeFees: false }
  );
  assert.equal(coveredPartial.initialMargin, 327_000);
  assert.equal(coveredPartial.uncoveredShortContracts, 1);

  // 3) Bull Call Spread (Long K1=1600 < Short K2=1800) => 0 additional margin
  const bullCall = computeStrategyMargin(
    [
      {
        id: "lc",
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
        id: "sc",
        instrumentType: "call",
        side: "short",
        strike: 1800,
        premium: 60,
        quantity: 1,
        contractSize: 1000,
        dte: 45,
        iv: 0.5,
      },
    ],
    1635,
    { includeFees: false }
  );
  assert.equal(bullCall.initialMargin, 0);
  assert.equal(bullCall.totalRequiredCapital, 90_000);

  // 4) Bear Call Spread (Short K1=1600 < Long K2=1750) => capped at (1750 - 1600) * 1000 = 150,000 (< 327,000 naked)
  const bearCall = computeStrategyMargin(
    [
      {
        id: "sc",
        instrumentType: "call",
        side: "short",
        strike: 1600,
        premium: 150,
        quantity: 1,
        contractSize: 1000,
        dte: 45,
        iv: 0.5,
      },
      {
        id: "lc",
        instrumentType: "call",
        side: "long",
        strike: 1750,
        premium: 60,
        quantity: 1,
        contractSize: 1000,
        dte: 45,
        iv: 0.5,
      },
    ],
    1635,
    { includeFees: false }
  );
  assert.equal(bearCall.initialMargin, 150_000);
  assert.equal(bearCall.maintenanceMargin, 105_000);
});

test("Trading fees shift break-evens, payoff curve, max profit/loss, and capital consistently", () => {
  const longCall: StrategyLeg = {
    id: "c1",
    instrumentType: "call",
    side: "long",
    strike: 1600,
    premium: 200,
    quantity: 1,
    contractSize: 1000,
    dte: 30,
    iv: 0.5,
  };
  const expectedFee = 200 * 1000 * DEFAULT_FEES.optionTradeFee; // 206
  assert.ok(Math.abs(computeStrategyEntryFee([longCall]) - expectedFee) < 1e-9);

  const withoutFees = computePayoffSummary([longCall], 1635, 1800, 0, 0, 0.3, {
    includeFees: false,
  });
  const withFees = computePayoffSummary([longCall], 1635, 1800, 0, 0, 0.3, {
    includeFees: true,
  });

  assert.equal(withFees.totalEntryFee, expectedFee);
  assert.ok(Math.abs((withFees.maxLoss ?? 0) - ((withoutFees.maxLoss ?? 0) - expectedFee)) < 1e-6);
  assert.ok(Math.abs(withFees.scenarioExpiryPnl - (withoutFees.scenarioExpiryPnl - expectedFee)) < 1e-6);
  assert.ok(Math.abs(withFees.scenarioT0Pnl - (withoutFees.scenarioT0Pnl - expectedFee)) < 1e-6);
  // Break-even shifts upward by entryFee / 1000 = 0.206 Rials
  assert.ok(
    Math.abs(withFees.breakEvens[0].price - (withoutFees.breakEvens[0].price + expectedFee / 1000)) < 1e-5
  );
  assert.equal(withFees.totalRequiredCapital, 200_000 + expectedFee);

  const curveWithFees = generatePayoffCurve([longCall], 1635, 5, 0, 0.3, 50, {
    includeFees: true,
  });
  const curveNoFees = generatePayoffCurve([longCall], 1635, 5, 0, 0.3, 50, {
    includeFees: false,
  });
  assert.ok(
    Math.abs(curveWithFees[0].expiryPnl - (curveNoFees[0].expiryPnl - expectedFee)) < 1e-6
  );
});

test("computeStrategyGreeks and generateGreeksCurve aggregate Δ, Γ, Θ, ν accurately", () => {
  const longCall: StrategyLeg = {
    id: "c",
    instrumentType: "call",
    side: "long",
    strike: 1600,
    premium: 150,
    quantity: 1,
    contractSize: 1000,
    dte: 30,
    iv: 0.5,
  };
  const gCall = computeStrategyGreeks([longCall], 1635, 0, 0, 0.3);
  assert.ok(gCall.netDelta > 0.5 && gCall.netDelta < 1);
  assert.ok(gCall.netGamma > 0);
  assert.ok(gCall.netThetaPerDay < 0);
  assert.ok(gCall.netVegaPer1Pct > 0);

  // Short Call reverses signs cleanly
  const gShortCall = computeStrategyGreeks([{ ...longCall, side: "short" }], 1635, 0, 0, 0.3);
  assert.ok(Math.abs(gCall.netDelta + gShortCall.netDelta) < 1e-9);
  assert.ok(Math.abs(gCall.netGamma + gShortCall.netGamma) < 1e-9);
  assert.ok(Math.abs(gCall.netThetaPerDay + gShortCall.netThetaPerDay) < 1e-9);
  assert.ok(Math.abs(gCall.netVegaPer1Pct + gShortCall.netVegaPer1Pct) < 1e-9);

  // Covered Call: Long 1000 shares (delta = +1.0) + Short 1 Call
  const gCovered = computeStrategyGreeks(
    [
      {
        id: "stk",
        instrumentType: "stock",
        side: "long",
        strike: 0,
        premium: 1635,
        quantity: 1000,
        contractSize: 1,
        dte: 30,
        iv: 0.5,
      },
      { ...longCall, side: "short" },
    ],
    1635,
    0,
    0,
    0.3
  );
  assert.ok(Math.abs(gCovered.netDelta - (1 - gCall.netDelta)) < 1e-9);
  assert.ok(Math.abs(gCovered.netGamma - gShortCall.netGamma) < 1e-9);

  // At expiration (daysElapsed >= dte): gamma/theta/vega drop to 0, delta snaps to ITM/OTM
  const gAtExpiryItm = computeStrategyGreeks([longCall], 1700, 30, 0, 0.3);
  assert.equal(gAtExpiryItm.netDelta, 1);
  assert.equal(gAtExpiryItm.netGamma, 0);
  assert.equal(gAtExpiryItm.netThetaPerDay, 0);
  assert.equal(gAtExpiryItm.netVegaPer1Pct, 0);

  const gCurve = generateGreeksCurve([longCall], 1635, 0, 0, 0.3, 60);
  assert.ok(gCurve.length >= 60);
  assert.ok(
    gCurve.every(
      (pt) =>
        Number.isFinite(pt.netDelta) &&
        Number.isFinite(pt.netGamma) &&
        Number.isFinite(pt.netThetaPerDay) &&
        Number.isFinite(pt.netVegaPer1Pct)
    )
  );
});
