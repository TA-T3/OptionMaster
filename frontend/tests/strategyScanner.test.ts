import test from "node:test";
import assert from "node:assert/strict";
import type { ScreenerContract } from "../src/types.ts";
import {
  DEFAULT_FEES,
  formatCappedReturnPct,
  scanStrategies,
} from "../src/utils/strategyScanner.ts";

function makeContract(overrides: Partial<ScreenerContract>): ScreenerContract {
  return {
    ins_code: "100",
    symbol: "ضتست1000",
    option_type: "call",
    ua_ins_code: "UA1",
    ua_symbol: "فولاد",
    ua_price: 4000,
    ua_change_pct: 0.5,
    strike_price: 4500,
    end_date: 20260601,
    dte: 30,
    contract_size: 1000,
    last_price: 200,
    closing_price: 200,
    change_pct: 1.0,
    volume: 500,
    trades: 20,
    value: 100_000_000,
    open_interest: 1000,
    bid: 200,
    bid_qty: 25,
    ask: 220,
    ask_qty: 30,
    moneyness: "OTM",
    ...overrides,
  };
}

test("Covered Call computes exact cost, static return, break-even, fees, and capacity", () => {
  const otmCall = makeContract({
    ins_code: "C1",
    symbol: "ضفولاد45",
    ua_price: 4000,
    strike_price: 4500,
    dte: 30,
    bid: 200,
    bid_qty: 42,
    ask: 210,
    ask_qty: 10,
  });

  // 1) Without fees
  const noFee = scanStrategies([otmCall], "covered_call", { includeFees: false });
  assert.equal(noFee.length, 1);
  const r0 = noFee[0];
  // cost = (4000 - 200) * 1000 = 3,800,000
  assert.equal(r0.capitalRequired, 3_800_000);
  // maxProfit = 4500 * 1000 - 3,800,000 = 700,000
  assert.equal(r0.maxProfit, 700_000);
  // staticProfit (spot 4000 < 4500) = 4,000,000 - 3,800,000 = 200,000
  assert.equal(r0.staticProfit, 200_000);
  assert.ok(Math.abs((r0.staticReturnPct ?? 0) - (200_000 / 3_800_000) * 100) < 1e-6);
  // breakEven = 3800 (-5% buffer below 4000)
  assert.equal(r0.breakEven, 3800);
  assert.ok(Math.abs((r0.breakEvenPct ?? 0) - -5) < 1e-6);
  assert.equal(r0.minCapacity, 42);
  assert.equal(r0.payoffLegs.length, 2);
  assert.equal(r0.payoffLegs[0].instrumentType, "stock");
  assert.equal(r0.payoffLegs[1].side, "short");
  assert.equal(r0.payoffLegs[1].premium, 200);

  // 2) With fees
  const withFee = scanStrategies([otmCall], "covered_call", { includeFees: true });
  assert.equal(withFee.length, 1);
  const rf = withFee[0];
  const expectedCost =
    (4000 * (1 + DEFAULT_FEES.stockBuyFee) - 200 * (1 - DEFAULT_FEES.optionTradeFee)) * 1000;
  const expectedMaxProfit = 4500 * (1 - DEFAULT_FEES.exerciseFee) * 1000 - expectedCost;
  assert.ok(Math.abs(rf.capitalRequired - expectedCost) < 1e-4);
  assert.ok(Math.abs(rf.maxProfit - expectedMaxProfit) < 1e-4);
  assert.ok(rf.monthlyReturnPct < r0.monthlyReturnPct);

  // 3) ITM Covered Call static return caps terminal underlying at strike * (1 - exerciseFee)
  const itmCall = makeContract({
    ins_code: "C_ITM",
    symbol: "ضفولاد35",
    ua_price: 4000,
    strike_price: 3500,
    dte: 30,
    bid: 700,
    bid_qty: 15,
  });
  const itmRes = scanStrategies([itmCall], "covered_call", { includeFees: false })[0];
  assert.equal(itmRes.staticProfit, itmRes.maxProfit);
});

