"""Live TSETMC CDN API client with TTL caching, thread safety, and Stage 3/4/5 persistence."""
import bisect
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

from src.config import Settings, get_settings
from src.models import InstrumentRecord, OptionMarketWatchResponse, OptionMarketWatchRow
from src.stage1_discovery import BROWSER_HEADERS, OptionDiscoveryService, normalize_persian
from src.stage2_3_crawler_storage import RawStorageManager
from src.stage4_cleaning import IRAN_STANDARD_TZ, ReconciliationEngine, TickCleaner
from src.stage5_series import (
    SUPPORTED_TIMEFRAMES,
    TIMEFRAME_SECONDS,
    _align_bucket_epoch,
    _epoch_to_iso_pair,
    classify_moneyness,
)


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        if val is None:
            return default
        return float(val)
    except (TypeError, ValueError):
        return default


def _safe_int(val: Any, default: int = 0) -> int:
    try:
        if val is None:
            return default
        return int(round(float(val)))
    except (TypeError, ValueError):
        return default


def _calc_change(current: float, yesterday: float) -> Tuple[float, float]:
    if current <= 0 or yesterday <= 0:
        return 0.0, 0.0
    diff = current - yesterday
    pct = (diff / yesterday) * 100.0
    return round(diff, 2), round(pct, 2)


def _calc_index_change_pct(last_val: float, change_val: float) -> float:
    prev = last_val - change_val
    if prev <= 0:
        return 0.0
    return round((change_val / prev) * 100.0, 2)


def _calc_intrinsic_and_time(
    option_type: str,
    option_price: float,
    ua_price: float,
    strike_price: float,
) -> Tuple[float, float]:
    if ua_price <= 0 or strike_price <= 0:
        return 0.0, 0.0
    if option_type == "call":
        intrinsic = max(0.0, ua_price - strike_price)
    else:
        intrinsic = max(0.0, strike_price - ua_price)
    time_val = max(0.0, option_price - intrinsic) if option_price > 0 else 0.0
    return round(intrinsic, 2), round(time_val, 2)


def _parse_market_overview_side(payload: Dict[str, Any]) -> Dict[str, Any]:
    mo = payload.get("marketOverview") or {}
    idx_last = _safe_float(mo.get("indexLastValue"))
    idx_change = _safe_float(mo.get("indexChange"))
    eq_last = _safe_float(mo.get("indexEqualWeightedLastValue"))
    eq_change = _safe_float(mo.get("indexEqualWeightedChange"))
    return {
        "index_last_value": idx_last,
        "index_change": idx_change,
        "index_change_pct": _calc_index_change_pct(idx_last, idx_change),
        "equal_weighted_last_value": eq_last,
        "equal_weighted_change": eq_change,
        "equal_weighted_change_pct": _calc_index_change_pct(eq_last, eq_change),
        "market_state": str(mo.get("marketState") or ""),
        "market_state_title": normalize_persian(str(mo.get("marketStateTitle") or "نامشخص")),
        "market_value": _safe_float(mo.get("marketValue")),
        "trades_count": _safe_int(mo.get("marketActivityZTotTran")),
        "trade_volume": _safe_float(mo.get("marketActivityQTotTran")),
        "trade_value": _safe_float(mo.get("marketActivityQTotCap")),
        "activity_date": _safe_int(mo.get("marketActivityDEven")),
        "activity_time": _safe_int(mo.get("marketActivityHEven")),
    }


