import type { OptionChainRow } from "../types.ts";
import { DEFAULT_HIST_VOLATILITY } from "./optionAnalytics.ts";

export interface ChainInsightEntry {
  row: OptionChainRow;
  callIv?: number | null;
  putIv?: number | null;
}

export interface TargetMaturityInfo {
  endDate: number;
  dte: number;
  isAutoNearest: boolean;
  rowCount: number;
}

export interface MaxPainResult {
  maxPainStrike: number | null;
  maxPainDiffPct: number | null;
  minTotalPain: number | null;
  totalOi: number;
}

export type WivSource = "oi_weighted" | "volume_weighted" | "simple_avg" | "hv_fallback" | null;

export interface ExpectedMoveResult {
  wiv: number | null;
  wivSource: WivSource;
  ivSampleCount: number;
  expectedMove: number | null;
  expectedMovePct: number | null;
  lowerBound: number | null;
  upperBound: number | null;
}

export interface PutCallAndWallsResult {
  totalCallOI: number;
  totalPutOI: number;
  pcrOI: number | null;
  totalCallVolume: number;
  totalPutVolume: number;
  pcrVolume: number | null;
  peakCallOIStrike: number | null;
  peakCallOI: number;
  peakPutOIStrike: number | null;
  peakPutOI: number;
}

export interface ChainInsightsResult {
  targetMaturity: TargetMaturityInfo | null;
  maxPain: MaxPainResult;
  expectedMove: ExpectedMoveResult;
  putCallAndWalls: PutCallAndWallsResult;
  nearestSpotStrike: number | null;
}

function toPositiveNumber(val: number | null | undefined): number {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : 0;
}

function rowHasActivity(row: OptionChainRow): boolean {
  return (
    toPositiveNumber(row.call_oi) > 0 ||
    toPositiveNumber(row.put_oi) > 0 ||
    toPositiveNumber(row.call_volume) > 0 ||
    toPositiveNumber(row.put_volume) > 0 ||
    toPositiveNumber(row.call_last) > 0 ||
    toPositiveNumber(row.put_last) > 0 ||
    toPositiveNumber(row.call_bid) > 0 ||
    toPositiveNumber(row.call_ask) > 0 ||
    toPositiveNumber(row.put_bid) > 0 ||
    toPositiveNumber(row.put_ask) > 0
  );
}

/**
 * Resolve the target maturity for chain-level Max Pain and Expected Move:
 * - If a specific expiry is selected, use it directly.
 * - If "ALL" is selected, auto-select the nearest active expiry with dte >= 1.
 */
export function resolveTargetMaturity(
  rows: readonly OptionChainRow[],
  selectedExpiry: number | "ALL"
): TargetMaturityInfo | null {
  if (rows.length === 0) return null;

  if (selectedExpiry !== "ALL") {
    const matching = rows.filter((row) => row.end_date === selectedExpiry);
    if (matching.length === 0) return null;
    return {
      endDate: selectedExpiry,
      dte: matching[0].dte,
      isAutoNearest: false,
      rowCount: matching.length,
    };
  }

  const groups = new Map<
    number,
    { endDate: number; dte: number; rowCount: number; hasActivity: boolean }
  >();

  for (const row of rows) {
    if (!Number.isFinite(row.dte) || row.dte < 1) continue;
    if (!row.call_ins_code && !row.put_ins_code) continue;

    const prev = groups.get(row.end_date);
    const active = rowHasActivity(row);
    if (!prev) {
      groups.set(row.end_date, {
        endDate: row.end_date,
        dte: row.dte,
        rowCount: 1,
        hasActivity: active,
      });
    } else {
      prev.rowCount += 1;
      if (active) prev.hasActivity = true;
      if (row.dte < prev.dte) prev.dte = row.dte;
    }
  }

  if (groups.size === 0) return null;

  const allGroups = Array.from(groups.values());
  const activeGroups = allGroups.filter((g) => g.hasActivity);
  const candidates = activeGroups.length > 0 ? activeGroups : allGroups;

  candidates.sort((a, b) => {
    if (a.dte !== b.dte) return a.dte - b.dte;
    return a.endDate - b.endDate;
  });

  const best = candidates[0];
  return {
    endDate: best.endDate,
    dte: best.dte,
    isAutoNearest: true,
    rowCount: best.rowCount,
  };
}

/**
 * Compute Max Pain strike for a single maturity using intrinsic value payout at settlement.
 */
