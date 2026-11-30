import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { InstrumentLiveSnapshot, OptionChainRow, UnderlyingAsset } from "../types";
import { formatInt, formatJalaliDate, formatSignedPct } from "../utils/formatters";
import {
  computeOptionAnalytics,
  DEFAULT_HIST_VOLATILITY,
  OptionAnalyticsSettings,
  resolveOptionPrice,
} from "../utils/optionAnalytics";
import {
  computePayoffSummary,
  computeStrategyGreeks,
  DEFAULT_FEES,
  generateGreeksCurve,
  generatePayoffCurve,
  LegInstrumentType,
  LegSide,
  StrategyLeg,
} from "../utils/payoffCalculator";
import { useSavedStrategies } from "../hooks/useSavedStrategies";
import { isPlainLeftClick } from "../utils/routerUtils";
import { SavedStrategyRecord, suggestStrategyName } from "../utils/userStorage";
import { MetricTooltip } from "./MetricTooltip";
import { AnalyticsSettingsPopover } from "./ui/AnalyticsSettingsPopover";
import { BookmarkIcon, RefreshIcon, XIcon } from "./ui/Icons";
import { SegmentedControl, SegmentedItem } from "./ui/SegmentedControl";
import { TerminalSelect, TerminalSelectOption } from "./ui/TerminalSelect";
import { TerminalSwitch } from "./ui/TerminalSwitch";

export interface ExternalPayoffStrategy {
  key: string;
  label: string;
  spotPrice: number;
  legs: StrategyLeg[];
}

interface PayoffSimulatorProps {
  uaSymbol: string;
  spotPrice: number;
  chain: OptionChainRow[];
  selectedOptionInsCode: string;
  selectedOptionSymbol?: string;
  optLive: InstrumentLiveSnapshot | null;
  histVolatility: number;
  hvIsFallback?: boolean;
  analyticsSettings: OptionAnalyticsSettings;
  onChangeAnalyticsSettings?: (next: OptionAnalyticsSettings) => void;
  fullPage?: boolean;
  underlyings?: UnderlyingAsset[];
  selectedUaInsCode?: string;
  onChangeUnderlying?: (insCode: string) => void;
  terminalHref?: string;
  onNavigateTerminal?: () => void;
  externalStrategy?: ExternalPayoffStrategy | null;
  onClearExternalStrategy?: () => void;
}

interface ChainContractChoice {
  insCode: string;
  symbol: string;
  type: "call" | "put";
  strike: number;
  endDate: number;
  dte: number;
  price: number;
  contractSize: number;
  iv: number;
}

type PresetId = "single" | "bull_call" | "bear_put" | "covered_call" | "straddle";
type PayoffChartMode = "payoff" | "delta" | "gamma" | "theta" | "vega";

const CHART_MODE_ITEMS: Array<SegmentedItem<PayoffChartMode>> = [
  { value: "payoff", label: "سود و زیان" },
  { value: "delta", label: "دلتا (Δ)" },
  { value: "gamma", label: "گاما (Γ)" },
  { value: "theta", label: "تتا (Θ)" },
  { value: "vega", label: "وگا (ν)" },
];

const GREEK_SERIES_META: Record<
  Exclude<PayoffChartMode, "payoff">,
  { label: string; color: string; unitLabel: string }
> = {
  delta: { label: "منحنی دلتا (Δ)", color: "#00D294", unitLabel: "معادل قرارداد ۱,۰۰۰ سهمی" },
  gamma: { label: "منحنی گاما (Γ)", color: "#2DD4BF", unitLabel: "تغییر دلتا به ازای ۱ ریال" },
  theta: { label: "منحنی تتا (Θ)", color: "#FF667F", unitLabel: "ریال/روز" },
  vega: { label: "منحنی وگا (ν)", color: "#818CF8", unitLabel: "ریال / 1% IV" },
};

