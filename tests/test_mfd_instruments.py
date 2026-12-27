"""Native 7B instruments: isolated fixtures, no game or external transport."""
import json
from types import SimpleNamespace

import pytest

from app.mfd.models import LAYOUTS
from app.mfd.telemetry import summary
from app.mfd.widgets import FLIGHT_INSTRUMENTS, INSTRUMENTS
from tests.test_mfd_designer import URL, confirmed, draft
from tests.test_mfd_telemetry import PATH, local_client, sample, stub
from tests.test_mfd_widgets import data_url, revision, seed, snapshot
from tools.preview import isolated_preview


def test_demo_screen_is_only_seeded_in_temp_and_valid_for_all_devices(tmp_path):
    with isolated_preview(tmp_path / "instrument-demo", instruments=True) as app, local_client(app) as client:
        assert app.state.force_test_mode
        assert app.state.mfd.store.paths["mfd"].parent == tmp_path / "instrument-demo"
        assert client.get("/api/mfd/profiles/default/screens").json()["initialScreenId"] == "instruments"
        body, headers = draft(client)
        assert client.post(URL + "/validate", headers=headers, json=body).status_code == 200
        runtime = client.get("/api/mfd/profiles/default/screens/instruments/runtime").json()
        assert {widget["kind"] for widget in runtime["widgets"] if widget["valid"]} == set(INSTRUMENTS)
        flight = client.get("/api/mfd/profiles/default/screens/flight-instruments/runtime").json()
        assert {widget["kind"] for widget in flight["widgets"] if widget["valid"]} == set(FLIGHT_INSTRUMENTS) - {"telemetry-landing"}
        landing = client.get("/api/mfd/profiles/default/screens/landing/runtime").json()
        assert [w["kind"] for w in landing["widgets"] if w["valid"]] == ["telemetry-landing", "master-warning"]
        assert len(client.get("/api/mfd/profiles/default/screens/overview/runtime").json()["widgets"]) == 3


def screen():
    kinds = INSTRUMENTS | FLIGHT_INSTRUMENTS | {"telemetry-mission": ("Mission Computer", "", "")}
    widgets = [{"id": f"inst-{i}", "kind": kind, "version": 1, "config": {"title": name}}
               for i, (kind, (name, _, _)) in enumerate(kinds.items())]
    return {"id": "cockpit", "name": "Instruments", "widgets": widgets,
            "layouts": {v: {"columns": 12, "rows": 8 * len(widgets), "items": [
                {"widgetId": w["id"], "x": 0, "y": i * 8, "width": 4, "height": 7}
                for i, w in enumerate(widgets)]} for v in LAYOUTS}}


def test_save_move_resize_export_restore_no_operational_data(app_factory, monkeypatch):
    app = app_factory()
    seed(app)
    initial = snapshot(app)
    with local_client(app) as client, monkeypatch.context() as guard:
        for method in ("execute", "cancel", "set_afk"):
            guard.setattr(app.state.actions, method, lambda *a, **kw: pytest.fail("unexpected action"))
        other = client.get("/api/mfd/designer/profiles/vulture").json()["profile"]
        body, headers = draft(client)
        body["profile"]["screens"].append(screen())
        saved = confirmed(client, body, headers)
        assert (app.state.backup.store.backups_dir / saved["local_backup"]).is_file()
        layout = saved["profile"]["screens"][-1]["layouts"]
        body, headers = draft(client)
        items = body["profile"]["screens"][-1]["layouts"]["desktop"]["items"]
        for item in (items[0], *items[-3:]):
            item.update(x=1, width=6, height=5)
        updated = confirmed(client, body, headers)["profile"]["screens"][-1]
        assert updated["layouts"]["desktop"] != layout["desktop"]
        for variant in set(LAYOUTS) - {"desktop"}:
            assert updated["layouts"][variant] == layout[variant]
        assert client.get("/api/mfd/designer/profiles/vulture").json()["profile"] == other
        runtime = client.get("/api/mfd/profiles/default/screens/cockpit/runtime").json()
        assert len(runtime["widgets"]) == 10
        for widget in runtime["widgets"]:
            assert widget["valid"] and widget["capabilities"] == ["read-telemetry"]
            assert "actions" not in widget and "datum" not in widget
            path = data_url(widget["id"], screen="cockpit")
            assert client.get(path).status_code == 422
            assert client.put(path, headers=revision(client), json={"value": 0}).status_code == 422
        assert all(snapshot(app)[k] == initial[k] for k in ("buttons", "settings", "mfd-data"))
        backup = client.get("/api/backup/export").json()
        assert "receivedAt" not in json.dumps(backup)
        body, headers = draft(client)
        body["profile"]["screens"].pop()
        confirmed(client, body, headers)
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 200
        assert client.get(URL).json()["profile"]["screens"][-1] == updated