export function computeMaxPain(rows: readonly OptionChainRow[], spot: number): MaxPainResult {
  const byStrike = new Map<
    number,
    { callOi: number; putOi: number; contractSize: number }
  >();
  let totalOi = 0;

  for (const row of rows) {
    if (!Number.isFinite(row.strike_price) || row.strike_price <= 0) continue;
    const callOi = row.call_ins_code ? toPositiveNumber(row.call_oi) : 0;
    const putOi = row.put_ins_code ? toPositiveNumber(row.put_oi) : 0;
    const cSize = toPositiveNumber(row.contract_size) || 1000;
    totalOi += callOi + putOi;

    const prev = byStrike.get(row.strike_price);
    if (!prev) {
      byStrike.set(row.strike_price, { callOi, putOi, contractSize: cSize });
    } else {
      prev.callOi += callOi;
      prev.putOi += putOi;
    }
  }

  if (totalOi <= 0 || byStrike.size === 0) {
    return {
      maxPainStrike: null,
      maxPainDiffPct: null,
      minTotalPain: null,
      totalOi: 0,
    };
  }

  const strikes = Array.from(byStrike.entries()).sort((a, b) => a[0] - b[0]);
  let bestStrike = strikes[0][0];
  let bestPain = Infinity;

  for (const [candidateP] of strikes) {
    let pain = 0;
    for (const [strikeK, { callOi, putOi, contractSize }] of strikes) {
      const callIntrinsic = Math.max(0, candidateP - strikeK) * callOi;
      const putIntrinsic = Math.max(0, strikeK - candidateP) * putOi;
      pain += (callIntrinsic + putIntrinsic) * contractSize;
    }

    if (pain < bestPain - 1e-6) {
      bestPain = pain;
      bestStrike = candidateP;
    } else if (Math.abs(pain - bestPain) <= 1e-6 && spot > 0 && Number.isFinite(spot)) {
      if (Math.abs(candidateP - spot) < Math.abs(bestStrike - spot)) {
        bestPain = pain;
        bestStrike = candidateP;
      }
    }
  }

  const maxPainDiffPct =
    spot > 0 && Number.isFinite(spot) ? ((bestStrike - spot) / spot) * 100 : null;

  return {
    maxPainStrike: bestStrike,
    maxPainDiffPct: maxPainDiffPct !== null && Number.isFinite(maxPainDiffPct) ? maxPainDiffPct : null,
    minTotalPain: Number.isFinite(bestPain) ? bestPain : null,
    totalOi,
  };
}

/**
 * Compute Weighted Implied Volatility (WIV) and ±1σ expected move up to maturity.
 */
export function computeExpectedMove(
  entries: readonly ChainInsightEntry[],
  spot: number,
  dte: number,
  histVolatility = DEFAULT_HIST_VOLATILITY
): ExpectedMoveResult {
  const samples: Array<{ iv: number; oi: number; volume: number }> = [];

  for (const { row, callIv, putIv } of entries) {
    if (
      row.call_ins_code &&
      typeof callIv === "number" &&
      Number.isFinite(callIv) &&
      callIv > 0.005 &&
      callIv <= 5.0
    ) {
      samples.push({
        iv: callIv,
        oi: toPositiveNumber(row.call_oi),
        volume: toPositiveNumber(row.call_volume),
      });
    }
    if (
      row.put_ins_code &&
      typeof putIv === "number" &&
      Number.isFinite(putIv) &&
      putIv > 0.005 &&
      putIv <= 5.0
    ) {
      samples.push({
        iv: putIv,
        oi: toPositiveNumber(row.put_oi),
        volume: toPositiveNumber(row.put_volume),
      });
    }
  }

  let wiv: number | null = null;
  let wivSource: WivSource = null;

  if (samples.length > 0) {
    let oiWeightSum = 0;
    let oiWeightedSum = 0;
    let volWeightSum = 0;
    let volWeightedSum = 0;
    let simpleSum = 0;

    for (const s of samples) {
      oiWeightSum += s.oi;
      oiWeightedSum += s.iv * s.oi;
      volWeightSum += s.volume;
      volWeightedSum += s.iv * s.volume;
      simpleSum += s.iv;
    }

    if (oiWeightSum > 0) {
      wiv = oiWeightedSum / oiWeightSum;
      wivSource = "oi_weighted";
    } else if (volWeightSum > 0) {
      wiv = volWeightedSum / volWeightSum;
      wivSource = "volume_weighted";
    } else {
      wiv = simpleSum / samples.length;
      wivSource = "simple_avg";
    }
  } else if (Number.isFinite(histVolatility) && histVolatility > 0) {
    wiv = histVolatility;
    wivSource = "hv_fallback";
  }

  if (
    !Number.isFinite(dte) ||
    dte < 1 ||
    !Number.isFinite(spot) ||
    spot <= 0 ||
    wiv === null ||
    !Number.isFinite(wiv) ||
    wiv <= 0
  ) {
    return {
      wiv: wiv !== null && Number.isFinite(wiv) ? wiv : null,
      wivSource,
      ivSampleCount: samples.length,
      expectedMove: null,
      expectedMovePct: null,
      lowerBound: null,
      upperBound: null,
    };
  }

  const expectedMove = spot * wiv * Math.sqrt(dte / 365);
  const expectedMovePct = (expectedMove / spot) * 100;
  const lowerBound = Math.max(0, spot - expectedMove);
  const upperBound = spot + expectedMove;

  return {
    wiv,
    wivSource,
    ivSampleCount: samples.length,
    expectedMove: Number.isFinite(expectedMove) ? expectedMove : null,
    expectedMovePct: Number.isFinite(expectedMovePct) ? expectedMovePct : null,
    lowerBound: Number.isFinite(lowerBound) ? lowerBound : null,
    upperBound: Number.isFinite(upperBound) ? upperBound : null,
  };
}

