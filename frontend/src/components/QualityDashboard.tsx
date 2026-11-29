import React from "react";
import { QualityReport } from "../types";
import { formatInt, formatJalaliDate } from "../utils/formatters";
import { isPlainLeftClick } from "../utils/routerUtils";

interface QualityDashboardProps {
  report: QualityReport | null;
  fullPage?: boolean;
  terminalHref?: string;
  onNavigateTerminal?: () => void;
}

const INST_TYPE_FA: Record<string, string> = {
  underlying: "دارایی پایه",
  call: "اختیار خرید",
  put: "اختیار فروش",
};

const STATUS_FA: Record<string, { label: string; style: string }> = {
  MATCH: {
    label: "منطبق",
    style: "bg-[#26A69A]/15 text-[#26A69A] border-[#26A69A]/35",
  },
  MISMATCH: {
    label: "مغایرت",
    style: "bg-[#EF5350]/15 text-[#EF5350] border-[#EF5350]/35",
  },
  MISSING_TICKS: {
    label: "کسری تیک",
    style: "bg-[#D99B26]/15 text-[#D99B26] border-[#D99B26]/35",
  },
};

export const QualityDashboard: React.FC<QualityDashboardProps> = ({
  report,
  fullPage = false,
  terminalHref = "/",
  onNavigateTerminal,
}) => {
  if (!report) {
    return (
      <div className="p-6 text-[12px] text-[#8B949E] text-center">
        در حال دریافت گزارش اعتبارسنجی معاملات...
      </div>
    );
  }

  const anomalyCount = report.mismatched_days + report.missing_days;

  return (
    <div className="bg-[#11161F] divide-y divide-[#232B39] min-w-0 max-w-full">
      {/* Header */}
      <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[13px] font-semibold text-[#E6EDF3]">
            اعتبارسنجی و تطبیق داده‌های معاملاتی
          </h3>
          <p className="text-[11px] text-[#8B949E] mt-0.5">
            تطبیق تعداد و حجم معاملات معتبر ثبت‌شده با آمار رسمی پایان روز بورس تهران
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`px-2.5 py-1 rounded text-[11px] font-semibold border t-num ${
              report.meets_98_pct_target
                ? "bg-[#26A69A]/15 text-[#26A69A] border-[#26A69A]/35"
                : "bg-[#EF5350]/15 text-[#EF5350] border-[#EF5350]/35"
            }`}
          >
            نرخ تطبیق: <bdi dir="ltr">{report.match_rate_pct}%</bdi> (هدف: حداقل 98%)
          </div>

          {fullPage && (
            <a
              href={terminalHref}
              onClick={(e) => {
                if (onNavigateTerminal && isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigateTerminal();
                }
              }}
              className="min-h-[40px] md:min-h-0 md:h-7 px-2.5 bg-[#0B0E14] border border-[#232B39] hover:border-[#3B82F6] rounded text-[11px] text-[#E6EDF3] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>← بازگشت به ترمینال زنده</span>
            </a>
          )}
        </div>
      </div>

      {/* 4 Flat Hairline KPI Cells */}
      <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-[#232B39] text-center t-num">
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#8B949E]">کل جلسات معاملاتی</div>
          <div className="text-[16px] font-bold text-[#E6EDF3] mt-0.5">
            {formatInt(report.total_traded_days)}
          </div>
        </div>
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#8B949E]">جلسات منطبق</div>
          <div className="text-[16px] font-bold text-[#26A69A] mt-0.5">
            {formatInt(report.matched_days)}
          </div>
        </div>
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#8B949E]">مغایرت یا کسری</div>
          <div
            className={`text-[16px] font-bold mt-0.5 ${
              anomalyCount === 0 ? "text-[#26A69A]" : "text-[#EF5350]"
            }`}
          >
            {formatInt(anomalyCount)}
          </div>
        </div>
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#8B949E]">معاملات ابطال‌شده</div>
          <div className="text-[16px] font-bold text-[#3B82F6] mt-0.5">
            {formatInt(report.canceled_trades_count)}
          </div>
        </div>
      </div>

      {/* Clean Persian Table */}
      <div
        className={`w-full max-w-full overflow-x-auto overflow-y-auto ${
          fullPage ? "max-h-[calc(100vh-280px)] min-h-[420px]" : "max-h-[420px]"
        }`}
      >
        <table className="w-full text-[11.5px] text-center border-collapse t-num">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#161C27] text-[#8B949E] border-b border-[#232B39] whitespace-nowrap">
              <th className="py-2 px-2 font-medium">نماد</th>
              <th className="py-2 px-2 font-medium">نوع</th>
              <th className="py-2 px-2 font-medium">تاریخ</th>
              <th className="py-2 px-2 font-medium">تعداد رسمی</th>
              <th className="py-2 px-2 font-medium">تعداد ثبت‌شده</th>
              <th className="py-2 px-2 font-medium">ابطال‌شده</th>
              <th className="py-2 px-2 font-medium">حجم رسمی</th>
              <th className="py-2 px-2 font-medium">حجم ثبت‌شده</th>
              <th className="py-2 px-2 font-medium">وضعیت</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-6 text-[#636E7B]">
                  هنوز جلسه‌ای برای تطبیق ثبت نشده است
                </td>
              </tr>
            ) : (
              report.rows.map((r) => {
                const st = STATUS_FA[r.status] || {
                  label: r.status,
                  style: "bg-[#1C2331] text-[#8B949E] border-[#2B3548]",
                };
                return (
                  <tr
                    key={`${r.ins_code}_${r.d_even}`}
                    className="border-b border-[#1B222F] hover:bg-[#1A2230] whitespace-nowrap"
                  >
                    <td className="py-1.5 px-2 font-semibold text-[#E6EDF3]" title={r.ins_code}>
                      {r.symbol}
                    </td>
                    <td className="py-1.5 px-2 text-[#8B949E]">
                      {INST_TYPE_FA[r.instrument_type] || r.instrument_type}
                    </td>
                    <td className="py-1.5 px-2 text-[#CBD5E1]">{formatJalaliDate(r.d_even)}</td>
                    <td className="py-1.5 px-2">{formatInt(r.daily_trade_count)}</td>
                    <td className="py-1.5 px-2 text-[#26A69A]">{formatInt(r.tick_valid_count)}</td>
                    <td className="py-1.5 px-2 text-[#D99B26]">
                      {formatInt(r.tick_canceled_count)}
                    </td>
                    <td className="py-1.5 px-2">{formatInt(r.daily_volume)}</td>
                    <td className="py-1.5 px-2">{formatInt(r.tick_valid_volume)}</td>
                    <td className="py-1.5 px-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10.5px] font-medium ${st.style}`}
                      >
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
