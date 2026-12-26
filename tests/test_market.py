from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app.market.uex import Market, minerals, observations, TTL
from app.mfd.mining import validate_run
from tests.test_mining import RUN


ORE = dict(id=1, name="Mineral", is_mineral=1, is_raw=0, is_refined=1, is_available_live=1,
           price_sell=123.4, price_buy=999)
DATA = {"status": "ok", "data": [ORE]}


@pytest.mark.parametrize("bad", [None, [], {}, {"status": "error", "data": [ORE]},
    {"status": "ok", "data": [ORE, ORE]}, {"status": "ok", "data": []}])
def test_invalid_market(bad):
    with pytest.raises(ValueError):
        minerals(bad)


def test_refined_averages_only():
    rows = [ORE, ORE | {"is_raw": 1}, ORE | {"is_refined": 0}, ORE | {"is_available_live": 0},
            ORE | {"is_mineral": 0}]
    rows.extend(ORE | dict(id=i, name=f"X{i}", price_sell=p)
                for i, p in enumerate([None, 0, -1, "2", True, float("inf")], 2))
    items = minerals(dict(status="ok", data=rows))
    assert items[0] == dict(id=1, name="Mineral", price=123.4)
    assert len(items) == 7 and all(row["price"] is None for row in items[1:])


def test_cache_shared_offline_failure_and_recovery(tmp_path):
    calls = []
    now = [10000]
    def load():
        calls.append(1)
        if len(calls) == 2:
            raise TimeoutError
        return DATA
    service = Market(tmp_path, enabled=True, loader=load, clock=lambda: now[0])
    with ThreadPoolExecutor(5) as pool:
        results = list(pool.map(lambda _: service.catalog(), range(8)))
    assert len(calls) == 1 and sum(r["source"] == "uex" for r in results) == 1
    cached = service.path.read_bytes()
    now[0] += TTL
    assert service.catalog()["stale"] and service.catalog()["source"] == "cache"
    assert len(calls) == 2 and service.path.read_bytes() == cached
    offline = Market(tmp_path, enabled=True, offline=True, loader=load)
    assert offline.catalog()["items"] == results[0]["items"] and len(calls) == 2
    now[0] += 301
    assert service.catalog()["source"] == "uex"
    service.path.write_bytes(b"broken")
    assert Market(tmp_path, enabled=True, offline=True, loader=load).catalog()["source"] == "unavailable"


def test_market_api_is_opt_in(app_factory, tmp_path):
    app = app_factory()
    endpoint = "/api/mfd/market/minerals"
    headers = {"X-Nova-Market": "catalog"}
    with TestClient(app) as client:
        assert client.get(endpoint).status_code == 403
        app.state.market = Market(tmp_path, loader=lambda: pytest.fail("network"))
        assert client.get(endpoint, headers=headers).json()["source"] == "disabled"
        app.state.market = Market(tmp_path, enabled=True, loader=lambda: DATA)
        assert client.get(endpoint, headers=headers).json()["items"] == minerals(DATA)


def test_quote_roundtrip():
    q = dict(name="A", price=2, uexId=1, fetchedAt=123456)
    log = RUN | {"intelligence": {"catalog": [q], "methods": []}}
    assert validate_run(log) == log
    with pytest.raises(ValueError):
        validate_run(RUN | {"intelligence": {"catalog": [q | {"uexId": None}], "methods": []}})


ROW = dict(id_commodity=2, id_terminal=45, terminal_name="Estación", commodity_name="A", price_sell=70,
           scu_sell=0, date_modified=900, value=-8)


def test_market_destinations_and_cache(app_factory, tmp_path):
    assert minerals(dict(status="ok", data=[ORE | {"id_parent": 2}]))[0]["rawId"] == 2
    app = app_factory()
    market = app.state.market = Market(tmp_path, enabled=True)
    for feed in market.feeds.values():
        feed.loader = lambda: dict(status="ok", data=[ROW])
    with TestClient(app) as client:
        def get(kind):
            return client.get("/api/mfd/market/" + kind, headers={"X-Nova-Market": "catalog"})
        assert get("other").status_code == 404
        assert get("bonuses").json()["items"][0]["bonus"] == -8
        assert get("refined").json()["items"][0]["demand"] == 0
        assert get("trade").json()["items"][0]["product"] == "A"
        assert get("trade").json()["source"] == "cache"
        assert get("raw").json()["items"][0]["price"] == 70
    offline = Market(tmp_path, enabled=True, offline=True)
    assert all(f.catalog()["source"] == "cache" for f in offline.feeds.values())


@pytest.mark.parametrize("bad", [{"price_sell": 0}, {"price_sell": True}, {"id_terminal": None},
                                 {"terminal_name": " "}, {"price_sell": float("nan")}])
def test_invalid_market_observations(bad):
    with pytest.raises(ValueError):
        observations(dict(status="ok", data=[ROW | bad]), "raw")


def test_market_latest_and_unknown_demand():
    data = [ROW | {"date_modified": 950, "price_sell": 10, "scu_sell": None}, ROW]
    rows = observations(dict(status="ok", data=data), "refined")
    assert len(rows) == 1 and rows[0]["price"] == 10 and rows[0]["demand"] is None
