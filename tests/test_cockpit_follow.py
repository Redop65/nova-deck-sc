"""Read-only ship projection and installed-cockpit index, with TEMP fixtures."""
from types import SimpleNamespace

import pytest

from app.mfd.cockpits import installed_cockpits, ship_id
from app.mfd.telemetry import summary
from app.services.telemetry import TelemetryService, _make_reader
from tests.test_mfd_telemetry import PATH, SCREENS, local_client, sample, stub
from tests.test_mfd_widgets import snapshot
from tools.preview import isolated_preview


@pytest.mark.parametrize("value,expected", [
    ("RSI Polaris Wikelo Special", "polaris"), ("rsi_polaris", "polaris"),
    ("MISC_Hull_C", "hullc"), ("MISC_HullC", "hullc"), ("Hull C", "hullc"), ("Hull B", None),
    ("DRAK_Vulture", "vulture"), ("Drake Interplanetary Corsair", "corsair"),
    ("MISC_Prospector", "prospector"), ("AEGS_Reclaimer", "reclaimer"),
    ("  Aegis   Reclaimer ", "reclaimer"), ("Polaris", "polaris"),
    ("MISC Polaris", None), ("Polaris II", None), ("my private Corsair", None),
    ("<b>Vulture</b>", None), ("Polaris\n", None), ([], None), (None, None),
])
def test_model_allowlist(value, expected):
    assert ship_id(value) == expected


@pytest.mark.parametrize("source", ["SC", "DEMO"])
def test_transient_model_only_for_fresh_vehicle_samples(source):
    data = {"ship": "RSI Polaris Wikelo Special", "motion": "SEATED"}
    view = sample(source=source, data=data)
    service = SimpleNamespace(snapshot=lambda: view)
    assert summary(service)["shipId"] == "polaris"
    assert "Wikelo" not in str(summary(service))
    for motion in ("ON_FOOT", "EVA"):
        data["motion"] = motion
        assert "shipId" not in summary(service)
    data["motion"] = "SEATED"
    view["age"] = 3000
    assert "shipId" not in summary(service)
    view.update(age=1, status="OFFLINE")
    assert "shipId" not in summary(service)


def test_sdk_class_precedes_display_name_and_resets_on_exit():
    pytest.importorskip("grpc")
    sim = pytest.importorskip("NOVA_7B.sim")
    service = TelemetryService("demo")
    service._reader = reader = _make_reader(True)
    frame = sim.frame(1, "vuelo")
    reader.process(frame)
    assert summary(service)["shipId"] == "polaris"
    frame.vehicle.state.class_name = "DRAK_Vulture"
    frame.vehicle.state.name = "Private Callsign"
    frame.header.sequence = 2
    reader.process(frame)
    assert summary(service)["shipId"] == "vulture"
    assert "Private Callsign" not in str(summary(service))
    reader.process(sim.frame(3, "a_pie"))
    assert "shipId" not in summary(service)


def test_cockpit_index_uses_only_bridge_ids_and_groups_each_numbered_copy():
    ids = ["reclaimer-bridge", "polaris-cockpit-bridge-1", "vulture-cockpit-salvage",
           "polaris-cockpit-bridge", "polaris-cockpit-bridge-2", "polaris-cockpit-hangar-2",
           "polaris-cockpit-bridge-10", "corsair-cockpit-bridge-copy"]
    result = installed_cockpits([{"id": "my-profile", "screens": [{"id": key, "name": "Renamed"} for key in ids]}])
    assert [entry["bridgeId"] for entry in result] == [ids[3], ids[4], ids[6]]
    assert result[0]["screenIds"] == [ids[3]]
    assert result[1]["screenIds"] == ids[4:6]
    assert all(c["profileId"] == "my-profile" and c["shipId"] == "polaris" for c in result)


def test_factory_catalogue_is_virtual_and_does_not_shadow_custom_screens(app_factory):
    app = app_factory()
    with local_client(app) as client:
        before = snapshot(app)
        saved = client.get(SCREENS).json()
        result = client.get(SCREENS + "?fleet=true").json()
        assert result["screens"] == saved["screens"]
        assert len(result["factoryScreens"]) == 24
        assert len({s["id"] for s in result["factoryScreens"]}) == 24
        assert sum(c.get("factory", False) for c in result["cockpits"]) == 6
        assert all(w["kind"] != "action-group" for s in result["factoryScreens"] for w in s["widgets"])
        assert "factoryScreens" not in saved
        assert "factory-hullc" not in client.get("/api/backup/export").text
        assert snapshot(app) == before


def test_all_cockpits_in_preview_no_writes_no_actions(tmp_path, monkeypatch):
    with isolated_preview(tmp_path / "all", cockpit="all") as app:
        before = snapshot(app)
        with local_client(app) as client, monkeypatch.context() as guard:
            assert "cockpits" not in client.get(SCREENS).json()
            for method in ("execute", "set_afk", "cancel"):
                guard.setattr(app.state.actions, method, lambda *a, **kw: pytest.fail("output"))
            stub(app, guard)
            guard.setattr(app.state.telemetry, "snapshot", lambda: sample(data={"ship": "Aegis Reclaimer"}))
            result = client.get(SCREENS).json()
            assert len(result["screens"]) == 24
            assert not client.get(SCREENS + "?fleet=true").json().get("factoryScreens")
            assert {entry["shipId"] for entry in result["cockpits"]} == {
                "reclaimer", "polaris", "prospector", "vulture", "corsair", "hullc"}
            assert client.get(PATH).json()["shipId"] == "reclaimer"
            for path in ("/api/status", "/api/backup/export", "/api/mfd/designer/profiles/default"):
                assert '"shipId"' not in client.get(path).text
            assert snapshot(app) == before
