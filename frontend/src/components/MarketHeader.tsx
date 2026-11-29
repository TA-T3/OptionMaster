import React, { useEffect, useRef, useState } from "react";
import { MarketOverview } from "../types";
import { formatSignedPct } from "../utils/formatters";
import { AppRoute, buildAppUrl, isPlainLeftClick, RouteQuery } from "../utils/routerUtils";
import { WatchlistItem } from "../utils/userStorage";
import { AppNavbar } from "./AppNavbar";
import { ClockIcon, RefreshIcon, ShieldCheckIcon, StarIcon, XIcon } from "./ui/Icons";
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
  currentRoute: AppRoute;
  activeQuery: RouteQuery;
  onNavigate: (route: AppRoute, query?: RouteQuery) => void;
  screenerCount?: number;
  watchlist?: WatchlistItem[];
  onRemoveWatch?: (optionSymbol: string) => void;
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
  const pctColor = isUp ? "text-[#00D294]" : isDown ? "text-[#FF667F]" : "text-[#90A1B9]";
  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-[#040710] border border-[#1E293B] rounded-md px-2 py-0.5">
      <span className="text-[10.5px] text-[#90A1B9]">{label}</span>
      <span className="text-[11.5px] font-semibold text-[#F8FAFC] t-num" dir="ltr">
        {value.toLocaleString("en-US", { maximumFractionDigits: 2 })}
      </span>
      <span className={`text-[10.5px] font-medium t-num ${pctColor}`} dir="ltr">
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
  currentRoute,
  activeQuery,
  onNavigate,
  screenerCount,
  watchlist = [],
  onRemoveWatch,
}) => {
  const [clock, setClock] = useState<string>(getLiveTehranClock());
  const [watchOpen, setWatchOpen] = useState(false);
  const watchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = window.setInterval(() => setClock(getLiveTehranClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!watchOpen) return;
    const handlePointer = (e: PointerEvent) => {
      if (watchRef.current && !watchRef.current.contains(e.target as Node)) {
        setWatchOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWatchOpen(false);
    };
    document.addEventListener("pointerdown", handlePointer, true);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer, true);
      document.removeEventListener("keydown", handleKey);
    };
  }, [watchOpen]);

  const isLive = overview?.data_source === "live";
  const isMarketOpen = Boolean(overview?.is_market_open);
  const tse = overview?.tse;
  const ifb = overview?.ifb;
  const homeHref = buildAppUrl("/", activeQuery);

  return (
    <header className="bg-[#0E1422] border-b border-[#1E293B]/85">
      {/* Row 1: Brand + 4-Route Navbar + Live Polling Controls */}
      <div className="max-w-[1680px] mx-auto px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          <a
            href={homeHref}
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onNavigate("/", activeQuery);
              }
            }}
            className="flex items-center gap-2 shrink-0 hover:opacity-90 transition-opacity"
          >
            <span
              className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                isLive ? "bg-[#00D294]" : "bg-[#F59E0B]"
              }`}
              title={isLive ? "متصل به بورس تهران" : "حالت آفلاین"}
            />
            <h1 className="text-[13px] font-bold text-[#F8FAFC] whitespace-nowrap">
              ترمینال اختیار معامله بورس تهران
            </h1>
          </a>

          <AppNavbar
            currentRoute={currentRoute}
            activeQuery={activeQuery}
            onNavigate={onNavigate}
            screenerCount={screenerCount}
            matchRatePct={matchRatePct}
            meetsTarget={meetsTarget}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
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
            className="h-10 md:h-7 px-3 md:px-2.5 bg-[#141C2E] hover:bg-[#1A243B] border border-[#1E293B] hover:border-[#00D294]/40 disabled:opacity-50 text-[#F8FAFC] rounded-md text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294]"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>بروزرسانی</span>
          </button>
        </div>
      </div>

      {/* Row 2: Compact Market Indices + Status + Tehran Clock + Validation Badge */}
      <div className="bg-[#080C17] border-t border-[#1E293B]/80 px-3 py-1">
        <div className="max-w-[1680px] mx-auto flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border whitespace-nowrap ${
                isLive
                  ? "bg-[#00D294]/10 text-[#00D294] border-[#00D294]/30"
                  : "bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/30"
              }`}
            >
              {isLive ? "داده زنده" : "حالت نمونه"}
            </span>

            {tse && (
              <span
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border whitespace-nowrap ${
                  isMarketOpen
                    ? "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/35"
                    : "bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/30"
                }`}
              >
                بازار: {tse.market_state_title || (isMarketOpen ? "باز" : "بسته")}
              </span>
            )}

            {tse && ifb && (
              <>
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
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center gap-1.5 text-[#90A1B9] bg-[#040710] border border-[#1E293B] rounded-md px-2 h-8 md:h-6 t-num whitespace-nowrap"
              title="ساعت فعلی تهران و زمان آخرین همگام‌سازی داده با سرور"
            >
              <ClockIcon className="w-3 h-3 text-[#90A1B9] shrink-0" />
              <span className="text-[10.5px] text-[#90A1B9]">تهران</span>
              <span className="text-[#F8FAFC] font-semibold" dir="ltr">
                {clock}
              </span>
              {lastUpdatedLabel && (
                <>
                  <span className="text-[#1E293B] hidden sm:inline">|</span>
                  <span className="text-[#90A1B9] text-[10.5px] hidden sm:inline">بروزرسانی</span>
                  <span className="text-[#CBD5E1] text-[10.5px] hidden sm:inline" dir="ltr">
                    {lastUpdatedLabel}
                  </span>
                </>
              )}
            </div>

            <div ref={watchRef} className="relative">
              <button
                type="button"
                data-testid="header-watchlist-btn"
                aria-expanded={watchOpen}
                onClick={() => setWatchOpen((v) => !v)}
                className={`min-h-[40px] md:min-h-0 md:h-6 px-2 rounded-md border inline-flex items-center gap-1 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294] ${
                  watchlist.length > 0
                    ? "bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/35 hover:bg-[#F59E0B]/20"
                    : "bg-[#040710] text-[#90A1B9] border-[#1E293B] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
                }`}
                title="واچ‌لیست شخصی قراردادهای نشان‌شده"
              >
                <StarIcon className="w-3 h-3 text-[#F59E0B]" filled={watchlist.length > 0} />
                <span className="t-num">
                  (<bdi dir="ltr">{watchlist.length}</bdi>)
                </span>
              </button>

              {watchOpen && (
                <div
                  data-testid="header-watchlist-popover"
                  className="absolute left-0 top-full mt-1.5 w-[270px] max-w-[calc(100vw-24px)] bg-[#111726] border border-[#283548] rounded-lg shadow-[0_14px_34px_rgba(0,0,0,0.7)] p-2 z-50 text-[11px]"
                >
                  <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#1E293B]">
                    <span className="font-semibold text-[#F8FAFC] flex items-center gap-1.5">
                      <StarIcon className="w-3.5 h-3.5 text-[#F59E0B]" filled />
                      <span>واچ‌لیست شخصی ({watchlist.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setWatchOpen(false)}
                      aria-label="بستن واچ‌لیست"
                      className="p-0.5 text-[#90A1B9] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      <XIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {watchlist.length === 0 ? (
                    <div className="py-4 text-center text-[#64748B] text-[10.5px]">
                      هنوز قراردادی ستاره‌دار نشده است. روی ★ کنار هر نماد کلیک کنید.
                    </div>
                  ) : (
                    <div className="max-h-60 overflow-y-auto space-y-1">
                      {watchlist.map((item) => {
                        const termHref = buildAppUrl("/", {
                          u: item.underlying,
                          o: item.optionSymbol,
                        });
                        const payHref = buildAppUrl("/payoff", {
                          u: item.underlying,
                          o: item.optionSymbol,
                        });
                        return (
                          <div
                            key={item.optionSymbol}
                            className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md bg-[#080C17] border border-[#1E293B]/80"
                          >
                            <a
                              href={termHref}
                              onClick={(e) => {
                                if (isPlainLeftClick(e)) {
                                  e.preventDefault();
                                  setWatchOpen(false);
                                  onNavigate("/", {
                                    u: item.underlying,
                                    o: item.optionSymbol,
                                  });
                                }
                              }}
                              className="min-w-0 flex-1 flex items-center gap-1.5 text-[#00D294] hover:text-[#34F5B5] font-semibold"
                            >
                              <span className="truncate">{item.optionSymbol}</span>
                              {item.underlying && (
                                <span className="text-[10px] text-[#90A1B9] font-normal shrink-0">
                                  ({item.underlying})
                                </span>
                              )}
                            </a>
                            <div className="flex items-center gap-1 shrink-0">
                              <a
                                href={payHref}
                                onClick={(e) => {
                                  if (isPlainLeftClick(e)) {
                                    e.preventDefault();
                                    setWatchOpen(false);
                                    onNavigate("/payoff", {
                                      u: item.underlying,
                                      o: item.optionSymbol,
                                    });
                                  }
                                }}
                                title="باز کردن در شبیه‌ساز سود و زیان"
                                className="px-1.5 py-0.5 rounded bg-[#141C2E] border border-[#1E293B] text-[10px] text-[#CBD5E1] hover:text-[#34F5B5] hover:border-[#00D294]/40"
                              >
                                شبیه‌ساز
                              </a>
                              {onRemoveWatch && (
                                <button
                                  type="button"
                                  aria-label={`حذف ${item.optionSymbol} از واچ‌لیست`}
                                  onClick={() => onRemoveWatch(item.optionSymbol)}
                                  className="p-1 text-[#90A1B9] hover:text-[#FF667F] cursor-pointer"
                                >
                                  <XIcon className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {matchRatePct !== undefined && (
              <a
                href="/validation"
                data-testid="header-validation-badge"
                onClick={(e) => {
                  if (isPlainLeftClick(e)) {
                    e.preventDefault();
                    onNavigate("/validation", {});
                  }
                }}
                className={`h-8 md:h-6 px-2 rounded-md border inline-flex items-center gap-1 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294] ${
                  meetsTarget
                    ? "bg-[#00D294]/10 text-[#00D294] border-[#00D294]/30 hover:bg-[#00D294]/20"
                    : "bg-[#FF667F]/10 text-[#FF667F] border-[#FF667F]/30 hover:bg-[#FF667F]/20"
                }`}
                title="مشاهده جزئیات اعتبارسنجی داده‌ها"
              >
                <ShieldCheckIcon className="w-3 h-3" />
                <span className="t-num">
                  تطبیق <bdi dir="ltr">{matchRatePct}%</bdi>
                </span>
              </a>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
