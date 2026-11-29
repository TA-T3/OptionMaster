import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  AutoscaleInfo,
  createChart,
  ColorType,
  IChartApi,
  ISeriesApi,
  MouseEventParams,
  TickMarkType,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import { OhlcvCandle } from "../types";
import { formatJalaliChartTick, formatJalaliCrosshairTime } from "../utils/formatters";
import { ResetZoomIcon, ZoomInIcon, ZoomOutIcon } from "./ui/Icons";

const TEHRAN_DISPLAY_OFFSET_SEC = 3 * 3600 + 30 * 60; // +03:30

interface OhlcLegendData {
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  change: string;
  changePct: string;
  isBull: boolean;
}

interface OhlcLegendHandle {
  setHovered: (data: OhlcLegendData | null) => void;
}

function formatLegendPrice(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatLegendDelta(delta: number): string {
  const rounded = Math.round(delta);
  const sign = rounded < 0 ? "-" : "+";
  return `${sign}${Math.abs(rounded).toLocaleString("en-US")}`;
}

function formatLegendPct(pct: number): string {
  const safe = Number.isFinite(pct) && Math.abs(pct) >= 0.005 ? pct : 0;
  const sign = safe < 0 ? "-" : "+";
  return `(${sign}${Math.abs(safe).toFixed(2)}%)`;
}

/**
 * Isolated OHLC legend strip so crosshair moves only re-render these 6 spans,
 * never re-rendering the parent chart wrapper or the page.
 */
const OhlcLegendBar = React.memo(
  React.forwardRef<OhlcLegendHandle, { defaultData: OhlcLegendData | null }>(
    ({ defaultData }, ref) => {
      const [hovered, setHovered] = useState<OhlcLegendData | null>(null);

      useImperativeHandle(
        ref,
        () => ({
          setHovered: (next) => setHovered(next),
        }),
        []
      );

      if (!defaultData) return null;
      const data = hovered ?? defaultData;
      const valueColor = data.isBull ? "text-[#00D294]" : "text-[#FF667F]";

      return (
        <div className="mt-1.5 pt-1.5 border-t border-[#1E293B]/70 flex items-center justify-start">
          <div
            dir="ltr"
            data-testid="ohlc-legend"
            className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] leading-tight font-medium t-num max-w-full"
          >
            <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
              <span className="text-[#90A1B9] font-normal">O</span>
              <span className={valueColor}>{data.open}</span>
            </span>
            <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
              <span className="text-[#90A1B9] font-normal">H</span>
              <span className={valueColor}>{data.high}</span>
            </span>
            <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
              <span className="text-[#90A1B9] font-normal">L</span>
              <span className={valueColor}>{data.low}</span>
            </span>
            <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
              <span className="text-[#90A1B9] font-normal">C</span>
              <span className={valueColor}>{data.close}</span>
            </span>
            <span className={`inline-flex items-center gap-1 whitespace-nowrap ${valueColor}`}>
              <span>{data.change}</span>
              <span>{data.changePct}</span>
            </span>
          </div>
        </div>
      );
    }
  )
);
OhlcLegendBar.displayName = "OhlcLegendBar";

interface CandlestickChartProps {
  title: string;
  subtitle?: string;
  candles: OhlcvCandle[];
  resetKey?: string;
  isDaily?: boolean;
  loading?: boolean;
  height?: number;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  title,
  subtitle,
  candles,
  resetKey = "",
  isDaily = false,
  loading = false,
  height = 290,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const ffillSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const fittedKeyRef = useRef<string>("");
  const candleCountRef = useRef<number>(0);
  const isDailyRef = useRef<boolean>(isDaily);
  isDailyRef.current = isDaily;

