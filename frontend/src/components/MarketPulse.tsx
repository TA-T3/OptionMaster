import React, { useMemo, useState } from "react";
import { ScreenerContract } from "../types";
import {
  formatCompactCount,
  formatInt,
  formatSignedPct,
  formatValueRials,
} from "../utils/formatters";
import { computeMarketPulse, PulseMoverItem } from "../utils/marketPulse";
import { buildAppUrl, isPlainLeftClick } from "../utils/routerUtils";
import { MetricTooltip } from "./MetricTooltip";
import { RefreshIcon } from "./ui/Icons";
import { SegmentedControl, SegmentedItem } from "./ui/SegmentedControl";

interface MarketPulseProps {
  items: ScreenerContract[];
  loading: boolean;
  error: string | null;
  activeUaHv: number;
  riskFreeRate: number;
  onRefresh: () => void;
  onSelectUnderlying: (uaInsCode: string, uaSymbol: string) => void;
  onSelectContract: (
    uaInsCode: string,
    uaSymbol: string,
    insCode: string,
    symbol: string
  ) => void;
}

type BreadthTarget = "options" | "underlyings";
type ConcentrationScale = "log" | "linear";

const BREADTH_ITEMS: Array<SegmentedItem<BreadthTarget>> = [
  { value: "options", label: "قراردادهای اختیار" },
  { value: "underlyings", label: "دارایی‌های پایه" },
];

const SCALE_ITEMS: Array<SegmentedItem<ConcentrationScale>> = [
  { value: "log", label: "لگاریتمی" },
  { value: "linear", label: "خطی" },
];

function formatCappedChangePct(pct: number): string {
  if (!Number.isFinite(pct)) return "0.0%";
  if (pct > 999) return "> +999%";
  if (pct < -999) return "< -999%";
  return formatSignedPct(pct, 1);
}

