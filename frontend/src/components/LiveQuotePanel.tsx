import React, { useMemo } from "react";
import { InstrumentLiveSnapshot } from "../types";
import {
  formatCompactCount,
  formatHeven,
  formatInt,
  formatJalaliDate,
  formatRange,
  formatSignedDelta,
  formatSignedPct,
  formatValueRials,
} from "../utils/formatters";
import {
  computeOptionAnalytics,
  DEFAULT_ANALYTICS_SETTINGS,
  DEFAULT_HIST_VOLATILITY,
  formatBsDiffPct,
  LiquidityStatus,
  OptionAnalyticsSettings,
  resolveOptionPrice,
} from "../utils/optionAnalytics";
import { isPlainLeftClick } from "../utils/routerUtils";
import { MetricTooltip } from "./MetricTooltip";

interface LiveQuotePanelProps {
  snapshot: InstrumentLiveSnapshot | null;
  fallbackTitle: string;
  accent?: "accent" | "bull";
  loading?: boolean;
  isUpdating?: boolean;
  underlyingPrice?: number;
  histVolatility?: number;
  hvIsFallback?: boolean;
  analyticsSettings?: OptionAnalyticsSettings;
  payoffHref?: string;
  onNavigatePayoff?: () => void;
}

function formatThetaValue(thetaPerDay: number): string {
  const safe = Math.abs(thetaPerDay) < 0.05 ? 0 : thetaPerDay;
  if (Math.abs(safe) >= 100) {
    const rounded = Math.round(safe);
    const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
    return `${sign}${Math.abs(rounded).toLocaleString("en-US")}`;
  }
  const fixed = Math.abs(safe).toFixed(1);
  const sign = safe > 0 ? "+" : safe < 0 ? "-" : "";
  return `${sign}${fixed}`;
}

function spreadStatusColor(status: LiquidityStatus): string {
  if (status === "tight") return "text-[#26A69A]";
  if (status === "moderate") return "text-[#D99B26]";
  if (status === "wide") return "text-[#EF5350]";
  return "text-[#D99B26]";
}

function renderSignedChange(change: number, pct: number) {
  const color =
    change > 0 ? "text-[#26A69A]" : change < 0 ? "text-[#EF5350]" : "text-[#8B949E]";
  return (
    <bdi dir="ltr" className={`inline-block text-[11px] font-medium t-num ${color}`}>
      {formatSignedDelta(change)} ({formatSignedPct(pct)})
    </bdi>
  );
}

