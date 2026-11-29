import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchCandlesResponse,
  fetchInstrumentLive,
  fetchMarketOverview,
  fetchMarketScreener,
  fetchOptionChain,
  fetchQualityReport,
  fetchTicksResponse,
  fetchUnderlyings,
  triggerLiveRefresh,
} from "./api";
import { CandlestickChart } from "./components/CandlestickChart";
import { LiveQuotePanel } from "./components/LiveQuotePanel";
import { MarketHeader } from "./components/MarketHeader";
import { MarketScreener } from "./components/MarketScreener";
import { OptionChainTable } from "./components/OptionChainTable";
import { PayoffSimulator } from "./components/PayoffSimulator";
import { QualityDashboard } from "./components/QualityDashboard";
import { ChevronDownIcon } from "./components/ui/Icons";
import { SegmentedControl, SegmentedItem } from "./components/ui/SegmentedControl";
import { TerminalSelect, TerminalSelectOption } from "./components/ui/TerminalSelect";
import { TerminalSwitch } from "./components/ui/TerminalSwitch";
import {
  InstrumentLiveSnapshot,
  MarketOverview,
  MatchedTick,
  OhlcvCandle,
  OptionChainResponse,
  OptionChainRow,
  QualityReport,
  ScreenerContract,
  UnderlyingAsset,
} from "./types";
import { formatInt, formatJalaliDate, formatTimeFromIso } from "./utils/formatters";
import {
  computeHistoricalVolatility,
  loadAnalyticsSettings,
  OptionAnalyticsSettings,
  saveAnalyticsSettings,
} from "./utils/optionAnalytics";

type Timeframe = "1m" | "5m" | "15m" | "1h" | "1d";
type LowerTab = "chain" | "screener" | "payoff" | "ticks" | "quality";

const TIMEFRAME_ITEMS: Array<SegmentedItem<Timeframe>> = [
  { value: "1m", label: "1د" },
  { value: "5m", label: "5د" },
  { value: "15m", label: "15د" },
  { value: "1h", label: "1س" },
  { value: "1d", label: "روزانه" },
];

const TIMEFRAME_LABEL: Record<Timeframe, string> = {
  "1m": "1 دقیقه‌ای",
  "5m": "5 دقیقه‌ای",
  "15m": "15 دقیقه‌ای",
  "1h": "1 ساعته",
  "1d": "روزانه",
};

function pickMostLiquidOption(chain: OptionChainRow[]): { insCode: string; symbol: string } | null {
  let bestScore = -1;
  let best: { insCode: string; symbol: string } | null = null;

  for (const row of chain) {
    if (row.call_ins_code && row.call_symbol) {
      const score = row.call_volume * 10 + (row.call_oi || 0) + (row.call_trades || 0);
      if (score > bestScore) {
        bestScore = score;
        best = { insCode: row.call_ins_code, symbol: row.call_symbol };
      }
    }
    if (row.put_ins_code && row.put_symbol) {
      const score = row.put_volume * 10 + (row.put_oi || 0) + (row.put_trades || 0);
      if (score > bestScore) {
        bestScore = score;
        best = { insCode: row.put_ins_code, symbol: row.put_symbol };
      }
    }
  }
  return best;
}

