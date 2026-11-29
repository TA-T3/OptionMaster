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
import { MarketPulse } from "./components/MarketPulse";
import { MarketScreener } from "./components/MarketScreener";
import { OptionChainTable } from "./components/OptionChainTable";
import { ExternalPayoffStrategy, PayoffSimulator } from "./components/PayoffSimulator";
import { QualityDashboard } from "./components/QualityDashboard";
import { StrategyScanner } from "./components/StrategyScanner";
import { ChevronDownIcon } from "./components/ui/Icons";
import { SegmentedControl, SegmentedItem } from "./components/ui/SegmentedControl";
import { TerminalSelect, TerminalSelectOption } from "./components/ui/TerminalSelect";
import { TerminalSwitch } from "./components/ui/TerminalSwitch";
import { useAppRouter } from "./hooks/useAppRouter";
import { useWatchlist } from "./hooks/useWatchlist";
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
import {
  AppRoute,
  buildAppUrl,
  matchOptionParam,
  matchUnderlyingParam,
  RouteQuery,
} from "./utils/routerUtils";
import { StrategyOpportunity } from "./utils/strategyScanner";

type Timeframe = "1m" | "5m" | "15m" | "1h" | "1d";
type TerminalLowerTab = "chain" | "ticks";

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
  const router = useAppRouter();
  const { watchlist, toggleWatch, removeWatch, isWatched } = useWatchlist();
  const isTerminalRoute = router.route === "/";
  const needsQuoteAndChain = router.route === "/" || router.route === "/payoff";
  const needsDailyHv =
    router.route === "/" || router.route === "/payoff" || router.route === "/screener";

  const [marketOverview, setMarketOverview] = useState<MarketOverview | null>(null);
  const [underlyings, setUnderlyings] = useState<UnderlyingAsset[]>([]);
  const [selectedUa, setSelectedUa] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<number | undefined>(undefined);
  const [timeframe, setTimeframe] = useState<Timeframe>("1m");
  const [includeExpired, setIncludeExpired] = useState<boolean>(true);
  const [activeLowerTab, setActiveLowerTab] = useState<TerminalLowerTab>("chain");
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
  const [pendingPayoffStrategy, setPendingPayoffStrategy] =
    useState<ExternalPayoffStrategy | null>(null);

  const handleAnalyticsSettingsChange = useCallback((next: OptionAnalyticsSettings) => {
    setAnalyticsSettings(next);
    saveAnalyticsSettings(next);
  }, []);

  const selectedOptionRef = useRef(selectedOption);
  selectedOptionRef.current = selectedOption;
  const routeRef = useRef<AppRoute>(router.route);
  routeRef.current = router.route;
  const uaCandleSeqRef = useRef<number>(0);
  const optCandleSeqRef = useRef<number>(0);
  const pollAbortRef = useRef<AbortController | null>(null);

  // Pending URL deep-link targets (?u=...&o=...) preserved until async lists resolve
  const pendingUrlUaRef = useRef<string | undefined>(router.query.u);
  const pendingUrlOptRef = useRef<string | undefined>(router.query.o);
  const urlSyncReadyRef = useRef<boolean>(!router.query.u && !router.query.o);

  const isAbortErr = (err: unknown): boolean =>
    err instanceof DOMException && err.name === "AbortError";

  const activeUaSymbol = useMemo(() => {
    const fromList = underlyings.find((u) => u.ins_code === selectedUa)?.symbol;
    if (fromList) return fromList;
    if (chainData && chainData.ua_ins_code === selectedUa) return chainData.symbol;
    if (uaLive && uaLive.ins_code === selectedUa) return uaLive.symbol;
    return "";
  }, [underlyings, selectedUa, chainData, uaLive]);

  const activeQuery = useMemo<RouteQuery>(() => {
    const q: RouteQuery = {};
    if (activeUaSymbol) q.u = activeUaSymbol;
    else if (pendingUrlUaRef.current) q.u = pendingUrlUaRef.current;
    if (selectedOption.symbol) q.o = selectedOption.symbol;
    else if (pendingUrlOptRef.current) q.o = pendingUrlOptRef.current;
    return q;
  }, [activeUaSymbol, selectedOption.symbol]);

  // Initial load: market overview + underlyings (deep-link aware) + quality report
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
          const urlUa = pendingUrlUaRef.current;
          pendingUrlUaRef.current = undefined;
          const matched = matchUnderlyingParam(list, urlUa);
          if (matched) {
            setSelectedUa(matched.ins_code);
          } else {
            setSelectedUa((prev) => prev || list[0].ins_code);
          }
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

  // Re-apply URL query params cleanly when user hits Browser Back / Forward
  useEffect(() => {
    if (router.popstateTick === 0) return;
    const targetU = router.query.u;
    const targetO = router.query.o;

    if (targetU && underlyings.length > 0) {
      const matchedUa = matchUnderlyingParam(underlyings, targetU);
      if (matchedUa && matchedUa.ins_code !== selectedUa) {
        urlSyncReadyRef.current = false;
        pendingUrlOptRef.current = targetO;
        setSelectedUa(matchedUa.ins_code);
        return;
      }
    }
    if (targetO && chainData) {
      const matchedOpt = matchOptionParam(chainData.chain, targetO);
      if (matchedOpt && matchedOpt.insCode !== selectedOptionRef.current.insCode) {
        selectedOptionRef.current = matchedOpt;
        setSelectedOption(matchedOpt);
      }
    }
  }, [router.popstateTick, router.query.u, router.query.o, underlyings, selectedUa, chainData]);

  // Keep URL (?u=...&o=...) synchronized via replaceState without adding browser history noise
  useEffect(() => {
    if (!urlSyncReadyRef.current) return;
    if (router.route !== "/" && router.route !== "/payoff") return;
    if (!activeUaSymbol) return;
    router.syncQuery({
      u: activeUaSymbol,
      o: selectedOption.symbol || undefined,
    });
  }, [router.route, router.syncQuery, activeUaSymbol, selectedOption.symbol]);

  // Load option chain + underlying live quote when on "/" or "/payoff"
  useEffect(() => {
    if (!selectedUa || !needsQuoteAndChain) return;
    const controller = new AbortController();
    setUaQuoteLoading(true);

    fetchOptionChain(selectedUa, selectedDate, includeExpired, controller.signal)
      .then((res) => {
        setChainData(res);

        const urlOpt = pendingUrlOptRef.current;
        if (urlOpt) {
          pendingUrlOptRef.current = undefined;
          const matchedOpt = matchOptionParam(res.chain, urlOpt);
          if (matchedOpt) {
            selectedOptionRef.current = matchedOpt;
            setSelectedOption(matchedOpt);
            urlSyncReadyRef.current = true;
            return;
          }
        }

        const curCode = selectedOptionRef.current.insCode;
        const stillInChain =
          curCode &&
          res.chain.some((r) => r.call_ins_code === curCode || r.put_ins_code === curCode);
        if (!stillInChain) {
          const picked = pickMostLiquidOption(res.chain);
          if (picked) {
            selectedOptionRef.current = picked;
            setSelectedOption(picked);
          } else {
            selectedOptionRef.current = { insCode: "", symbol: "" };
            setSelectedOption({ insCode: "", symbol: "" });
            setOptLive(null);
            setOptionCandles([]);
            setMatchedTicks([]);
          }
        }
        urlSyncReadyRef.current = true;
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
  }, [selectedUa, selectedDate, includeExpired, needsQuoteAndChain]);

  // Underlying candles — ONLY fetched on "/" (stopped on /screener, /payoff, /validation)
  useEffect(() => {
    if (!selectedUa || !isTerminalRoute) return;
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
  }, [selectedUa, timeframe, selectedDate, isTerminalRoute]);

  // Daily underlying candles for annualized HV (fetched once per underlying switch when needed)
  useEffect(() => {
    if (!selectedUa || !needsDailyHv) {
      if (!selectedUa) setUaDailyCandles([]);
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
  }, [selectedUa, needsDailyHv]);

  // Selected option live quote — fetched on "/" and "/payoff"
  useEffect(() => {
    if (!selectedOption.insCode || !needsQuoteAndChain) return;
    const controller = new AbortController();
    const code = selectedOption.insCode;
    setOptQuoteLoading(true);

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

    return () => controller.abort();
  }, [selectedOption.insCode, needsQuoteAndChain]);

  // Synchronized option ticks — ONLY fetched on "/"
  useEffect(() => {
    if (!selectedOption.insCode || !isTerminalRoute) return;
    const controller = new AbortController();
    const code = selectedOption.insCode;
    setTicksLoading(true);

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
  }, [selectedOption.insCode, selectedDate, isTerminalRoute]);

  // Selected option candles — ONLY fetched on "/" (sequence-guarded against concurrent polling)
  useEffect(() => {
    if (!selectedOption.insCode || !isTerminalRoute) return;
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
  }, [selectedOption.insCode, timeframe, selectedDate, isTerminalRoute]);

  // Lazy load Market Screener only when user navigates to "/screener"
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
    if (router.route !== "/screener" && router.route !== "/scanner" && router.route !== "/pulse") {
      return;
    }
    const controller = new AbortController();
    void loadScreenerData(controller.signal);
    return () => controller.abort();
  }, [router.route, loadScreenerData]);

  // Route-aware Smart Polling (stops chart/tick polling on non-terminal routes)
  const runLiveRefresh = useCallback(
    async (bustServerCache: boolean) => {
      const activeRoute = routeRef.current;
      if (
        !selectedUa &&
        activeRoute !== "/screener" &&
        activeRoute !== "/scanner" &&
        activeRoute !== "/pulse" &&
        activeRoute !== "/validation"
      ) {
        return;
      }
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

        // Always update lightweight market overview in header
        const moPromise = fetchMarketOverview(signal);

        if (activeRoute === "/screener" || activeRoute === "/scanner" || activeRoute === "/pulse") {
          const [mo] = await Promise.all([moPromise, loadScreenerData(signal)]);
          if (signal.aborted) return;
          setMarketOverview(mo);
          setLastUpdatedLabel(mo.tehran_time);
          return;
        }

        if (activeRoute === "/validation") {
          const [mo, qr] = await Promise.all([
            moPromise,
            fetchQualityReport(signal).catch(() => null),
          ]);
          if (signal.aborted) return;
          setMarketOverview(mo);
          setLastUpdatedLabel(mo.tehran_time);
          if (qr) setQualityReport(qr);
          return;
        }

        if (activeRoute === "/payoff") {
          const optCode = selectedOptionRef.current.insCode;
          const [mo, chainRes, uaSnap, optSnap] = await Promise.all([
            moPromise,
            fetchOptionChain(selectedUa, selectedDate, includeExpired, signal),
            fetchInstrumentLive(selectedUa, signal).catch(() => null),
            optCode ? fetchInstrumentLive(optCode, signal).catch(() => null) : Promise.resolve(null),
          ]);
          if (signal.aborted) return;
          setMarketOverview(mo);
          setLastUpdatedLabel(mo.tehran_time);
          setChainData(chainRes);
          if (uaSnap) setUaLive(uaSnap);
          if (optSnap) setOptLive(optSnap);
          return;
        }

        // Full Live Terminal refresh ONLY on "/"
        const [mo, uas, chainRes, uaSnap, uaCandleRes] = await Promise.all([
          moPromise,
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
    if (!autoRefresh) return;
    if (
      !selectedUa &&
      router.route !== "/screener" &&
      router.route !== "/scanner" &&
      router.route !== "/pulse" &&
      router.route !== "/validation"
    ) {
      return;
    }
    const id = window.setInterval(() => {
      void runLiveRefresh(false);
    }, refreshIntervalMs);
    return () => window.clearInterval(id);
  }, [autoRefresh, refreshIntervalMs, selectedUa, router.route, runLiveRefresh]);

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

  const terminalTabItems = useMemo<Array<SegmentedItem<TerminalLowerTab>>>(
    () => [
      {
        value: "chain",
        label: "زنجیره اختیار معامله",
        badge: chainData ? chainData.count : 0,
      },
      {
        value: "ticks",
        label: "ریزمعاملات همگام",
        badge: matchedTicks.length,
      },
    ],
    [chainData, matchedTicks.length]
  );

  const handleSelectFromScreener = useCallback(
    (uaInsCode: string, uaSymbol: string, insCode: string, symbol: string) => {
      pendingUrlUaRef.current = undefined;
      pendingUrlOptRef.current = undefined;
      urlSyncReadyRef.current = true;
      setPendingPayoffStrategy(null);
      selectedOptionRef.current = { insCode, symbol };
      setSelectedOption({ insCode, symbol });
      setSelectedDate(undefined);
      setSelectedUa(uaInsCode);
      router.navigate("/", { u: uaSymbol, o: symbol });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [router]
  );

  const handleSimulateStrategy = useCallback(
    (opp: StrategyOpportunity) => {
      const strategyTitles: Record<StrategyOpportunity["strategyType"], string> = {
        covered_call: "کاور کال",
        bull_call: "کال اسپرد صعودی",
        bear_put: "پوت اسپرد نزولی",
        conversion: "آربیتراژ کانورژن",
      };
      pendingUrlUaRef.current = undefined;
      pendingUrlOptRef.current = undefined;
      urlSyncReadyRef.current = true;
      selectedOptionRef.current = {
        insCode: opp.primaryOptionInsCode,
        symbol: opp.primaryOptionSymbol,
      };
      setSelectedOption({
        insCode: opp.primaryOptionInsCode,
        symbol: opp.primaryOptionSymbol,
      });
      setSelectedDate(undefined);
      setSelectedUa(opp.uaInsCode);
      setPendingPayoffStrategy({
        key: `${opp.id}_${Date.now()}`,
        label: `${strategyTitles[opp.strategyType]} (${opp.uaSymbol})`,
        spotPrice: opp.uaPrice,
        legs: opp.payoffLegs,
      });
      router.navigate("/payoff", { u: opp.uaSymbol, o: opp.primaryOptionSymbol });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [router]
  );

  const handleChangeUnderlying = useCallback((uaInsCode: string) => {
    pendingUrlUaRef.current = undefined;
    pendingUrlOptRef.current = undefined;
    urlSyncReadyRef.current = true;
    setPendingPayoffStrategy(null);
    selectedOptionRef.current = { insCode: "", symbol: "" };
    setSelectedOption({ insCode: "", symbol: "" });
    setSelectedUa(uaInsCode);
    setSelectedDate(undefined);
  }, []);

  const handleSelectUnderlyingFromPulse = useCallback(
    (uaInsCode: string, uaSymbol: string) => {
      handleChangeUnderlying(uaInsCode);
      router.navigate("/", { u: uaSymbol });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [handleChangeUnderlying, router]
  );

  const handleSelectOption = useCallback((insCode: string, symbol: string) => {
    pendingUrlOptRef.current = undefined;
    urlSyncReadyRef.current = true;
    selectedOptionRef.current = { insCode, symbol };
    setSelectedOption({ insCode, symbol });
  }, []);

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

  const payoffHref = buildAppUrl("/payoff", activeQuery);
  const terminalHref = buildAppUrl("/", activeQuery);

  return (
    <div className="min-h-screen bg-[#040710] text-[#F8FAFC] flex flex-col min-w-0 max-w-full">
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
        currentRoute={router.route}
        activeQuery={activeQuery}
        onNavigate={(toRoute, nextQuery) => router.navigate(toRoute, nextQuery)}
        screenerCount={screenerItems.length}
        watchlist={watchlist}
        onRemoveWatch={removeWatch}
      />

      {/* Route 1: "/" — Live Terminal */}
      {router.route === "/" && (
        <>
          {/* Compact Command Strip */}
          <div className="bg-[#080C17] border-b border-[#1E293B]/85 px-3 py-1.5">
            <div className="max-w-[1680px] mx-auto flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                <div className="flex items-center gap-1.5 flex-1 md:flex-initial min-w-[190px]">
                  <span className="text-[#90A1B9] text-[11px] whitespace-nowrap">
                    دارایی پایه ({underlyings.length}):
                  </span>
                  <TerminalSelect
                    value={selectedUa}
                    options={underlyingOptions}
                    onChange={handleChangeUnderlying}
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
                  className="md:hidden h-10 px-2.5 bg-[#141C2E] border border-[#1E293B] rounded-md text-[11.5px] text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>فیلترها</span>
                  <ChevronDownIcon
                    className={`w-3.5 h-3.5 text-[#90A1B9] transition-transform ${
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
                    <span className="text-[#90A1B9] text-[11px] whitespace-nowrap">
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
                } md:flex flex-wrap items-center gap-2 text-[11px] text-[#90A1B9] whitespace-nowrap`}
              >
                {sessionsDiffer && (
                  <span
                    className="px-2 py-0.5 rounded-md bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/30 text-[10.5px]"
                    title="در حالت پیش‌فرض، هر نماد آخرین جلسه دارای معامله خود را نمایش می‌دهد"
                  >
                    آخرین جلسه پایه و اختیار متفاوت است
                  </span>
                )}
                <span>
                  پایه فعال:{" "}
                  <strong className="text-[#2DD4BF] font-semibold">
                    {activeUaSymbol || "—"}
                  </strong>
                </span>
                <span className="text-[#1E293B]">|</span>
                <span>
                  قرارداد انتخابی:{" "}
                  <strong className="text-[#00D294] font-semibold">
                    {selectedOption.symbol || "—"}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <main className="max-w-[1680px] w-full mx-auto px-3 py-3 space-y-3 flex-1">
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {/* Underlying Column */}
              <div className="space-y-3 min-w-0">
                <LiveQuotePanel
                  snapshot={uaLive}
                  fallbackTitle={`تابلوی دارایی پایه: ${activeUaSymbol || "انتخاب نشده"}`}
                  accent="accent"
                  loading={Boolean(selectedUa)}
                  isUpdating={uaQuoteLoading}
                  histVolatility={hvInfo.hv}
                  hvIsFallback={hvInfo.isFallback}
                  analyticsSettings={analyticsSettings}
                />
                <CandlestickChart
                  title={`نمودار دارایی پایه: ${activeUaSymbol || "—"}`}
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
                  payoffHref={payoffHref}
                  onNavigatePayoff={() => router.navigate("/payoff", activeQuery)}
                  isWatched={Boolean(selectedOption.symbol && isWatched(selectedOption.symbol))}
                  onToggleWatch={
                    selectedOption.symbol
                      ? () =>
                          toggleWatch({
                            optionSymbol: selectedOption.symbol,
                            underlying: activeUaSymbol,
                            insCode: selectedOption.insCode,
                          })
                      : undefined
                  }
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

            {/* Symbol-Bound 2-Tab Lower Workspace */}
            <section className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden">
              <div className="px-3 py-2 border-b border-[#1E293B]/85 bg-[#141C2E] flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl
                  value={activeLowerTab}
                  items={terminalTabItems}
                  onChange={setActiveLowerTab}
                  size="md"
                  ariaLabel="بخش‌های وابسته به نماد فعال"
                />
                <span className="text-[11px] text-[#90A1B9] t-num">
                  {activeLowerTab === "ticks" && ticksEffectiveDate
                    ? `جلسه معاملاتی ${formatJalaliDate(ticksEffectiveDate)} • ${displayedTicks.length} معامله اخیر`
                    : `برای تغییر نمودار و ریزمعاملات روی نماد اختیار کلیک کنید`}
                </span>
              </div>

              {activeLowerTab === "chain" && chainData && (
                <OptionChainTable
                  chain={chainData.chain}
                  underlyingPrice={effectiveSpot || chainData.underlying_price}
                  selectedOptionInsCode={selectedOption.insCode}
                  onSelectOption={handleSelectOption}
                  histVolatility={hvInfo.hv}
                  hvIsFallback={hvInfo.isFallback}
                  analyticsSettings={analyticsSettings}
                  onChangeAnalyticsSettings={handleAnalyticsSettingsChange}
                  isWatched={isWatched}
                  onToggleWatch={(optionSymbol, insCode) =>
                    toggleWatch({
                      optionSymbol,
                      underlying: activeUaSymbol,
                      insCode,
                    })
                  }
                />
              )}

              {activeLowerTab === "ticks" && (
                <div className="relative overflow-x-auto max-h-[460px] overflow-y-auto">
                  {ticksLoading && (
                    <div className="px-3 py-1.5 bg-[#080C17] border-b border-[#1E293B] text-[11px] text-[#90A1B9] flex items-center gap-2">
                      <span className="inline-block w-3 h-3 rounded-full border-2 border-[#00D294] border-t-transparent animate-spin" />
                      <span>در حال بروزرسانی ریزمعاملات...</span>
                    </div>
                  )}
                  <table className="w-full text-[11.5px] text-center border-collapse t-num">
                    <thead className="sticky top-0 z-10 bg-[#141C2E]">
                      <tr className="text-[#90A1B9] border-b border-[#1E293B] whitespace-nowrap">
                        <th className="py-2 px-3 font-medium">شماره معامله</th>
                        <th className="py-2 px-3 font-medium">ساعت معامله</th>
                        <th className="py-2 px-3 font-medium">قیمت اختیار</th>
                        <th className="py-2 px-3 font-medium">حجم</th>
                        <th className="py-2 px-3 font-medium text-[#2DD4BF]">قیمت همزمان پایه</th>
                        <th className="py-2 px-3 font-medium">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedTicks.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-[#90A1B9]">
                            معامله‌ای برای این قرارداد در جلسه انتخاب‌شده ثبت نشده است
                          </td>
                        </tr>
                      ) : (
                        displayedTicks.map((t) => (
                          <tr
                            key={`${t.d_even}_${t.n_tran}`}
                            className="border-b border-[#1E293B]/60 hover:bg-[#141C2E]/75 whitespace-nowrap"
                          >
                            <td className="py-1.5 px-3 text-[#90A1B9]">{t.n_tran}</td>
                            <td className="py-1.5 px-3 text-[#F8FAFC]" dir="ltr">
                              {formatTimeFromIso(t.ts_tehran)}
                            </td>
                            <td className="py-1.5 px-3 text-[#00D294] font-semibold">
                              {formatInt(t.price)}
                            </td>
                            <td className="py-1.5 px-3 text-[#F8FAFC]">{formatInt(t.volume)}</td>
                            <td className="py-1.5 px-3 text-[#2DD4BF] font-semibold">
                              {t.underlying_price !== null ? formatInt(t.underlying_price) : "—"}
                            </td>
                            <td className="py-1.5 px-3">
                              {t.moneyness_status ? (
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] rounded-md border font-medium ${
                                    t.moneyness_status === "ITM"
                                      ? "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/35"
                                      : t.moneyness_status === "ATM"
                                      ? "bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/40"
                                      : "bg-[#141C2E] text-[#90A1B9] border-[#283548]"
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
            </section>
          </main>
        </>
      )}

      {/* Route 2: "/pulse" — Market Pulse Dashboard */}
      {router.route === "/pulse" && (
        <main className="max-w-[1680px] w-full mx-auto px-3 py-3 flex-1 min-w-0 max-w-full">
          <section className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden min-w-0 max-w-full">
            <MarketPulse
              items={screenerItems}
              loading={screenerLoading}
              error={screenerError}
              activeUaHv={hvInfo.hv}
              riskFreeRate={analyticsSettings.riskFreeRatePct / 100}
              onRefresh={() => void loadScreenerData()}
              onSelectUnderlying={handleSelectUnderlyingFromPulse}
              onSelectContract={handleSelectFromScreener}
            />
          </section>
        </main>
      )}

      {/* Route 3: "/screener" — Full-Page Market Screener */}
      {router.route === "/screener" && (
        <main className="max-w-[1680px] w-full mx-auto px-3 py-3 flex-1 min-w-0 max-w-full">
          <section className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden min-w-0 max-w-full">
            <MarketScreener
              fullPage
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
              watchlistCount={watchlist.length}
              isWatched={isWatched}
              onToggleWatch={toggleWatch}
            />
          </section>
        </main>
      )}

      {/* Route 3: "/scanner" — Full-Page Executable Strategy Scanner */}
      {router.route === "/scanner" && (
        <main className="max-w-[1680px] w-full mx-auto px-3 py-3 flex-1 min-w-0 max-w-full">
          <section className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden min-w-0 max-w-full">
            <StrategyScanner
              fullPage
              items={screenerItems}
              loading={screenerLoading}
              error={screenerError}
              onRefresh={() => void loadScreenerData()}
              onSelectContract={handleSelectFromScreener}
              onSimulateStrategy={handleSimulateStrategy}
            />
          </section>
        </main>
      )}

      {/* Route 4: "/payoff" — Full-Page Strategy Payoff Simulator */}
      {router.route === "/payoff" && (
        <main className="max-w-[1680px] w-full mx-auto px-3 py-3 flex-1 min-w-0 max-w-full">
          <section className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden min-w-0 max-w-full">
            <PayoffSimulator
              fullPage
              uaSymbol={activeUaSymbol}
              spotPrice={effectiveSpot || chainData?.underlying_price || 0}
              chain={chainData?.chain || []}
              selectedOptionInsCode={selectedOption.insCode}
              selectedOptionSymbol={selectedOption.symbol}
              optLive={optLive}
              histVolatility={hvInfo.hv}
              hvIsFallback={hvInfo.isFallback}
              analyticsSettings={analyticsSettings}
              onChangeAnalyticsSettings={handleAnalyticsSettingsChange}
              underlyings={underlyings}
              selectedUaInsCode={selectedUa}
              onChangeUnderlying={handleChangeUnderlying}
              terminalHref={terminalHref}
              onNavigateTerminal={() => router.navigate("/", activeQuery)}
              externalStrategy={pendingPayoffStrategy}
              onClearExternalStrategy={() => setPendingPayoffStrategy(null)}
            />
          </section>
        </main>
      )}

      {/* Route 4: "/validation" — Full-Page Data Quality & Reconciliation */}
      {router.route === "/validation" && (
        <main className="max-w-[1680px] w-full mx-auto px-3 py-3 flex-1 min-w-0 max-w-full">
          <section className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden min-w-0 max-w-full">
            <QualityDashboard
              fullPage
              report={qualityReport}
              terminalHref={terminalHref}
              onNavigateTerminal={() => router.navigate("/", activeQuery)}
            />
          </section>
        </main>
      )}
    </div>
  );
};

export default App;
