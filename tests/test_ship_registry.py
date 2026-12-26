from types import SimpleNamespace

import pytest

from app.mfd.ships import Index, ROLES, ShipRegistry, template
from app.mfd.models import Screen
from app.mfd.telemetry import summary
from tests.test_mfd_telemetry import SCREENS, local_client, sample
from tests.test_mfd_widgets import snapshot, revision, seed
from tests.test_ship_operations import choice


def test_download_cache_isolation_and_invalid_update(tmp_path):
    rows = [dict(id=i, name=f"Craft {i}", name_full=f"MISC Craft {i}", slug=f"craft-{i}",
                 is_spaceship=1, is_cargo=1, is_addon=0, is_ground_vehicle=0, is_concept=0)
            for i in range(1, 110)]
    for i, flag in enumerate(("is_ground_vehicle", "is_addon", "is_concept")):
        rows[i][flag] = 1
    calls = []
    clock = [100000]
    def load(url):
        calls.append(url)
        return {"status": "ok", "data": rows}
    market = SimpleNamespace(enabled=True, offline=False)
    registry = ShipRegistry(tmp_path, market, load, lambda: clock[0])
    index = registry.refresh()
    assert len(index.models) == 107 and index.models["uex4"][1] == "cargo"
    assert registry.refresh() is index and len(calls) == 1
    rows.clear()
    clock[0] += 86401
    assert registry.refresh() is index and len(calls) == 2
    market.enabled = False
    assert ShipRegistry(tmp_path, market, load, lambda: clock[0]).refresh().models == index.models
    assert len(calls) == 2


def test_class_precedence_privacy_and_ambiguity():
    index = Index({1: ("Anvil Example", "Example", "anvl-example", "cargo"),
                   2: ("MISC Example", "Example", "misc-example", "mining")})
    assert index.detect(("Example", 1), "Polaris") == "universal"
    assert index.detect(("ANVL_Example", 2), "Polaris") is None
    view = sample(data={"ship":"Private Callsign", "motion":"SEATED"})
    service = SimpleNamespace(snapshot=lambda: view, vehicle_identity=("ANVL_Example", 1))
    result = summary(service, index=index)
    assert result["shipId"] == "uex1" and "Private" not in str(result) and "Example" not in str(result)
    view["data"]["motion"] = "EVA"
    assert "shipId" not in summary(service, index=index)


def test_sdk_vehicle_to_registry(app_factory):
    pytest.importorskip("grpc")
    from NOVA_7B.sim import frame
    from app.services.telemetry import TelemetryService, _make_reader
    index = app_factory().state.ships.index
    service = TelemetryService("demo")
    service._reader = _make_reader(True)
    for seq, (key, expected) in enumerate([("MISC_Hull_B", "uex103"), ("ARGO_MOLE", "uex122"),
                                           ("New_Ship", "universal"), ("RSI_Polaris", "polaris")], 1):
        reading = frame(seq, "vuelo")
        state = reading.vehicle.state
        state.type, state.class_name, state.name = 1, key, "Private"
        service._reader.process(reading)
        assert summary(service, index=index)["shipId"] == expected
    service._reader.process(frame(5, "a_pie"))
    assert "shipId" not in summary(service, index=index)


@pytest.mark.parametrize("role", ROLES)
def test_every_generated_layout_is_native(app_factory, role):
    app = app_factory()
    _, build = template("uex400", "Test", role)
    for screen in build("default", [], set()):
        assert len(Screen.model_validate(screen).layouts) == 5
        for widget in screen["widgets"]:
            assert widget["kind"] != "action-group"
            app.state.widgets.registry.validate(widget)


def test_personalize_only_by_confirmation(app_factory):
    app = app_factory()
    seed(app)
    app.state.ships.feed.offline = True
    with local_client(app) as client:
        before = snapshot(app)
        fleet = SCREENS + "?fleet=true&registry=true"
        result = client.get(fleet).json()
        assert result["shipRegistry"]["source"] == "local"
        assert app.state.ships.index.detect(("MISC_Hull_B", 1), "Polaris") == "uex103"
        url = "/api/mfd/templates/uex103-cockpit"
        body = choice(actions=[])
        headers = revision(client)
        preview = client.post(url + "/preview", headers=headers, json=body)
        assert preview.status_code == 200, preview.text
        assert client.put(url, headers=headers, json=body).status_code == 409
        assert snapshot(app) == before
        result = client.put(url, headers=headers, json={**body, "confirmed": True})
        assert result.status_code == 200, result.text
        saved = client.get(fleet).json()["cockpits"]
        assert any(c["shipId"] == "uex103" and not c.get("factory") for c in saved)
        assert snapshot(app)["buttons"] == before["buttons"]
