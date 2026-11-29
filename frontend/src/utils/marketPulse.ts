import type { ScreenerContract } from "../types.ts";
import {
  computeOptionAnalytics,
  DEFAULT_HIST_VOLATILITY,
  DEFAULT_RISK_FREE_RATE,
  resolveOptionPrice,
} from "./optionAnalytics.ts";

export interface BreadthStats {
  total: number;
  positive: number;
  negative: number;
  unchanged: number;
  positivePct: number;
  negativePct: number;
  unchangedPct: number;
}

export interface HistogramBucket {
  id: string;
  label: string;
  shortLabel: string;
  tone: "bear" | "neutral" | "bull";
  count: number;
  pct: number;
}

export interface CallPutMarketSummary {
  callCount: number;
  putCount: number;
  callValue: number;
  putValue: number;
  totalValue: number;
  callVolume: number;
  putVolume: number;
  totalVolume: number;
  callOi: number;
  putOi: number;
  totalOi: number;
  pcrOi: number | null;
  pcrValue: number | null;
  weightedMarketIv: number | null;
  ivSampleCount: number;
}

export interface UnderlyingConcentrationItem {
  uaInsCode: string;
  uaSymbol: string;
  uaPrice: number;
  uaChangePct: number;
  contractsCount: number;
  activeCount: number;
  totalValue: number;
  callValue: number;
  putValue: number;
  totalVolume: number;
  totalOi: number;
  sharePct: number;
}

export interface PulseMoverItem {
  insCode: string;
  symbol: string;
  optionType: "call" | "put";
  uaInsCode: string;
  uaSymbol: string;
  lastPrice: number;
  changePct: number;
  value: number;
  volume: number;
  openInterest: number;
}

export interface MarketPulseReport {
  totalContracts: number;
  activeContractsCount: number;
  tradedContractsCount: number;
  underlyingsCount: number;
  optionBreadth: BreadthStats;
  underlyingBreadth: BreadthStats;
  histogram: HistogramBucket[];
  callPutSummary: CallPutMarketSummary;
  topUnderlyings: UnderlyingConcentrationItem[];
  topByValue: PulseMoverItem[];
  topGainers: PulseMoverItem[];
  topLosers: PulseMoverItem[];
}

export interface ComputeMarketPulseOptions {
  minMoverValue?: number;
  riskFreeRate?: number;
  histVolatility?: number;
  topUnderlyingsLimit?: number;
  topMoversLimit?: number;
}

const DEFAULT_MIN_MOVER_VALUE = 50_000_000;

const HISTOGRAM_DEFS: Array<{
  id: string;
  label: string;
  shortLabel: string;
  tone: "bear" | "neutral" | "bull";
  match: (pct: number) => boolean;
}> = [
  { id: "lt_neg20", label: "کمتر از -20%", shortLabel: "<-20%", tone: "bear", match: (p) => p < -20 },
  {
    id: "neg20_neg10",
    label: "-20% تا -10%",
    shortLabel: "-20..-10%",
    tone: "bear",
    match: (p) => p >= -20 && p < -10,
  },
  {
    id: "neg10_neg3",
    label: "-10% تا -3%",
    shortLabel: "-10..-3%",
    tone: "bear",
    match: (p) => p >= -10 && p < -3,
  },
  {
    id: "neg3_0",
    label: "-3% تا 0%",
    shortLabel: "-3..0%",
    tone: "bear",
    match: (p) => p >= -3 && p < -1e-6,
  },
  {
    id: "zero",
    label: "بدون تغییر (0%)",
    shortLabel: "0%",
    tone: "neutral",
    match: (p) => Math.abs(p) <= 1e-6,
  },
  {
    id: "0_pos3",
    label: "0% تا +3%",
    shortLabel: "0..+3%",
    tone: "bull",
    match: (p) => p > 1e-6 && p <= 3,
  },
  {
    id: "pos3_pos10",
    label: "+3% تا +10%",
    shortLabel: "+3..+10%",
    tone: "bull",
    match: (p) => p > 3 && p <= 10,
  },
  {
    id: "pos10_pos20",
    label: "+10% تا +20%",
    shortLabel: "+10..+20%",
    tone: "bull",
    match: (p) => p > 10 && p <= 20,
  },
  {
    id: "gt_pos20",
    label: "بیشتر از +20%",
    shortLabel: ">+20%",
    tone: "bull",
    match: (p) => p > 20,
  },
];

function safeNonNeg(val: number | null | undefined): number {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : 0;
}

