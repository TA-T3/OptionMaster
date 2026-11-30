"""Stage 6: FastAPI Backend API & Zero-Dependency ASGI Test Client."""
import asyncio
from datetime import datetime
import json
import os
from pathlib import Path
import sqlite3
import urllib.parse
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles

from src.config import Settings, get_settings
from src.live_tsetmc import LiveTsetmcClient
from src.seed import ensure_seeded
from src.stage1_discovery import OptionDiscoveryService, normalize_persian
from src.stage2_3_crawler_storage import RawStorageManager
from src.stage4_cleaning import IRAN_STANDARD_TZ, ReconciliationEngine, TickCleaner
from src.stage5_series import (
    SUPPORTED_TIMEFRAMES,
    _init_stage5_tables,
    build_matched_option_ticks,
    build_ohlcv_candles,
    build_option_chain,
)


DASHBOARD_HTML = """<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TSETMC Options Market Tick-Data Platform</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 24px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #334155; padding-bottom: 16px; margin-bottom: 24px; }
    .badge { background: #059669; color: #fff; padding: 4px 12px; border-radius: 999px; font-size: 13px; font-weight: 600; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-bottom: 24px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
    th, td { border-bottom: 1px solid #334155; padding: 8px; text-align: center; }
    th { background: #0f172a; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 style="margin:0;font-size:22px;">سامانه جامع داده‌های تیک بازار اختیار معامله بورس تهران (TSETMC)</h1>
      <p style="margin:4px 0 0;color:#94a3b8;font-size:13px;">Stage 1–6 Pipeline • ASOF JOIN Tick Stream • Multi-Timeframe OHLCV • Quality Reconciliation</p>
    </div>
    <span class="badge">Reconciliation Target ≥ 98%</span>
  </div>
  <div class="grid">
    <div class="card"><h3>API Endpoints</h3><p><a style="color:#38bdf8" href="/api/health">/api/health</a> • <a style="color:#38bdf8" href="/api/underlyings">/api/underlyings</a> • <a style="color:#38bdf8" href="/api/option-chain?ua_ins_code=46348559193224090">/api/option-chain</a> • <a style="color:#38bdf8" href="/api/quality-report">/api/quality-report</a></p></div>
  </div>
</body>
</html>
"""


