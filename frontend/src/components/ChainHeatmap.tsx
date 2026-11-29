import React, { useMemo, useState } from "react";
import { OptionChainRow } from "../types";
import {
  formatCompactCount,
  formatInt,
  formatJalaliDate,
  formatValueRials,
} from "../utils/formatters";
import {
  formatBsDiffPct,
  MoneynessStatus,
  OptionAnalyticsResult,
} from "../utils/optionAnalytics";
import { MetricTooltip } from "./MetricTooltip";
import { SegmentedControl, SegmentedItem } from "./ui/SegmentedControl";

export interface HeatmapEnrichedRow {
  row: OptionChainRow;
  callPrice: number;
  putPrice: number;
  callAnalytics: OptionAnalyticsResult | null;
  putAnalytics: OptionAnalyticsResult | null;
  callMoneyness: MoneynessStatus | null;
  putMoneyness: MoneynessStatus | null;
}

type HeatmapMetric = "value" | "oi" | "iv" | "bs" | "leverage";
type HeatmapSide = "call" | "put";

interface ChainHeatmapProps {
  rows: HeatmapEnrichedRow[];
  spotPrice: number;
  selectedOptionInsCode: string | null;
  onSelectOption: (insCode: string, symbol: string) => void;
}

const METRIC_ITEMS: Array<SegmentedItem<HeatmapMetric>> = [
  { value: "value", label: "ارزش معاملات" },
  { value: "oi", label: "موقعیت باز" },
  { value: "iv", label: "IV%" },
  { value: "bs", label: "BS%" },
  { value: "leverage", label: "اهرم" },
];

const SIDE_ITEMS: Array<SegmentedItem<HeatmapSide>> = [
  { value: "call", label: "اختیار خرید (Call)" },
  { value: "put", label: "اختیار فروش (Put)" },
];

interface CellSnapshot {
  insCode: string;
  symbol: string;
  price: number;
  tradeValue: number;
  oi: number;
  iv: number | null;
  bsDiffPct: number | null;
  leverage: number | null;
  moneyness: MoneynessStatus | null;
  rawMetric: number | null;
  displayText: string;
}

