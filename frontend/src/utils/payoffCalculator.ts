import { blackScholes, DEFAULT_HIST_VOLATILITY, DEFAULT_RISK_FREE_RATE } from "./optionAnalytics.ts";

export type LegInstrumentType = "call" | "put" | "stock";
export type LegSide = "long" | "short";

export interface StrategyLeg {
  id: string;
  instrumentType: LegInstrumentType;
  side: LegSide;
  symbol?: string;
  insCode?: string;
  strike: number;
  premium: number; // Option price per unit OR stock entry price per share
  quantity: number; // Number of option contracts OR number of shares (when stock)
  contractSize: number; // Default 1000 for TSE options, 1 for stock
  dte: number;
  iv: number; // Annualized IV decimal (e.g. 0.54)
}

export interface StrategyFees {
  /** Option buy/sell commission rate (0.103%) */
  optionTradeFee: number;
  /** Underlying equity buy commission rate (0.3712%; lower for ETFs/funds) */
  stockBuyFee: number;
  /** Settlement / exercise fee rate at expiration (0.05%) */
  exerciseFee: number;
}

export const DEFAULT_FEES: StrategyFees = {
  optionTradeFee: 0.00103,
  stockBuyFee: 0.003712,
  exerciseFee: 0.0005,
};

export interface PayoffPoint {
  price: number;
  expiryPnl: number;
  scenarioPnl: number;
}

export interface BreakEvenPoint {
  price: number;
  pctFromSpot: number | null;
}

export interface StrategyMarginResult {
  initialMargin: number;
  maintenanceMargin: number;
  coveredStatus: string;
  totalRequiredCapital: number;
  totalEntryFee: number;
  stockBuyCost: number;
  netOptionDebit: number;
  hasShortOption: boolean;
  uncoveredShortContracts: number;
}

export interface PayoffSummary {
  maxProfit: number | null;
  isUnlimitedProfit: boolean;
  maxLoss: number | null;
  isUnlimitedLoss: boolean;
  breakEvens: BreakEvenPoint[];
  netPremium: number; // >0 net credit received, <0 net debit paid (options only, in Rials)
  hasShortOption: boolean;
  totalEntryFee: number;
  totalRequiredCapital: number;
  margin: StrategyMarginResult;
  capitalBasis: number | null; // Total required capital basis in Rials for % return display
  scenarioExpiryPnl: number;
  scenarioT0Pnl: number;
  scenarioReturnPct: number | null;
  monthlyReturnPct: number | null;
  expiryReturnPct: number | null;
}

export interface StrategyGreeksPoint {
  price: number;
  netDelta: number;
  netGamma: number;
  netThetaPerDay: number;
  netVegaPer1Pct: number;
}

export interface StrategyCalculationOptions {
  includeFees?: boolean;
  fees?: StrategyFees;
}

function sanitizePositive(val: number, fallback = 0): number {
  return Number.isFinite(val) && val > 0 ? val : fallback;
}

function getEffectiveMultiplier(leg: StrategyLeg): number {
  const qty = sanitizePositive(leg.quantity, 0);
  if (leg.instrumentType === "stock") {
    return qty * Math.max(1, sanitizePositive(leg.contractSize, 1));
  }
  return qty * Math.max(1, sanitizePositive(leg.contractSize, 1000));
}

/**
 * Compute entry commission fees (Rials) matching TSE options and equity rates.
 */
export function computeStrategyEntryFee(
  legs: readonly StrategyLeg[],
  fees: StrategyFees = DEFAULT_FEES
): number {
  let totalFee = 0;
  for (const leg of legs) {
    const mult = getEffectiveMultiplier(leg);
    if (mult <= 0) continue;
    const entryPrice = Math.max(0, Number.isFinite(leg.premium) ? leg.premium : 0);
    if (entryPrice <= 0) continue;
    const rate = leg.instrumentType === "stock" ? fees.stockBuyFee : fees.optionTradeFee;
    totalFee += entryPrice * mult * rate;
  }
  return Number.isFinite(totalFee) ? totalFee : 0;
}

