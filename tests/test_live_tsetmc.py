"""Unit and integration tests for Live TSETMC Client, timestamp clamping, and live API endpoints."""
import json
from pathlib import Path
from typing import Any, Dict

import httpx

from src.api import AsgiTestClient, create_app
from src.config import Settings
from src.live_tsetmc import LiveTsetmcClient
from src.stage4_cleaning import parse_tsetmc_timestamp


def _make_live_settings(tmp_path: Path) -> Settings:
    return Settings(
        tsetmc_use_fixtures=False,
        tsetmc_max_rps=1000.0,
        tsetmc_max_retries=1,
        tsetmc_start_date=20230321,
        tsetmc_respect_trading_hours=False,
        data_dir=tmp_path / "data",
        raw_dir=tmp_path / "data/raw",
        processed_dir=tmp_path / "data/processed",
        fixtures_dir=tmp_path / "data/fixtures",
        state_db_path=tmp_path / "data/state.sqlite",
    )


def _mock_transport() -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        payload: Dict[str, Any] = {}

        if path.endswith("/MarketData/GetMarketOverview/1"):
            payload = {
                "marketOverview": {
                    "indexLastValue": 2800000.0,
                    "indexChange": 20000.0,
                    "indexEqualWeightedLastValue": 850000.0,
                    "indexEqualWeightedChange": 5000.0,
                    "marketState": "A",
                    "marketStateTitle": "باز",
                    "marketValue": 1e16,
                    "marketActivityZTotTran": 450000,
                    "marketActivityQTotTran": 12000000000.0,
                    "marketActivityQTotCap": 8e13,
                    "marketActivityDEven": 20261129,
                    "marketActivityHEven": 103000,
                }
            }
        elif path.endswith("/MarketData/GetMarketOverview/2"):
            payload = {
                "marketOverview": {
                    "indexLastValue": 26500.0,
                    "indexChange": -120.0,
                    "indexEqualWeightedLastValue": 0.0,
                    "indexEqualWeightedChange": 0.0,
                    "marketState": "A",
                    "marketStateTitle": "باز",
                    "marketValue": 2e15,
                    "marketActivityZTotTran": 110000,
                    "marketActivityQTotTran": 3e9,
                    "marketActivityQTotCap": 2e13,
                    "marketActivityDEven": 20261129,
                    "marketActivityHEven": 103000,
                }
            }
        elif path.endswith("/Instrument/GetInstrumentOptionMarketWatch/0"):
            payload = {
                "instrumentOptMarketWatch": [
                    {
                        "insCode_C": "1110001",
                        "insCode_P": "1110002",
                        "uaInsCode": "17914401175772326",
                        "contractSize": 1000,
                        "strikePrice": 100000,
                        "endDate": 20261216,
                        "remainedDay": 17,
                        "lval30_UA": "اهرم",
                        "pClosing_UA": 102000,
                        "pDrCotVal_UA": 103000,
                        "priceYesterday_UA": 101000,
                        "lVal18AFC_C": "ضهرم9001",
                        "lVal30_C": "اختیارخ اهرم-100000-1405/09/25",
                        "pDrCotVal_C": 5500,
                        "pClosing_C": 5400,
                        "priceYesterday_C": 5000,
                        "qTotTran5J_C": 12000,
                        "zTotTran_C": 150,
                        "qTotCap_C": 66000000000.0,
                        "oP_C": 25000,
                        "yesterdayOP_C": 24000,
                        "pMeDem_C": 5450,
                        "qTitMeDem_C": 50,
                        "pMeOf_C": 5550,
                        "qTitMeOf_C": 40,
                        "lVal18AFC_P": "طهرم9001",
                        "lVal30_P": "اختیارف اهرم-100000-1405/09/25",
                        "pDrCotVal_P": 2100,
                        "pClosing_P": 2200,
                        "priceYesterday_P": 2500,
                        "qTotTran5J_P": 3000,
                        "zTotTran_P": 40,
                        "qTotCap_P": 6300000000.0,
                        "oP_P": 9000,
                        "yesterdayOP_P": 8500,
                        "pMeDem_P": 2050,
                        "qTitMeDem_P": 20,
                        "pMeOf_P": 2150,
                        "qTitMeOf_P": 30,
                    }
                ]
            }
        elif "/ClosingPrice/GetClosingPriceInfo/" in path:
            payload = {
                "closingPriceInfo": {
                    "instrumentState": {"cEtaval": "A", "cEtavalTitle": "مجاز"},
                    "lastHEven": 102955,
                    "finalLastDate": 20261128,
                    "dEven": 20261129,
                    "pDrCotVal": 103000.0,
                    "pClosing": 102000.0,
                    "priceYesterday": 101000.0,
                    "priceFirst": 101500.0,
                    "priceMin": 101200.0,
                    "priceMax": 103200.0,
                    "zTotTran": 500,
                    "qTotTran5J": 1200000.0,
                    "qTotCap": 122400000000.0,
                }
            }
        elif "/BestLimits/" in path:
            payload = {
                "bestLimits": [
                    {"number": 2, "zOrdMeDem": 2, "qTitMeDem": 200, "pMeDem": 102800, "pMeOf": 103300, "qTitMeOf": 150, "zOrdMeOf": 3},
                    {"number": 1, "zOrdMeDem": 5, "qTitMeDem": 500, "pMeDem": 102900, "pMeOf": 103100, "qTitMeOf": 300, "zOrdMeOf": 4},
                ]
            }
        elif "/Instrument/GetInstrumentInfo/" in path:
            ins_code = path.rsplit("/", 1)[-1]
            payload = {
                "instrumentInfo": {
                    "insCode": ins_code,
                    "lVal18AFC": "ضهرم9001" if ins_code == "1110001" else "اهرم",
                    "lVal30": "صندوق اهرم",
                    "sector": {"lSecVal": "صندوق سرمایه گذاری"},
                    "staticThreshold": {"psGelStaMin": 90000.0, "psGelStaMax": 115000.0},
                    "minWeek": 98000.0,
                    "maxWeek": 104000.0,
                    "minYear": 65000.0,
                    "maxYear": 110000.0,
                    "qTotTran5JAvg": 50000000.0,
                    "baseVol": 1000000.0,
                    "zTitad": 1000000000.0,
                    "contractSize": 1000 if ins_code == "1110001" else 1,
                }
            }
        elif "/ClientType/GetClientType/" in path:
            payload = {
                "clientType": {
                    "buy_I_Volume": 0.0,
                    "buy_N_Volume": 0.0,
                    "sell_I_Volume": 0.0,
                    "sell_N_Volume": 0.0,
                }
            }
        elif "/ClientType/GetClientTypeHistory/" in path:
            payload = {
                "clientType": [
                    {
                        "recDate": 20261128,
                        "buy_I_Volume": 800.0,
                        "buy_N_Volume": 200.0,
                        "buy_I_Count": 10,
                        "buy_N_Count": 2,
                        "sell_I_Volume": 600.0,
                        "sell_N_Volume": 400.0,
                        "sell_I_Count": 8,
                        "sell_N_Count": 3,
                    }
                ]
            }
        elif "/ClosingPrice/GetClosingPriceDailyList/" in path:
            ins_code = path.split("/")[-2]
            payload = {
                "closingPriceDaily": [
                    {
                        "insCode": ins_code,
                        "dEven": 20261128,
                        "hEven": 122950,
                        "priceFirst": 100500.0,
                        "priceMax": 102500.0,
                        "priceMin": 100000.0,
                        "pClosing": 101000.0,
                        "pDrCotVal": 101200.0,
                        "priceYesterday": 100000.0,
                        "priceChange": 1000.0,
                        "zTotTran": 2,
                        "qTotTran5J": 100.0,
                        "qTotCap": 10100000.0,
                    },
                    {
                        "insCode": ins_code,
                        "dEven": 20261125,
                        "hEven": 122950,
                        "priceFirst": 99500.0,
                        "priceMax": 100500.0,
                        "priceMin": 99000.0,
                        "pClosing": 100000.0,
                        "pDrCotVal": 100100.0,
                        "priceYesterday": 99000.0,
                        "priceChange": 1000.0,
                        "zTotTran": 5,
                        "qTotTran5J": 200.0,
                        "qTotCap": 20000000.0,
                    },
                    {
                        "insCode": ins_code,
                        "dEven": 20261124,
                        "hEven": 122950,
                        "priceFirst": 98500.0,
                        "priceMax": 99500.0,
                        "priceMin": 98000.0,
                        "pClosing": 99000.0,
                        "pDrCotVal": 99000.0,
                        "priceYesterday": 98000.0,
                        "priceChange": 1000.0,
                        "zTotTran": 3,
                        "qTotTran5J": 150.0,
                        "qTotCap": 14850000.0,
                    },
                ]
            }
        elif "/Trade/GetTrade/" in path:
            ins_code = path.rsplit("/", 1)[-1]
            if ins_code == "1110001":
                payload = {
                    "trade": [
                        {"nTran": 1, "hEven": 90500, "pTran": 5400.0, "qTitTran": 10, "canceled": 0},
                        {"nTran": 2, "hEven": 91000, "pTran": 5500.0, "qTitTran": 20, "canceled": 0},
                    ]
                }
            else:
                payload = {
                    "trade": [
                        {"nTran": 1, "hEven": 90450, "pTran": 102000.0, "qTitTran": 500, "canceled": 0},
                        {"nTran": 2, "hEven": 90950, "pTran": 103000.0, "qTitTran": 700, "canceled": 0},
                        {"nTran": 3, "hEven": 91500, "pTran": 104000.0, "qTitTran": 300, "canceled": 0},
                    ]
                }
        elif "/Trade/GetTradeHistory/" in path:
            payload = {
                "tradeHistory": [
                    {"insCode": None, "dEven": 0, "nTran": 1, "hEven": 90100, "pTran": 101000.0, "qTitTran": 40, "canceled": 0},
                    {"insCode": None, "dEven": 0, "nTran": 2, "hEven": 90200, "pTran": 101200.0, "qTitTran": 60, "canceled": 0},
                ]
            }

        return httpx.Response(200, content=json.dumps(payload).encode("utf-8"))

    return httpx.MockTransport(handler)


