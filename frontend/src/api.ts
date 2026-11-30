import {
  InstrumentLiveSnapshot,
  MarketOverview,
  MatchedTick,
  OhlcvCandle,
  OptionChainResponse,
  OptionContract,
  QualityReport,
  ScreenerResponse,
  UnderlyingAsset,
} from "./types";

const env = (
  import.meta as unknown as { env?: { VITE_API_BASE_URL?: string; PROD?: boolean } }
).env;
const API_BASE =
  env?.VITE_API_BASE_URL || (env?.PROD ? "/api" : "http://localhost:8000/api");

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    throw new Error(`API error ${res.status} on ${path}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchMarketOverview(signal?: AbortSignal): Promise<MarketOverview> {
  return fetchJson<MarketOverview>("/live/market-overview", { signal });
}

export async function fetchInstrumentLive(
  insCode: string,
  signal?: AbortSignal
): Promise<InstrumentLiveSnapshot> {
  return fetchJson<InstrumentLiveSnapshot>(`/live/instrument/${encodeURIComponent(insCode)}`, {
    signal,
  });
}

export async function triggerLiveRefresh(): Promise<{ status: string; tehran_time: string }> {
  return fetchJson<{ status: string; tehran_time: string }>("/live/refresh", {
    method: "POST",
  });
}

export async function fetchUnderlyings(signal?: AbortSignal): Promise<UnderlyingAsset[]> {
  const data = await fetchJson<{ count: number; underlyings: UnderlyingAsset[] }>("/underlyings", {
    signal,
  });
  return data.underlyings;
}

export async function fetchOptions(params?: {
  ua_ins_code?: string;
  option_type?: string;
  include_expired?: boolean;
  q?: string;
}): Promise<OptionContract[]> {
  const qs = new URLSearchParams();
  if (params?.ua_ins_code) qs.set("ua_ins_code", params.ua_ins_code);
  if (params?.option_type) qs.set("option_type", params.option_type);
  if (params?.include_expired !== undefined)
    qs.set("include_expired", String(params.include_expired));
  if (params?.q) qs.set("q", params.q);
  const query = qs.toString() ? `?${qs.toString()}` : "";
  const data = await fetchJson<{ count: number; options: OptionContract[] }>(`/options${query}`);
  return data.options;
}

export async function fetchOptionChain(
  uaInsCode: string,
  dEven?: number,
  includeExpired = true,
  signal?: AbortSignal
): Promise<OptionChainResponse> {
  const qs = new URLSearchParams({
    ua_ins_code: uaInsCode,
    include_expired: String(includeExpired),
  });
  if (dEven) qs.set("d_even", String(dEven));
  return fetchJson<OptionChainResponse>(`/option-chain?${qs.toString()}`, { signal });
}

export interface CandlesResponse {
  data_source?: string;
  ins_code: string;
  timeframe: string;
  effective_date?: number;
  count: number;
  candles: OhlcvCandle[];
}

export async function fetchCandlesResponse(
  insCode: string,
  timeframe: "1m" | "5m" | "15m" | "1h" | "1d" = "1m",
  dEven?: number,
  signal?: AbortSignal
): Promise<CandlesResponse> {
  const qs = new URLSearchParams({
    ins_code: insCode,
    timeframe,
  });
  if (dEven) qs.set("d_even", String(dEven));
  return fetchJson<CandlesResponse>(`/candles?${qs.toString()}`, { signal });
}

export async function fetchCandles(
  insCode: string,
  timeframe: "1m" | "5m" | "15m" | "1h" | "1d" = "1m",
  dEven?: number
): Promise<OhlcvCandle[]> {
  const data = await fetchCandlesResponse(insCode, timeframe, dEven);
  return data.candles;
}

export interface TicksResponse {
  data_source?: string;
  ins_code: string;
  instrument_type: string;
  effective_date?: number;
  count: number;
  ticks: MatchedTick[];
}

export async function fetchTicksResponse(
  insCode: string,
  dEven?: number,
  limit = 500,
  signal?: AbortSignal
): Promise<TicksResponse> {
  const qs = new URLSearchParams({
    ins_code: insCode,
    limit: String(limit),
  });
  if (dEven) qs.set("d_even", String(dEven));
  return fetchJson<TicksResponse>(`/ticks?${qs.toString()}`, { signal });
}

export async function fetchTicks(
  insCode: string,
  dEven?: number,
  limit = 500
): Promise<MatchedTick[]> {
  const data = await fetchTicksResponse(insCode, dEven, limit);
  return data.ticks;
}

export async function fetchQualityReport(signal?: AbortSignal): Promise<QualityReport> {
  return fetchJson<QualityReport>("/quality-report", { signal });
}

export async function fetchMarketScreener(signal?: AbortSignal): Promise<ScreenerResponse> {
  return fetchJson<ScreenerResponse>("/live/screener", { signal });
}