/**
 * Official TSE initial margin for 1 uncovered short option contract.
 * Call: L = max(0, K - S); margin = max(0.20 * S - L, 0.10 * K) * M
 * Put:  L = max(0, S - K); margin = max(0.20 * S - L, 0.10 * K) * M
 */
export function computeSingleContractNakedMargin(
  type: "call" | "put",
  spot: number,
  strike: number,
  contractSize = 1000
): number {
  const s = sanitizePositive(spot, 0);
  const k = sanitizePositive(strike, 0);
  const m = Math.max(1, sanitizePositive(contractSize, 1000));
  if (k <= 0) return 0;
  if (s <= 0) return 0.1 * k * m;
  const outOfMoney = type === "call" ? Math.max(0, k - s) : Math.max(0, s - k);
  const unitMargin = Math.max(0.2 * s - outOfMoney, 0.1 * k);
  return Number.isFinite(unitMargin) ? unitMargin * m : 0;
}

interface OptionBucketItem {
  strike: number;
  dteKey: number;
  contractSize: number;
  remainingQty: number;
  nakedUnitMargin: number;
}

/**
 * Compute official TSE Initial & Maintenance Margin with Covered Call and Vertical Spread matching.
 */
export function computeStrategyMargin(
  legs: readonly StrategyLeg[],
  spot: number,
  options: StrategyCalculationOptions = {}
): StrategyMarginResult {
  const includeFees = Boolean(options.includeFees);
  const fees = options.fees ?? DEFAULT_FEES;
  const totalEntryFee = includeFees ? computeStrategyEntryFee(legs, fees) : 0;

  let stockBuyCost = 0;
  let netPremium = 0;
  let availableStockShares = 0;
  let hasShortOption = false;

  const shortCalls: OptionBucketItem[] = [];
  const longCalls: OptionBucketItem[] = [];
  const shortPuts: OptionBucketItem[] = [];
  const longPuts: OptionBucketItem[] = [];

  for (const leg of legs) {
    const qty = sanitizePositive(leg.quantity, 0);
    if (qty <= 0) continue;
    const price = Math.max(0, Number.isFinite(leg.premium) ? leg.premium : 0);

    if (leg.instrumentType === "stock") {
      const shares = qty * Math.max(1, sanitizePositive(leg.contractSize, 1));
      if (leg.side === "long") {
        stockBuyCost += price * shares;
        availableStockShares += shares;
      } else {
        stockBuyCost -= price * shares;
      }
      continue;
    }

    const cSize = Math.max(1, sanitizePositive(leg.contractSize, 1000));
    const dteKey = Math.max(0, Math.round(Number.isFinite(leg.dte) ? leg.dte : 0));
    const strike = Math.max(0, Number.isFinite(leg.strike) ? leg.strike : 0);

    if (leg.side === "short") {
      hasShortOption = true;
      netPremium += price * cSize * qty;
      const item: OptionBucketItem = {
        strike,
        dteKey,
        contractSize: cSize,
        remainingQty: qty,
        nakedUnitMargin: computeSingleContractNakedMargin(leg.instrumentType, spot, strike, cSize),
      };
      if (leg.instrumentType === "call") shortCalls.push(item);
      else shortPuts.push(item);
    } else {
      netPremium -= price * cSize * qty;
      const item: OptionBucketItem = {
        strike,
        dteKey,
        contractSize: cSize,
        remainingQty: qty,
        nakedUnitMargin: 0,
      };
      if (leg.instrumentType === "call") longCalls.push(item);
      else longPuts.push(item);
    }
  }

  let coveredCallQty = 0;
  let zeroMarginSpreadQty = 0;
  let cappedSpreadQty = 0;
  let initialMargin = 0;

  // 1) Covered Call matching: long stock shares cover short calls 1:M
  if (availableStockShares > 0 && shortCalls.length > 0) {
    shortCalls.sort((a, b) => b.nakedUnitMargin - a.nakedUnitMargin);
    for (const sc of shortCalls) {
      if (sc.remainingQty <= 0 || availableStockShares < sc.contractSize) continue;
      const maxCoverable = Math.floor(availableStockShares / sc.contractSize);
      const matched = Math.min(sc.remainingQty, maxCoverable);
      if (matched > 0) {
        sc.remainingQty -= matched;
        availableStockShares -= matched * sc.contractSize;
        coveredCallQty += matched;
      }
    }
  }

  // 2) Same-type & same-DTE Vertical Spread matching for Calls
  const callDtes = Array.from(new Set(shortCalls.map((s) => s.dteKey)));
  for (const dteKey of callDtes) {
    const shorts = shortCalls
      .filter((s) => s.dteKey === dteKey && s.remainingQty > 0)
      .sort((a, b) => b.strike - a.strike);
    const longs = longCalls
      .filter((l) => l.dteKey === dteKey && l.remainingQty > 0)
      .sort((a, b) => a.strike - b.strike);

    // 2a) Bull Call Spread: Long K1 <= Short K2 -> 0 additional margin
    for (const sc of shorts) {
      for (const lc of longs) {
        if (sc.remainingQty <= 0) break;
        if (lc.remainingQty <= 0 || lc.strike > sc.strike) continue;
        const matched = Math.min(sc.remainingQty, lc.remainingQty);
        sc.remainingQty -= matched;
        lc.remainingQty -= matched;
        zeroMarginSpreadQty += matched;
      }
    }

    // 2b) Bear Call Spread: Short K1 < Long K2 -> min(nakedMargin, (K2 - K1) * M)
    for (const sc of shorts) {
      for (const lc of longs) {
        if (sc.remainingQty <= 0) break;
        if (lc.remainingQty <= 0 || lc.strike <= sc.strike) continue;
        const matched = Math.min(sc.remainingQty, lc.remainingQty);
        const capUnit = Math.max(0, lc.strike - sc.strike) * sc.contractSize;
        initialMargin += Math.min(sc.nakedUnitMargin, capUnit) * matched;
        sc.remainingQty -= matched;
        lc.remainingQty -= matched;
        cappedSpreadQty += matched;
      }
    }
  }

  // 3) Same-type & same-DTE Vertical Spread matching for Puts
  const putDtes = Array.from(new Set(shortPuts.map((s) => s.dteKey)));
  for (const dteKey of putDtes) {
    const shorts = shortPuts
      .filter((s) => s.dteKey === dteKey && s.remainingQty > 0)
      .sort((a, b) => a.strike - b.strike);
    const longs = longPuts
      .filter((l) => l.dteKey === dteKey && l.remainingQty > 0)
      .sort((a, b) => b.strike - a.strike);

    // 3a) Bear Put Spread: Long K2 >= Short K1 -> 0 additional margin
    for (const sp of shorts) {
      for (const lp of longs) {
        if (sp.remainingQty <= 0) break;
        if (lp.remainingQty <= 0 || lp.strike < sp.strike) continue;
        const matched = Math.min(sp.remainingQty, lp.remainingQty);
        sp.remainingQty -= matched;
        lp.remainingQty -= matched;
        zeroMarginSpreadQty += matched;
      }
    }

    // 3b) Bull Put Spread: Short K2 > Long K1 -> min(nakedMargin, (K2 - K1) * M)
    for (const sp of shorts) {
      for (const lp of longs) {
        if (sp.remainingQty <= 0) break;
        if (lp.remainingQty <= 0 || lp.strike >= sp.strike) continue;
        const matched = Math.min(sp.remainingQty, lp.remainingQty);
        const capUnit = Math.max(0, sp.strike - lp.strike) * sp.contractSize;
        initialMargin += Math.min(sp.nakedUnitMargin, capUnit) * matched;
        sp.remainingQty -= matched;
        lp.remainingQty -= matched;
        cappedSpreadQty += matched;
      }
    }
  }

  // 4) Uncovered short options
  let uncoveredShortContracts = 0;
  for (const sc of shortCalls) {
    if (sc.remainingQty > 0) {
      uncoveredShortContracts += sc.remainingQty;
      initialMargin += sc.nakedUnitMargin * sc.remainingQty;
    }
  }
  for (const sp of shortPuts) {
    if (sp.remainingQty > 0) {
      uncoveredShortContracts += sp.remainingQty;
      initialMargin += sp.nakedUnitMargin * sp.remainingQty;
    }
  }

  initialMargin = Math.max(0, Math.round(initialMargin));
  const maintenanceMargin = Math.max(0, Math.round(initialMargin * 0.7));

  let coveredStatus = "بدون نیاز به وجه تضمین (موقعیت خرید)";
  if (hasShortOption) {
    if (uncoveredShortContracts === 0 && cappedSpreadQty === 0) {
      if (coveredCallQty > 0 && zeroMarginSpreadQty === 0) {
        coveredStatus = "پوشش کامل با سهم پایه";
      } else if (zeroMarginSpreadQty > 0 && coveredCallQty === 0) {
        coveredStatus = "اسپرد پوشش‌دار (بدون وجه تضمین)";
      } else {
        coveredStatus = "پوشش کامل با سهم و اسپرد";
      }
    } else if (uncoveredShortContracts === 0 && cappedSpreadQty > 0) {
      coveredStatus = "اسپرد با سقف تضمین محدود";
    } else if (coveredCallQty > 0 || zeroMarginSpreadQty > 0 || cappedSpreadQty > 0) {
      coveredStatus = "پوشش جزئی + تضمین نقدی";
    } else {
      coveredStatus = "نیازمند وجه تضمین نقدی";
    }
  }

  const netOptionDebit = Math.max(0, -netPremium);
  const totalRequiredCapital = Math.max(
    0,
    stockBuyCost + netOptionDebit + initialMargin + totalEntryFee
  );

  return {
    initialMargin,
    maintenanceMargin,
    coveredStatus,
    totalRequiredCapital,
    totalEntryFee,
    stockBuyCost,
    netOptionDebit,
    hasShortOption,
    uncoveredShortContracts,
  };
}

