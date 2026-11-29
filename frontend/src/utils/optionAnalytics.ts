export type OptionSide = "call" | "put";
export type MoneynessStatus = "ITM" | "ATM" | "OTM";
export type OptionPriceBasis = "last" | "ask";
export type LiquidityStatus =
  | "tight"
  | "moderate"
  | "wide"
  | "no_ask"
  | "no_bid"
  | "no_quotes";

export interface OptionAnalyticsSettings {
  priceBasis: OptionPriceBasis;
  riskFreeRatePct: number; // 0..60 (percentage, e.g. 30 => 0.30)
}

export interface OptionAnalyticsInput {
  spot: number;
  strike: number;
  optionPrice: number;
  dte: number;
  type: OptionSide;
  riskFreeRate?: number; // decimal, default 0.30
  bestBid?: number;
  bestAsk?: number;
  histVolatility?: number; // decimal, default 0.45
}

export interface OptionAnalyticsResult {
  breakEven: number | null;
  breakEvenPct: number | null;
  spreadPct: number | null;
  liquidityStatus: LiquidityStatus;
  bsPrice: number | null;
  bsDiffPct: number | null;
  impliedVolatility: number | null; // decimal (e.g. 0.54)
  delta: number | null;
  thetaPerDay: number | null; // Rials per calendar day
  effectiveLeverage: number | null;
  moneyness: MoneynessStatus | null;
  usedVolatility: number;
  greeksVolatility: number | null;
  greeksVolSource: "iv" | "hv" | null;
  usedRiskFreeRate: number;
  usedOptionPrice: number;
}

export interface HistoricalVolatilityResult {
  hv: number;
  sampleDays: number;
  isFallback: boolean;
}

export interface BlackScholesOutput {
  price: number;
  delta: number;
  gamma: number;
  thetaPerDay: number;
  vega: number;
  vegaPer1Pct: number;
}

export const DEFAULT_RISK_FREE_RATE = 0.3;
export const DEFAULT_HIST_VOLATILITY = 0.45;
export const ANALYTICS_SETTINGS_STORAGE_KEY = "tsetmc_option_analytics_settings_v1";
export const DEFAULT_ANALYTICS_SETTINGS: OptionAnalyticsSettings = {
  priceBasis: "last",
  riskFreeRatePct: 30,
};

const SQRT_2PI = Math.sqrt(2 * Math.PI);
const IV_MIN = 0.01;
const IV_MAX = 5.0;
const IV_TOL = 1e-5;
const IV_MAX_ITER = 60;

export function clampRiskFreeRatePct(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_ANALYTICS_SETTINGS.riskFreeRatePct;
  return Math.min(60, Math.max(0, Math.round(val * 10) / 10));
}

