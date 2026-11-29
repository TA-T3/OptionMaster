import React, { useEffect, useMemo, useState } from "react";
import { OptionChainRow } from "../types";
import {
  formatCompactCount,
  formatInt,
  formatJalaliDate,
  formatSignedPct,
} from "../utils/formatters";
import {
  computeOptionAnalytics,
  DEFAULT_HIST_VOLATILITY,
  formatBsDiffPct,
  LiquidityStatus,
  MoneynessStatus,
  OptionAnalyticsResult,
  OptionAnalyticsSettings,
  resolveOptionPrice,
} from "../utils/optionAnalytics";
import { ANALYTICAL_HEADER_TOOLTIPS, HeaderTooltipSpec, MetricTooltip } from "./MetricTooltip";
import { AnalyticsSettingsPopover } from "./ui/AnalyticsSettingsPopover";
import { SearchIcon, SortAscIcon, SortDescIcon, SortNeutralIcon, XIcon } from "./ui/Icons";
import { SegmentedControl, SegmentedItem } from "./ui/SegmentedControl";
import { TerminalSwitch } from "./ui/TerminalSwitch";

type MoneynessFilter = "ALL" | MoneynessStatus;
type ChainViewMode = "board" | "analytics";
type SortDirection = "asc" | "desc";
type ChainSortKey =
  | "strike"
  | "dte"
  | "call_oi"
  | "call_volume"
  | "put_oi"
  | "put_volume"
  | "call_spread"
  | "call_leverage"
  | "call_iv"
  | "call_bs"
  | "put_spread"
  | "put_leverage"
  | "put_iv"
  | "put_bs";

interface SortState {
  key: ChainSortKey;
  dir: SortDirection;
}

interface EnrichedChainRow {
  row: OptionChainRow;
  callPrice: number;
  putPrice: number;
  callAnalytics: OptionAnalyticsResult | null;
  putAnalytics: OptionAnalyticsResult | null;
  callMoneyness: MoneynessStatus | null;
  putMoneyness: MoneynessStatus | null;
}

interface OptionChainTableProps {
  chain: OptionChainRow[];
  underlyingPrice?: number;
  selectedOptionInsCode: string | null;
  onSelectOption: (insCode: string, symbol: string) => void;
  histVolatility?: number;
  hvIsFallback?: boolean;
  analyticsSettings: OptionAnalyticsSettings;
  onChangeAnalyticsSettings: (next: OptionAnalyticsSettings) => void;
}

const MONEYNESS_ITEMS: Array<SegmentedItem<MoneynessFilter>> = [
  { value: "ALL", label: "همه" },
  { value: "ITM", label: "ITM" },
  { value: "ATM", label: "ATM" },
  { value: "OTM", label: "OTM" },
];

const VIEW_MODE_ITEMS: Array<SegmentedItem<ChainViewMode>> = [
  { value: "board", label: "تابلوخوانی" },
  { value: "analytics", label: "تحلیلی" },
];

const MONEYNESS_TITLE: Record<MoneynessStatus, string> = {
  ITM: "در سود (In The Money)",
  ATM: "در نقطه سربه‌سر (At The Money)",
  OTM: "در زیان (Out of The Money)",
};

const BOARD_ONLY_SORT_KEYS = new Set<ChainSortKey>([
  "call_oi",
  "call_volume",
  "put_oi",
  "put_volume",
]);

const ANALYTICS_ONLY_SORT_KEYS = new Set<ChainSortKey>([
  "call_spread",
  "call_leverage",
  "call_iv",
  "call_bs",
  "put_spread",
  "put_leverage",
  "put_iv",
  "put_bs",
]);

const moneynessBadge = (status: MoneynessStatus | null) => {
  if (!status) return null;
  const styles: Record<MoneynessStatus, string> = {
    ITM: "bg-[#26A69A]/15 text-[#26A69A] border-[#26A69A]/35",
    ATM: "bg-[#D99B26]/15 text-[#D99B26] border-[#D99B26]/40",
    OTM: "bg-[#1C2331] text-[#9DA7B3] border-[#2B3548]",
  };
  return (
    <span
      title={MONEYNESS_TITLE[status]}
      className={`px-1 py-0.5 text-[10px] font-medium rounded border t-num ${styles[status]}`}
    >
      {status}
    </span>
  );
};

