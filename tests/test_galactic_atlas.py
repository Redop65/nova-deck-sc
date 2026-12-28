"""In-memory coordinate fixtures; no network, user files or game input."""
from math import dist
from uuid import UUID

import pytest

from app.services.galactic_atlas import GalacticAtlas, REFERENCES, TYPES, URL, normalize_positions
from app.services.telemetry import TelemetryService
from tests.test_mfd_telemetry import local_client


def sample(system="Stanton"):
    ids = {row[0]: str(UUID(int=i)) for i, row in enumerate(REFERENCES[system], 1)}
    kinds = {v: k for k, v in TYPES.items()} | {"gateway": "Manmade"}
    return [dict(uuid=ids[name], system=system.lower(), type=(
                 "Manmade_VisibleOnInteraction" if parent == "Pyro" and kind == "station" else kinds[kind]),
                 parentUuid=ids.get(parent),
                 name=name, x=x*1000, y=y*1000, z=z*1000, qtValid=kind != "star")
            for name, kind, parent, x, y, z in REFERENCES[system]]


def test_public_points_units_hierarchy_and_reference_distances():
    payload = sample()[::-1]
    base = next(p for p in payload if p["name"] == "Area18")
    payload.append(dict(base, name="Hidden", uuid=str(UUID(int=101)), type="Manmade_VisibleOnInteraction"))
    payload.append(dict(base, name="Unknown", uuid=str(UUID(int=102)), parentUuid=str(UUID(int=111))))
    raw = next(p for p in payload if p["name"] == "ArcCorp")
    raw["x"] = 18587664739.85602
    points = {p["name"]: p for p in normalize_positions(payload)}
    assert len(points) == 28
    assert points["ArcCorp"]["xyz"][0] == pytest.approx(18587664.73985602, abs=1e-6)
    assert points["Area18"]["parent"] == "ArcCorp"
    assert points["Port Tressler"]["parent"] == "microTech"
    assert points["Nyx Gateway"]["xyz"][2] > 0 > points["Pyro Gateway"]["xyz"][2]
    planets = [points[n]["xyz"] for n in ("ArcCorp", "Hurston", "Crusader", "microTech")]
    assert [round(dist(p, q)/1e6) for i, p in enumerate(planets) for q in planets[i+1:]] == [23,42,59,32,38,57]


@pytest.mark.parametrize("change", [{"x": True}, {"x": float("nan")}, {"x": float("inf")},
                                     {"system": "nyx"}, {"x": 12850457}, {"parentUuid": None},
                                     {"name": "ArcCorp"}, {"uuid": "invalid"}, {"qtValid": False}])
def test_invalid_anchor(change):
    rows = sample()
    rows[1].update(change)
    with pytest.raises(ValueError):
        normalize_positions(rows)


def test_citizenhq_recovery_only_after_explicit_retry(tmp_path):
    now, calls = [100], []

    def load(url):
        calls.append(url)
        if len(calls) == 1:
            raise TimeoutError()
        return sample("Pyro")

    atlas = GalacticAtlas(tmp_path, offline=False, loader=load, clock=lambda: now[0])
    assert atlas.report("Pyro", live=True, refresh=True)["source"] == "local"
    now[0] += 299
    assert atlas.report("Pyro", live=True, refresh=True)["source"] == "local"
    now[0] += 1
    assert atlas.report("Pyro", live=True)["source"] == "local"
    assert atlas.report("Pyro", live=False, refresh=True)["source"] == "local"
    assert len(calls) == 1
    assert atlas.report("Pyro", live=True, refresh=True)["source"] == "cache"
    assert len(calls) == 2


def test_cache_only_by_default_demo_and_refresh_failure(tmp_path):
    calls, now = [], [100]
    def load(url):
        calls.append(url)
        return sample() if len(calls) == 1 else sample()[:-1]
    def create(offline=False):
        return GalacticAtlas(tmp_path, offline=offline, loader=load, clock=lambda: now[0])
    atlas = create()
    ref = atlas.report(live=False, refresh=True)
    assert not ref["canRefresh"] and ref["source"] == "local"
    assert atlas.report(live=True)["points"] == ref["points"]
    assert not create(True).report(live=True, refresh=True)["canRefresh"]
    assert not calls and not list(tmp_path.iterdir())
    first = atlas.report(live=True, refresh=True)
    assert first["source"] == "cache" and not first["stale"]
    assert create().report(live=True, refresh=True) == first and calls == [URL]
    original = atlas.feed.path.read_bytes()
    now[0] += 86400
    assert atlas.report(live=False, refresh=True)["stale"] and len(calls) == 1
    for _ in range(2):
        after = atlas.report(live=True, refresh=True)
        assert after["stale"] and after["points"] == first["points"] and after["fetchedAt"] == 100
    assert calls == [URL, URL] and atlas.feed.path.read_bytes() == original
    atlas.feed.path.write_text("{", encoding="utf-8")
    assert create(True).report(live=True)["source"] == "local"


