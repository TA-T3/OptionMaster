import React, { useMemo, useState } from "react";
import { ScreenerContract } from "../types";
import {
  formatInt,
  formatJalaliDate,
  formatSignedPct,
  formatValueRials,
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
import { buildAppUrl, isPlainLeftClick } from "../utils/routerUtils";
import { ANALYTICAL_HEADER_TOOLTIPS, HeaderTooltipSpec, MetricTooltip } from "./MetricTooltip";
import { AnalyticsSettingsPopover } from "./ui/AnalyticsSettingsPopover";
import {
  RefreshIcon,
  SearchIcon,
  SortAscIcon,
  SortDescIcon,
  SortNeutralIcon,
  StarIcon,
  XIcon,
} from "./ui/Icons";
import { SegmentedControl, SegmentedItem } from "./ui/SegmentedControl";
import { TerminalSwitch } from "./ui/TerminalSwitch";

type TypeFilter = "ALL" | "call" | "put";
type MoneynessFilter = "ALL" | MoneynessStatus;
type DtePreset = "ALL" | "le30" | "30_60" | "gt60";
type MinValuePreset = "0" | "100M" | "500M" | "1B";
type SortDirection = "asc" | "desc";
type ScreenerSortKey =
  | "value"
  | "open_interest"
  | "dte"
  | "spread"
  | "leverage"
  | "iv"
  | "bs"
  | "breakeven";

interface SortState {
  key: ScreenerSortKey;
  dir: SortDirection;
}

interface EnrichedScreenerItem {
  item: ScreenerContract;
  price: number;
  analytics: OptionAnalyticsResult;
  moneyness: MoneynessStatus | null;
}

interface MarketScreenerProps {
  items: ScreenerContract[];
  loading: boolean;
  error: string | null;
  selectedOptionInsCode: string;
  activeUaInsCode: string;
  activeUaHv: number;
  hvIsFallback: boolean;
  analyticsSettings: OptionAnalyticsSettings;
  onChangeAnalyticsSettings: (next: OptionAnalyticsSettings) => void;
  onRefresh: () => void;
  onSelectContract: (
    uaInsCode: string,
    uaSymbol: string,
    insCode: string,
    symbol: string
  ) => void;
  fullPage?: boolean;
  watchlistCount?: number;
  isWatched?: (optionSymbol: string) => boolean;
  onToggleWatch?: (item: {
    optionSymbol: string;
    underlying: string;
    insCode?: string;
  }) => void;
}

const TYPE_ITEMS: Array<SegmentedItem<TypeFilter>> = [
  { value: "ALL", label: "همه" },
  { value: "call", label: "خرید (Call)" },
  { value: "put", label: "فروش (Put)" },
];

const MONEYNESS_ITEMS: Array<SegmentedItem<MoneynessFilter>> = [
  { value: "ALL", label: "همه" },
  { value: "ITM", label: "ITM" },
  { value: "ATM", label: "ATM" },
  { value: "OTM", label: "OTM" },
];

const DTE_CHIPS: Array<{ id: DtePreset; label: string; min: string; max: string }> = [
  { id: "ALL", label: "همه", min: "", max: "" },
  { id: "le30", label: "≤ 30 روز", min: "0", max: "30" },
  { id: "30_60", label: "30–60", min: "30", max: "60" },
  { id: "gt60", label: "> 60", min: "61", max: "" },
];

const MIN_VALUE_CHIPS: Array<{ id: MinValuePreset; label: string; minRials: number }> = [
  { id: "0", label: "همه", minRials: 0 },
  { id: "100M", label: "> 100M", minRials: 1e8 },
  { id: "500M", label: "> 500M", minRials: 5e8 },
  { id: "1B", label: "> 1B ریال", minRials: 1e9 },
];

function spreadColorClass(status: LiquidityStatus): string {
  if (status === "tight") return "text-[#00D294]";
  if (status === "moderate") return "text-[#F59E0B]";
  if (status === "wide") return "text-[#FF667F]";
  return "text-[#F59E0B]";
}

function getSortMetric(entry: EnrichedScreenerItem, key: ScreenerSortKey): number | null {
  const { item, analytics } = entry;
  switch (key) {
    case "value":
      return item.value;
    case "open_interest":
      return item.open_interest;
    case "dte":
      return item.dte;
    case "spread":
      return analytics.spreadPct;
    case "leverage":
      return analytics.effectiveLeverage;
    case "iv":
      return analytics.impliedVolatility;
    case "bs":
      return analytics.bsDiffPct;
    case "breakeven":
      return analytics.breakEvenPct;
  }
}

interface SortButtonProps {
  label: string;
  sortKey: ScreenerSortKey;
  sortState: SortState | null;
  onToggle: (key: ScreenerSortKey, defaultDir?: SortDirection) => void;
  defaultDir?: SortDirection;
  title?: string;
  tooltip?: HeaderTooltipSpec;
}

const ScreenerSortBtn: React.FC<SortButtonProps> = ({
  label,
  sortKey,
  sortState,
  onToggle,
  defaultDir = "desc",
  title,
  tooltip,
}) => {
  const active = sortState?.key === sortKey;
  const buttonEl = (
    <button
      type="button"
      onClick={() => onToggle(sortKey, defaultDir)}
      title={tooltip ? undefined : title}
      className={`inline-flex items-center justify-center gap-0.5 cursor-pointer select-none transition-colors hover:text-[#F8FAFC] ${
        active ? "text-[#34F5B5]" : ""
      }`}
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

export const MarketScreener: React.FC<MarketScreenerProps> = ({
  items,
  loading,
  error,
  selectedOptionInsCode,
  activeUaInsCode,
  activeUaHv,
  hvIsFallback,
  analyticsSettings,
  onChangeAnalyticsSettings,
  onRefresh,
  onSelectContract,
  fullPage = false,
  watchlistCount = 0,
  isWatched,
  onToggleWatch,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [moneynessFilter, setMoneynessFilter] = useState<MoneynessFilter>("ALL");
  const [dteMinStr, setDteMinStr] = useState("");
  const [dteMaxStr, setDteMaxStr] = useState("");
  const [minValuePreset, setMinValuePreset] = useState<MinValuePreset>("0");
  const [onlyLiquid, setOnlyLiquid] = useState(false);
  const [onlyWatchlist, setOnlyWatchlist] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>({ key: "value", dir: "desc" });
  const [showAllRows, setShowAllRows] = useState(false);

  const riskFreeRate = analyticsSettings.riskFreeRatePct / 100;

  // Enrich all contracts across the market using the shared optionAnalytics engine
  const enriched = useMemo<EnrichedScreenerItem[]>(() => {
    const minDistByGroup = new Map<string, number>();
    for (const item of items) {
      if (item.ua_price > 0 && item.strike_price > 0) {
        const key = `${item.ua_ins_code}_${item.end_date}`;
        const dist = Math.abs(item.strike_price - item.ua_price);
        const prev = minDistByGroup.get(key);
        if (prev === undefined || dist < prev) {
          minDistByGroup.set(key, dist);
        }
      }
    }

    return items.map((item) => {
      const hv = item.ua_ins_code === activeUaInsCode ? activeUaHv : DEFAULT_HIST_VOLATILITY;
      const resolved = resolveOptionPrice(
        item.last_price,
        item.ask,
        analyticsSettings.priceBasis,
        item.closing_price
      );
      const analytics = computeOptionAnalytics({
        spot: item.ua_price,
        strike: item.strike_price,
        optionPrice: resolved.price,
        dte: item.dte,
        type: item.option_type,
        riskFreeRate,
        bestBid: item.bid,
        bestAsk: item.ask,
        histVolatility: hv,
      });

      const minDist = minDistByGroup.get(`${item.ua_ins_code}_${item.end_date}`);
      const isNearestAtm =
        item.ua_price > 0 &&
        minDist !== undefined &&
        Math.abs(Math.abs(item.strike_price - item.ua_price) - minDist) < 1e-9;
      const moneyness: MoneynessStatus | null = isNearestAtm
        ? "ATM"
        : analytics.moneyness ?? item.moneyness;

      return {
        item,
        price: resolved.price,
        analytics,
        moneyness,
      };
    });
  }, [items, activeUaInsCode, activeUaHv, analyticsSettings.priceBasis, riskFreeRate]);

  const activeDtePreset: DtePreset | null = useMemo(() => {
    const found = DTE_CHIPS.find((c) => c.min === dteMinStr && c.max === dteMaxStr);
    return found ? found.id : null;
  }, [dteMinStr, dteMaxStr]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minValThreshold =
      MIN_VALUE_CHIPS.find((c) => c.id === minValuePreset)?.minRials ?? 0;
    const minDte = dteMinStr.trim() !== "" ? Number(dteMinStr) : null;
    const maxDte = dteMaxStr.trim() !== "" ? Number(dteMaxStr) : null;

    const filtered = enriched.filter(({ item, analytics, moneyness }) => {
      if (typeFilter !== "ALL" && item.option_type !== typeFilter) return false;
      if (moneynessFilter !== "ALL" && moneyness !== moneynessFilter) return false;
      if (minDte !== null && Number.isFinite(minDte) && item.dte < minDte) return false;
      if (maxDte !== null && Number.isFinite(maxDte) && item.dte > maxDte) return false;
      if (minValThreshold > 0 && item.value < minValThreshold) return false;
      if (onlyLiquid && (analytics.spreadPct === null || analytics.spreadPct >= 5)) {
        return false;
      }
      if (onlyWatchlist && !isWatched?.(item.symbol)) {
        return false;
      }
      if (q) {
        const hay = `${item.symbol} ${item.ua_symbol} ${item.strike_price}`.toLowerCase();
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
  }, [
    enriched,
    searchQuery,
    typeFilter,
    moneynessFilter,
    dteMinStr,
    dteMaxStr,
    minValuePreset,
    onlyLiquid,
    onlyWatchlist,
    isWatched,
    sortState,
  ]);

  const handleToggleSort = (key: ScreenerSortKey, defaultDir: SortDirection = "desc") => {
    setSortState((prev) => {
      if (!prev || prev.key !== key) return { key, dir: defaultDir };
      if (prev.dir === defaultDir) {
        return { key, dir: defaultDir === "desc" ? "asc" : "desc" };
      }
      return null;
    });
  };

  const thAriaSort = (key: ScreenerSortKey): "ascending" | "descending" | "none" => {
    if (sortState?.key !== key) return "none";
    return sortState.dir === "asc" ? "ascending" : "descending";
  };

  const visibleRows = showAllRows ? filteredAndSorted : filteredAndSorted.slice(0, 200);

  return (
    <div className="bg-[#0E1422]" data-testid="market-screener-panel">
      {/* Row 1 Filters: Search, Type, Moneyness, Settings & Refresh */}
      <div className="px-3 py-2.5 border-b border-[#1E293B]/85 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex items-center">
            <SearchIcon className="w-3.5 h-3.5 text-[#90A1B9] absolute right-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نماد اختیار یا پایه..."
              aria-label="جستجو در دیده‌بان کل بازار"
              data-testid="screener-search-input"
              className="h-10 md:h-7 pr-8 pl-6 bg-[#080C17] border border-[#1E293B] focus:border-[#00D294] rounded-md text-[11.5px] text-[#F8FAFC] placeholder-[#64748B] w-48 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="پاک کردن جستجو"
                onClick={() => setSearchQuery("")}
                className="absolute left-2 p-1 text-[#90A1B9] hover:text-[#F8FAFC] cursor-pointer"
              >
                <XIcon className="w-3 h-3" />
              </button>
            )}
          </div>

          <SegmentedControl
            value={typeFilter}
            items={TYPE_ITEMS}
            onChange={setTypeFilter}
            ariaLabel="فیلتر نوع قرارداد"
          />

          <SegmentedControl
            value={moneynessFilter}
            items={MONEYNESS_ITEMS}
            onChange={setMoneynessFilter}
            ariaLabel="فیلتر وضعیت در سود یا زیان"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-[#90A1B9] t-num" data-testid="screener-count-label">
            نمایش <strong className="text-[#F8FAFC]">{filteredAndSorted.length}</strong> از{" "}
            {items.length} قرارداد
          </span>

          <AnalyticsSettingsPopover
            settings={analyticsSettings}
            onChange={onChangeAnalyticsSettings}
            histVolatility={activeUaHv}
            hvIsFallback={hvIsFallback}
          />

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="بروزرسانی لیست کل بازار"
            className="min-h-[40px] md:min-h-0 md:h-7 px-2.5 bg-[#080C17] border border-[#1E293B] hover:border-[#00D294]/45 rounded-md text-[11px] text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#00D294]" : ""}`} />
            <span>بروزرسانی</span>
          </button>
        </div>
      </div>

      {/* Row 2 Filters: DTE Range + Min Trade Value + Liquidity Switch */}
      <div className="px-3 py-2 border-b border-[#1E293B]/85 bg-[#080C17] flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[#90A1B9] ml-1">روز تا سررسید (DTE):</span>
          {DTE_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setDteMinStr(chip.min);
                setDteMaxStr(chip.max);
              }}
              className={`px-2.5 md:px-2 min-h-[40px] md:min-h-0 md:h-6 rounded-md border t-num transition-colors cursor-pointer whitespace-nowrap ${
                activeDtePreset === chip.id
                  ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                  : "bg-[#0E1422] text-[#90A1B9] border-[#1E293B] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
              }`}
            >
              {chip.label}
            </button>
          ))}
          <div className="inline-flex items-center gap-1 mr-1 text-[#90A1B9]">
            <span>از</span>
            <input
              type="number"
              min={0}
              max={999}
              value={dteMinStr}
              onChange={(e) => setDteMinStr(e.target.value)}
              placeholder="0"
              aria-label="حداقل روز تا سررسید"
              className="w-12 h-10 md:h-6 px-1.5 bg-[#040710] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] t-num focus:outline-none"
              dir="ltr"
            />
            <span>تا</span>
            <input
              type="number"
              min={0}
              max={999}
              value={dteMaxStr}
              onChange={(e) => setDteMaxStr(e.target.value)}
              placeholder="∞"
              aria-label="حداکثر روز تا سررسید"
              className="w-12 h-10 md:h-6 px-1.5 bg-[#040710] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] t-num focus:outline-none"
              dir="ltr"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#90A1B9] ml-1">حداقل ارزش:</span>
            {MIN_VALUE_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setMinValuePreset(chip.id)}
                className={`px-2.5 md:px-2 min-h-[40px] md:min-h-0 md:h-6 rounded-md border t-num transition-colors cursor-pointer whitespace-nowrap ${
                  minValuePreset === chip.id
                    ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                    : "bg-[#0E1422] text-[#90A1B9] border-[#1E293B] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="screener-watchlist-filter"
            aria-pressed={onlyWatchlist}
            onClick={() => setOnlyWatchlist((v) => !v)}
            className={`px-2.5 md:px-2 min-h-[40px] md:min-h-0 md:h-6 rounded-md border inline-flex items-center gap-1 t-num transition-colors cursor-pointer whitespace-nowrap ${
              onlyWatchlist
                ? "bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/45"
                : "bg-[#0E1422] text-[#CBD5E1] border-[#1E293B] hover:text-[#F59E0B] hover:border-[#F59E0B]/35"
            }`}
          >
            <StarIcon className="w-3 h-3 text-[#F59E0B]" filled={onlyWatchlist || watchlistCount > 0} />
            <span>
              واچ‌لیست (<bdi dir="ltr">{watchlistCount}</bdi>)
            </span>
          </button>

          <TerminalSwitch
            checked={onlyLiquid}
            onChange={setOnlyLiquid}
            label="فقط نقدشونده (اسپرد < 5%)"
          />
        </div>
      </div>

      {/* Table */}
      <div
        className={`relative overflow-x-auto overflow-y-auto ${
          fullPage ? "max-h-[calc(100vh-260px)] min-h-[420px]" : "max-h-[520px]"
        }`}
      >
        {error && (
          <div className="px-3 py-2 bg-[#FF667F]/10 border-b border-[#FF667F]/30 text-[11.5px] text-[#FF667F]">
            خطا در دریافت داده‌های دیده‌بان: {error}
          </div>
        )}
        <table className="w-full text-[11px] text-center border-collapse t-num">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#141C2E] text-[#90A1B9] border-b border-[#1E293B] whitespace-nowrap">
              <th className="py-2 px-2 font-semibold text-right">نماد اختیار</th>
              <th className="py-2 px-1.5 font-medium">پایه</th>
              <th className="py-2 px-1 font-medium">نوع</th>
              <th className="py-2 px-1 font-medium">وضعیت</th>
              <th className="py-2 px-1.5 font-medium">اعمال / پایه</th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("dte")}>
                <ScreenerSortBtn
                  label="سررسید"
                  sortKey="dte"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  defaultDir="asc"
                />
              </th>
              <th className="py-2 px-1.5 font-medium">قیمت</th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("value")}>
                <ScreenerSortBtn
                  label="ارزش معاملات"
                  sortKey="value"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("open_interest")}>
                <ScreenerSortBtn
                  label="م. باز"
                  sortKey="open_interest"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("breakeven")}>
                <ScreenerSortBtn
                  label="سربه‌سر%"
                  sortKey="breakeven"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  defaultDir="asc"
                  tooltip={ANALYTICAL_HEADER_TOOLTIPS.breakeven}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("spread")}>
                <ScreenerSortBtn
                  label="اسپرد%"
                  sortKey="spread"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  defaultDir="asc"
                  tooltip={ANALYTICAL_HEADER_TOOLTIPS.spread}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("leverage")}>
                <ScreenerSortBtn
                  label="اهرم"
                  sortKey="leverage"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  tooltip={ANALYTICAL_HEADER_TOOLTIPS.leverage}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("iv")}>
                <ScreenerSortBtn
                  label="IV%"
                  sortKey="iv"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  tooltip={ANALYTICAL_HEADER_TOOLTIPS.iv}
                />
              </th>
              <th className="py-2 px-1.5 font-medium">
                <MetricTooltip
                  title={ANALYTICAL_HEADER_TOOLTIPS.delta.title}
                  content={ANALYTICAL_HEADER_TOOLTIPS.delta.content}
                >
                  <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">Δ</span>
                </MetricTooltip>
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("bs")}>
                <ScreenerSortBtn
                  label="BS%"
                  sortKey="bs"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  defaultDir="asc"
                  tooltip={ANALYTICAL_HEADER_TOOLTIPS.bs}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={15} className="py-10 text-[#CBD5E1]">
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#00D294] border-t-transparent animate-spin" />
                    <span>در حال دریافت قراردادهای کل بازار...</span>
                  </span>
                </td>
              </tr>
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={15} className="py-10 text-[#64748B]">
                  قراردادی با فیلترهای انتخاب‌شده یافت نشد
                </td>
              </tr>
            ) : (
              visibleRows.map(({ item, price, analytics, moneyness }) => {
                const isSelected = item.ins_code === selectedOptionInsCode;
                const valFmt = formatValueRials(item.value);
                const isCall = item.option_type === "call";

                const spreadLabel =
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
                    : "text-[#64748B]";

                const deltaClr =
                  analytics.delta === null
                    ? "text-[#64748B]"
                    : analytics.delta >= 0
                    ? "text-[#00D294]"
                    : "text-[#FF667F]";

                const bsClr =
                  analytics.bsDiffPct === null
                    ? "text-[#64748B]"
                    : analytics.bsDiffPct < -0.05
                    ? "text-[#00D294]"
                    : analytics.bsDiffPct > 0.05
                    ? "text-[#FF667F]"
                    : "text-[#F8FAFC]";

                const contractHref = buildAppUrl("/", {
                  u: item.ua_symbol,
                  o: item.symbol,
                });

                return (
                  <tr
                    key={item.ins_code}
                    onClick={() =>
                      onSelectContract(item.ua_ins_code, item.ua_symbol, item.ins_code, item.symbol)
                    }
                    title={`کلیک برای بارگذاری ${item.symbol} (${item.ua_symbol}) در ترمینال (یا Ctrl+Click روی نماد برای تب جدید)`}
                    className={`border-b border-[#1E293B]/60 hover:bg-[#141C2E]/75 transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected ? "bg-[#00D294]/[0.10]" : ""
                    }`}
                  >
                    <td className="py-1.5 px-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {onToggleWatch && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleWatch({
                                optionSymbol: item.symbol,
                                underlying: item.ua_symbol,
                                insCode: item.ins_code,
                              });
                            }}
                            aria-pressed={Boolean(isWatched?.(item.symbol))}
                            aria-label={
                              isWatched?.(item.symbol)
                                ? `حذف ${item.symbol} از واچ‌لیست`
                                : `افزودن ${item.symbol} به واچ‌لیست`
                            }
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              isWatched?.(item.symbol)
                                ? "text-[#F59E0B]"
                                : "text-[#475569] hover:text-[#F59E0B]"
                            }`}
                          >
                            <StarIcon
                              className="w-3.5 h-3.5"
                              filled={Boolean(isWatched?.(item.symbol))}
                            />
                          </button>
                        )}
                        <a
                          href={contractHref}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isPlainLeftClick(e)) {
                              e.preventDefault();
                              onSelectContract(
                                item.ua_ins_code,
                                item.ua_symbol,
                                item.ins_code,
                                item.symbol
                              );
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-semibold transition-opacity hover:opacity-90 ${
                            isSelected
                              ? "bg-[#00D294]/[0.18] text-[#34F5B5] border-[#00D294]/45"
                              : isCall
                              ? "border-transparent bg-[#00D294]/15 text-[#00D294]"
                              : "border-transparent bg-[#FF667F]/15 text-[#FF667F]"
                          }`}
                        >
                          <span>{item.symbol}</span>
                          {isSelected ? (
                            <span className="text-[9.5px] opacity-90">فعال</span>
                          ) : (
                            <span className="text-[9.5px] opacity-70" aria-hidden="true">
                              ↗
                            </span>
                          )}
                        </a>
                      </div>
                    </td>
                    <td className="py-1.5 px-1.5 text-[#F8FAFC] font-medium">{item.ua_symbol}</td>
                    <td className="py-1.5 px-1">
                      <span
                        className={`px-1.5 py-0.5 text-[10px] rounded-md border ${
                          isCall
                            ? "bg-[#00D294]/10 text-[#00D294] border-[#00D294]/30"
                            : "bg-[#FF667F]/10 text-[#FF667F] border-[#FF667F]/30"
                        }`}
                      >
                        {isCall ? "خرید" : "فروش"}
                      </span>
                    </td>
                    <td className="py-1.5 px-1">
                      {moneyness ? (
                        <span
                          className={`px-1 py-0.5 text-[10px] rounded-md border font-medium ${
                            moneyness === "ITM"
                              ? "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/35"
                              : moneyness === "ATM"
                              ? "bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/40"
                              : "bg-[#141C2E] text-[#90A1B9] border-[#283548]"
                          }`}
                        >
                          {moneyness}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      <bdi dir="ltr" className="text-[#F8FAFC]">
                        {formatInt(item.strike_price)}
                      </bdi>
                      <span className="text-[#64748B] mx-1">/</span>
                      <bdi dir="ltr" className="text-[#90A1B9]">
                        {formatInt(item.ua_price)}
                      </bdi>
                    </td>
                    <td className="py-1.5 px-1.5 text-[#90A1B9]">
                      <bdi dir="ltr">{formatJalaliDate(item.end_date)}</bdi>{" "}
                      <bdi dir="rtl" className="text-[#64748B]">
                        ({item.dte} روز)
                      </bdi>
                    </td>
                    <td className="py-1.5 px-1.5 font-medium text-[#F8FAFC]">
                      {price > 0 ? formatInt(price) : "—"}
                    </td>
                    <td className="py-1.5 px-1.5 text-[#2DD4BF]">
                      {item.value > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <bdi dir="ltr">{valFmt.num}</bdi>
                          <span className="text-[10px] text-[#90A1B9]">{valFmt.unit}</span>
                        </span>
                      ) : (
                        <span className="text-[#64748B]">0</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5 text-[#F59E0B]">{formatInt(item.open_interest)}</td>
                    <td
                      className="py-1.5 px-1.5"
                      title={
                        analytics.breakEven !== null
                          ? `سربه‌سر: ${formatInt(analytics.breakEven)} ریال`
                          : undefined
                      }
                    >
                      {analytics.breakEvenPct !== null ? (
                        <bdi dir="ltr" className="text-[#CBD5E1]">
                          {formatSignedPct(analytics.breakEvenPct, 1)}
                        </bdi>
                      ) : (
                        <span className="text-[#64748B]">—</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      <bdi dir="ltr" className={spreadClr}>
                        {spreadLabel}
                      </bdi>
                    </td>
                    <td className="py-1.5 px-1.5">
                      {analytics.effectiveLeverage !== null ? (
                        <bdi dir="ltr" className="text-[#2DD4BF] font-semibold">
                          {analytics.effectiveLeverage.toFixed(1)}x
                        </bdi>
                      ) : (
                        <span className="text-[#64748B]">—</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      {analytics.impliedVolatility !== null ? (
                        <bdi dir="ltr" className="text-[#F8FAFC]">
                          {Math.round(analytics.impliedVolatility * 100)}%
                        </bdi>
                      ) : (
                        <span className="text-[#64748B]">—</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      {analytics.delta !== null ? (
                        <bdi dir="ltr" className={deltaClr}>
                          {analytics.delta.toFixed(2)}
                        </bdi>
                      ) : (
                        <span className="text-[#64748B]">—</span>
                      )}
                    </td>
                    <td
                      className="py-1.5 px-1.5"
                      title={
                        analytics.bsPrice !== null
                          ? `قیمت بلک‌شولز: ${formatInt(analytics.bsPrice)} ریال`
                          : undefined
                      }
                    >
                      <bdi dir="ltr" className={`font-medium ${bsClr}`}>
                        {formatBsDiffPct(analytics.bsDiffPct)}
                      </bdi>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {!showAllRows && filteredAndSorted.length > 200 && (
          <div className="p-2.5 border-t border-[#1E293B] bg-[#080C17] text-center">
            <button
              type="button"
              onClick={() => setShowAllRows(true)}
              className="px-3 py-1.5 rounded-md bg-[#00D294]/10 hover:bg-[#00D294]/[0.18] text-[#2CE6AE] border border-[#00D294]/35 text-[11.5px] cursor-pointer transition-colors"
            >
              نمایش همه {filteredAndSorted.length} قرارداد (اکنون ۲۰۰ مورد اول نمایش داده می‌شود)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
