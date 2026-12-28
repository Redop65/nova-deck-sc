"""Isolated public feed fixtures; never contact UEX."""
from types import SimpleNamespace

import pytest

from app.services.geography import Geography, normalize
from app.services.collector import Collector, operation


def pair(a, b, distance="42", version="5.0.0"):
    return dict(id_star_system_origin=68, id_star_system_destination=68, id_orbit_origin=a,
                id_orbit_destination=b, distance=distance, game_version=version)


def fixture(url):
    common = dict(id_star_system=68, is_available_live=1, is_visible=1)
    if "orbits_distances?" in url:
        rows = [pair(1, 2), pair(2, 1, "30", "4.5"), pair(1, 3), pair(1, 2)]
    elif "terminals?" in url:
        rows = [dict(common, id=i, id_orbit=i, city_name="Central") for i in (1, 2)]
    else:
        rows = [dict(common, id=1, name="Hurston"), dict(common, id=2, name="Hurston Lagrange Point 1")]
    return {"status": "ok", "data": rows}


def test_public_cache_and_fallback(tmp_path):
    calls = []
    def load(url):
        calls.append(url)
        return fixture(url)
    market = SimpleNamespace(enabled=True, offline=False)
    geo = Geography(tmp_path, market, load, lambda: 100)
    report = geo.refresh("Stanton")
    assert report["pairs"] == 2 and report["reference"] == 1
    assert report["feeds"]["distances"]["duplicates"] == 1
    assert report["route"]["edges"] == [[1, 2, 42]]
    assert report["route"]["historical"] == [[2, 1, 30, "4.5"]]
    assert report["route"]["validSeconds"] == 43200
    assert sum(p["name"] == "Central" for p in report["route"]["places"]) == 2
    assert geo.atlases["Stanton"].route_data(43300)["edges"] == []
    assert geo.atlases["Stanton"].distances[1, 2]["gm"] == 42
    assert geo.refresh("Stanton")["feeds"]["orbits"]["source"] == "cache"
    assert len(calls) == 3 and all("68" in url for url in calls)
    assert len(geo.resolve("Visit Central")) == 2
    assert [p["orbitId"] for p in geo.resolve("Go to Hurston Lagrange Point 1")] == [2]
    market.offline = True
    cached = Geography(tmp_path, market, load, lambda: 100000)
    report = cached.refresh("Stanton")
    assert report["pairs"] == 2 and report["reference"] == 0
    assert report["feeds"]["orbits"]["stale"]
    assert report["route"]["edges"] == []
    assert report["route"]["historical"] == []
    for system, place in [("Pyro", "Ruin Station"), ("Nyx", "Levski")]:
        other = cached.refresh(system)
        assert other["pairs"] == 0 and other["route"] == dict(
            system=system, places=[], edges=[], historical=[], validSeconds=0)
        assert cached.resolve(place)[0]["system"] == system
    assert len(calls) == 3


@pytest.mark.parametrize("system,sid,version", [("Pyro", 64, "4.7.1"), ("Nyx", 55, "5.0.0")])
def test_system_routing_and_map_features(tmp_path, system, sid, version):
    def loader(url):
        assert str(sid) in url
        common = dict(id_star_system=sid, is_available_live=1, is_visible=1)
        if "orbits_distances?" in url:
            rows = [dict(pair(1, 2, version=version), id_star_system_origin=sid,
                         id_star_system_destination=sid), pair(2, 1)]
        elif "terminals?" in url:
            rows = [dict(common, id=1, id_orbit=1, space_station_name="Checkmate Station" if sid == 64 else "Alpha"),
                    dict(common, id=2, id_orbit=999, city_name="Levski")]
        else:
            rows = [dict(common, id=1, name="World", is_planet=1),
                    dict(common, id=2, name="Gate", is_jump_point=1)]
        return dict(status="ok", data=rows)
    geo = Geography(tmp_path, SimpleNamespace(enabled=True, offline=False), loader, lambda: 50)
    route = geo.refresh(system)["route"]
    assert route["edges"] == ([[1, 2, 42]] if sid == 55 else [])
    assert route["historical"] == ([[1, 2, 42, version]] if sid == 64 else [])
    assert {p["kind"] for p in route["places"]} == {"planet", "gateway", "station"}
    assert all(p["system"] == system and p["name"] != "Levski" for p in route["places"])
    if sid == 64:
        assert geo.resolve("Visit Checkmate")[0]["orbitId"] == 1
    assert geo.atlases[system].route_data(43250)["historical"] == []


def test_uex_failure_recovery_is_throttled_and_respects_expiry(tmp_path):
    now, calls = [100], []

    def load(url):
        calls.append(url)
        if 4 <= len(calls) <= 6:
            raise TimeoutError()
        return fixture(url)

    geo = Geography(tmp_path, SimpleNamespace(enabled=True, offline=False), load, lambda: now[0])
    first = geo.refresh("Stanton")["route"]
    now[0] += 86400
    for elapsed in (0, 299):
        now[0] = 86500 + elapsed
        route = geo.refresh("Stanton")["route"]
        assert not route["validSeconds"] and not route["edges"] and not route["historical"]
        assert len(calls) == 6
    now[0] += 1
    assert geo.refresh("Stanton")["route"] == first
    assert len(calls) == 9


def test_contradictory_and_invalid_distances():
    rows = [pair(1, 2), pair(1, 2, "12"), pair(2, 1), pair(1, 3, "nan"), pair(2, 4, -2),
            pair(2, 3, True), pair(3, 2, version=""), dict(pair(3, 4), id_star_system_origin=55)]
    result = normalize(dict(status="ok", data=rows), 68, "distances")
    assert result["rows"] == {(2, 1): (42, "5.0.0")}
    assert result["conflicts"] == 1 and result["rejected"] == 5
    with pytest.raises(ValueError):
        normalize(dict(status="ok", data=[]), 68, "distances")


@pytest.mark.parametrize("text,expected", [
    ("Recoge en Port Tressler", "pickup"), ("Pick up cargo", "pickup"),
    ("Entrega los paquetes", "delivery"), ("Drop off", "delivery"),
    ("Viaja a Lorville", "visit"), ("Visit Levski", "visit"),
    ("Recoge y entrega", "review"), ("Unknown objective", "review")])
def test_action(text, expected):
    assert operation(text) == expected


def test_collection_observed_only(tmp_path):
    geo = Geography(tmp_path, SimpleNamespace(enabled=False, offline=True))
    collector = Collector()
    def step(i, text, new=False):
        collector.observe(dict(title="A", giver=None, completed=0, total=3, endsAt=None,
                               objective=text), i, i * 100, new)
    step(1, "Recoge en ÁREA-18")
    step(2, "Travel to Orison via Lorville")
    step(3, "Deliver to Nowhere")
    step(4, "Recoge en Port Tressler", True)
    result = collector.view(geo)
    assert result["current"] == 4
    steps = result["records"][1]["steps"]
    assert [s["confidence"] for s in steps] == ["matched", "review", "unknown"]
    assert steps[0]["destination"] == "Area18" and "destination" not in steps[1]
    assert "confidence" not in collector.records[1]["steps"][0]
    collector.leave()
    assert collector.view(geo)["current"] is None
    for i in range(5, 45):
        step(i, "Collect", True)
    for i in range(45, 60):
        step(i, str(i))
    assert len(collector.records) == 32 and len(collector.current["steps"]) == 8
