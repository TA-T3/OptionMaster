export interface UnderlyingAsset {
  ins_code: string;
  symbol: string;
  full_name: string;
  latest_date: number | null;
  latest_price: number | null;
  closing_price?: number | null;
  price_yesterday?: number | null;
  change?: number | null;
  change_pct?: number | null;
  active_options_count: number;
  expired_options_count: number;
  total_option_volume?: number;
  total_open_interest?: number;
  y_val?: string | null;
  cgr_val_cot?: string | null;
}

export interface OptionContract {
  ins_code: string;
  symbol: string;
  full_name: string;
  instrument_type: "call" | "put";
  ua_ins_code: string | null;
  strike_price: number | null;
  end_date: number | null;
  contract_size: number;
  is_expired: boolean;
  y_val?: string | null;
  cgr_val_cot?: string | null;
}

export interface OptionChainRow {
  ua_ins_code: string;
  d_even: number;
  end_date: number;
  dte: number;
  strike_price: number;
  contract_size: number;
  underlying_price: number;
  underlying_change_pct?: number;
  call_ins_code: string | null;
  call_symbol: string | null;
  call_name?: string | null;
  call_close: number;
  call_last: number;
  call_yesterday?: number;
  call_change_pct?: number;
  call_volume: number;
  call_trades: number;
  call_value?: number;
  call_bid: number;
  call_bid_qty?: number;
  call_ask: number;
  call_ask_qty?: number;
  call_oi?: number;
  call_yesterday_oi?: number;
  call_moneyness: "ITM" | "ATM" | "OTM" | null;
  call_intrinsic?: number;
  call_time_value?: number;
  put_ins_code: string | null;
  put_symbol: string | null;
  put_name?: string | null;
  put_close: number;
  put_last: number;
  put_yesterday?: number;
  put_change_pct?: number;
  put_volume: number;
  put_trades: number;
  put_value?: number;
  put_bid: number;
  put_bid_qty?: number;
  put_ask: number;
  put_ask_qty?: number;
  put_oi?: number;
  put_yesterday_oi?: number;
  put_moneyness: "ITM" | "ATM" | "OTM" | null;
  put_intrinsic?: number;
  put_time_value?: number;
}

export interface OptionChainResponse {
  data_source?: string;
  ua_ins_code: string;
  symbol: string;
  full_name: string;
  d_even: number;
  underlying_price: number;
  available_dates: number[];
  count: number;
  chain: OptionChainRow[];
}

export interface MatchedTick {
  ins_code: string;
  symbol: string;
  ua_ins_code: string | null;
  d_even: number;
  h_even: number;
  n_tran: number;
  ts_tehran: string;
  ts_utc: string;
  ts_epoch: number;
  price: number;
  volume: number;
  underlying_price: number | null;
  underlying_ts_utc: string | null;
  underlying_ts_epoch: number | null;
  underlying_n_tran: number | null;
  moneyness_status: "ITM" | "ATM" | "OTM" | null;
}

export interface OhlcvCandle {
  ins_code: string;
  timeframe: "1m" | "5m" | "15m" | "1h" | "1d";
  d_even: number;
  bucket_epoch: number;
  bucket_ts_tehran: string;
  bucket_ts_utc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  last_price: number;
  close_ffill: number;
  volume: number;
  value: number;
  trade_count: number;
  is_sparse: number;
}

export interface QualityReconciliationRow {
  ins_code: string;
  symbol: string;
  instrument_type: string;
  d_even: number;
  daily_trade_count: number;
  tick_valid_count: number;
  tick_canceled_count: number;
  daily_volume: number;
  tick_valid_volume: number;
  volume_diff: number;
  trade_count_diff: number;
  status: "MATCH" | "MISMATCH" | "MISSING_TICKS";
}

export interface QualityReport {
  total_traded_days: number;
  matched_days: number;
  mismatched_days: number;
  missing_days: number;
  match_rate_pct: number;
  meets_98_pct_target: boolean;
  canceled_trades_count: number;
  rows: QualityReconciliationRow[];
}

export interface MarketOverviewSide {
  index_last_value: number;
  index_change: number;
  index_change_pct: number;
  equal_weighted_last_value: number;
  equal_weighted_change: number;
  equal_weighted_change_pct: number;
  market_state: string;
  market_state_title: string;
  market_value: number;
  trades_count: number;
  trade_volume: number;
  trade_value: number;
  activity_date: number;
  activity_time: number;
}

export interface MarketOverview {
  data_source: string;
  tehran_time: string;
  tehran_date: number;
  fetched_at_tehran: string;
  is_market_open: boolean;
  tse: MarketOverviewSide;
  ifb: MarketOverviewSide;
  error?: string;
}

export interface BestLimitRow {
  number: number;
  bid_count: number;
  bid_vol: number;
  bid_price: number;
  ask_price: number;
  ask_vol: number;
  ask_count: number;
}

export interface ClientTypeInfo {
  buy_i_volume: number;
  buy_n_volume: number;
  buy_i_count: number;
  buy_n_count: number;
  sell_i_volume: number;
  sell_n_volume: number;
  sell_i_count: number;
  sell_n_count: number;
  is_historical_fallback: boolean;
  rec_date: number | null;
}

export interface OptionLiveExtra {
  option_type: "call" | "put";
  ua_ins_code: string;
  ua_symbol: string;
  strike_price: number;
  end_date: number;
  dte: number;
  open_interest: number;
  yesterday_oi: number;
  contract_size: number;
  moneyness: "ITM" | "ATM" | "OTM" | null;
  intrinsic_value: number;
  time_value: number;
}

export interface InstrumentLiveSnapshot {
  data_source: string;
  ins_code: string;
  symbol: string;
  full_name: string;
  sector: string;
  state_code: string;
  state_title: string;
  is_today_active: boolean;
  last_trade_date: number;
  last_heven: number;
  last_price: number;
  last_change: number;
  last_change_pct: number;
  closing_price: number;
  close_change: number;
  close_change_pct: number;
  price_yesterday: number;
  price_first: number;
  price_min: number;
  price_max: number;
  trades_count: number;
  volume: number;
  value: number;
  threshold_min: number;
  threshold_max: number;
  min_week: number;
  max_week: number;
  min_year: number;
  max_year: number;
  avg_volume_month: number;
  base_vol: number;
  total_shares: number;
  contract_size: number;
  best_limits: BestLimitRow[];
  client_type: ClientTypeInfo;
  option_info: OptionLiveExtra | null;
}

export interface ScreenerContract {
  ins_code: string;
  symbol: string;
  option_type: "call" | "put";
  ua_ins_code: string;
  ua_symbol: string;
  ua_price: number;
  ua_change_pct: number;
  strike_price: number;
  end_date: number;
  dte: number;
  contract_size: number;
  last_price: number;
  closing_price: number;
  change_pct: number;
  volume: number;
  trades: number;
  value: number;
  open_interest: number;
  bid: number;
  bid_qty?: number;
  ask: number;
  ask_qty?: number;
  moneyness: "ITM" | "ATM" | "OTM" | null;
}

export interface ScreenerResponse {
  data_source: string;
  underlyings_count: number;
  count: number;
  fetched_at_tehran: string;
  items: ScreenerContract[];
}