export const MarketPulse: React.FC<MarketPulseProps> = ({
  items,
  loading,
  error,
  activeUaHv,
  riskFreeRate,
  onRefresh,
  onSelectUnderlying,
  onSelectContract,
}) => {
  const [breadthTarget, setBreadthTarget] = useState<BreadthTarget>("options");
  const [concentrationScale, setConcentrationScale] = useState<ConcentrationScale>("log");

  const report = useMemo(
    () =>
      computeMarketPulse(items, {
        riskFreeRate,
        histVolatility: activeUaHv,
      }),
    [items, riskFreeRate, activeUaHv]
  );

  const breadth =
    breadthTarget === "options" ? report.optionBreadth : report.underlyingBreadth;
  const maxHistCount = Math.max(1, ...report.histogram.map((b) => b.count));
  const maxUnderlyingVal = Math.max(1, ...report.topUnderlyings.map((u) => u.totalValue));
  const maxUnderlyingLogVal = Math.max(
    0.001,
    ...report.topUnderlyings.map((u) => Math.log10(u.totalValue + 1))
  );

  const totalMarketValFmt = formatValueRials(report.callPutSummary.totalValue);
  const callValFmt = formatValueRials(report.callPutSummary.callValue);
  const putValFmt = formatValueRials(report.callPutSummary.putValue);

  const callValShare =
    report.callPutSummary.totalValue > 0
      ? (report.callPutSummary.callValue / report.callPutSummary.totalValue) * 100
      : 50;
  const putValShare = 100 - callValShare;

  const callOiShare =
    report.callPutSummary.totalOi > 0
      ? (report.callPutSummary.callOi / report.callPutSummary.totalOi) * 100
      : 50;
  const putOiShare = 100 - callOiShare;

  const renderMoverRow = (m: PulseMoverItem, idx: number, emphasize: "value" | "gain" | "loss") => {
    const href = buildAppUrl("/", { u: m.uaSymbol, o: m.symbol });
    const valFmt = formatValueRials(m.value);
    const isCall = m.optionType === "call";
    const pctColor =
      m.changePct > 0
        ? "text-[#00D294]"
        : m.changePct < 0
        ? "text-[#FF667F]"
        : "text-[#90A1B9]";

    return (
      <a
        key={m.insCode}
        href={href}
        onClick={(e) => {
          if (isPlainLeftClick(e)) {
            e.preventDefault();
            onSelectContract(m.uaInsCode, m.uaSymbol, m.insCode, m.symbol);
          }
        }}
        className="flex items-center justify-between gap-2 px-2.5 py-2 min-h-[42px] rounded-md bg-[#080C17] border border-[#1E293B]/75 hover:border-[#00D294]/45 hover:bg-[#141C2E]/80 transition-colors text-[11.5px] t-num"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10.5px] text-[#64748B] w-4 text-center shrink-0">
            {idx + 1}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`font-semibold truncate ${
                  isCall ? "text-[#00D294]" : "text-[#FF667F]"
                }`}
              >
                {m.symbol}
              </span>
              <span className="text-[10px] px-1 py-0 rounded bg-[#141C2E] border border-[#1E293B] text-[#CBD5E1]">
                {m.uaSymbol}
              </span>
            </div>
            <div className="text-[10px] text-[#90A1B9] flex items-center gap-2">
              <span>
                آخرین: <bdi dir="ltr" className="text-[#CBD5E1]">{formatInt(m.lastPrice)}</bdi>
              </span>
              <span>·</span>
              <span>
                ارزش: <bdi dir="ltr" className="text-[#CBD5E1]">{valFmt.num}</bdi> {valFmt.unit}
              </span>
            </div>
          </div>
        </div>

        <div className="text-left shrink-0">
          {emphasize === "value" ? (
            <>
              <div className="font-semibold text-[#F8FAFC]">
                <bdi dir="ltr">{valFmt.num}</bdi>{" "}
                <span className="text-[10px] text-[#90A1B9] font-normal">{valFmt.unit}</span>
              </div>
              <div className={`text-[10.5px] font-medium ${pctColor}`}>
                <bdi dir="ltr" className="inline-block">
                  {formatCappedChangePct(m.changePct)}
                </bdi>
              </div>
            </>
          ) : (
            <>
              <div className={`font-bold text-[12px] ${pctColor}`}>
                <bdi dir="ltr" className="inline-block">
                  {formatCappedChangePct(m.changePct)}
                </bdi>
              </div>
              <div className="text-[10px] text-[#90A1B9]">
                حجم <bdi dir="ltr">{formatCompactCount(m.volume)}</bdi>
              </div>
            </>
          )}
        </div>
      </a>
    );
  };

  return (
    <div
      data-testid="market-pulse-page"
      className="bg-[#0E1422] p-3 space-y-3 min-w-0 max-w-full"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#1E293B]/85">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-[14px] font-bold text-[#F8FAFC]">نبض کل بازار اختیار معامله</h2>
          <span className="px-2 py-0.5 rounded-md bg-[#080C17] border border-[#1E293B] text-[11px] text-[#90A1B9] t-num">
            قراردادهای معامله‌شده:{" "}
            <strong className="text-[#F8FAFC]">{formatInt(report.tradedContractsCount)}</strong> از{" "}
            {formatInt(report.totalContracts)} ·{" "}
            <strong className="text-[#2DD4BF]">{formatInt(report.underlyingsCount)}</strong> دارایی پایه
          </span>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="min-h-[40px] md:min-h-0 md:h-7 px-2.5 bg-[#080C17] border border-[#1E293B] hover:border-[#00D294]/45 rounded-md text-[11px] text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors"
        >
          <RefreshIcon className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#00D294]" : ""}`} />
          <span>بروزرسانی نبض بازار</span>
        </button>
      </div>

      {error && (
        <div className="px-3 py-2 rounded-md bg-[#FF667F]/10 border border-[#FF667F]/35 text-[11.5px] text-[#FF667F]">
          خطا در دریافت داده‌های بازار: {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="py-16 text-center text-[12px] text-[#90A1B9] flex items-center justify-center gap-2">
          <span className="inline-block w-4 h-4 rounded-full border-2 border-[#00D294] border-t-transparent animate-spin" />
          <span>در حال بارگذاری تصویر لحظه‌ای کل بازار اختیار معامله...</span>
        </div>
      ) : (
        <>
          {/* Row 1: Market Breadth Card */}
          <section
            data-testid="pulse-breadth-card"
            className="bg-[#080C17] border border-[#1E293B]/85 rounded-lg p-3 space-y-2.5 min-w-0 max-w-full"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-[12.5px] font-semibold text-[#F8FAFC]">
                  توازن نمادهای مثبت و منفی
                </h3>
                <MetricTooltip
                  title="پهنای بازار (Market Breadth)"
                  content="نسبت تعداد قراردادها یا دارایی‌های پایه با بازده روزانه مثبت به منفی؛ نشان‌دهنده جو غالب صعودی یا نزولی در کل بازار است."
                >
                  <span className="text-[10.5px] text-[#90A1B9] underline decoration-dotted underline-offset-[3px] decoration-current/40">
                    راهنما
                  </span>
                </MetricTooltip>
              </div>
              <SegmentedControl
                value={breadthTarget}
                items={BREADTH_ITEMS}
                onChange={setBreadthTarget}
                ariaLabel="مبنای محاسبه پهنای بازار"
              />
            </div>

            <div className="w-full h-7 rounded-md overflow-hidden bg-[#141C2E] border border-[#1E293B] flex text-[11px] font-semibold t-num">
              {breadth.positivePct > 0 && (
                <div
                  style={{ width: `${breadth.positivePct}%` }}
                  className="bg-[#00D294]/85 text-[#040710] flex items-center justify-center overflow-hidden transition-all duration-300"
                >
                  {breadth.positivePct >= 10 && (
                    <bdi dir="ltr">{breadth.positivePct.toFixed(0)}%</bdi>
                  )}
                </div>
              )}
              {breadth.unchangedPct > 0 && (
                <div
                  style={{ width: `${breadth.unchangedPct}%` }}
                  className="bg-[#334155] text-[#F8FAFC] flex items-center justify-center overflow-hidden transition-all duration-300"
                >
                  {breadth.unchangedPct >= 10 && (
                    <bdi dir="ltr">{breadth.unchangedPct.toFixed(0)}%</bdi>
                  )}
                </div>
              )}
              {breadth.negativePct > 0 && (
                <div
                  style={{ width: `${breadth.negativePct}%` }}
                  className="bg-[#FF667F]/85 text-[#040710] flex items-center justify-center overflow-hidden transition-all duration-300"
                >
                  {breadth.negativePct >= 10 && (
                    <bdi dir="ltr">{breadth.negativePct.toFixed(0)}%</bdi>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] t-num">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-[#00D294]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#00D294] inline-block" />
                  <span>مثبت:</span>
                  <strong className="font-bold">{formatInt(breadth.positive)}</strong>
                  <span className="text-[#90A1B9]">
                    (<bdi dir="ltr">{breadth.positivePct.toFixed(1)}%</bdi>)
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#475569] inline-block" />
                  <span>بدون تغییر:</span>
                  <strong className="font-semibold">{formatInt(breadth.unchanged)}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#FF667F]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#FF667F] inline-block" />
                  <span>منفی:</span>
                  <strong className="font-bold">{formatInt(breadth.negative)}</strong>
                  <span className="text-[#90A1B9]">
                    (<bdi dir="ltr">{breadth.negativePct.toFixed(1)}%</bdi>)
                  </span>
                </span>
              </div>
              <span className="text-[#64748B] text-[10.5px]">
                مجموع بررسی‌شده: {formatInt(breadth.total)}
              </span>
            </div>
          </section>

          {/* Row 2: 9-Bucket Histogram (Right) + Call vs Put Balance (Left) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <section
              data-testid="pulse-histogram-card"
              className="lg:col-span-7 bg-[#080C17] border border-[#1E293B]/85 rounded-lg p-3 flex flex-col justify-between min-w-0 max-w-full"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-[12.5px] font-semibold text-[#F8FAFC]">
                  هیستوگرام توزیع درصد تغییر قراردادها
                </h3>
                <span className="text-[10.5px] text-[#90A1B9]">
                  ۹ بازه تغییر روزانه روی قراردادهای فعال
                </span>
              </div>

              <div className="w-full max-w-full overflow-x-auto pb-1">
                <div
                  dir="ltr"
                  className="grid grid-cols-9 gap-1.5 items-end min-w-[460px] h-44 pt-5 px-1"
                >
                  {report.histogram.map((bucket) => {
                    const barHeightPct =
                      bucket.count > 0 ? Math.max(8, (bucket.count / maxHistCount) * 100) : 0;
                    const barColor =
                      bucket.tone === "bull"
                        ? "bg-[#00D294]/80 border-[#00D294]"
                        : bucket.tone === "bear"
                        ? "bg-[#FF667F]/80 border-[#FF667F]"
                        : "bg-[#475569]/80 border-[#64748B]";
                    const labelColor =
                      bucket.tone === "bull"
                        ? "text-[#00D294]"
                        : bucket.tone === "bear"
                        ? "text-[#FF667F]"
                        : "text-[#90A1B9]";

                    return (
                      <MetricTooltip
                        key={bucket.id}
                        title={bucket.label}
                        content={
                          <>
                            تعداد{" "}
                            <bdi dir="ltr" className="text-[#F8FAFC] font-semibold">
                              {formatInt(bucket.count)}
                            </bdi>{" "}
                            قرارداد ({" "}
                            <bdi dir="ltr" className="text-[#CBD5E1]">
                              {bucket.pct.toFixed(1)}%
                            </bdi>{" "}
                            از کل قراردادهای معامله‌شده)
                          </>
                        }
                        className="flex flex-col items-center justify-end h-full min-w-0"
                      >
                        <div className="w-full h-full flex flex-col items-center justify-end gap-1 t-num">
                          <span className={`text-[10px] font-semibold ${labelColor}`}>
                            {formatInt(bucket.count)}
                          </span>
                          <div className="w-full flex-1 flex items-end justify-center">
                            <div
                              style={{ height: `${barHeightPct}%` }}
                              className={`w-full max-w-[34px] rounded-t-sm border-t transition-all duration-300 ${
                                bucket.count > 0 ? barColor : "bg-[#141C2E] border-[#1E293B] h-[2px]"
                              }`}
                            />
                          </div>
                          <span className="text-[9.5px] text-[#90A1B9] whitespace-nowrap pt-1 border-t border-[#1E293B] w-full text-center">
                            {bucket.shortLabel}
                          </span>
                        </div>
                      </MetricTooltip>
                    );
                  })}
                </div>
              </div>
            </section>

            <section
              data-testid="pulse-callput-card"
              className="lg:col-span-5 bg-[#080C17] border border-[#1E293B]/85 rounded-lg p-3 flex flex-col justify-between gap-3 min-w-0 max-w-full t-num"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[12.5px] font-semibold text-[#F8FAFC]">
                  توازن اختیار خرید (Call) در برابر فروش (Put)
                </h3>
                <span className="text-[10.5px] text-[#90A1B9]">کل بازار</span>
              </div>

              {/* 4 KPI Mini Grid */}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="bg-[#0E1422] border border-[#1E293B] rounded-md px-2.5 py-2">
                  <div className="text-[10px] text-[#90A1B9]">کل ارزش معاملات اختیار</div>
                  <div className="text-[12.5px] font-bold text-[#F8FAFC] mt-0.5">
                    <bdi dir="ltr">{totalMarketValFmt.num}</bdi>{" "}
                    <span className="text-[10.5px] font-normal text-[#90A1B9]">
                      {totalMarketValFmt.unit}
                    </span>
                  </div>
                </div>

                <div className="bg-[#0E1422] border border-[#1E293B] rounded-md px-2.5 py-2">
                  <div className="text-[10px] text-[#90A1B9]">میانگین وزنی IV کل بازار</div>
                  <div className="text-[12.5px] font-bold text-[#2DD4BF] mt-0.5">
                    {report.callPutSummary.weightedMarketIv !== null ? (
                      <bdi dir="ltr">
                        {Math.round(report.callPutSummary.weightedMarketIv * 100)}%
                      </bdi>
                    ) : (
                      "—"
                    )}
                  </div>
                </div>

                <div className="bg-[#0E1422] border border-[#1E293B] rounded-md px-2.5 py-2">
                  <div className="text-[10px] text-[#90A1B9]">نسبت Put/Call (م.باز)</div>
                  <div className="text-[12.5px] font-bold text-[#625FFF] mt-0.5">
                    {report.callPutSummary.pcrOi !== null ? (
                      <bdi dir="ltr">{report.callPutSummary.pcrOi.toFixed(2)}</bdi>
                    ) : (
                      "—"
                    )}
                  </div>
                </div>

                <div className="bg-[#0E1422] border border-[#1E293B] rounded-md px-2.5 py-2">
                  <div className="text-[10px] text-[#90A1B9]">نسبت Put/Call (ارزش)</div>
                  <div className="text-[12.5px] font-bold text-[#F59E0B] mt-0.5">
                    {report.callPutSummary.pcrValue !== null ? (
                      <bdi dir="ltr">{report.callPutSummary.pcrValue.toFixed(2)}</bdi>
                    ) : (
                      "—"
                    )}
                  </div>
                </div>
              </div>

              {/* Comparative Value & OI Bars */}
              <div className="space-y-2.5 text-[11px]">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[#00D294]">
                      ارزش Call:{" "}
                      <strong>
                        <bdi dir="ltr">{callValFmt.num}</bdi> {callValFmt.unit}
                      </strong>
                    </span>
                    <span className="text-[#FF667F]">
                      ارزش Put:{" "}
                      <strong>
                        <bdi dir="ltr">{putValFmt.num}</bdi> {putValFmt.unit}
                      </strong>
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full overflow-hidden bg-[#141C2E] flex">
                    <div style={{ width: `${callValShare}%` }} className="bg-[#00D294]" />
                    <div style={{ width: `${putValShare}%` }} className="bg-[#FF667F]" />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[#00D294]">
                      م.باز Call:{" "}
                      <strong>
                        <bdi dir="ltr">{formatCompactCount(report.callPutSummary.callOi)}</bdi>
                      </strong>
                    </span>
                    <span className="text-[#FF667F]">
                      م.باز Put:{" "}
                      <strong>
                        <bdi dir="ltr">{formatCompactCount(report.callPutSummary.putOi)}</bdi>
                      </strong>
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full overflow-hidden bg-[#141C2E] flex">
                    <div style={{ width: `${callOiShare}%` }} className="bg-[#00D294]" />
                    <div style={{ width: `${putOiShare}%` }} className="bg-[#FF667F]" />
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Row 3: Top 10 Underlyings Concentration Chart (#625FFF Indigo) */}
          <section
            data-testid="pulse-top-underlyings-card"
            className="bg-[#080C17] border border-[#1E293B]/85 rounded-lg p-3 min-w-0 max-w-full"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-[12.5px] font-semibold text-[#F8FAFC]">
                  تمرکز ارزش معاملات اختیار روی ۱۰ دارایی پایه برتر
                </h3>
                <span className="text-[10.5px] text-[#90A1B9]">(بر حسب میلیارد ریال)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <SegmentedControl
                  value={concentrationScale}
                  items={SCALE_ITEMS}
                  onChange={setConcentrationScale}
                  ariaLabel="مقیاس محور عمودی تمرکز ارزش معاملات"
                />
                <span className="text-[10.5px] text-[#90A1B9]">
                  برای باز کردن زنجیره هر دارایی روی ستون کلیک کنید
                </span>
              </div>
            </div>

            {report.topUnderlyings.length === 0 ? (
              <div className="py-8 text-center text-[11.5px] text-[#64748B]">
                داده‌ای برای نمایش تمرکز دارایی‌های پایه موجود نیست
              </div>
            ) : (
              <div className="w-full max-w-full overflow-x-auto pb-1">
                <div
                  className="grid gap-2 items-end min-w-[540px] h-48 pt-6 px-1"
                  style={{
                    gridTemplateColumns: `repeat(${report.topUnderlyings.length}, minmax(0, 1fr))`,
                  }}
                >
                  {report.topUnderlyings.map((ua) => {
                    const ratio =
                      ua.totalValue > 0
                        ? concentrationScale === "log"
                          ? Math.log10(ua.totalValue + 1) / maxUnderlyingLogVal
                          : ua.totalValue / maxUnderlyingVal
                        : 0;
                    const barHeightPct = ua.totalValue > 0 ? Math.max(8, ratio * 100) : 0;
                    const valueBillion = ua.totalValue / 1e9;
                    const href = buildAppUrl("/", { u: ua.uaSymbol });

                    return (
                      <a
                        key={ua.uaInsCode}
                        href={href}
                        onClick={(e) => {
                          if (isPlainLeftClick(e)) {
                            e.preventDefault();
                            onSelectUnderlying(ua.uaInsCode, ua.uaSymbol);
                          }
                        }}
                        title={`${ua.uaSymbol}: ${valueBillion.toFixed(1)} میلیارد ریال (${ua.sharePct.toFixed(1)}% سهم کل)`}
                        className="group h-full flex flex-col items-center justify-end gap-1 min-w-0 cursor-pointer t-num"
                      >
                        <span className="text-[10px] font-semibold text-[#A5B4FC] group-hover:text-[#F8FAFC] transition-colors">
                          <bdi dir="ltr">{valueBillion.toFixed(1)}B</bdi>
                        </span>
                        <div className="w-full flex-1 flex items-end justify-center">
                          <div
                            style={{ height: `${barHeightPct}%` }}
                            className="w-full max-w-[44px] rounded-t-md bg-[#625FFF]/80 group-hover:bg-[#625FFF] border-t-2 border-[#818CF8] shadow-[0_0_16px_-6px_rgba(98,95,255,0.6)] transition-all duration-200"
                          />
                        </div>
                        <div className="w-full text-center pt-1.5 border-t border-[#1E293B]">
                          <div className="text-[11px] font-semibold text-[#F8FAFC] group-hover:text-[#00D294] truncate transition-colors">
                            {ua.uaSymbol}
                          </div>
                          <div className="text-[9.5px] text-[#90A1B9]">
                            <bdi dir="ltr">{ua.sharePct.toFixed(0)}%</bdi>
                          </div>
                        </div>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Row 4: Top Movers (3 Compact Cards) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <section
              data-testid="pulse-top-value-card"
              className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg p-3 space-y-2 min-w-0 max-w-full"
            >
              <h3 className="text-[12px] font-semibold text-[#F8FAFC] flex items-center justify-between">
                <span>پرارزش‌ترین قراردادها</span>
                <span className="text-[10px] text-[#90A1B9]">ارزش معاملات امروز</span>
              </h3>
              <div className="space-y-1.5">
                {report.topByValue.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-[#64748B]">موردی یافت نشد</div>
                ) : (
                  report.topByValue.map((m, i) => renderMoverRow(m, i, "value"))
                )}
              </div>
            </section>

            <section
              data-testid="pulse-top-gainers-card"
              className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg p-3 space-y-2 min-w-0 max-w-full"
            >
              <h3 className="text-[12px] font-semibold text-[#00D294] flex items-center justify-between">
                <span>بیشترین رشد امروز</span>
                <span className="text-[10px] text-[#90A1B9]">ارزش ≥ ۵۰M ریال</span>
              </h3>
              <div className="space-y-1.5">
                {report.topGainers.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-[#64748B]">موردی یافت نشد</div>
                ) : (
                  report.topGainers.map((m, i) => renderMoverRow(m, i, "gain"))
                )}
              </div>
            </section>

            <section
              data-testid="pulse-top-losers-card"
              className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg p-3 space-y-2 min-w-0 max-w-full"
            >
              <h3 className="text-[12px] font-semibold text-[#FF667F] flex items-center justify-between">
                <span>بیشترین افت امروز</span>
                <span className="text-[10px] text-[#90A1B9]">ارزش ≥ ۵۰M ریال</span>
              </h3>
              <div className="space-y-1.5">
                {report.topLosers.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-[#64748B]">موردی یافت نشد</div>
                ) : (
                  report.topLosers.map((m, i) => renderMoverRow(m, i, "loss"))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