  const { sorted, legendMap, latestLegend, idleMinutesCount } = useMemo(() => {
    const deduped = new Map<number, OhlcvCandle>();
    let idleCount = 0;
    for (const c of candles) {
      if (c.is_sparse === 1) idleCount += 1;
      if (c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0 && c.bucket_epoch > 0) {
        deduped.set(c.bucket_epoch, c);
      }
    }

    const ordered = Array.from(deduped.values()).sort(
      (a, b) => a.bucket_epoch - b.bucket_epoch
    );
    const map = new Map<number, OhlcLegendData>();
    let latest: OhlcLegendData | null = null;

    for (let i = 0; i < ordered.length; i += 1) {
      const c = ordered[i];
      const shiftedTime = c.bucket_epoch + TEHRAN_DISPLAY_OFFSET_SEC;
      const refClose = i > 0 ? ordered[i - 1].close : c.open;
      const delta = c.close - refClose;
      const deltaPct = refClose > 0 ? (delta / refClose) * 100 : 0;
      const entry: OhlcLegendData = {
        time: shiftedTime,
        open: formatLegendPrice(c.open),
        high: formatLegendPrice(c.high),
        low: formatLegendPrice(c.low),
        close: formatLegendPrice(c.close),
        change: formatLegendDelta(delta),
        changePct: formatLegendPct(deltaPct),
        isBull: c.close >= c.open,
      };
      map.set(shiftedTime, entry);
      latest = entry;
    }

    return {
      sorted: ordered,
      legendMap: map,
      latestLegend: latest,
      idleMinutesCount: idleCount,
    };
  }, [candles]);

  const legendRef = useRef<OhlcLegendHandle | null>(null);
  const legendMapRef = useRef<Map<number, OhlcLegendData>>(legendMap);
  legendMapRef.current = legendMap;
  const hoveredTimeRef = useRef<number | null>(null);
  const prevResetKeyRef = useRef<string>(resetKey);

  // Initialize chart instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let disposed = false;

    const chart = createChart(el, {
      width: el.clientWidth || 640,
      height,
      layout: {
        background: { type: ColorType.Solid, color: "#0E1422" },
        textColor: "#90A1B9",
        fontFamily: "'Vazirmatn FD', 'Vazirmatn', Tahoma, sans-serif",
      },
      localization: {
        priceFormatter: (price: number) => {
          if (!Number.isFinite(price) || price < 0) return "";
          return Math.round(price).toLocaleString("en-US");
        },
        timeFormatter: (time: Time) =>
          formatJalaliCrosshairTime(Number(time), isDailyRef.current),
      },
      grid: {
        vertLines: { color: "rgba(30, 41, 59, 0.5)" },
        horzLines: { color: "rgba(30, 41, 59, 0.5)" },
      },
      crosshair: {
        vertLine: { color: "#475569", labelBackgroundColor: "#1E293B" },
        horzLine: { color: "#475569", labelBackgroundColor: "#1E293B" },
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: "#1E293B",
        rightOffset: 3,
        barSpacing: 6,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
          formatJalaliChartTick(Number(time), tickMarkType, isDailyRef.current),
      },
      rightPriceScale: {
        borderColor: "#1E293B",
        scaleMargins: {
          top: 0.16,
          bottom: 0.28,
        },
      },
      // Prevent page scroll-wheel trap over the chart canvas
      handleScale: {
        mouseWheel: false,
        pinch: true,
        axisPressedMouseMove: true,
      },
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
    });

