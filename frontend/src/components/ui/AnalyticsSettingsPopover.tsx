import React, { useEffect, useRef, useState } from "react";
import {
  clampRiskFreeRatePct,
  DEFAULT_ANALYTICS_SETTINGS,
  OptionAnalyticsSettings,
  OptionPriceBasis,
} from "../../utils/optionAnalytics";
import { SlidersIcon } from "./Icons";

interface AnalyticsSettingsPopoverProps {
  settings: OptionAnalyticsSettings;
  onChange: (next: OptionAnalyticsSettings) => void;
  histVolatility: number;
  hvIsFallback?: boolean;
}

export const AnalyticsSettingsPopover: React.FC<AnalyticsSettingsPopoverProps> = ({
  settings,
  onChange,
  histVolatility,
  hvIsFallback = false,
}) => {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      // Prefer anchoring left-0 in RTL (expands rightward into container); switch to right-0 if near right edge
      setAlignRight(rect.left + 264 > window.innerWidth - 12 && rect.right >= 264);
    }

    const handleMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const setPriceBasis = (priceBasis: OptionPriceBasis) => {
    onChange({ ...settings, priceBasis });
  };

  const setRiskFreeRatePct = (rawVal: number) => {
    onChange({
      ...settings,
      riskFreeRatePct: clampRiskFreeRatePct(rawVal),
    });
  };

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="analytics-settings-trigger"
        title="تنظیمات مبنای قیمت و نرخ بهره بدون ریسک"
        className={`min-h-[40px] md:min-h-0 md:h-7 px-2.5 border rounded-md text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294] ${
          open
            ? "bg-[#00D294]/10 border-[#00D294]/45 text-[#34F5B5]"
            : "bg-[#080C17] border-[#1E293B] text-[#F8FAFC] hover:border-[#00D294]/45"
        }`}
      >
        <SlidersIcon className="w-3.5 h-3.5 text-[#2CE6AE]" />
        <span>تنظیمات تحلیل</span>
        <span className="inline-flex items-center gap-1 text-[10px] text-[#90A1B9] t-num">
          <span>{settings.priceBasis === "ask" ? "Ask" : "آخرین"}</span>
          <span>·</span>
          <bdi dir="ltr">{settings.riskFreeRatePct}%</bdi>
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="تنظیمات محاسبات تحلیل آپشن"
          data-testid="analytics-settings-popover"
          className={`absolute ${
            alignRight ? "right-0" : "left-0"
          } top-full mt-1.5 z-40 w-64 max-w-[calc(100vw-24px)] bg-[#111726] border border-[#283548] rounded-lg shadow-2xl p-3 space-y-3 text-right`}
        >
          <div className="flex items-center justify-between border-b border-[#1E293B] pb-1.5">
            <span className="text-[11.5px] font-semibold text-[#F8FAFC]">
              تنظیمات محاسبات تحلیلی
            </span>
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_ANALYTICS_SETTINGS })}
              className="text-[10.5px] text-[#2CE6AE] hover:underline cursor-pointer"
            >
              پیش‌فرض
            </button>
          </div>

          {/* 1. Price Basis */}
          <div className="space-y-1.5">
            <div className="text-[11px] text-[#CBD5E1] font-medium">مبنای قیمت محاسبه</div>
            <div className="grid grid-cols-2 gap-1 bg-[#080C17] border border-[#1E293B] rounded-md p-0.5">
              <button
                type="button"
                onClick={() => setPriceBasis("last")}
                data-testid="basis-last-btn"
                className={`min-h-[34px] md:min-h-0 md:h-6 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                  settings.priceBasis === "last"
                    ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                    : "border-transparent text-[#90A1B9] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
                }`}
              >
                آخرین معامله
              </button>
              <button
                type="button"
                onClick={() => setPriceBasis("ask")}
                data-testid="basis-ask-btn"
                className={`min-h-[34px] md:min-h-0 md:h-6 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                  settings.priceBasis === "ask"
                    ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                    : "border-transparent text-[#90A1B9] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
                }`}
              >
                بهترین عرضه (Ask)
              </button>
            </div>
            <p className="text-[10px] text-[#90A1B9]">
              در صورت خالی بودن عرضه، به‌صورت خودکار از آخرین معامله استفاده می‌شود.
            </p>
          </div>

          {/* 2. Risk-Free Rate */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="analytics-rfr-input" className="text-[#CBD5E1] font-medium">
                نرخ بدون ریسک سالانه (r)
              </label>
              <div className="inline-flex items-center gap-1" dir="ltr">
                <input
                  id="analytics-rfr-input"
                  data-testid="rfr-number-input"
                  type="number"
                  min={0}
                  max={60}
                  step={1}
                  value={settings.riskFreeRatePct}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (Number.isFinite(num)) setRiskFreeRatePct(num);
                  }}
                  className="w-14 h-7 px-1.5 bg-[#080C17] border border-[#1E293B] focus:border-[#00D294] rounded-md text-center text-[11.5px] text-[#F8FAFC] t-num focus:outline-none"
                />
                <span className="text-[#90A1B9] text-[11px]">%</span>
              </div>
            </div>
            <input
              type="range"
              aria-label="اسلایدر نرخ بدون ریسک"
              min={0}
              max={60}
              step={1}
              value={settings.riskFreeRatePct}
              onChange={(e) => setRiskFreeRatePct(Number(e.target.value))}
              className="w-full accent-[#00D294] cursor-pointer"
            />
          </div>

          {/* Footer: Historical Volatility context */}
          <div className="pt-1.5 border-t border-[#1E293B] flex items-center justify-between text-[10.5px] text-[#90A1B9]">
            <span>نوسان تاریخی پایه (HV):</span>
            <bdi dir="ltr" className="text-[#F8FAFC] t-num font-medium">
              {(histVolatility * 100).toFixed(1)}%{hvIsFallback ? " (پیش‌فرض)" : ""}
            </bdi>
          </div>
        </div>
      )}
    </div>
  );
};
