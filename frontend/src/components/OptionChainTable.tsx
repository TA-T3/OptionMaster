import React, { useEffect, useMemo, useState } from "react";
import { OptionChainRow } from "../types";
import { formatCompactCount, formatInt, formatJalaliDate, formatSignedPct } from "../utils/formatters";
import { SearchIcon, XIcon } from "./ui/Icons";
import { TerminalSwitch } from "./ui/TerminalSwitch";

interface OptionChainTableProps {
  chain: OptionChainRow[];
  underlyingPrice?: number;
  selectedOptionInsCode: string | null;
  onSelectOption: (insCode: string, symbol: string) => void;
}

const MONEYNESS_TITLE: Record<"ITM" | "ATM" | "OTM", string> = {
  ITM: "در سود (In The Money)",
  ATM: "در نقطه سربه‌سر (At The Money)",
  OTM: "در زیان (Out of The Money)",
};

const moneynessBadge = (status: "ITM" | "ATM" | "OTM" | null) => {
  if (!status) return null;
  const styles: Record<string, string> = {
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

export const OptionChainTable: React.FC<OptionChainTableProps> = ({
  chain,
  underlyingPrice,
  selectedOptionInsCode,
  onSelectOption,
}) => {
  const [selectedExpiry, setSelectedExpiry] = useState<number | "ALL">("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyActive, setOnlyActive] = useState<boolean>(false);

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

  const filteredChain = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chain.filter((row) => {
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
  }, [chain, selectedExpiry, onlyActive, searchQuery]);

  const spotPrice = underlyingPrice ?? chain[0]?.underlying_price ?? 0;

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
            نمایش {filteredChain.length} از {chain.length} ردیف
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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

      {/* High-Density 14-Column Option Chain Table */}
      <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
        <table className="w-full text-[11px] text-center border-collapse t-num">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#161C27] text-[#8B949E] border-b border-[#232B39] whitespace-nowrap">
              <th className="py-2 px-1.5 font-semibold text-[#26A69A]">اختیار خرید (Call)</th>
              <th className="py-2 px-1 font-medium">وضعیت</th>
              <th className="py-2 px-1 font-medium" title="موقعیت باز">
                م. باز
              </th>
              <th className="py-2 px-1.5 font-medium">حجم</th>
              <th className="py-2 px-1.5 font-medium">آخرین (تغییر)</th>
              <th className="py-2 px-1.5 font-medium">تقاضا / عرضه</th>
              <th className="py-2 px-2 bg-[#1B2230] border-x border-[#232B39] text-[#E6EDF3] font-bold">
                قیمت اعمال
              </th>
              <th className="py-2 px-1.5 bg-[#1B2230] border-l border-[#232B39] text-[#8B949E] font-medium">
                سررسید
              </th>
              <th className="py-2 px-1.5 font-semibold text-[#EF5350]">اختیار فروش (Put)</th>
              <th className="py-2 px-1 font-medium">وضعیت</th>
              <th className="py-2 px-1 font-medium" title="موقعیت باز">
                م. باز
              </th>
              <th className="py-2 px-1.5 font-medium">حجم</th>
              <th className="py-2 px-1.5 font-medium">آخرین (تغییر)</th>
              <th className="py-2 px-1.5 font-medium">تقاضا / عرضه</th>
            </tr>
          </thead>
          <tbody>
            {filteredChain.length === 0 ? (
              <tr>
                <td colSpan={14} className="py-8 text-[#636E7B]">
                  قراردادی با فیلترهای انتخاب‌شده یافت نشد
                </td>
              </tr>
            ) : (
              filteredChain.map((row) => {
                const isCallSelected =
                  row.call_ins_code !== null && row.call_ins_code === selectedOptionInsCode;
                const isPutSelected =
                  row.put_ins_code !== null && row.put_ins_code === selectedOptionInsCode;
                const isAtmRow = row.call_moneyness === "ATM" || row.put_moneyness === "ATM";

                return (
                  <tr
                    key={`${row.end_date}_${row.strike_price}`}
                    className={`border-b border-[#1B222F] hover:bg-[#1A2230] transition-colors whitespace-nowrap ${
                      isAtmRow ? "bg-[#D99B26]/[0.09]" : ""
                    }`}
                  >
                    {/* Call side */}
                    <td className="py-1.5 px-1.5 bg-[#26A69A]/[0.03]">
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
                    <td className="py-1.5 px-1 bg-[#26A69A]/[0.03]">
                      {moneynessBadge(row.call_moneyness)}
                    </td>
                    <td className="py-1.5 px-1 text-[#D99B26] bg-[#26A69A]/[0.03]">
                      {formatCompactCount(row.call_oi ?? 0)}
                    </td>
                    <td className="py-1.5 px-1.5 text-[#E6EDF3] bg-[#26A69A]/[0.03]">
                      {formatInt(row.call_volume)}
                    </td>
                    <td className="py-1.5 px-1.5 bg-[#26A69A]/[0.03]">
                      <div className="text-[#E6EDF3] font-medium">{formatInt(row.call_last)}</div>
                      <div className="text-[10px]">{renderChangePct(row.call_change_pct)}</div>
                    </td>
                    <td className="py-1.5 px-1.5 text-[#8B949E] bg-[#26A69A]/[0.03]" dir="ltr">
                      <span className="text-[#26A69A]">{formatInt(row.call_bid)}</span>
                      <span className="text-[#636E7B] mx-0.5">/</span>
                      <span className="text-[#EF5350]">{formatInt(row.call_ask)}</span>
                    </td>

                    {/* Central Strike & Expiry Spine */}
                    <td
                      className={`py-1.5 px-2 border-x border-[#232B39] font-bold ${
                        isAtmRow ? "bg-[#D99B26]/20 text-[#D99B26]" : "bg-[#141A24] text-[#E6EDF3]"
                      }`}
                    >
                      {formatInt(row.strike_price)}
                    </td>
                    <td className="py-1.5 px-1.5 bg-[#141A24] border-l border-[#232B39] text-[#8B949E]">
                      {formatJalaliDate(row.end_date)}{" "}
                      <span className="text-[#636E7B]">({row.dte}ر)</span>
                    </td>

                    {/* Put side */}
                    <td className="py-1.5 px-1.5 bg-[#EF5350]/[0.03]">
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
                    <td className="py-1.5 px-1 bg-[#EF5350]/[0.03]">
                      {moneynessBadge(row.put_moneyness)}
                    </td>
                    <td className="py-1.5 px-1 text-[#D99B26] bg-[#EF5350]/[0.03]">
                      {formatCompactCount(row.put_oi ?? 0)}
                    </td>
                    <td className="py-1.5 px-1.5 text-[#E6EDF3] bg-[#EF5350]/[0.03]">
                      {formatInt(row.put_volume)}
                    </td>
                    <td className="py-1.5 px-1.5 bg-[#EF5350]/[0.03]">
                      <div className="text-[#E6EDF3] font-medium">{formatInt(row.put_last)}</div>
                      <div className="text-[10px]">{renderChangePct(row.put_change_pct)}</div>
                    </td>
                    <td className="py-1.5 px-1.5 text-[#8B949E] bg-[#EF5350]/[0.03]" dir="ltr">
                      <span className="text-[#26A69A]">{formatInt(row.put_bid)}</span>
                      <span className="text-[#636E7B] mx-0.5">/</span>
                      <span className="text-[#EF5350]">{formatInt(row.put_ask)}</span>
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