    const clampMinZero = (original: () => AutoscaleInfo | null): AutoscaleInfo | null => {
      const res = original();
      if (res && res.priceRange) {
        return {
          ...res,
          priceRange: {
            minValue: Math.max(0, res.priceRange.minValue),
            maxValue: res.priceRange.maxValue,
          },
        };
      }
      return res;
    };

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#00D294",
      downColor: "#FF667F",
      borderVisible: false,
      borderUpColor: "#00D294",
      borderDownColor: "#FF667F",
      wickUpColor: "#00D294",
      wickDownColor: "#FF667F",
      priceFormat: {
        type: "price",
        precision: 0,
        minMove: 1,
      },
      autoscaleInfoProvider: clampMinZero,
    });

    const ffillSeries = chart.addLineSeries({
      color: "#2291F8",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: {
        type: "price",
        precision: 0,
        minMove: 1,
      },
      autoscaleInfoProvider: clampMinZero,
    });

    const volumeSeries = chart.addHistogramSeries({
      color: "#2291F8",
      priceFormat: { type: "volume" },
      priceScaleId: "",
      priceLineVisible: false,
      lastValueVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    ffillSeriesRef.current = ffillSeries;
    volumeSeriesRef.current = volumeSeries;

    // Re-apply fontFamily after webfont settles so Canvas2D axes render Vazirmatn FD glyphs
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!disposed && chartRef.current) {
          chartRef.current.applyOptions({
            layout: { fontFamily: "'Vazirmatn FD', 'Vazirmatn', Tahoma, sans-serif" },
          });
        }
      });
    }

    const handleCrosshairMove = (param: MouseEventParams<Time>) => {
      const elNow = containerRef.current;
      const outside =
        !param.time ||
        !param.point ||
        param.point.x < 0 ||
        param.point.y < 0 ||
        (elNow ? param.point.x > elNow.clientWidth || param.point.y > elNow.clientHeight : false);

      if (outside) {
        if (hoveredTimeRef.current !== null) {
          hoveredTimeRef.current = null;
          legendRef.current?.setHovered(null);
        }
        return;
      }

      const t = Number(param.time);
      if (t === hoveredTimeRef.current) return;

      const item = legendMapRef.current.get(t) ?? null;
      hoveredTimeRef.current = item ? t : null;
      legendRef.current?.setHovered(item);
    };

    chart.subscribeCrosshairMove(handleCrosshairMove);

    const handleResize = () => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      disposed = true;
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      window.removeEventListener("resize", handleResize);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      ffillSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [height]);

  // Re-apply Jalali formatters cleanly when toggling daily vs intraday
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      localization: {
        timeFormatter: (time: Time) => formatJalaliCrosshairTime(Number(time), isDaily),
      },
      timeScale: {
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
          formatJalaliChartTick(Number(time), tickMarkType, isDaily),
      },
    });
  }, [isDaily]);

  // Update series data smoothly on live polls without resetting user zoom
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const ffillSeries = ffillSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!chart || !candleSeries || !ffillSeries || !volumeSeries) return;

    candleSeries.setData(
      sorted.map((c) => ({
        time: (c.bucket_epoch + TEHRAN_DISPLAY_OFFSET_SEC) as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    ffillSeries.setData(
      sorted.map((c) => ({
        time: (c.bucket_epoch + TEHRAN_DISPLAY_OFFSET_SEC) as UTCTimestamp,
        value: c.close_ffill > 0 ? c.close_ffill : c.close,
      }))
    );

    volumeSeries.setData(
      sorted.map((c) => ({
        time: (c.bucket_epoch + TEHRAN_DISPLAY_OFFSET_SEC) as UTCTimestamp,
        value: c.volume,
        color: c.is_sparse
          ? "rgba(30, 41, 59, 0.55)"
          : c.close >= c.open
          ? "rgba(0, 210, 148, 0.30)"
          : "rgba(255, 102, 127, 0.30)",
      }))
    );

    candleCountRef.current = sorted.length;
    if (sorted.length > 0) {
      const first = sorted[0];
      const fitSignature = `${first.ins_code}_${first.timeframe}_${first.d_even}_${first.bucket_epoch}`;
      if (fittedKeyRef.current !== fitSignature) {
        const pad = Math.max(1, Math.round(sorted.length * 0.03));
        chart.timeScale().setVisibleLogicalRange({
          from: -pad,
          to: sorted.length - 1 + pad,
        });
        fittedKeyRef.current = fitSignature;
      }
    }

    if (prevResetKeyRef.current !== resetKey || sorted.length === 0) {
      prevResetKeyRef.current = resetKey;
      hoveredTimeRef.current = null;
      legendRef.current?.setHovered(null);
    } else if (hoveredTimeRef.current !== null) {
      const refreshed = legendMap.get(hoveredTimeRef.current) ?? null;
      if (!refreshed) hoveredTimeRef.current = null;
      legendRef.current?.setHovered(refreshed);
    }
  }, [sorted, legendMap, resetKey]);

  const handleZoom = useCallback((factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const center = (range.from + range.to) / 2;
    const nextSpan = Math.max(6, span * factor);
    ts.setVisibleLogicalRange({
      from: center - nextSpan / 2,
      to: center + nextSpan / 2,
    });
  }, []);

  const handleResetZoom = useCallback(() => {
    const chart = chartRef.current;
    const len = candleCountRef.current;
    if (!chart) return;
    if (len > 0) {
      const pad = Math.max(1, Math.round(len * 0.03));
      chart.timeScale().setVisibleLogicalRange({ from: -pad, to: len - 1 + pad });
    } else {
      chart.timeScale().fitContent();
    }
  }, []);

  return (
    <div className="bg-[#0E1422] border border-[#1E293B]/85 rounded-lg overflow-hidden">
      <div className="px-3 py-2 border-b border-[#1E293B]/85 bg-[#141C2E]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[12.5px] font-semibold text-[#F8FAFC] truncate">{title}</h3>
            {subtitle && (
              <p className="text-[11px] text-[#90A1B9] mt-0.5 truncate t-num">{subtitle}</p>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-[11px] text-[#90A1B9] t-num whitespace-nowrap">
              <span>کندل: </span>
              <span className="text-[#F8FAFC] font-medium">{candles.length}</span>
              {idleMinutesCount > 0 && (
                <span className="text-[#90A1B9] mr-2">
                  (بدون معامله: <span className="text-[#F59E0B]">{idleMinutesCount}</span>)
                </span>
              )}
            </div>

            <div className="inline-flex items-center bg-[#080C17] border border-[#1E293B] rounded-md p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => handleZoom(0.75)}
                aria-label="بزرگنمایی نمودار"
                title="بزرگنمایی"
                className="p-2.5 md:p-1 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center rounded-md text-[#90A1B9] hover:text-[#F8FAFC] hover:bg-[#141C2E] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2291F8]"
              >
                <ZoomInIcon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoom(1.33)}
                aria-label="کوچکنمایی نمودار"
                title="کوچکنمایی"
                className="p-2.5 md:p-1 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center rounded-md text-[#90A1B9] hover:text-[#F8FAFC] hover:bg-[#141C2E] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2291F8]"
              >
                <ZoomOutIcon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                aria-label="بازنشانی زوم نمودار"
                title="نمایش کل بازه"
                className="p-2.5 md:p-1 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center rounded-md text-[#90A1B9] hover:text-[#F8FAFC] hover:bg-[#141C2E] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#2291F8]"
              >
                <ResetZoomIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <OhlcLegendBar ref={legendRef} defaultData={latestLegend} />
      </div>

      <div className="relative w-full overflow-hidden bg-[#0E1422]">
        <div ref={containerRef} className="w-full" />
        {!loading && candles.length === 0 && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0E1422]/85 px-4">
            <span className="text-[12px] text-[#F8FAFC] bg-[#111726] border border-[#283548] px-3 py-1.5 rounded-md">
              معامله‌ای برای رسم نمودار در این بازه ثبت نشده است
            </span>
          </div>
        )}
        {loading && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-20 flex items-center justify-center bg-[#0E1422]/70 backdrop-blur-[1px]"
          >
            <div className="inline-flex items-center gap-2 text-[11.5px] text-[#F8FAFC] bg-[#111726] border border-[#283548] px-3 py-1.5 rounded-md shadow-lg">
              <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#2291F8] border-t-transparent animate-spin" />
              <span>در حال بارگذاری نمودار...</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