function getTradeValue(row: OptionChainRow, side: HeatmapSide, resolvedPrice: number): number {
  const direct = side === "call" ? row.call_value : row.put_value;
  if (typeof direct === "number" && Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  const vol = side === "call" ? row.call_volume : row.put_volume;
  const last = side === "call" ? row.call_last : row.put_last;
  const px = last > 0 ? last : resolvedPrice;
  const cSize = row.contract_size > 0 ? row.contract_size : 1000;
  return vol > 0 && px > 0 ? vol * px * cSize : 0;
}

function extractCell(
  item: HeatmapEnrichedRow,
  side: HeatmapSide,
  metric: HeatmapMetric
): CellSnapshot | null {
  const { row, callPrice, putPrice, callAnalytics, putAnalytics, callMoneyness, putMoneyness } =
    item;

  const insCode = side === "call" ? row.call_ins_code : row.put_ins_code;
  const symbol = side === "call" ? row.call_symbol : row.put_symbol;
  if (!insCode || !symbol) return null;

  const price = side === "call" ? callPrice : putPrice;
  const analytics = side === "call" ? callAnalytics : putAnalytics;
  const moneyness = side === "call" ? callMoneyness : putMoneyness;
  const tradeValue = getTradeValue(row, side, price);
  const oi = Math.max(0, Number(side === "call" ? row.call_oi : row.put_oi) || 0);
  const iv = analytics?.impliedVolatility ?? null;
  const bsDiffPct = analytics?.bsDiffPct ?? null;
  const leverage = analytics?.effectiveLeverage ?? null;

  let rawMetric: number | null = null;
  let displayText = "—";

  switch (metric) {
    case "value":
      rawMetric = tradeValue;
      displayText = tradeValue > 0 ? formatCompactCount(tradeValue) : "0";
      break;
    case "oi":
      rawMetric = oi;
      displayText = oi > 0 ? formatCompactCount(oi) : "0";
      break;
    case "iv":
      if (iv !== null && Number.isFinite(iv) && iv > 0) {
        rawMetric = iv;
        displayText = `${Math.round(iv * 100)}%`;
      }
      break;
    case "bs":
      if (bsDiffPct !== null && Number.isFinite(bsDiffPct)) {
        rawMetric = bsDiffPct;
        displayText = formatBsDiffPct(bsDiffPct);
      }
      break;
    case "leverage":
      if (leverage !== null && Number.isFinite(leverage) && leverage > 0) {
        rawMetric = leverage;
        displayText = `${leverage.toFixed(1)}x`;
      }
      break;
  }

  return {
    insCode,
    symbol,
    price,
    tradeValue,
    oi,
    iv,
    bsDiffPct,
    leverage,
    moneyness,
    rawMetric,
    displayText,
  };
}

function computeCellColors(
  rawMetric: number | null,
  maxPositive: number,
  maxAbsBs: number,
  metric: HeatmapMetric,
  side: HeatmapSide
): { backgroundColor: string; textClass: string } {
  if (rawMetric === null || !Number.isFinite(rawMetric)) {
    return { backgroundColor: "rgba(20, 28, 46, 0.45)", textClass: "text-[#64748B]" };
  }

  if (metric === "bs") {
    const absVal = Math.min(Math.abs(rawMetric), maxAbsBs > 0 ? maxAbsBs : 100);
    const ratio = maxAbsBs > 0 ? Math.min(1, absVal / maxAbsBs) : 0;
    const alpha = 0.08 + ratio * 0.34;
    if (rawMetric < -0.05) {
      return {
        backgroundColor: `rgba(0, 210, 148, ${alpha.toFixed(3)})`,
        textClass: "text-[#A7F3D0]",
      };
    }
    if (rawMetric > 0.05) {
      return {
        backgroundColor: `rgba(255, 102, 127, ${alpha.toFixed(3)})`,
        textClass: "text-[#FECDD3]",
      };
    }
    return { backgroundColor: "rgba(30, 41, 59, 0.45)", textClass: "text-[#F8FAFC]" };
  }

  const ratio =
    maxPositive > 0 && rawMetric > 0 ? Math.min(1, Math.sqrt(rawMetric / maxPositive)) : 0;

  if (metric === "iv") {
    if (rawMetric <= 0) {
      return { backgroundColor: "rgba(20, 28, 46, 0.45)", textClass: "text-[#64748B]" };
    }
    if (ratio < 0.5) {
      const alpha = 0.1 + ratio * 0.42;
      return {
        backgroundColor: `rgba(98, 95, 255, ${alpha.toFixed(3)})`,
        textClass: "text-[#E0E7FF]",
      };
    }
    const alpha = 0.14 + (ratio - 0.5) * 0.6;
    return {
      backgroundColor: `rgba(245, 158, 11, ${alpha.toFixed(3)})`,
      textClass: "text-[#FEF3C7]",
    };
  }

  if (rawMetric <= 0) {
    return { backgroundColor: "rgba(8, 12, 23, 0.65)", textClass: "text-[#64748B]" };
  }

  const alpha = 0.08 + ratio * 0.36;
  if (side === "call") {
    return {
      backgroundColor: `rgba(0, 210, 148, ${alpha.toFixed(3)})`,
      textClass: ratio > 0.55 ? "text-[#ECFDF5]" : "text-[#A7F3D0]",
    };
  }
  return {
    backgroundColor: `rgba(255, 102, 127, ${alpha.toFixed(3)})`,
    textClass: ratio > 0.55 ? "text-[#FFF1F2]" : "text-[#FECDD3]",
  };
}

export const ChainHeatmap: React.FC<ChainHeatmapProps> = ({
  rows,
  spotPrice,
  selectedOptionInsCode,
  onSelectOption,
}) => {
  const [metric, setMetric] = useState<HeatmapMetric>("value");
  const [side, setSide] = useState<HeatmapSide>("call");

  const { expiries, strikes, matrix, nearestSpotStrike, maxPositive, maxAbsBs } = useMemo(() => {
    const expiryMap = new Map<number, number>();
    const strikeSet = new Set<number>();
    const cellMap = new Map<string, CellSnapshot>();

    let maxPos = 0;
    let maxBs = 0;

    for (const item of rows) {
      const { row } = item;
      if (!expiryMap.has(row.end_date)) {
        expiryMap.set(row.end_date, row.dte);
      }
      if (Number.isFinite(row.strike_price) && row.strike_price > 0) {
        strikeSet.add(row.strike_price);
      }
      const cell = extractCell(item, side, metric);
      if (cell) {
        cellMap.set(`${row.strike_price}_${row.end_date}`, cell);
        if (cell.rawMetric !== null && Number.isFinite(cell.rawMetric)) {
          if (metric === "bs") {
            const clamped = Math.min(200, Math.abs(cell.rawMetric));
            if (clamped > maxBs) maxBs = clamped;
          } else if (cell.rawMetric > maxPos) {
            maxPos = cell.rawMetric;
          }
        }
      }
    }

    const sortedExpiries = Array.from(expiryMap.entries()).sort((a, b) => a[0] - b[0]);
    const sortedStrikes = Array.from(strikeSet.values()).sort((a, b) => a - b);

    let closestStrike: number | null = null;
    if (spotPrice > 0 && sortedStrikes.length > 0) {
      let bestDist = Infinity;
      for (const k of sortedStrikes) {
        const d = Math.abs(k - spotPrice);
        if (d < bestDist) {
          bestDist = d;
          closestStrike = k;
        }
      }
    }

    return {
      expiries: sortedExpiries,
      strikes: sortedStrikes,
      matrix: cellMap,
      nearestSpotStrike: closestStrike,
      maxPositive: maxPos,
      maxAbsBs: maxBs,
    };
  }, [rows, side, metric, spotPrice]);

  return (
    <div data-testid="chain-heatmap" className="min-w-0 max-w-full">
      {/* Heatmap Controls */}
      <div className="px-3 py-2 border-b border-[#1E293B]/85 bg-[#080C17]/70 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            value={metric}
            items={METRIC_ITEMS}
            onChange={setMetric}
            ariaLabel="شاخص رنگ‌بندی نقشه حرارتی"
          />
          <SegmentedControl
            value={side}
            items={SIDE_ITEMS}
            onChange={setSide}
            ariaLabel="سمت قرارداد در نقشه حرارتی"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[#90A1B9]">
          {metric === "bs" ? (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#00D294]/60 inline-block" />
                ارزان‌تر از BS
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#FF667F]/60 inline-block" />
                گران‌تر از BS
              </span>
            </>
          ) : metric === "iv" ? (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#625FFF]/60 inline-block" />
                نوسان پایین
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]/70 inline-block" />
                نوسان بالا
              </span>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span>شدت کمتر</span>
              <span
                className={`w-10 h-2 rounded-full inline-block ${
                  side === "call"
                    ? "bg-gradient-to-l from-[#00D294] to-[#00D294]/10"
                    : "bg-gradient-to-l from-[#FF667F] to-[#FF667F]/10"
                }`}
              />
              <span>بیشترین مقدار</span>
            </span>
          )}
        </div>
      </div>

      {/* 2D Matrix */}
      {strikes.length === 0 || expiries.length === 0 ? (
        <div className="py-10 text-center text-[11.5px] text-[#64748B]">
          قراردادی برای نمایش نقشه حرارتی با فیلترهای فعلی یافت نشد
        </div>
      ) : (
        <div className="w-full max-w-full overflow-x-auto max-h-[480px] overflow-y-auto">
          <table className="w-full text-[11px] text-center border-collapse t-num min-w-[460px]">
            <thead className="sticky top-0 z-10 bg-[#141C2E]">
              <tr className="border-b border-[#1E293B] text-[#90A1B9] whitespace-nowrap">
                <th className="py-2 px-2.5 bg-[#141C2E] border-l border-[#1E293B] text-[#F8FAFC] font-bold sticky right-0 z-20 min-w-[105px]">
                  قیمت اعمال
                </th>
                {expiries.map(([endDate, dte]) => (
                  <th
                    key={endDate}
                    className="py-2 px-2 font-medium border-l border-[#1E293B]/60 min-w-[102px]"
                  >
                    <div className="text-[#F8FAFC]">
                      <bdi dir="ltr">{formatJalaliDate(endDate)}</bdi>
                    </div>
                    <div className="text-[10px] text-[#90A1B9]">
                      (<bdi dir="ltr">{dte}</bdi> روز)
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {strikes.map((strike) => {
                const isSpotRow = nearestSpotStrike === strike;
                return (
                  <tr
                    key={strike}
                    className={`border-b ${
                      isSpotRow ? "border-[#2DD4BF]/55 bg-[#2DD4BF]/[0.05]" : "border-[#1E293B]/60"
                    }`}
                  >
                    <th
                      scope="row"
                      className={`py-1.5 px-2.5 border-l border-[#1E293B] sticky right-0 z-[5] font-bold whitespace-nowrap ${
                        isSpotRow
                          ? "bg-[#0B2228] text-[#2DD4BF]"
                          : "bg-[#141C2E]/95 text-[#F8FAFC]"
                      }`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <bdi dir="ltr">{formatInt(strike)}</bdi>
                        {isSpotRow && (
                          <span className="px-1 py-0 text-[9.5px] rounded bg-[#2DD4BF]/15 border border-[#2DD4BF]/40 text-[#2DD4BF] font-semibold">
                            پایه
                          </span>
                        )}
                      </div>
                    </th>

                    {expiries.map(([endDate]) => {
                      const cell = matrix.get(`${strike}_${endDate}`);
                      if (!cell) {
                        return (
                          <td
                            key={`${strike}_${endDate}`}
                            className="p-1 border-l border-[#1E293B]/40 text-[#475569] bg-[#080C17]/40"
                          >
                            —
                          </td>
                        );
                      }

                      const isSelected = cell.insCode === selectedOptionInsCode;
                      const { backgroundColor, textClass } = computeCellColors(
                        cell.rawMetric,
                        maxPositive,
                        maxAbsBs,
                        metric,
                        side
                      );
                      const valInfo = formatValueRials(cell.tradeValue);

                      return (
                        <td
                          key={`${strike}_${endDate}`}
                          className="p-1 border-l border-[#1E293B]/50 align-middle"
                        >
                          <MetricTooltip
                            disableClickToggle
                            title={cell.symbol}
                            content={
                              <div className="space-y-1 text-[11px]">
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-[#90A1B9]">قیمت مبنا:</span>
                                  <span>
                                    <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                                      {cell.price > 0 ? formatInt(cell.price) : "—"}
                                    </bdi>{" "}
                                    {cell.price > 0 ? "ریال" : ""}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-[#90A1B9]">ارزش معاملات:</span>
                                  <span>
                                    <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                                      {valInfo.num}
                                    </bdi>{" "}
                                    {valInfo.unit}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-[#90A1B9]">موقعیت باز:</span>
                                  <bdi dir="ltr" className="text-[#F59E0B] font-medium">
                                    {formatInt(cell.oi)}
                                  </bdi>
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-[#90A1B9]">نوسان ضمنی (IV):</span>
                                  <bdi dir="ltr" className="text-[#CBD5E1] font-medium">
                                    {cell.iv !== null ? `${Math.round(cell.iv * 100)}%` : "—"}
                                  </bdi>
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-[#90A1B9]">اختلاف بلک‌شولز:</span>
                                  <bdi dir="ltr" className="text-[#00D294] font-medium">
                                    {formatBsDiffPct(cell.bsDiffPct)}
                                  </bdi>
                                </div>
                              </div>
                            }
                            className="block w-full"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectOption(cell.insCode, cell.symbol)}
                              style={{ backgroundColor }}
                              className={`w-full min-h-[40px] px-1.5 py-1 rounded-md border transition-all cursor-pointer flex flex-col items-center justify-center leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294] ${
                                isSelected
                                  ? "border-[#00D294] ring-2 ring-[#00D294] shadow-[0_0_12px_-2px_rgba(0,210,148,0.6)]"
                                  : "border-[#1E293B]/70 hover:border-[#00D294]/60"
                              }`}
                            >
                              <span className={`font-semibold text-[11px] ${textClass}`}>
                                <bdi dir="ltr">{cell.displayText}</bdi>
                              </span>
                              <span className="text-[9.5px] text-[#90A1B9] truncate max-w-[88px]">
                                {cell.symbol}
                              </span>
                            </button>
                          </MetricTooltip>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
