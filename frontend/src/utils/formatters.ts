const JALALI_FORMATTER = new Intl.DateTimeFormat("en-US-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "UTC",
});

/**
 * Convert YYYYMMDD integer date (e.g. 20261129) to consistent Jalali date string (e.g. "1405/09/08").
 */
export function formatJalaliDate(dEven: number | null | undefined): string {
  if (!dEven || dEven <= 0) return "—";
  const s = String(Math.trunc(dEven));
  if (s.length !== 8) return s;
  const year = Number(s.slice(0, 4));
  const month = Number(s.slice(4, 6));
  const day = Number(s.slice(6, 8));
  if (!year || !month || !day) return s;

  try {
    const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const parts = JALALI_FORMATTER.formatToParts(dt);
    const yPart = parts.find((p) => p.type === "year")?.value;
    const mPart = parts.find((p) => p.type === "month")?.value;
    const dPart = parts.find((p) => p.type === "day")?.value;
    if (yPart && mPart && dPart) {
      return `${yPart}/${mPart}/${dPart}`;
    }
  } catch {
    // Fallback to slash-separated date if Intl Persian calendar is unavailable
  }
  return `${s.slice(0, 4)}/${s.slice(4, 6)}/${s.slice(6, 8)}`;
}

/**
 * Extract HH:MM:SS from Tehran ISO-8601 timestamp ("2026-11-29T12:29:59+03:30" -> "12:29:59").
 */
export function formatTimeFromIso(iso: string | null | undefined): string {
  if (!iso) return "—";
  const tIdx = iso.indexOf("T");
  if (tIdx !== -1 && iso.length >= tIdx + 9) {
    return iso.slice(tIdx + 1, tIdx + 9);
  }
  return iso;
}

/**
 * Format TSETMC integer time (HMMSS / HHMMSS) to HH:MM:SS.
 */
export function formatHeven(h: number | null | undefined): string {
  if (!h || h <= 0) return "—";
  const s = String(Math.trunc(h)).padStart(6, "0");
  return `${s.slice(0, 2)}:${s.slice(2, 4)}:${s.slice(4, 6)}`;
}

/**
 * Format integer price/volume with thousand separators and no noisy decimals.
 */
export function formatInt(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return Math.round(val).toLocaleString("en-US");
}

/**
 * Format trade value in clear Persian Rial units (میلیارد ریال / میلیون ریال / ریال).
 */
export function formatValueRials(val: number | null | undefined): { num: string; unit: string } {
  if (!val || val <= 0 || Number.isNaN(val)) {
    return { num: "0", unit: "ریال" };
  }
  if (val >= 1e9) {
    return {
      num: (val / 1e9).toLocaleString("en-US", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      unit: "میلیارد ریال",
    };
  }
  if (val >= 1e6) {
    return {
      num: (val / 1e6).toLocaleString("en-US", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      unit: "میلیون ریال",
    };
  }
  return {
    num: Math.round(val).toLocaleString("en-US"),
    unit: "ریال",
  };
}

/**
 * Format large share/contract counts compactly for tight bar labels.
 */
export function formatCompactCount(val: number | null | undefined): string {
  if (!val || val <= 0 || Number.isNaN(val)) return "0";
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(2)}M`;
  if (val >= 1e3) return `${(val / 1e3).toFixed(1)}K`;
  return Math.round(val).toLocaleString("en-US");
}

/**
 * Format signed point delta ("+25", "-10", "0").
 */
export function formatSignedDelta(val: number, maxDecimals = 0): string {
  if (!val || Math.abs(val) < 1e-9) return "0";
  const sign = val > 0 ? "+" : "-";
  const abs = Math.abs(val);
  const formatted =
    maxDecimals > 0
      ? abs.toLocaleString("en-US", {
          minimumFractionDigits: maxDecimals,
          maximumFractionDigits: maxDecimals,
        })
      : Math.round(abs).toLocaleString("en-US");
  return `${sign}${formatted}`;
}

/**
 * Format signed percentage ("+1.90%", "-14.78%", "0.00%").
 */
export function formatSignedPct(pct: number | null | undefined, decimals = 2): string {
  const zeroStr = `${(0).toFixed(decimals)}%`;
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return zeroStr;
  }
  const absFixed = Math.abs(pct).toFixed(decimals);
  if (Number(absFixed) === 0) {
    return zeroStr;
  }
  const sign = pct > 0 ? "+" : "-";
  return `${sign}${absFixed}%`;
}

/**
 * Format a numeric range strictly ordered min <= max ("1,616 – 1,635").
 */
export function formatRange(
  a: number | null | undefined,
  b: number | null | undefined
): string {
  const n1 = a ?? 0;
  const n2 = b ?? 0;
  const lo = Math.min(n1, n2);
  const hi = Math.max(n1, n2);
  return `${formatInt(lo)} – ${formatInt(hi)}`;
}

export const JALALI_MONTHS_SHORT = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

/**
 * Convert a Tehran-shifted epoch (seconds, already offset by +03:30) into Jalali date parts + HH:MM.
 */
export function getJalaliPartsFromShiftedEpoch(shiftedSec: number): {
  year: string;
  monthNum: number;
  month: string;
  day: string;
  hhmm: string;
} {
  const d = new Date(shiftedSec * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const hhmm = `${hh}:${mm}`;

  try {
    const noonUtc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0));
    const parts = JALALI_FORMATTER.formatToParts(noonUtc);
    const year = parts.find((p) => p.type === "year")?.value || String(d.getUTCFullYear());
    const month = parts.find((p) => p.type === "month")?.value || "01";
    const day = parts.find((p) => p.type === "day")?.value || "01";
    const monthNum = Math.min(12, Math.max(1, Number(month) || 1));
    return { year, monthNum, month, day, hhmm };
  } catch {
    const month = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return {
      year: String(d.getUTCFullYear()),
      monthNum: d.getUTCMonth() + 1,
      month,
      day,
      hhmm,
    };
  }
}

/**
 * Format Lightweight Charts X-axis tick labels in Persian Jalali for daily charts
 * and HH:MM for intraday charts.
 */
export function formatJalaliChartTick(
  shiftedSec: number,
  tickMarkType: number,
  isDaily: boolean
): string {
  const { year, monthNum, month, day, hhmm } = getJalaliPartsFromShiftedEpoch(shiftedSec);
  if (!isDaily) {
    return hhmm;
  }
  if (tickMarkType === 0) {
    return year;
  }
  if (tickMarkType === 1) {
    return JALALI_MONTHS_SHORT[monthNum - 1] || month;
  }
  return `${month}/${day}`;
}

/**
 * Format Lightweight Charts crosshair time tooltip in Persian Jalali.
 */
export function formatJalaliCrosshairTime(shiftedSec: number, isDaily: boolean): string {
  const { year, month, day, hhmm } = getJalaliPartsFromShiftedEpoch(shiftedSec);
  if (isDaily) {
    return `${year}/${month}/${day}`;
  }
  return `${year}/${month}/${day} ${hhmm}`;
}