function safeFinite(val: number | null | undefined, fallback = 0): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function buildBreadth(changes: readonly number[]): BreadthStats {
  let positive = 0;
  let negative = 0;
  let unchanged = 0;
  for (const pct of changes) {
    if (!Number.isFinite(pct) || Math.abs(pct) <= 1e-6) {
      unchanged += 1;
    } else if (pct > 0) {
      positive += 1;
    } else {
      negative += 1;
    }
  }
  const total = changes.length;
  return {
    total,
    positive,
    negative,
    unchanged,
    positivePct: total > 0 ? (positive / total) * 100 : 0,
    negativePct: total > 0 ? (negative / total) * 100 : 0,
    unchangedPct: total > 0 ? (unchanged / total) * 100 : 0,
  };
}

function toMoverItem(c: ScreenerContract): PulseMoverItem {
  return {
    insCode: c.ins_code,
    symbol: c.symbol,
    optionType: c.option_type,
    uaInsCode: c.ua_ins_code,
    uaSymbol: c.ua_symbol,
    lastPrice: safeNonNeg(c.last_price) || safeNonNeg(c.closing_price),
    changePct: safeFinite(c.change_pct, 0),
    value: safeNonNeg(c.value),
    volume: safeNonNeg(c.volume),
    openInterest: safeNonNeg(c.open_interest),
  };
}

/**
 * Pure client-side aggregator over live/cached screener contracts for /pulse dashboard.
 */
