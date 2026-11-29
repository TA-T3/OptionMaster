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
    style: "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/35",
  },
  MISMATCH: {
    label: "مغایرت",
    style: "bg-[#FF667F]/15 text-[#FF667F] border-[#FF667F]/35",
  },
  MISSING_TICKS: {
    label: "کسری تیک",
    style: "bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/35",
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
      <div className="p-6 text-[12px] text-[#90A1B9] text-center">
        در حال دریافت گزارش اعتبارسنجی معاملات...
      </div>
    );
  }

  const anomalyCount = report.mismatched_days + report.missing_days;

  return (
    <div className="bg-[#0E1422] divide-y divide-[#1E293B]/85 min-w-0 max-w-full">
      {/* Header */}
      <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[13px] font-semibold text-[#F8FAFC]">
            اعتبارسنجی و تطبیق داده‌های معاملاتی
          </h3>
          <p className="text-[11px] text-[#90A1B9] mt-0.5">
            تطبیق تعداد و حجم معاملات معتبر ثبت‌شده با آمار رسمی پایان روز بورس تهران
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border t-num ${
              report.meets_98_pct_target
                ? "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/35"
                : "bg-[#FF667F]/15 text-[#FF667F] border-[#FF667F]/35"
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
              className="min-h-[40px] md:min-h-0 md:h-7 px-2.5 bg-[#080C17] border border-[#1E293B] hover:border-[#00D294]/45 hover:text-[#34F5B5] rounded-md text-[11px] text-[#F8FAFC] inline-flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <span>← بازگشت به ترمینال زنده</span>
            </a>
          )}
        </div>
      </div>

      {/* 4 Flat Hairline KPI Cells */}
      <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-[#1E293B]/85 text-center t-num">
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#90A1B9]">کل جلسات معاملاتی</div>
          <div className="text-[16px] font-bold text-[#F8FAFC] mt-0.5">
            {formatInt(report.total_traded_days)}
          </div>
        </div>
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#90A1B9]">جلسات منطبق</div>
          <div className="text-[16px] font-bold text-[#00D294] mt-0.5">
            {formatInt(report.matched_days)}
          </div>
        </div>
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#90A1B9]">مغایرت یا کسری</div>
          <div
            className={`text-[16px] font-bold mt-0.5 ${
              anomalyCount === 0 ? "text-[#00D294]" : "text-[#FF667F]"
            }`}
          >
            {formatInt(anomalyCount)}
          </div>
        </div>
        <div className="py-2.5 px-3">
          <div className="text-[11px] text-[#90A1B9]">معاملات ابطال‌شده</div>
          <div className="text-[16px] font-bold text-[#2DD4BF] mt-0.5">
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
            <tr className="bg-[#141C2E] text-[#90A1B9] border-b border-[#1E293B] whitespace-nowrap">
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
                <td colSpan={9} className="py-6 text-[#64748B]">
                  هنوز جلسه‌ای برای تطبیق ثبت نشده است
                </td>
              </tr>
            ) : (
              report.rows.map((r) => {
                const st = STATUS_FA[r.status] || {
                  label: r.status,
                  style: "bg-[#141C2E] text-[#90A1B9] border-[#283548]",
                };
                return (
                  <tr
                    key={`${r.ins_code}_${r.d_even}`}
                    className="border-b border-[#1E293B]/60 hover:bg-[#141C2E]/75 whitespace-nowrap"
                  >
                    <td className="py-1.5 px-2 font-semibold text-[#F8FAFC]" title={r.ins_code}>
                      {r.symbol}
                    </td>
                    <td className="py-1.5 px-2 text-[#90A1B9]">
                      {INST_TYPE_FA[r.instrument_type] || r.instrument_type}
                    </td>
                    <td className="py-1.5 px-2 text-[#CBD5E1]">{formatJalaliDate(r.d_even)}</td>
                    <td className="py-1.5 px-2">{formatInt(r.daily_trade_count)}</td>
                    <td className="py-1.5 px-2 text-[#00D294]">{formatInt(r.tick_valid_count)}</td>
                    <td className="py-1.5 px-2 text-[#F59E0B]">
                      {formatInt(r.tick_canceled_count)}
                    </td>
                    <td className="py-1.5 px-2">{formatInt(r.daily_volume)}</td>
                    <td className="py-1.5 px-2">{formatInt(r.tick_valid_volume)}</td>
                    <td className="py-1.5 px-2">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10.5px] font-medium ${st.style}`}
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