def create_app(
    settings: Optional[Settings] = None,
    live_client_override: Optional[LiveTsetmcClient] = None,
) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    cfg = settings or get_settings()
    live_client: Optional[LiveTsetmcClient] = (
        live_client_override
        if live_client_override is not None
        else (None if cfg.tsetmc_use_fixtures else LiveTsetmcClient(cfg))
    )

    application = FastAPI(
        title="TSETMC Options Market Tick-Data Platform API",
        version="1.1.0",
        description="Live & Historical TSETMC Options Terminal, Tick Data, ASOF JOIN Streams, OHLCV Candles, and Reconciliation API",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    frontend_dist_env = os.getenv("FRONTEND_DIST_DIR", "").strip()
    frontend_dist_dir = (
        Path(frontend_dist_env)
        if frontend_dist_env
        else (Path(__file__).resolve().parent.parent / "frontend_dist")
    )
    index_html_path = frontend_dist_dir / "index.html"
    has_frontend_dist = index_html_path.is_file()

    if has_frontend_dist and (frontend_dist_dir / "assets").is_dir():
        application.mount(
            "/assets",
            StaticFiles(directory=str(frontend_dist_dir / "assets")),
            name="frontend-assets",
        )

    def _init_sqlite_schema() -> None:
        cfg.ensure_dirs()
        OptionDiscoveryService(cfg)
        RawStorageManager(cfg)
        TickCleaner(cfg)
        ReconciliationEngine(cfg)
        _init_stage5_tables(cfg)

    @application.on_event("startup")
    def _on_startup() -> None:
        if live_client is None:
            ensure_seeded(cfg)
        else:
            _init_sqlite_schema()

    def _ensure_ready() -> None:
        if live_client is None:
            ensure_seeded(cfg)
        else:
            _init_sqlite_schema()

    @application.get("/", response_model=None)
    def root_dashboard() -> Response:
        if has_frontend_dist:
            return FileResponse(index_html_path)
        _ensure_ready()
        return HTMLResponse(content=DASHBOARD_HTML, status_code=200)

    @application.get("/api/livez")
    def get_livez() -> Dict[str, str]:
        return {"status": "ok"}

    @application.get("/api/health")
    def get_health() -> Dict[str, Any]:
        _ensure_ready()
        with sqlite3.connect(cfg.state_db_path, timeout=15.0) as conn:
            ua_count = conn.execute(
                "SELECT COUNT(*) FROM instruments WHERE instrument_type = 'underlying'"
            ).fetchone()[0]
            opt_count = conn.execute(
                "SELECT COUNT(*) FROM instruments WHERE instrument_type IN ('call', 'put')"
            ).fetchone()[0]
            total_days = conn.execute(
                "SELECT COUNT(*) FROM reconciliation_report"
            ).fetchone()[0]
            matched_days = conn.execute(
                "SELECT COUNT(*) FROM reconciliation_report WHERE status = 'MATCH'"
            ).fetchone()[0]

        match_rate = round((matched_days / total_days) * 100.0, 2) if total_days > 0 else 100.0
        data_source = "fixtures"
        market_state_title = "آفلاین (داده‌های نمونه)"
        is_market_open = False

        if live_client is not None:
            try:
                omw = live_client.get_option_market_watch()
                mo = live_client.get_market_overview()
                ua_count = len(omw["underlyings"])
                opt_count = len(omw["options_by_code"])
                data_source = "live"
                market_state_title = mo["tse"]["market_state_title"]
                is_market_open = bool(mo["is_market_open"])
            except Exception:
                ensure_seeded(cfg)
                data_source = "fixtures_fallback"

        return {
            "status": "ok",
            "data_source": data_source,
            "underlyings_count": int(ua_count),
            "options_count": int(opt_count),
            "reconciliation_match_rate": match_rate,
            "meets_98_pct_target": bool(match_rate >= 98.0),
            "market_state_title": market_state_title,
            "is_market_open": is_market_open,
        }

    @application.get("/api/live/market-overview")
    def get_live_market_overview() -> Dict[str, Any]:
        _ensure_ready()
        if live_client is not None:
            try:
                return live_client.get_market_overview()
            except Exception as exc:
                now_ir = datetime.now(IRAN_STANDARD_TZ)
                return {
                    "data_source": "offline",
                    "error": str(exc),
                    "tehran_time": now_ir.strftime("%H:%M:%S"),
                    "tehran_date": int(now_ir.strftime("%Y%m%d")),
                    "fetched_at_tehran": now_ir.isoformat(),
                    "is_market_open": False,
                    "tse": {
                        "index_last_value": 0.0,
                        "index_change": 0.0,
                        "index_change_pct": 0.0,
                        "equal_weighted_last_value": 0.0,
                        "equal_weighted_change": 0.0,
                        "equal_weighted_change_pct": 0.0,
                        "market_state": "N",
                        "market_state_title": "آفلاین",
                        "market_value": 0.0,
                        "trades_count": 0,
                        "trade_volume": 0.0,
                        "trade_value": 0.0,
                        "activity_date": int(now_ir.strftime("%Y%m%d")),
                        "activity_time": 0,
                    },
                    "ifb": {
                        "index_last_value": 0.0,
                        "index_change": 0.0,
                        "index_change_pct": 0.0,
                        "equal_weighted_last_value": 0.0,
                        "equal_weighted_change": 0.0,
                        "equal_weighted_change_pct": 0.0,
                        "market_state": "N",
                        "market_state_title": "آفلاین",
                        "market_value": 0.0,
                        "trades_count": 0,
                        "trade_volume": 0.0,
                        "trade_value": 0.0,
                        "activity_date": int(now_ir.strftime("%Y%m%d")),
                        "activity_time": 0,
                    },
                }

        now_ir = datetime.now(IRAN_STANDARD_TZ)
        return {
            "data_source": "fixtures",
            "tehran_time": now_ir.strftime("%H:%M:%S"),
            "tehran_date": int(now_ir.strftime("%Y%m%d")),
            "fetched_at_tehran": now_ir.isoformat(),
            "is_market_open": False,
            "tse": {
                "index_last_value": 0.0,
                "index_change": 0.0,
                "index_change_pct": 0.0,
                "equal_weighted_last_value": 0.0,
                "equal_weighted_change": 0.0,
                "equal_weighted_change_pct": 0.0,
                "market_state": "N",
                "market_state_title": "حالت نمونه (Offline)",
                "market_value": 0.0,
                "trades_count": 0,
                "trade_volume": 0.0,
                "trade_value": 0.0,
                "activity_date": int(now_ir.strftime("%Y%m%d")),
                "activity_time": 0,
            },
            "ifb": {
                "index_last_value": 0.0,
                "index_change": 0.0,
                "index_change_pct": 0.0,
                "equal_weighted_last_value": 0.0,
                "equal_weighted_change": 0.0,
                "equal_weighted_change_pct": 0.0,
                "market_state": "N",
                "market_state_title": "حالت نمونه (Offline)",
                "market_value": 0.0,
                "trades_count": 0,
                "trade_volume": 0.0,
                "trade_value": 0.0,
                "activity_date": int(now_ir.strftime("%Y%m%d")),
                "activity_time": 0,
            },
        }

    @application.get("/api/live/instrument/{ins_code}")
    def get_live_instrument(ins_code: str) -> Dict[str, Any]:
        _ensure_ready()
        if live_client is None:
            raise HTTPException(status_code=503, detail="Live TSETMC client disabled (fixtures mode)")
        try:
            return live_client.get_instrument_live(ins_code)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"TSETMC live fetch failed: {exc}")

    @application.post("/api/live/refresh")
    def refresh_live_cache() -> Dict[str, Any]:
        if live_client is not None:
            live_client.clear_cache()
        now_ir = datetime.now(IRAN_STANDARD_TZ)
        return {
            "status": "refreshed",
            "tehran_time": now_ir.strftime("%H:%M:%S"),
            "fetched_at_tehran": now_ir.isoformat(),
        }

    def _flatten_chain_to_screener(
        chain_rows: List[Dict[str, Any]],
        ua_lookup: Dict[str, Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for row in chain_rows:
            ua_code = str(row["ua_ins_code"])
            ua_info = ua_lookup.get(ua_code, {})
            ua_symbol = str(ua_info.get("symbol") or row.get("ua_symbol") or ua_code)
            ua_price = float(row.get("underlying_price") or ua_info.get("latest_price") or 0.0)
            ua_change_pct = float(row.get("underlying_change_pct") or ua_info.get("change_pct") or 0.0)

            for side in ("call", "put"):
                ins_code = row.get(f"{side}_ins_code")
                if not ins_code:
                    continue
                last_price = float(row.get(f"{side}_last") or 0.0)
                closing_price = float(row.get(f"{side}_close") or 0.0)
                volume = float(row.get(f"{side}_volume") or 0.0)
                raw_val = row.get(f"{side}_value")
                contract_size = int(row.get("contract_size") or 1000)
                if raw_val is not None and float(raw_val) > 0:
                    value = float(raw_val)
                else:
                    ref_p = last_price if last_price > 0 else closing_price
                    value = ref_p * volume * contract_size

                items.append(
                    {
                        "ins_code": str(ins_code),
                        "symbol": str(row.get(f"{side}_symbol") or ins_code),
                        "option_type": side,
                        "ua_ins_code": ua_code,
                        "ua_symbol": ua_symbol,
                        "ua_price": ua_price,
                        "ua_change_pct": ua_change_pct,
                        "strike_price": float(row.get("strike_price") or 0.0),
                        "end_date": int(row.get("end_date") or 0),
                        "dte": int(row.get("dte") or 0),
                        "contract_size": contract_size,
                        "last_price": last_price,
                        "closing_price": closing_price,
                        "change_pct": float(row.get(f"{side}_change_pct") or 0.0),
                        "volume": volume,
                        "trades": int(row.get(f"{side}_trades") or 0),
                        "value": value,
                        "open_interest": int(row.get(f"{side}_oi") or 0),
                        "bid": float(row.get(f"{side}_bid") or 0.0),
                        "bid_qty": float(row.get(f"{side}_bid_qty") or 0.0),
                        "ask": float(row.get(f"{side}_ask") or 0.0),
                        "ask_qty": float(row.get(f"{side}_ask_qty") or 0.0),
                        "moneyness": row.get(f"{side}_moneyness"),
                    }
                )
        items.sort(key=lambda r: (r["value"], r["volume"], r["open_interest"]), reverse=True)
        return items

    @application.get("/api/live/screener")
    def get_live_screener() -> Dict[str, Any]:
        """Return all active Call & Put option contracts across the market from cached watch data."""
        _ensure_ready()
        now_ir = datetime.now(IRAN_STANDARD_TZ)

        if live_client is not None:
            try:
                omw = live_client.get_option_market_watch()
                ua_lookup = {str(u["ins_code"]): u for u in omw["underlyings"]}
                all_rows: List[Dict[str, Any]] = []
                for chain_rows in omw["chains_by_ua"].values():
                    all_rows.extend(chain_rows)
                items = _flatten_chain_to_screener(all_rows, ua_lookup)
                return {
                    "data_source": "live",
                    "underlyings_count": len(omw["underlyings"]),
                    "count": len(items),
                    "fetched_at_tehran": now_ir.isoformat(),
                    "items": items,
                }
            except Exception:
                ensure_seeded(cfg)

        svc = OptionDiscoveryService(cfg)
        underlyings = svc.list_instruments(instrument_type="underlying")
        ua_lookup = {
            u.ins_code: {"symbol": u.symbol, "latest_price": 0.0, "change_pct": 0.0}
            for u in underlyings
        }
        all_rows = []
        for u in underlyings:
            all_rows.extend(
                build_option_chain(
                    settings=cfg,
                    ua_ins_code=u.ins_code,
                    include_expired=False,
                )
            )
        items = _flatten_chain_to_screener(all_rows, ua_lookup)
        return {
            "data_source": "fixtures",
            "underlyings_count": len(underlyings),
            "count": len(items),
            "fetched_at_tehran": now_ir.isoformat(),
            "items": items,
        }

    @application.get("/api/underlyings")
    def list_underlyings() -> Dict[str, Any]:
        _ensure_ready()
        if live_client is not None:
            try:
                omw = live_client.get_option_market_watch()
                return {
                    "data_source": "live",
                    "count": len(omw["underlyings"]),
                    "underlyings": omw["underlyings"],
                }
            except Exception:
                ensure_seeded(cfg)

        svc = OptionDiscoveryService(cfg)
        underlyings = svc.list_instruments(instrument_type="underlying")

        with sqlite3.connect(cfg.state_db_path, timeout=15.0) as conn:
            latest_rows = conn.execute(
                """
                SELECT cd.ins_code, cd.d_even, cd.p_closing, cd.p_dr_cot_val
                FROM clean_daily cd
                INNER JOIN (
                    SELECT ins_code, MAX(d_even) AS max_d
                    FROM clean_daily
                    GROUP BY ins_code
                ) m ON cd.ins_code = m.ins_code AND cd.d_even = m.max_d
                """
            ).fetchall()
            opt_counts = conn.execute(
                """
                SELECT ua_ins_code,
                       SUM(CASE WHEN is_expired = 0 THEN 1 ELSE 0 END) AS active_cnt,
                       SUM(CASE WHEN is_expired != 0 THEN 1 ELSE 0 END) AS expired_cnt
                FROM instruments
                WHERE instrument_type IN ('call', 'put') AND ua_ins_code IS NOT NULL
                GROUP BY ua_ins_code
                """
            ).fetchall()

        price_map = {
            str(r[0]): (int(r[1]), float(r[3]) if float(r[3]) > 0 else float(r[2]))
            for r in latest_rows
        }
        opt_map = {str(r[0]): (int(r[1] or 0), int(r[2] or 0)) for r in opt_counts}

        items: List[Dict[str, Any]] = []
        for u in underlyings:
            latest_date, latest_price = price_map.get(u.ins_code, (None, None))
            active_cnt, expired_cnt = opt_map.get(u.ins_code, (0, 0))
            items.append(
                {
                    "ins_code": u.ins_code,
                    "symbol": u.symbol,
                    "full_name": u.full_name,
                    "latest_date": latest_date,
                    "latest_price": latest_price,
                    "active_options_count": active_cnt,
                    "expired_options_count": expired_cnt,
                    "y_val": u.y_val,
                    "cgr_val_cot": u.cgr_val_cot,
                }
            )
        return {"data_source": "fixtures", "count": len(items), "underlyings": items}

    @application.get("/api/options")
    def list_options(
        ua_ins_code: Optional[str] = Query(default=None),
        option_type: Optional[str] = Query(default=None),
        include_expired: bool = Query(default=True),
        q: Optional[str] = Query(default=None),
    ) -> Dict[str, Any]:
        _ensure_ready()
        if live_client is not None:
            try:
                omw = live_client.get_option_market_watch()
                opts = list(omw["options_by_code"].values())
                if ua_ins_code:
                    opts = [r for r in opts if r["ua_ins_code"] == str(ua_ins_code)]
                if option_type:
                    opt_t = option_type.lower().strip()
                    opts = [r for r in opts if r["instrument_type"] == opt_t]
                if not include_expired:
                    opts = [r for r in opts if not r["is_expired"]]
                if q:
                    q_norm = normalize_persian(q)
                    opts = [
                        r
                        for r in opts
                        if q_norm in normalize_persian(r["symbol"])
                        or q_norm in normalize_persian(r["full_name"])
                        or q_norm in r["ins_code"]
                    ]
                return {"data_source": "live", "count": len(opts), "options": opts}
            except Exception:
                ensure_seeded(cfg)

        svc = OptionDiscoveryService(cfg)
        all_inst = svc.list_instruments()
        options = [r for r in all_inst if r.instrument_type in ("call", "put")]

        if ua_ins_code:
            options = [r for r in options if r.ua_ins_code == str(ua_ins_code)]
        if option_type:
            opt_t = option_type.lower().strip()
            options = [r for r in options if r.instrument_type == opt_t]
        if not include_expired:
            options = [r for r in options if not r.is_expired]
        if q:
            q_norm = normalize_persian(q)
            options = [
                r
                for r in options
                if q_norm in normalize_persian(r.symbol)
                or q_norm in normalize_persian(r.full_name)
                or q_norm in r.ins_code
            ]

        return {
            "data_source": "fixtures",
            "count": len(options),
            "options": [r.dict() for r in options],
        }

    @application.get("/api/option-chain")
    def get_option_chain(
        ua_ins_code: str = Query(..., description="Underlying asset insCode"),
        d_even: Optional[int] = Query(default=None, description="Trading date YYYYMMDD"),
        include_expired: bool = Query(default=True),
    ) -> Dict[str, Any]:
        _ensure_ready()
        if live_client is not None:
            try:
                omw = live_client.get_option_market_watch()
                ua_info = next(
                    (u for u in omw["underlyings"] if u["ins_code"] == str(ua_ins_code)),
                    None,
                )
                if ua_info is not None:
                    daily_hist = live_client.get_daily_history(str(ua_ins_code))
                    available_dates = sorted(
                        {int(d["d_even"]) for d in daily_hist if int(d["z_tot_tran"]) > 0},
                        reverse=True,
                    )
                    today_int = int(omw["today_date"])
                    if today_int not in available_dates:
                        available_dates = [today_int] + available_dates

                    chain_rows = omw["chains_by_ua"].get(str(ua_ins_code), [])
                    effective_d_even = int(d_even) if d_even is not None else today_int
                    return {
                        "data_source": "live",
                        "ua_ins_code": str(ua_ins_code),
                        "symbol": ua_info["symbol"],
                        "full_name": ua_info["full_name"],
                        "d_even": effective_d_even,
                        "underlying_price": float(ua_info["latest_price"] or 0.0),
                        "available_dates": available_dates[:60],
                        "count": len(chain_rows),
                        "chain": chain_rows,
                    }
            except Exception:
                ensure_seeded(cfg)

        svc = OptionDiscoveryService(cfg)
        ua_inst = svc.get_instrument(ua_ins_code)
        if ua_inst is None:
            raise HTTPException(status_code=404, detail=f"Underlying instrument {ua_ins_code} not found")

        with sqlite3.connect(cfg.state_db_path, timeout=15.0) as conn:
            date_rows = conn.execute(
                """
                SELECT DISTINCT d_even
                FROM clean_daily
                WHERE ins_code = ? AND z_tot_tran > 0 AND d_even >= ?
                ORDER BY d_even DESC
                """,
                (ua_ins_code, cfg.tsetmc_start_date),
            ).fetchall()
        available_dates = [int(r[0]) for r in date_rows]

        chain_rows = build_option_chain(
            ua_ins_code=ua_ins_code,
            d_even=d_even,
            settings=cfg,
            include_expired=include_expired,
        )
        effective_date = (
            chain_rows[0]["d_even"]
            if chain_rows
            else (d_even or (available_dates[0] if available_dates else 20261107))
        )
        underlying_price = chain_rows[0]["underlying_price"] if chain_rows else 0.0

        return {
            "data_source": "fixtures",
            "ua_ins_code": ua_inst.ins_code,
            "symbol": ua_inst.symbol,
            "full_name": ua_inst.full_name,
            "d_even": int(effective_date),
            "underlying_price": float(underlying_price),
            "available_dates": available_dates,
            "count": len(chain_rows),
            "chain": chain_rows,
        }

    @application.get("/api/ticks")
    def get_ticks(
        ins_code: str = Query(..., description="Instrument insCode"),
        d_even: Optional[int] = Query(default=None, description="Trading date YYYYMMDD"),
        limit: int = Query(default=500, ge=1, le=5000),
    ) -> Dict[str, Any]:
        _ensure_ready()
        if live_client is not None:
            try:
                eff_date, inst_type, live_ticks = live_client.get_live_matched_ticks(
                    ins_code=ins_code,
                    d_even=d_even,
                    limit=limit,
                )
                return {
                    "data_source": "live",
                    "ins_code": ins_code,
                    "instrument_type": inst_type,
                    "effective_date": eff_date,
                    "count": len(live_ticks),
                    "ticks": live_ticks,
                }
            except Exception:
                ensure_seeded(cfg)

        svc = OptionDiscoveryService(cfg)
        inst = svc.get_instrument(ins_code)

        if inst and inst.instrument_type in ("call", "put"):
            clauses = ["ins_code = ?"]
            params: List[Any] = [str(ins_code)]
            if d_even is not None:
                clauses.append("d_even = ?")
                params.append(int(d_even))
            params.append(int(limit))

            with sqlite3.connect(cfg.state_db_path, timeout=15.0) as conn:
                rows = conn.execute(
                    f"""
                    SELECT ins_code, symbol, ua_ins_code, d_even, h_even, n_tran,
                           ts_tehran, ts_utc, ts_epoch, price, volume,
                           underlying_price, underlying_ts_utc, underlying_ts_epoch,
                           underlying_n_tran, moneyness_status
                    FROM option_ticks_matched
                    WHERE {' AND '.join(clauses)}
                    ORDER BY d_even ASC, h_even ASC, n_tran ASC
                    LIMIT ?
                    """,
                    params,
                ).fetchall()

            if not rows:
                built = build_matched_option_ticks(settings=cfg, ins_code=ins_code, d_even=d_even)
                ticks = built[:limit]
            else:
                ticks = [
                    {
                        "ins_code": r[0],
                        "symbol": r[1],
                        "ua_ins_code": r[2],
                        "d_even": r[3],
                        "h_even": r[4],
                        "n_tran": r[5],
                        "ts_tehran": r[6],
                        "ts_utc": r[7],
                        "ts_epoch": r[8],
                        "price": r[9],
                        "volume": r[10],
                        "underlying_price": r[11],
                        "underlying_ts_utc": r[12],
                        "underlying_ts_epoch": r[13],
                        "underlying_n_tran": r[14],
                        "moneyness_status": r[15],
                    }
                    for r in rows
                ]
            return {
                "data_source": "fixtures",
                "ins_code": ins_code,
                "instrument_type": inst.instrument_type,
                "count": len(ticks),
                "ticks": ticks,
            }

        cleaner = TickCleaner(settings=cfg)
        raw_ticks = cleaner.get_clean_ticks(ins_code=ins_code, d_even=d_even, include_canceled=False)[
            :limit
        ]
        normalized = [
            {
                "ins_code": t["ins_code"],
                "symbol": inst.symbol if inst else ins_code,
                "ua_ins_code": None,
                "d_even": t["d_even"],
                "h_even": t["h_even"],
                "n_tran": t["n_tran"],
                "ts_tehran": t["ts_tehran"],
                "ts_utc": t["ts_utc"],
                "ts_epoch": t["ts_epoch"],
                "price": t["p_tran"],
                "volume": t["q_tit_tran"],
                "underlying_price": t["p_tran"],
                "underlying_ts_utc": t["ts_utc"],
                "underlying_ts_epoch": t["ts_epoch"],
                "underlying_n_tran": t["n_tran"],
                "moneyness_status": None,
            }
            for t in raw_ticks
        ]
        return {
            "data_source": "fixtures",
            "ins_code": ins_code,
            "instrument_type": inst.instrument_type if inst else "underlying",
            "count": len(normalized),
            "ticks": normalized,
        }

    @application.get("/api/candles")
    def get_candles(
        ins_code: str = Query(..., description="Instrument insCode"),
        timeframe: str = Query(default="1m", description="Candle timeframe: 1m, 5m, 15m, 1h, 1d"),
        d_even: Optional[int] = Query(default=None, description="Optional trading date YYYYMMDD"),
    ) -> Dict[str, Any]:
        _ensure_ready()
        if timeframe not in SUPPORTED_TIMEFRAMES:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported timeframe '{timeframe}'. Supported: {SUPPORTED_TIMEFRAMES}",
            )

        if live_client is not None:
            try:
                eff_date, live_candles = live_client.get_live_candles(
                    ins_code=ins_code,
                    timeframe=timeframe,
                    d_even=d_even,
                )
                return {
                    "data_source": "live",
                    "ins_code": ins_code,
                    "timeframe": timeframe,
                    "effective_date": eff_date,
                    "count": len(live_candles),
                    "candles": live_candles,
                }
            except Exception:
                ensure_seeded(cfg)

        clauses = ["ins_code = ?", "timeframe = ?"]
        params: List[Any] = [str(ins_code), str(timeframe)]
        if d_even is not None:
            clauses.append("d_even = ?")
            params.append(int(d_even))

        with sqlite3.connect(cfg.state_db_path, timeout=15.0) as conn:
            rows = conn.execute(
                f"""
                SELECT ins_code, timeframe, d_even, bucket_epoch,
                       bucket_ts_tehran, bucket_ts_utc,
                       open, high, low, close, last_price, close_ffill,
                       volume, value, trade_count, is_sparse
                FROM ohlcv_candles
                WHERE {' AND '.join(clauses)}
                ORDER BY bucket_epoch ASC
                """,
                params,
            ).fetchall()

        if not rows:
            built = build_ohlcv_candles(
                settings=cfg, timeframe=timeframe, ins_code=ins_code, d_even=d_even
            )
            candles = built.get(timeframe, [])
        else:
            candles = [
                {
                    "ins_code": r[0],
                    "timeframe": r[1],
                    "d_even": r[2],
                    "bucket_epoch": r[3],
                    "bucket_ts_tehran": r[4],
                    "bucket_ts_utc": r[5],
                    "open": r[6],
                    "high": r[7],
                    "low": r[8],
                    "close": r[9],
                    "last_price": r[10],
                    "close_ffill": r[11],
                    "volume": r[12],
                    "value": r[13],
                    "trade_count": r[14],
                    "is_sparse": r[15],
                }
                for r in rows
            ]

        return {
            "data_source": "fixtures",
            "ins_code": ins_code,
            "timeframe": timeframe,
            "count": len(candles),
            "candles": candles,
        }

    @application.get("/api/quality-report")
    def get_quality_report() -> Dict[str, Any]:
        _ensure_ready()
        engine = ReconciliationEngine(settings=cfg)
        report = engine.reconcile(only_crawled_days=(live_client is not None))

        with sqlite3.connect(cfg.state_db_path, timeout=15.0) as conn:
            sym_rows = conn.execute("SELECT ins_code, symbol, instrument_type FROM instruments").fetchall()
            canceled_cnt = conn.execute("SELECT COUNT(*) FROM canceled_ticks").fetchone()[0]

        sym_map: Dict[str, tuple[str, str]] = {
            str(r[0]): (str(r[1]), str(r[2])) for r in sym_rows
        }
        if live_client is not None:
            try:
                omw = live_client.get_option_market_watch()
                for u in omw.get("underlyings", []):
                    sym_map.setdefault(str(u["ins_code"]), (str(u["symbol"]), "underlying"))
                for opt in omw.get("options_by_code", {}).values():
                    sym_map.setdefault(
                        str(opt["ins_code"]),
                        (str(opt["symbol"]), str(opt["instrument_type"])),
                    )
            except Exception:
                pass

        enriched_rows: List[Dict[str, Any]] = []
        for row in report["rows"]:
            sym, inst_type = sym_map.get(row["ins_code"], (row["ins_code"], "unknown"))
            enriched_rows.append(
                {
                    **row,
                    "symbol": sym,
                    "instrument_type": inst_type,
                }
            )

        return {
            "total_traded_days": report["total_traded_days"],
            "matched_days": report["matched_days"],
            "mismatched_days": report["mismatched_days"],
            "missing_days": report["missing_days"],
            "match_rate_pct": report["match_rate_pct"],
            "meets_98_pct_target": report["meets_98_pct_target"],
            "canceled_trades_count": int(canceled_cnt),
            "rows": enriched_rows,
        }

    if has_frontend_dist:
        resolved_dist = frontend_dist_dir.resolve()

        @application.get("/{full_path:path}", include_in_schema=False, response_model=None)
        def spa_fallback(full_path: str) -> Response:
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API endpoint not found")
            if full_path:
                candidate = (resolved_dist / full_path).resolve()
                try:
                    candidate.relative_to(resolved_dist)
                except ValueError:
                    raise HTTPException(status_code=404, detail="Not found")
                if candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(index_html_path)

    return application


class AsgiResponse:
    """Lightweight response wrapper for AsgiTestClient."""

    def __init__(self, status_code: int, headers: Dict[str, str], body: bytes) -> None:
        self.status_code = status_code
        self.headers = headers
        self.body = body

    @property
    def text(self) -> str:
        return self.body.decode("utf-8")

    def json(self) -> Any:
        return json.loads(self.text)


class AsgiTestClient:
    """Zero-dependency ASGI test client calling FastAPI app directly via asyncio.run."""

    def __init__(self, app_instance: FastAPI) -> None:
        self.app = app_instance

    def get(self, path: str, params: Optional[Dict[str, Any]] = None) -> AsgiResponse:
        parsed = urllib.parse.urlsplit(path)
        query_str = parsed.query
        if params:
            clean_params = {k: str(v) for k, v in params.items() if v is not None}
            extra_q = urllib.parse.urlencode(clean_params)
            query_str = f"{query_str}&{extra_q}".strip("&")

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": parsed.path or "/",
            "raw_path": (parsed.path or "/").encode("utf-8"),
            "query_string": query_str.encode("utf-8"),
            "headers": [(b"host", b"testserver"), (b"accept", b"application/json")],
            "client": ("127.0.0.1", 50000),
            "server": ("testserver", 80),
        }

        status_code = 500
        resp_headers: Dict[str, str] = {}
        body_chunks: List[bytes] = []

        async def receive() -> Dict[str, Any]:
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message: Dict[str, Any]) -> None:
            nonlocal status_code, resp_headers
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
                resp_headers = {
                    k.decode("latin1").lower(): v.decode("latin1")
                    for k, v in message.get("headers", [])
                }
            elif message["type"] == "http.response.body":
                body_chunks.append(message.get("body", b""))

        asyncio.run(self.app(scope, receive, send))
        return AsgiResponse(status_code=status_code, headers=resp_headers, body=b"".join(body_chunks))


app = create_app()