export function computeMarketPulse(
  items: readonly ScreenerContract[],
  options: ComputeMarketPulseOptions = {}
): MarketPulseReport {
  const minMoverValue =
    options.minMoverValue !== undefined && Number.isFinite(options.minMoverValue)
      ? Math.max(0, options.minMoverValue)
      : DEFAULT_MIN_MOVER_VALUE;
  const riskFreeRate =
    options.riskFreeRate !== undefined && Number.isFinite(options.riskFreeRate)
      ? Math.max(0, options.riskFreeRate)
      : DEFAULT_RISK_FREE_RATE;
  const histVolatility =
    options.histVolatility !== undefined &&
    Number.isFinite(options.histVolatility) &&
    options.histVolatility > 0.01
      ? options.histVolatility
      : DEFAULT_HIST_VOLATILITY;
  const topUnderlyingsLimit = Math.max(1, options.topUnderlyingsLimit ?? 10);
  const topMoversLimit = Math.max(1, options.topMoversLimit ?? 7);

  const activeContracts: ScreenerContract[] = [];
  const tradedContracts: ScreenerContract[] = [];
  const uaMap = new Map<
    string,
    {
      uaInsCode: string;
      uaSymbol: string;
      uaPrice: number;
      uaChangePct: number;
      contractsCount: number;
      activeCount: number;
      totalValue: number;
      callValue: number;
      putValue: number;
      totalVolume: number;
      totalOi: number;
    }
  >();

  let callCount = 0;
  let putCount = 0;
  let callValue = 0;
  let putValue = 0;
  let callVolume = 0;
  let putVolume = 0;
  let callOi = 0;
  let putOi = 0;

  let ivWeightSum = 0;
  let ivWeightedSum = 0;
  let ivSimpleSum = 0;
  let ivSampleCount = 0;

  for (const c of items) {
    const val = safeNonNeg(c.value);
    const vol = safeNonNeg(c.volume);
    const oi = safeNonNeg(c.open_interest);
    const last = safeNonNeg(c.last_price);
    const close = safeNonNeg(c.closing_price);
    const isTradedToday = vol > 0 || val > 0;
    const isActive = isTradedToday || last > 0 || close > 0;

    if (isActive) activeContracts.push(c);
    if (isTradedToday) tradedContracts.push(c);

    if (c.option_type === "call") {
      callCount += 1;
      callValue += val;
      callVolume += vol;
      callOi += oi;
    } else {
      putCount += 1;
      putValue += val;
      putVolume += vol;
      putOi += oi;
    }

    if (c.ua_ins_code) {
      const existing = uaMap.get(c.ua_ins_code);
      if (!existing) {
        uaMap.set(c.ua_ins_code, {
          uaInsCode: c.ua_ins_code,
          uaSymbol: c.ua_symbol || c.ua_ins_code,
          uaPrice: safeNonNeg(c.ua_price),
          uaChangePct: safeFinite(c.ua_change_pct, 0),
          contractsCount: 1,
          activeCount: isActive ? 1 : 0,
          totalValue: val,
          callValue: c.option_type === "call" ? val : 0,
          putValue: c.option_type === "put" ? val : 0,
          totalVolume: vol,
          totalOi: oi,
        });
      } else {
        existing.contractsCount += 1;
        if (isActive) existing.activeCount += 1;
        existing.totalValue += val;
        if (c.option_type === "call") existing.callValue += val;
        else existing.putValue += val;
        existing.totalVolume += vol;
        existing.totalOi += oi;
      }
    }

    if (isActive && c.dte >= 1 && c.ua_price > 0 && c.strike_price > 0) {
      const resolved = resolveOptionPrice(c.last_price, c.ask, "last", c.closing_price);
      if (resolved.price > 0) {
        const ana = computeOptionAnalytics({
          spot: c.ua_price,
          strike: c.strike_price,
          optionPrice: resolved.price,
          dte: c.dte,
          type: c.option_type,
          riskFreeRate,
          bestBid: c.bid,
          bestAsk: c.ask,
          histVolatility,
        });
        if (
          ana.impliedVolatility !== null &&
          Number.isFinite(ana.impliedVolatility) &&
          ana.impliedVolatility > 0.01 &&
          ana.impliedVolatility <= 5.0
        ) {
          const weight = val > 0 ? val : oi > 0 ? oi : 0;
          ivSampleCount += 1;
          ivSimpleSum += ana.impliedVolatility;
          if (weight > 0) {
            ivWeightSum += weight;
            ivWeightedSum += ana.impliedVolatility * weight;
          }
        }
      }
    }
  }

  const breadthSource = tradedContracts.length > 0 ? tradedContracts : activeContracts;
  const optionBreadth = buildBreadth(breadthSource.map((c) => safeFinite(c.change_pct, 0)));
  const underlyingList = Array.from(uaMap.values());
  const underlyingBreadth = buildBreadth(underlyingList.map((u) => u.uaChangePct));

  const bucketCounts = HISTOGRAM_DEFS.map(() => 0);
  for (const c of breadthSource) {
    const pct = safeFinite(c.change_pct, 0);
    const idx = HISTOGRAM_DEFS.findIndex((def) => def.match(pct));
    if (idx >= 0) bucketCounts[idx] += 1;
  }
  const histDenom = breadthSource.length;
  const histogram: HistogramBucket[] = HISTOGRAM_DEFS.map((def, idx) => ({
    id: def.id,
    label: def.label,
    shortLabel: def.shortLabel,
    tone: def.tone,
    count: bucketCounts[idx],
    pct: histDenom > 0 ? (bucketCounts[idx] / histDenom) * 100 : 0,
  }));

  const totalValue = callValue + putValue;
  const totalVolume = callVolume + putVolume;
  const totalOi = callOi + putOi;
  const weightedMarketIv =
    ivSampleCount > 0
      ? ivWeightSum > 0
        ? ivWeightedSum / ivWeightSum
        : ivSimpleSum / ivSampleCount
      : null;

  const topUnderlyings: UnderlyingConcentrationItem[] = underlyingList
    .sort((a, b) => b.totalValue - a.totalValue || b.totalOi - a.totalOi)
    .slice(0, topUnderlyingsLimit)
    .map((u) => ({
      ...u,
      sharePct: totalValue > 0 ? (u.totalValue / totalValue) * 100 : 0,
    }));

  const topByValue = [...tradedContracts]
    .filter((c) => safeNonNeg(c.value) > 0)
    .sort((a, b) => safeNonNeg(b.value) - safeNonNeg(a.value))
    .slice(0, topMoversLimit)
    .map(toMoverItem);

  const liquidMovers = tradedContracts.filter((c) => safeNonNeg(c.value) >= minMoverValue);

  const topGainers = [...liquidMovers]
    .filter((c) => safeFinite(c.change_pct, 0) > 1e-6)
    .sort(
      (a, b) =>
        safeFinite(b.change_pct, 0) - safeFinite(a.change_pct, 0) ||
        safeNonNeg(b.value) - safeNonNeg(a.value)
    )
    .slice(0, topMoversLimit)
    .map(toMoverItem);

  const topLosers = [...liquidMovers]
    .filter((c) => safeFinite(c.change_pct, 0) < -1e-6)
    .sort(
      (a, b) =>
        safeFinite(a.change_pct, 0) - safeFinite(b.change_pct, 0) ||
        safeNonNeg(b.value) - safeNonNeg(a.value)
    )
    .slice(0, topMoversLimit)
    .map(toMoverItem);

  return {
    totalContracts: items.length,
    activeContractsCount: activeContracts.length,
    tradedContractsCount: tradedContracts.length,
    underlyingsCount: underlyingList.length,
    optionBreadth,
    underlyingBreadth,
    histogram,
    callPutSummary: {
      callCount,
      putCount,
      callValue,
      putValue,
      totalValue,
      callVolume,
      putVolume,
      totalVolume,
      callOi,
      putOi,
      totalOi,
      pcrOi: callOi > 0 ? putOi / callOi : null,
      pcrValue: callValue > 0 ? putValue / callValue : null,
      weightedMarketIv:
        weightedMarketIv !== null && Number.isFinite(weightedMarketIv) ? weightedMarketIv : null,
      ivSampleCount,
    },
    topUnderlyings,
    topByValue,
    topGainers,
    topLosers,
  };
}