@pytest.mark.parametrize("system", ["Stanton", "Pyro", "Nyx"])
def test_local_access(app_factory, system):
    app = app_factory()
    path = "/api/mfd/atlas/" + system
    headers = {"X-Nova-Mission": "collector"}
    with local_client(app) as client:
        assert client.get(path, headers=headers).status_code == 404
        app.state.telemetry = TelemetryService("demo")
        assert client.get(path).status_code == 404
        assert client.get(path, headers=headers | {"Origin": "https://example.org"}).status_code == 404
        assert client.get("/api/mfd/atlas/Terra", headers=headers).status_code == 404
        response = client.get(path + "?refresh=true", headers=headers)
        assert "no-store" in response.headers["cache-control"]
        data = response.json()
        assert data["system"] == system and data["unit"] == "km" and not data["canRefresh"]
        expected = normalize_positions(sample(system), system)
        assert {p["name"]: p for p in data["points"]} == {p["name"]: p for p in expected}
        assert data["source"] == "local" and data["gameVersion"] is None
        assert all(set(p) == {"name", "kind", "parent", "xyz"} for p in data["points"])


def test_pyro_nested_planet_and_stations():
    rows = sample("Pyro")[::-1]
    hidden = next(r for r in rows if r["name"] == "Checkmate")
    rows.append(dict(hidden, uuid=str(UUID(int=333)), name="Other marker"))
    points = {p["name"]: p for p in normalize_positions(rows, "Pyro")}
    assert len(points) == 26 and "Other marker" not in points
    assert points["Pyro IV"]["kind"] == "planet" and points["Pyro IV"]["parent"] == "Pyro V"
    assert points["Ignis"]["parent"] == "Pyro V"
    assert points["Checkmate"]["parent"] == "Pyro" and points["Checkmate"]["xyz"][2] == 2571
    assert points["Orbituary"]["parent"] == "Bloom" and points["Ruin Station"]["parent"] == "Terminus"


def test_nyx_standalone_levski():
    points = {p["name"]: p for p in normalize_positions(sample("Nyx")[::-1], "Nyx")}
    assert len(points) == 19 and "Delamar" not in points
    assert points["Levski"]["parent"] == "Nyx"
    assert points["People's Service Station Delta"]["xyz"] == [-6432457, -47567013, 14]
    assert points["Stanton Gateway"]["kind"] == "gateway"


@pytest.mark.parametrize("system,name", [("Pyro","Pyro IV"), ("Pyro","Checkmate"), ("Nyx","Levski")])
@pytest.mark.parametrize("field", ["system", "parentUuid", "x"])
def test_reject_wrong_frame_location_and_parent(system, name, field):
    rows = sample(system)
    row = next(r for r in rows if r["name"] == name)
    row[field] = {"system": "stanton", "parentUuid": row["uuid"], "x": row["x"]/1000}[field]
    with pytest.raises(ValueError):
        normalize_positions(rows, system)


def test_per_system_cache_and_failed_refresh(tmp_path):
    now = [100]
    calls = []
    def load(url):
        calls.append(url)
        return sample("Nyx" if url.endswith("nyx") or len(calls) > 2 else "Pyro")
    atlas = GalacticAtlas(tmp_path, offline=False, loader=load, clock=lambda: now[0])
    for system in ("Pyro", "Nyx"):
        assert atlas.report(system, live=False, refresh=True)["source"] == "local"
        assert atlas.report(system, live=True)["source"] == "local"
        assert atlas.report(system, live=True, refresh=True)["source"] == "cache"
    assert calls == ["https://citizenhq.space/api/v1/positions?system=" + s for s in ("pyro","nyx")]
    now[0] += 86400
    restored = GalacticAtlas(tmp_path, offline=False, loader=load, clock=lambda: now[0])
    failed = restored.report("Pyro", live=True, refresh=True)
    assert failed["stale"] and failed["points"] == normalize_positions(sample("Pyro"), "Pyro")
    assert not restored.report("Nyx", live=True, refresh=True)["stale"]
    assert restored.report("Stanton", live=True)["source"] == "local"
    assert len(calls) == 4