@pytest.mark.parametrize("fault", ["actions", "source", "passphrase", "value", "endpoint", "size", "version"])
def test_reject_invalid_draft_without_overwriting(app_factory, fault):
    app = app_factory()
    seed(app)
    initial = snapshot(app)
    with local_client(app) as client:
        body, headers = draft(client)
        candidate = screen()
        if fault == "size":
            candidate["layouts"]["tablet-portrait"]["items"][1]["width"] = 2
        elif fault == "version":
            candidate["widgets"][2]["version"] = 2
        else:
            candidate["widgets"][0]["config"][fault] = "invalid"
        body["profile"]["screens"].append(candidate)
        assert client.put(URL, headers=headers, json=body).status_code == 422
        assert snapshot(app) == initial


def test_selective_request_is_deduplicated_and_never_reads_arbitrary_paths(app_factory, monkeypatch):
    app = app_factory()
    calls = stub(app, monkeypatch)
    with local_client(app) as client:
        result = client.get(PATH, params={"instrument": ["telemetry-flight"] * 2}).json()
        assert list(result["instruments"]) == ["telemetry-flight"]
        assert result["instruments"]["telemetry-flight"]["speed"] == 0
        assert "private" not in json.dumps(result) and "fake-secret" not in json.dumps(result)
        assert client.get(PATH, params={"instrument": "data.ship"}).status_code == 422
        assert client.get(PATH, params={"instrument": ["telemetry-ship"] * 7}).status_code == 422
        assert len(calls) == 1


def test_local_only_metadata_and_no_leak_when_stale():
    view = sample()
    view["data"].update(law="private", crime=1, destination="private", alerts={"cool": "MAJOR_ON"},
                        vitals={"health": 88, "extra": "fake-secret"}, faces=[0, 42])
    service = SimpleNamespace(snapshot=lambda: view)
    public = summary(service, INSTRUMENTS)
    assert "private" not in json.dumps(public) and "fake-secret" not in json.dumps(public)
    panels = summary(service, INSTRUMENTS, local=True)["instruments"]
    assert panels["telemetry-quantum"]["destination"] == "private"
    assert panels["telemetry-pilot"]["place"] == ["private"]
    assert panels["telemetry-engineering"]["alerts"]["cool"] == "MAJOR_ON"
    assert panels["telemetry-ship"]["faces"] == [0, 42]
    assert "fake-secret" not in json.dumps(panels)
    view.update(age=3000)
    assert "instruments" not in summary(service, INSTRUMENTS, local=True)


@pytest.mark.parametrize("bad", [3.4028234663852886e38, -1, float("nan"), float("inf"), 10**400, True])
def test_bad_measurements_are_isolated_across_six_instruments(bad):
    view = sample()
    view["data"].update(radar=bad, vs=-13, shields=bad, faces=[bad, 0], qt=100,
                        power={"coolers": False, "engines": 1}, alerts={"hit": "unknown"},
                        eta=bad, distance=56_644_072_600, vitals={"oxygen": bad, "health": 100},
                        ambient=-90, fps=bad, cpu=0)
    result = summary(SimpleNamespace(snapshot=lambda: view), INSTRUMENTS)
    panels = result["instruments"]
    assert panels["telemetry-flight"]["radar"] is None
    assert panels["telemetry-flight"]["vs"] == -13
    assert panels["telemetry-ship"]["faces"] == [None, 0]
    assert panels["telemetry-ship"]["hit"] is None
    assert panels["telemetry-ship"]["shields"] is result["data"]["shields"] is None
    engineering = panels["telemetry-engineering"]
    assert engineering["power"]["coolers"] is False
    assert engineering["power"]["engines"] is engineering["alerts"]["hit"] is None
    assert panels["telemetry-quantum"]["eta"] is None
    assert panels["telemetry-quantum"]["distance"] == 56_644_072_600
    assert panels["telemetry-pilot"]["vitals"]["oxygen"] is None
    assert panels["telemetry-pilot"]["ambient"] == -90
    assert panels["telemetry-diagnostics"]["fps"] is result["data"]["fps"] is None
    assert panels["telemetry-diagnostics"]["cpu"] == 0
    json.dumps(result, allow_nan=False)


