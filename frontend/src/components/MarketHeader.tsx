import React, { useEffect, useState } from "react";
import { MarketOverview } from "../types";
import { formatSignedPct } from "../utils/formatters";
import { ClockIcon, RefreshIcon, ShieldCheckIcon } from "./ui/Icons";
import { TerminalSelect, TerminalSelectOption } from "./ui/TerminalSelect";
import { TerminalSwitch } from "./ui/TerminalSwitch";

interface MarketHeaderProps {
  overview: MarketOverview | null;
  autoRefresh: boolean;
  onToggleAutoRefresh: (enabled: boolean) => void;
  refreshIntervalMs: number;
  onChangeRefreshInterval: (ms: number) => void;
  onManualRefresh: () => void;
  isRefreshing: boolean;
  lastUpdatedLabel: string;
  matchRatePct?: number;
  meetsTarget?: boolean;
  onOpenQualityTab?: () => void;
}

const REFRESH_OPTIONS: TerminalSelectOption[] = [
  { value: "5000", label: "هر 5 ثانیه" },
  { value: "10000", label: "هر 10 ثانیه" },
  { value: "30000", label: "هر 30 ثانیه" },
];

function getLiveTehranClock(): string {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const tehran = new Date(utcMs + (3 * 60 + 30) * 60000);
  const hh = String(tehran.getHours()).padStart(2, "0");
  const mm = String(tehran.getMinutes()).padStart(2, "0");
  const ss = String(tehran.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

interface IndexItemProps {
  label: string;
  value: number;
  changePct: number;
}

const IndexInlineItem: React.FC<IndexItemProps> = ({ label, value, changePct }) => {
  const isUp = changePct > 0;
  const isDown = changePct < 0;
  const pctColor = isUp ? "text-[#26A69A]" : isDown ? "text-[#EF5350]" : "text-[#8B949E]";
  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-[#0B0E14] border border-[#232B39] rounded px-2 py-1 md:py-0.5">
      <span className="text-[11px] text-[#8B949E]">{label}</span>
      <span className="text-[12px] font-semibold text-[#E6EDF3] t-num" dir="ltr">
        {value.toLocaleString("en-US", { maximumFractionDigits: 2 })}
      </span>
      <span className={`text-[11px] font-medium t-num ${pctColor}`} dir="ltr">
        {formatSignedPct(changePct)}
      </span>
    </div>
  );
};

export const MarketHeader: React.FC<MarketHeaderProps> = ({
  overview,
  autoRefresh,
  onToggleAutoRefresh,
  refreshIntervalMs,
  onChangeRefreshInterval,
  onManualRefresh,
  isRefreshing,
  lastUpdatedLabel,
  matchRatePct,
  meetsTarget = true,
  onOpenQualityTab,
}) => {
  const [clock, setClock] = useState<string>(getLiveTehranClock());

  useEffect(() => {
    const id = window.setInterval(() => setClock(getLiveTehranClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const isLive = overview?.data_source === "live";
  const isMarketOpen = Boolean(overview?.is_market_open);
  const tse = overview?.tse;
  const ifb = overview?.ifb;

  return (
    <header className="bg-[#11161F] border-b border-[#232B39] px-3 py-2">
      <div className="max-w-[1680px] mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {/* Brand & Market State */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                isLive ? "bg-[#26A69A]" : "bg-[#D99B26]"
              }`}
              title={isLive ? "متصل به بورس تهران" : "حالت آفلاین"}
            />
            <h1 className="text-[13.5px] font-bold text-[#E6EDF3] whitespace-nowrap">
              ترمینال اختیار معامله بورس تهران
            </h1>
          </div>

          <span
            className={`px-2 py-0.5 rounded text-[10.5px] font-medium border whitespace-nowrap ${
              isLive
                ? "bg-[#26A69A]/10 text-[#26A69A] border-[#26A69A]/30"
                : "bg-[#D99B26]/10 text-[#D99B26] border-[#D99B26]/30"
            }`}
          >
            {isLive ? "داده زنده" : "حالت نمونه"}
          </span>

          {tse && (
            <span
              className={`px-2 py-0.5 rounded text-[10.5px] font-medium border whitespace-nowrap ${
                isMarketOpen
                  ? "bg-[#26A69A]/15 text-[#26A69A] border-[#26A69A]/35"
                  : "bg-[#D99B26]/10 text-[#D99B26] border-[#D99B26]/30"
              }`}
            >
              بازار: {tse.market_state_title || (isMarketOpen ? "باز" : "بسته")}
            </span>
          )}
        </div>

        {/* Separated Index Chips (Wrap-safe, no split % deltas) */}
        {tse && ifb && (
          <div className="flex flex-wrap items-center gap-1.5">
            <IndexInlineItem
              label="شاخص کل"
              value={tse.index_last_value}
              changePct={tse.index_change_pct}
            />
            <IndexInlineItem
              label="هم‌وزن"
              value={tse.equal_weighted_last_value}
              changePct={tse.equal_weighted_change_pct}
            />
            <IndexInlineItem
              label="فرابورس"
              value={ifb.index_last_value}
              changePct={ifb.index_change_pct}
            />
          </div>
        )}

        {/* Controls Cluster */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <div
            className="flex items-center gap-1.5 text-[#8B949E] bg-[#0B0E14] border border-[#232B39] rounded px-2 h-10 md:h-7 t-num whitespace-nowrap"
            title="ساعت فعلی تهران و زمان آخرین همگام‌سازی داده با سرور"
          >
            <ClockIcon className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />
            <span className="text-[10.5px] text-[#8B949E]">تهران</span>
            <span className="text-[#E6EDF3] font-semibold" dir="ltr">
              {clock}
            </span>
            {lastUpdatedLabel && (
              <>
                <span className="text-[#232B39] hidden sm:inline">|</span>
                <span className="text-[#8B949E] text-[10.5px] hidden sm:inline">بروزرسانی</span>
                <span className="text-[#B6C2CF] text-[10.5px] hidden sm:inline" dir="ltr">
                  {lastUpdatedLabel}
                </span>
              </>
            )}
          </div>

          {matchRatePct !== undefined && onOpenQualityTab && (
            <button
              type="button"
              onClick={onOpenQualityTab}
              className={`h-10 md:h-7 px-2.5 md:px-2 rounded border inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                meetsTarget
                  ? "bg-[#26A69A]/10 text-[#26A69A] border-[#26A69A]/30 hover:bg-[#26A69A]/20"
                  : "bg-[#EF5350]/10 text-[#EF5350] border-[#EF5350]/30 hover:bg-[#EF5350]/20"
              }`}
              title="مشاهده جزئیات اعتبارسنجی داده‌ها"
            >
              <ShieldCheckIcon className="w-3.5 h-3.5" />
              <span className="t-num">تطبیق {matchRatePct}%</span>
            </button>
          )}

          <TerminalSwitch
            checked={autoRefresh}
            onChange={onToggleAutoRefresh}
            label="زنده"
          />

          <TerminalSelect
            value={String(refreshIntervalMs)}
            options={REFRESH_OPTIONS}
            onChange={(val) => onChangeRefreshInterval(Number(val))}
            disabled={!autoRefresh}
            ariaLabel="بازه بروزرسانی زنده"
            className="w-28"
            menuWidthClass="min-w-[125px]"
          />

          <button
            type="button"
            onClick={onManualRefresh}
            disabled={isRefreshing}
            aria-label="بروزرسانی فوری"
            className="h-10 md:h-7 px-3 md:px-2.5 bg-[#161C27] hover:bg-[#1E2634] border border-[#232B39] hover:border-[#344054] disabled:opacity-50 text-[#E6EDF3] rounded text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>بروزرسانی</span>
          </button>
        </div>
      </div>
    </header>
  );
};
