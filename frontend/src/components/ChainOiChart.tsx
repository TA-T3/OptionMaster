import React, { useMemo, useState } from "react";
import { OptionChainRow } from "../types";
import { TargetMaturityInfo } from "../utils/chainInsights";
import { formatCompactCount, formatInt, formatJalaliDate } from "../utils/formatters";
import { SegmentedControl, SegmentedItem } from "./ui/SegmentedControl";

type OiChartMetric = "oi" | "volume";

interface ChainOiChartProps {
  rows: OptionChainRow[];
  targetMaturity: TargetMaturityInfo | null;
  maxPainStrike: number | null;
  nearestSpotStrike: number | null;
  spotPrice: number;
  selectedOptionInsCode: string | null;
  onSelectOption: (insCode: string, symbol: string) => void;
}

const CHART_METRIC_ITEMS: Array<SegmentedItem<OiChartMetric>> = [
  { value: "oi", label: "موقعیت باز (OI)" },
  { value: "volume", label: "حجم معاملات امروز" },
];

export const ChainOiChart: React.FC<ChainOiChartProps> = ({
  rows,
  targetMaturity,
  maxPainStrike,
  nearestSpotStrike,
  spotPrice,
  selectedOptionInsCode,
  onSelectOption,
}) => {
  const [barMetric, setBarMetric] = useState<OiChartMetric>("oi");

  const { sortedRows, maxBarValue } = useMemo(() => {
    const sorted = [...rows].sort((a, b) => a.strike_price - b.strike_price);
    let maxVal = 0;
    for (const r of sorted) {
      const cVal =
        barMetric === "oi"
          ? Math.max(0, Number(r.call_oi) || 0)
          : Math.max(0, Number(r.call_volume) || 0);
      const pVal =
        barMetric === "oi"
          ? Math.max(0, Number(r.put_oi) || 0)
          : Math.max(0, Number(r.put_volume) || 0);
      if (cVal > maxVal) maxVal = cVal;
      if (pVal > maxVal) maxVal = pVal;
    }
    return { sortedRows: sorted, maxBarValue: maxVal };
  }, [rows, barMetric]);

  return (
    <div data-testid="chain-oi-chart" className="min-w-0 max-w-full">
      {/* Top Bar */}
      <div className="px-3 py-2 border-b border-[#1E293B]/85 bg-[#080C17]/70 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            value={barMetric}
            items={CHART_METRIC_ITEMS}
            onChange={setBarMetric}
            ariaLabel="شاخص نمودار توزیع موقعیت باز یا حجم"
          />
          {targetMaturity && (
            <span className="text-[11px] text-[#90A1B9] t-num whitespace-nowrap">
              سررسید:{" "}
              <strong className="text-[#F8FAFC]">
                <bdi dir="ltr">{formatJalaliDate(targetMaturity.endDate)}</bdi>
              </strong>{" "}
              (<bdi dir="ltr">{targetMaturity.dte}</bdi> روز)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[#90A1B9]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#FF667F] inline-block" />
            اختیار فروش (Put)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#00D294] inline-block" />
            اختیار خرید (Call)
          </span>
          {spotPrice > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-[#2DD4BF]/15 border border-[#2DD4BF]/40 text-[#2DD4BF] text-[10px]">
              پایه
            </span>
          )}
          {maxPainStrike !== null && (
            <span className="px-1.5 py-0.5 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B] text-[10px]">
              Max Pain
            </span>
          )}
        </div>
      </div>

      {/* Diverging Horizontal Bar Chart */}
      {sortedRows.length === 0 ? (
        <div className="py-10 text-center text-[11.5px] text-[#64748B]">
          داده‌ای برای نمایش توزیع موقعیت باز در سررسید انتخاب‌شده یافت نشد
        </div>
      ) : (
        <div className="w-full max-w-full overflow-x-auto max-h-[480px] overflow-y-auto px-2 sm:px-3 py-2">
          <div className="min-w-[340px]">
            {/* Column Headers (LTR spatial: Put on left | Strike center | Call on right) */}
            <div
              dir="ltr"
              className="grid grid-cols-[minmax(0,1fr)_98px_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_160px_minmax(0,1fr)] items-center pb-2 mb-1.5 border-b border-[#1E293B] text-[11px] font-semibold"
            >
              <div className="text-right pr-2 text-[#FF667F]">
                <bdi dir="rtl">اختیار فروش (Put)</bdi>
              </div>
              <div className="text-center text-[#90A1B9]">
                <bdi dir="rtl">قیمت اعمال</bdi>
              </div>
              <div className="text-left pl-2 text-[#00D294]">
                <bdi dir="rtl">اختیار خرید (Call)</bdi>
              </div>
            </div>

            <div className="space-y-1 t-num">
              {sortedRows.map((row) => {
                const putVal =
                  barMetric === "oi"
                    ? Math.max(0, Number(row.put_oi) || 0)
                    : Math.max(0, Number(row.put_volume) || 0);
                const callVal =
                  barMetric === "oi"
                    ? Math.max(0, Number(row.call_oi) || 0)
                    : Math.max(0, Number(row.call_volume) || 0);

                const putPct = maxBarValue > 0 ? Math.min(100, (putVal / maxBarValue) * 100) : 0;
                const callPct = maxBarValue > 0 ? Math.min(100, (callVal / maxBarValue) * 100) : 0;

                const isSpotStrike = nearestSpotStrike === row.strike_price;
                const isMaxPain = maxPainStrike === row.strike_price;
                const isPutSelected =
                  row.put_ins_code !== null && row.put_ins_code === selectedOptionInsCode;
                const isCallSelected =
                  row.call_ins_code !== null && row.call_ins_code === selectedOptionInsCode;

                return (
                  <div
                    key={`${row.end_date}_${row.strike_price}`}
                    dir="ltr"
                    className={`grid grid-cols-[minmax(0,1fr)_98px_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_160px_minmax(0,1fr)] items-center rounded-md transition-colors ${
                      isSpotStrike
                        ? "bg-[#2DD4BF]/[0.07]"
                        : isMaxPain
                        ? "bg-[#F59E0B]/[0.06]"
                        : "hover:bg-[#141C2E]/60"
                    }`}
                  >
                    {/* Put side (Left, grows leftward from center spine) */}
                    <div className="pr-1.5 min-w-0">
                      {row.put_ins_code && row.put_symbol ? (
                        <button
                          type="button"
                          onClick={() => onSelectOption(row.put_ins_code!, row.put_symbol!)}
                          className={`w-full min-h-[40px] md:min-h-[34px] px-1.5 py-1 rounded-md flex items-center justify-end gap-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF667F] ${
                            isPutSelected
                              ? "ring-1 ring-[#FF667F] bg-[#FF667F]/15"
                              : "hover:bg-[#141C2E]/80"
                          }`}
                        >
                          <div className="hidden sm:flex items-center gap-1.5 text-[10.5px] shrink-0">
                            <span className="text-[#90A1B9] truncate max-w-[78px]">
                              {row.put_symbol}
                            </span>
                            <span className="text-[#FECDD3] font-medium">
                              {formatInt(putVal)}
                            </span>
                          </div>
                          <div className="flex-1 min-w-[28px] h-5 bg-[#080C17]/80 rounded-sm overflow-hidden flex justify-end items-center relative border border-[#1E293B]/60">
                            <div
                              style={{ width: `${putPct}%` }}
                              className="h-full bg-[#FF667F]/75 rounded-l-sm transition-all duration-200"
                            />
                            <span className="sm:hidden absolute left-1 text-[9.5px] text-[#F8FAFC] font-medium">
                              {formatCompactCount(putVal)}
                            </span>
                          </div>
                        </button>
                      ) : (
                        <div className="min-h-[40px] md:min-h-[34px] flex items-center justify-end px-2 text-[10.5px] text-[#475569]">
                          —
                        </div>
                      )}
                    </div>

                    {/* Central Strike Column */}
                    <div className="px-1 py-1 border-x border-[#1E293B]/80 text-center flex flex-col items-center justify-center gap-0.5">
                      <span
                        className={`text-[11px] font-bold ${
                          isMaxPain
                            ? "text-[#F59E0B]"
                            : isSpotStrike
                            ? "text-[#2DD4BF]"
                            : "text-[#F8FAFC]"
                        }`}
                      >
                        {formatInt(row.strike_price)}
                      </span>
                      {(isSpotStrike || isMaxPain) && (
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {isSpotStrike && (
                            <span className="px-1 py-0 text-[9px] rounded bg-[#2DD4BF]/15 border border-[#2DD4BF]/40 text-[#2DD4BF] font-semibold">
                              <bdi dir="rtl">پایه</bdi>
                            </span>
                          )}
                          {isMaxPain && (
                            <span className="px-1 py-0 text-[9px] rounded bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B] font-semibold">
                              Max Pain
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Call side (Right, grows rightward from center spine) */}
                    <div className="pl-1.5 min-w-0">
                      {row.call_ins_code && row.call_symbol ? (
                        <button
                          type="button"
                          onClick={() => onSelectOption(row.call_ins_code!, row.call_symbol!)}
                          className={`w-full min-h-[40px] md:min-h-[34px] px-1.5 py-1 rounded-md flex items-center justify-start gap-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294] ${
                            isCallSelected
                              ? "ring-1 ring-[#00D294] bg-[#00D294]/15"
                              : "hover:bg-[#141C2E]/80"
                          }`}
                        >
                          <div className="flex-1 min-w-[28px] h-5 bg-[#080C17]/80 rounded-sm overflow-hidden flex justify-start items-center relative border border-[#1E293B]/60">
                            <div
                              style={{ width: `${callPct}%` }}
                              className="h-full bg-[#00D294]/75 rounded-r-sm transition-all duration-200"
                            />
                            <span className="sm:hidden absolute right-1 text-[9.5px] text-[#F8FAFC] font-medium">
                              {formatCompactCount(callVal)}
                            </span>
                          </div>
                          <div className="hidden sm:flex items-center gap-1.5 text-[10.5px] shrink-0">
                            <span className="text-[#A7F3D0] font-medium">
                              {formatInt(callVal)}
                            </span>
                            <span className="text-[#90A1B9] truncate max-w-[78px]">
                              {row.call_symbol}
                            </span>
                          </div>
                        </button>
                      ) : (
                        <div className="min-h-[40px] md:min-h-[34px] flex items-center justify-start px-2 text-[10.5px] text-[#475569]">
                          —
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
