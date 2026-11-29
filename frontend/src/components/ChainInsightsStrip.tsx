import React from "react";
import { ChainInsightsResult, WivSource } from "../utils/chainInsights";
import {
  formatCompactCount,
  formatInt,
  formatJalaliDate,
  formatSignedPct,
} from "../utils/formatters";
import { MetricTooltip } from "./MetricTooltip";

interface ChainInsightsStripProps {
  insights: ChainInsightsResult;
  spotPrice: number;
}

const WIV_SOURCE_LABEL: Record<Exclude<WivSource, null>, string> = {
  oi_weighted: "وزن‌دهی با موقعیت باز (OI)",
  volume_weighted: "وزن‌دهی با حجم معاملات",
  simple_avg: "میانگین ساده نوسان ضمنی قراردادها",
  hv_fallback: "نوسان تاریخی پایه (HV)",
};

export const ChainInsightsStrip: React.FC<ChainInsightsStripProps> = ({
  insights,
  spotPrice,
}) => {
  const { targetMaturity, maxPain, expectedMove, putCallAndWalls } = insights;

  if (!targetMaturity) {
    return (
      <div
        data-testid="chain-insights-strip"
        className="mx-3 my-2 px-3 py-2 rounded-lg bg-[#080C17] border border-[#1E293B] text-[11px] text-[#90A1B9] t-num min-w-0 max-w-full"
      >
        سررسید فعالی برای محاسبه شاخص‌های هوشمند زنجیره یافت نشد
      </div>
    );
  }

  const wivPctText =
    expectedMove.wiv !== null ? `${Math.round(expectedMove.wiv * 100)}%` : "—";
  const wivSourceText = expectedMove.wivSource
    ? WIV_SOURCE_LABEL[expectedMove.wivSource]
    : "نامشخص";

  return (
    <div
      data-testid="chain-insights-strip"
      className="mx-3 my-2 px-3 py-2 rounded-lg bg-[#080C17] border border-[#1E293B] text-[11.5px] t-num flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0 max-w-full"
    >
      {/* 1) Target Maturity */}
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-[#90A1B9] text-[11px]">سررسید مرجع:</span>
        <span className="text-[#F8FAFC] font-medium">
          <bdi dir="ltr">{formatJalaliDate(targetMaturity.endDate)}</bdi>{" "}
          <span className="text-[#90A1B9] text-[11px]">
            (<bdi dir="ltr">{targetMaturity.dte}</bdi> روز)
          </span>
        </span>
        {targetMaturity.isAutoNearest && (
          <span className="px-1.5 py-0.5 rounded bg-[#141C2E] border border-[#1E293B] text-[#90A1B9] text-[10px]">
            نزدیک‌ترین فعال
          </span>
        )}
      </div>

      <span className="hidden md:inline-block h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

      {/* 2) Max Pain */}
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <MetricTooltip
          title="نقطه بیشترین درد (Max Pain)"
          content={
            <>
              قیمت اعمالی که اگر سهم پایه در سررسید روی آن تسویه شود، کمترین مجموع پرداخت ذاتی
              به خریداران اختیار انجام می‌شود؛ مثلاً اگر Max Pain روی{" "}
              <bdi dir="ltr" className="text-[#F59E0B] font-medium">
                1,600
              </bdi>{" "}
              و پایه روی{" "}
              <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                1,635
              </bdi>{" "}
              باشد، کشش قیمتی رو به{" "}
              <bdi dir="ltr" className="text-[#F59E0B] font-medium">
                -2.1%
              </bdi>{" "}
              برآورد می‌شود.
            </>
          }
        >
          <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40">
            <bdi dir="ltr">Max Pain</bdi>&#x200F;:
          </span>
        </MetricTooltip>
        {maxPain.maxPainStrike !== null ? (
          <span className="text-[#F59E0B] font-semibold">
            <span dir="ltr" className="inline-block">
              {formatInt(maxPain.maxPainStrike)}
            </span>{" "}
            ریال
            {maxPain.maxPainDiffPct !== null && (
              <span
                dir="ltr"
                className="inline-block text-[#CBD5E1] font-normal mr-1 text-[11px]"
              >
                {`(${formatSignedPct(maxPain.maxPainDiffPct, 1)})`}
              </span>
            )}
          </span>
        ) : (
          <span className="text-[#64748B]">—</span>
        )}
      </div>

      <span className="hidden md:inline-block h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

      {/* 3) Expected Move (±1σ) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <MetricTooltip
          title={
            <>
              حرکت مورد انتظار تا سررسید (<bdi dir="ltr">±1σ</bdi>)
            </>
          }
          content={
            <div className="space-y-1">
              <div>
                بازه آماری یک انحراف معیار (<bdi dir="ltr">68.2%</bdi> احتمال) بر اساس فرمول{" "}
                <bdi dir="ltr" className="text-[#2DD4BF] font-medium">
                  S × WIV × √(DTE/365)
                </bdi>
                ؛ مثلاً با پایه{" "}
                <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                  {spotPrice > 0 ? formatInt(spotPrice) : "1,635"}
                </bdi>{" "}
                و نوسان{" "}
                <bdi dir="ltr" className="text-[#2DD4BF] font-medium">
                  {wivPctText}
                </bdi>
                ، دامنه نوسان تا سررسید به دست می‌آید.
              </div>
              <div className="text-[#90A1B9] text-[10.5px] pt-0.5 border-t border-[#1E293B]">
                نوسان ضمنی وزنی (WIV):{" "}
                <bdi dir="ltr" className="text-[#2DD4BF] font-semibold">
                  {wivPctText}
                </bdi>{" "}
                • مبنا: {wivSourceText}
              </div>
            </div>
          }
        >
          <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40 whitespace-nowrap">
            حرکت مورد انتظار (<bdi dir="ltr">±1σ</bdi>):
          </span>
        </MetricTooltip>
        {expectedMove.expectedMove !== null &&
        expectedMove.expectedMovePct !== null &&
        expectedMove.lowerBound !== null &&
        expectedMove.upperBound !== null ? (
          <span className="text-[#2DD4BF] font-semibold flex flex-wrap items-center gap-1.5">
            <span className="whitespace-nowrap">
              <span dir="ltr" className="inline-block">
                {`±${formatInt(expectedMove.expectedMove)}`}
              </span>{" "}
              ریال{" "}
              <span
                dir="ltr"
                className="inline-block text-[#CBD5E1] font-normal text-[11px]"
              >
                {`(±${expectedMove.expectedMovePct.toFixed(1)}%)`}
              </span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#141C2E] border border-[#1E293B] text-[#CBD5E1] font-normal text-[10.5px] whitespace-nowrap">
              بازه:{" "}
              <span
                dir="ltr"
                className="inline-block text-[#2DD4BF] font-medium"
              >
                {`${formatInt(expectedMove.lowerBound)} – ${formatInt(expectedMove.upperBound)}`}
              </span>
            </span>
          </span>
        ) : (
          <span className="text-[#64748B]">—</span>
        )}
      </div>

      <span className="hidden md:inline-block h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

      {/* 4) Put/Call Ratio */}
      <div className="flex items-center gap-2 whitespace-nowrap">
        <MetricTooltip
          title="نسبت Put به Call (احساس بازار)"
          content={
            <div className="space-y-1">
              <div>
                تقسیم موقعیت باز یا حجم اختیار فروش بر اختیار خرید؛ مثلاً{" "}
                <bdi dir="ltr" className="text-[#FF667F] font-medium">
                  P/C &gt; 1.0
                </bdi>{" "}
                نشانگر تقاضای بیشتر برای پوشش ریسک نزولی (پوت) و{" "}
                <bdi dir="ltr" className="text-[#00D294] font-medium">
                  P/C &lt; 0.7
                </bdi>{" "}
                نشانگر غلبه موقعیت‌های صعودی (کال) است.
              </div>
              <div className="text-[#90A1B9] text-[10.5px] pt-0.5 border-t border-[#1E293B]">
                م.باز Call / Put:{" "}
                <bdi dir="ltr" className="text-[#00D294]">
                  {formatCompactCount(putCallAndWalls.totalCallOI)}
                </bdi>{" "}
                /{" "}
                <bdi dir="ltr" className="text-[#FF667F]">
                  {formatCompactCount(putCallAndWalls.totalPutOI)}
                </bdi>{" "}
                • حجم:{" "}
                <bdi dir="ltr" className="text-[#00D294]">
                  {formatCompactCount(putCallAndWalls.totalCallVolume)}
                </bdi>{" "}
                /{" "}
                <bdi dir="ltr" className="text-[#FF667F]">
                  {formatCompactCount(putCallAndWalls.totalPutVolume)}
                </bdi>
              </div>
            </div>
          }
        >
          <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40">
            نسبت <bdi dir="ltr">Put/Call</bdi>&#x200F;:
          </span>
        </MetricTooltip>
        <span className="text-[#F8FAFC] flex items-center gap-2">
          <span>
            <span className="text-[#90A1B9] text-[10.5px]">م.باز:</span>{" "}
            {putCallAndWalls.pcrOI !== null ? (
              <bdi dir="ltr" className="font-semibold text-[#625FFF]">
                {putCallAndWalls.pcrOI.toFixed(2)}
              </bdi>
            ) : (
              <span className="text-[#64748B]">—</span>
            )}
          </span>
          <span className="text-[#475569]">/</span>
          <span>
            <span className="text-[#90A1B9] text-[10.5px]">حجم:</span>{" "}
            {putCallAndWalls.pcrVolume !== null ? (
              <bdi dir="ltr" className="font-semibold text-[#CBD5E1]">
                {putCallAndWalls.pcrVolume.toFixed(2)}
              </bdi>
            ) : (
              <span className="text-[#64748B]">—</span>
            )}
          </span>
        </span>
      </div>

      <span className="hidden md:inline-block h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

      {/* 5) OI Support / Resistance Walls */}
      <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">
        <MetricTooltip
          title="دیوارهای موقعیت باز (حمایت و مقاومت)"
          content={
            <>
              بیشترین تمرکز موقعیت باز در سمت اختیار فروش (حمایت Put:{" "}
              <bdi dir="ltr" className="text-[#00D294] font-medium">
                {formatCompactCount(putCallAndWalls.peakPutOI)}
              </bdi>{" "}
              قرارداد) و سمت اختیار خرید (مقاومت Call:{" "}
              <bdi dir="ltr" className="text-[#FF667F] font-medium">
                {formatCompactCount(putCallAndWalls.peakCallOI)}
              </bdi>{" "}
              قرارداد) که معمولاً محدوده کف و سقف رفتاری سهم را نشان می‌دهند.
            </>
          }
        >
          <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40">
            دیوارهای <bdi dir="ltr">OI</bdi>&#x200F;:
          </span>
        </MetricTooltip>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#00D294]/10 border border-[#00D294]/30 text-[#00D294] text-[11px]">
          <span>حمایت <bdi dir="ltr">Put</bdi>&#x200F;:</span>
          {putCallAndWalls.peakPutOIStrike !== null ? (
            <bdi dir="ltr" className="font-semibold">
              {formatInt(putCallAndWalls.peakPutOIStrike)}
            </bdi>
          ) : (
            <span className="text-[#64748B]">—</span>
          )}
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FF667F]/10 border border-[#FF667F]/30 text-[#FF667F] text-[11px]">
          <span>مقاومت <bdi dir="ltr">Call</bdi>&#x200F;:</span>
          {putCallAndWalls.peakCallOIStrike !== null ? (
            <bdi dir="ltr" className="font-semibold">
              {formatInt(putCallAndWalls.peakCallOIStrike)}
            </bdi>
          ) : (
            <span className="text-[#64748B]">—</span>
          )}
        </span>
      </div>
    </div>
  );
};