/**
 * Evaluate exact PnL (Rials) of a single strategy leg at expiration.
 */
export function evaluateLegExpiryPnl(leg: StrategyLeg, spotAtExpiry: number): number {
  if (!Number.isFinite(spotAtExpiry) || spotAtExpiry < 0) return 0;
  const mult = getEffectiveMultiplier(leg);
  if (mult <= 0) return 0;

  const sign = leg.side === "long" ? 1 : -1;
  const entry = Math.max(0, Number.isFinite(leg.premium) ? leg.premium : 0);

  const raw = sign * (spotAtExpiry - entry) * mult;
  if (leg.instrumentType === "stock") {
    return raw === 0 ? 0 : raw;
  }

  const strike = Math.max(0, Number.isFinite(leg.strike) ? leg.strike : 0);
  const intrinsic =
    leg.instrumentType === "call"
      ? Math.max(0, spotAtExpiry - strike)
      : Math.max(0, strike - spotAtExpiry);

  const pnl = sign * (intrinsic - entry) * mult;
  return pnl === 0 ? 0 : pnl;
}

/**
 * Evaluate single leg PnL (Rials) at a pre-expiry scenario (T + daysElapsed)
 * using Black-Scholes fair value and shifted implied volatility.
 */
export function evaluateLegScenarioPnl(
  leg: StrategyLeg,
  spotAtScenario: number,
  daysElapsed: number,
  ivShiftDecimal = 0,
  riskFreeRate = DEFAULT_RISK_FREE_RATE
): number {
  if (!Number.isFinite(spotAtScenario) || spotAtScenario < 0) return 0;
  const mult = getEffectiveMultiplier(leg);
  if (mult <= 0) return 0;

  const sign = leg.side === "long" ? 1 : -1;
  const entry = Math.max(0, Number.isFinite(leg.premium) ? leg.premium : 0);

  const raw = sign * (spotAtScenario - entry) * mult;
  if (leg.instrumentType === "stock") {
    return raw === 0 ? 0 : raw;
  }

  const strike = Math.max(0, Number.isFinite(leg.strike) ? leg.strike : 0);
  const remainingDte = Math.max(0, (Number.isFinite(leg.dte) ? leg.dte : 0) - Math.max(0, daysElapsed));

  if (remainingDte <= 0 || spotAtScenario <= 0 || strike <= 0) {
    return evaluateLegExpiryPnl(leg, spotAtScenario);
  }

  const baseIv = sanitizePositive(leg.iv, DEFAULT_HIST_VOLATILITY);
  const sigma = Math.min(
    5.0,
    Math.max(0.01, baseIv + (Number.isFinite(ivShiftDecimal) ? ivShiftDecimal : 0))
  );
  const r = Number.isFinite(riskFreeRate) && riskFreeRate >= 0 ? riskFreeRate : DEFAULT_RISK_FREE_RATE;

  const bs = blackScholes(spotAtScenario, strike, remainingDte / 365, r, sigma, leg.instrumentType);
  if (!bs || !Number.isFinite(bs.price)) {
    return evaluateLegExpiryPnl(leg, spotAtScenario);
  }

  const pnl = sign * (bs.price - entry) * mult;
  return pnl === 0 ? 0 : pnl;
}