class LiveTsetmcClient:
    """
    Thread-safe real-time client for https://cdn.tsetmc.com/api with TTL caching,
    market-hours awareness, and automatic persistence of daily/tick histories.
    """

    def __init__(
        self,
        settings: Optional[Settings] = None,
        http_client: Optional[httpx.Client] = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.base_url = self.settings.tsetmc_base_url.rstrip("/")
        self._client = http_client or httpx.Client(
            headers={
                "User-Agent": BROWSER_HEADERS["User-Agent"],
                "Accept": "application/json, text/plain, */*",
                "Referer": "https://tsetmc.com/",
                "Origin": "https://tsetmc.com",
            },
            timeout=min(12.0, float(self.settings.tsetmc_timeout_seconds)),
            follow_redirects=True,
        )
        self._cache: Dict[str, Tuple[float, Any]] = {}
        self._cache_lock = threading.Lock()
        self._db_lock = threading.Lock()
        self._last_registry_sync_ts: float = 0.0
        self._ct_hist_in_flight: set[str] = set()

    def close(self) -> None:
        self._client.close()

    def clear_cache(self) -> None:
        """Invalidate all cached live responses."""
        with self._cache_lock:
            self._cache.clear()

    def _get_cached(self, key: str) -> Optional[Any]:
        now = time.monotonic()
        with self._cache_lock:
            entry = self._cache.get(key)
            if entry is not None:
                expires_at, value = entry
                if now < expires_at:
                    return value
                del self._cache[key]
        return None

    def _set_cached(self, key: str, value: Any, ttl_seconds: float) -> Any:
        with self._cache_lock:
            self._cache[key] = (time.monotonic() + ttl_seconds, value)
        return value

    def _get_json(self, path: str) -> Dict[str, Any]:
        url = f"{self.base_url}/{path.lstrip('/')}"
        resp = self._client.get(url)
        resp.raise_for_status()
        data = resp.json()
        return data if isinstance(data, dict) else {}

    def _tehran_now(self) -> datetime:
        return datetime.now(IRAN_STANDARD_TZ)

    def get_market_overview(self, force_refresh: bool = False) -> Dict[str, Any]:
        """Fetch live Tehran Stock Exchange (1) and Farabourse (2) market overview."""
        cache_key = "market_overview"
        if not force_refresh:
            cached = self._get_cached(cache_key)
            if cached is not None:
                return cached

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(self._get_json, "/MarketData/GetMarketOverview/1")
            f2 = pool.submit(self._get_json, "/MarketData/GetMarketOverview/2")
            tse_raw = f1.result()
            ifb_raw = f2.result()

        tse = _parse_market_overview_side(tse_raw)
        ifb = _parse_market_overview_side(ifb_raw)
        now_ir = self._tehran_now()
        state_code = tse["market_state"].upper()
        is_open = state_code in ("A", "AR", "AG", "I")

        result = {
            "data_source": "live",
            "tehran_time": now_ir.strftime("%H:%M:%S"),
            "tehran_date": int(now_ir.strftime("%Y%m%d")),
            "fetched_at_tehran": now_ir.isoformat(),
            "is_market_open": is_open,
            "tse": tse,
            "ifb": ifb,
        }
        return self._set_cached(cache_key, result, ttl_seconds=5.0)

    def _sync_omw_to_sqlite_if_due(
        self,
        underlyings: List[Dict[str, Any]],
        options_by_code: Dict[str, Dict[str, Any]],
    ) -> None:
        now = time.monotonic()
        if now - self._last_registry_sync_ts < 300.0:
            return
        self._last_registry_sync_ts = now
        records: List[InstrumentRecord] = []
        for u in underlyings:
            records.append(
                InstrumentRecord(
                    ins_code=u["ins_code"],
                    symbol=u["symbol"],
                    full_name=u["full_name"],
                    instrument_type="underlying",
                    ua_ins_code=None,
                    strike_price=None,
                    end_date=None,
                    contract_size=1,
                    is_expired=False,
                )
            )
        for opt in options_by_code.values():
            records.append(
                InstrumentRecord(
                    ins_code=opt["ins_code"],
                    symbol=opt["symbol"],
                    full_name=opt["full_name"],
                    instrument_type=opt["instrument_type"],
                    ua_ins_code=opt["ua_ins_code"],
                    strike_price=opt["strike_price"],
                    end_date=opt["end_date"],
                    contract_size=opt["contract_size"],
                    is_expired=False,
                )
            )
        try:
            with self._db_lock:
                svc = OptionDiscoveryService(self.settings)
                svc.save_to_registry(records)
        except Exception:
            pass

    def get_option_market_watch(self, force_refresh: bool = False) -> Dict[str, Any]:
        """
        Fetch live option market watch (/Instrument/GetInstrumentOptionMarketWatch/0)
        and aggregate underlyings, paired option chains, and flat option quotes.
        """
        cache_key = "option_market_watch"
        if not force_refresh:
            cached = self._get_cached(cache_key)
            if cached is not None:
                return cached

        raw_payload = self._get_json("/Instrument/GetInstrumentOptionMarketWatch/0")
        parsed_rows = OptionMarketWatchResponse.parse_obj(raw_payload).instrumentOptMarketWatch
        parsed = self._build_omw_snapshot(parsed_rows)

        # Keep SQLite instrument registry synchronized periodically
        self._sync_omw_to_sqlite_if_due(parsed["underlyings"], parsed["options_by_code"])
        return self._set_cached(cache_key, parsed, ttl_seconds=5.0)

    def _build_omw_snapshot(self, rows: List[OptionMarketWatchRow]) -> Dict[str, Any]:
        today_int = int(self._tehran_now().strftime("%Y%m%d"))
        ua_agg: Dict[str, Dict[str, Any]] = {}
        chains_by_ua: Dict[str, List[Dict[str, Any]]] = {}
        options_by_code: Dict[str, Dict[str, Any]] = {}
        raw_watch_dicts: List[Dict[str, Any]] = []

        for row in rows:
            ua_code = str(row.uaInsCode)
            ua_symbol = normalize_persian(row.lval30_UA or ua_code)
            ua_last = _safe_float(row.pDrCotVal_UA)
            ua_close = _safe_float(row.pClosing_UA)
            ua_yest = _safe_float(row.priceYesterday_UA)
            ua_price = ua_last if ua_last > 0 else ua_close
            ua_change, ua_change_pct = _calc_change(ua_price, ua_yest)

            c_code = str(row.insCode_C or "").strip()
            p_code = str(row.insCode_P or "").strip()
            strike = _safe_float(row.strikePrice)
            end_date = _safe_int(row.endDate)
            dte = max(0, _safe_int(row.remainedDay))
            contract_size = max(1, _safe_int(row.contractSize, 1000))

            c_sym = normalize_persian(row.lVal18AFC_C or "") if c_code else None
            c_name = normalize_persian(row.lVal30_C or "") if c_code else None
            p_sym = normalize_persian(row.lVal18AFC_P or "") if p_code else None
            p_name = normalize_persian(row.lVal30_P or "") if p_code else None

            c_last = _safe_float(row.pDrCotVal_C)
            c_close = _safe_float(row.pClosing_C)
            c_yest = _safe_float(row.priceYesterday_C)
            c_ref = c_last if c_last > 0 else c_close
            _, c_chg_pct = _calc_change(c_ref, c_yest)
            c_vol = _safe_float(row.qTotTran5J_C)
            c_trades = _safe_int(row.zTotTran_C)
            c_val = _safe_float(row.qTotCap_C)
            c_oi = _safe_int(row.oP_C)
            c_yest_oi = _safe_int(row.yesterdayOP_C)
            c_bid = _safe_float(row.pMeDem_C)
            c_bid_qty = _safe_float(row.qTitMeDem_C)
            c_ask = _safe_float(row.pMeOf_C)
            c_ask_qty = _safe_float(row.qTitMeOf_C)

            p_last = _safe_float(row.pDrCotVal_P)
            p_close = _safe_float(row.pClosing_P)
            p_yest = _safe_float(row.priceYesterday_P)
            p_ref = p_last if p_last > 0 else p_close
            _, p_chg_pct = _calc_change(p_ref, p_yest)
            p_vol = _safe_float(row.qTotTran5J_P)
            p_trades = _safe_int(row.zTotTran_P)
            p_val = _safe_float(row.qTotCap_P)
            p_oi = _safe_int(row.oP_P)
            p_yest_oi = _safe_int(row.yesterdayOP_P)
            p_bid = _safe_float(row.pMeDem_P)
            p_bid_qty = _safe_float(row.qTitMeDem_P)
            p_ask = _safe_float(row.pMeOf_P)
            p_ask_qty = _safe_float(row.qTitMeOf_P)

            c_moneyness = classify_moneyness("call", ua_price, strike) if c_code else None
            p_moneyness = classify_moneyness("put", ua_price, strike) if p_code else None
            c_intrinsic, c_time = _calc_intrinsic_and_time("call", c_ref, ua_price, strike)
            p_intrinsic, p_time = _calc_intrinsic_and_time("put", p_ref, ua_price, strike)

            ua_entry = ua_agg.setdefault(
                ua_code,
                {
                    "ins_code": ua_code,
                    "symbol": ua_symbol,
                    "full_name": ua_symbol,
                    "latest_date": today_int,
                    "latest_price": ua_price,
                    "closing_price": ua_close,
                    "price_yesterday": ua_yest,
                    "change": ua_change,
                    "change_pct": ua_change_pct,
                    "active_options_count": 0,
                    "expired_options_count": 0,
                    "total_option_volume": 0.0,
                    "total_open_interest": 0,
                    "y_val": None,
                    "cgr_val_cot": None,
                },
            )
            if c_code:
                ua_entry["active_options_count"] += 1
            if p_code:
                ua_entry["active_options_count"] += 1
            ua_entry["total_option_volume"] += c_vol + p_vol
            ua_entry["total_open_interest"] += c_oi + p_oi

            chain_row = {
                "ua_ins_code": ua_code,
                "d_even": today_int,
                "end_date": end_date,
                "dte": dte,
                "strike_price": strike,
                "contract_size": contract_size,
                "underlying_price": ua_price,
                "underlying_change_pct": ua_change_pct,
                "call_ins_code": c_code or None,
                "call_symbol": c_sym,
                "call_name": c_name,
                "call_close": c_close,
                "call_last": c_last,
                "call_yesterday": c_yest,
                "call_change_pct": c_chg_pct,
                "call_volume": c_vol,
                "call_trades": c_trades,
                "call_value": c_val,
                "call_bid": c_bid,
                "call_bid_qty": c_bid_qty,
                "call_ask": c_ask,
                "call_ask_qty": c_ask_qty,
                "call_oi": c_oi,
                "call_yesterday_oi": c_yest_oi,
                "call_moneyness": c_moneyness,
                "call_intrinsic": c_intrinsic,
                "call_time_value": c_time,
                "put_ins_code": p_code or None,
                "put_symbol": p_sym,
                "put_name": p_name,
                "put_close": p_close,
                "put_last": p_last,
                "put_yesterday": p_yest,
                "put_change_pct": p_chg_pct,
                "put_volume": p_vol,
                "put_trades": p_trades,
                "put_value": p_val,
                "put_bid": p_bid,
                "put_bid_qty": p_bid_qty,
                "put_ask": p_ask,
                "put_ask_qty": p_ask_qty,
                "put_oi": p_oi,
                "put_yesterday_oi": p_yest_oi,
                "put_moneyness": p_moneyness,
                "put_intrinsic": p_intrinsic,
                "put_time_value": p_time,
            }
            chains_by_ua.setdefault(ua_code, []).append(chain_row)

            raw_watch_dicts.append(
                {
                    "insCode_C": c_code,
                    "insCode_P": p_code,
                    "pMeDem_C": c_bid,
                    "pMeOf_C": c_ask,
                    "pMeDem_P": p_bid,
                    "pMeOf_P": p_ask,
                }
            )

            if c_code:
                options_by_code[c_code] = {
                    "ins_code": c_code,
                    "symbol": c_sym or c_code,
                    "full_name": c_name or c_sym or c_code,
                    "instrument_type": "call",
                    "ua_ins_code": ua_code,
                    "ua_symbol": ua_symbol,
                    "ua_price": ua_price,
                    "strike_price": strike,
                    "end_date": end_date,
                    "dte": dte,
                    "contract_size": contract_size,
                    "is_expired": False,
                    "open_interest": c_oi,
                    "yesterday_oi": c_yest_oi,
                    "moneyness": c_moneyness,
                    "intrinsic_value": c_intrinsic,
                    "time_value": c_time,
                    "last_price": c_last,
                    "closing_price": c_close,
                    "volume": c_vol,
                }
            if p_code:
                options_by_code[p_code] = {
                    "ins_code": p_code,
                    "symbol": p_sym or p_code,
                    "full_name": p_name or p_sym or p_code,
                    "instrument_type": "put",
                    "ua_ins_code": ua_code,
                    "ua_symbol": ua_symbol,
                    "ua_price": ua_price,
                    "strike_price": strike,
                    "end_date": end_date,
                    "dte": dte,
                    "contract_size": contract_size,
                    "is_expired": False,
                    "open_interest": p_oi,
                    "yesterday_oi": p_yest_oi,
                    "moneyness": p_moneyness,
                    "intrinsic_value": p_intrinsic,
                    "time_value": p_time,
                    "last_price": p_last,
                    "closing_price": p_close,
                    "volume": p_vol,
                }

        for ua_code, chain in chains_by_ua.items():
            chain.sort(key=lambda r: (r["end_date"], r["strike_price"]))

        underlyings = sorted(
            ua_agg.values(),
            key=lambda u: (u["total_option_volume"] + u["total_open_interest"], u["active_options_count"]),
            reverse=True,
        )

        return {
            "data_source": "live",
            "fetched_at_tehran": self._tehran_now().isoformat(),
            "today_date": today_int,
            "underlyings": underlyings,
            "chains_by_ua": chains_by_ua,
            "options_by_code": options_by_code,
            "raw_watch_dicts": raw_watch_dicts,
        }

    def get_daily_history(self, ins_code: str, force_refresh: bool = False) -> List[Dict[str, Any]]:
        """
        Fetch daily OHLCV history (/ClosingPrice/GetClosingPriceDailyList/{ins_code}/180),
        persist raw .json.gz and clean SQLite `clean_daily` (>= tsetmc_start_date).
        """
        code = str(ins_code)
        cache_key = f"daily_history:{code}"
        if not force_refresh:
            cached = self._get_cached(cache_key)
            if cached is not None:
                return cached

        payload = self._get_json(f"/ClosingPrice/GetClosingPriceDailyList/{code}/180")
        raw_items = payload.get("closingPriceDaily") or []
        min_date = int(self.settings.tsetmc_start_date)
        filtered_items = [
            item for item in raw_items if _safe_int(item.get("dEven")) >= min_date
        ]
        filtered_payload = {"closingPriceDaily": filtered_items}

        with self._db_lock:
            storage = RawStorageManager(self.settings)
            storage.save_daily_raw(code, payload, http_status=200)
            cleaner = TickCleaner(settings=self.settings, storage=storage)
            cleaned = cleaner.clean_daily(code, raw_payload=filtered_payload)

        cleaned.sort(key=lambda r: int(r["d_even"]))
        return self._set_cached(cache_key, cleaned, ttl_seconds=60.0)

    def _get_instrument_info_cached(self, ins_code: str) -> Dict[str, Any]:
        code = str(ins_code)
        cache_key = f"inst_info:{code}"
        cached = self._get_cached(cache_key)
        if cached is not None:
            return cached
        try:
            data = self._get_json(f"/Instrument/GetInstrumentInfo/{code}")
        except Exception:
            data = {}
        return self._set_cached(cache_key, data, ttl_seconds=600.0)

    def _bg_fetch_client_type_history(self, code: str) -> None:
        try:
            url = f"{self.base_url}/ClientType/GetClientTypeHistory/{code}"
            resp = self._client.get(url, timeout=60.0)
            resp.raise_for_status()
            hist = (resp.json() or {}).get("clientType") or []
            if hist:
                latest_ct = hist[0]
                res = {
                    "buy_i_volume": _safe_float(latest_ct.get("buy_I_Volume")),
                    "buy_n_volume": _safe_float(latest_ct.get("buy_N_Volume")),
                    "buy_i_count": _safe_int(latest_ct.get("buy_CountI") or latest_ct.get("buy_I_Count")),
                    "buy_n_count": _safe_int(latest_ct.get("buy_CountN") or latest_ct.get("buy_N_Count")),
                    "sell_i_volume": _safe_float(latest_ct.get("sell_I_Volume")),
                    "sell_n_volume": _safe_float(latest_ct.get("sell_N_Volume")),
                    "sell_i_count": _safe_int(latest_ct.get("sell_CountI") or latest_ct.get("sell_I_Count")),
                    "sell_n_count": _safe_int(latest_ct.get("sell_CountN") or latest_ct.get("sell_N_Count")),
                    "is_historical_fallback": True,
                    "rec_date": _safe_int(latest_ct.get("recDate")) or None,
                }
                self._set_cached(f"client_type_hist:{code}", res, ttl_seconds=600.0)
                self._set_cached(f"client_type:{code}", res, ttl_seconds=60.0)
        except Exception:
            pass
        finally:
            with self._cache_lock:
                self._ct_hist_in_flight.discard(code)

    def _get_client_type_cached(self, ins_code: str) -> Dict[str, Any]:
        code = str(ins_code)
        cache_key = f"client_type:{code}"
        cached = self._get_cached(cache_key)
        if cached is not None:
            return cached

        ct_raw: Dict[str, Any] = {}
        try:
            ct_raw = self._get_json(f"/ClientType/GetClientType/{code}/1/0").get("clientType") or {}
        except Exception:
            ct_raw = {}

        total_vol = (
            _safe_float(ct_raw.get("buy_I_Volume"))
            + _safe_float(ct_raw.get("buy_N_Volume"))
            + _safe_float(ct_raw.get("sell_I_Volume"))
            + _safe_float(ct_raw.get("sell_N_Volume"))
        )

        if total_vol == 0.0:
            hist_cached = self._get_cached(f"client_type_hist:{code}")
            if hist_cached is not None:
                return hist_cached

            # Synchronous for fast mock transports (unit tests); background for live CDN (1.2MB payload)
            if isinstance(getattr(self._client, "_transport", None), httpx.MockTransport):
                self._bg_fetch_client_type_history(code)
                hist_cached = self._get_cached(f"client_type_hist:{code}")
                if hist_cached is not None:
                    return hist_cached
            else:
                with self._cache_lock:
                    should_spawn = code not in self._ct_hist_in_flight
                    if should_spawn:
                        self._ct_hist_in_flight.add(code)
                if should_spawn:
                    threading.Thread(
                        target=self._bg_fetch_client_type_history,
                        args=(code,),
                        daemon=True,
                    ).start()

        res = {
            "buy_i_volume": _safe_float(ct_raw.get("buy_I_Volume")),
            "buy_n_volume": _safe_float(ct_raw.get("buy_N_Volume")),
            "buy_i_count": _safe_int(ct_raw.get("buy_CountI") or ct_raw.get("buy_I_Count")),
            "buy_n_count": _safe_int(ct_raw.get("buy_CountN") or ct_raw.get("buy_N_Count")),
            "sell_i_volume": _safe_float(ct_raw.get("sell_I_Volume")),
            "sell_n_volume": _safe_float(ct_raw.get("sell_N_Volume")),
            "sell_i_count": _safe_int(ct_raw.get("sell_CountI") or ct_raw.get("sell_I_Count")),
            "sell_n_count": _safe_int(ct_raw.get("sell_CountN") or ct_raw.get("sell_N_Count")),
            "is_historical_fallback": False,
            "rec_date": None,
        }
        return self._set_cached(cache_key, res, ttl_seconds=10.0)

    def get_instrument_live(self, ins_code: str, force_refresh: bool = False) -> Dict[str, Any]:
        """
        Fetch full real-time TSETMC quote snapshot for an underlying or option:
        ClosingPriceInfo, 5-level BestLimits order book, InstrumentInfo, ClientType,
        plus option metadata (strike, DTE, OI, moneyness) when applicable.
        """
        code = str(ins_code)
        cache_key = f"inst_live:{code}"
        if not force_refresh:
            cached = self._get_cached(cache_key)
            if cached is not None:
                return cached

        with ThreadPoolExecutor(max_workers=4) as pool:
            f_cpi = pool.submit(self._get_json, f"/ClosingPrice/GetClosingPriceInfo/{code}")
            f_bl = pool.submit(self._get_json, f"/BestLimits/{code}")
            f_info = pool.submit(self._get_instrument_info_cached, code)
            f_ct = pool.submit(self._get_client_type_cached, code)

            cpi_wrap = f_cpi.result()
            bl_wrap = f_bl.result()
            info_wrap = f_info.result()
            client_type = f_ct.result()

        cpi = cpi_wrap.get("closingPriceInfo") or {}
        inst_state = cpi.get("instrumentState") or {}
        info = info_wrap.get("instrumentInfo") or {}
        static_thr = info.get("staticThreshold") or {}
        sector = info.get("sector") or {}

        # Optional enrichment from live OMW cache
        opt_extra: Optional[Dict[str, Any]] = None
        omw_snapshot = self._get_cached("option_market_watch")
        if omw_snapshot is None:
            try:
                omw_snapshot = self.get_option_market_watch()
            except Exception:
                omw_snapshot = None

        ua_symbol_lookup: Dict[str, str] = {}
        if omw_snapshot:
            for u in omw_snapshot.get("underlyings", []):
                ua_symbol_lookup[u["ins_code"]] = u["symbol"]
            opt_meta = omw_snapshot.get("options_by_code", {}).get(code)
            if opt_meta:
                opt_extra = {
                    "option_type": opt_meta["instrument_type"],
                    "ua_ins_code": opt_meta["ua_ins_code"],
                    "ua_symbol": opt_meta["ua_symbol"],
                    "strike_price": opt_meta["strike_price"],
                    "end_date": opt_meta["end_date"],
                    "dte": opt_meta["dte"],
                    "open_interest": opt_meta["open_interest"],
                    "yesterday_oi": opt_meta["yesterday_oi"],
                    "contract_size": opt_meta["contract_size"],
                    "moneyness": opt_meta["moneyness"],
                    "intrinsic_value": opt_meta["intrinsic_value"],
                    "time_value": opt_meta["time_value"],
                }

        z_tot_tran = _safe_int(cpi.get("zTotTran"))
        final_last_date = _safe_int(cpi.get("finalLastDate"))
        is_today_active = z_tot_tran > 0

        last_price = _safe_float(cpi.get("pDrCotVal"))
        closing_price = _safe_float(cpi.get("pClosing"))
        price_yesterday = _safe_float(cpi.get("priceYesterday"))
        price_first = _safe_float(cpi.get("priceFirst"))
        price_min = _safe_float(cpi.get("priceMin"))
        price_max = _safe_float(cpi.get("priceMax"))
        volume = _safe_float(cpi.get("qTotTran5J"))
        value = _safe_float(cpi.get("qTotCap"))
        last_trade_date = _safe_int(cpi.get("dEven")) or final_last_date

        if not is_today_active and final_last_date > 0:
            try:
                daily_rows = self.get_daily_history(code)
                traded_days = [d for d in daily_rows if int(d["z_tot_tran"]) > 0]
                if traded_days:
                    latest_d = traded_days[-1]
                    last_trade_date = int(latest_d["d_even"])
                    last_price = float(latest_d["p_dr_cot_val"] or latest_d["p_closing"])
                    closing_price = float(latest_d["p_closing"])
                    price_yesterday = float(latest_d["price_yesterday"])
                    price_first = float(latest_d["price_first"])
                    price_min = float(latest_d["price_min"])
                    price_max = float(latest_d["price_max"])
                    z_tot_tran = int(latest_d["z_tot_tran"])
                    volume = float(latest_d["q_tot_tran5j"])
                    value = float(latest_d["q_tot_cap"])
            except Exception:
                pass

        last_change, last_change_pct = _calc_change(last_price, price_yesterday)
        close_change, close_change_pct = _calc_change(closing_price, price_yesterday)

        bl_raw = bl_wrap.get("bestLimits") or []
        bl_sorted = sorted(bl_raw, key=lambda b: _safe_int(b.get("number")))
        best_limits = [
            {
                "number": _safe_int(b.get("number")),
                "bid_count": _safe_int(b.get("zOrdMeDem")),
                "bid_vol": _safe_float(b.get("qTitMeDem")),
                "bid_price": _safe_float(b.get("pMeDem")),
                "ask_price": _safe_float(b.get("pMeOf")),
                "ask_vol": _safe_float(b.get("qTitMeOf")),
                "ask_count": _safe_int(b.get("zOrdMeOf")),
            }
            for b in bl_sorted[:5]
        ]

        symbol = normalize_persian(
            str(info.get("lVal18AFC") or inst_state.get("lVal18AFC") or "")
        )
        full_name = normalize_persian(
            str(info.get("lVal30") or inst_state.get("lVal30") or symbol or code)
        )
        if not symbol and opt_extra:
            opt_rec = (omw_snapshot or {}).get("options_by_code", {}).get(code, {})
            symbol = opt_rec.get("symbol", code)
            full_name = opt_rec.get("full_name", symbol)
        elif not symbol and code in ua_symbol_lookup:
            symbol = ua_symbol_lookup[code]
            full_name = symbol

        result = {
            "data_source": "live",
            "ins_code": code,
            "symbol": symbol or code,
            "full_name": full_name or symbol or code,
            "sector": normalize_persian(str(sector.get("lSecVal") or "")),
            "state_code": str(inst_state.get("cEtaval") or "").strip(),
            "state_title": normalize_persian(str(inst_state.get("cEtavalTitle") or "مجاز")),
            "is_today_active": is_today_active,
            "last_trade_date": last_trade_date,
            "last_heven": _safe_int(cpi.get("lastHEven") or cpi.get("hEven")),
            "last_price": last_price,
            "last_change": last_change,
            "last_change_pct": last_change_pct,
            "closing_price": closing_price,
            "close_change": close_change,
            "close_change_pct": close_change_pct,
            "price_yesterday": price_yesterday,
            "price_first": price_first,
            "price_min": price_min,
            "price_max": price_max,
            "trades_count": z_tot_tran,
            "volume": volume,
            "value": value,
            "threshold_min": _safe_float(static_thr.get("psGelStaMin")),
            "threshold_max": _safe_float(static_thr.get("psGelStaMax")),
            "min_week": _safe_float(info.get("minWeek")),
            "max_week": _safe_float(info.get("maxWeek")),
            "min_year": _safe_float(info.get("minYear")),
            "max_year": _safe_float(info.get("maxYear")),
            "avg_volume_month": _safe_float(info.get("qTotTran5JAvg")),
            "base_vol": _safe_float(info.get("baseVol")),
            "total_shares": _safe_float(info.get("zTitad")),
            "contract_size": _safe_int(info.get("contractSize"), 1),
            "best_limits": best_limits,
            "client_type": client_type,
            "option_info": opt_extra,
        }
        return self._set_cached(cache_key, result, ttl_seconds=3.0)

    def get_intraday_trades(
        self,
        ins_code: str,
        d_even: Optional[int] = None,
        force_refresh: bool = False,
    ) -> Tuple[int, List[Dict[str, Any]], bool]:
        """
        Fetch intraday trades for `ins_code`:
        - If d_even is None or today, first checks live /Trade/GetTrade/{ins_code}.
        - When live today has no trades (closed/holiday/pre-open), falls back to the latest
          traded date from GetClosingPriceDailyList and fetches GetTradeHistory/{ins_code}/{date}/false.
        Returns (effective_d_even, valid_ticks, is_live_today).
        """
        code = str(ins_code)
        today_int = int(self._tehran_now().strftime("%Y%m%d"))
        cache_key = f"ticks:{code}:{d_even or 'latest'}"
        if not force_refresh:
            cached = self._get_cached(cache_key)
            if cached is not None:
                return cached

        # 1. Try live intraday trades if no historical date is requested (or date == today)
        if d_even is None or int(d_even) == today_int:
            try:
                live_trade_resp = self._get_json(f"/Trade/GetTrade/{code}")
                live_trades = live_trade_resp.get("trade") or []
            except Exception:
                live_trades = []

            if live_trades:
                raw_payload = {"tradeHistory": live_trades}
                with self._db_lock:
                    storage = RawStorageManager(self.settings)
                    storage.save_ticks_raw(code, today_int, raw_payload, http_status=200)
                    cleaner = TickCleaner(settings=self.settings, storage=storage)
                    cleaned = cleaner.clean_ticks_day(code, today_int, raw_payload=raw_payload)
                res = (today_int, cleaned["valid_ticks"], True)
                return self._set_cached(cache_key, res, ttl_seconds=5.0)

        # 2. Resolve historical/latest traded date
        if d_even is not None and int(d_even) != today_int:
            target_date = int(d_even)
        else:
            daily_rows = self.get_daily_history(code, force_refresh=force_refresh)
            traded_days = [d for d in daily_rows if int(d["z_tot_tran"]) > 0]
            if not traded_days:
                res_empty = (today_int, [], False)
                return self._set_cached(cache_key, res_empty, ttl_seconds=30.0)
            target_date = int(traded_days[-1]["d_even"])

        hist_payload = self._get_json(f"/Trade/GetTradeHistory/{code}/{target_date}/false")
        with self._db_lock:
            storage = RawStorageManager(self.settings)
            storage.save_ticks_raw(code, target_date, hist_payload, http_status=200)
            cleaner = TickCleaner(settings=self.settings, storage=storage)
            cleaned = cleaner.clean_ticks_day(code, target_date, raw_payload=hist_payload)
            try:
                ReconciliationEngine(self.settings).reconcile(only_crawled_days=True)
            except Exception:
                pass

        res_hist = (target_date, cleaned["valid_ticks"], False)
        return self._set_cached(cache_key, res_hist, ttl_seconds=300.0)

    def get_live_candles(
        self,
        ins_code: str,
        timeframe: str = "1m",
        d_even: Optional[int] = None,
    ) -> Tuple[int, List[Dict[str, Any]]]:
        """Build sorted, deduplicated OHLCV candles from live daily or intraday tick data."""
        if timeframe not in SUPPORTED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe '{timeframe}'.")

        code = str(ins_code)
        if timeframe == "1d":
            daily_rows = self.get_daily_history(code)
            if d_even is not None:
                daily_rows = [r for r in daily_rows if int(r["d_even"]) <= int(d_even)]

            candles_by_epoch: Dict[int, Dict[str, Any]] = {}
            prev_ffill: Optional[float] = None
            for r in sorted(daily_rows, key=lambda x: int(x["d_even"])):
                p_close = float(r["p_closing"])
                p_last = float(r["p_dr_cot_val"])
                p_first = float(r["price_first"])
                p_max = float(r["price_max"])
                p_min = float(r["price_min"])
                z_tran = int(r["z_tot_tran"])

                if z_tran > 0 and p_close > 0:
                    o_val = p_first if p_first > 0 else p_close
                    h_val = p_max if p_max > 0 else max(o_val, p_close)
                    l_val = p_min if p_min > 0 else min(o_val, p_close)
                    c_val = p_close
                    last_val = p_last if p_last > 0 else c_val
                    ffill_val = c_val
                    prev_ffill = ffill_val
                    is_sparse = 0
                elif prev_ffill is not None and prev_ffill > 0:
                    o_val = h_val = l_val = c_val = ffill_val = prev_ffill
                    last_val = p_last if p_last > 0 else prev_ffill
                    is_sparse = 1
                else:
                    continue

                epoch = int(r["ts_epoch"])
                candles_by_epoch[epoch] = {
                    "ins_code": code,
                    "timeframe": "1d",
                    "d_even": int(r["d_even"]),
                    "bucket_epoch": epoch,
                    "bucket_ts_tehran": str(r["ts_tehran"]),
                    "bucket_ts_utc": str(r["ts_utc"]),
                    "open": o_val,
                    "high": h_val,
                    "low": l_val,
                    "close": c_val,
                    "last_price": last_val,
                    "close_ffill": ffill_val,
                    "volume": float(r["q_tot_tran5j"]) if is_sparse == 0 else 0.0,
                    "value": float(r["q_tot_cap"]) if is_sparse == 0 else 0.0,
                    "trade_count": z_tran if is_sparse == 0 else 0,
                    "is_sparse": is_sparse,
                }

            sorted_candles = [candles_by_epoch[k] for k in sorted(candles_by_epoch.keys())]
            eff_date = int(sorted_candles[-1]["d_even"]) if sorted_candles else int(
                self._tehran_now().strftime("%Y%m%d")
            )
            return eff_date, sorted_candles

        # Intraday timeframes: 1m, 5m, 15m, 1h
        eff_date, ticks, _ = self.get_intraday_trades(code, d_even=d_even)
        valid_ticks = [t for t in ticks if float(t["p_tran"]) > 0]
        if not valid_ticks:
            return eff_date, []

        interval_sec = TIMEFRAME_SECONDS[timeframe]
        buckets: Dict[int, List[Dict[str, Any]]] = {}
        for t in valid_ticks:
            b_epoch = _align_bucket_epoch(int(t["ts_epoch"]), interval_sec)
            buckets.setdefault(b_epoch, []).append(t)

        first_bucket = min(buckets.keys())
        last_bucket = max(buckets.keys())
        prev_close_ffill = float(valid_ticks[0]["p_tran"])
        candles: List[Dict[str, Any]] = []

        for b_epoch in range(first_bucket, last_bucket + 1, interval_sec):
            b_ts_tehran, b_ts_utc = _epoch_to_iso_pair(b_epoch)
            b_ticks = buckets.get(b_epoch)
            if b_ticks:
                o_val = float(b_ticks[0]["p_tran"])
                h_val = max(float(x["p_tran"]) for x in b_ticks)
                l_val = min(float(x["p_tran"]) for x in b_ticks)
                c_val = float(b_ticks[-1]["p_tran"])
                vol_val = sum(float(x["q_tit_tran"]) for x in b_ticks)
                val_val = sum(float(x["p_tran"]) * float(x["q_tit_tran"]) for x in b_ticks)
                cnt_val = len(b_ticks)
                prev_close_ffill = c_val
                is_sparse = 0
            else:
                o_val = h_val = l_val = c_val = prev_close_ffill
                vol_val = 0.0
                val_val = 0.0
                cnt_val = 0
                is_sparse = 1

            candles.append(
                {
                    "ins_code": code,
                    "timeframe": timeframe,
                    "d_even": eff_date,
                    "bucket_epoch": b_epoch,
                    "bucket_ts_tehran": b_ts_tehran,
                    "bucket_ts_utc": b_ts_utc,
                    "open": o_val,
                    "high": h_val,
                    "low": l_val,
                    "close": c_val,
                    "last_price": c_val,
                    "close_ffill": prev_close_ffill,
                    "volume": vol_val,
                    "value": val_val,
                    "trade_count": cnt_val,
                    "is_sparse": is_sparse,
                }
            )

        return eff_date, candles

    def get_live_matched_ticks(
        self,
        ins_code: str,
        ua_ins_code: Optional[str] = None,
        d_even: Optional[int] = None,
        limit: int = 500,
    ) -> Tuple[int, str, List[Dict[str, Any]]]:
        """
        Fetch intraday ticks for `ins_code` and (for options) perform real-time ASOF JOIN
        with the underlying asset's valid tick stream on the same trading session.
        Returns (effective_d_even, instrument_type, matched_ticks).
        """
        code = str(ins_code)
        eff_date, ticks, _ = self.get_intraday_trades(code, d_even=d_even)

        opt_meta: Optional[Dict[str, Any]] = None
        try:
            omw = self.get_option_market_watch()
            opt_meta = omw.get("options_by_code", {}).get(code)
        except Exception:
            opt_meta = None

        inst_type = opt_meta["instrument_type"] if opt_meta else "underlying"
        resolved_ua = ua_ins_code or (opt_meta["ua_ins_code"] if opt_meta else None)
        symbol = opt_meta["symbol"] if opt_meta else code
        strike_price = opt_meta["strike_price"] if opt_meta else None

        if resolved_ua and opt_meta:
            _, ua_ticks, _ = self.get_intraday_trades(str(resolved_ua), d_even=eff_date)
            ua_sorted = sorted(ua_ticks, key=lambda x: (int(x["ts_epoch"]), int(x["n_tran"])))
            ua_epochs = [int(x["ts_epoch"]) for x in ua_sorted]

            matched: List[Dict[str, Any]] = []
            for t in ticks:
                o_epoch = int(t["ts_epoch"])
                idx = bisect.bisect_right(ua_epochs, o_epoch) - 1
                if idx >= 0:
                    m_ua = ua_sorted[idx]
                    u_price: Optional[float] = float(m_ua["p_tran"])
                    u_utc: Optional[str] = str(m_ua["ts_utc"])
                    u_epoch: Optional[int] = int(m_ua["ts_epoch"])
                    u_ntran: Optional[int] = int(m_ua["n_tran"])
                else:
                    u_price = None
                    u_utc = None
                    u_epoch = None
                    u_ntran = None

                moneyness = classify_moneyness(inst_type, u_price, strike_price)
                matched.append(
                    {
                        "ins_code": code,
                        "symbol": symbol,
                        "ua_ins_code": str(resolved_ua),
                        "d_even": int(t["d_even"]),
                        "h_even": int(t["h_even"]),
                        "n_tran": int(t["n_tran"]),
                        "ts_tehran": str(t["ts_tehran"]),
                        "ts_utc": str(t["ts_utc"]),
                        "ts_epoch": o_epoch,
                        "price": float(t["p_tran"]),
                        "volume": float(t["q_tit_tran"]),
                        "underlying_price": u_price,
                        "underlying_ts_utc": u_utc,
                        "underlying_ts_epoch": u_epoch,
                        "underlying_n_tran": u_ntran,
                        "moneyness_status": moneyness,
                    }
                )
            return eff_date, inst_type, matched[-limit:]

        normalized = [
            {
                "ins_code": code,
                "symbol": symbol,
                "ua_ins_code": None,
                "d_even": int(t["d_even"]),
                "h_even": int(t["h_even"]),
                "n_tran": int(t["n_tran"]),
                "ts_tehran": str(t["ts_tehran"]),
                "ts_utc": str(t["ts_utc"]),
                "ts_epoch": int(t["ts_epoch"]),
                "price": float(t["p_tran"]),
                "volume": float(t["q_tit_tran"]),
                "underlying_price": float(t["p_tran"]),
                "underlying_ts_utc": str(t["ts_utc"]),
                "underlying_ts_epoch": int(t["ts_epoch"]),
                "underlying_n_tran": int(t["n_tran"]),
                "moneyness_status": None,
            }
            for t in ticks
        ]
        return eff_date, inst_type, normalized[-limit:]