function renderChangePct(pct: number | undefined) {
  if (pct === undefined || Math.abs(pct) < 1e-9) {
    return (
      <span dir="ltr" className="inline-block text-[#636E7B] t-num">
        0.0%
      </span>
    );
  }
  const color = pct > 0 ? "text-[#26A69A]" : "text-[#EF5350]";
  return (
    <span dir="ltr" className={`inline-block t-num ${color}`}>
      {formatSignedPct(pct, 1)}
    </span>
  );
}

function spreadColorClass(status: LiquidityStatus): string {
  if (status === "tight") return "text-[#26A69A]";
  if (status === "moderate") return "text-[#D99B26]";
  if (status === "wide") return "text-[#EF5350]";
  return "text-[#D99B26]";
}

function getSortMetric(item: EnrichedChainRow, key: ChainSortKey): number | null {
  const { row, callAnalytics, putAnalytics } = item;
  switch (key) {
    case "strike":
      return row.strike_price;
    case "dte":
      return row.dte;
    case "call_oi":
      return row.call_ins_code ? row.call_oi ?? 0 : null;
    case "call_volume":
      return row.call_ins_code ? row.call_volume : null;
    case "put_oi":
      return row.put_ins_code ? row.put_oi ?? 0 : null;
    case "put_volume":
      return row.put_ins_code ? row.put_volume : null;
    case "call_spread":
      return callAnalytics?.spreadPct ?? null;
    case "call_leverage":
      return callAnalytics?.effectiveLeverage ?? null;
    case "call_iv":
      return callAnalytics?.impliedVolatility ?? null;
    case "call_bs":
      return callAnalytics?.bsDiffPct ?? null;
    case "put_spread":
      return putAnalytics?.spreadPct ?? null;
    case "put_leverage":
      return putAnalytics?.effectiveLeverage ?? null;
    case "put_iv":
      return putAnalytics?.impliedVolatility ?? null;
    case "put_bs":
      return putAnalytics?.bsDiffPct ?? null;
  }
}

interface SortHeaderButtonProps {
  label: string;
  sortKey: ChainSortKey;
  sortState: SortState | null;
  onToggleSort: (key: ChainSortKey, defaultDir?: SortDirection) => void;
  defaultDir?: SortDirection;
  title?: string;
  tooltip?: HeaderTooltipSpec;
  className?: string;
}

const SortHeaderButton: React.FC<SortHeaderButtonProps> = ({
  label,
  sortKey,
  sortState,
  onToggleSort,
  defaultDir = "desc",
  title,
  tooltip,
  className = "",
}) => {
  const active = sortState?.key === sortKey;
  const buttonEl = (
    <button
      type="button"
      onClick={() => onToggleSort(sortKey, defaultDir)}
      title={tooltip ? undefined : title}
      className={`inline-flex items-center justify-center gap-0.5 cursor-pointer select-none transition-colors hover:text-[#E6EDF3] ${
        active ? "text-[#3B82F6]" : ""
      } ${className}`}
    >
      <span className={tooltip ? "underline decoration-dotted underline-offset-[3px] decoration-current/40" : undefined}>
        {label}
      </span>
      {active ? (
        sortState.dir === "asc" ? (
          <SortAscIcon className="w-3 h-3 shrink-0" />
        ) : (
          <SortDescIcon className="w-3 h-3 shrink-0" />
        )
      ) : (
        <SortNeutralIcon className="w-3 h-3 opacity-45 shrink-0" />
      )}
    </button>
  );

  if (tooltip) {
    return (
      <MetricTooltip title={tooltip.title} content={tooltip.content} disableClickToggle>
        {buttonEl}
      </MetricTooltip>
    );
  }
  return buttonEl;
};

