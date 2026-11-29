export type AppRoute = "/" | "/pulse" | "/screener" | "/scanner" | "/payoff" | "/validation";

export const VALID_ROUTES: readonly AppRoute[] = [
  "/",
  "/pulse",
  "/screener",
  "/scanner",
  "/payoff",
  "/validation",
];

export interface RouteQuery {
  u?: string;
  o?: string;
}

export interface ParsedLocation {
  route: AppRoute;
  query: RouteQuery;
  isFallback: boolean;
}

export interface ClickEventLike {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Normalize pathname to one of the 6 allowed SPA routes, falling back cleanly to "/".
 */
export function normalizePathname(pathname: string): { route: AppRoute; isFallback: boolean } {
  const raw = (pathname || "/").trim().toLowerCase();
  const stripped = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  const candidate = stripped || "/";

  if (
    candidate === "/" ||
    candidate === "/pulse" ||
    candidate === "/screener" ||
    candidate === "/scanner" ||
    candidate === "/payoff" ||
    candidate === "/validation"
  ) {
    return { route: candidate, isFallback: false };
  }
  return { route: "/", isFallback: true };
}

/**
 * Parse pathname + search query string into normalized route and u/o query parameters.
 */
export function parseAppLocation(pathname: string, search: string): ParsedLocation {
  const { route, isFallback } = normalizePathname(pathname);
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const rawU = params.get("u")?.trim();
  const rawO = params.get("o")?.trim();
  const query: RouteQuery = {};
  if (rawU) query.u = rawU;
  if (rawO) query.o = rawO;
  return { route, query, isFallback };
}

/**
 * Build a clean URL path + encoded query string for <a href> and History API calls.
 */
export function buildAppUrl(route: AppRoute, query?: RouteQuery): string {
  const params = new URLSearchParams();
  const u = query?.u?.trim();
  const o = query?.o?.trim();
  if (u) params.set("u", u);
  if (o) params.set("o", o);
  const qs = params.toString();
  return qs ? `${route}?${qs}` : route;
}

/**
 * Normalize Persian/Arabic characters (ي/ى -> ی, ك -> ک) for resilient URL symbol matching.
 */
export function normalizeSymbolKey(value: string): string {
  return value
    .trim()
    .replace(/[\u064A\u0649]/g, "\u06CC")
    .replace(/\u0643/g, "\u06A9")
    .toLowerCase();
}

export function matchUnderlyingParam<T extends { ins_code: string; symbol: string }>(
  underlyings: T[],
  param?: string
): T | undefined {
  if (!param) return undefined;
  const clean = param.trim();
  if (!clean) return undefined;
  const byCode = underlyings.find((u) => u.ins_code === clean);
  if (byCode) return byCode;
  const norm = normalizeSymbolKey(clean);
  return underlyings.find((u) => normalizeSymbolKey(u.symbol) === norm);
}

export function matchOptionParam<
  T extends {
    call_ins_code: string | null;
    call_symbol: string | null;
    put_ins_code: string | null;
    put_symbol: string | null;
  }
>(chain: T[], param?: string): { insCode: string; symbol: string } | null {
  if (!param) return null;
  const clean = param.trim();
  if (!clean) return null;
  const norm = normalizeSymbolKey(clean);

  for (const row of chain) {
    if (
      row.call_ins_code &&
      row.call_symbol &&
      (row.call_ins_code === clean || normalizeSymbolKey(row.call_symbol) === norm)
    ) {
      return { insCode: row.call_ins_code, symbol: row.call_symbol };
    }
    if (
      row.put_ins_code &&
      row.put_symbol &&
      (row.put_ins_code === clean || normalizeSymbolKey(row.put_symbol) === norm)
    ) {
      return { insCode: row.put_ins_code, symbol: row.put_symbol };
    }
  }
  return null;
}

/**
 * Return true only for an unmodified primary (left) mouse click, preserving
 * native browser Ctrl+Click / Cmd+Click / middle-click open-in-new-tab behavior.
 */
export function isPlainLeftClick(e: ClickEventLike): boolean {
  return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