export function loadAnalyticsSettings(): OptionAnalyticsSettings {
  if (typeof window === "undefined") {
    return { ...DEFAULT_ANALYTICS_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(ANALYTICS_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ANALYTICS_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<OptionAnalyticsSettings>;
    const priceBasis: OptionPriceBasis = parsed.priceBasis === "ask" ? "ask" : "last";
    const riskFreeRatePct = clampRiskFreeRatePct(
      typeof parsed.riskFreeRatePct === "number"
        ? parsed.riskFreeRatePct
        : DEFAULT_ANALYTICS_SETTINGS.riskFreeRatePct
    );
    return { priceBasis, riskFreeRatePct };
  } catch {
    return { ...DEFAULT_ANALYTICS_SETTINGS };
  }
}

export function saveAnalyticsSettings(settings: OptionAnalyticsSettings): void {
  if (typeof window === "undefined") return;
  try {
    const safe: OptionAnalyticsSettings = {
      priceBasis: settings.priceBasis === "ask" ? "ask" : "last",
      riskFreeRatePct: clampRiskFreeRatePct(settings.riskFreeRatePct),
    };
    window.localStorage.setItem(ANALYTICS_SETTINGS_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

/**
 * Resolve option valuation price according to user preference ("last" vs "ask"),
 * falling back cleanly to last_price or closing_price when ask is absent.
 */
export function resolveOptionPrice(
  lastPrice: number | null | undefined,
  bestAsk: number | null | undefined,
  basis: OptionPriceBasis,
  fallbackClose?: number | null
): { price: number; usedBasis: OptionPriceBasis } {
  const ask = typeof bestAsk === "number" && Number.isFinite(bestAsk) && bestAsk > 0 ? bestAsk : 0;
  const last =
    typeof lastPrice === "number" && Number.isFinite(lastPrice) && lastPrice > 0
      ? lastPrice
      : 0;
  const close =
    typeof fallbackClose === "number" && Number.isFinite(fallbackClose) && fallbackClose > 0
      ? fallbackClose
      : 0;

  if (basis === "ask" && ask > 0) {
    return { price: ask, usedBasis: "ask" };
  }
  if (last > 0) {
    return { price: last, usedBasis: "last" };
  }
  if (close > 0) {
    return { price: close, usedBasis: "last" };
  }
  if (ask > 0) {
    return { price: ask, usedBasis: "ask" };
  }
  return { price: 0, usedBasis: "last" };
}

/**
 * Standard normal probability density function N'(x).
 */
export function normPdf(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

/**
 * Standard normal cumulative distribution function N(x) using Abramowitz & Stegun 26.2.17.
 */
export function normCdf(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x >= 10) return 1;
  if (x <= -10) return 0;

  const isNeg = x < 0;
  const ax = isNeg ? -x : x;
  const p = 0.2316419;
  const b1 = 0.31938153;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;

  const t = 1 / (1 + p * ax);
  const poly = ((((b5 * t + b4) * t + b3) * t + b2) * t + b1) * t;
  const cdfPos = 1 - normPdf(ax) * poly;
  return isNeg ? 1 - cdfPos : cdfPos;
}

/**
 * Classify option moneyness using a ±2% ATM band around spot.
 */
export function computeMoneyness(
  spot: number,
  strike: number,
  type: OptionSide
): MoneynessStatus | null {
  if (!Number.isFinite(spot) || !Number.isFinite(strike) || spot <= 0 || strike <= 0) {
    return null;
  }
  if (Math.abs(spot - strike) / spot <= 0.02) {
    return "ATM";
  }
  if (type === "call") {
    return spot > strike ? "ITM" : "OTM";
  }
  return spot < strike ? "ITM" : "OTM";
}

/**
 * Compute annualized historical volatility from ordered daily close prices (std(log returns) * sqrt(250)).
 * Falls back to 0.45 when sample size is insufficient (< 10 daily returns) or degenerate.
 */
export function computeHistoricalVolatility(dailyCloses: number[]): HistoricalVolatilityResult {
  const validCloses = dailyCloses.filter((p) => Number.isFinite(p) && p > 0);
  if (validCloses.length < 11) {
    return {
      hv: DEFAULT_HIST_VOLATILITY,
      sampleDays: Math.max(0, validCloses.length - 1),
      isFallback: true,
    };
  }

  const returns: number[] = [];
  for (let i = 1; i < validCloses.length; i += 1) {
    const r = Math.log(validCloses[i] / validCloses[i - 1]);
    if (Number.isFinite(r)) {
      returns.push(r);
    }
  }

  if (returns.length < 10) {
    return {
      hv: DEFAULT_HIST_VOLATILITY,
      sampleDays: returns.length,
      isFallback: true,
    };
  }

  const mean = returns.reduce((acc, v) => acc + v, 0) / returns.length;
  let varianceSum = 0;
  for (const r of returns) {
    const d = r - mean;
    varianceSum += d * d;
  }
  const stdDaily = Math.sqrt(varianceSum / (returns.length - 1));
  const annualized = stdDaily * Math.sqrt(250);

  if (!Number.isFinite(annualized) || annualized <= 0.01) {
    return {
      hv: DEFAULT_HIST_VOLATILITY,
      sampleDays: returns.length,
      isFallback: true,
    };
  }

  return {
    hv: Math.min(3.0, Math.max(0.05, annualized)),
    sampleDays: returns.length,
    isFallback: false,
  };
}

/**
 * Black-Scholes European option price and Greeks.
 * thetaPerDay is returned in Rials per calendar day (annual theta / 365).
 */
export function blackScholes(
  spot: number,
  strike: number,
  timeYears: number,
  riskFreeRate: number,
  volatility: number,
  type: OptionSide
): BlackScholesOutput | null {
  if (
    !Number.isFinite(spot) ||
    !Number.isFinite(strike) ||
    !Number.isFinite(timeYears) ||
    !Number.isFinite(riskFreeRate) ||
    !Number.isFinite(volatility) ||
    spot <= 0 ||
    strike <= 0 ||
    timeYears <= 0 ||
    volatility <= 0
  ) {
    return null;
  }

  const sqrtT = Math.sqrt(timeYears);
  const volSqrtT = volatility * sqrtT;
  if (!Number.isFinite(volSqrtT) || volSqrtT <= 0) return null;

  const d1 =
    (Math.log(spot / strike) + (riskFreeRate + 0.5 * volatility * volatility) * timeYears) /
    volSqrtT;
  const d2 = d1 - volSqrtT;
  const df = Math.exp(-riskFreeRate * timeYears);

  const nd1 = normCdf(d1);
  const nd2 = normCdf(d2);
  const pdfD1 = normPdf(d1);

  const gammaRaw = pdfD1 / (spot * volSqrtT);
  const gamma = Number.isFinite(gammaRaw) && gammaRaw >= 0 ? gammaRaw : 0;
  const vegaRaw = spot * pdfD1 * sqrtT;
  const vega = Number.isFinite(vegaRaw) && vegaRaw >= 0 ? vegaRaw : 0;
  const vegaPer1Pct = vega / 100;
  const timeDecayTerm = -(spot * pdfD1 * volatility) / (2 * sqrtT);

  if (type === "call") {
    const price = spot * nd1 - strike * df * nd2;
    const delta = nd1;
    const thetaAnnual = timeDecayTerm - riskFreeRate * strike * df * nd2;
    return {
      price: Math.max(0, price),
      delta,
      gamma,
      thetaPerDay: thetaAnnual / 365,
      vega,
      vegaPer1Pct,
    };
  }

  const nNegD1 = normCdf(-d1);
  const nNegD2 = normCdf(-d2);
  const price = strike * df * nNegD2 - spot * nNegD1;
  const delta = nd1 - 1;
  const thetaAnnual = timeDecayTerm + riskFreeRate * strike * df * nNegD2;
  return {
    price: Math.max(0, price),
    delta,
    gamma,
    thetaPerDay: thetaAnnual / 365,
    vega,
    vegaPer1Pct,
  };
}

/**
 * Invert Black-Scholes for implied volatility using bracketed Newton-Raphson
 * with bisection fallback across [0.01, 5.00].
 * Returns null if expired, zero/negative inputs, or arbitrage bounds are violated.
 */
export function solveImpliedVolatility(
  spot: number,
  strike: number,
  optionPrice: number,
  dte: number,
  riskFreeRate: number,
  type: OptionSide,
  initialGuess = 0.5
): number | null {
  if (
    !Number.isFinite(spot) ||
    !Number.isFinite(strike) ||
    !Number.isFinite(optionPrice) ||
    !Number.isFinite(dte) ||
    !Number.isFinite(riskFreeRate) ||
    spot <= 0 ||
    strike <= 0 ||
    optionPrice <= 0 ||
    dte <= 0
  ) {
    return null;
  }

  const timeYears = dte / 365;
  const df = Math.exp(-riskFreeRate * timeYears);
  const lowerBound =
    type === "call" ? Math.max(0, spot - strike * df) : Math.max(0, strike * df - spot);
  const upperBound = type === "call" ? spot : strike * df;

  if (optionPrice <= lowerBound + 1e-9 || optionPrice >= upperBound - 1e-9) {
    return null;
  }

  const lowModel = blackScholes(spot, strike, timeYears, riskFreeRate, IV_MIN, type);
  const highModel = blackScholes(spot, strike, timeYears, riskFreeRate, IV_MAX, type);
  if (!lowModel || !highModel) return null;

  if (optionPrice < lowModel.price - IV_TOL || optionPrice > highModel.price + IV_TOL) {
    return null;
  }
  if (Math.abs(optionPrice - lowModel.price) <= IV_TOL) return IV_MIN;
  if (Math.abs(optionPrice - highModel.price) <= IV_TOL) return IV_MAX;

  let lo = IV_MIN;
  let hi = IV_MAX;
  let sigma =
    Number.isFinite(initialGuess) && initialGuess > lo && initialGuess < hi
      ? initialGuess
      : 0.5;

  for (let i = 0; i < IV_MAX_ITER; i += 1) {
    const model = blackScholes(spot, strike, timeYears, riskFreeRate, sigma, type);
    if (!model || !Number.isFinite(model.price)) return null;

    const diff = model.price - optionPrice;
    if (Math.abs(diff) <= IV_TOL || hi - lo <= IV_TOL) {
      return Number.isFinite(sigma) ? sigma : null;
    }

    if (diff > 0) {
      hi = sigma;
    } else {
      lo = sigma;
    }

    let nextSigma = 0.5 * (lo + hi);
    if (Number.isFinite(model.vega) && model.vega > 1e-8) {
      const newtonCandidate = sigma - diff / model.vega;
      if (Number.isFinite(newtonCandidate) && newtonCandidate > lo && newtonCandidate < hi) {
        nextSigma = newtonCandidate;
      }
    }
    sigma = nextSigma;
  }

  return Number.isFinite(sigma) ? sigma : null;
}

export function computeSpreadMetrics(
  bestBid: number | null | undefined,
  bestAsk: number | null | undefined
): { spreadPct: number | null; liquidityStatus: LiquidityStatus } {
  const bid = typeof bestBid === "number" && Number.isFinite(bestBid) && bestBid > 0 ? bestBid : 0;
  const ask = typeof bestAsk === "number" && Number.isFinite(bestAsk) && bestAsk > 0 ? bestAsk : 0;

  if (bid > 0 && ask > 0) {
    const mid = (ask + bid) / 2;
    if (mid <= 0) {
      return { spreadPct: null, liquidityStatus: "no_quotes" };
    }
    const spreadPct = Math.max(0, ((ask - bid) / mid) * 100);
    const liquidityStatus: LiquidityStatus =
      spreadPct < 2 ? "tight" : spreadPct <= 5 ? "moderate" : "wide";
    return { spreadPct, liquidityStatus };
  }
  if (bid > 0 && ask <= 0) {
    return { spreadPct: null, liquidityStatus: "no_ask" };
  }
  if (ask > 0 && bid <= 0) {
    return { spreadPct: null, liquidityStatus: "no_bid" };
  }
  return { spreadPct: null, liquidityStatus: "no_quotes" };
}

/**
 * Compute all Priority-1 quantitative option analytics in one pure pass.
 */
export function computeOptionAnalytics(input: OptionAnalyticsInput): OptionAnalyticsResult {
  const spot = Number.isFinite(input.spot) && input.spot > 0 ? input.spot : 0;
  const strike = Number.isFinite(input.strike) && input.strike > 0 ? input.strike : 0;
  const optionPrice =
    Number.isFinite(input.optionPrice) && input.optionPrice > 0 ? input.optionPrice : 0;
  const dte = Number.isFinite(input.dte) ? input.dte : 0;
  const usedRiskFreeRate =
    typeof input.riskFreeRate === "number" && Number.isFinite(input.riskFreeRate) && input.riskFreeRate >= 0
      ? input.riskFreeRate
      : DEFAULT_RISK_FREE_RATE;
  const usedVolatility =
    typeof input.histVolatility === "number" &&
    Number.isFinite(input.histVolatility) &&
    input.histVolatility > 0.01
      ? input.histVolatility
      : DEFAULT_HIST_VOLATILITY;

  const moneyness = computeMoneyness(spot, strike, input.type);
  const { spreadPct, liquidityStatus } = computeSpreadMetrics(input.bestBid, input.bestAsk);

  let breakEven: number | null = null;
  let breakEvenPct: number | null = null;
  if (spot > 0 && strike > 0 && optionPrice > 0) {
    const be = input.type === "call" ? strike + optionPrice : strike - optionPrice;
    if (Number.isFinite(be)) {
      breakEven = be;
      const bePct = ((be - spot) / spot) * 100;
      breakEvenPct = Number.isFinite(bePct) ? bePct : null;
    }
  }

  let bsPrice: number | null = null;
  let bsDiffPct: number | null = null;
  let impliedVolatility: number | null = null;
  let delta: number | null = null;
  let thetaPerDay: number | null = null;
  let greeksVolatility: number | null = null;
  let greeksVolSource: "iv" | "hv" | null = null;

  if (spot > 0 && strike > 0 && dte > 0) {
    const timeYears = dte / 365;
    const bsBase = blackScholes(
      spot,
      strike,
      timeYears,
      usedRiskFreeRate,
      usedVolatility,
      input.type
    );
    if (bsBase && Number.isFinite(bsBase.price)) {
      bsPrice = bsBase.price;
      if (optionPrice > 0 && bsBase.price >= 0.5) {
        const diff = ((optionPrice - bsBase.price) / bsBase.price) * 100;
        bsDiffPct = Number.isFinite(diff) ? diff : null;
      }
    }

    if (optionPrice > 0) {
      impliedVolatility = solveImpliedVolatility(
        spot,
        strike,
        optionPrice,
        dte,
        usedRiskFreeRate,
        input.type,
        usedVolatility
      );
    }

    const greeksModel =
      impliedVolatility !== null
        ? blackScholes(spot, strike, timeYears, usedRiskFreeRate, impliedVolatility, input.type)
        : bsBase;

    if (greeksModel) {
      delta = Number.isFinite(greeksModel.delta) ? greeksModel.delta : null;
      thetaPerDay = Number.isFinite(greeksModel.thetaPerDay) ? greeksModel.thetaPerDay : null;
      greeksVolatility = impliedVolatility !== null ? impliedVolatility : usedVolatility;
      greeksVolSource = impliedVolatility !== null ? "iv" : "hv";
    }
  }

  let effectiveLeverage: number | null = null;
  if (spot > 0 && optionPrice > 0 && delta !== null) {
    const lev = (spot / optionPrice) * Math.abs(delta);
    effectiveLeverage = Number.isFinite(lev) ? lev : null;
  }

  return {
    breakEven,
    breakEvenPct,
    spreadPct,
    liquidityStatus,
    bsPrice,
    bsDiffPct,
    impliedVolatility,
    delta,
    thetaPerDay,
    effectiveLeverage,
    moneyness,
    usedVolatility,
    greeksVolatility,
    greeksVolSource,
    usedRiskFreeRate,
    usedOptionPrice: optionPrice,
  };
}

/**
 * Format Black-Scholes percentage difference cleanly, capping extreme >999% outliers
 * so deep OTM contracts never break table layout.
 */
export function formatBsDiffPct(bsDiffPct: number | null | undefined): string {
  if (bsDiffPct === null || bsDiffPct === undefined || !Number.isFinite(bsDiffPct)) {
    return "—";
  }
  if (bsDiffPct > 999) return "> +999%";
  if (bsDiffPct < -999) return "< -999%";
  if (Math.abs(bsDiffPct) < 0.05) return "0.0%";
  const sign = bsDiffPct > 0 ? "+" : "-";
  return `${sign}${Math.abs(bsDiffPct).toFixed(1)}%`;
}