export const App: React.FC = () => {
  const [marketOverview, setMarketOverview] = useState<MarketOverview | null>(null);
  const [underlyings, setUnderlyings] = useState<UnderlyingAsset[]>([]);
  const [selectedUa, setSelectedUa] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<number | undefined>(undefined);
  const [timeframe, setTimeframe] = useState<Timeframe>("1m");
  const [includeExpired, setIncludeExpired] = useState<boolean>(true);
  const [activeLowerTab, setActiveLowerTab] = useState<LowerTab>("chain");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  const [chainData, setChainData] = useState<OptionChainResponse | null>(null);
  const [selectedOption, setSelectedOption] = useState<{ insCode: string; symbol: string }>({
    insCode: "",
    symbol: "",
  });

  const [uaLive, setUaLive] = useState<InstrumentLiveSnapshot | null>(null);
  const [optLive, setOptLive] = useState<InstrumentLiveSnapshot | null>(null);
  const [uaCandles, setUaCandles] = useState<OhlcvCandle[]>([]);
  const [uaCandleTf, setUaCandleTf] = useState<Timeframe>("1m");
  const [uaEffectiveDate, setUaEffectiveDate] = useState<number | undefined>(undefined);
  const [optionCandles, setOptionCandles] = useState<OhlcvCandle[]>([]);
  const [optCandleTf, setOptCandleTf] = useState<Timeframe>("1m");
  const [optEffectiveDate, setOptEffectiveDate] = useState<number | undefined>(undefined);
  const [matchedTicks, setMatchedTicks] = useState<MatchedTick[]>([]);
  const [ticksEffectiveDate, setTicksEffectiveDate] = useState<number | undefined>(undefined);
  const [qualityReport, setQualityReport] = useState<QualityReport | null>(null);

  const [uaQuoteLoading, setUaQuoteLoading] = useState<boolean>(false);
  const [optQuoteLoading, setOptQuoteLoading] = useState<boolean>(false);
  const [uaCandlesLoading, setUaCandlesLoading] = useState<boolean>(false);
  const [optCandlesLoading, setOptCandlesLoading] = useState<boolean>(false);
  const [ticksLoading, setTicksLoading] = useState<boolean>(false);

  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [refreshIntervalMs, setRefreshIntervalMs] = useState<number>(5000);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>("");
  const [uaDailyCandles, setUaDailyCandles] = useState<OhlcvCandle[]>([]);
  const [screenerItems, setScreenerItems] = useState<ScreenerContract[]>([]);
  const [screenerLoading, setScreenerLoading] = useState<boolean>(false);
  const [screenerError, setScreenerError] = useState<string | null>(null);
  const [analyticsSettings, setAnalyticsSettings] = useState<OptionAnalyticsSettings>(() =>
    loadAnalyticsSettings()
  );

  const handleAnalyticsSettingsChange = useCallback((next: OptionAnalyticsSettings) => {
    setAnalyticsSettings(next);
    saveAnalyticsSettings(next);
  }, []);

  const selectedOptionRef = useRef(selectedOption);
  selectedOptionRef.current = selectedOption;
  const activeLowerTabRef = useRef<LowerTab>(activeLowerTab);
  activeLowerTabRef.current = activeLowerTab;
  const uaCandleSeqRef = useRef<number>(0);
  const optCandleSeqRef = useRef<number>(0);
  const pollAbortRef = useRef<AbortController | null>(null);

  const isAbortErr = (err: unknown): boolean =>
    err instanceof DOMException && err.name === "AbortError";

  // Initial load: market overview + underlyings + quality report
  useEffect(() => {
    const controller = new AbortController();
    fetchMarketOverview(controller.signal)
      .then((mo) => {
        setMarketOverview(mo);
        setLastUpdatedLabel(mo.tehran_time);
      })
      .catch((err) => {
        if (!isAbortErr(err)) console.error(err);
      });

    fetchUnderlyings(controller.signal)
      .then((list) => {
        setUnderlyings(list);
        if (list.length > 0) {
          setSelectedUa((prev) => prev || list[0].ins_code);
        }
      })
      .catch((err) => {
        if (!isAbortErr(err)) console.error(err);
      });

    fetchQualityReport(controller.signal)
      .then(setQualityReport)
      .catch((err) => {
        if (!isAbortErr(err)) console.error(err);
      });

    return () => controller.abort();
  }, []);

  // Load option chain + underlying live quote whenever selectedUa/selectedDate/includeExpired changes
  useEffect(() => {
    if (!selectedUa) return;
    const controller = new AbortController();
    setUaQuoteLoading(true);

    fetchOptionChain(selectedUa, selectedDate, includeExpired, controller.signal)
      .then((res) => {
        setChainData(res);

        const curCode = selectedOptionRef.current.insCode;
        const stillInChain =
          curCode &&
          res.chain.some((r) => r.call_ins_code === curCode || r.put_ins_code === curCode);
        if (!stillInChain) {
          const picked = pickMostLiquidOption(res.chain);
          if (picked) {
            setSelectedOption(picked);
          } else {
            setSelectedOption({ insCode: "", symbol: "" });
            setOptLive(null);
            setOptionCandles([]);
            setMatchedTicks([]);
          }
        }
      })
      .catch((err) => {
        if (!isAbortErr(err)) console.error(err);
      });

    fetchInstrumentLive(selectedUa, controller.signal)
      .then((snap) => {
        setUaLive(snap);
        setUaQuoteLoading(false);
      })
      .catch((err) => {
        if (!isAbortErr(err)) {
          setUaLive(null);
          setUaQuoteLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedUa, selectedDate, includeExpired]);

  // Underlying candles (sequence-guarded against concurrent polling)
  useEffect(() => {
    if (!selectedUa) return;
    pollAbortRef.current?.abort();
    const seq = ++uaCandleSeqRef.current;
    const controller = new AbortController();
    setUaCandlesLoading(true);

    fetchCandlesResponse(selectedUa, timeframe, selectedDate, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || seq !== uaCandleSeqRef.current) return;
        setUaCandles(res.candles);
        setUaCandleTf(res.timeframe as Timeframe);
        setUaEffectiveDate(res.effective_date);
        setUaCandlesLoading(false);
      })
      .catch((err) => {
        if (!isAbortErr(err) && seq === uaCandleSeqRef.current) {
          console.error(err);
          setUaCandlesLoading(false);
        }
      });
    return () => controller.abort();
  }, [selectedUa, timeframe, selectedDate]);

  // Daily underlying candles for annualized historical volatility (fetched once per underlying switch)
  useEffect(() => {
    if (!selectedUa) {
      setUaDailyCandles([]);
      return;
    }
    const controller = new AbortController();
    fetchCandlesResponse(selectedUa, "1d", undefined, controller.signal)
      .then((res) => setUaDailyCandles(res.candles))
      .catch((err) => {
        if (!isAbortErr(err)) {
          setUaDailyCandles([]);
        }
      });
    return () => controller.abort();
  }, [selectedUa]);

  // Selected option live quote and synchronized ticks (independent of timeframe changes)
  useEffect(() => {
    if (!selectedOption.insCode) return;
    const controller = new AbortController();
    const code = selectedOption.insCode;
    setOptQuoteLoading(true);
    setTicksLoading(true);

    fetchInstrumentLive(code, controller.signal)
      .then((snap) => {
        setOptLive(snap);
        setOptQuoteLoading(false);
      })
      .catch((err) => {
        if (!isAbortErr(err)) {
          setOptLive(null);
          setOptQuoteLoading(false);
        }
      });

    fetchTicksResponse(code, selectedDate, 300, controller.signal)
      .then((res) => {
        setMatchedTicks(res.ticks);
        setTicksEffectiveDate(res.effective_date);
        setTicksLoading(false);
      })
      .catch((err) => {
        if (!isAbortErr(err)) {
          console.error(err);
          setTicksLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedOption.insCode, selectedDate]);

  // Selected option candles (sequence-guarded against concurrent polling)
  useEffect(() => {
    if (!selectedOption.insCode) return;
    pollAbortRef.current?.abort();
    const seq = ++optCandleSeqRef.current;
    const controller = new AbortController();
    const code = selectedOption.insCode;
    setOptCandlesLoading(true);

    fetchCandlesResponse(code, timeframe, selectedDate, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || seq !== optCandleSeqRef.current) return;
        setOptionCandles(res.candles);
        setOptCandleTf(res.timeframe as Timeframe);
        setOptEffectiveDate(res.effective_date);
        setOptCandlesLoading(false);
      })
      .catch((err) => {
        if (!isAbortErr(err) && seq === optCandleSeqRef.current) {
          console.error(err);
          setOptCandlesLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedOption.insCode, timeframe, selectedDate]);

  // Lazy load Market Screener only when user activates the Screener tab
  const loadScreenerData = useCallback((signal?: AbortSignal) => {
    setScreenerLoading(true);
    setScreenerError(null);
    return fetchMarketScreener(signal)
      .then((res) => {
        if (signal?.aborted) return;
        setScreenerItems(res.items);
        setScreenerLoading(false);
      })
      .catch((err) => {
        if (!isAbortErr(err)) {
          setScreenerError(err instanceof Error ? err.message : "خطا در دریافت اطلاعات");
          setScreenerLoading(false);
        }
      });
  }, []);

  useEffect(() => {
    if (activeLowerTab !== "screener") return;
    const controller = new AbortController();
    void loadScreenerData(controller.signal);
    return () => controller.abort();
  }, [activeLowerTab, loadScreenerData]);

  // Unified live refresh function (called by polling & manual button)
  const runLiveRefresh = useCallback(
    async (bustServerCache: boolean) => {
      if (!selectedUa) return;
      pollAbortRef.current?.abort();
      const pollController = new AbortController();
      pollAbortRef.current = pollController;
      const { signal } = pollController;
      const uaSeq = uaCandleSeqRef.current;
      const optSeq = optCandleSeqRef.current;

      setIsRefreshing(true);
      try {
        if (bustServerCache) {
          await triggerLiveRefresh();
        }
        if (signal.aborted) return;

        const [mo, uas, chainRes, uaSnap, uaCandleRes] = await Promise.all([
          fetchMarketOverview(signal),
          fetchUnderlyings(signal),
          fetchOptionChain(selectedUa, selectedDate, includeExpired, signal),
          fetchInstrumentLive(selectedUa, signal).catch(() => null),
          fetchCandlesResponse(selectedUa, timeframe, selectedDate, signal),
        ]);
        if (signal.aborted) return;

        setMarketOverview(mo);
        setLastUpdatedLabel(mo.tehran_time);
        setUnderlyings(uas);
        setChainData(chainRes);
        if (uaSnap) setUaLive(uaSnap);
        if (uaSeq === uaCandleSeqRef.current) {
          setUaCandles(uaCandleRes.candles);
          setUaCandleTf(uaCandleRes.timeframe as Timeframe);
          setUaEffectiveDate(uaCandleRes.effective_date);
        }

        const optCode = selectedOptionRef.current.insCode;
        if (optCode) {
          const [optSnap, optCandleRes, tickRes] = await Promise.all([
            fetchInstrumentLive(optCode, signal).catch(() => null),
            fetchCandlesResponse(optCode, timeframe, selectedDate, signal),
            fetchTicksResponse(optCode, selectedDate, 300, signal),
          ]);
          if (signal.aborted) return;
          if (optSnap) setOptLive(optSnap);
          if (optSeq === optCandleSeqRef.current) {
            setOptionCandles(optCandleRes.candles);
            setOptCandleTf(optCandleRes.timeframe as Timeframe);
            setOptEffectiveDate(optCandleRes.effective_date);
          }
          setMatchedTicks(tickRes.ticks);
          setTicksEffectiveDate(tickRes.effective_date);
        }

        if (activeLowerTabRef.current === "screener") {
          void loadScreenerData(signal);
        }

        fetchQualityReport(signal).then(setQualityReport).catch(() => {});
      } catch {
        // Ignore transient or aborted polling errors cleanly
      } finally {
        if (pollAbortRef.current === pollController) {
          pollAbortRef.current = null;
        }
        if (!signal.aborted) {
          setIsRefreshing(false);
        }
      }
    },
    [selectedUa, selectedDate, includeExpired, timeframe, loadScreenerData]
  );

  // Live polling interval
  useEffect(() => {
    if (!autoRefresh || !selectedUa) return;
    const id = window.setInterval(() => {
      void runLiveRefresh(false);
    }, refreshIntervalMs);
    return () => window.clearInterval(id);
  }, [autoRefresh, refreshIntervalMs, selectedUa, runLiveRefresh]);

  const underlyingOptions = useMemo<TerminalSelectOption[]>(
    () =>
      underlyings.map((u) => ({
        value: u.ins_code,
        label: u.symbol,
        sublabel: `${formatInt(u.latest_price)} ریال`,
        badge: `${u.active_options_count} اختیار`,
      })),
    [underlyings]
  );

  const dateOptions = useMemo<TerminalSelectOption[]>(() => {
    const base: TerminalSelectOption[] = [{ value: "", label: "آخرین جلسه هر نماد" }];
    for (const d of chainData?.available_dates || []) {
      base.push({
        value: String(d),
        label: formatJalaliDate(d),
      });
    }
    return base;
  }, [chainData?.available_dates]);

  const lowerTabItems = useMemo<Array<SegmentedItem<LowerTab>>>(
    () => [
      {
        value: "chain",
        label: "زنجیره اختیار معامله",
        badge: chainData ? chainData.count : 0,
      },
      {
        value: "screener",
        label: "دیده‌بان کل بازار",
        badge: screenerItems.length > 0 ? screenerItems.length : undefined,
      },
      {
        value: "payoff",
        label: "شبیه‌ساز سود و زیان",
      },
      {
        value: "ticks",
        label: "ریزمعاملات همگام",
        badge: matchedTicks.length,
      },
      {
        value: "quality",
        label: "اعتبارسنجی داده‌ها",
        badge: qualityReport ? `${qualityReport.match_rate_pct}%` : "—",
        badgeTone: qualityReport?.meets_98_pct_target ? "bull" : "warn",
      },
    ],
    [chainData, screenerItems.length, matchedTicks.length, qualityReport]
  );

  const handleSelectFromScreener = useCallback(
    (uaInsCode: string, insCode: string, symbol: string) => {
      selectedOptionRef.current = { insCode, symbol };
      setSelectedOption({ insCode, symbol });
      setSelectedDate(undefined);
      setSelectedUa(uaInsCode);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    []
  );

  const displayedTicks = [...matchedTicks].reverse();
  const uaChartPrice =
    uaCandles.length > 0
      ? uaCandles[uaCandles.length - 1].close
      : chainData?.underlying_price || 0;
  const optChartPrice =
    optionCandles.length > 0 ? optionCandles[optionCandles.length - 1].close : 0;
  const hvInfo = useMemo(() => {
    const closes = [...uaDailyCandles]
      .filter((c) => c.close > 0 && c.bucket_epoch > 0)
      .sort((a, b) => a.bucket_epoch - b.bucket_epoch)
      .map((c) => c.close);
    return computeHistoricalVolatility(closes);
  }, [uaDailyCandles]);

  const effectiveSpot = selectedDate
    ? chainData?.underlying_price || uaLive?.last_price || uaLive?.closing_price || 0
    : uaLive?.last_price || uaLive?.closing_price || chainData?.underlying_price || 0;

  const sessionsDiffer =
    !selectedDate &&
    Boolean(uaEffectiveDate) &&
    Boolean(optEffectiveDate) &&
    uaEffectiveDate !== optEffectiveDate;

  const uaSubtitle = uaCandlesLoading
    ? "در حال بروزرسانی بازه و داده‌های نمودار..."
    : `قیمت انتهای جلسه: ${formatInt(uaChartPrice)} ریال • بازه ${TIMEFRAME_LABEL[uaCandleTf]}${
        uaEffectiveDate ? ` • جلسه ${formatJalaliDate(uaEffectiveDate)}` : ""
      }`;

  const optSubtitle = optCandlesLoading
    ? "در حال بروزرسانی بازه و داده‌های نمودار..."
    : `قیمت انتهای جلسه: ${formatInt(optChartPrice)} ریال • بازه ${
        TIMEFRAME_LABEL[optCandleTf]
      } • خط آبی: روند پیوسته${
        optEffectiveDate ? ` • جلسه ${formatJalaliDate(optEffectiveDate)}` : ""
      }`;

  return (
    <div className="min-h-screen bg-[#0B0E14] text-[#E6EDF3] flex flex-col">
      <MarketHeader
        overview={marketOverview}
        autoRefresh={autoRefresh}
        onToggleAutoRefresh={setAutoRefresh}
        refreshIntervalMs={refreshIntervalMs}
        onChangeRefreshInterval={setRefreshIntervalMs}
        onManualRefresh={() => void runLiveRefresh(true)}
        isRefreshing={isRefreshing}
        lastUpdatedLabel={lastUpdatedLabel}
        matchRatePct={qualityReport?.match_rate_pct}
        meetsTarget={qualityReport?.meets_98_pct_target ?? true}
        onOpenQualityTab={() => setActiveLowerTab("quality")}
      />

      {/* Compact Command Strip (Mobile collapsible secondary filters) */}
      <div className="bg-[#0E131B] border-b border-[#232B39] px-3 py-2">
        <div className="max-w-[1680px] mx-auto flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <div className="flex items-center gap-1.5 flex-1 md:flex-initial min-w-[190px]">
              <span className="text-[#8B949E] text-[11px] whitespace-nowrap">
                دارایی پایه ({underlyings.length}):
              </span>
              <TerminalSelect
                value={selectedUa}
                options={underlyingOptions}
                onChange={(val) => {
                  setSelectedUa(val);
                  setSelectedDate(undefined);
                }}
                searchable
                searchPlaceholder="جستجوی نماد پایه..."
                ariaLabel="انتخاب دارایی پایه"
                className="flex-1 md:w-56"
                menuWidthClass="min-w-[260px]"
              />
            </div>

            <SegmentedControl
              value={timeframe}
              items={TIMEFRAME_ITEMS}
              onChange={setTimeframe}
              ariaLabel="بازه زمانی نمودار"
            />

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              aria-expanded={mobileFiltersOpen}
              className="md:hidden h-10 px-2.5 bg-[#161C27] border border-[#232B39] rounded text-[11.5px] text-[#E6EDF3] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>فیلترها</span>
              <ChevronDownIcon
                className={`w-3.5 h-3.5 text-[#8B949E] transition-transform ${
                  mobileFiltersOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            <div
              className={`${
                mobileFiltersOpen ? "flex" : "hidden"
              } md:flex flex-wrap items-center gap-2.5 w-full md:w-auto pt-1 md:pt-0`}
            >
              <div className="flex items-center gap-1.5">
                <span className="text-[#8B949E] text-[11px] whitespace-nowrap">
                  تاریخ نمودار و معاملات:
                </span>
                <TerminalSelect
                  value={selectedDate ? String(selectedDate) : ""}
                  options={dateOptions}
                  onChange={(val) => setSelectedDate(val ? Number(val) : undefined)}
                  ariaLabel="انتخاب تاریخ جلسه معاملاتی"
                  className="w-40"
                  menuWidthClass="min-w-[185px]"
                />
              </div>

              <TerminalSwitch
                checked={includeExpired}
                onChange={setIncludeExpired}
                label="قراردادهای منقضی‌شده"
              />
            </div>
          </div>

          <div
            className={`${
              mobileFiltersOpen ? "flex" : "hidden"
            } md:flex flex-wrap items-center gap-2 text-[11px] text-[#8B949E] whitespace-nowrap`}
          >
            {sessionsDiffer && (
              <span
                className="px-2 py-0.5 rounded bg-[#D99B26]/10 text-[#D99B26] border border-[#D99B26]/30 text-[10.5px]"
                title="در حالت پیش‌فرض، هر نماد آخرین جلسه دارای معامله خود را نمایش می‌دهد"
              >
                آخرین جلسه پایه و اختیار متفاوت است
              </span>
            )}
            <span>
              پایه فعال:{" "}
              <strong className="text-[#3B82F6] font-semibold">
                {chainData?.symbol || "—"}
              </strong>
            </span>
            <span className="text-[#232B39]">|</span>
            <span>
              قرارداد انتخابی:{" "}
              <strong className="text-[#26A69A] font-semibold">
                {selectedOption.symbol || "—"}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Main Terminal Grid */}
      <main className="max-w-[1680px] w-full mx-auto px-3 py-3 space-y-3 flex-1">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {/* Underlying Column */}
          <div className="space-y-3 min-w-0">
            <LiveQuotePanel
              snapshot={uaLive}
              fallbackTitle={`تابلوی دارایی پایه: ${chainData?.symbol || "انتخاب نشده"}`}
              accent="accent"
              loading={Boolean(selectedUa)}
              isUpdating={uaQuoteLoading}
              histVolatility={hvInfo.hv}
              hvIsFallback={hvInfo.isFallback}
              analyticsSettings={analyticsSettings}
            />
            <CandlestickChart
              title={`نمودار دارایی پایه: ${chainData?.symbol || "—"}`}
              subtitle={uaSubtitle}
              candles={uaCandles}
              resetKey={`${selectedUa}_${timeframe}_${selectedDate || "latest"}`}
              isDaily={uaCandleTf === "1d"}
              loading={uaCandlesLoading}
            />
          </div>

          {/* Option Column */}
          <div className="space-y-3 min-w-0">
            <LiveQuotePanel
              snapshot={optLive}
              fallbackTitle={`تابلوی قرارداد اختیار: ${selectedOption.symbol || "انتخاب نشده"}`}
              accent="bull"
              loading={Boolean(selectedOption.insCode)}
              isUpdating={optQuoteLoading}
              underlyingPrice={effectiveSpot}
              histVolatility={hvInfo.hv}
              analyticsSettings={analyticsSettings}
            />
            <CandlestickChart
              title={`نمودار قرارداد اختیار: ${selectedOption.symbol || "—"}`}
              subtitle={optSubtitle}
              candles={optionCandles}
              resetKey={`${selectedOption.insCode}_${timeframe}_${selectedDate || "latest"}`}
              isDaily={optCandleTf === "1d"}
              loading={optCandlesLoading}
            />
          </div>
        </div>

        {/* Tabbed Lower Workspace */}
        <section className="bg-[#11161F] border border-[#232B39] rounded-md overflow-hidden">
          <div className="px-3 py-2 border-b border-[#232B39] bg-[#141A24] flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl
              value={activeLowerTab}
              items={lowerTabItems}
              onChange={setActiveLowerTab}
              size="md"
              ariaLabel="بخش‌های تکمیلی ترمینال"
            />
            <span className="text-[11px] text-[#B6C2CF] t-num">
              {activeLowerTab === "ticks" && ticksEffectiveDate
                ? `جلسه معاملاتی ${formatJalaliDate(ticksEffectiveDate)} • ${displayedTicks.length} معامله اخیر`
                : activeLowerTab === "chain"
                ? `برای تغییر نمودار و ریزمعاملات روی نماد اختیار کلیک کنید`
                : activeLowerTab === "screener"
                ? `کلیک روی هر ردیف، پایه و قرارداد را بلافاصله در ترمینال بارگذاری می‌کند`
                : activeLowerTab === "payoff"
                ? `شبیه‌سازی سود و زیان استراتژی‌های چندپا و منحنی قبل از سررسید (T+0)`
                : `تطبیق داده‌های تیک با آمار پایان روز`}
            </span>
          </div>

          {activeLowerTab === "chain" && chainData && (
            <OptionChainTable
              chain={chainData.chain}
              underlyingPrice={effectiveSpot || chainData.underlying_price}
              selectedOptionInsCode={selectedOption.insCode}
              onSelectOption={(insCode, symbol) => setSelectedOption({ insCode, symbol })}
              histVolatility={hvInfo.hv}
              hvIsFallback={hvInfo.isFallback}
              analyticsSettings={analyticsSettings}
              onChangeAnalyticsSettings={handleAnalyticsSettingsChange}
            />
          )}

          {activeLowerTab === "screener" && (
            <MarketScreener
              items={screenerItems}
              loading={screenerLoading}
              error={screenerError}
              selectedOptionInsCode={selectedOption.insCode}
              activeUaInsCode={selectedUa}
              activeUaHv={hvInfo.hv}
              hvIsFallback={hvInfo.isFallback}
              analyticsSettings={analyticsSettings}
              onChangeAnalyticsSettings={handleAnalyticsSettingsChange}
              onRefresh={() => void loadScreenerData()}
              onSelectContract={handleSelectFromScreener}
            />
          )}

          {activeLowerTab === "payoff" && (
            <PayoffSimulator
              uaSymbol={chainData?.symbol || uaLive?.symbol || ""}
              spotPrice={effectiveSpot || chainData?.underlying_price || 0}
              chain={chainData?.chain || []}
              selectedOptionInsCode={selectedOption.insCode}
              optLive={optLive}
              histVolatility={hvInfo.hv}
              analyticsSettings={analyticsSettings}
            />
          )}

          {activeLowerTab === "ticks" && (
            <div className="relative overflow-x-auto max-h-[460px] overflow-y-auto">
              {ticksLoading && (
                <div className="px-3 py-1.5 bg-[#0E131B] border-b border-[#232B39] text-[11px] text-[#B6C2CF] flex items-center gap-2">
                  <span className="inline-block w-3 h-3 rounded-full border-2 border-[#3B82F6] border-t-transparent animate-spin" />
                  <span>در حال بروزرسانی ریزمعاملات...</span>
                </div>
              )}
              <table className="w-full text-[11.5px] text-center border-collapse t-num">
                <thead className="sticky top-0 z-10 bg-[#161C27]">
                  <tr className="text-[#8B949E] border-b border-[#232B39] whitespace-nowrap">
                    <th className="py-2 px-3 font-medium">شماره معامله</th>
                    <th className="py-2 px-3 font-medium">ساعت معامله</th>
                    <th className="py-2 px-3 font-medium">قیمت اختیار</th>
                    <th className="py-2 px-3 font-medium">حجم</th>
                    <th className="py-2 px-3 font-medium text-[#3B82F6]">قیمت همزمان پایه</th>
                    <th className="py-2 px-3 font-medium">وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedTicks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-[#8B949E]">
                        معامله‌ای برای این قرارداد در جلسه انتخاب‌شده ثبت نشده است
                      </td>
                    </tr>
                  ) : (
                    displayedTicks.map((t) => (
                      <tr
                        key={`${t.d_even}_${t.n_tran}`}
                        className="border-b border-[#1B222F] hover:bg-[#1A2230] whitespace-nowrap"
                      >
                        <td className="py-1.5 px-3 text-[#8B949E]">{t.n_tran}</td>
                        <td className="py-1.5 px-3 text-[#E6EDF3]" dir="ltr">
                          {formatTimeFromIso(t.ts_tehran)}
                        </td>
                        <td className="py-1.5 px-3 text-[#26A69A] font-semibold">
                          {formatInt(t.price)}
                        </td>
                        <td className="py-1.5 px-3 text-[#E6EDF3]">{formatInt(t.volume)}</td>
                        <td className="py-1.5 px-3 text-[#3B82F6] font-semibold">
                          {t.underlying_price !== null ? formatInt(t.underlying_price) : "—"}
                        </td>
                        <td className="py-1.5 px-3">
                          {t.moneyness_status ? (
                            <span
                              className={`px-1.5 py-0.5 text-[10px] rounded border font-medium ${
                                t.moneyness_status === "ITM"
                                  ? "bg-[#26A69A]/15 text-[#26A69A] border-[#26A69A]/35"
                                  : t.moneyness_status === "ATM"
                                  ? "bg-[#D99B26]/15 text-[#D99B26] border-[#D99B26]/40"
                                  : "bg-[#1C2331] text-[#9DA7B3] border-[#2B3548]"
                              }`}
                            >
                              {t.moneyness_status}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeLowerTab === "quality" && <QualityDashboard report={qualityReport} />}
        </section>
      </main>
    </div>
  );
};

export default App;