export function evaluateStrategyExpiryPnl(legs: StrategyLeg[], spotAtExpiry: number): number {
  let total = 0;
  for (const leg of legs) {
    total += evaluateLegExpiryPnl(leg, spotAtExpiry);
  }
  return Number.isFinite(total) ? total : 0;
}

export function evaluateStrategyScenarioPnl(
  legs: StrategyLeg[],
  spotAtScenario: number,
  daysElapsed: number,
  ivShiftDecimal = 0,
  riskFreeRate = DEFAULT_RISK_FREE_RATE
): number {
  let total = 0;
  for (const leg of legs) {
    total += evaluateLegScenarioPnl(leg, spotAtScenario, daysElapsed, ivShiftDecimal, riskFreeRate);
  }
  return Number.isFinite(total) ? total : 0;
}

function getNetSlopeAboveMaxStrike(legs: StrategyLeg[]): number {
  let slope = 0;
  for (const leg of legs) {
    const mult = getEffectiveMultiplier(leg);
    if (mult <= 0) continue;
    const sign = leg.side === "long" ? 1 : -1;
    if (leg.instrumentType === "stock" || leg.instrumentType === "call") {
      slope += sign * mult;
    }
  }
  return slope;
}

function collectCriticalPrices(legs: StrategyLeg[], maxStrikeExtra = 0): number[] {
  const set = new Set<number>([0]);
  let maxK = 0;
  for (const leg of legs) {
    if (leg.instrumentType !== "stock" && Number.isFinite(leg.strike) && leg.strike > 0) {
      set.add(leg.strike);
      if (leg.strike > maxK) maxK = leg.strike;
    }
    if (leg.instrumentType === "stock" && Number.isFinite(leg.premium) && leg.premium > 0) {
      if (leg.premium > maxK) maxK = leg.premium;
    }
  }
  if (maxStrikeExtra > 0 && maxStrikeExtra > maxK) {
    maxK = maxStrikeExtra;
  }
  if (maxK > 0) {
    set.add(maxK * 2);
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Exact piecewise-linear break-even root finder over critical payoff segments (net of entry fees).
 */
export function computeBreakEvens(
  legs: StrategyLeg[],
  currentSpot: number,
  entryFee = 0
): BreakEvenPoint[] {
  if (legs.length === 0) return [];
  const feeOffset = Number.isFinite(entryFee) && entryFee > 0 ? entryFee : 0;
  const criticals = collectCriticalPrices(legs, currentSpot);
  const netSlopeInf = getNetSlopeAboveMaxStrike(legs);
  const roots: number[] = [];

  for (let i = 0; i < criticals.length - 1; i += 1) {
    const x1 = criticals[i];
    const x2 = criticals[i + 1];
    const y1 = evaluateStrategyExpiryPnl(legs, x1) - feeOffset;
    const y2 = evaluateStrategyExpiryPnl(legs, x2) - feeOffset;

    if (Math.abs(y1) < 1e-4) {
      roots.push(x1);
      continue;
    }
    if ((y1 < 0 && y2 > 0) || (y1 > 0 && y2 < 0)) {
      const t = -y1 / (y2 - y1);
      roots.push(x1 + t * (x2 - x1));
    }
  }

  const lastX = criticals[criticals.length - 1];
  const lastY = evaluateStrategyExpiryPnl(legs, lastX) - feeOffset;
  if (Math.abs(lastY) < 1e-4) {
    roots.push(lastX);
  } else if (Math.abs(netSlopeInf) > 1e-6) {
    const candidate = lastX - lastY / netSlopeInf;
    if (candidate > lastX && Number.isFinite(candidate)) {
      roots.push(candidate);
    }
  }

  const sorted = roots.filter((r) => Number.isFinite(r) && r > 0).sort((a, b) => a - b);
  const unique: number[] = [];
  for (const r of sorted) {
    if (unique.length === 0 || Math.abs(r - unique[unique.length - 1]) > 0.5) {
      unique.push(r);
    }
  }

  return unique.map((price) => ({
    price,
    pctFromSpot: currentSpot > 0 ? ((price - currentSpot) / currentSpot) * 100 : null,
  }));
}

/**
 * Compute analytic max profit/loss, break-evens, TSE margin, entry fees, capital basis, and scenario PnL.
 */
export function computePayoffSummary(
  legs: StrategyLeg[],
  currentSpot: number,
  scenarioSpot: number,
  daysElapsed: number,
  ivShiftDecimal = 0,
  riskFreeRate = DEFAULT_RISK_FREE_RATE,
  options: StrategyCalculationOptions = {}
): PayoffSummary {
  const margin = computeStrategyMargin(legs, currentSpot, options);
  const totalEntryFee = margin.totalEntryFee;

  if (legs.length === 0) {
    return {
      maxProfit: 0,
      isUnlimitedProfit: false,
      maxLoss: 0,
      isUnlimitedLoss: false,
      breakEvens: [],
      netPremium: 0,
      hasShortOption: false,
      totalEntryFee: 0,
      totalRequiredCapital: 0,
      margin,
      capitalBasis: null,
      scenarioExpiryPnl: 0,
      scenarioT0Pnl: 0,
      scenarioReturnPct: null,
      monthlyReturnPct: null,
      expiryReturnPct: null,
    };
  }

  const criticals = collectCriticalPrices(legs, currentSpot);
  const pnls = criticals.map((p) => evaluateStrategyExpiryPnl(legs, p) - totalEntryFee);
  const netSlopeInf = getNetSlopeAboveMaxStrike(legs);

  const isUnlimitedProfit = netSlopeInf > 1e-6;
  const isUnlimitedLoss = netSlopeInf < -1e-6;
  const maxFiniteProfit = Math.max(...pnls);
  const minFiniteLoss = Math.min(...pnls);

  const maxProfit = isUnlimitedProfit
    ? null
    : Number.isFinite(maxFiniteProfit)
    ? maxFiniteProfit
    : null;
  const maxLoss = isUnlimitedLoss
    ? null
    : Number.isFinite(minFiniteLoss)
    ? minFiniteLoss
    : null;

  let netPremium = 0;
  let hasShortOption = false;
  let maxDte = 0;

  for (const leg of legs) {
    const mult = getEffectiveMultiplier(leg);
    if (mult <= 0) continue;
    const price = Math.max(0, Number.isFinite(leg.premium) ? leg.premium : 0);
    if (leg.instrumentType !== "stock") {
      if (leg.side === "short") hasShortOption = true;
      netPremium += (leg.side === "short" ? 1 : -1) * price * mult;
      if (Number.isFinite(leg.dte) && leg.dte > maxDte) {
        maxDte = leg.dte;
      }
    }
  }

  const capitalBasis = margin.totalRequiredCapital > 1 ? margin.totalRequiredCapital : null;

  const scenarioExpiryPnl = evaluateStrategyExpiryPnl(legs, scenarioSpot) - totalEntryFee;
  const scenarioT0Pnl =
    evaluateStrategyScenarioPnl(legs, scenarioSpot, daysElapsed, ivShiftDecimal, riskFreeRate) -
    totalEntryFee;

  const scenarioReturnPct =
    capitalBasis && capitalBasis > 1 ? (scenarioT0Pnl / capitalBasis) * 100 : null;
  const expiryReturnPct =
    capitalBasis && capitalBasis > 1 ? (scenarioExpiryPnl / capitalBasis) * 100 : null;
  const remainingDte = Math.max(1, maxDte > 0 ? maxDte : 30);
  const monthlyReturnPct =
    expiryReturnPct !== null && Number.isFinite(expiryReturnPct)
      ? expiryReturnPct * (30 / remainingDte)
      : null;

  return {
    maxProfit,
    isUnlimitedProfit,
    maxLoss,
    isUnlimitedLoss,
    breakEvens: computeBreakEvens(legs, currentSpot, totalEntryFee),
    netPremium,
    hasShortOption,
    totalEntryFee,
    totalRequiredCapital: margin.totalRequiredCapital,
    margin,
    capitalBasis,
    scenarioExpiryPnl,
    scenarioT0Pnl,
    scenarioReturnPct,
    monthlyReturnPct,
    expiryReturnPct,
  };
}

function buildStrategyPriceGrid(
  legs: readonly StrategyLeg[],
  currentSpot: number,
  steps = 120
): number[] {
  const strikes = legs
    .filter((l) => l.instrumentType !== "stock" && l.strike > 0)
    .map((l) => l.strike);

  const anchor = currentSpot > 0 ? currentSpot : strikes[0] || 1000;
  let minP = anchor * 0.65;
  let maxP = anchor * 1.35;

  for (const k of strikes) {
    if (k * 0.85 < minP) minP = k * 0.85;
    if (k * 1.15 > maxP) maxP = k * 1.15;
  }
  minP = Math.max(1, Math.floor(minP));
  maxP = Math.max(minP + 10, Math.ceil(maxP));

  const grid = new Set<number>();
  const count = Math.max(40, steps);
  for (let i = 0; i <= count; i += 1) {
    grid.add(minP + ((maxP - minP) * i) / count);
  }
  for (const k of strikes) {
    if (k >= minP && k <= maxP) grid.add(k);
  }
  if (currentSpot >= minP && currentSpot <= maxP) {
    grid.add(currentSpot);
  }

  return Array.from(grid).sort((a, b) => a - b);
}

/**
 * Generate smooth ordered (price, expiryPnl, scenarioPnl) samples across ~±35% around spot/strikes.
 */
export function generatePayoffCurve(
  legs: StrategyLeg[],
  currentSpot: number,
  daysElapsed: number,
  ivShiftDecimal = 0,
  riskFreeRate = DEFAULT_RISK_FREE_RATE,
  steps = 120,
  options: StrategyCalculationOptions = {}
): PayoffPoint[] {
  const entryFee = options.includeFees
    ? computeStrategyEntryFee(legs, options.fees ?? DEFAULT_FEES)
    : 0;
  const orderedPrices = buildStrategyPriceGrid(legs, currentSpot, steps);
  return orderedPrices.map((price) => ({
    price,
    expiryPnl: evaluateStrategyExpiryPnl(legs, price) - entryFee,
    scenarioPnl:
      evaluateStrategyScenarioPnl(legs, price, daysElapsed, ivShiftDecimal, riskFreeRate) - entryFee,
  }));
}

/**
 * Compute aggregate strategy Greeks (Δ, Γ in 1,000-share contract equivalents; Θ in Rials/day; ν in Rials/+1% IV).
 */
export function computeStrategyGreeks(
  legs: readonly StrategyLeg[],
  spot: number,
  daysElapsed: number,
  ivShiftDecimal = 0,
  riskFreeRate = DEFAULT_RISK_FREE_RATE
): StrategyGreeksPoint {
  const safeSpot = Number.isFinite(spot) && spot > 0 ? spot : 0;
  const elapsed = Math.max(0, Number.isFinite(daysElapsed) ? daysElapsed : 0);
  const shift = Number.isFinite(ivShiftDecimal) ? ivShiftDecimal : 0;
  const r = Number.isFinite(riskFreeRate) && riskFreeRate >= 0 ? riskFreeRate : DEFAULT_RISK_FREE_RATE;

  let netDelta = 0;
  let netGamma = 0;
  let netThetaPerDay = 0;
  let netVegaPer1Pct = 0;

  for (const leg of legs) {
    const qty = sanitizePositive(leg.quantity, 0);
    if (qty <= 0) continue;
    const sign = leg.side === "long" ? 1 : -1;

    if (leg.instrumentType === "stock") {
      const shares = qty * Math.max(1, sanitizePositive(leg.contractSize, 1));
      netDelta += sign * (shares / 1000);
      continue;
    }

    const cSize = Math.max(1, sanitizePositive(leg.contractSize, 1000));
    const scaleToStdContract = (cSize / 1000) * qty;
    const dollarScale = cSize * qty;
    const strike = Math.max(0, Number.isFinite(leg.strike) ? leg.strike : 0);
    const remainingDte = Math.max(0, (Number.isFinite(leg.dte) ? leg.dte : 0) - elapsed);

    if (remainingDte <= 0 || safeSpot <= 0 || strike <= 0) {
      if (safeSpot > 0 && strike > 0) {
        const expDelta =
          leg.instrumentType === "call"
            ? safeSpot > strike
              ? 1
              : safeSpot < strike
              ? 0
              : 0.5
            : safeSpot < strike
            ? -1
            : safeSpot > strike
            ? 0
            : -0.5;
        netDelta += sign * expDelta * scaleToStdContract;
      }
      continue;
    }

    const baseIv = sanitizePositive(leg.iv, DEFAULT_HIST_VOLATILITY);
    const sigma = Math.min(5.0, Math.max(0.01, baseIv + shift));
    const bs = blackScholes(safeSpot, strike, remainingDte / 365, r, sigma, leg.instrumentType);
    if (!bs) continue;

    netDelta += sign * bs.delta * scaleToStdContract;
    netGamma += sign * bs.gamma * scaleToStdContract;
    netThetaPerDay += sign * bs.thetaPerDay * dollarScale;
    netVegaPer1Pct += sign * bs.vegaPer1Pct * dollarScale;
  }

  return {
    price: safeSpot,
    netDelta: Number.isFinite(netDelta) ? netDelta : 0,
    netGamma: Number.isFinite(netGamma) ? netGamma : 0,
    netThetaPerDay: Number.isFinite(netThetaPerDay) ? netThetaPerDay : 0,
    netVegaPer1Pct: Number.isFinite(netVegaPer1Pct) ? netVegaPer1Pct : 0,
  };
}

/**
 * Precompute net strategy Greeks across ±35% around spot/strikes for instant SVG charting.
 */
export function generateGreeksCurve(
  legs: readonly StrategyLeg[],
  currentSpot: number,
  daysElapsed: number,
  ivShiftDecimal = 0,
  riskFreeRate = DEFAULT_RISK_FREE_RATE,
  steps = 120
): StrategyGreeksPoint[] {
  const orderedPrices = buildStrategyPriceGrid(legs, currentSpot, steps);
  return orderedPrices.map((price) =>
    computeStrategyGreeks(legs, price, daysElapsed, ivShiftDecimal, riskFreeRate)
  );
}
