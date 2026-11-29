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

export interface PayoffPoint {
  price: number;
  expiryPnl: number;
  scenarioPnl: number;
}

export interface BreakEvenPoint {
  price: number;
  pctFromSpot: number | null;
}

export interface PayoffSummary {
  maxProfit: number | null;
  isUnlimitedProfit: boolean;
  maxLoss: number | null;
  isUnlimitedLoss: boolean;
  breakEvens: BreakEvenPoint[];
  netPremium: number; // >0 net credit received, <0 net debit paid (options only, in Rials)
  hasShortOption: boolean;
  capitalBasis: number | null; // Approximate capital/debit basis in Rials for % return display
  scenarioExpiryPnl: number;
  scenarioT0Pnl: number;
  scenarioReturnPct: number | null;
  monthlyReturnPct: number | null;
  expiryReturnPct: number | null;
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
  const sigma = Math.min(5.0, Math.max(0.01, baseIv + (Number.isFinite(ivShiftDecimal) ? ivShiftDecimal : 0)));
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
 * Exact piecewise-linear break-even root finder over critical payoff segments.
 */
export function computeBreakEvens(legs: StrategyLeg[], currentSpot: number): BreakEvenPoint[] {
  if (legs.length === 0) return [];
  const criticals = collectCriticalPrices(legs, currentSpot);
  const netSlopeInf = getNetSlopeAboveMaxStrike(legs);
  const roots: number[] = [];

  for (let i = 0; i < criticals.length - 1; i += 1) {
    const x1 = criticals[i];
    const x2 = criticals[i + 1];
    const y1 = evaluateStrategyExpiryPnl(legs, x1);
    const y2 = evaluateStrategyExpiryPnl(legs, x2);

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
  const lastY = evaluateStrategyExpiryPnl(legs, lastX);
  if (Math.abs(lastY) < 1e-4) {
    roots.push(lastX);
  } else if (Math.abs(netSlopeInf) > 1e-6) {
    const candidate = lastX - lastY / netSlopeInf;
    if (candidate > lastX && Number.isFinite(candidate)) {
      roots.push(candidate);
    }
  }

  // Deduplicate nearby roots and filter out non-positive spurious zero intercepts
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
 * Compute analytic max profit/loss, break-evens, net premium, capital basis, and scenario PnL.
 */
export function computePayoffSummary(
  legs: StrategyLeg[],
  currentSpot: number,
  scenarioSpot: number,
  daysElapsed: number,
  ivShiftDecimal = 0,
  riskFreeRate = DEFAULT_RISK_FREE_RATE
): PayoffSummary {
  if (legs.length === 0) {
    return {
      maxProfit: 0,
      isUnlimitedProfit: false,
      maxLoss: 0,
      isUnlimitedLoss: false,
      breakEvens: [],
      netPremium: 0,
      hasShortOption: false,
      capitalBasis: null,
      scenarioExpiryPnl: 0,
      scenarioT0Pnl: 0,
      scenarioReturnPct: null,
      monthlyReturnPct: null,
      expiryReturnPct: null,
    };
  }

  const criticals = collectCriticalPrices(legs, currentSpot);
  const pnls = criticals.map((p) => evaluateStrategyExpiryPnl(legs, p));
  const netSlopeInf = getNetSlopeAboveMaxStrike(legs);

  const isUnlimitedProfit = netSlopeInf > 1e-6;
  const isUnlimitedLoss = netSlopeInf < -1e-6;
  const maxFiniteProfit = Math.max(...pnls);
  const minFiniteLoss = Math.min(...pnls);

  const maxProfit = isUnlimitedProfit ? null : Number.isFinite(maxFiniteProfit) ? maxFiniteProfit : null;
  const maxLoss = isUnlimitedLoss ? null : Number.isFinite(minFiniteLoss) ? minFiniteLoss : null;

  let netPremium = 0;
  let stockOutlay = 0;
  let hasShortOption = false;
  let maxDte = 0;

  for (const leg of legs) {
    const mult = getEffectiveMultiplier(leg);
    if (mult <= 0) continue;
    const price = Math.max(0, Number.isFinite(leg.premium) ? leg.premium : 0);
    if (leg.instrumentType === "stock") {
      stockOutlay += (leg.side === "long" ? 1 : -1) * price * mult;
    } else {
      if (leg.side === "short") hasShortOption = true;
      // Long option pays cash (-), Short option receives premium (+)
      netPremium += (leg.side === "short" ? 1 : -1) * price * mult;
      if (Number.isFinite(leg.dte) && leg.dte > maxDte) {
        maxDte = leg.dte;
      }
    }
  }

  // Capital at risk / investment basis for percentage return computation
  let capitalBasis: number | null = null;
  if (maxLoss !== null && maxLoss < -1e-3 && !hasShortOption) {
    capitalBasis = Math.abs(maxLoss);
  } else if (stockOutlay - netPremium > 1e-3) {
    capitalBasis = stockOutlay - netPremium;
  } else if (netPremium < -1e-3) {
    capitalBasis = Math.abs(netPremium);
  } else if (maxLoss !== null && maxLoss < -1e-3) {
    capitalBasis = Math.abs(maxLoss);
  }

  const scenarioExpiryPnl = evaluateStrategyExpiryPnl(legs, scenarioSpot);
  const scenarioT0Pnl = evaluateStrategyScenarioPnl(
    legs,
    scenarioSpot,
    daysElapsed,
    ivShiftDecimal,
    riskFreeRate
  );

  const scenarioReturnPct =
    capitalBasis && capitalBasis > 1
      ? (scenarioT0Pnl / capitalBasis) * 100
      : null;
  const expiryReturnPct =
    capitalBasis && capitalBasis > 1
      ? (scenarioExpiryPnl / capitalBasis) * 100
      : null;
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
    breakEvens: computeBreakEvens(legs, currentSpot),
    netPremium,
    hasShortOption,
    capitalBasis,
    scenarioExpiryPnl,
    scenarioT0Pnl,
    scenarioReturnPct,
    monthlyReturnPct,
    expiryReturnPct,
  };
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
  steps = 120
): PayoffPoint[] {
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

  const orderedPrices = Array.from(grid).sort((a, b) => a - b);
  return orderedPrices.map((price) => ({
    price,
    expiryPnl: evaluateStrategyExpiryPnl(legs, price),
    scenarioPnl: evaluateStrategyScenarioPnl(legs, price, daysElapsed, ivShiftDecimal, riskFreeRate),
  }));
}