function renderAnalyticsSideCells(
  hasContract: boolean,
  price: number,
  analytics: OptionAnalyticsResult | null,
  sideTintClass: string,
  dimmed: boolean
) {
  const cellBg = `${sideTintClass} ${dimmed ? "opacity-25" : ""}`;
  if (!hasContract || !analytics) {
    return (
      <>
        <td className={`py-1.5 px-1 text-[#636E7B] ${cellBg}`}>—</td>
        <td className={`py-1.5 px-1 text-[#636E7B] ${cellBg}`}>—</td>
        <td className={`py-1.5 px-1 text-[#636E7B] ${cellBg}`}>—</td>
        <td className={`py-1.5 px-1 text-[#636E7B] ${cellBg}`}>—</td>
        <td className={`py-1.5 px-1 text-[#636E7B] ${cellBg}`}>—</td>
        <td className={`py-1.5 px-1 text-[#636E7B] ${cellBg}`}>—</td>
        <td className={`py-1.5 px-1 text-[#636E7B] ${cellBg}`}>—</td>
      </>
    );
  }

  const spreadText =
    analytics.spreadPct !== null
      ? `${analytics.spreadPct.toFixed(1)}%`
      : analytics.liquidityStatus === "no_ask"
      ? "بدون عرضه"
      : analytics.liquidityStatus === "no_bid"
      ? "بدون تقاضا"
      : "—";
  const spreadClr =
    analytics.spreadPct !== null ||
    analytics.liquidityStatus === "no_ask" ||
    analytics.liquidityStatus === "no_bid"
      ? spreadColorClass(analytics.liquidityStatus)
      : "text-[#636E7B]";

  const bsColor =
    analytics.bsDiffPct === null
      ? "text-[#636E7B]"
      : analytics.bsDiffPct < -0.05
      ? "text-[#26A69A]"
      : analytics.bsDiffPct > 0.05
      ? "text-[#EF5350]"
      : "text-[#E6EDF3]";

  const deltaColor =
    analytics.delta === null
      ? "text-[#636E7B]"
      : analytics.delta >= 0
      ? "text-[#26A69A]"
      : "text-[#EF5350]";

  return (
    <>
      <td className={`py-1.5 px-1 text-[#E6EDF3] font-medium ${cellBg}`}>
        {price > 0 ? formatInt(price) : "—"}
      </td>
      <td
        className={`py-1.5 px-1 ${cellBg}`}
        title={
          analytics.breakEven !== null
            ? `نقطه سربه‌سر: ${formatInt(analytics.breakEven)} ریال`
            : undefined
        }
      >
        {analytics.breakEvenPct !== null ? (
          <bdi dir="ltr" className="text-[#CBD5E1]">
            {formatSignedPct(analytics.breakEvenPct, 1)}
          </bdi>
        ) : (
          <span className="text-[#636E7B]">—</span>
        )}
      </td>
      <td className={`py-1.5 px-1 ${cellBg}`}>
        <bdi dir="ltr" className={spreadClr}>
          {spreadText}
        </bdi>
      </td>
      <td className={`py-1.5 px-1 ${cellBg}`}>
        {analytics.effectiveLeverage !== null ? (
          <bdi dir="ltr" className="text-[#3B82F6] font-semibold">
            {analytics.effectiveLeverage.toFixed(1)}x
          </bdi>
        ) : (
          <span className="text-[#636E7B]">—</span>
        )}
      </td>
      <td className={`py-1.5 px-1 ${cellBg}`}>
        {analytics.impliedVolatility !== null ? (
          <bdi dir="ltr" className="text-[#E6EDF3]">
            {Math.round(analytics.impliedVolatility * 100)}%
          </bdi>
        ) : (
          <span className="text-[#636E7B]">—</span>
        )}
      </td>
      <td className={`py-1.5 px-1 ${cellBg}`}>
        {analytics.delta !== null ? (
          <bdi dir="ltr" className={deltaColor}>
            {analytics.delta.toFixed(2)}
          </bdi>
        ) : (
          <span className="text-[#636E7B]">—</span>
        )}
      </td>
      <td
        className={`py-1.5 px-1 ${cellBg}`}
        title={
          analytics.bsPrice !== null
            ? `قیمت تئوریک بلک‌شولز: ${formatInt(analytics.bsPrice)} ریال`
            : undefined
        }
      >
        {analytics.bsDiffPct !== null ? (
          <bdi dir="ltr" className={`font-medium ${bsColor}`}>
            {formatBsDiffPct(analytics.bsDiffPct)}
          </bdi>
        ) : (
          <span className="text-[#636E7B]">—</span>
        )}
      </td>
    </>
  );
}

