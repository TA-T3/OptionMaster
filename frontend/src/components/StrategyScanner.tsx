import React, { useMemo, useState } from "react";
import { ScreenerContract } from "../types";
import { formatInt, formatJalaliDate, formatSignedPct } from "../utils/formatters";
import { buildAppUrl, isPlainLeftClick } from "../utils/routerUtils";
import {
  formatCappedReturnPct,
  scanStrategies,
  StrategyOpportunity,
  StrategyType,
} from "../utils/strategyScanner";
import { HeaderTooltipSpec, MetricTooltip } from "./MetricTooltip";
import { RefreshIcon, SearchIcon, SortAscIcon, SortDescIcon, SortNeutralIcon, XIcon } from "./ui/Icons";
import { SegmentedControl, SegmentedItem } from "./ui/SegmentedControl";
import { TerminalSwitch } from "./ui/TerminalSwitch";

interface StrategyScannerProps {
  items: ScreenerContract[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onSelectContract: (uaInsCode: string, uaSymbol: string, insCode: string, symbol: string) => void;
  onSimulateStrategy: (opportunity: StrategyOpportunity) => void;
  fullPage?: boolean;
}

type DtePreset = "ALL" | "5_30" | "30_60" | "gt60";
type CapacityPreset = 0 | 10 | 50 | 100;
type BreakEvenFilter = "ALL" | "le0" | "le5" | "le10" | "le20";
type SortDirection = "asc" | "desc";
type ScannerSortKey =
  | "dte"
  | "capital"
  | "max_profit"
  | "static_or_rr"
  | "breakeven"
  | "total_return"
  | "monthly_return"
  | "annual_return"
  | "capacity";

interface SortState {
  key: ScannerSortKey;
  dir: SortDirection;
}

const STRATEGY_LABELS: Record<StrategyType, string> = {
  covered_call: "کاور کال",
  bull_call: "کال اسپرد صعودی",
  bear_put: "پوت اسپرد نزولی",
  conversion: "آربیتراژ کانورژن",
};

const DTE_CHIPS: Array<{ id: DtePreset; label: string; min: string; max: string }> = [
  { id: "ALL", label: "همه", min: "", max: "" },
  { id: "5_30", label: "5–30 روز", min: "5", max: "30" },
  { id: "30_60", label: "30–60", min: "30", max: "60" },
  { id: "gt60", label: "> 60", min: "61", max: "" },
];

const CAPACITY_CHIPS: Array<{ value: CapacityPreset; label: string }> = [
  { value: 0, label: "همه" },
  { value: 10, label: "≥ 10" },
  { value: 50, label: "≥ 50" },
  { value: 100, label: "≥ 100" },
];

const BREAKEVEN_CHIPS: Array<{ id: BreakEvenFilter; label: string; maxPct: number | null }> = [
  { id: "ALL", label: "همه", maxPct: null },
  { id: "le0", label: "≤ 0%", maxPct: 0 },
  { id: "le5", label: "≤ 5%", maxPct: 5 },
  { id: "le10", label: "≤ 10%", maxPct: 10 },
  { id: "le20", label: "≤ 20%", maxPct: 20 },
];

const SCANNER_TOOLTIPS: Record<
  "capital" | "maxProfit" | "staticReturn" | "rr" | "breakeven" | "monthly" | "capacity" | "fees",
  HeaderTooltipSpec
> = {
  capital: {
    title: "سرمایه خالص درگیر",
    content: (
      <>
        خالص وجه نقد لازم برای اجرای ۱ واحد استراتژی (خرید سهم با{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          Ask/Spot
        </bdi>{" "}
        منهای دریافتی فروش اختیار روی{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          Bid
        </bdi>
        ).
      </>
    ),
  },
  maxProfit: {
    title: "حداکثر سود در سررسید",
    content: "سود ریالی خالص در بهترین سناریوی قیمت سهم پایه هنگام سررسید با قیمت‌های واقعی صف.",
  },
  staticReturn: {
    title: "بازده ثبات قیمت پایه",
    content: (
      <>
        درصد سود استراتژی کاور کال در حالتی که قیمت سهم پایه تا سررسید دقیقاً بدون تغییر بماند (
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          S_T = Spot
        </bdi>
        ).
      </>
    ),
  },
  rr: {
    title: "نسبت پاداش به ریسک (R:R)",
    content: (
      <>
        نسبت حداکثر سود به حداکثر زیان (Debit پرداختی)؛ مثلاً{" "}
        <bdi dir="ltr" className="text-[#2DD4BF] font-medium">
          1.5x
        </bdi>{" "}
        یعنی حداکثر سود ۱.۵ برابر ریسک است.
      </>
    ),
  },
  breakeven: {
    title: "نقطه سربه‌سر و فاصله تا قیمت پایه",
    content: (
      <>
        در کاور کال فاصله منفی (مثلاً{" "}
        <bdi dir="ltr" className="text-[#00D294] font-medium">
          -6.5%
        </bdi>
        ) یعنی تا ۶.۵٪ افت سهم هم وارد زیان نمی‌شوید.
      </>
    ),
  },
  monthly: {
    title: "بازده ماهانه معادل",
    content: (
      <>
        بازده کل استراتژی تعدیل‌شده به مقیاس ۳۰ روزه ({" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          Total% × 30 / DTE
        </bdi>
        ) برای مقایسه بین سررسیدهای مختلف.
      </>
    ),
  },
  capacity: {
    title: "ظرفیت قابل اجرا روی صف اول",
    content:
      "حداقل تعداد قرارداد موجود در بهترین مظنه خرید/فروش پایه‌های اختیار استراتژی (محدوده قابل معامله بدون لغزش قیمت).",
  },
  fees: {
    title: "کارمزدهای معاملاتی بورس ایران",
    content: (
      <>
        کارمزد معامله اختیار:{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          0.103%
        </bdi>{" "}
        · خرید سهام پایه:{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          0.3712%
        </bdi>{" "}
        (در صندوق‌های ETF سهامی/اهرم کمتر است) · کارمزد اعمال:{" "}
        <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
          0.05%
        </bdi>
        .
      </>
    ),
  },
};

function formatCompactRials(val: number): string {
  if (!Number.isFinite(val)) return "—";
  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

function getSortMetric(opp: StrategyOpportunity, key: ScannerSortKey): number | null {
  switch (key) {
    case "dte":
      return opp.dte;
    case "capital":
      return opp.capitalRequired;
    case "max_profit":
      return opp.maxProfit;
    case "static_or_rr":
      return opp.strategyType === "covered_call" ? opp.staticReturnPct : opp.riskReward;
    case "breakeven":
      return opp.breakEvenPct;
    case "total_return":
      return opp.totalReturnPct;
    case "monthly_return":
      return opp.monthlyReturnPct;
    case "annual_return":
      return opp.annualReturnPct;
    case "capacity":
      return opp.minCapacity;
  }
}

interface ScannerSortBtnProps {
  label: string;
  sortKey: ScannerSortKey;
  sortState: SortState;
  onToggle: (key: ScannerSortKey, defaultDir?: SortDirection) => void;
  defaultDir?: SortDirection;
  tooltip?: HeaderTooltipSpec;
}

const ScannerSortBtn: React.FC<ScannerSortBtnProps> = ({
  label,
  sortKey,
  sortState,
  onToggle,
  defaultDir = "desc",
  tooltip,
}) => {
  const active = sortState.key === sortKey;
  const buttonEl = (
    <button
      type="button"
      onClick={() => onToggle(sortKey, defaultDir)}
      className={`inline-flex items-center justify-center gap-0.5 cursor-pointer select-none transition-colors hover:text-[#F8FAFC] ${
        active ? "text-[#34F5B5]" : ""
      }`}
    >
      <span
        className={
          tooltip ? "underline decoration-dotted underline-offset-[3px] decoration-current/40" : undefined
        }
      >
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

export const StrategyScanner: React.FC<StrategyScannerProps> = ({
  items,
  loading,
  error,
  onRefresh,
  onSelectContract,
  onSimulateStrategy,
  fullPage = true,
}) => {
  const [strategyType, setStrategyType] = useState<StrategyType>("covered_call");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [dteMinStr, setDteMinStr] = useState<string>("5");
  const [dteMaxStr, setDteMaxStr] = useState<string>("");
  const [minCapacity, setMinCapacity] = useState<CapacityPreset>(0);
  const [onlyPositiveReturn, setOnlyPositiveReturn] = useState<boolean>(true);
  const [breakEvenFilter, setBreakEvenFilter] = useState<BreakEvenFilter>("ALL");
  const [includeFees, setIncludeFees] = useState<boolean>(true);
  const [sortState, setSortState] = useState<SortState>({ key: "monthly_return", dir: "desc" });

  // Compute opportunities per strategy so user gets instant feedback and live counts on all 4 tabs
  const allByStrategy = useMemo(() => {
    const opts = { includeFees, maxResults: Infinity };
    return {
      covered_call: scanStrategies(items, "covered_call", opts),
      bull_call: scanStrategies(items, "bull_call", opts),
      bear_put: scanStrategies(items, "bear_put", opts),
      conversion: scanStrategies(items, "conversion", opts),
    };
  }, [items, includeFees]);

  const rawOpportunities = allByStrategy[strategyType];

  const activeDtePreset = useMemo<DtePreset | null>(() => {
    const hit = DTE_CHIPS.find((c) => c.min === dteMinStr && c.max === dteMaxStr);
    return hit ? hit.id : null;
  }, [dteMinStr, dteMaxStr]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minDte = dteMinStr.trim() ? Math.max(1, Number(dteMinStr)) : null;
    const maxDte = dteMaxStr.trim() ? Math.max(1, Number(dteMaxStr)) : null;
    const beSpec = BREAKEVEN_CHIPS.find((b) => b.id === breakEvenFilter);
    const maxBePct = strategyType !== "conversion" && beSpec ? beSpec.maxPct : null;

    const filtered = rawOpportunities.filter((opp) => {
      if (minDte !== null && Number.isFinite(minDte) && opp.dte < minDte) return false;
      if (maxDte !== null && Number.isFinite(maxDte) && opp.dte > maxDte) return false;
      if (minCapacity > 0 && opp.minCapacity < minCapacity) return false;
      if (onlyPositiveReturn && (opp.maxProfit <= 0 || opp.monthlyReturnPct <= 0)) return false;
      if (maxBePct !== null) {
        if (opp.breakEvenPct === null || opp.breakEvenPct > maxBePct) return false;
      }
      if (q) {
        const hay = [
          opp.uaSymbol,
          ...opp.legs.map((l) => l.symbol),
          ...opp.legs.map((l) => (l.strike > 0 ? String(l.strike) : "")),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      const va = getSortMetric(a, sortState.key);
      const vb = getSortMetric(b, sortState.key);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return sortState.dir === "asc" ? va - vb : vb - va;
    });

    return { totalFiltered: sorted.length, rows: sorted.slice(0, 250) };
  }, [
    rawOpportunities,
    searchQuery,
    dteMinStr,
    dteMaxStr,
    minCapacity,
    onlyPositiveReturn,
    breakEvenFilter,
    strategyType,
    sortState,
  ]);

  const strategyItems = useMemo<Array<SegmentedItem<StrategyType>>>(
    () => [
      {
        value: "covered_call",
        label: STRATEGY_LABELS.covered_call,
        badge: allByStrategy.covered_call.length,
      },
      {
        value: "bull_call",
        label: STRATEGY_LABELS.bull_call,
        badge: allByStrategy.bull_call.length,
      },
      {
        value: "bear_put",
        label: STRATEGY_LABELS.bear_put,
        badge: allByStrategy.bear_put.length,
      },
      {
        value: "conversion",
        label: STRATEGY_LABELS.conversion,
        badge: allByStrategy.conversion.length,
      },
    ],
    [allByStrategy]
  );

  const handleToggleSort = (key: ScannerSortKey, defaultDir: SortDirection = "desc") => {
    setSortState((prev) => {
      if (prev.key !== key) return { key, dir: defaultDir };
      return { key, dir: prev.dir === "desc" ? "asc" : "desc" };
    });
  };

  const thAriaSort = (key: ScannerSortKey): "ascending" | "descending" | "none" => {
    if (sortState.key !== key) return "none";
    return sortState.dir === "asc" ? "ascending" : "descending";
  };

  return (
    <div className="bg-[#0E1422] min-w-0 max-w-full" data-testid="strategy-scanner-panel">
      {/* Row 1: Strategy Tabs + Fee Toggle + Count & Refresh */}
      <div className="px-3 py-2.5 border-b border-[#1E293B]/85 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <SegmentedControl
            value={strategyType}
            items={strategyItems}
            onChange={(next) => setStrategyType(next)}
            ariaLabel="انتخاب استراتژی معاملاتی"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
          <div className="inline-flex items-center gap-1.5">
            <TerminalSwitch
              checked={includeFees}
              onChange={setIncludeFees}
              label="لحاظ کردن کارمزد معاملاتی"
              id="scanner-fees-switch"
            />
            <MetricTooltip
              title={SCANNER_TOOLTIPS.fees.title}
              content={SCANNER_TOOLTIPS.fees.content}
            >
              <span className="text-[#90A1B9] underline decoration-dotted underline-offset-[3px] decoration-current/40 text-[10.5px]">
                جزئیات نرخ
              </span>
            </MetricTooltip>
          </div>

          <span className="text-[#90A1B9] t-num" data-testid="scanner-count-label">
            نمایش <strong className="text-[#F8FAFC]">{filteredAndSorted.rows.length}</strong> از{" "}
            {filteredAndSorted.totalFiltered} فرصت
          </span>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="min-h-[40px] md:min-h-0 md:h-7 px-2.5 bg-[#080C17] border border-[#1E293B] hover:border-[#00D294]/45 rounded-md text-[11px] text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#00D294]" : ""}`} />
            <span>بروزرسانی</span>
          </button>
        </div>
      </div>

      {/* Row 2: Search, DTE, Min Capacity, Positive Return & Break-Even Filters */}
      <div className="px-3 py-2 border-b border-[#1E293B]/85 bg-[#080C17] flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <SearchIcon className="w-3.5 h-3.5 text-[#90A1B9] absolute right-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی پایه یا نماد..."
              aria-label="جستجو در اسکنر استراتژی"
              data-testid="scanner-search-input"
              className="h-10 md:h-7 pr-8 pl-6 bg-[#040710] border border-[#1E293B] focus:border-[#00D294] rounded-md text-[11.5px] text-[#F8FAFC] placeholder-[#64748B] w-44 focus:outline-none"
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

          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#90A1B9] ml-0.5">سررسید (DTE):</span>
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
                min={1}
                max={999}
                value={dteMinStr}
                onChange={(e) => setDteMinStr(e.target.value)}
                placeholder="1"
                aria-label="حداقل روز تا سررسید"
                data-testid="scanner-dte-min"
                className="w-12 h-10 md:h-6 px-1.5 bg-[#040710] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] t-num focus:outline-none"
                dir="ltr"
              />
              <span>تا</span>
              <input
                type="number"
                min={1}
                max={999}
                value={dteMaxStr}
                onChange={(e) => setDteMaxStr(e.target.value)}
                placeholder="∞"
                aria-label="حداکثر روز تا سررسید"
                data-testid="scanner-dte-max"
                className="w-12 h-10 md:h-6 px-1.5 bg-[#040710] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] t-num focus:outline-none"
                dir="ltr"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#90A1B9] ml-0.5">ظرفیت صف:</span>
            {CAPACITY_CHIPS.map((chip) => (
              <button
                key={chip.value}
                type="button"
                onClick={() => setMinCapacity(chip.value)}
                className={`px-2.5 md:px-2 min-h-[40px] md:min-h-0 md:h-6 rounded-md border t-num transition-colors cursor-pointer whitespace-nowrap ${
                  minCapacity === chip.value
                    ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                    : "bg-[#0E1422] text-[#90A1B9] border-[#1E293B] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {strategyType !== "conversion" && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[#90A1B9] ml-0.5">سربه‌سر:</span>
              {BREAKEVEN_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setBreakEvenFilter(chip.id)}
                  className={`px-2 min-h-[40px] md:min-h-0 md:h-6 rounded-md border t-num transition-colors cursor-pointer whitespace-nowrap ${
                    breakEvenFilter === chip.id
                      ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                      : "bg-[#0E1422] text-[#90A1B9] border-[#1E293B] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setOnlyPositiveReturn((v) => !v)}
            aria-pressed={onlyPositiveReturn}
            className={`px-2.5 min-h-[40px] md:min-h-0 md:h-6 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              onlyPositiveReturn
                ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45"
                : "bg-[#0E1422] text-[#90A1B9] border-[#1E293B] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
            }`}
          >
            فقط بازده مثبت
          </button>
        </div>
      </div>

      {/* Results Table */}
      <div
        className={`w-full max-w-full overflow-x-auto overflow-y-auto ${
          fullPage ? "max-h-[calc(100vh-270px)] min-h-[420px]" : "max-h-[520px]"
        }`}
      >
        {error && (
          <div className="px-3 py-2 bg-[#FF667F]/10 border-b border-[#FF667F]/30 text-[11.5px] text-[#FF667F]">
            خطا در دریافت داده‌های اسکنر: {error}
          </div>
        )}
        <table className="w-full text-[11px] text-center border-collapse t-num">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#141C2E] text-[#90A1B9] border-b border-[#1E293B] whitespace-nowrap">
              <th className="py-2 px-2 font-semibold text-right">پایه (قیمت)</th>
              <th className="py-2 px-2 font-semibold text-right">پایه‌های استراتژی (قیمت صف)</th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("dte")}>
                <ScannerSortBtn
                  label="سررسید"
                  sortKey="dte"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  defaultDir="asc"
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("capital")}>
                <ScannerSortBtn
                  label="سرمایه درگیر"
                  sortKey="capital"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  defaultDir="asc"
                  tooltip={SCANNER_TOOLTIPS.capital}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("max_profit")}>
                <ScannerSortBtn
                  label="حداکثر سود"
                  sortKey="max_profit"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  tooltip={SCANNER_TOOLTIPS.maxProfit}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("static_or_rr")}>
                {strategyType === "covered_call" ? (
                  <ScannerSortBtn
                    label="سود ثبات%"
                    sortKey="static_or_rr"
                    sortState={sortState}
                    onToggle={handleToggleSort}
                    tooltip={SCANNER_TOOLTIPS.staticReturn}
                  />
                ) : strategyType === "conversion" ? (
                  <span>ریسک / سود قطعی</span>
                ) : (
                  <ScannerSortBtn
                    label="زیان و R:R"
                    sortKey="static_or_rr"
                    sortState={sortState}
                    onToggle={handleToggleSort}
                    tooltip={SCANNER_TOOLTIPS.rr}
                  />
                )}
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("breakeven")}>
                <ScannerSortBtn
                  label="سربه‌سر"
                  sortKey="breakeven"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  defaultDir="asc"
                  tooltip={SCANNER_TOOLTIPS.breakeven}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("total_return")}>
                <ScannerSortBtn
                  label="بازده کل%"
                  sortKey="total_return"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("monthly_return")}>
                <ScannerSortBtn
                  label="بازده ماهانه%"
                  sortKey="monthly_return"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  tooltip={SCANNER_TOOLTIPS.monthly}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("annual_return")}>
                <ScannerSortBtn
                  label="بازده سالانه%"
                  sortKey="annual_return"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                />
              </th>
              <th className="py-2 px-1.5 font-medium" aria-sort={thAriaSort("capacity")}>
                <ScannerSortBtn
                  label="ظرفیت صف"
                  sortKey="capacity"
                  sortState={sortState}
                  onToggle={handleToggleSort}
                  tooltip={SCANNER_TOOLTIPS.capacity}
                />
              </th>
              <th className="py-2 px-2 font-medium">عملیات</th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-10 text-[#CBD5E1]">
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#00D294] border-t-transparent animate-spin" />
                    <span>در حال اسکن کل بازار روی قیمت‌های صف واقعی...</span>
                  </span>
                </td>
              </tr>
            ) : filteredAndSorted.rows.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-10 text-[#64748B]">
                  فرصت قابل اجرایی با فیلترهای فعلی یافت نشد (مظنه خرید/فروش صف یا بازه DTE را بررسی کنید).
                </td>
              </tr>
            ) : (
              filteredAndSorted.rows.map((opp) => {
                const terminalHref = buildAppUrl("/", {
                  u: opp.uaSymbol,
                  o: opp.primaryOptionSymbol,
                });
                const profitPositive = opp.maxProfit >= 0;

                return (
                  <tr
                    key={opp.id}
                    data-testid="scanner-row"
                    className="border-b border-[#1E293B]/60 hover:bg-[#141C2E]/75 transition-colors whitespace-nowrap"
                  >
                    {/* Underlying */}
                    <td className="py-1.5 px-2 text-right">
                      <a
                        href={terminalHref}
                        onClick={(e) => {
                          if (isPlainLeftClick(e)) {
                            e.preventDefault();
                            onSelectContract(
                              opp.uaInsCode,
                              opp.uaSymbol,
                              opp.primaryOptionInsCode,
                              opp.primaryOptionSymbol
                            );
                          }
                        }}
                        className="inline-flex flex-col items-start hover:text-[#34F5B5] transition-colors"
                      >
                        <span className="font-semibold text-[#F8FAFC]">{opp.uaSymbol}</span>
                        <span className="text-[10px] text-[#90A1B9]">
                          <bdi dir="ltr">{formatInt(opp.uaPrice)}</bdi> ریال
                        </span>
                      </a>
                    </td>

                    {/* Strategy Legs with real executed Bid/Ask */}
                    <td className="py-1.5 px-2 text-right">
                      <div className="flex flex-col gap-0.5 items-start">
                        {opp.legs.map((leg, idx) => {
                          const isLong = leg.side === "long";
                          const legHref =
                            leg.instrumentType === "stock"
                              ? terminalHref
                              : buildAppUrl("/", {
                                  u: opp.uaSymbol,
                                  o: leg.symbol,
                                });
                          const srcLabel =
                            leg.priceSource === "ask"
                              ? "Ask"
                              : leg.priceSource === "bid"
                              ? "Bid"
                              : "Spot";

                          return (
                            <div key={idx} className="inline-flex items-center gap-1.5 text-[10.5px]">
                              <span
                                className={`px-1 py-0 rounded border text-[9.5px] font-medium ${
                                  isLong
                                    ? "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/30"
                                    : "bg-[#FF667F]/15 text-[#FF667F] border-[#FF667F]/30"
                                }`}
                              >
                                {isLong ? "خرید" : "فروش"}
                              </span>
                              <a
                                href={legHref}
                                onClick={(e) => {
                                  if (isPlainLeftClick(e)) {
                                    e.preventDefault();
                                    onSelectContract(
                                      opp.uaInsCode,
                                      opp.uaSymbol,
                                      leg.instrumentType === "stock"
                                        ? opp.primaryOptionInsCode
                                        : leg.insCode || opp.primaryOptionInsCode,
                                      leg.instrumentType === "stock"
                                        ? opp.primaryOptionSymbol
                                        : leg.symbol
                                    );
                                  }
                                }}
                                className="font-medium text-[#F8FAFC] hover:text-[#34F5B5] transition-colors"
                              >
                                {leg.symbol}
                              </a>
                              {leg.strike > 0 && (
                                <span className="text-[#90A1B9]">
                                  (<bdi dir="ltr">{formatInt(leg.strike)}</bdi>)
                                </span>
                              )}
                              <span className="text-[#64748B]">@</span>
                              <bdi
                                dir="ltr"
                                className={
                                  leg.priceSource === "ask"
                                    ? "text-[#FF667F] font-medium"
                                    : leg.priceSource === "bid"
                                    ? "text-[#00D294] font-medium"
                                    : "text-[#CBD5E1]"
                                }
                              >
                                {formatInt(leg.price)}
                              </bdi>
                              <span className="text-[9.5px] text-[#64748B]" dir="ltr">
                                {srcLabel}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </td>

                    {/* Expiry & DTE */}
                    <td className="py-1.5 px-1.5 text-[#90A1B9]">
                      <bdi dir="ltr">{formatJalaliDate(opp.endDate)}</bdi>{" "}
                      <bdi dir="rtl" className="text-[#64748B]">
                        ({opp.dte} روز)
                      </bdi>
                    </td>

                    {/* Capital Required */}
                    <td className="py-1.5 px-1.5 text-[#2DD4BF] font-medium">
                      <span className="inline-flex items-center gap-1">
                        <bdi dir="ltr">{formatCompactRials(opp.capitalRequired)}</bdi>
                        <span className="text-[10px] text-[#90A1B9]">ریال</span>
                      </span>
                    </td>

                    {/* Max Profit */}
                    <td
                      className={`py-1.5 px-1.5 font-semibold ${
                        profitPositive ? "text-[#00D294]" : "text-[#FF667F]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <bdi dir="ltr">
                          {opp.maxProfit > 0 ? `+${formatCompactRials(opp.maxProfit)}` : formatCompactRials(opp.maxProfit)}
                        </bdi>
                        <span className="text-[10px] font-normal text-[#90A1B9]">ریال</span>
                      </span>
                    </td>

                    {/* Strategy-specific: Static Return% / MaxLoss+R:R / Arbitrage Status */}
                    <td className="py-1.5 px-1.5">
                      {opp.strategyType === "covered_call" ? (
                        <bdi
                          dir="ltr"
                          className={`font-medium ${
                            (opp.staticReturnPct ?? 0) >= 0 ? "text-[#00D294]" : "text-[#FF667F]"
                          }`}
                        >
                          {formatCappedReturnPct(opp.staticReturnPct)}
                        </bdi>
                      ) : opp.strategyType === "conversion" ? (
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[10px] font-medium ${
                            opp.maxProfit > 0
                              ? "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/35"
                              : "bg-[#FF667F]/15 text-[#FF667F] border-[#FF667F]/35"
                          }`}
                        >
                          {opp.maxProfit > 0 ? "بدون ریسک" : "آربیتراژ منفی"}
                        </span>
                      ) : (
                        <div className="flex flex-col items-center leading-tight">
                          <span className="text-[#FF667F] text-[10.5px]">
                            <bdi dir="ltr">{formatCompactRials(opp.maxLoss)}</bdi> ریال
                          </span>
                          <bdi dir="ltr" className="text-[#2DD4BF] text-[10px] font-semibold">
                            R:R {opp.riskReward !== null ? `${opp.riskReward.toFixed(2)}x` : "—"}
                          </bdi>
                        </div>
                      )}
                    </td>

                    {/* Break-even */}
                    <td className="py-1.5 px-1.5">
                      {opp.breakEven !== null ? (
                        <div className="flex flex-col items-center leading-tight">
                          <bdi dir="ltr" className="text-[#F8FAFC]">
                            {formatInt(opp.breakEven)}
                          </bdi>
                          {opp.breakEvenPct !== null && (
                            <bdi
                              dir="ltr"
                              className={`text-[10px] ${
                                opp.breakEvenPct <= 0 ? "text-[#00D294]" : "text-[#F59E0B]"
                              }`}
                            >
                              ({formatSignedPct(opp.breakEvenPct, 1)})
                            </bdi>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#90A1B9] text-[10px]">مستقل از قیمت</span>
                      )}
                    </td>

                    {/* Total Return % */}
                    <td
                      className={`py-1.5 px-1.5 font-medium ${
                        opp.totalReturnPct >= 0 ? "text-[#CBD5E1]" : "text-[#FF667F]"
                      }`}
                    >
                      <bdi dir="ltr">{formatCappedReturnPct(opp.totalReturnPct)}</bdi>
                    </td>

                    {/* Monthly Return % */}
                    <td
                      className={`py-1.5 px-1.5 font-bold ${
                        opp.monthlyReturnPct >= 0 ? "text-[#34F5B5]" : "text-[#FF667F]"
                      }`}
                    >
                      <bdi dir="ltr">{formatCappedReturnPct(opp.monthlyReturnPct)}</bdi>
                    </td>

                    {/* Annual Return % */}
                    <td
                      className={`py-1.5 px-1.5 font-medium ${
                        opp.annualReturnPct >= 0 ? "text-[#00D294]" : "text-[#FF667F]"
                      }`}
                    >
                      <bdi dir="ltr">{formatCappedReturnPct(opp.annualReturnPct)}</bdi>
                    </td>

                    {/* Min Queue Capacity */}
                    <td className="py-1.5 px-1.5">
                      <span className="inline-flex items-center gap-1">
                        <bdi
                          dir="ltr"
                          className={`font-semibold ${
                            opp.minCapacity >= 10
                              ? "text-[#F8FAFC]"
                              : opp.minCapacity > 0
                              ? "text-[#F59E0B]"
                              : "text-[#64748B]"
                          }`}
                        >
                          {formatInt(opp.minCapacity)}
                        </bdi>
                        <span className="text-[10px] text-[#90A1B9]">قرارداد</span>
                      </span>
                    </td>

                    {/* Simulate Action */}
                    <td className="py-1.5 px-2">
                      <button
                        type="button"
                        data-testid="scanner-simulate-btn"
                        onClick={() => onSimulateStrategy(opp)}
                        className="min-h-[36px] md:min-h-0 px-2.5 py-1 rounded-md bg-[#00D294]/10 hover:bg-[#00D294]/[0.18] text-[#2CE6AE] border border-[#00D294]/35 text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <span>شبیه‌سازی</span>
                        <span aria-hidden="true">↗</span>
                      </button>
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