def test_ship_display_uses_vehicle_not_actor_and_only_explicit_hit_alerts():
    sim = pytest.importorskip("NOVA_7B.sim")
    from app.services.telemetry import TelemetryService, _make_reader
    service = TelemetryService("demo")
    service._reader = reader = _make_reader(True)

    def ship(frame):
        reader.process(frame)
        result = summary(service, ["telemetry-ship"])
        assert list(result["instruments"]) == ["telemetry-ship"]
        return result["instruments"]["telemetry-ship"]

    alert = ship(sim.frame(0, "alerta"))
    assert alert["health"] == 89 and alert["hit"] == "MINOR_FLASHING"
    assert alert["faces"] == [82, 18, 57, 84]
    assert "alerts" not in alert and "power" not in alert
    quantum = ship(sim.frame(1, "quantum"))
    assert quantum["faces"] == [0] * 4 and quantum["hit"] in ("OFF", "NOMINAL")
    frame = sim.frame(2, "vuelo")
    state = frame.vehicle.state
    state.ClearField("health")
    state.ClearField("annunciators")
    state.shields.ClearField("faces")
    absent = ship(frame)
    assert absent["health"] is absent["hit"] is None
    assert "faces" not in absent and absent["shields"] == 92.5


@pytest.mark.parametrize("faces", [[0], [1, 0], [.75, .5, .25, 0], [1, 1, 1]])
def test_ship_display_preserves_sdk_face_order_and_zero(faces):
    sim = pytest.importorskip("NOVA_7B.sim")
    from app.services.telemetry import TelemetryService, _make_reader
    service = TelemetryService("demo")
    service._reader = _make_reader(True)
    frame = sim.frame(0, "vuelo")
    state = frame.vehicle.state
    state.health = 0
    state.shields.level = .77
    state.shields.faces[:] = faces
    state.annunciators.hit = 6
    service._reader.process(frame)
    panel = summary(service, ["telemetry-ship"])["instruments"]["telemetry-ship"]
    assert panel["health"] == 0 and panel["shields"] == 77 and panel["hit"] == "MAJOR_ON"
    assert panel.get("faces") == (None if len(faces) == 3 else [100 * n for n in faces])


def test_quantum_observed_leg_identity_privacy_and_interruption():
    sim = pytest.importorskip("NOVA_7B.sim")
    from app.services.telemetry import TelemetryService, _make_reader
    service = TelemetryService("demo")
    service._reader = reader = _make_reader(True)

    def observe(metres, target="private-a", model="RSI_Polaris", phase=4):
        frame = sim.frame(reader.total, "quantum")
        frame.vehicle.state.class_name = model
        q = frame.vehicle.state.quantum_travel
        q.state = phase
        q.destination.id = target
        if metres is None:
            q.ClearField("remaining_distance_m")
            q.ClearField("eta_seconds")
        else:
            q.remaining_distance_m = metres
        reader.process(frame)
        local = summary(service, ["telemetry-quantum"], local=True)["instruments"]["telemetry-quantum"]
        lan = summary(service, ["telemetry-quantum"])["instruments"]["telemetry-quantum"]
        assert local["destination"] == "ArcCorp · Area18" and local["place"][0] == "Stanton"
        assert "destination" not in lan and "place" not in lan
        assert target not in json.dumps([local, lan, reader.data])
        assert lan["progress"] == local["progress"]
        return local

    assert observe(1_000_000)["progress"] == 0
    assert observe(500_000)["progress"] == 50
    assert observe(5)["progress"] == 99.9
    assert observe(0)["progress"] == 100
    assert observe(0)["progress"] == 100
    assert observe(900)["progress"] == 0
    assert observe(800, "private-b")["progress"] == 0
    assert observe(400, "private-b")["progress"] == 50
    assert observe(300, "private-b", "MISC_Hull_B")["progress"] == 0
    missing = observe(None)
    assert missing["progress"] is missing["eta"] is missing["distance"] is None
    assert observe(150)["progress"] == 0
    assert observe(None, phase=3)["drive"] == "ALIGNING"
    assert observe(90)["progress"] == 0