test("Bull Call Spread computes Debit, MaxProfit, Break-Even, R:R, and queue capacity", () => {
  const c1 = makeContract({
    ins_code: "BC1",
    symbol: "ضهرم10",
    ua_price: 1000,
    strike_price: 1000,
    dte: 30,
    ask: 150,
    ask_qty: 18,
    bid: 140,
    bid_qty: 99,
  });
  const c2 = makeContract({
    ins_code: "BC2",
    symbol: "ضهرم12",
    ua_price: 1000,
    strike_price: 1200,
    dte: 30,
    ask: 65,
    ask_qty: 99,
    bid: 60,
    bid_qty: 12,
  });
  // Invalid credit / zero profit pair should be rejected
  const cBad = makeContract({
    ins_code: "BC_BAD",
    symbol: "ضهرم13",
    ua_price: 1000,
    strike_price: 1300,
    dte: 30,
    bid: 160, // > c1.ask -> negative debit
    bid_qty: 50,
  });

  const res = scanStrategies([c1, c2, cBad], "bull_call", { includeFees: false });
  assert.equal(res.length, 1);
  const op = res[0];
  // Debit = (150 - 60) * 1000 = 90,000; MaxProfit = (1200 - 1000) * 1000 - 90,000 = 110,000
  assert.equal(op.capitalRequired, 90_000);
  assert.equal(op.maxProfit, 110_000);
  assert.equal(op.maxLoss, -90_000);
  assert.equal(op.breakEven, 1090);
  assert.ok(Math.abs((op.breakEvenPct ?? 0) - 9) < 1e-6);
  assert.ok(Math.abs((op.riskReward ?? 0) - 110_000 / 90_000) < 1e-6);
  assert.equal(op.minCapacity, 12); // min(c1.ask_qty=18, c2.bid_qty=12)
  assert.equal(op.payoffLegs[0].side, "long");
  assert.equal(op.payoffLegs[0].premium, 150);
  assert.equal(op.payoffLegs[1].side, "short");
  assert.equal(op.payoffLegs[1].premium, 60);
});

test("Bear Put Spread buys higher-strike K2 at Ask and sells lower-strike K1 at Bid", () => {
  const p1 = makeContract({
    ins_code: "BP1",
    symbol: "طهرم10",
    option_type: "put",
    ua_price: 1150,
    strike_price: 1000,
    dte: 30,
    bid: 40,
    bid_qty: 35,
    ask: 45,
  });
  const p2 = makeContract({
    ins_code: "BP2",
    symbol: "طهرم12",
    option_type: "put",
    ua_price: 1150,
    strike_price: 1200,
    dte: 30,
    ask: 120,
    ask_qty: 22,
    bid: 110,
  });

  const res = scanStrategies([p1, p2], "bear_put", { includeFees: false });
  assert.equal(res.length, 1);
  const op = res[0];
  // Debit = (120 - 40) * 1000 = 80,000; MaxProfit = (1200 - 1000) * 1000 - 80,000 = 120,000
  assert.equal(op.capitalRequired, 80_000);
  assert.equal(op.maxProfit, 120_000);
  assert.equal(op.breakEven, 1120); // K2 - 80 = 1120
  assert.ok(Math.abs((op.riskReward ?? 0) - 1.5) < 1e-6);
  assert.equal(op.minCapacity, 22); // min(p2.ask_qty=22, p1.bid_qty=35)
  assert.equal(op.payoffLegs[0].strike, 1200);
  assert.equal(op.payoffLegs[0].side, "long");
  assert.equal(op.payoffLegs[0].premium, 120);
  assert.equal(op.payoffLegs[1].strike, 1000);
  assert.equal(op.payoffLegs[1].side, "short");
  assert.equal(op.payoffLegs[1].premium, 40);
});