function formatCompactSignedNum(val: number): string {
  if (!Number.isFinite(val) || Math.abs(val) < 1) return "0";
  const sign = val > 0 ? "+" : "-";
  const abs = Math.abs(val);
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

function formatCompactUnsignedNum(val: number): string {
  if (!Number.isFinite(val) || Math.abs(val) < 1) return "0";
  const abs = Math.abs(val);
  if (abs >= 1e9) return `${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(abs / 1e6).toFixed(1)}M`;
  return Math.round(abs).toLocaleString("en-US");
}

function formatSignedDecimal(val: number, decimals = 2): string {
  if (!Number.isFinite(val) || Math.abs(val) < Math.pow(10, -(decimals + 1))) {
    return (0).toFixed(decimals);
  }
  const sign = val > 0 ? "+" : "-";
  return `${sign}${Math.abs(val).toFixed(decimals)}`;
}

function formatGreekAxisTick(val: number, mode: Exclude<PayoffChartMode, "payoff">): string {
  if (mode === "delta") {
    return Math.abs(val) < 1e-4 ? "0" : formatSignedDecimal(val, 2);
  }
  if (mode === "gamma") {
    return Math.abs(val) < 1e-6 ? "0" : formatSignedDecimal(val, 4);
  }
  return formatAxisPnl(val);
}

function formatAxisPnl(val: number): string {
  if (Math.abs(val) < 1) return "0";
  const sign = val > 0 ? "+" : "-";
  const abs = Math.abs(val);
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}${Math.round(abs / 1e3)}K`;
  return `${sign}${Math.round(abs)}`;
}

let legSeq = 1;
function nextLegId(): string {
  legSeq += 1;
  return `leg_${legSeq}`;
}

export const PayoffSimulator: React.FC<PayoffSimulatorProps> = ({
  uaSymbol,
  spotPrice,
  chain,
  selectedOptionInsCode,
  selectedOptionSymbol,
  optLive,
  histVolatility,
  hvIsFallback = false,
  analyticsSettings,
  onChangeAnalyticsSettings,
  fullPage = false,
  underlyings = [],
  selectedUaInsCode = "",
  onChangeUnderlying,
  terminalHref = "/",
  onNavigateTerminal,
  externalStrategy = null,
  onClearExternalStrategy,
}) => {
  const uid = useId().replace(/:/g, "");
  const riskFreeRate = analyticsSettings.riskFreeRatePct / 100;
  const fallbackHv = histVolatility > 0.01 ? histVolatility : DEFAULT_HIST_VOLATILITY;

  // Build flat searchable list of all Call/Put contracts in the current underlying's chain
  const contractChoices = useMemo<ChainContractChoice[]>(() => {
    const out: ChainContractChoice[] = [];
    for (const row of chain) {
      const spot = spotPrice > 0 ? spotPrice : row.underlying_price;
      if (row.call_ins_code && row.call_symbol) {
        const res = resolveOptionPrice(
          row.call_last,
          row.call_ask,
          analyticsSettings.priceBasis,
          row.call_close
        );
        const ana = computeOptionAnalytics({
          spot,
          strike: row.strike_price,
          optionPrice: res.price,
          dte: row.dte,
          type: "call",
          riskFreeRate,
          bestBid: row.call_bid,
          bestAsk: row.call_ask,
          histVolatility: fallbackHv,
        });
        out.push({
          insCode: row.call_ins_code,
          symbol: row.call_symbol,
          type: "call",
          strike: row.strike_price,
          endDate: row.end_date,
          dte: row.dte,
          price: res.price,
          contractSize: row.contract_size || 1000,
          iv: ana.impliedVolatility ?? fallbackHv,
        });
      }
      if (row.put_ins_code && row.put_symbol) {
        const res = resolveOptionPrice(
          row.put_last,
          row.put_ask,
          analyticsSettings.priceBasis,
          row.put_close
        );
        const ana = computeOptionAnalytics({
          spot,
          strike: row.strike_price,
          optionPrice: res.price,
          dte: row.dte,
          type: "put",
          riskFreeRate,
          bestBid: row.put_bid,
          bestAsk: row.put_ask,
          histVolatility: fallbackHv,
        });
        out.push({
          insCode: row.put_ins_code,
          symbol: row.put_symbol,
          type: "put",
          strike: row.strike_price,
          endDate: row.end_date,
          dte: row.dte,
          price: res.price,
          contractSize: row.contract_size || 1000,
          iv: ana.impliedVolatility ?? fallbackHv,
        });
      }
    }
    return out.sort((a, b) => a.dte - b.dte || a.strike - b.strike || a.type.localeCompare(b.type));
  }, [chain, spotPrice, analyticsSettings.priceBasis, riskFreeRate, fallbackHv]);

  const choiceByCode = useMemo(() => {
    const map = new Map<string, ChainContractChoice>();
    for (const c of contractChoices) map.set(c.insCode, c);
    return map;
  }, [contractChoices]);

  const buildDefaultSingleLeg = useCallback((): StrategyLeg[] => {
    const matched = selectedOptionInsCode ? choiceByCode.get(selectedOptionInsCode) : undefined;
    if (matched) {
      return [
        {
          id: nextLegId(),
          instrumentType: matched.type,
          side: "long",
          symbol: matched.symbol,
          insCode: matched.insCode,
          strike: matched.strike,
          premium: matched.price,
          quantity: 1,
          contractSize: matched.contractSize,
          dte: matched.dte,
          iv: matched.iv,
        },
      ];
    }
    if (optLive && optLive.option_info) {
      const oi = optLive.option_info;
      const bestAsk = optLive.best_limits[0]?.ask_price ?? 0;
      const res = resolveOptionPrice(
        optLive.last_price,
        bestAsk,
        analyticsSettings.priceBasis,
        optLive.closing_price
      );
      const ana = computeOptionAnalytics({
        spot: spotPrice,
        strike: oi.strike_price,
        optionPrice: res.price,
        dte: oi.dte,
        type: oi.option_type,
        riskFreeRate,
        bestBid: optLive.best_limits[0]?.bid_price ?? 0,
        bestAsk,
        histVolatility: fallbackHv,
      });
      return [
        {
          id: nextLegId(),
          instrumentType: oi.option_type,
          side: "long",
          symbol: optLive.symbol,
          insCode: optLive.ins_code,
          strike: oi.strike_price,
          premium: res.price,
          quantity: 1,
          contractSize: oi.contract_size || 1000,
          dte: oi.dte,
          iv: ana.impliedVolatility ?? fallbackHv,
        },
      ];
    }
    const first = contractChoices[0];
    if (first) {
      return [
        {
          id: nextLegId(),
          instrumentType: first.type,
          side: "long",
          symbol: first.symbol,
          insCode: first.insCode,
          strike: first.strike,
          premium: first.price,
          quantity: 1,
          contractSize: first.contractSize,
          dte: first.dte,
          iv: first.iv,
        },
      ];
    }
    return [];
  }, [
    selectedOptionInsCode,
    choiceByCode,
    optLive,
    analyticsSettings.priceBasis,
    spotPrice,
    riskFreeRate,
    fallbackHv,
    contractChoices,
  ]);

  const [legs, setLegs] = useState<StrategyLeg[]>(() =>
    externalStrategy && externalStrategy.legs.length > 0
      ? externalStrategy.legs
      : buildDefaultSingleLeg()
  );
  const [activePreset, setActivePreset] = useState<PresetId | null>(() =>
    externalStrategy && externalStrategy.legs.length > 0 ? null : "single"
  );
  const [scenarioSpot, setScenarioSpot] = useState<number>(() =>
    Math.round(
      (externalStrategy && externalStrategy.spotPrice > 0
        ? externalStrategy.spotPrice
        : spotPrice) || 1000
    )
  );
  const [daysElapsed, setDaysElapsed] = useState<number>(0);
  const [ivShiftPct, setIvShiftPct] = useState<number>(0);
  const [includeFees, setIncludeFees] = useState<boolean>(true);
  const [chartMode, setChartMode] = useState<PayoffChartMode>("payoff");
  const [hoverPrice, setHoverPrice] = useState<number | null>(null);
  const { strategies, saveStrategy, removeStrategy } = useSavedStrategies();
  const [saveOpen, setSaveOpen] = useState<boolean>(false);
  const [savedListOpen, setSavedListOpen] = useState<boolean>(false);
  const [strategyNameDraft, setStrategyNameDraft] = useState<string>("");
  const saveRef = useRef<HTMLDivElement | null>(null);
  const savedListRef = useRef<HTMLDivElement | null>(null);
  const lastSyncedKeyRef = useRef<string>("");
  const appliedExternalKeyRef = useRef<string>(externalStrategy?.key || "");

  useEffect(() => {
    if (!saveOpen && !savedListOpen) return;
    const handlePointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (saveOpen && saveRef.current && target && !saveRef.current.contains(target)) {
        setSaveOpen(false);
      }
      if (savedListOpen && savedListRef.current && target && !savedListRef.current.contains(target)) {
        setSavedListOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSaveOpen(false);
        setSavedListOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointer, true);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer, true);
      document.removeEventListener("keydown", handleKey);
    };
  }, [saveOpen, savedListOpen]);

  const handleOpenSavePopover = () => {
    setSavedListOpen(false);
    setStrategyNameDraft(suggestStrategyName(legs, uaSymbol));
    setSaveOpen((v) => !v);
  };

  const handleConfirmSave = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = strategyNameDraft.trim() || suggestStrategyName(legs, uaSymbol);
    saveStrategy({
      name: clean,
      underlying: uaSymbol || "",
      legs,
      includeFees,
    });
    setSaveOpen(false);
  };

  const handleLoadSavedStrategy = (record: SavedStrategyRecord) => {
    onClearExternalStrategy?.();
    lastSyncedKeyRef.current = `saved_${record.id}`;
    setActivePreset(null);
    setLegs(record.legs.map((l) => ({ ...l })));
    setIncludeFees(record.includeFees);
    setDaysElapsed(0);
    setIvShiftPct(0);
    const stockLeg = record.legs.find((l) => l.instrumentType === "stock" && l.premium > 0);
    if (stockLeg) {
      setScenarioSpot(Math.round(stockLeg.premium));
    } else if (record.legs[0]?.strike > 0) {
      setScenarioSpot(Math.round(record.legs[0].strike));
    }
    if (record.underlying && onChangeUnderlying && underlyings.length > 0) {
      const match = underlyings.find((u) => u.symbol === record.underlying);
      if (match && match.ins_code !== selectedUaInsCode) {
        onChangeUnderlying(match.ins_code);
      }
    }
    setSavedListOpen(false);
  };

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

  // Preload exact legs & Bid/Ask prices when arriving from Strategy Scanner
  useEffect(() => {
    if (!externalStrategy || externalStrategy.legs.length === 0) {
      appliedExternalKeyRef.current = "";
      return;
    }
    if (appliedExternalKeyRef.current === externalStrategy.key) return;
    appliedExternalKeyRef.current = externalStrategy.key;
    // Lock auto-sync until user picks another contract, preset, or underlying
    lastSyncedKeyRef.current = `ext_${externalStrategy.key}`;
    setLegs(externalStrategy.legs);
    setActivePreset(null);
    if (externalStrategy.spotPrice > 0) {
      setScenarioSpot(Math.round(externalStrategy.spotPrice));
    }
    setDaysElapsed(0);
    setIvShiftPct(0);
  }, [externalStrategy]);

  // Auto-sync legs whenever active terminal contract or its chain availability resolves
  useEffect(() => {
    if (externalStrategy && externalStrategy.legs.length > 0) return;
    const hasSelected = Boolean(selectedOptionInsCode && choiceByCode.has(selectedOptionInsCode));
    const hasFallback = !selectedOptionInsCode && choiceByCode.size > 0;
    const syncKey = hasSelected
      ? `${selectedOptionInsCode}_ready`
      : optLive?.option_info && optLive.ins_code === selectedOptionInsCode
      ? `${optLive.ins_code}_live`
      : hasFallback
      ? `first_${contractChoices[0]?.insCode || ""}`
      : "";

    if (!syncKey || syncKey === lastSyncedKeyRef.current) return;
    const next = buildDefaultSingleLeg();
    if (next.length > 0) {
      lastSyncedKeyRef.current = syncKey;
      setLegs(next);
      setActivePreset("single");
      if (spotPrice > 0) setScenarioSpot(Math.round(spotPrice));
      setDaysElapsed(0);
      setIvShiftPct(0);
    }
  }, [
    externalStrategy,
    buildDefaultSingleLeg,
    selectedOptionInsCode,
    choiceByCode,
    optLive,
    contractChoices,
    spotPrice,
  ]);

  // Keep scenarioSpot anchored if spot jumps sharply across underlying changes
  useEffect(() => {
    if (spotPrice > 0) {
      setScenarioSpot((prev) => {
        if (prev <= 0 || Math.abs(prev - spotPrice) / spotPrice > 0.45) {
          return Math.round(spotPrice);
        }
        return prev;
      });
    }
  }, [spotPrice]);

  const effectiveSpot = spotPrice > 0 ? spotPrice : legs[0]?.strike || 1000;
  const maxDte = useMemo(() => {
    const dtes = legs.filter((l) => l.instrumentType !== "stock" && l.dte > 0).map((l) => l.dte);
    return dtes.length > 0 ? Math.max(...dtes) : 30;
  }, [legs]);

  useEffect(() => {
    setDaysElapsed((d) => Math.min(d, maxDte));
  }, [maxDte]);

  const applyPreset = (preset: PresetId) => {
    onClearExternalStrategy?.();
    setActivePreset(preset);
    setDaysElapsed(0);
    setIvShiftPct(0);
    if (spotPrice > 0) setScenarioSpot(Math.round(spotPrice));

    const selectedChoice = selectedOptionInsCode
      ? choiceByCode.get(selectedOptionInsCode)
      : undefined;

    if (preset === "single") {
      setLegs(buildDefaultSingleLeg());
      return;
    }

    const toLeg = (c: ChainContractChoice, side: LegSide): StrategyLeg => ({
      id: nextLegId(),
      instrumentType: c.type,
      side,
      symbol: c.symbol,
      insCode: c.insCode,
      strike: c.strike,
      premium: c.price,
      quantity: 1,
      contractSize: c.contractSize,
      dte: c.dte,
      iv: c.iv,
    });

    if (preset === "bull_call") {
      // Pick expiry with >=2 active calls nearest to spot
      const calls = contractChoices.filter((c) => c.type === "call" && c.price > 0);
      const targetExpiry = selectedChoice?.type === "call" ? selectedChoice.endDate : undefined;
      const grouped = new Map<number, ChainContractChoice[]>();
      for (const c of calls) {
        const list = grouped.get(c.endDate) ?? [];
        list.push(c);
        grouped.set(c.endDate, list);
      }
      const candidates =
        (targetExpiry && (grouped.get(targetExpiry)?.length ?? 0) >= 2
          ? grouped.get(targetExpiry)
          : Array.from(grouped.values()).find((g) => g.length >= 2)) || calls;

      if (candidates.length >= 2) {
        const sortedByK = [...candidates].sort((a, b) => a.strike - b.strike);
        let idx = sortedByK.findIndex((c) => c.strike >= effectiveSpot);
        if (idx <= 0) idx = 0;
        if (idx >= sortedByK.length - 1) idx = sortedByK.length - 2;
        setLegs([toLeg(sortedByK[idx], "long"), toLeg(sortedByK[idx + 1], "short")]);
        return;
      }
    }

    if (preset === "bear_put") {
      const puts = contractChoices.filter((c) => c.type === "put" && c.price > 0);
      const targetExpiry = selectedChoice?.type === "put" ? selectedChoice.endDate : undefined;
      const grouped = new Map<number, ChainContractChoice[]>();
      for (const p of puts) {
        const list = grouped.get(p.endDate) ?? [];
        list.push(p);
        grouped.set(p.endDate, list);
      }
      const candidates =
        (targetExpiry && (grouped.get(targetExpiry)?.length ?? 0) >= 2
          ? grouped.get(targetExpiry)
          : Array.from(grouped.values()).find((g) => g.length >= 2)) || puts;

      if (candidates.length >= 2) {
        const sortedByK = [...candidates].sort((a, b) => a.strike - b.strike);
        let lowIdx = sortedByK.findIndex((p) => p.strike >= effectiveSpot) - 1;
        if (lowIdx < 0) lowIdx = 0;
        if (lowIdx >= sortedByK.length - 1) lowIdx = sortedByK.length - 2;
        setLegs([toLeg(sortedByK[lowIdx + 1], "long"), toLeg(sortedByK[lowIdx], "short")]);
        return;
      }
    }

    if (preset === "covered_call") {
      const calls = contractChoices.filter((c) => c.type === "call" && c.price > 0);
      const otmOrAtm =
        calls.find((c) => c.strike >= effectiveSpot) ||
        (selectedChoice?.type === "call" ? selectedChoice : calls[0]);
      const contractSize = otmOrAtm?.contractSize || 1000;
      const stockLeg: StrategyLeg = {
        id: nextLegId(),
        instrumentType: "stock",
        side: "long",
        symbol: uaSymbol || "سهم پایه",
        strike: 0,
        premium: Math.round(effectiveSpot),
        quantity: contractSize,
        contractSize: 1,
        dte: otmOrAtm?.dte || 30,
        iv: fallbackHv,
      };
      if (otmOrAtm) {
        setLegs([stockLeg, toLeg(otmOrAtm, "short")]);
        return;
      }
      setLegs([stockLeg]);
      return;
    }

    if (preset === "straddle") {
      // Find row with both Call and Put nearest to spot
      const paired = chain.filter((r) => r.call_ins_code && r.put_ins_code);
      if (paired.length > 0) {
        const bestRow = [...paired].sort(
          (a, b) =>
            Math.abs(a.strike_price - effectiveSpot) - Math.abs(b.strike_price - effectiveSpot)
        )[0];
        const callC = bestRow.call_ins_code ? choiceByCode.get(bestRow.call_ins_code) : undefined;
        const putC = bestRow.put_ins_code ? choiceByCode.get(bestRow.put_ins_code) : undefined;
        if (callC && putC) {
          setLegs([toLeg(callC, "long"), toLeg(putC, "long")]);
          return;
        }
      }
    }

    setLegs(buildDefaultSingleLeg());
  };

  const addEmptyLeg = () => {
    if (legs.length >= 4) return;
    setActivePreset(null);
    const ref = contractChoices[0];
    setLegs((prev) => [
      ...prev,
      ref
        ? {
            id: nextLegId(),
            instrumentType: ref.type,
            side: "long",
            symbol: ref.symbol,
            insCode: ref.insCode,
            strike: ref.strike,
            premium: ref.price,
            quantity: 1,
            contractSize: ref.contractSize,
            dte: ref.dte,
            iv: ref.iv,
          }
        : {
            id: nextLegId(),
            instrumentType: "call",
            side: "long",
            symbol: "دلخواه",
            strike: Math.round(effectiveSpot),
            premium: Math.max(10, Math.round(effectiveSpot * 0.05)),
            quantity: 1,
            contractSize: 1000,
            dte: 30,
            iv: fallbackHv,
          },
    ]);
  };

  const updateLeg = (id: string, patch: Partial<StrategyLeg>) => {
    setActivePreset(null);
    setLegs((prev) => prev.map((leg) => (leg.id === id ? { ...leg, ...patch } : leg)));
  };

  const removeLeg = (id: string) => {
    setActivePreset(null);
    setLegs((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  };

  const switchLegInstrument = (leg: StrategyLeg, nextType: LegInstrumentType) => {
    if (leg.instrumentType === nextType) return;
    if (nextType === "stock") {
      updateLeg(leg.id, {
        instrumentType: "stock",
        insCode: undefined,
        symbol: uaSymbol || "سهم پایه",
        strike: 0,
        premium: Math.round(effectiveSpot),
        quantity: leg.contractSize >= 100 ? leg.contractSize : 1000,
        contractSize: 1,
      });
      return;
    }
    const match = contractChoices.find((c) => c.type === nextType);
    updateLeg(leg.id, {
      instrumentType: nextType,
      insCode: match?.insCode,
      symbol: match?.symbol ?? "دلخواه",
      strike: match?.strike ?? Math.round(effectiveSpot),
      premium: match?.price ?? 100,
      quantity: 1,
      contractSize: match?.contractSize ?? 1000,
      dte: match?.dte ?? 30,
      iv: match?.iv ?? fallbackHv,
    });
  };

  const ivShiftDecimal = ivShiftPct / 100;

  const summary = useMemo(
    () =>
      computePayoffSummary(
        legs,
        effectiveSpot,
        scenarioSpot,
        daysElapsed,
        ivShiftDecimal,
        riskFreeRate,
        { includeFees, fees: DEFAULT_FEES }
      ),
    [legs, effectiveSpot, scenarioSpot, daysElapsed, ivShiftDecimal, riskFreeRate, includeFees]
  );

  const curve = useMemo(
    () =>
      generatePayoffCurve(
        legs,
        effectiveSpot,
        daysElapsed,
        ivShiftDecimal,
        riskFreeRate,
        120,
        { includeFees, fees: DEFAULT_FEES }
      ),
    [legs, effectiveSpot, daysElapsed, ivShiftDecimal, riskFreeRate, includeFees]
  );

  const scenarioGreeks = useMemo(
    () =>
      computeStrategyGreeks(legs, scenarioSpot, daysElapsed, ivShiftDecimal, riskFreeRate),
    [legs, scenarioSpot, daysElapsed, ivShiftDecimal, riskFreeRate]
  );

  const greeksCurve = useMemo(
    () =>
      generateGreeksCurve(legs, effectiveSpot, daysElapsed, ivShiftDecimal, riskFreeRate, 120),
    [legs, effectiveSpot, daysElapsed, ivShiftDecimal, riskFreeRate]
  );

  // SVG Chart Geometry
  const svgW = 760;
  const svgH = fullPage ? 380 : 300;
  const padL = 56;
  const padR = 24;
  const padT = 18;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const chartModel = useMemo(() => {
    if (curve.length === 0) return null;
    const minPrice = curve[0].price;
    const maxPrice = curve[curve.length - 1].price;
    const priceSpan = Math.max(1, maxPrice - minPrice);

    let minY = 0;
    let maxY = 0;
    for (const pt of curve) {
      if (pt.expiryPnl < minY) minY = pt.expiryPnl;
      if (pt.expiryPnl > maxY) maxY = pt.expiryPnl;
      if (pt.scenarioPnl < minY) minY = pt.scenarioPnl;
      if (pt.scenarioPnl > maxY) maxY = pt.scenarioPnl;
    }
    const ySpanRaw = Math.max(1000, maxY - minY);
    minY -= ySpanRaw * 0.12;
    maxY += ySpanRaw * 0.12;
    if (minY > 0) minY = -ySpanRaw * 0.1;
    if (maxY < 0) maxY = ySpanRaw * 0.1;
    const ySpan = Math.max(1, maxY - minY);

    const toX = (p: number) => padL + ((p - minPrice) / priceSpan) * plotW;
    const toY = (v: number) => padT + ((maxY - v) / ySpan) * plotH;
    const zeroY = toY(0);

    const expiryPoints = curve.map((pt) => `${toX(pt.price).toFixed(1)},${toY(pt.expiryPnl).toFixed(1)}`);
    const expiryLine = `M ${expiryPoints.join(" L ")}`;
    const expiryArea = `${expiryLine} L ${toX(maxPrice).toFixed(1)},${zeroY.toFixed(1)} L ${toX(minPrice).toFixed(1)},${zeroY.toFixed(1)} Z`;

    const scenarioPoints = curve.map(
      (pt) => `${toX(pt.price).toFixed(1)},${toY(pt.scenarioPnl).toFixed(1)}`
    );
    const scenarioLine = `M ${scenarioPoints.join(" L ")}`;

    const yTicks = [maxY, maxY / 2, 0, minY / 2, minY].filter((v, idx, arr) =>
      idx === 0 ? true : Math.abs(v - arr[idx - 1]) > ySpan * 0.08
    );
    const xTicks = Array.from({ length: 6 }, (_, i) => minPrice + (priceSpan * i) / 5);

    return {
      minPrice,
      maxPrice,
      priceSpan,
      minY,
      maxY,
      zeroY,
      toX,
      toY,
      expiryLine,
      expiryArea,
      scenarioLine,
      yTicks,
      xTicks,
    };
  }, [curve, plotW, plotH]);

  const greekChartModel = useMemo(() => {
    if (chartMode === "payoff" || greeksCurve.length === 0) return null;
    const minPrice = greeksCurve[0].price;
    const maxPrice = greeksCurve[greeksCurve.length - 1].price;
    const priceSpan = Math.max(1, maxPrice - minPrice);

    const getVal = (pt: typeof greeksCurve[number]): number => {
      if (chartMode === "delta") return pt.netDelta;
      if (chartMode === "gamma") return pt.netGamma;
      if (chartMode === "theta") return pt.netThetaPerDay;
      return pt.netVegaPer1Pct;
    };

    const minFloorSpan =
      chartMode === "delta" ? 0.1 : chartMode === "gamma" ? 0.0005 : 1000;

    let minY = 0;
    let maxY = 0;
    for (const pt of greeksCurve) {
      const v = getVal(pt);
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
    }
    const ySpanRaw = Math.max(minFloorSpan, maxY - minY);
    minY -= ySpanRaw * 0.14;
    maxY += ySpanRaw * 0.14;
    if (minY > 0) minY = -ySpanRaw * 0.08;
    if (maxY < 0) maxY = ySpanRaw * 0.08;
    const ySpan = Math.max(1e-6, maxY - minY);

    const toX = (p: number) => padL + ((p - minPrice) / priceSpan) * plotW;
    const toY = (v: number) => padT + ((maxY - v) / ySpan) * plotH;
    const zeroY = toY(0);

    const pathPoints = greeksCurve.map(
      (pt) => `${toX(pt.price).toFixed(1)},${toY(getVal(pt)).toFixed(1)}`
    );
    const linePath = `M ${pathPoints.join(" L ")}`;
    const areaPath = `${linePath} L ${toX(maxPrice).toFixed(1)},${zeroY.toFixed(1)} L ${toX(minPrice).toFixed(1)},${zeroY.toFixed(1)} Z`;

    const yTicks = [maxY, maxY / 2, 0, minY / 2, minY].filter((v, idx, arr) =>
      idx === 0 ? true : Math.abs(v - arr[idx - 1]) > ySpan * 0.08
    );
    const xTicks = Array.from({ length: 6 }, (_, i) => minPrice + (priceSpan * i) / 5);

    return {
      mode: chartMode,
      meta: GREEK_SERIES_META[chartMode],
      getVal,
      minPrice,
      maxPrice,
      priceSpan,
      minY,
      maxY,
      zeroY,
      toX,
      toY,
      linePath,
      areaPath,
      yTicks,
      xTicks,
    };
  }, [chartMode, greeksCurve, plotW, plotH]);

  const inspectedPrice = hoverPrice ?? scenarioSpot;
  const inspectedPoint = useMemo(() => {
    if (!curve.length) return null;
    let nearest = curve[0];
    let bestDist = Math.abs(curve[0].price - inspectedPrice);
    for (const pt of curve) {
      const d = Math.abs(pt.price - inspectedPrice);
      if (d < bestDist) {
        bestDist = d;
        nearest = pt;
      }
    }
    return nearest;
  }, [curve, inspectedPrice]);

  const inspectedGreekPoint = useMemo(() => {
    if (!greeksCurve.length) return null;
    let nearest = greeksCurve[0];
    let bestDist = Math.abs(greeksCurve[0].price - inspectedPrice);
    for (const pt of greeksCurve) {
      const d = Math.abs(pt.price - inspectedPrice);
      if (d < bestDist) {
        bestDist = d;
        nearest = pt;
      }
    }
    return nearest;
  }, [greeksCurve, inspectedPrice]);

  const handleSvgPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const activeDomain = greekChartModel ?? chartModel;
    if (!activeDomain) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * svgW;
    const clampedX = Math.min(padL + plotW, Math.max(padL, relX));
    const ratio = (clampedX - padL) / plotW;
    const p = activeDomain.minPrice + ratio * activeDomain.priceSpan;
    setHoverPrice(p);
  };

  const sliderMinSpot = Math.max(1, Math.round(effectiveSpot * 0.65));
  const sliderMaxSpot = Math.max(sliderMinSpot + 10, Math.round(effectiveSpot * 1.35));
  const sliderStep = effectiveSpot >= 5000 ? 50 : effectiveSpot >= 1000 ? 10 : 1;

  const profitClipId = `profit-clip-${uid}`;
  const lossClipId = `loss-clip-${uid}`;

  const presets: Array<{ id: PresetId; label: string }> = [
    { id: "single", label: "تک‌پا (قرارداد فعلی)" },
    { id: "bull_call", label: "کال اسپرد صعودی" },
    { id: "bear_put", label: "پوت اسپرد نزولی" },
    { id: "covered_call", label: "کاور کال" },
    { id: "straddle", label: "استردل" },
  ];

  const inspectedPctDiff =
    inspectedPoint && effectiveSpot > 0
      ? ((inspectedPoint.price - effectiveSpot) / effectiveSpot) * 100
      : 0;
  const inspectedExpiryPct =
    inspectedPoint && summary.capitalBasis && summary.capitalBasis > 1
      ? (inspectedPoint.expiryPnl / summary.capitalBasis) * 100
      : null;
  const inspectedT0Pct =
    inspectedPoint && summary.capitalBasis && summary.capitalBasis > 1
      ? (inspectedPoint.scenarioPnl / summary.capitalBasis) * 100
      : null;

  return (
    <div className="bg-[#0E1422] p-3 space-y-3" data-testid="payoff-simulator-panel">
      {/* Full-Page Top Context Bar (/payoff route) */}
      {fullPage && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#1E293B]/85 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-2.5">
            {underlyings.length > 0 && onChangeUnderlying && (
              <div className="flex items-center gap-1.5">
                <span className="text-[#90A1B9] text-[11px] whitespace-nowrap">
                  دارایی پایه:
                </span>
                <TerminalSelect
                  value={selectedUaInsCode}
                  options={underlyingOptions}
                  onChange={onChangeUnderlying}
                  searchable
                  searchPlaceholder="جستجوی نماد پایه..."
                  ariaLabel="انتخاب دارایی پایه در شبیه‌ساز"
                  className="w-44 md:w-52"
                  menuWidthClass="min-w-[250px]"
                />
              </div>
            )}

            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#080C17] border border-[#1E293B] text-[11px] t-num">
              <span className="text-[#90A1B9]">قرارداد فعال:</span>
              <strong className="text-[#00D294] font-semibold" data-testid="payoff-active-option">
                {selectedOptionSymbol || optLive?.symbol || "—"}
              </strong>
              {spotPrice > 0 && (
                <>
                  <span className="text-[#1E293B]">|</span>
                  <span className="text-[#90A1B9]">
                    قیمت پایه: <strong className="text-[#F8FAFC]">{formatInt(spotPrice)}</strong> ریال
                  </span>
                </>
              )}
            </div>

            {externalStrategy && (
              <span
                data-testid="payoff-external-strategy-badge"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#00D294]/[0.14] text-[#34F5B5] border border-[#00D294]/45 text-[11px] font-medium"
              >
                <span>اسکنر: {externalStrategy.label}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onChangeAnalyticsSettings && (
              <AnalyticsSettingsPopover
                settings={analyticsSettings}
                onChange={onChangeAnalyticsSettings}
                histVolatility={fallbackHv}
                hvIsFallback={hvIsFallback}
              />
            )}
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
              <span>← ترمینال زنده</span>
            </a>
          </div>
        </div>
      )}

      {/* Top Toolbar: Quick Presets, Fee Switch & Sync Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#1E293B]/85">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[#90A1B9] ml-1">الگوهای آماده:</span>
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              data-testid={`preset-${p.id}`}
              className={`px-2.5 min-h-[40px] md:min-h-0 md:h-7 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                activePreset === p.id
                  ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                  : "bg-[#080C17] text-[#CBD5E1] border-[#1E293B] hover:bg-[#141C2E] hover:text-[#F8FAFC]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <TerminalSwitch
              checked={includeFees}
              onChange={setIncludeFees}
              label="لحاظ کردن کارمزد معاملاتی"
              id={`fee-switch-${uid}`}
            />
            <MetricTooltip
              title="کارمزد معاملات اختیار و سهام پایه"
              content={
                <div className="space-y-1">
                  <div>
                    نرخ رسمی کارمزد ورود بورس تهران: خرید/فروش اختیار معامله{" "}
                    <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                      0.103%
                    </bdi>{" "}
                    و خرید سهام پایه{" "}
                    <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                      0.3712%
                    </bdi>{" "}
                    (همسان با اسکنر استراتژی).
                  </div>
                  <div className="text-[#90A1B9] text-[10.5px] pt-0.5 border-t border-[#1E293B]">
                    کارمزد ورود فعلی استراتژی:{" "}
                    <bdi dir="ltr" className="text-[#F59E0B] font-semibold">
                      {formatInt(Math.round(summary.totalEntryFee))}
                    </bdi>{" "}
                    ریال {includeFees ? "(اعمال شده)" : "(غیرفعال)"}
                  </div>
                </div>
              }
            >
              <span className="text-[10.5px] text-[#90A1B9] underline decoration-dotted underline-offset-[3px] decoration-current/40 whitespace-nowrap">
                جزئیات کارمزد
              </span>
            </MetricTooltip>
          </div>

          <div ref={saveRef} className="relative">
            <button
              type="button"
              onClick={handleOpenSavePopover}
              data-testid="save-strategy-btn"
              aria-expanded={saveOpen}
              className="px-2.5 min-h-[40px] md:min-h-0 md:h-7 bg-[#080C17] hover:bg-[#141C2E] text-[#F8FAFC] border border-[#1E293B] hover:border-[#00D294]/45 rounded-md text-[11px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <BookmarkIcon className="w-3.5 h-3.5 text-[#00D294]" />
              <span>ذخیره استراتژی</span>
            </button>

            {saveOpen && (
              <form
                onSubmit={handleConfirmSave}
                data-testid="save-strategy-popover"
                className="absolute left-0 top-full mt-1.5 w-[260px] max-w-[calc(100vw-24px)] bg-[#111726] border border-[#283548] rounded-lg shadow-[0_14px_34px_rgba(0,0,0,0.7)] p-2.5 z-50 space-y-2 text-[11px]"
              >
                <div className="font-semibold text-[#F8FAFC]">ذخیره استراتژی فعلی</div>
                <input
                  type="text"
                  value={strategyNameDraft}
                  onChange={(e) => setStrategyNameDraft(e.target.value)}
                  placeholder="نام استراتژی..."
                  aria-label="نام استراتژی"
                  data-testid="save-strategy-name-input"
                  className="w-full h-9 md:h-7 px-2 bg-[#040710] border border-[#1E293B] focus:border-[#00D294] rounded-md text-[#F8FAFC] focus:outline-none"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSaveOpen(false)}
                    className="px-2.5 h-8 md:h-6 rounded-md border border-[#1E293B] text-[#90A1B9] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    data-testid="save-strategy-confirm-btn"
                    className="px-2.5 h-8 md:h-6 rounded-md bg-[#00D294]/[0.18] text-[#34F5B5] border border-[#00D294]/45 font-medium cursor-pointer"
                  >
                    ثبت و ذخیره
                  </button>
                </div>
              </form>
            )}
          </div>

          <div ref={savedListRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setSaveOpen(false);
                setSavedListOpen((v) => !v);
              }}
              data-testid="saved-strategies-btn"
              aria-expanded={savedListOpen}
              className={`px-2.5 min-h-[40px] md:min-h-0 md:h-7 rounded-md border text-[11px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                strategies.length > 0
                  ? "bg-[#141C2E] text-[#F8FAFC] border-[#283548] hover:border-[#00D294]/45"
                  : "bg-[#080C17] text-[#90A1B9] border-[#1E293B] hover:text-[#F8FAFC]"
              }`}
            >
              <span>استراتژی‌های من</span>
              <span className="px-1.5 py-0 text-[10px] rounded bg-[#080C17] border border-[#1E293B] text-[#00D294] t-num">
                <bdi dir="ltr">{strategies.length}</bdi>
              </span>
            </button>

            {savedListOpen && (
              <div
                data-testid="saved-strategies-popover"
                className="absolute left-0 top-full mt-1.5 w-[285px] max-w-[calc(100vw-24px)] bg-[#111726] border border-[#283548] rounded-lg shadow-[0_14px_34px_rgba(0,0,0,0.7)] p-2 z-50 text-[11px]"
              >
                <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#1E293B]">
                  <span className="font-semibold text-[#F8FAFC]">
                    استراتژی‌های ذخیره‌شده ({strategies.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setSavedListOpen(false)}
                    aria-label="بستن لیست استراتژی‌ها"
                    className="p-0.5 text-[#90A1B9] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    <XIcon className="w-3.5 h-3.5" />
                  </button>
                </div>

                {strategies.length === 0 ? (
                  <div className="py-4 text-center text-[#64748B] text-[10.5px]">
                    هنوز استراتژی ذخیره نشده است.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto space-y-1.5">
                    {strategies.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-[#080C17] border border-[#1E293B]/80"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#F8FAFC] truncate">{rec.name}</div>
                          <div className="text-[10px] text-[#90A1B9] t-num">
                            {rec.underlying || "سفارشی"} · {rec.legs.length} پا
                            {rec.includeFees ? " · با کارمزد" : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleLoadSavedStrategy(rec)}
                            data-testid={`load-saved-strategy-${rec.id}`}
                            className="px-2 h-7 md:h-6 rounded bg-[#00D294]/15 text-[#34F5B5] border border-[#00D294]/40 text-[10.5px] font-medium cursor-pointer"
                          >
                            بارگذاری
                          </button>
                          <button
                            type="button"
                            aria-label={`حذف ${rec.name}`}
                            onClick={() => removeStrategy(rec.id)}
                            className="p-1 text-[#90A1B9] hover:text-[#FF667F] cursor-pointer"
                          >
                            <XIcon className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => applyPreset("single")}
            data-testid="sync-current-option-btn"
            className="px-2.5 min-h-[40px] md:min-h-0 md:h-7 bg-[#00D294]/10 hover:bg-[#00D294]/[0.18] text-[#2CE6AE] border border-[#00D294]/35 rounded-md text-[11px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <RefreshIcon className="w-3.5 h-3.5 text-[#00D294]" />
            <span>همگام‌سازی با قرارداد فعلی</span>
          </button>
        </div>
      </div>

      {/* KPI Row (6 Cards including TSE Initial & Maintenance Margin) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] t-num">
        <div className="bg-[#080C17] border border-[#1E293B]/85 rounded-md px-3 py-2">
          <div className="text-[#90A1B9] text-[10.5px]">حداکثر سود</div>
          <div className="mt-0.5 font-bold text-[12.5px] text-[#00D294]">
            {summary.isUnlimitedProfit ? (
              "نامحدود"
            ) : summary.maxProfit !== null ? (
              <span className="inline-flex items-center gap-1">
                <bdi dir="ltr">{formatCompactSignedNum(summary.maxProfit)}</bdi>
                <span className="text-[11px] font-medium">ریال</span>
              </span>
            ) : (
              "—"
            )}
          </div>
        </div>

        <div className="bg-[#080C17] border border-[#1E293B]/85 rounded-md px-3 py-2">
          <div className="text-[#90A1B9] text-[10.5px]">حداکثر زیان</div>
          <div className="mt-0.5 font-bold text-[12.5px] text-[#FF667F]">
            {summary.isUnlimitedLoss ? (
              "نامحدود"
            ) : summary.maxLoss !== null ? (
              <span className="inline-flex items-center gap-1">
                <bdi dir="ltr">{formatCompactSignedNum(summary.maxLoss)}</bdi>
                <span className="text-[11px] font-medium">ریال</span>
              </span>
            ) : (
              "—"
            )}
          </div>
        </div>

        <div className="bg-[#080C17] border border-[#1E293B]/85 rounded-md px-3 py-2">
          <div className="text-[#90A1B9] text-[10.5px]">نقاط سربه‌سر</div>
          <div className="mt-0.5 font-semibold text-[#F59E0B]">
            {summary.breakEvens.length === 0 ? (
              "—"
            ) : (
              <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                {summary.breakEvens.map((be, idx) => (
                  <bdi key={idx} dir="ltr">
                    {formatInt(be.price)}
                    {be.pctFromSpot !== null ? ` (${formatSignedPct(be.pctFromSpot, 1)})` : ""}
                  </bdi>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-[#080C17] border border-[#1E293B]/85 rounded-md px-3 py-2">
          <div className="text-[#90A1B9] text-[10.5px]">نتیجه در سناریو فعلی (T+0)</div>
          <div
            className={`mt-0.5 font-bold text-[12.5px] ${
              summary.scenarioT0Pnl >= 0 ? "text-[#00D294]" : "text-[#FF667F]"
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <bdi dir="ltr">{formatCompactSignedNum(summary.scenarioT0Pnl)}</bdi>
              <span className="text-[11px] font-medium">ریال</span>
            </span>
          </div>
          {(summary.scenarioReturnPct !== null ||
            (summary.monthlyReturnPct !== null && summary.monthlyReturnPct > 0.05)) && (
            <div className="text-[10px] text-[#90A1B9] mt-0.5">
              {summary.scenarioReturnPct !== null && (
                <span>
                  بازده:{" "}
                  <bdi dir="ltr" className="inline-block">
                    {`\u200E${formatSignedPct(summary.scenarioReturnPct, 1)}`}
                  </bdi>
                </span>
              )}
              {summary.monthlyReturnPct !== null && summary.monthlyReturnPct > 0.05 && (
                <span className="mr-1.5">
                  · ماهانه سررسید:{" "}
                  <bdi dir="ltr" className="inline-block">
                    {`\u200E${formatSignedPct(summary.monthlyReturnPct, 1)}`}
                  </bdi>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="bg-[#080C17] border border-[#1E293B]/85 rounded-md px-3 py-2">
          <div className="text-[#90A1B9] text-[10.5px]">خالص پرمیوم</div>
          <div
            className={`mt-0.5 font-bold text-[12.5px] ${
              summary.netPremium >= 0 ? "text-[#00D294]" : "text-[#F8FAFC]"
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <bdi dir="ltr">{formatCompactSignedNum(summary.netPremium)}</bdi>
              <span className="text-[11px] font-medium">ریال</span>
            </span>{" "}
            <span className="text-[10px] font-normal text-[#90A1B9]">
              ({summary.netPremium >= 0 ? "دریافتی" : "پرداختی"})
            </span>
          </div>
          <div className="text-[10px] text-[#90A1B9] mt-0.5">
            {includeFees ? (
              <span>
                کارمزد ورود:{" "}
                <bdi dir="ltr" className="text-[#CBD5E1]">
                  {formatCompactUnsignedNum(Math.round(summary.totalEntryFee))}
                </bdi>{" "}
                ریال
              </span>
            ) : (
              <span>بدون کارمزد</span>
            )}
          </div>
        </div>

        <div
          data-testid="payoff-margin-card"
          className="bg-[#080C17] border border-[#1E293B]/85 rounded-md px-3 py-2"
        >
          <div className="text-[#90A1B9] text-[10.5px] flex items-center justify-between gap-1">
            <MetricTooltip
              title="وجه تضمین رسمی بورس تهران"
              content={
                <div className="space-y-1">
                  <div>
                    فرمول پایه هر قرارداد فروش بدون پوشش:{" "}
                    <bdi dir="ltr" className="text-[#F59E0B] font-medium">
                      max(0.20×S - L, 0.10×K) × 1,000
                    </bdi>{" "}
                    که <bdi dir="ltr">L</bdi> مبلغ خارج از سود است و حداقل تضمین برابر{" "}
                    <bdi dir="ltr" className="text-[#CBD5E1] font-medium">
                      70%
                    </bdi>{" "}
                    وجه تضمین اولیه محاسبه می‌شود.
                  </div>
                  <div className="text-[#90A1B9] text-[10.5px] pt-0.5 border-t border-[#1E293B]">
                    در کاور کال (پوشش با سهم) و اسپردهای صعودی/نزولی هم‌نوع، تضمین نقدی صفر یا به سقف زیان محدود می‌شود.
                  </div>
                </div>
              }
            >
              <span className="underline decoration-dotted underline-offset-[3px] decoration-current/40">
                وجه تضمین اولیه
              </span>
            </MetricTooltip>
          </div>
          <div
            className={`mt-0.5 font-bold text-[12.5px] ${
              summary.margin.initialMargin > 0 ? "text-[#F59E0B]" : "text-[#00D294]"
            }`}
          >
            {summary.margin.initialMargin > 0 ? (
              <span className="inline-flex items-center gap-1">
                <bdi dir="ltr">{formatCompactUnsignedNum(summary.margin.initialMargin)}</bdi>
                <span className="text-[11px] font-medium">ریال</span>
              </span>
            ) : summary.margin.hasShortOption ? (
              <span>پوشش‌دار / 0 ریال</span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <bdi dir="ltr">0</bdi>
                <span className="text-[11px] font-medium">ریال</span>
              </span>
            )}
          </div>
          <div className="text-[10px] text-[#90A1B9] mt-0.5 space-y-0.5">
            {summary.margin.initialMargin > 0 ? (
              <div>
                حداقل تضمین:{" "}
                <bdi dir="ltr" className="text-[#CBD5E1]">
                  {formatCompactUnsignedNum(summary.margin.maintenanceMargin)}
                </bdi>{" "}
                ریال
              </div>
            ) : (
              <div className="text-[#00D294]/90 truncate">{summary.margin.coveredStatus}</div>
            )}
            <div>
              سرمایه درگیر:{" "}
              <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                {formatCompactUnsignedNum(summary.totalRequiredCapital)}
              </bdi>{" "}
              ریال
            </div>
          </div>
        </div>
      </div>

      {/* Net Strategy Greeks Strip */}
      <div
        data-testid="payoff-greeks-strip"
        className="px-3 py-2 rounded-lg bg-[#080C17] border border-[#1E293B] text-[11.5px] t-num flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0 max-w-full"
      >
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <MetricTooltip
            title="دلتای خالص استراتژی (Δ)"
            content={
              <>
                مجموع حساسیت کل استراتژی به تغییر{" "}
                <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                  1
                </bdi>{" "}
                ریال سهم پایه بر حسب معادل قرارداد{" "}
                <bdi dir="ltr">1,000</bdi> سهمی؛ با رشد{" "}
                <bdi dir="ltr" className="text-[#00D294] font-medium">
                  +100
                </bdi>{" "}
                ریالی قیمت پایه، ارزش استراتژی حدود{" "}
                <bdi dir="ltr" className="text-[#F8FAFC] font-semibold">
                  {formatInt(Math.round(scenarioGreeks.netDelta * 100 * 1000))}
                </bdi>{" "}
                ریال تغییر می‌کند.
              </>
            }
          >
            <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40">
              دلتا (<bdi dir="ltr">Δ</bdi>):
            </span>
          </MetricTooltip>
          <bdi
            dir="ltr"
            className={`font-semibold ${
              scenarioGreeks.netDelta >= 0 ? "text-[#00D294]" : "text-[#FF667F]"
            }`}
          >
            {formatSignedDecimal(scenarioGreeks.netDelta, 2)}
          </bdi>
        </div>

        <span className="hidden md:inline-block h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <MetricTooltip
            title="گامای خالص استراتژی (Γ)"
            content={
              <>
                نرخ تغییر دلتای کل استراتژی به ازای نوسان سهم پایه؛ با{" "}
                <bdi dir="ltr" className="text-[#2DD4BF] font-medium">
                  +100
                </bdi>{" "}
                ریال رشد قیمت پایه، دلتای استراتژی به اندازه{" "}
                <bdi dir="ltr" className="text-[#2DD4BF] font-semibold">
                  {formatSignedDecimal(scenarioGreeks.netGamma * 100, 3)}
                </bdi>{" "}
                تغییر می‌کند.
              </>
            }
          >
            <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40">
              گاما (<bdi dir="ltr">Γ</bdi>):
            </span>
          </MetricTooltip>
          <bdi dir="ltr" className="font-semibold text-[#2DD4BF]">
            {formatSignedDecimal(scenarioGreeks.netGamma, 4)}
          </bdi>
        </div>

        <span className="hidden md:inline-block h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <MetricTooltip
            title="تتای روزانه استراتژی (Θ)"
            content={
              <>
                با گذشت هر{" "}
                <bdi dir="ltr" className="text-[#F8FAFC] font-medium">
                  1
                </bdi>{" "}
                روز و ثابت ماندن قیمت پایه، ارزش این استراتژی حدود{" "}
                <bdi
                  dir="ltr"
                  className={`font-semibold ${
                    scenarioGreeks.netThetaPerDay >= 0 ? "text-[#00D294]" : "text-[#FF667F]"
                  }`}
                >
                  {formatInt(Math.round(scenarioGreeks.netThetaPerDay))}
                </bdi>{" "}
                ریال تغییر می‌کند.
              </>
            }
          >
            <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40">
              تتای روزانه (<bdi dir="ltr">Θ</bdi>):
            </span>
          </MetricTooltip>
          <span
            className={`font-semibold inline-flex items-center gap-1 ${
              scenarioGreeks.netThetaPerDay >= 0 ? "text-[#00D294]" : "text-[#FF667F]"
            }`}
          >
            <bdi dir="ltr">{formatCompactSignedNum(Math.round(scenarioGreeks.netThetaPerDay))}</bdi>
            <span className="text-[10.5px] font-normal text-[#90A1B9]">ریال/روز</span>
          </span>
        </div>

        <span className="hidden md:inline-block h-3.5 w-px bg-[#1E293B]" aria-hidden="true" />

        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <MetricTooltip
            title="وگای خالص استراتژی (ν)"
            content={
              <>
                حساسیت ارزش کل استراتژی به نوسان ضمنی (<bdi dir="ltr">IV</bdi>)؛ با هر{" "}
                <bdi dir="ltr" className="text-[#818CF8] font-medium">
                  +1%
                </bdi>{" "}
                افزایش نوسان ضمنی بازار، ارزش این استراتژی حدود{" "}
                <bdi dir="ltr" className="text-[#818CF8] font-semibold">
                  {formatInt(Math.round(scenarioGreeks.netVegaPer1Pct))}
                </bdi>{" "}
                ریال تغییر می‌کند.
              </>
            }
          >
            <span className="text-[#90A1B9] text-[11px] underline decoration-dotted underline-offset-[3px] decoration-current/40">
              وگا (<bdi dir="ltr">ν</bdi>):
            </span>
          </MetricTooltip>
          <span className="font-semibold text-[#818CF8] inline-flex items-center gap-1">
            <bdi dir="ltr">{formatCompactSignedNum(Math.round(scenarioGreeks.netVegaPer1Pct))}</bdi>
            <span className="text-[10.5px] font-normal text-[#90A1B9]">
              ریال / <bdi dir="ltr">1% IV</bdi>
            </span>
          </span>
        </div>
      </div>

      {/* 2-Column Workspace: Right = Full-Height Strategy Legs | Left = SVG Chart + Compact Scenario Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Right Column in RTL: Unified Full-Height Strategy Legs Card */}
        <div
          data-testid="payoff-right-col"
          className="lg:col-span-5 order-2 lg:order-1 flex flex-col min-w-0 max-w-full"
        >
          {/* Strategy Legs Card Stack */}
          <div className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden h-full flex flex-col">
            <div className="shrink-0 px-3 py-2 border-b border-[#1E293B] bg-[#141C2E] flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11.5px] font-semibold text-[#F8FAFC] t-num">
                پایه‌های استراتژی (<bdi dir="ltr">{legs.length}</bdi> از <bdi dir="ltr">4</bdi> پا)
              </div>
              <button
                type="button"
                onClick={addEmptyLeg}
                disabled={legs.length >= 4}
                data-testid="add-leg-btn"
                className="px-2.5 min-h-[40px] md:min-h-0 md:h-7 bg-[#00D294]/10 hover:bg-[#00D294]/[0.18] text-[#2CE6AE] border border-[#00D294]/35 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                + افزودن پای جدید
              </button>
            </div>

            <div
              data-testid="payoff-legs-list"
              className="p-2.5 space-y-2 flex-1 overflow-y-auto max-h-[540px]"
            >
              {legs.map((leg, idx) => {
                const isStock = leg.instrumentType === "stock";
                const sideChoices = contractChoices.filter((c) => c.type === leg.instrumentType);
                const contractOptions: TerminalSelectOption[] = [
                  ...(leg.insCode && choiceByCode.has(leg.insCode)
                    ? []
                    : [
                        {
                          value: leg.insCode || "",
                          label: leg.symbol || "سفارشی (دستی)",
                          sublabel: isStock ? undefined : `اعمال ${formatInt(leg.strike)}`,
                        },
                      ]),
                  ...sideChoices.map((c) => ({
                    value: c.insCode,
                    label: c.symbol,
                    sublabel: `اعمال ${formatInt(c.strike)} · ${formatJalaliDate(c.endDate)}`,
                    badge: `${formatInt(c.price)} ریال`,
                  })),
                ];

                return (
                  <div
                    key={leg.id}
                    data-testid={`payoff-leg-card-${idx}`}
                    className="bg-[#080C17] border border-[#1E293B] rounded-lg p-2.5 space-y-2 text-[11px] t-num"
                  >
                    {/* Row 1: 1-Click Side Toggle + 1-Click Instrument Toggle + Remove */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Side Toggle */}
                        <div
                          role="group"
                          aria-label="جهت معامله"
                          className="inline-flex items-center bg-[#0E1422] border border-[#1E293B] rounded-md p-0.5 gap-0.5"
                        >
                          <button
                            type="button"
                            data-testid={`leg-side-long-${idx}`}
                            aria-pressed={leg.side === "long"}
                            onClick={() => updateLeg(leg.id, { side: "long" })}
                            className={`px-2.5 min-h-[40px] md:min-h-0 md:h-6 rounded border font-medium transition-colors cursor-pointer ${
                              leg.side === "long"
                                ? "bg-[#00D294]/[0.16] text-[#34F5B5] border-[#00D294]/45"
                                : "border-transparent text-[#90A1B9] hover:text-[#F8FAFC]"
                            }`}
                          >
                            خرید
                          </button>
                          <button
                            type="button"
                            data-testid={`leg-side-short-${idx}`}
                            aria-pressed={leg.side === "short"}
                            onClick={() => updateLeg(leg.id, { side: "short" })}
                            className={`px-2.5 min-h-[40px] md:min-h-0 md:h-6 rounded border font-medium transition-colors cursor-pointer ${
                              leg.side === "short"
                                ? "bg-[#FF667F]/[0.16] text-[#FF8CA0] border-[#FF667F]/45"
                                : "border-transparent text-[#90A1B9] hover:text-[#F8FAFC]"
                            }`}
                          >
                            فروش
                          </button>
                        </div>

                        {/* Instrument Toggle */}
                        <div
                          role="group"
                          aria-label="نوع ابزار"
                          className="inline-flex items-center bg-[#0E1422] border border-[#1E293B] rounded-md p-0.5 gap-0.5"
                        >
                          {(
                            [
                              { val: "call", label: "Call" },
                              { val: "put", label: "Put" },
                              { val: "stock", label: "سهم" },
                            ] as Array<{ val: LegInstrumentType; label: string }>
                          ).map((inst) => {
                            const active = leg.instrumentType === inst.val;
                            return (
                              <button
                                key={inst.val}
                                type="button"
                                data-testid={`leg-inst-${inst.val}-${idx}`}
                                aria-pressed={active}
                                onClick={() => switchLegInstrument(leg, inst.val)}
                                className={`px-2 min-h-[40px] md:min-h-0 md:h-6 rounded border font-medium transition-colors cursor-pointer ${
                                  active
                                    ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45"
                                    : "border-transparent text-[#90A1B9] hover:text-[#F8FAFC]"
                                }`}
                              >
                                {inst.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeLeg(leg.id)}
                        disabled={legs.length <= 1}
                        aria-label="حذف پا"
                        data-testid={`leg-remove-${idx}`}
                        className="min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-md border border-[#1E293B] bg-[#0E1422] text-[#90A1B9] hover:text-[#FF667F] hover:border-[#FF667F]/40 inline-flex items-center justify-center cursor-pointer disabled:opacity-30 transition-colors shrink-0"
                      >
                        <XIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Row 2: Chain Contract Picker (Portal TerminalSelect) or Underlying Badge */}
                    {isStock ? (
                      <div className="px-2.5 py-1.5 rounded-md bg-[#0E1422] border border-[#1E293B]/85 flex items-center justify-between text-[11px]">
                        <span className="text-[#90A1B9]">
                          دارایی پایه: <strong className="text-[#2DD4BF]">{uaSymbol || "سهم پایه"}</strong>
                        </span>
                        <span className="text-[#64748B] text-[10px]">ضریب: ۱ سهم</span>
                      </div>
                    ) : (
                      <TerminalSelect
                        value={leg.insCode || ""}
                        options={contractOptions}
                        onChange={(pickedCode) => {
                          const picked = choiceByCode.get(pickedCode);
                          if (picked) {
                            updateLeg(leg.id, {
                              insCode: picked.insCode,
                              symbol: picked.symbol,
                              strike: picked.strike,
                              premium: picked.price,
                              contractSize: picked.contractSize,
                              dte: picked.dte,
                              iv: picked.iv,
                            });
                          }
                        }}
                        searchable
                        searchPlaceholder="جستجوی نماد یا اعمال..."
                        ariaLabel="انتخاب قرارداد زنجیره"
                        className="w-full"
                        menuWidthClass="min-w-[260px]"
                      />
                    )}

                    {/* Row 3: Compact 4-Column Labeled Numeric Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10.5px]">
                      <label className="block space-y-0.5">
                        <span className="text-[#90A1B9] block">اعمال</span>
                        {isStock ? (
                          <div className="h-10 md:h-7 px-2 rounded-md bg-[#0E1422]/60 border border-[#1E293B]/60 text-[#64748B] flex items-center justify-center">
                            —
                          </div>
                        ) : (
                          <input
                            type="number"
                            min={0}
                            value={leg.strike}
                            aria-label="قیمت اعمال"
                            onChange={(e) =>
                              updateLeg(leg.id, { strike: Math.max(0, Number(e.target.value) || 0) })
                            }
                            dir="ltr"
                            className="w-full h-10 md:h-7 px-1.5 bg-[#141C2E] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] focus:outline-none"
                          />
                        )}
                      </label>

                      <label className="block space-y-0.5">
                        <span className="text-[#90A1B9] block truncate">
                          {isStock ? "قیمت سهم" : "پرمیوم"}
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={leg.premium}
                          aria-label="پرمیوم یا قیمت سهم"
                          onChange={(e) =>
                            updateLeg(leg.id, { premium: Math.max(0, Number(e.target.value) || 0) })
                          }
                          dir="ltr"
                          className="w-full h-10 md:h-7 px-1.5 bg-[#141C2E] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-0.5">
                        <span className="text-[#90A1B9] flex items-center justify-between gap-1">
                          <span>تعداد</span>
                          <span className="text-[9.5px] text-[#64748B]">
                            {isStock ? "سهم" : `${formatInt(leg.contractSize)}x`}
                          </span>
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={leg.quantity}
                          aria-label="تعداد"
                          onChange={(e) =>
                            updateLeg(leg.id, { quantity: Math.max(1, Number(e.target.value) || 1) })
                          }
                          dir="ltr"
                          className="w-full h-10 md:h-7 px-1.5 bg-[#141C2E] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-0.5">
                        <span className="text-[#90A1B9] block">DTE</span>
                        {isStock ? (
                          <div className="h-10 md:h-7 px-2 rounded-md bg-[#0E1422]/60 border border-[#1E293B]/60 text-[#64748B] flex items-center justify-center">
                            —
                          </div>
                        ) : (
                          <input
                            type="number"
                            min={1}
                            max={730}
                            value={leg.dte}
                            aria-label="روز تا سررسید"
                            onChange={(e) =>
                              updateLeg(leg.id, { dte: Math.max(1, Number(e.target.value) || 1) })
                            }
                            dir="ltr"
                            className="w-full h-10 md:h-7 px-1 bg-[#141C2E] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[#F8FAFC] focus:outline-none"
                          />
                        )}
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Left Column in RTL: 5-Mode Interactive SVG Chart + Compact Horizontal Scenario Card */}
        <div
          data-testid="payoff-left-col"
          className="lg:col-span-7 order-1 lg:order-2 flex flex-col gap-3 min-w-0 max-w-full"
        >
          <div
            data-testid="payoff-chart-card"
            className="bg-[#0A0F1C] border border-[#1E293B]/85 rounded-lg p-2.5 flex-1 flex flex-col justify-between min-w-0 max-w-full"
          >
          <div className="space-y-2 mb-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <SegmentedControl
                value={chartMode}
                items={CHART_MODE_ITEMS}
                onChange={setChartMode}
                ariaLabel="انتخاب نمودار سود و زیان یا منحنی یونانی‌ها"
              />

              {chartMode === "payoff" ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                    <span className="w-3 h-0.5 bg-[#00D294] inline-block" />
                    <span>سود و زیان در سررسید</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                    <span className="w-3 h-0.5 border-t-2 border-dashed border-[#38BDF8] inline-block" />
                    <span>منحنی قبل از سررسید (T+{daysElapsed})</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#90A1B9]">
                    <span className="w-2 h-2 rounded-full bg-[#F59E0B] inline-block" />
                    <span>نقطه سربه‌سر</span>
                  </span>
                </div>
              ) : (
                greekChartModel && (
                  <div className="flex flex-wrap items-center gap-2 text-[#CBD5E1]">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3 h-0.5 inline-block"
                        style={{ backgroundColor: greekChartModel.meta.color }}
                      />
                      <span>{greekChartModel.meta.label}</span>
                    </span>
                    <span className="text-[10.5px] text-[#90A1B9]">
                      ({greekChartModel.meta.unitLabel})
                    </span>
                  </div>
                )
              )}
            </div>

            {/* Live Crosshair / Scenario Readout Pill */}
            {chartMode === "payoff" && inspectedPoint && (
              <div
                data-testid="payoff-crosshair-readout"
                className="flex flex-wrap items-center gap-2.5 px-2 py-1 rounded-md bg-[#141C2E] border border-[#283548] text-[10.5px] t-num"
              >
                <span className="inline-flex items-center gap-1">
                  <span>پایه فرضی:</span>
                  <bdi dir="ltr" className="text-[#F8FAFC] font-semibold">
                    {formatInt(inspectedPoint.price)}
                  </bdi>
                  <bdi dir="ltr" className="text-[#90A1B9]">
                    ({formatSignedPct(inspectedPctDiff, 1)})
                  </bdi>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span>سررسید:</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      inspectedPoint.expiryPnl >= 0 ? "text-[#00D294]" : "text-[#FF667F]"
                    }`}
                  >
                    <bdi dir="ltr">{formatCompactSignedNum(inspectedPoint.expiryPnl)}</bdi>
                    <span>ریال</span>
                    {inspectedExpiryPct !== null && (
                      <bdi dir="ltr">({formatSignedPct(inspectedExpiryPct, 1)})</bdi>
                    )}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span>
                    <bdi dir="ltr">T+{daysElapsed}</bdi>:
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      inspectedPoint.scenarioPnl >= 0 ? "text-[#38BDF8]" : "text-[#FF667F]"
                    }`}
                  >
                    <bdi dir="ltr">{formatCompactSignedNum(inspectedPoint.scenarioPnl)}</bdi>
                    <span>ریال</span>
                    {inspectedT0Pct !== null && (
                      <bdi dir="ltr">({formatSignedPct(inspectedT0Pct, 1)})</bdi>
                    )}
                  </span>
                </span>
              </div>
            )}

            {chartMode !== "payoff" && greekChartModel && inspectedGreekPoint && (
              <div
                data-testid="payoff-crosshair-readout"
                className="flex flex-wrap items-center gap-2.5 px-2 py-1 rounded-md bg-[#141C2E] border border-[#283548] text-[10.5px] t-num"
              >
                <span className="inline-flex items-center gap-1">
                  <span>پایه فرضی:</span>
                  <bdi dir="ltr" className="text-[#F8FAFC] font-semibold">
                    {formatInt(inspectedGreekPoint.price)}
                  </bdi>
                  <bdi dir="ltr" className="text-[#90A1B9]">
                    (
                    {formatSignedPct(
                      effectiveSpot > 0
                        ? ((inspectedGreekPoint.price - effectiveSpot) / effectiveSpot) * 100
                        : 0,
                      1
                    )}
                    )
                  </bdi>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span>{greekChartModel.meta.label}:</span>
                  <bdi
                    dir="ltr"
                    className="font-semibold"
                    style={{ color: greekChartModel.meta.color }}
                  >
                    {chartMode === "delta"
                      ? formatSignedDecimal(inspectedGreekPoint.netDelta, 3)
                      : chartMode === "gamma"
                      ? formatSignedDecimal(inspectedGreekPoint.netGamma, 4)
                      : chartMode === "theta"
                      ? formatCompactSignedNum(Math.round(inspectedGreekPoint.netThetaPerDay))
                      : formatCompactSignedNum(Math.round(inspectedGreekPoint.netVegaPer1Pct))}
                  </bdi>
                  {(chartMode === "theta" || chartMode === "vega") && (
                    <span className="text-[#90A1B9]">{greekChartModel.meta.unitLabel}</span>
                  )}
                </span>
              </div>
            )}
          </div>

          <div className="flex-1 flex items-center">
          {chartMode === "payoff" && chartModel && (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              style={{ fontFamily: "'Vazirmatn FD', 'Vazirmatn', sans-serif" }}
              className="w-full h-auto select-none touch-none cursor-crosshair"
              data-testid="payoff-svg-chart"
              onPointerMove={handleSvgPointer}
              onPointerDown={handleSvgPointer}
              onPointerLeave={() => setHoverPrice(null)}
            >
              <defs>
                <clipPath id={profitClipId}>
                  <rect
                    x={padL}
                    y={padT}
                    width={plotW}
                    height={Math.max(0, chartModel.zeroY - padT)}
                  />
                </clipPath>
                <clipPath id={lossClipId}>
                  <rect
                    x={padL}
                    y={chartModel.zeroY}
                    width={plotW}
                    height={Math.max(0, padT + plotH - chartModel.zeroY)}
                  />
                </clipPath>
              </defs>

              {chartModel.yTicks.map((val, i) => {
                const y = chartModel.toY(val);
                const isZero = Math.abs(val) < 1e-3;
                return (
                  <g key={i}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke={isZero ? "#334155" : "#1E293B"}
                      strokeWidth={isZero ? 1.2 : 1}
                    />
                    <text
                      x={padL - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      fill={isZero ? "#CBD5E1" : "#90A1B9"}
                      fontSize="10"
                      direction="ltr"
                    >
                      {formatAxisPnl(val)}
                    </text>
                  </g>
                );
              })}

              {chartModel.xTicks.map((p, i) => {
                const x = chartModel.toX(p);
                return (
                  <g key={i}>
                    <line
                      x1={x}
                      y1={padT}
                      x2={x}
                      y2={padT + plotH}
                      stroke="#1E293B"
                      strokeWidth={1}
                    />
                    <text
                      x={x}
                      y={svgH - 8}
                      textAnchor={i === chartModel.xTicks.length - 1 ? "end" : "middle"}
                      fill="#90A1B9"
                      fontSize="10"
                      direction="ltr"
                    >
                      {formatInt(p)}
                    </text>
                  </g>
                );
              })}

              <path
                d={chartModel.expiryArea}
                fill="#00D294"
                fillOpacity={0.16}
                clipPath={`url(#${profitClipId})`}
              />
              <path
                d={chartModel.expiryArea}
                fill="#FF667F"
                fillOpacity={0.16}
                clipPath={`url(#${lossClipId})`}
              />

              <path
                d={chartModel.expiryLine}
                fill="none"
                stroke="#00D294"
                strokeWidth={2.2}
                clipPath={`url(#${profitClipId})`}
              />
              <path
                d={chartModel.expiryLine}
                fill="none"
                stroke="#FF667F"
                strokeWidth={2.2}
                clipPath={`url(#${lossClipId})`}
              />

              <path
                d={chartModel.scenarioLine}
                fill="none"
                stroke="#38BDF8"
                strokeWidth={1.8}
                strokeDasharray="5 4"
              />

              {effectiveSpot >= chartModel.minPrice && effectiveSpot <= chartModel.maxPrice && (
                <g>
                  <line
                    x1={chartModel.toX(effectiveSpot)}
                    y1={padT}
                    x2={chartModel.toX(effectiveSpot)}
                    y2={padT + plotH}
                    stroke="#818CF8"
                    strokeOpacity={0.75}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={chartModel.toX(effectiveSpot)}
                    y={padT + 10}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="9.5"
                  >
                    S={formatInt(effectiveSpot)}
                  </text>
                </g>
              )}

              {summary.breakEvens.map((be, idx) => {
                if (be.price < chartModel.minPrice || be.price > chartModel.maxPrice) return null;
                return (
                  <circle
                    key={idx}
                    cx={chartModel.toX(be.price)}
                    cy={chartModel.zeroY}
                    r={4}
                    fill="#F59E0B"
                    stroke="#0A0F1C"
                    strokeWidth={1.5}
                  />
                );
              })}

              {inspectedPoint && (
                <g>
                  <line
                    x1={chartModel.toX(inspectedPoint.price)}
                    y1={padT}
                    x2={chartModel.toX(inspectedPoint.price)}
                    y2={padT + plotH}
                    stroke="#CBD5E1"
                    strokeOpacity={0.55}
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={chartModel.toX(inspectedPoint.price)}
                    cy={chartModel.toY(inspectedPoint.expiryPnl)}
                    r={4}
                    fill={inspectedPoint.expiryPnl >= 0 ? "#00D294" : "#FF667F"}
                    stroke="#0A0F1C"
                    strokeWidth={1.5}
                  />
                  <circle
                    cx={chartModel.toX(inspectedPoint.price)}
                    cy={chartModel.toY(inspectedPoint.scenarioPnl)}
                    r={4}
                    fill="#38BDF8"
                    stroke="#0A0F1C"
                    strokeWidth={1.5}
                  />
                </g>
              )}
            </svg>
          )}

          {chartMode !== "payoff" && greekChartModel && (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              style={{ fontFamily: "'Vazirmatn FD', 'Vazirmatn', sans-serif" }}
              className="w-full h-auto select-none touch-none cursor-crosshair"
              data-testid="payoff-svg-chart"
              onPointerMove={handleSvgPointer}
              onPointerDown={handleSvgPointer}
              onPointerLeave={() => setHoverPrice(null)}
            >
              {greekChartModel.yTicks.map((val, i) => {
                const y = greekChartModel.toY(val);
                const isZero = Math.abs(val) < 1e-6;
                return (
                  <g key={i}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke={isZero ? "#334155" : "#1E293B"}
                      strokeWidth={isZero ? 1.2 : 1}
                    />
                    <text
                      x={padL - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      fill={isZero ? "#CBD5E1" : "#90A1B9"}
                      fontSize="10"
                      direction="ltr"
                    >
                      {formatGreekAxisTick(val, greekChartModel.mode)}
                    </text>
                  </g>
                );
              })}

              {greekChartModel.xTicks.map((p, i) => {
                const x = greekChartModel.toX(p);
                return (
                  <g key={i}>
                    <line
                      x1={x}
                      y1={padT}
                      x2={x}
                      y2={padT + plotH}
                      stroke="#1E293B"
                      strokeWidth={1}
                    />
                    <text
                      x={x}
                      y={svgH - 8}
                      textAnchor={i === greekChartModel.xTicks.length - 1 ? "end" : "middle"}
                      fill="#90A1B9"
                      fontSize="10"
                      direction="ltr"
                    >
                      {formatInt(p)}
                    </text>
                  </g>
                );
              })}

              <path
                d={greekChartModel.areaPath}
                fill={greekChartModel.meta.color}
                fillOpacity={0.14}
              />
              <path
                d={greekChartModel.linePath}
                fill="none"
                stroke={greekChartModel.meta.color}
                strokeWidth={2.2}
              />

              {effectiveSpot >= greekChartModel.minPrice &&
                effectiveSpot <= greekChartModel.maxPrice && (
                  <g>
                    <line
                      x1={greekChartModel.toX(effectiveSpot)}
                      y1={padT}
                      x2={greekChartModel.toX(effectiveSpot)}
                      y2={padT + plotH}
                      stroke="#818CF8"
                      strokeOpacity={0.75}
                      strokeDasharray="3 3"
                    />
                    <text
                      x={greekChartModel.toX(effectiveSpot)}
                      y={padT + 10}
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="9.5"
                    >
                      S={formatInt(effectiveSpot)}
                    </text>
                  </g>
                )}

              {inspectedGreekPoint && (
                <g>
                  <line
                    x1={greekChartModel.toX(inspectedGreekPoint.price)}
                    y1={padT}
                    x2={greekChartModel.toX(inspectedGreekPoint.price)}
                    y2={padT + plotH}
                    stroke="#CBD5E1"
                    strokeOpacity={0.55}
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={greekChartModel.toX(inspectedGreekPoint.price)}
                    cy={greekChartModel.toY(greekChartModel.getVal(inspectedGreekPoint))}
                    r={4.5}
                    fill={greekChartModel.meta.color}
                    stroke="#0A0F1C"
                    strokeWidth={1.5}
                  />
                </g>
              )}
            </svg>
          )}
          </div>
          </div>

          {/* Compact Horizontal Scenario Sliders Card directly below Chart */}
          <div
            data-testid="payoff-scenario-card"
            className="bg-[#080C17] border border-[#1E293B]/85 rounded-lg p-3 space-y-2.5 text-[11px] shrink-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                <span className="font-semibold text-[#F8FAFC] whitespace-nowrap">
                  تنظیم سناریوی قیمتی و زمانی
                </span>
                <span className="text-[10.5px] text-[#90A1B9] t-num">
                  نرخ بدون ریسک: <bdi dir="ltr">{analyticsSettings.riskFreeRatePct}%</bdi> · اندازه قرارداد:{" "}
                  <bdi dir="ltr">1,000</bdi> سهم
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setScenarioSpot(Math.round(effectiveSpot));
                  setDaysElapsed(0);
                  setIvShiftPct(0);
                }}
                className="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 sm:px-1.5 sm:py-0.5 rounded-md sm:rounded bg-[#00D294]/10 sm:bg-transparent border border-[#00D294]/35 sm:border-0 text-[11px] sm:text-[10.5px] text-[#2CE6AE] hover:underline cursor-pointer inline-flex items-center justify-center whitespace-nowrap shrink-0"
              >
                بازنشانی سناریو
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Slider 1: Spot Price */}
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 text-[#90A1B9] mb-1 t-num">
                  <span className="truncate">قیمت پایه</span>
                  <bdi dir="ltr" className="text-[#F8FAFC] font-semibold whitespace-nowrap">
                    {formatInt(scenarioSpot)} (
                    {formatSignedPct(
                      effectiveSpot > 0 ? ((scenarioSpot - effectiveSpot) / effectiveSpot) * 100 : 0,
                      1
                    )}
                    )
                  </bdi>
                </div>
                <input
                  type="range"
                  data-testid="slider-scenario-spot"
                  aria-label="قیمت فرضی دارایی پایه"
                  min={sliderMinSpot}
                  max={sliderMaxSpot}
                  step={sliderStep}
                  value={Math.min(sliderMaxSpot, Math.max(sliderMinSpot, scenarioSpot))}
                  onChange={(e) => setScenarioSpot(Number(e.target.value))}
                  className="w-full accent-[#00D294] cursor-pointer"
                />
              </div>

              {/* Slider 2: Days Elapsed */}
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 text-[#90A1B9] mb-1 t-num">
                  <span className="truncate">روزهای سپری‌شده</span>
                  <span className="text-[#2DD4BF] font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                    <bdi dir="ltr">
                      {daysElapsed} / {maxDte}
                    </bdi>
                    <span>روز</span>
                  </span>
                </div>
                <input
                  type="range"
                  data-testid="slider-days-elapsed"
                  aria-label="روزهای سپری‌شده تا سررسید"
                  min={0}
                  max={maxDte}
                  step={1}
                  value={daysElapsed}
                  onChange={(e) => setDaysElapsed(Number(e.target.value))}
                  className="w-full accent-[#2DD4BF] cursor-pointer"
                />
              </div>

              {/* Slider 3: IV Shift */}
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 text-[#90A1B9] mb-1 t-num">
                  <span className="truncate">
                    تغییر نوسان (<bdi dir="ltr">ΔIV</bdi>)
                  </span>
                  <bdi dir="ltr" className="text-[#F8FAFC] font-semibold whitespace-nowrap">
                    {ivShiftPct > 0 ? `+${ivShiftPct}%` : `${ivShiftPct}%`}
                  </bdi>
                </div>
                <input
                  type="range"
                  data-testid="slider-iv-shift"
                  aria-label="تغییر نوسان ضمنی"
                  min={-30}
                  max={30}
                  step={1}
                  value={ivShiftPct}
                  onChange={(e) => setIvShiftPct(Number(e.target.value))}
                  className="w-full accent-[#F59E0B] cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