/**
 * Compute Put/Call ratios (OI and Volume) and peak Call/Put open-interest walls.
 */
export function computePutCallAndWalls(rows: readonly OptionChainRow[]): PutCallAndWallsResult {
  let totalCallOI = 0;
  let totalPutOI = 0;
  let totalCallVolume = 0;
  let totalPutVolume = 0;

  const callOiByStrike = new Map<number, number>();
  const putOiByStrike = new Map<number, number>();

  for (const row of rows) {
    const cOi = row.call_ins_code ? toPositiveNumber(row.call_oi) : 0;
    const pOi = row.put_ins_code ? toPositiveNumber(row.put_oi) : 0;
    const cVol = row.call_ins_code ? toPositiveNumber(row.call_volume) : 0;
    const pVol = row.put_ins_code ? toPositiveNumber(row.put_volume) : 0;

    totalCallOI += cOi;
    totalPutOI += pOi;
    totalCallVolume += cVol;
    totalPutVolume += pVol;

    if (Number.isFinite(row.strike_price) && row.strike_price > 0) {
      if (cOi > 0) {
        callOiByStrike.set(row.strike_price, (callOiByStrike.get(row.strike_price) ?? 0) + cOi);
      }
      if (pOi > 0) {
        putOiByStrike.set(row.strike_price, (putOiByStrike.get(row.strike_price) ?? 0) + pOi);
      }
    }
  }

  let peakCallOIStrike: number | null = null;
  let peakCallOI = 0;
  for (const [strike, oi] of callOiByStrike.entries()) {
    if (oi > peakCallOI) {
      peakCallOI = oi;
      peakCallOIStrike = strike;
    }
  }

  let peakPutOIStrike: number | null = null;
  let peakPutOI = 0;
  for (const [strike, oi] of putOiByStrike.entries()) {
    if (oi > peakPutOI) {
      peakPutOI = oi;
      peakPutOIStrike = strike;
    }
  }

  return {
    totalCallOI,
    totalPutOI,
    pcrOI: totalCallOI > 0 ? totalPutOI / totalCallOI : null,
    totalCallVolume,
    totalPutVolume,
    pcrVolume: totalCallVolume > 0 ? totalPutVolume / totalCallVolume : null,
    peakCallOIStrike,
    peakCallOI,
    peakPutOIStrike,
    peakPutOI,
  };
}

/**
 * Compute all option chain intelligence metrics for the active or nearest active maturity.
 */
export function computeChainInsights(params: {
  entries: readonly ChainInsightEntry[];
  selectedExpiry: number | "ALL";
  spot: number;
  histVolatility?: number;
}): ChainInsightsResult {
  const { entries, selectedExpiry, spot, histVolatility = DEFAULT_HIST_VOLATILITY } = params;
  const rows = entries.map((e) => e.row);
  const targetMaturity = resolveTargetMaturity(rows, selectedExpiry);

  if (!targetMaturity) {
    return {
      targetMaturity: null,
      maxPain: {
        maxPainStrike: null,
        maxPainDiffPct: null,
        minTotalPain: null,
        totalOi: 0,
      },
      expectedMove: {
        wiv: null,
        wivSource: null,
        ivSampleCount: 0,
        expectedMove: null,
        expectedMovePct: null,
        lowerBound: null,
        upperBound: null,
      },
      putCallAndWalls: {
        totalCallOI: 0,
        totalPutOI: 0,
        pcrOI: null,
        totalCallVolume: 0,
        totalPutVolume: 0,
        pcrVolume: null,
        peakCallOIStrike: null,
        peakCallOI: 0,
        peakPutOIStrike: null,
        peakPutOI: 0,
      },
      nearestSpotStrike: null,
    };
  }

  const targetEntries = entries.filter((e) => e.row.end_date === targetMaturity.endDate);
  const targetRows = targetEntries.map((e) => e.row);

  let nearestSpotStrike: number | null = null;
  if (spot > 0 && Number.isFinite(spot)) {
    let bestDist = Infinity;
    for (const row of targetRows) {
      if (!Number.isFinite(row.strike_price) || row.strike_price <= 0) continue;
      const dist = Math.abs(row.strike_price - spot);
      if (dist < bestDist) {
        bestDist = dist;
        nearestSpotStrike = row.strike_price;
      }
    }
  }

  return {
    targetMaturity,
    maxPain: computeMaxPain(targetRows, spot),
    expectedMove: computeExpectedMove(targetEntries, spot, targetMaturity.dte, histVolatility),
    putCallAndWalls: computePutCallAndWalls(targetRows),
    nearestSpotStrike,
  };
}
