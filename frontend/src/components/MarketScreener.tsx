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
  if (status === "tight") return "text-[#26A69A]";
  if (status === "moderate") return "text-[#D99B26]";
  if (status === "wide") return "text-[#EF5350]";
  return "text-[#D99B26]";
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
      className={`inline-flex items-center justify-center gap-0.5 cursor-pointer select-none transition-colors hover:text-[#E6EDF3] ${
        active ? "text-[#3B82F6]" : ""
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
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("ALL");
  const [moneynessFilter, setMoneynessFilter] = useState<MoneynessFilter>("ALL");
  const [dteMinStr, setDteMinStr] = useState("");
  const [dteMaxStr, setDteMaxStr] = useState("");
  const [minValuePreset, setMinValuePreset] = useState<MinValuePreset>("0");
  const [onlyLiquid, setOnlyLiquid] = useState(false);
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
    <div className="bg-[#11161F]" data-testid="market-screener-panel">
      {/* Row 1 Filters: Search, Type, Moneyness, Settings & Refresh */}
      <div className="px-3 py-2.5 border-b border-[#232B39] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex items-center">
            <SearchIcon className="w-3.5 h-3.5 text-[#8B949E] absolute right-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نماد اختیار یا پایه..."
              aria-label="جستجو در دیده‌بان کل بازار"
              data-testid="screener-search-input"
              className="h-10 md:h-7 pr-8 pl-6 bg-[#0B0E14] border border-[#232B39] focus:border-[#3B82F6] rounded text-[11.5px] text-[#E6EDF3] placeholder-[#636E7B] w-48 focus:outline-none"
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
          <span className="text-[#8B949E] t-num" data-testid="screener-count-label">
            نمایش <strong className="text-[#E6EDF3]">{filteredAndSorted.length}</strong> از{" "}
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
            className="min-h-[40px] md:min-h-0 md:h-7 px-2.5 bg-[#0B0E14] border border-[#232B39] hover:border-[#3B82F6]/60 rounded text-[11px] text-[#E6EDF3] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#3B82F6]" : ""}`} />
            <span>بروزرسانی</span>
          </button>
        </div>
      </div>

      {/* Row 2 Filters: DTE Range + Min Trade Value + Liquidity Switch */}
      <div className="px-3 py-2 border-b border-[#232B39] bg-[#0E131B] flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[#8B949E] ml-1">روز تا سررسید (DTE):</span>
          {DTE_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setDteMinStr(chip.min);
                setDteMaxStr(chip.max);
              }}
              className={`px-2.5 md:px-2 min-h-[40px] md:min-h-0 md:h-6 rounded border t-num transition-colors cursor-pointer whitespace-nowrap ${
                activeDtePreset === chip.id
                  ? "bg-[#3B82F6] text-white border-[#3B82F6]"
                  : "bg-[#11161F] text-[#8B949E] border-[#232B39] hover:text-[#E6EDF3]"
              }`}
            >
              {chip.label}
            </button>
          ))}
          <div className="inline-flex items-center gap-1 mr-1 text-[#8B949E]">
            <span>از</span>
            <input
              type="number"
              min={0}
              max={999}
              value={dteMinStr}
              onChange={(e) => setDteMinStr(e.target.value)}
              placeholder="0"
              aria-label="حداقل روز تا سررسید"
              className="w-12 h-10 md:h-6 px-1.5 bg-[#0B0E14] border border-[#232B39] focus:border-[#3B82F6] rounded text-center text-[#E6EDF3] t-num focus:outline-none"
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
              className="w-12 h-10 md:h-6 px-1.5 bg-[#0B0E14] border border-[#232B39] focus:border-[#3B82F6] rounded text-center text-[#E6EDF3] t-num focus:outline-none"
              dir="ltr"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#8B949E] ml-1">حداقل ارزش:</span>
            {MIN_VALUE_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setMinValuePreset(chip.id)}
                className={`px-2.5 md:px-2 min-h-[40px] md:min-h-0 md:h-6 rounded border t-num transition-colors cursor-pointer whitespace-nowrap ${
                  minValuePreset === chip.id
                    ? "bg-[#3B82F6] text-white border-[#3B82F6]"
                    : "bg-[#11161F] text-[#8B949E] border-[#232B39] hover:text-[#E6EDF3]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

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
          <div className="px-3 py-2 bg-[#EF5350]/10 border-b border-[#EF5350]/30 text-[11.5px] text-[#EF5350]">
            خطا در دریافت داده‌های دیده‌بان: {error}
          </div>
        )}
        <table className="w-full text-[11px] text-center border-collapse t-num">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#161C27] text-[#8B949E] border-b border-[#232B39] whitespace-nowrap">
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
                <td colSpan={15} className="py-10 text-[#B6C2CF]">
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#3B82F6] border-t-transparent animate-spin" />
                    <span>در حال دریافت قراردادهای کل بازار...</span>
                  </span>
                </td>
              </tr>
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={15} className="py-10 text-[#636E7B]">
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
                    : "text-[#636E7B]";

                const deltaClr =
                  analytics.delta === null
                    ? "text-[#636E7B]"
                    : analytics.delta >= 0
                    ? "text-[#26A69A]"
                    : "text-[#EF5350]";

                const bsClr =
                  analytics.bsDiffPct === null
                    ? "text-[#636E7B]"
                    : analytics.bsDiffPct < -0.05
                    ? "text-[#26A69A]"
                    : analytics.bsDiffPct > 0.05
                    ? "text-[#EF5350]"
                    : "text-[#E6EDF3]";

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
                    className={`border-b border-[#1B222F] hover:bg-[#1A2230] transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected ? "bg-[#3B82F6]/15" : ""
                    }`}
                  >
                    <td className="py-1.5 px-2 text-right">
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
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded font-semibold transition-opacity hover:opacity-90 ${
                          isSelected
                            ? "bg-[#3B82F6] text-white"
                            : isCall
                            ? "bg-[#26A69A]/15 text-[#26A69A]"
                            : "bg-[#EF5350]/15 text-[#EF5350]"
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
                    </td>
                    <td className="py-1.5 px-1.5 text-[#E6EDF3] font-medium">{item.ua_symbol}</td>
                    <td className="py-1.5 px-1">
                      <span
                        className={`px-1.5 py-0.5 text-[10px] rounded border ${
                          isCall
                            ? "bg-[#26A69A]/10 text-[#26A69A] border-[#26A69A]/30"
                            : "bg-[#EF5350]/10 text-[#EF5350] border-[#EF5350]/30"
                        }`}
                      >
                        {isCall ? "خرید" : "فروش"}
                      </span>
                    </td>
                    <td className="py-1.5 px-1">
                      {moneyness ? (
                        <span
                          className={`px-1 py-0.5 text-[10px] rounded border font-medium ${
                            moneyness === "ITM"
                              ? "bg-[#26A69A]/15 text-[#26A69A] border-[#26A69A]/35"
                              : moneyness === "ATM"
                              ? "bg-[#D99B26]/15 text-[#D99B26] border-[#D99B26]/40"
                              : "bg-[#1C2331] text-[#9DA7B3] border-[#2B3548]"
                          }`}
                        >
                          {moneyness}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      <bdi dir="ltr" className="text-[#E6EDF3]">
                        {formatInt(item.strike_price)}
                      </bdi>
                      <span className="text-[#636E7B] mx-1">/</span>
                      <bdi dir="ltr" className="text-[#8B949E]">
                        {formatInt(item.ua_price)}
                      </bdi>
                    </td>
                    <td className="py-1.5 px-1.5 text-[#8B949E]">
                      <bdi dir="ltr">{formatJalaliDate(item.end_date)}</bdi>{" "}
                      <bdi dir="rtl" className="text-[#636E7B]">
                        ({item.dte} روز)
                      </bdi>
                    </td>
                    <td className="py-1.5 px-1.5 font-medium text-[#E6EDF3]">
                      {price > 0 ? formatInt(price) : "—"}
                    </td>
                    <td className="py-1.5 px-1.5 text-[#3B82F6]">
                      {item.value > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <bdi dir="ltr">{valFmt.num}</bdi>
                          <span className="text-[10px] text-[#8B949E]">{valFmt.unit}</span>
                        </span>
                      ) : (
                        <span className="text-[#636E7B]">0</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5 text-[#D99B26]">{formatInt(item.open_interest)}</td>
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
                        <span className="text-[#636E7B]">—</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      <bdi dir="ltr" className={spreadClr}>
                        {spreadLabel}
                      </bdi>
                    </td>
                    <td className="py-1.5 px-1.5">
                      {analytics.effectiveLeverage !== null ? (
                        <bdi dir="ltr" className="text-[#3B82F6] font-semibold">
                          {analytics.effectiveLeverage.toFixed(1)}x
                        </bdi>
                      ) : (
                        <span className="text-[#636E7B]">—</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      {analytics.impliedVolatility !== null ? (
                        <bdi dir="ltr" className="text-[#E6EDF3]">
                          {Math.round(analytics.impliedVolatility * 100)}%
                        </bdi>
                      ) : (
                        <span className="text-[#636E7B]">—</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      {analytics.delta !== null ? (
                        <bdi dir="ltr" className={deltaClr}>
                          {analytics.delta.toFixed(2)}
                        </bdi>
                      ) : (
                        <span className="text-[#636E7B]">—</span>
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
          <div className="p-2.5 border-t border-[#232B39] bg-[#0E131B] text-center">
            <button
              type="button"
              onClick={() => setShowAllRows(true)}
              className="px-3 py-1.5 rounded bg-[#161C27] border border-[#2B3548] hover:border-[#3B82F6] text-[11.5px] text-[#E6EDF3] cursor-pointer"
            >
              نمایش همه {filteredAndSorted.length} قرارداد (اکنون ۲۰۰ مورد اول نمایش داده می‌شود)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