export const LiveQuotePanel: React.FC<LiveQuotePanelProps> = ({
  snapshot,
  fallbackTitle,
  accent = "accent",
  loading = false,
  isUpdating = false,
  underlyingPrice = 0,
  histVolatility = DEFAULT_HIST_VOLATILITY,
  hvIsFallback = false,
  analyticsSettings = DEFAULT_ANALYTICS_SETTINGS,
  payoffHref,
  onNavigatePayoff,
}) => {
  const bestBid = snapshot?.best_limits?.[0]?.bid_price ?? 0;
  const bestAsk = snapshot?.best_limits?.[0]?.ask_price ?? 0;
  const optInfo = snapshot?.option_info ?? null;

  const optionAnalytics = useMemo(() => {
    if (!snapshot || !optInfo) return null;
    const { price, usedBasis } = resolveOptionPrice(
      snapshot.last_price,
      bestAsk,
      analyticsSettings.priceBasis,
      snapshot.closing_price
    );
    const result = computeOptionAnalytics({
      spot: underlyingPrice,
      strike: optInfo.strike_price,
      optionPrice: price,
      dte: optInfo.dte,
      type: optInfo.option_type,
      riskFreeRate: analyticsSettings.riskFreeRatePct / 100,
      bestBid,
      bestAsk,
      histVolatility,
    });
    return { result, usedBasis };
  }, [
    snapshot,
    optInfo,
    underlyingPrice,
    bestBid,
    bestAsk,
    histVolatility,
    analyticsSettings.priceBasis,
    analyticsSettings.riskFreeRatePct,
  ]);

  if (!snapshot) {
    return (
      <section className="bg-[#11161F] border border-[#232B39] rounded-md px-3.5 py-4 text-[12px] text-[#8B949E] flex items-center justify-between">
        <h2 className="text-[14px] font-semibold text-[#E6EDF3]">{fallbackTitle}</h2>
        <span>{loading ? "در حال دریافت تابلوی زنده..." : "تابلو در دسترس نیست"}</span>
      </section>
    );
  }

  const maxDepthVol = Math.max(
    1,
    ...snapshot.best_limits.flatMap((b) => [b.bid_vol || 0, b.ask_vol || 0])
  );

  const ct = snapshot.client_type;
  const totalBuyVol = (ct.buy_i_volume || 0) + (ct.buy_n_volume || 0);
  const totalSellVol = (ct.sell_i_volume || 0) + (ct.sell_n_volume || 0);
  const buyIPct = totalBuyVol > 0 ? (ct.buy_i_volume / totalBuyVol) * 100 : 50;
  const sellIPct = totalSellVol > 0 ? (ct.sell_i_volume / totalSellVol) * 100 : 50;

  const opt = snapshot.option_info;
  const valFormatted = formatValueRials(snapshot.value);
  const topBorder =
    accent === "bull" ? "border-t-2 border-t-[#26A69A]" : "border-t-2 border-t-[#3B82F6]";

  return (
    <section
      className={`relative bg-[#11161F] border border-[#232B39] ${topBorder} rounded-md overflow-hidden divide-y divide-[#232B39] transition-opacity duration-150 ${
        isUpdating ? "opacity-80" : "opacity-100"
      }`}
    >
      {isUpdating && (
        <div
          aria-hidden="true"
          className="absolute top-0 inset-x-0 h-[2px] bg-[#3B82F6]/80 animate-pulse z-20"
        />
      )}

      {/* Row 1: Symbol Header */}
      <div className="px-3 py-2 flex flex-wrap md:flex-nowrap items-center justify-between gap-2 bg-[#141A24]">
        <div className="flex flex-wrap md:flex-nowrap items-center gap-2 min-w-0 flex-1">
          <h2
            className="text-[15px] font-bold text-[#E6EDF3] whitespace-nowrap shrink-0"
            title={`شناسه نماد: ${snapshot.ins_code}`}
          >
            {snapshot.symbol}
          </h2>
          <span className="px-1.5 py-0.5 text-[10.5px] font-medium rounded bg-[#26A69A]/15 text-[#26A69A] border border-[#26A69A]/30 whitespace-nowrap shrink-0">
            {snapshot.state_title || "مجاز"}
          </span>
          {opt && (
            <span
              className={`px-1.5 py-0.5 text-[10.5px] font-medium rounded border whitespace-nowrap shrink-0 ${
                opt.option_type === "call"
                  ? "bg-[#26A69A]/10 text-[#26A69A] border-[#26A69A]/30"
                  : "bg-[#EF5350]/10 text-[#EF5350] border-[#EF5350]/30"
              }`}
            >
              {opt.option_type === "call" ? "اختیار خرید" : "اختیار فروش"}
            </span>
          )}
          <span
            className="text-[11px] text-[#8B949E] truncate min-w-0"
            title={`${snapshot.full_name}${snapshot.sector ? ` • ${snapshot.sector}` : ""}`}
          >
            {snapshot.full_name}
            {snapshot.sector ? ` • ${snapshot.sector}` : ""}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#8B949E] t-num whitespace-nowrap shrink-0">
          {opt && payoffHref && (
            <a
              href={payoffHref}
              data-testid="quote-open-payoff-link"
              onClick={(e) => {
                if (onNavigatePayoff && isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigatePayoff();
                }
              }}
              title="باز کردن این قرارداد در شبیه‌ساز سود و زیان (Ctrl+Click برای تب جدید)"
              className="px-2 py-0.5 rounded bg-[#3B82F6]/15 hover:bg-[#3B82F6]/25 text-[#60A5FA] border border-[#3B82F6]/35 text-[10.5px] font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <span>شبیه‌سازی سود/زیان</span>
              <span aria-hidden="true">↗</span>
            </a>
          )}
          {!snapshot.is_today_active && snapshot.last_trade_date > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-[#D99B26]/10 text-[#D99B26] border border-[#D99B26]/30 text-[10.5px]">
              جلسه {formatJalaliDate(snapshot.last_trade_date)}
            </span>
          )}
          <span>
            زمان:{" "}
            <bdi dir="ltr" className="text-[#E6EDF3]">
              {formatHeven(snapshot.last_heven)}
            </bdi>
          </span>
        </div>
      </div>

      {/* Row 2: 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#232B39] text-[11.5px]">
        <div className="px-3 py-2 flex flex-col items-start gap-0.5">
          <div className="text-[#8B949E] text-[10.5px]">آخرین معامله</div>
          <div className="font-bold text-[15px] text-[#E6EDF3] t-num leading-tight">
            {formatInt(snapshot.last_price)}
          </div>
          {renderSignedChange(snapshot.last_change, snapshot.last_change_pct)}
        </div>

        <div className="px-3 py-2 flex flex-col items-start gap-0.5">
          <div className="text-[#8B949E] text-[10.5px]">قیمت پایانی</div>
          <div className="font-bold text-[15px] text-[#E6EDF3] t-num leading-tight">
            {formatInt(snapshot.closing_price)}
          </div>
          {renderSignedChange(snapshot.close_change, snapshot.close_change_pct)}
        </div>

        <div className="px-3 py-2 flex flex-col items-start gap-0.5">
          <div className="text-[#8B949E] text-[10.5px]">مرجع و بازه روز</div>
          <div className="text-[#E6EDF3] font-medium t-num text-[11px] flex flex-wrap items-center gap-x-1.5">
            <span>
              دیروز: <strong className="font-semibold">{formatInt(snapshot.price_yesterday)}</strong>
            </span>
            <span className="text-[#636E7B]">·</span>
            <span>
              اولین: <strong className="font-semibold">{formatInt(snapshot.price_first)}</strong>
            </span>
          </div>
          <div className="text-[10.5px] text-[#8B949E] t-num">
            بازه:{" "}
            <bdi dir="ltr" className="inline-block text-[#CBD5E1]">
              {formatRange(snapshot.price_min, snapshot.price_max)}
            </bdi>
          </div>
        </div>

        <div className="px-3 py-2 flex flex-col items-start gap-0.5">
          <div className="text-[#8B949E] text-[10.5px]">معاملات / حجم / ارزش</div>
          <div className="text-[#E6EDF3] font-medium t-num flex items-center gap-1.5 whitespace-nowrap">
            <span>{formatInt(snapshot.trades_count)} معامله</span>
            <span className="text-[#232B39]">|</span>
            <span title={`${formatInt(snapshot.volume)} سهم/قرارداد`}>
              {formatCompactCount(snapshot.volume)}
            </span>
          </div>
          <div className="text-[10.5px] text-[#3B82F6] font-medium t-num whitespace-nowrap">
            <bdi dir="ltr" className="inline-block">
              {valFormatted.num}
            </bdi>{" "}
            <span>{valFormatted.unit}</span>
          </div>
        </div>
      </div>

      {/* Row 3: Compact Metadata Strip */}
      <div className="px-3 py-1.5 bg-[#0E131B] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[#8B949E] t-num">
        <span>
          آستانه مجاز:{" "}
          <bdi dir="ltr" className="inline-block text-[#E6EDF3]">
            {formatRange(snapshot.threshold_min, snapshot.threshold_max)}
          </bdi>
        </span>
        {opt ? (
          <>
            <span>
              اعمال: <span className="text-[#3B82F6] font-semibold">{formatInt(opt.strike_price)}</span>
            </span>
            <span>
              سررسید: <span className="text-[#E6EDF3]">{formatJalaliDate(opt.end_date)}</span>{" "}
              <span className="text-[#8B949E]">({opt.dte} روز)</span>
            </span>
            <span>
              موقعیت باز:{" "}
              <span className="text-[#D99B26] font-semibold">{formatInt(opt.open_interest)}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span>
                ذاتی: <span className="text-[#26A69A] font-medium">{formatInt(opt.intrinsic_value)}</span>
              </span>
              <span className="text-[#636E7B]">·</span>
              <span>
                زمانی: <span className="text-[#E6EDF3] font-medium">{formatInt(opt.time_value)}</span>
              </span>
            </span>
          </>
        ) : (
          <>
            <span>
              بازه هفته:{" "}
              <bdi dir="ltr" className="inline-block text-[#E6EDF3]">
                {formatRange(snapshot.min_week, snapshot.max_week)}
              </bdi>
            </span>
            <span>
              میانگین حجم ماه:{" "}
              <span className="text-[#E6EDF3]">{formatCompactCount(snapshot.avg_volume_month)}</span>
            </span>
          </>
        )}
      </div>

      {/* Row 3.5: Compact 7-Metric Quantitative Option Analytics Strip */}
      {opt && optionAnalytics && (() => {
        const a = optionAnalytics.result;
        const basisLabel = optionAnalytics.usedBasis === "ask" ? "بهترین عرضه" : "آخرین معامله";
        const hvPct = Math.round(a.usedVolatility * 100);
        const rfrPct = Math.round(a.usedRiskFreeRate * 100);

        const uaName = opt.ua_symbol || "دارایی پایه";
        const beStr = a.breakEven !== null ? formatInt(a.breakEven) : "—";
        const bePctStr = a.breakEvenPct !== null ? formatSignedPct(a.breakEvenPct, 1) : "—";
        const beTooltipContent =
          a.breakEven !== null && a.breakEvenPct !== null ? (
            <>
              قیمت {uaName} در سررسید باید به{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {beStr}
              </bdi>{" "}
              ریال ({" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {bePctStr}
              </bdi>{" "}
              ) برسد تا خرید این قرارداد با قیمت{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {formatInt(a.usedOptionPrice)}
              </bdi>{" "}
              ریال ({basisLabel}) سربه‌سر شود.
            </>
          ) : (
            "امکان محاسبه نقطه سربه‌سر وجود ندارد (نبود قیمت معتبر پایه یا قرارداد)."
          );

        const spreadLabel =
          a.spreadPct !== null
            ? `${a.spreadPct.toFixed(1)}%`
            : a.liquidityStatus === "no_ask"
            ? "بدون عرضه"
            : a.liquidityStatus === "no_bid"
            ? "بدون تقاضا"
            : "—";
        const spreadColor =
          a.spreadPct !== null || a.liquidityStatus === "no_ask" || a.liquidityStatus === "no_bid"
            ? spreadStatusColor(a.liquidityStatus)
            : "text-[#636E7B]";
        const spreadTooltipContent =
          a.spreadPct !== null ? (
            <>
              شکاف بهترین خرید ({" "}
              <bdi dir="ltr" className="text-[#26A69A] font-medium">
                {formatInt(bestBid)}
              </bdi>{" "}
              ) تا بهترین فروش ({" "}
              <bdi dir="ltr" className="text-[#EF5350] font-medium">
                {formatInt(bestAsk)}
              </bdi>{" "}
              ) برابر{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {a.spreadPct.toFixed(2)}%
              </bdi>{" "}
              است — نقدشوندگی{" "}
              {a.liquidityStatus === "tight"
                ? "عالی"
                : a.liquidityStatus === "moderate"
                ? "متوسط"
                : "کم (اسپرد باز)"}
              .
            </>
          ) : a.liquidityStatus === "no_ask" ? (
            <>
              بهترین خرید{" "}
              <bdi dir="ltr" className="text-[#26A69A] font-medium">
                {formatInt(bestBid)}
              </bdi>{" "}
              ریال ثبت شده اما فروشنده‌ای در صف نیست (صف خرید / بدون عرضه).
            </>
          ) : a.liquidityStatus === "no_bid" ? (
            <>
              بهترین فروش{" "}
              <bdi dir="ltr" className="text-[#EF5350] font-medium">
                {formatInt(bestAsk)}
              </bdi>{" "}
              ریال ثبت شده اما خریداری در صف نیست (صف فروش / بدون تقاضا).
            </>
          ) : (
            "مظنه خرید و فروش در عمق بازار ثبت نشده است."
          );

        const levStr = a.effectiveLeverage !== null ? `${a.effectiveLeverage.toFixed(1)}x` : "—";
        const levTooltipContent =
          a.effectiveLeverage !== null ? (
            <>
              به‌ازای هر{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                1%
              </bdi>{" "}
              تغییر قیمت {uaName}، قیمت این قرارداد تقریباً{" "}
              <bdi dir="ltr" className="text-[#3B82F6] font-medium">
                {a.effectiveLeverage.toFixed(1)}%
              </bdi>{" "}
              تغییر می‌کند.
            </>
          ) : (
            "اهرم واقعی در دسترس نیست (نبود قیمت معتبر یا قرارداد منقضی)."
          );

        const ivStr = a.impliedVolatility !== null ? `${Math.round(a.impliedVolatility * 100)}%` : "—";
        const ivTooltipContent =
          a.impliedVolatility !== null ? (
            <>
              نوسان مورد انتظار بازار مستتر در قیمت فعلی ({basisLabel}):{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {(a.impliedVolatility * 100).toFixed(1)}%
              </bdi>{" "}
              در برابر نوسان تاریخی {uaName} ({" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {hvPct}%
              </bdi>{" "}
              ).
            </>
          ) : (
            "نوسان ضمنی قابل استخراج نیست (قرارداد منقضی، قیمت صفر یا خارج از مرز آربیتراژ)."
          );

        const deltaStr = a.delta !== null ? a.delta.toFixed(2) : "—";
        const deltaColor =
          a.delta === null ? "text-[#636E7B]" : a.delta >= 0 ? "text-[#26A69A]" : "text-[#EF5350]";
        const deltaExample =
          a.delta !== null ? Math.round(Math.abs(a.delta) * 100) : null;
        const deltaTooltipContent =
          a.delta !== null ? (
            <>
              با{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                100
              </bdi>{" "}
              ریال رشد {uaName}، قیمت این اختیار حدود{" "}
              <bdi dir="ltr" className={`${deltaColor} font-medium`}>
                {a.delta >= 0 ? `+${deltaExample}` : `-${deltaExample}`}
              </bdi>{" "}
              ریال تغییر می‌کند (بر مبنای{" "}
              {a.greeksVolSource === "iv" ? "IV" : `نوسان تاریخی ${hvPct}%`}).
            </>
          ) : (
            "دلتا برای این قرارداد در دسترس نیست."
          );

        const thetaStr = a.thetaPerDay !== null ? formatThetaValue(a.thetaPerDay) : "—";
        const thetaColor =
          a.thetaPerDay === null
            ? "text-[#636E7B]"
            : a.thetaPerDay < -0.05
            ? "text-[#EF5350]"
            : a.thetaPerDay > 0.05
            ? "text-[#26A69A]"
            : "text-[#8B949E]";
        const thetaTooltipContent =
          a.thetaPerDay !== null ? (
            <>
              اگر قیمت {uaName} ثابت بماند، ارزش این قرارداد به‌طور میانگین{" "}
              <bdi dir="ltr" className={`${thetaColor} font-medium`}>
                {thetaStr}
              </bdi>{" "}
              ریال در هر روز تغییر (فرسایش زمانی) می‌کند.
            </>
          ) : (
            "تتای روزانه برای قرارداد منقضی یا بدون داده تعریف نشده است."
          );

        const bsDiffStr = formatBsDiffPct(a.bsDiffPct);
        const bsDiffColor =
          a.bsDiffPct === null
            ? "text-[#636E7B]"
            : a.bsDiffPct < -0.05
            ? "text-[#26A69A]"
            : a.bsDiffPct > 0.05
            ? "text-[#EF5350]"
            : "text-[#E6EDF3]";
        const bsTooltipContent =
          a.bsPrice !== null ? (
            <>
              ارزش تئوریک بلک‌شولز{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {formatInt(a.bsPrice)}
              </bdi>{" "}
              ریال است (با نوسان{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {hvPct}%
              </bdi>{" "}
              و نرخ بدون ریسک{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {rfrPct}%
              </bdi>
              )؛ اختلاف بازار:{" "}
              <bdi dir="ltr" className={`${bsDiffColor} font-medium`}>
                {bsDiffStr}
              </bdi>
              .
            </>
          ) : (
            "قیمت تئوریک بلک‌شولز قابل محاسبه نیست (روز تا سررسید صفر یا نبود قیمت پایه)."
          );

        return (
          <div
            data-testid="option-analytics-strip"
            className="px-3 py-1.5 bg-[#0B0F17] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#8B949E] t-num"
          >
            <MetricTooltip title="نقطه سربه‌سر" content={beTooltipContent}>
              <span className="whitespace-nowrap">
                <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">سربهسر</span>:{" "}
                <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                  {a.breakEven !== null ? `${beStr} (${bePctStr})` : "—"}
                </bdi>
              </span>
            </MetricTooltip>
            <MetricTooltip title="اسپرد خرید و فروش" content={spreadTooltipContent}>
              <span className="whitespace-nowrap">
                <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">اسپرد</span>:{" "}
                <bdi dir="ltr" className={`font-medium ${spreadColor}`}>
                  {spreadLabel}
                </bdi>
              </span>
            </MetricTooltip>
            <MetricTooltip title="اهرم واقعی" content={levTooltipContent}>
              <span className="whitespace-nowrap">
                <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">اهرم</span>:{" "}
                <bdi dir="ltr" className={`font-semibold ${a.effectiveLeverage !== null ? "text-[#3B82F6]" : "text-[#636E7B]"}`}>
                  {levStr}
                </bdi>
              </span>
            </MetricTooltip>
            <MetricTooltip title="نوسان ضمنی (IV)" content={ivTooltipContent} dir="ltr">
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">IV</span>
                <span>:</span>
                <span className={`font-medium ${a.impliedVolatility !== null ? "text-[#E6EDF3]" : "text-[#636E7B]"}`}>
                  {ivStr}
                </span>
              </span>
            </MetricTooltip>
            <MetricTooltip title="دلتا (Δ)" content={deltaTooltipContent} dir="ltr">
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">Δ</span>
                <span>:</span>
                <span className={`font-medium ${deltaColor}`}>{deltaStr}</span>
              </span>
            </MetricTooltip>
            <MetricTooltip title="تتای روزانه (Θ)" content={thetaTooltipContent} dir="ltr">
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">Θ</span>
                <span>:</span>
                <span className={`font-medium ${thetaColor}`}>{thetaStr}</span>
              </span>
            </MetricTooltip>
            <MetricTooltip title="اختلاف از بلک‌شولز (BS)" content={bsTooltipContent} dir="ltr">
              <span
                dir="ltr"
                className="inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">BS</span>
                <span>:</span>
                <span className={`font-medium ${bsDiffColor}`}>{bsDiffStr}</span>
              </span>
            </MetricTooltip>
          </div>
        );
      })()}

      {/* Row 3.5 (Underlying): Matching-height analytics parameters summary for card alignment */}
      {!opt && (
        <div
          data-testid="underlying-analytics-strip"
          className="px-3 py-1.5 bg-[#0B0F17] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#8B949E] t-num"
        >
          <MetricTooltip
            title="نوسان تاریخی (HV)"
            content={
              hvIsFallback ? (
                <>
                  به‌دلیل ناکافی بودن کندل‌های روزانه {snapshot.symbol}، از مقدار پیش‌فرض{" "}
                  <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                    45%
                  </bdi>{" "}
                  برای مدل بلک‌شولز استفاده شده است.
                </>
              ) : (
                <>
                  نوسان سالانه {snapshot.symbol} محاسبه‌شده از بازده لگاریتمی کندل‌های روزانه ({" "}
                  <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                    {Math.round(histVolatility * 100)}%
                  </bdi>{" "}
                  در سال).
                </>
              )
            }
          >
            <span className="whitespace-nowrap">
              <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">نوسان تاریخی (HV)</span>:{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {Math.round(histVolatility * 100)}%
              </bdi>
              {hvIsFallback && <span className="text-[#636E7B] mr-1">(پیش‌فرض)</span>}
            </span>
          </MetricTooltip>
          <span className="text-[#232B39] hidden sm:inline">·</span>
          <MetricTooltip
            title="نرخ بدون ریسک سالانه"
            content={
              <>
                نرخ بهره بدون ریسک{" "}
                <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                  {analyticsSettings.riskFreeRatePct}%
                </bdi>{" "}
                در فرمول بلک‌شولز برای تنزیل قیمت اعمال تا سررسید استفاده می‌شود (قابل تغییر در بالای صفحه).
              </>
            }
          >
            <span className="whitespace-nowrap">
              <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">نرخ بدون ریسک</span>:{" "}
              <bdi dir="ltr" className="text-[#E6EDF3] font-medium">
                {analyticsSettings.riskFreeRatePct}%
              </bdi>
            </span>
          </MetricTooltip>
          <span className="text-[#232B39] hidden sm:inline">·</span>
          <MetricTooltip
            title="مبنای قیمت تحلیل"
            content="مبنای قیمت قرارداد اختیار (آخرین معامله یا بهترین عرضه Ask) برای محاسبه سربه‌سر، نوسان ضمنی و اختلاف بلک‌شولز."
          >
            <span className="whitespace-nowrap">
              <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">مبنای تحلیل</span>:{" "}
              <span className="text-[#3B82F6] font-medium">
                {analyticsSettings.priceBasis === "ask" ? "بهترین عرضه (Ask)" : "آخرین معامله"}
              </span>
            </span>
          </MetricTooltip>
        </div>
      )}

      {/* Row 4: Split 5-Level Order Book + Real/Legal */}
      <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x xl:divide-x-reverse divide-[#232B39]">
        {/* Order Book */}
        <div className="xl:col-span-7 p-2.5 overflow-x-auto">
          <div className="text-[11px] font-semibold text-[#8B949E] mb-1.5">
            صف خرید و فروش (5 مظنه)
          </div>
          <table className="w-full text-[11px] text-center border-collapse t-num">
            <thead>
              <tr className="text-[#8B949E] border-b border-[#232B39] bg-[#0E131B]">
                <th className="py-1 px-1 font-medium">تعداد</th>
                <th className="py-1 px-1 font-medium">حجم</th>
                <th className="py-1 px-1 font-semibold text-[#26A69A]">خرید</th>
                <th className="py-1 px-1 font-semibold text-[#EF5350]">فروش</th>
                <th className="py-1 px-1 font-medium">حجم</th>
                <th className="py-1 px-1 font-medium">تعداد</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.best_limits.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-[#636E7B]">
                    سفارش فعالی ثبت نشده است
                  </td>
                </tr>
              ) : (
                snapshot.best_limits.map((row) => {
                  const bidPct = Math.min(100, Math.round(((row.bid_vol || 0) / maxDepthVol) * 100));
                  const askPct = Math.min(100, Math.round(((row.ask_vol || 0) / maxDepthVol) * 100));
                  return (
                    <tr key={row.number} className="border-b border-[#19212E] last:border-b-0">
                      <td className="py-1 px-1 text-[#8B949E]">{row.bid_count || "—"}</td>
                      <td
                        className="py-1 px-1 text-[#E6EDF3]"
                        style={{
                          background: `linear-gradient(to left, rgba(38, 166, 154, 0.25) ${bidPct}%, transparent ${bidPct}%)`,
                        }}
                      >
                        {row.bid_vol > 0 ? formatInt(row.bid_vol) : "—"}
                      </td>
                      <td className="py-1 px-1 font-semibold text-[#26A69A]">
                        {row.bid_price > 0 ? formatInt(row.bid_price) : "—"}
                      </td>
                      <td className="py-1 px-1 font-semibold text-[#EF5350]">
                        {row.ask_price > 0 ? formatInt(row.ask_price) : "—"}
                      </td>
                      <td
                        className="py-1 px-1 text-[#E6EDF3]"
                        style={{
                          background: `linear-gradient(to right, rgba(239, 83, 80, 0.25) ${askPct}%, transparent ${askPct}%)`,
                        }}
                      >
                        {row.ask_vol > 0 ? formatInt(row.ask_vol) : "—"}
                      </td>
                      <td className="py-1 px-1 text-[#8B949E]">{row.ask_count || "—"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Real vs Legal Flow */}
        <div className="xl:col-span-5 p-2.5 flex flex-col justify-between text-[11px] bg-[#0E131B]/50">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-[#8B949E]">حقیقی / حقوقی</span>
            {ct.is_historical_fallback && ct.rec_date && (
              <span className="text-[10.5px] text-[#8B949E] t-num">
                جلسه {formatJalaliDate(ct.rec_date)}
              </span>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between gap-1.5 text-[#8B949E] mb-1 t-num">
                <span>
                  خرید حقیقی{" "}
                  <strong className="text-[#26A69A] font-semibold">{buyIPct.toFixed(1)}%</strong>{" "}
                  ({formatInt(ct.buy_i_count)} نفر)
                </span>
                <span>
                  حقوقی{" "}
                  <strong className="text-[#3B82F6] font-semibold">
                    {(100 - buyIPct).toFixed(1)}%
                  </strong>{" "}
                  ({formatInt(ct.buy_n_count)} کد)
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#161C27] rounded-sm overflow-hidden flex">
                <div className="bg-[#26A69A] h-full" style={{ width: `${buyIPct}%` }} />
                <div className="bg-[#3B82F6] h-full" style={{ width: `${100 - buyIPct}%` }} />
              </div>
              <div className="flex justify-between t-num text-[10.5px] text-[#8B949E] mt-1">
                <span title={formatInt(ct.buy_i_volume)}>{formatCompactCount(ct.buy_i_volume)}</span>
                <span title={formatInt(ct.buy_n_volume)}>{formatCompactCount(ct.buy_n_volume)}</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between gap-1.5 text-[#8B949E] mb-1 t-num">
                <span>
                  فروش حقیقی{" "}
                  <strong className="text-[#EF5350] font-semibold">{sellIPct.toFixed(1)}%</strong>{" "}
                  ({formatInt(ct.sell_i_count)} نفر)
                </span>
                <span>
                  حقوقی{" "}
                  <strong className="text-[#D99B26] font-semibold">
                    {(100 - sellIPct).toFixed(1)}%
                  </strong>{" "}
                  ({formatInt(ct.sell_n_count)} کد)
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#161C27] rounded-sm overflow-hidden flex">
                <div className="bg-[#EF5350] h-full" style={{ width: `${sellIPct}%` }} />
                <div className="bg-[#D99B26] h-full" style={{ width: `${100 - sellIPct}%` }} />
              </div>
              <div className="flex justify-between t-num text-[10.5px] text-[#8B949E] mt-1">
                <span title={formatInt(ct.sell_i_volume)}>{formatCompactCount(ct.sell_i_volume)}</span>
                <span title={formatInt(ct.sell_n_volume)}>{formatCompactCount(ct.sell_n_volume)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