export const OptionChainTable: React.FC<OptionChainTableProps> = ({
  chain,
  underlyingPrice,
  selectedOptionInsCode,
  onSelectOption,
  histVolatility = DEFAULT_HIST_VOLATILITY,
  hvIsFallback = false,
  analyticsSettings,
  onChangeAnalyticsSettings,
}) => {
  const [selectedExpiry, setSelectedExpiry] = useState<number | "ALL">("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyActive, setOnlyActive] = useState<boolean>(false);
  const [moneynessFilter, setMoneynessFilter] = useState<MoneynessFilter>("ALL");
  const [viewMode, setViewMode] = useState<ChainViewMode>("board");
  const [sortState, setSortState] = useState<SortState | null>(null);

  const expiries = useMemo(() => {
    const map = new Map<number, number>();
    for (const row of chain) {
      if (!map.has(row.end_date)) {
        map.set(row.end_date, row.dte);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [chain]);

  useEffect(() => {
    if (selectedExpiry !== "ALL" && !expiries.some(([d]) => d === selectedExpiry)) {
      setSelectedExpiry("ALL");
    }
  }, [expiries, selectedExpiry]);

  useEffect(() => {
    if (!sortState) return;
    if (viewMode === "board" && ANALYTICS_ONLY_SORT_KEYS.has(sortState.key)) {
      setSortState(null);
    } else if (viewMode === "analytics" && BOARD_ONLY_SORT_KEYS.has(sortState.key)) {
      setSortState(null);
    }
  }, [viewMode, sortState]);

  const spotPrice = underlyingPrice ?? chain[0]?.underlying_price ?? 0;
  const riskFreeRate = analyticsSettings.riskFreeRatePct / 100;

  const enrichedRows = useMemo<EnrichedChainRow[]>(() => {
    // Identify nearest strike distance per expiry so ATM filter always highlights
    // closest-to-spot strikes (even when spot sits slightly outside ±2%, e.g. 2.14%)
    const minDistByExpiry = new Map<number, number>();
    for (const row of chain) {
      const spot = spotPrice > 0 ? spotPrice : row.underlying_price;
      if (spot > 0 && row.strike_price > 0) {
        const dist = Math.abs(row.strike_price - spot);
        const prev = minDistByExpiry.get(row.end_date);
        if (prev === undefined || dist < prev) {
          minDistByExpiry.set(row.end_date, dist);
        }
      }
    }

    return chain.map((row) => {
      const spot = spotPrice > 0 ? spotPrice : row.underlying_price;
      const callResolved = row.call_ins_code
        ? resolveOptionPrice(
            row.call_last,
            row.call_ask,
            analyticsSettings.priceBasis,
            row.call_close
          )
        : { price: 0, usedBasis: analyticsSettings.priceBasis };
      const putResolved = row.put_ins_code
        ? resolveOptionPrice(
            row.put_last,
            row.put_ask,
            analyticsSettings.priceBasis,
            row.put_close
          )
        : { price: 0, usedBasis: analyticsSettings.priceBasis };

      const callAnalytics = row.call_ins_code
        ? computeOptionAnalytics({
            spot,
            strike: row.strike_price,
            optionPrice: callResolved.price,
            dte: row.dte,
            type: "call",
            riskFreeRate,
            bestBid: row.call_bid,
            bestAsk: row.call_ask,
            histVolatility,
          })
        : null;

      const putAnalytics = row.put_ins_code
        ? computeOptionAnalytics({
            spot,
            strike: row.strike_price,
            optionPrice: putResolved.price,
            dte: row.dte,
            type: "put",
            riskFreeRate,
            bestBid: row.put_bid,
            bestAsk: row.put_ask,
            histVolatility,
          })
        : null;

      const minDist = minDistByExpiry.get(row.end_date);
      const isNearestAtm =
        spot > 0 &&
        minDist !== undefined &&
        Math.abs(Math.abs(row.strike_price - spot) - minDist) < 1e-9;

      const baseCallMoneyness = callAnalytics?.moneyness ?? row.call_moneyness;
      const basePutMoneyness = putAnalytics?.moneyness ?? row.put_moneyness;
      const callMoneyness: MoneynessStatus | null =
        isNearestAtm && row.call_ins_code ? "ATM" : baseCallMoneyness;
      const putMoneyness: MoneynessStatus | null =
        isNearestAtm && row.put_ins_code ? "ATM" : basePutMoneyness;

      return {
        row,
        callPrice: callResolved.price,
        putPrice: putResolved.price,
        callAnalytics,
        putAnalytics,
        callMoneyness,
        putMoneyness,
      };
    });
  }, [chain, spotPrice, analyticsSettings.priceBasis, riskFreeRate, histVolatility]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = enrichedRows.filter(({ row, callMoneyness, putMoneyness }) => {
      if (selectedExpiry !== "ALL" && row.end_date !== selectedExpiry) return false;
      if (onlyActive) {
        const hasActivity =
          row.call_volume > 0 ||
          row.put_volume > 0 ||
          (row.call_oi || 0) > 0 ||
          (row.put_oi || 0) > 0 ||
          row.call_bid > 0 ||
          row.call_ask > 0 ||
          row.put_bid > 0 ||
          row.put_ask > 0;
        if (!hasActivity) return false;
      }
      if (moneynessFilter !== "ALL") {
        if (moneynessFilter === "ATM") {
          if (callMoneyness !== "ATM" && putMoneyness !== "ATM") return false;
        } else {
          const callMatches = Boolean(row.call_ins_code) && callMoneyness === moneynessFilter;
          const putMatches = Boolean(row.put_ins_code) && putMoneyness === moneynessFilter;
          if (!callMatches && !putMatches) return false;
        }
      }
      if (q) {
        const hay = [
          row.call_symbol || "",
          row.put_symbol || "",
          String(row.strike_price),
          formatJalaliDate(row.end_date),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!sortState) return filtered;

    return [...filtered].sort((a, b) => {
      const va = getSortMetric(a, sortState.key);
      const vb = getSortMetric(b, sortState.key);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return sortState.dir === "asc" ? va - vb : vb - va;
    });
  }, [enrichedRows, selectedExpiry, onlyActive, moneynessFilter, searchQuery, sortState]);

  const handleToggleSort = (key: ChainSortKey, defaultDir: SortDirection = "desc") => {
    setSortState((prev) => {
      if (!prev || prev.key !== key) return { key, dir: defaultDir };
      if (prev.dir === defaultDir) {
        return { key, dir: defaultDir === "desc" ? "asc" : "desc" };
      }
      return null;
    });
  };

  const thAriaSort = (key: ChainSortKey): "ascending" | "descending" | "none" => {
    if (sortState?.key !== key) return "none";
    return sortState.dir === "asc" ? "ascending" : "descending";
  };

  const totalCols = viewMode === "board" ? 14 : 18;

  return (
    <div className="bg-[#11161F]">
      {/* Toolbar */}
      <div className="px-3 py-2.5 border-b border-[#232B39] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {spotPrice > 0 && (
            <span className="px-2 py-1 rounded bg-[#0B0E14] border border-[#232B39] text-[#8B949E] t-num">
              قیمت پایه: <strong className="text-[#E6EDF3]">{formatInt(spotPrice)}</strong> ریال
            </span>
          )}
          <span className="text-[#8B949E] t-num">
            نمایش {filteredAndSorted.length} از {chain.length} ردیف
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex items-center">
            <SearchIcon className="w-3.5 h-3.5 text-[#8B949E] absolute right-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نماد یا اعمال..."
              aria-label="جستجو در زنجیره اختیار"
              className="h-10 md:h-7 pr-8 pl-6 bg-[#0B0E14] border border-[#232B39] focus:border-[#3B82F6] rounded text-[11.5px] text-[#E6EDF3] placeholder-[#636E7B] w-44 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="پاک کردن جستجو"
                onClick={() => setSearchQuery("")}
                className="absolute left-2 p-1 text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
              >
                <XIcon className="w-3 h-3" />
              </button>
            )}
          </div>

          <SegmentedControl
            value={moneynessFilter}
            items={MONEYNESS_ITEMS}
            onChange={setMoneynessFilter}
            ariaLabel="فیلتر وضعیت در سود یا زیان"
          />

          <SegmentedControl
            value={viewMode}
            items={VIEW_MODE_ITEMS}
            onChange={setViewMode}
            ariaLabel="نمای جدول زنجیره اختیار"
          />

          <AnalyticsSettingsPopover
            settings={analyticsSettings}
            onChange={onChangeAnalyticsSettings}
            histVolatility={histVolatility}
            hvIsFallback={hvIsFallback}
          />

          <TerminalSwitch
            checked={onlyActive}
            onChange={setOnlyActive}
            label="فقط قراردادهای فعال"
          />
        </div>
      </div>

      {/* Jalali Expiration Filter Pills */}
      {expiries.length > 0 && (
        <div className="px-3 py-2 border-b border-[#232B39] bg-[#0E131B] flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[#8B949E] ml-1">سررسید:</span>
          <button
            type="button"
            onClick={() => setSelectedExpiry("ALL")}
            className={`px-2.5 md:px-2 min-h-[38px] md:min-h-0 py-1 md:py-0.5 rounded border t-num transition-colors cursor-pointer ${
              selectedExpiry === "ALL"
                ? "bg-[#3B82F6] text-white border-[#3B82F6]"
                : "bg-[#11161F] text-[#8B949E] border-[#232B39] hover:text-[#E6EDF3]"
            }`}
          >
            همه ({chain.length})
          </button>
          {expiries.map(([endDate, dte]) => (
            <button
              key={endDate}
              type="button"
              onClick={() => setSelectedExpiry(endDate)}
              className={`px-2.5 md:px-2 min-h-[38px] md:min-h-0 py-1 md:py-0.5 rounded border t-num transition-colors cursor-pointer ${
                selectedExpiry === endDate
                  ? "bg-[#3B82F6] text-white border-[#3B82F6]"
                  : "bg-[#11161F] text-[#8B949E] border-[#232B39] hover:text-[#E6EDF3]"
              }`}
            >
              {formatJalaliDate(endDate)} ({dte} روز)
            </button>
          ))}
        </div>
      )}

      {/* Option Chain Table (Board View vs Quantitative Analytics View) */}
      <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
        <table className="w-full text-[11px] text-center border-collapse t-num">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#161C27] text-[#8B949E] border-b border-[#232B39] whitespace-nowrap">
              {viewMode === "board" ? (
                <>
                  <th className="py-2 px-1.5 font-semibold text-[#26A69A]">اختیار خرید (Call)</th>
                  <th className="py-2 px-1 font-medium">وضعیت</th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("call_oi")}>
                    <SortHeaderButton
                      label="م. باز"
                      sortKey="call_oi"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      title="موقعیت باز اختیار خرید"
                    />
                  </th>
                  <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("call_volume")}>
                    <SortHeaderButton
                      label="حجم"
                      sortKey="call_volume"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                    />
                  </th>
                  <th className="py-2 px-1.5 font-medium">آخرین (تغییر)</th>
                  <th className="py-2 px-1.5 font-medium">تقاضا / عرضه</th>
                </>
              ) : (
                <>
                  <th className="py-2 px-1.5 font-semibold text-[#26A69A]">اختیار خرید (Call)</th>
                  <th className="py-2 px-1 font-medium">قیمت</th>
                  <th className="py-2 px-1 font-medium">
                    <MetricTooltip
                      title={ANALYTICAL_HEADER_TOOLTIPS.breakeven.title}
                      content={ANALYTICAL_HEADER_TOOLTIPS.breakeven.content}
                    >
                      <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">سربه‌سر%</span>
                    </MetricTooltip>
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("call_spread")}>
                    <SortHeaderButton
                      label="اسپرد%"
                      sortKey="call_spread"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      defaultDir="asc"
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.spread}
                    />
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("call_leverage")}>
                    <SortHeaderButton
                      label="اهرم"
                      sortKey="call_leverage"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.leverage}
                    />
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("call_iv")}>
                    <SortHeaderButton
                      label="IV%"
                      sortKey="call_iv"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.iv}
                    />
                  </th>
                  <th className="py-2 px-1 font-medium">
                    <MetricTooltip
                      title={ANALYTICAL_HEADER_TOOLTIPS.delta.title}
                      content={ANALYTICAL_HEADER_TOOLTIPS.delta.content}
                    >
                      <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">Δ</span>
                    </MetricTooltip>
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("call_bs")}>
                    <SortHeaderButton
                      label="BS%"
                      sortKey="call_bs"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      defaultDir="asc"
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.bs}
                    />
                  </th>
                </>
              )}

              <th
                className="py-2 px-2 bg-[#1B2230] border-x border-[#232B39] text-[#E6EDF3] font-bold"
                aria-sort={thAriaSort("strike")}
              >
                <SortHeaderButton
                  label="قیمت اعمال"
                  sortKey="strike"
                  sortState={sortState}
                  onToggleSort={handleToggleSort}
                  defaultDir="asc"
                />
              </th>
              <th
                className="py-2 px-1.5 bg-[#1B2230] border-l border-[#232B39] text-[#8B949E] font-medium"
                aria-sort={thAriaSort("dte")}
              >
                <SortHeaderButton
                  label="سررسید"
                  sortKey="dte"
                  sortState={sortState}
                  onToggleSort={handleToggleSort}
                  defaultDir="asc"
                />
              </th>

              {viewMode === "board" ? (
                <>
                  <th className="py-2 px-1.5 font-semibold text-[#EF5350]">اختیار فروش (Put)</th>
                  <th className="py-2 px-1 font-medium">وضعیت</th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("put_oi")}>
                    <SortHeaderButton
                      label="م. باز"
                      sortKey="put_oi"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      title="موقعیت باز اختیار فروش"
                    />
                  </th>
                  <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("put_volume")}>
                    <SortHeaderButton
                      label="حجم"
                      sortKey="put_volume"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                    />
                  </th>
                  <th className="py-2 px-1.5 font-medium">آخرین (تغییر)</th>
                  <th className="py-2 px-1.5 font-medium">تقاضا / عرضه</th>
                </>
              ) : (
                <>
                  <th className="py-2 px-1.5 font-semibold text-[#EF5350]">اختیار فروش (Put)</th>
                  <th className="py-2 px-1 font-medium">قیمت</th>
                  <th className="py-2 px-1 font-medium">
                    <MetricTooltip
                      title={ANALYTICAL_HEADER_TOOLTIPS.breakeven.title}
                      content={ANALYTICAL_HEADER_TOOLTIPS.breakeven.content}
                    >
                      <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">سربه‌سر%</span>
                    </MetricTooltip>
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("put_spread")}>
                    <SortHeaderButton
                      label="اسپرد%"
                      sortKey="put_spread"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      defaultDir="asc"
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.spread}
                    />
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("put_leverage")}>
                    <SortHeaderButton
                      label="اهرم"
                      sortKey="put_leverage"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.leverage}
                    />
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("put_iv")}>
                    <SortHeaderButton
                      label="IV%"
                      sortKey="put_iv"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.iv}
                    />
                  </th>
                  <th className="py-2 px-1 font-medium">
                    <MetricTooltip
                      title={ANALYTICAL_HEADER_TOOLTIPS.delta.title}
                      content={ANALYTICAL_HEADER_TOOLTIPS.delta.content}
                    >
                      <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">Δ</span>
                    </MetricTooltip>
                  </th>
                  <th className="py-2 px-1 font-medium" aria-sort={thAriaSort("put_bs")}>
                    <SortHeaderButton
                      label="BS%"
                      sortKey="put_bs"
                      sortState={sortState}
                      onToggleSort={handleToggleSort}
                      defaultDir="asc"
                      tooltip={ANALYTICAL_HEADER_TOOLTIPS.bs}
                    />
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {filteredAndSorted.length === 0 ? (
              <tr>
                <td colSpan={totalCols} className="py-8 text-[#636E7B]">
                  قراردادی با فیلترهای انتخاب‌شده یافت نشد
                </td>
              </tr>
            ) : (
              filteredAndSorted.map(
                ({
                  row,
                  callPrice,
                  putPrice,
                  callAnalytics,
                  putAnalytics,
                  callMoneyness,
                  putMoneyness,
                }) => {
                  const isCallSelected =
                    row.call_ins_code !== null && row.call_ins_code === selectedOptionInsCode;
                  const isPutSelected =
                    row.put_ins_code !== null && row.put_ins_code === selectedOptionInsCode;
                  const isAtmRow = callMoneyness === "ATM" || putMoneyness === "ATM";
                  const callDimmed =
                    (moneynessFilter === "ITM" || moneynessFilter === "OTM") &&
                    callMoneyness !== moneynessFilter;
                  const putDimmed =
                    (moneynessFilter === "ITM" || moneynessFilter === "OTM") &&
                    putMoneyness !== moneynessFilter;

                  const callBg = `bg-[#26A69A]/[0.03] ${callDimmed ? "opacity-25" : ""}`;
                  const putBg = `bg-[#EF5350]/[0.03] ${putDimmed ? "opacity-25" : ""}`;

                  return (
                    <tr
                      key={`${row.end_date}_${row.strike_price}`}
                      className={`border-b border-[#1B222F] hover:bg-[#1A2230] transition-colors whitespace-nowrap ${
                        isAtmRow ? "bg-[#D99B26]/[0.09]" : ""
                      }`}
                    >
                      {/* Call side */}
                      <td className={`py-1.5 px-1.5 ${callBg}`}>
                        {row.call_ins_code && row.call_symbol ? (
                          <button
                            type="button"
                            onClick={() => onSelectOption(row.call_ins_code!, row.call_symbol!)}
                            className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              isCallSelected
                                ? "bg-[#26A69A] text-[#0B0E14]"
                                : "bg-[#26A69A]/15 text-[#26A69A] hover:bg-[#26A69A]/25"
                            }`}
                          >
                            {row.call_symbol}
                          </button>
                        ) : (
                          <span className="text-[#636E7B]">—</span>
                        )}
                      </td>

                      {viewMode === "board" ? (
                        <>
                          <td className={`py-1.5 px-1 ${callBg}`}>
                            {moneynessBadge(callMoneyness)}
                          </td>
                          <td className={`py-1.5 px-1 text-[#D99B26] ${callBg}`}>
                            {formatCompactCount(row.call_oi ?? 0)}
                          </td>
                          <td className={`py-1.5 px-1.5 text-[#E6EDF3] ${callBg}`}>
                            {formatInt(row.call_volume)}
                          </td>
                          <td className={`py-1.5 px-1.5 ${callBg}`}>
                            <div className="text-[#E6EDF3] font-medium">
                              {formatInt(row.call_last)}
                            </div>
                            <div className="text-[10px]">
                              {renderChangePct(row.call_change_pct)}
                            </div>
                          </td>
                          <td className={`py-1.5 px-1.5 text-[#8B949E] ${callBg}`} dir="ltr">
                            <span className="text-[#26A69A]">{formatInt(row.call_bid)}</span>
                            <span className="text-[#636E7B] mx-0.5">/</span>
                            <span className="text-[#EF5350]">{formatInt(row.call_ask)}</span>
                          </td>
                        </>
                      ) : (
                        renderAnalyticsSideCells(
                          Boolean(row.call_ins_code),
                          callPrice,
                          callAnalytics,
                          "bg-[#26A69A]/[0.03]",
                          callDimmed
                        )
                      )}

                      {/* Central Strike & Expiry Spine */}
                      <td
                        className={`py-1.5 px-2 border-x border-[#232B39] font-bold ${
                          isAtmRow ? "bg-[#D99B26]/20 text-[#D99B26]" : "bg-[#141A24] text-[#E6EDF3]"
                        }`}
                      >
                        {formatInt(row.strike_price)}
                      </td>
                      <td className="py-1.5 px-1.5 bg-[#141A24] border-l border-[#232B39] text-[#8B949E]">
                        <bdi dir="ltr">{formatJalaliDate(row.end_date)}</bdi>{" "}
                        <bdi dir="rtl" className="text-[#636E7B]">
                          ({row.dte} روز)
                        </bdi>
                      </td>

                      {/* Put side */}
                      <td className={`py-1.5 px-1.5 ${putBg}`}>
                        {row.put_ins_code && row.put_symbol ? (
                          <button
                            type="button"
                            onClick={() => onSelectOption(row.put_ins_code!, row.put_symbol!)}
                            className={`px-2 py-0.5 rounded font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              isPutSelected
                                ? "bg-[#EF5350] text-white"
                                : "bg-[#EF5350]/15 text-[#EF5350] hover:bg-[#EF5350]/25"
                            }`}
                          >
                            {row.put_symbol}
                          </button>
                        ) : (
                          <span className="text-[#636E7B]">—</span>
                        )}
                      </td>

                      {viewMode === "board" ? (
                        <>
                          <td className={`py-1.5 px-1 ${putBg}`}>
                            {moneynessBadge(putMoneyness)}
                          </td>
                          <td className={`py-1.5 px-1 text-[#D99B26] ${putBg}`}>
                            {formatCompactCount(row.put_oi ?? 0)}
                          </td>
                          <td className={`py-1.5 px-1.5 text-[#E6EDF3] ${putBg}`}>
                            {formatInt(row.put_volume)}
                          </td>
                          <td className={`py-1.5 px-1.5 ${putBg}`}>
                            <div className="text-[#E6EDF3] font-medium">
                              {formatInt(row.put_last)}
                            </div>
                            <div className="text-[10px]">
                              {renderChangePct(row.put_change_pct)}
                            </div>
                          </td>
                          <td className={`py-1.5 px-1.5 text-[#8B949E] ${putBg}`} dir="ltr">
                            <span className="text-[#26A69A]">{formatInt(row.put_bid)}</span>
                            <span className="text-[#636E7B] mx-0.5">/</span>
                            <span className="text-[#EF5350]">{formatInt(row.put_ask)}</span>
                          </td>
                        </>
                      ) : (
                        renderAnalyticsSideCells(
                          Boolean(row.put_ins_code),
                          putPrice,
                          putAnalytics,
                          "bg-[#EF5350]/[0.03]",
                          putDimmed
                        )
                      )}
                    </tr>
                  );
                }
              )
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