@pytest.mark.parametrize("phase", ["OFF", "IDLE", "ALIGNING", "COOLDOWN", "INVALID"])
def test_quantum_interrupted_leg_clears_only_travel_fields(phase):
    view = sample()
    view["data"].update(drive=phase, distance=1, progress=100, eta=0, qt=0, spool=75,
                        calibration=30, destination="Target", alerts={"qdrv": "MAJOR_ON", "hit": "private"})
    service = SimpleNamespace(snapshot=lambda: view)
    panel = summary(service, ["telemetry-quantum"], local=True)["instruments"]["telemetry-quantum"]
    assert panel["destination"] == ("Target" if phase == "ALIGNING" else None)
    assert panel["distance"] is panel["eta"] is panel["progress"] is None
    assert panel["qt"] == 0 and panel["spool"] == 75 and panel["calibration"] == 30
    assert panel["qdrv"] == "MAJOR_ON" and "alerts" not in panel and "hit" not in panel
    view["data"].update(drive="TRAVELING", distance=-1, alerts={"qdrv": "invalid"})
    panel = summary(service, ["telemetry-quantum"])["instruments"]["telemetry-quantum"]
    assert panel["eta"] == 0 and panel["progress"] is panel["distance"] is panel["qdrv"] is None


def test_hull_b_quantum_invalid_radar_and_recovery():
    sim = pytest.importorskip("NOVA_7B.sim")
    from app.services.telemetry import TelemetryService, _make_reader
    service = TelemetryService("demo")
    service._reader = reader = _make_reader(True)
    sentinel = 3.4028234663852886e38
    for seq, (scene, radar) in enumerate([("quantum", sentinel), ("quantum", 1250),
                                          ("vuelo", 90), ("hangar", 0)]):
        frame = sim.frame(seq, scene)
        state = frame.vehicle.state
        state.name, state.class_name = "MISC Hull B", "MISC_Hull_B"
        ins = state.flight.instruments
        ins.radar_altitude = radar
        ins.heading = 254.1
        if scene == "quantum":
            state.quantum_travel.remaining_distance_m = 56_644_072_600 - seq * 1_000_000
            state.quantum_travel.eta_seconds = 207
            ins.quantum_fuel = .794
        reader.process(frame)
        panels = summary(service, INSTRUMENTS, local=True)["instruments"]
        flight = panels["telemetry-flight"]
        assert flight["radar"] == (None if radar == sentinel else radar)
        assert flight["heading"] == 254.1
        if scene == "quantum":
            assert flight["alt"] is None and flight["speed"] == 0
            qt = panels["telemetry-quantum"]
            assert qt["distance"] == pytest.approx(56_644_072_600 - seq * 1_000_000)
            assert qt["eta"] == 207 and qt["qt"] == 79.4 and qt["drive"] == "TRAVELING"


def test_invalid_samples_cannot_seed_progress_or_turn_into_zero():
    sim = pytest.importorskip("NOVA_7B.sim")
    from app.services.telemetry import _make_reader
    reader = _make_reader(True)
    for seq, distance in enumerate([3.4028234663852886e38, 1000, 500]):
        frame = sim.frame(seq, "quantum")
        state = frame.vehicle.state
        state.quantum_travel.remaining_distance_m = distance
        state.shields.level = -.00001
        state.flight.instruments.heading = 3.4028234663852886e38
        frame.actor.vitals.oxygen.max = 3.4028234663852886e38
        reader.process(frame)
        assert reader.data.get("progress") == [None, 0, 50][seq]
        assert reader.data["shields"] is reader.data["heading"] is reader.data["vitals"]["oxygen"] is None


@pytest.mark.parametrize("scene", ["vuelo", "quantum", "hangar", "alerta", "a_pie"])
def test_real_7b_mapping_with_synthetic_frames(scene):
    pytest.importorskip("grpc")
    pytest.importorskip("google.protobuf")
    sim = pytest.importorskip("NOVA_7B.sim")
    from app.services.telemetry import TelemetryService, _make_reader
    service = TelemetryService("demo")
    service._reader = reader = _make_reader(True)
    reader.process(sim.frame(0, scene))
    reader.process(sim.frame(20, scene))
    panels = summary(service, INSTRUMENTS, local=True)["instruments"]
    assert panels["telemetry-pilot"]["vitals"]["oxygen"] == 98
    assert panels["telemetry-diagnostics"]["total"] == 2
    if scene == "quantum":
        assert panels["telemetry-quantum"]["progress"] > 0
        assert panels["telemetry-ship"]["faces"] == [0] * 4
    elif scene == "alerta":
        assert panels["telemetry-engineering"]["alerts"]["cool"] == "MAJOR_FLASHING"
        assert panels["telemetry-engineering"]["power"]["coolers"] is False
    elif scene == "a_pie":
        assert panels["telemetry-flight"]["speed"] is None
        assert panels["telemetry-pilot"]["motion"] == "ON_FOOT"
    elif scene == "hangar":
        assert panels["telemetry-flight"]["speed"] == 0
    else:
        assert panels["telemetry-flight"]["speed"] > 0