test("Conversion arbitrage locks spot-independent payoff with exact fees and capacity", () => {
  const call = makeContract({
    ins_code: "CV_C",
    symbol: "ضوبملت5",
    option_type: "call",
    ua_price: 1600,
    strike_price: 1600,
    dte: 60,
    bid: 140,
    bid_qty: 50,
    ask: 145,
  });
  const put = makeContract({
    ins_code: "CV_P",
    symbol: "طوبملت5",
    option_type: "put",
    ua_price: 1600,
    strike_price: 1600,
    dte: 60,
    ask: 60,
    ask_qty: 19,
    bid: 55,
  });

  const noFee = scanStrategies([call, put], "conversion", { includeFees: false });
  assert.equal(noFee.length, 1);
  const c0 = noFee[0];
  // cost = (1600 + 60 - 140) * 1000 = 1,520,000
  assert.equal(c0.capitalRequired, 1_520_000);
  // lockedProfit = 1,600,000 - 1,520,000 = 80,000
  assert.equal(c0.maxProfit, 80_000);
  assert.equal(c0.maxLoss, 80_000);
  assert.equal(c0.breakEven, null);
  assert.equal(c0.minCapacity, 19);
  assert.equal(c0.payoffLegs.length, 3);

  const withFee = scanStrategies([call, put], "conversion", { includeFees: true })[0];
  assert.ok(withFee.capitalRequired > c0.capitalRequired);
  assert.ok(withFee.maxProfit < c0.maxProfit);
});

test("Anti-fake filter drops Bid=0/Ask=0 queues, dte<1, and cross-expiry/cross-underlying pairs", () => {
  const validCall = makeContract({
    ins_code: "V_C",
    ua_ins_code: "UA1",
    end_date: 20260601,
    dte: 20,
    strike_price: 4000,
    ask: 300,
    bid: 0, // zero bid -> cannot be sold (covered call / short spread / conversion)
  });
  const noAskHigherCall = makeContract({
    ins_code: "NA_C",
    ua_ins_code: "UA1",
    end_date: 20260601,
    dte: 20,
    strike_price: 4200,
    ask: 0, // zero ask -> cannot be bought
    bid: 100,
  });
  const expiredCall = makeContract({
    ins_code: "EXP_C",
    dte: 0,
    bid: 200,
    ask: 210,
  });
  const otherExpiryCall = makeContract({
    ins_code: "OE_C",
    ua_ins_code: "UA1",
    end_date: 20260701,
    dte: 50,
    strike_price: 4500,
    bid: 150,
  });

  // validCall has bid=0 so Covered Call rejects it; expiredCall has dte=0 so rejected
  assert.equal(scanStrategies([validCall, expiredCall], "covered_call").length, 0);

  // Bull call: validCall (K=4000, ask=300) + otherExpiryCall (different expiry) -> 0
  assert.equal(scanStrategies([validCall, otherExpiryCall], "bull_call").length, 0);

  // validCall (K=4000, ask=250) + noAskHigherCall (K=4200, bid=100, ask=0):
  // Buying validCall and selling noAskHigherCall has positive profit -> 1 valid spread,
  // while the reverse or another higher strike with bid=0 is never produced.
  const cheapValidCall = makeContract({
    ins_code: "V_C2",
    ua_ins_code: "UA1",
    end_date: 20260601,
    dte: 20,
    strike_price: 4000,
    ask: 250,
    ask_qty: 8,
    bid: 0,
  });
  const bull = scanStrategies([cheapValidCall, noAskHigherCall], "bull_call", { includeFees: false });
  assert.equal(bull.length, 1);
  assert.equal(bull[0].maxProfit, 50_000);
  assert.equal(bull[0].minCapacity, 8);
});

test("Short-DTE extreme return formatting and null/NaN guards behave safely", () => {
  const bullCall = scanStrategies(
    [
      makeContract({
        ins_code: "S1",
        strike_price: 1000,
        ua_price: 1050,
        dte: 1,
        ask: 60,
        ask_qty: 10,
      }),
      makeContract({
        ins_code: "S2",
        strike_price: 1100,
        ua_price: 1050,
        dte: 1,
        bid: 40,
        bid_qty: 10,
      }),
    ],
    "bull_call",
    { includeFees: false }
  );
  assert.equal(bullCall.length, 1);
  // total = 400%, annual = 400 * 365 = 146,000%
  assert.ok(Number.isFinite(bullCall[0].annualReturnPct));
  assert.equal(formatCappedReturnPct(bullCall[0].monthlyReturnPct), "> 999%");
  assert.equal(formatCappedReturnPct(bullCall[0].annualReturnPct), "> 999%");
  assert.equal(formatCappedReturnPct(-1500), "< -999%");
  assert.equal(formatCappedReturnPct(Number.NaN), "—");
  assert.equal(formatCappedReturnPct(null), "—");
});
