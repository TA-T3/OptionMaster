import type { ScreenerContract } from "../types.ts";
import {
  computeOptionAnalytics,
  DEFAULT_HIST_VOLATILITY,
  DEFAULT_RISK_FREE_RATE,
} from "./optionAnalytics.ts";
import type { StrategyLeg } from "./payoffCalculator.ts";

export type StrategyType = "covered_call" | "bull_call" | "bear_put" | "conversion";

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

export interface ScannerLegDisplay {
  side: "long" | "short";
  instrumentType: "stock" | "call" | "put";
  symbol: string;
  insCode?: string;
  strike: number;
  price: number;
  priceSource: "spot" | "bid" | "ask";
  queueQty: number | null;
}

export interface StrategyOpportunity {
  id: string;
  strategyType: StrategyType;
  uaInsCode: string;
  uaSymbol: string;
  uaPrice: number;
  primaryOptionInsCode: string;
  primaryOptionSymbol: string;
  endDate: number;
  dte: number;
  contractSize: number;
  legs: ScannerLegDisplay[];
  payoffLegs: StrategyLeg[];
  capitalRequired: number;
  maxProfit: number;
  maxLoss: number;
  staticProfit: number | null;
  staticReturnPct: number | null;
  breakEven: number | null;
  breakEvenPct: number | null;
  riskReward: number | null;
  totalReturnPct: number;
  monthlyReturnPct: number;
  annualReturnPct: number;
  minCapacity: number;
}

export interface ScanOptions {
  includeFees?: boolean;
  fees?: Partial<StrategyFees>;
  fallbackHv?: number;
  riskFreeRate?: number;
  /** Optional cap after ranking (default 300; pass Infinity to keep all before UI filtering) */
  maxResults?: number;
}

const DEFAULT_CONTRACT_SIZE = 1000;

export function formatCappedReturnPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "—";
  const clean = Math.abs(pct) < 0.05 ? 0 : pct;
  if (clean > 999) return "> 999%";
  if (clean < -999) return "< -999%";
  const sign = clean > 0 ? "+" : clean < 0 ? "-" : "";
  return `${sign}${Math.abs(clean).toFixed(1)}%`;
}

function estimateContractIv(
  contract: ScreenerContract,
  execPrice: number,
  riskFreeRate: number,
  fallbackHv: number
): number {
  const analytics = computeOptionAnalytics({
    spot: contract.ua_price,
    strike: contract.strike_price,
    optionPrice: execPrice,
    dte: contract.dte,
    type: contract.option_type,
    riskFreeRate,
    bestBid: contract.bid,
    bestAsk: contract.ask,
    histVolatility: fallbackHv,
  });
  return analytics.impliedVolatility && Number.isFinite(analytics.impliedVolatility)
    ? analytics.impliedVolatility
    : fallbackHv;
}

function buildReturnMetrics(
  capitalRequired: number,
  maxProfit: number,
  dte: number
): { totalReturnPct: number; monthlyReturnPct: number; annualReturnPct: number } | null {
  if (!Number.isFinite(capitalRequired) || capitalRequired <= 0) return null;
  if (!Number.isFinite(maxProfit) || !Number.isFinite(dte) || dte < 1) return null;

  const totalReturnPct = (maxProfit / capitalRequired) * 100;
  const monthlyReturnPct = totalReturnPct * (30 / dte);
  const annualReturnPct = totalReturnPct * (365 / dte);

  if (
    !Number.isFinite(totalReturnPct) ||
    !Number.isFinite(monthlyReturnPct) ||
    !Number.isFinite(annualReturnPct)
  ) {
    return null;
  }
  return { totalReturnPct, monthlyReturnPct, annualReturnPct };
}

function sanitizeQueueQty(qty: number | undefined): number {
  if (qty === undefined || !Number.isFinite(qty) || qty <= 0) return 0;
  return Math.floor(qty);
}

/**
 * Scan executable market opportunities across 4 Iranian options strategies
 * strictly using actionable Best Ask (buys) and Best Bid (sells) quotes.
 */