def test_parse_tsetmc_timestamp_clamping_edge_cases() -> None:
    ts_tehran, ts_utc, epoch = parse_tsetmc_timestamp(20261129, 240000)
    assert ts_tehran.startswith("2026-11-29T23:")
    assert ts_tehran.endswith("+03:30")
    assert ts_utc.endswith("Z")
    assert epoch > 0

    ts_tehran_2, _, _ = parse_tsetmc_timestamp(20261129, 999999)
    assert ts_tehran_2.startswith("2026-11-29T23:59:59+03:30")


def test_live_tsetmc_client_and_fastapi_integration(tmp_path: Path) -> None:
    settings = _make_live_settings(tmp_path)
    http_client = httpx.Client(transport=_mock_transport())
    live_client = LiveTsetmcClient(settings=settings, http_client=http_client)

    app = create_app(settings=settings, live_client_override=live_client)
    client = AsgiTestClient(app)

    # 1. Market overview
    mo = client.get("/api/live/market-overview").json()
    assert mo["data_source"] == "live"
    assert mo["is_market_open"] is True
    assert mo["tse"]["index_last_value"] == 2800000.0
    assert mo["ifb"]["index_last_value"] == 26500.0

    # 2. Underlyings + Option Chain from live OMW
    uas = client.get("/api/underlyings").json()
    assert uas["data_source"] == "live"
    assert uas["count"] == 1
    assert uas["underlyings"][0]["symbol"] == "اهرم"

    chain = client.get("/api/option-chain", params={"ua_ins_code": "17914401175772326"}).json()
    assert chain["data_source"] == "live"
    assert chain["count"] == 1
    row = chain["chain"][0]
    assert row["call_symbol"] == "ضهرم9001"
    assert row["call_moneyness"] == "ITM"
    assert row["call_intrinsic"] == 3000.0
    assert row["call_time_value"] == 2500.0
    assert row["call_oi"] == 25000

    # 3. Live Instrument Snapshot (BestLimits sorted + ClientType historical fallback + option_info)
    snap = client.get("/api/live/instrument/1110001").json()
    assert snap["best_limits"][0]["number"] == 1
    assert snap["best_limits"][1]["number"] == 2
    assert snap["client_type"]["is_historical_fallback"] is True
    assert snap["client_type"]["buy_i_volume"] == 800.0
    assert snap["option_info"]["strike_price"] == 100000.0

    # 4. Live Candles & ASOF JOIN Ticks (no future leak)
    candles = client.get("/api/candles", params={"ins_code": "1110001", "timeframe": "1m"}).json()
    assert candles["data_source"] == "live"
    assert candles["count"] == 6

    ticks = client.get("/api/ticks", params={"ins_code": "1110001"}).json()
    assert ticks["data_source"] == "live"
    assert ticks["count"] == 2
    assert ticks["ticks"][0]["underlying_price"] == 102000.0
    assert ticks["ticks"][1]["underlying_price"] == 103000.0
    assert all(t["underlying_ts_epoch"] <= t["ts_epoch"] for t in ticks["ticks"])

    # 5. Cumulative 1d candles up to selected d_even & live option chain retained on past date
    daily_c = client.get(
        "/api/candles",
        params={"ins_code": "17914401175772326", "timeframe": "1d", "d_even": 20261125},
    ).json()
    assert daily_c["count"] == 2
    assert [c["d_even"] for c in daily_c["candles"]] == [20261124, 20261125]

    past_chain = client.get(
        "/api/option-chain",
        params={"ua_ins_code": "17914401175772326", "d_even": 20261125},
    ).json()
    assert past_chain["data_source"] == "live"
    assert past_chain["count"] == 1
    assert past_chain["chain"][0]["call_last"] == 5500.0

    # 6. Health & Screener endpoints
    ref = AsgiTestClient(app).get("/api/health").json()
    assert ref["data_source"] == "live"
    assert ref["underlyings_count"] == 1
    assert ref["options_count"] == 2

    screener_resp = client.get("/api/live/screener")
    assert screener_resp.status_code == 200
    screener = screener_resp.json()
    assert screener["data_source"] == "live"
    assert screener["underlyings_count"] == 1
    assert screener["count"] == 2
    assert len(screener["items"]) == 2
    assert screener["items"][0]["value"] >= screener["items"][1]["value"]
    assert {item["option_type"] for item in screener["items"]} == {"call", "put"}
    for item in screener["items"]:
        assert item["ua_symbol"] == "اهرم"
        assert item["ua_price"] == 103000.0
        assert item["strike_price"] == 100000.0
        assert item["dte"] == 17
        if item["option_type"] == "call":
            assert item["bid_qty"] == 50.0
            assert item["ask_qty"] == 40.0
        else:
            assert item["bid_qty"] == 20.0
            assert item["ask_qty"] == 30.0