export function scanStrategies(
  contracts: ScreenerContract[],
  strategyType: StrategyType,
  options: ScanOptions = {}
): StrategyOpportunity[] {
  const includeFees = options.includeFees ?? true;
  const optFee = includeFees ? options.fees?.optionTradeFee ?? DEFAULT_FEES.optionTradeFee : 0;
  const stockFee = includeFees ? options.fees?.stockBuyFee ?? DEFAULT_FEES.stockBuyFee : 0;
  const exFee = includeFees ? options.fees?.exerciseFee ?? DEFAULT_FEES.exerciseFee : 0;
  const fallbackHv =
    options.fallbackHv && options.fallbackHv > 0.01 ? options.fallbackHv : DEFAULT_HIST_VOLATILITY;
  const riskFreeRate =
    options.riskFreeRate !== undefined && options.riskFreeRate >= 0
      ? options.riskFreeRate
      : DEFAULT_RISK_FREE_RATE;
  const maxResults = options.maxResults !== undefined ? options.maxResults : 300;

  // Group valid contracts by (underlying, expiration) where dte >= 1
  const groups = new Map<string, ScreenerContract[]>();
  for (const c of contracts) {
    if (
      !c.ins_code ||
      !c.ua_ins_code ||
      c.dte < 1 ||
      c.end_date <= 0 ||
      c.ua_price <= 0 ||
      c.strike_price <= 0
    ) {
      continue;
    }
    const key = `${c.ua_ins_code}__${c.end_date}`;
    const list = groups.get(key) ?? [];
    list.push(c);
    groups.set(key, list);
  }

  const results: StrategyOpportunity[] = [];

  for (const group of groups.values()) {
    const calls = group.filter((c) => c.option_type === "call");
    const puts = group.filter((c) => c.option_type === "put");

    if (strategyType === "covered_call") {
      for (const call of calls) {
        if (call.bid <= 0) continue;
        const spot = call.ua_price;
        const strike = call.strike_price;
        const m = call.contract_size > 0 ? call.contract_size : DEFAULT_CONTRACT_SIZE;
        const cost = (spot * (1 + stockFee) - call.bid * (1 - optFee)) * m;
        if (!Number.isFinite(cost) || cost <= 0) continue;

        const maxProfit = strike * (1 - exFee) * m - cost;
        const returns = buildReturnMetrics(cost, maxProfit, call.dte);
        if (!returns) continue;

        const staticTerminal = (spot >= strike ? strike * (1 - exFee) : spot) * m;
        const staticProfit = staticTerminal - cost;
        const staticReturnPct = (staticProfit / cost) * 100;
        const breakEven = cost / m;
        const breakEvenPct = ((breakEven - spot) / spot) * 100;
        const cap = sanitizeQueueQty(call.bid_qty);
        const iv = estimateContractIv(call, call.bid, riskFreeRate, fallbackHv);

        results.push({
          id: `cc_${call.ins_code}`,
          strategyType: "covered_call",
          uaInsCode: call.ua_ins_code,
          uaSymbol: call.ua_symbol,
          uaPrice: spot,
          primaryOptionInsCode: call.ins_code,
          primaryOptionSymbol: call.symbol,
          endDate: call.end_date,
          dte: call.dte,
          contractSize: m,
          legs: [
            {
              side: "long",
              instrumentType: "stock",
              symbol: call.ua_symbol,
              insCode: call.ua_ins_code,
              strike: 0,
              price: spot,
              priceSource: "spot",
              queueQty: null,
            },
            {
              side: "short",
              instrumentType: "call",
              symbol: call.symbol,
              insCode: call.ins_code,
              strike,
              price: call.bid,
              priceSource: "bid",
              queueQty: cap,
            },
          ],
          payoffLegs: [
            {
              id: `scan_cc_stk_${call.ins_code}`,
              instrumentType: "stock",
              side: "long",
              symbol: call.ua_symbol,
              strike: 0,
              premium: spot,
              quantity: m,
              contractSize: 1,
              dte: call.dte,
              iv: fallbackHv,
            },
            {
              id: `scan_cc_opt_${call.ins_code}`,
              instrumentType: "call",
              side: "short",
              symbol: call.symbol,
              insCode: call.ins_code,
              strike,
              premium: call.bid,
              quantity: 1,
              contractSize: m,
              dte: call.dte,
              iv,
            },
          ],
          capitalRequired: cost,
          maxProfit,
          maxLoss: -cost,
          staticProfit: Number.isFinite(staticProfit) ? staticProfit : null,
          staticReturnPct: Number.isFinite(staticReturnPct) ? staticReturnPct : null,
          breakEven,
          breakEvenPct,
          riskReward: null,
          ...returns,
          minCapacity: cap,
        });
      }
      continue;
    }

    if (strategyType === "bull_call") {
      const sortedCalls = [...calls].sort((a, b) => a.strike_price - b.strike_price);
      for (let i = 0; i < sortedCalls.length; i += 1) {
        const c1 = sortedCalls[i];
        if (c1.ask <= 0) continue;
        const m1 = c1.contract_size > 0 ? c1.contract_size : DEFAULT_CONTRACT_SIZE;
        const askQty = sanitizeQueueQty(c1.ask_qty);

        for (let j = i + 1; j < sortedCalls.length; j += 1) {
          const c2 = sortedCalls[j];
          if (c2.strike_price <= c1.strike_price || c2.bid <= 0) continue;
          const m2 = c2.contract_size > 0 ? c2.contract_size : DEFAULT_CONTRACT_SIZE;
          if (m1 !== m2) continue;

          const debit = (c1.ask * (1 + optFee) - c2.bid * (1 - optFee)) * m1;
          if (!Number.isFinite(debit) || debit <= 0) continue;

          const maxProfit = (c2.strike_price - c1.strike_price) * m1 * (1 - exFee) - debit;
          if (!Number.isFinite(maxProfit) || maxProfit <= 0) continue;

          const returns = buildReturnMetrics(debit, maxProfit, c1.dte);
          if (!returns) continue;

          const spot = c1.ua_price;
          const breakEven = c1.strike_price + debit / m1;
          const breakEvenPct = ((breakEven - spot) / spot) * 100;
          const bidQty = sanitizeQueueQty(c2.bid_qty);
          const cap = Math.min(askQty, bidQty);
          const iv1 = estimateContractIv(c1, c1.ask, riskFreeRate, fallbackHv);
          const iv2 = estimateContractIv(c2, c2.bid, riskFreeRate, fallbackHv);

          results.push({
            id: `bc_${c1.ins_code}_${c2.ins_code}`,
            strategyType: "bull_call",
            uaInsCode: c1.ua_ins_code,
            uaSymbol: c1.ua_symbol,
            uaPrice: spot,
            primaryOptionInsCode: c1.ins_code,
            primaryOptionSymbol: c1.symbol,
            endDate: c1.end_date,
            dte: c1.dte,
            contractSize: m1,
            legs: [
              {
                side: "long",
                instrumentType: "call",
                symbol: c1.symbol,
                insCode: c1.ins_code,
                strike: c1.strike_price,
                price: c1.ask,
                priceSource: "ask",
                queueQty: askQty,
              },
              {
                side: "short",
                instrumentType: "call",
                symbol: c2.symbol,
                insCode: c2.ins_code,
                strike: c2.strike_price,
                price: c2.bid,
                priceSource: "bid",
                queueQty: bidQty,
              },
            ],
            payoffLegs: [
              {
                id: `scan_bc_l_${c1.ins_code}`,
                instrumentType: "call",
                side: "long",
                symbol: c1.symbol,
                insCode: c1.ins_code,
                strike: c1.strike_price,
                premium: c1.ask,
                quantity: 1,
                contractSize: m1,
                dte: c1.dte,
                iv: iv1,
              },
              {
                id: `scan_bc_s_${c2.ins_code}`,
                instrumentType: "call",
                side: "short",
                symbol: c2.symbol,
                insCode: c2.ins_code,
                strike: c2.strike_price,
                premium: c2.bid,
                quantity: 1,
                contractSize: m1,
                dte: c2.dte,
                iv: iv2,
              },
            ],
            capitalRequired: debit,
            maxProfit,
            maxLoss: -debit,
            staticProfit: null,
            staticReturnPct: null,
            breakEven,
            breakEvenPct,
            riskReward: maxProfit / debit,
            ...returns,
            minCapacity: cap,
          });
        }
      }
      continue;
    }

    if (strategyType === "bear_put") {
      const sortedPuts = [...puts].sort((a, b) => a.strike_price - b.strike_price);
      for (let i = 0; i < sortedPuts.length; i += 1) {
        const p1 = sortedPuts[i]; // Lower strike K1 -> Short Put (sold at Bid)
        if (p1.bid <= 0) continue;
        const m1 = p1.contract_size > 0 ? p1.contract_size : DEFAULT_CONTRACT_SIZE;
        const bidQty = sanitizeQueueQty(p1.bid_qty);

        for (let j = i + 1; j < sortedPuts.length; j += 1) {
          const p2 = sortedPuts[j]; // Higher strike K2 -> Long Put (bought at Ask)
          if (p2.strike_price <= p1.strike_price || p2.ask <= 0) continue;
          const m2 = p2.contract_size > 0 ? p2.contract_size : DEFAULT_CONTRACT_SIZE;
          if (m1 !== m2) continue;

          const debit = (p2.ask * (1 + optFee) - p1.bid * (1 - optFee)) * m1;
          if (!Number.isFinite(debit) || debit <= 0) continue;

          const maxProfit = (p2.strike_price - p1.strike_price) * m1 * (1 - exFee) - debit;
          if (!Number.isFinite(maxProfit) || maxProfit <= 0) continue;

          const returns = buildReturnMetrics(debit, maxProfit, p2.dte);
          if (!returns) continue;

          const spot = p2.ua_price;
          const breakEven = p2.strike_price - debit / m1;
          const breakEvenPct = ((breakEven - spot) / spot) * 100;
          const askQty = sanitizeQueueQty(p2.ask_qty);
          const cap = Math.min(askQty, bidQty);
          const ivLong = estimateContractIv(p2, p2.ask, riskFreeRate, fallbackHv);
          const ivShort = estimateContractIv(p1, p1.bid, riskFreeRate, fallbackHv);

          results.push({
            id: `bp_${p2.ins_code}_${p1.ins_code}`,
            strategyType: "bear_put",
            uaInsCode: p2.ua_ins_code,
            uaSymbol: p2.ua_symbol,
            uaPrice: spot,
            primaryOptionInsCode: p2.ins_code,
            primaryOptionSymbol: p2.symbol,
            endDate: p2.end_date,
            dte: p2.dte,
            contractSize: m1,
            legs: [
              {
                side: "long",
                instrumentType: "put",
                symbol: p2.symbol,
                insCode: p2.ins_code,
                strike: p2.strike_price,
                price: p2.ask,
                priceSource: "ask",
                queueQty: askQty,
              },
              {
                side: "short",
                instrumentType: "put",
                symbol: p1.symbol,
                insCode: p1.ins_code,
                strike: p1.strike_price,
                price: p1.bid,
                priceSource: "bid",
                queueQty: bidQty,
              },
            ],
            payoffLegs: [
              {
                id: `scan_bp_l_${p2.ins_code}`,
                instrumentType: "put",
                side: "long",
                symbol: p2.symbol,
                insCode: p2.ins_code,
                strike: p2.strike_price,
                premium: p2.ask,
                quantity: 1,
                contractSize: m1,
                dte: p2.dte,
                iv: ivLong,
              },
              {
                id: `scan_bp_s_${p1.ins_code}`,
                instrumentType: "put",
                side: "short",
                symbol: p1.symbol,
                insCode: p1.ins_code,
                strike: p1.strike_price,
                premium: p1.bid,
                quantity: 1,
                contractSize: m1,
                dte: p1.dte,
                iv: ivShort,
              },
            ],
            capitalRequired: debit,
            maxProfit,
            maxLoss: -debit,
            staticProfit: null,
            staticReturnPct: null,
            breakEven,
            breakEvenPct,
            riskReward: maxProfit / debit,
            ...returns,
            minCapacity: cap,
          });
        }
      }
      continue;
    }

    if (strategyType === "conversion") {
      const putsByStrike = new Map<number, ScreenerContract[]>();
      for (const p of puts) {
        if (p.ask <= 0) continue;
        const arr = putsByStrike.get(p.strike_price) ?? [];
        arr.push(p);
        putsByStrike.set(p.strike_price, arr);
      }

      for (const call of calls) {
        if (call.bid <= 0) continue;
        const matchingPuts = putsByStrike.get(call.strike_price);
        if (!matchingPuts) continue;
        const mc = call.contract_size > 0 ? call.contract_size : DEFAULT_CONTRACT_SIZE;
        const callBidQty = sanitizeQueueQty(call.bid_qty);

        for (const put of matchingPuts) {
          const mp = put.contract_size > 0 ? put.contract_size : DEFAULT_CONTRACT_SIZE;
          if (mc !== mp) continue;

          const spot = call.ua_price;
          const strike = call.strike_price;
          const cost =
            (spot * (1 + stockFee) + put.ask * (1 + optFee) - call.bid * (1 - optFee)) * mc;
          if (!Number.isFinite(cost) || cost <= 0) continue;

          const lockedProfit = strike * (1 - exFee) * mc - cost;
          const returns = buildReturnMetrics(cost, lockedProfit, call.dte);
          if (!returns) continue;

          const putAskQty = sanitizeQueueQty(put.ask_qty);
          const cap = Math.min(putAskQty, callBidQty);
          const ivCall = estimateContractIv(call, call.bid, riskFreeRate, fallbackHv);
          const ivPut = estimateContractIv(put, put.ask, riskFreeRate, fallbackHv);

          results.push({
            id: `conv_${call.ins_code}_${put.ins_code}`,
            strategyType: "conversion",
            uaInsCode: call.ua_ins_code,
            uaSymbol: call.ua_symbol,
            uaPrice: spot,
            primaryOptionInsCode: call.ins_code,
            primaryOptionSymbol: call.symbol,
            endDate: call.end_date,
            dte: call.dte,
            contractSize: mc,
            legs: [
              {
                side: "long",
                instrumentType: "stock",
                symbol: call.ua_symbol,
                insCode: call.ua_ins_code,
                strike: 0,
                price: spot,
                priceSource: "spot",
                queueQty: null,
              },
              {
                side: "long",
                instrumentType: "put",
                symbol: put.symbol,
                insCode: put.ins_code,
                strike,
                price: put.ask,
                priceSource: "ask",
                queueQty: putAskQty,
              },
              {
                side: "short",
                instrumentType: "call",
                symbol: call.symbol,
                insCode: call.ins_code,
                strike,
                price: call.bid,
                priceSource: "bid",
                queueQty: callBidQty,
              },
            ],
            payoffLegs: [
              {
                id: `scan_cv_stk_${call.ins_code}`,
                instrumentType: "stock",
                side: "long",
                symbol: call.ua_symbol,
                strike: 0,
                premium: spot,
                quantity: mc,
                contractSize: 1,
                dte: call.dte,
                iv: fallbackHv,
              },
              {
                id: `scan_cv_put_${put.ins_code}`,
                instrumentType: "put",
                side: "long",
                symbol: put.symbol,
                insCode: put.ins_code,
                strike,
                premium: put.ask,
                quantity: 1,
                contractSize: mc,
                dte: put.dte,
                iv: ivPut,
              },
              {
                id: `scan_cv_call_${call.ins_code}`,
                instrumentType: "call",
                side: "short",
                symbol: call.symbol,
                insCode: call.ins_code,
                strike,
                premium: call.bid,
                quantity: 1,
                contractSize: mc,
                dte: call.dte,
                iv: ivCall,
              },
            ],
            capitalRequired: cost,
            maxProfit: lockedProfit,
            maxLoss: lockedProfit,
            staticProfit: lockedProfit,
            staticReturnPct: returns.totalReturnPct,
            breakEven: null,
            breakEvenPct: null,
            riskReward: null,
            ...returns,
            minCapacity: cap,
          });
        }
      }
    }
  }

  results.sort(
    (a, b) =>
      b.monthlyReturnPct - a.monthlyReturnPct ||
      b.minCapacity - a.minCapacity ||
      b.maxProfit - a.maxProfit
  );

  if (Number.isFinite(maxResults) && maxResults > 0 && results.length > maxResults) {
    return results.slice(0, maxResults);
  }
  return results;
}
