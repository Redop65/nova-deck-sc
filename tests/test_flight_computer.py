"""7C.8A. Synthetic frames only: no game, credentials, network or actions."""
import pytest

from app.services.flight_computer import FlightComputer, Sample
from app.services.telemetry import TelemetryService, _make_reader
from tests.test_mfd_telemetry import PATH, local_client, seed, snapshot


@pytest.fixture
def frame():
    pytest.importorskip("grpc")
    sim = pytest.importorskip("NOVA_7B.sim")

    def make(i, scene="vuelo"):
        f = sim.frame(i, scene)
        f.header.game_time_unix_ms = 1_700_000_000_000 + i * 50
        if scene == "vuelo":
            t = i / 20
            ins = f.vehicle.state.flight.instruments
            ins.speed = 100 - 2 * t
            ins.vertical_speed_indicator = -4
            ins.radar_altitude = 120 - 4 * t
            ins.heading = (359 + 2 * t) % 360
            ins.hydrogen_fuel = .8 - .00002 * t
        return f

    return make


@pytest.fixture
def reader(frame):
    r = _make_reader(True)
    r.now = 0.
    r.clock = lambda: r.now
    return r


def test_sdk_projection_and_missing_optional_fields(reader, frame):
    f = frame(0)
    flight = f.vehicle.state.flight
    flight.settings.ifcs_esp.enabled = True
    flight.settings.ifcs_core.active = True
    flight.settings.ifcs_spacebreak_enables_boost = True
    flight.instruments.boost.output = .5
    flight.instruments.boost.critical = True
    flight.state.transformation = 2
    reader.process(f)
    m = reader.flight.report.measured
    assert m["settings"]["ifcs_esp"] == {"enabled": True, "active": False}
    assert m["settings"]["ifcs_core"] == {"enabled": False, "active": True}
    assert m["settings"]["ifcs_g_safe"] is None
    assert m["settings"]["ifcs_spacebreak_enables_boost"] is True
    assert m["transformation"] == "DEPLOYING" and m["gear"] == "RETRACTED"
    assert m["boostOutput"] == .5 and m["boostCritical"] and not m["boostEngaged"]
    assert m["peakG"] == pytest.approx(3.4)
    assert m["quantumFraction"] == pytest.approx(.789)
    assert m["altitudeM"] == 5100
    f = frame(1)
    flight = f.vehicle.state.flight
    for key in ("boost", "altitude", "quantum_fuel", "g_meter"):
        flight.instruments.ClearField(key)
    flight.ClearField("state")
    reader.process(f)
    m = reader.flight.report.measured
    for key in ("boostEngaged", "settings", "quantumFraction", "altitudeM", "peakG",
                "transformation", "landed", "gear", "vtol"):
        assert m[key] is None


def test_known_trajectory_and_north_crossing(reader, frame):
    for i in range(20):
        reader.process(frame(i))
    assert reader.flight.report.calculated["speedChangeMps2"] is None
    reader.process(frame(20))
    report = reader.flight.report
    assert (report.clock, report.span_ms, report.samples) == ("game", 1000, 21)
    assert report.calculated == dict(speedChangeMps2=-2, headingRateDegS=2, meanVerticalMps=-4,
                                     terrainClosureMps=4, segmentDistanceM=99, hydrogenPctPerMin=None)
    assert report.estimated == dict(terrainSeconds=29, stopSeconds=49, stopDistanceM=2401,
                                    hydrogenSeconds=None)
    reader.process(frame(20))
    assert reader.flight.report is report


@pytest.mark.parametrize("radar", [float("nan"), float("inf"), 3.4e38, -1, 0])
def test_bad_channels_do_not_poison_other_metrics(reader, frame, radar):
    for i in range(21):
        f = frame(i)
        if i == 10:
            ins = f.vehicle.state.flight.instruments
            ins.radar_altitude, ins.heading, ins.hydrogen_fuel = radar, 361, 1.1
        reader.process(f)
        if i == 10:
            m = reader.flight.report.measured
            assert m["radarM"] == (0 if radar == 0 else None)
            assert m["headingDeg"] is m["hydrogenFraction"] is None
    r = reader.flight.report
    assert r.calculated["terrainClosureMps"] is r.calculated["headingRateDegS"] is None
    assert r.estimated["terrainSeconds"] is None and r.estimated["stopSeconds"] == 49


def test_inconsistent_motion_never_predicts_landing_or_stopping(reader, frame):
    for i in range(21):
        f = frame(i)
        ins = f.vehicle.state.flight.instruments
        ins.vertical_speed_indicator = 0
        ins.heading = (1 - i / 10) % 360
        if i == 20:
            ins.speed += .15
        reader.process(f)
    report = reader.flight.report
    assert report.calculated["headingRateDegS"] == -2
    assert report.calculated["terrainClosureMps"] == 4
    assert all(v is None for v in report.estimated.values())


@pytest.mark.parametrize("change", ["refuel", "boost", "drop", "empty"])
def test_fuel_uses_raw_precision_then_invalidates(reader, frame, change):
    for i in range(300):
        reader.process(frame(i))
    assert reader.flight.report.estimated["hydrogenSeconds"] is None
    reader.process(frame(300))
    assert reader.data["h2"] == 80  # rounded 7B display has not moved
    assert reader.flight.report.calculated["hydrogenPctPerMin"] == pytest.approx(.12, abs=.0001)
    assert reader.flight.report.estimated["hydrogenSeconds"] == pytest.approx(39985, rel=.001)
    f = frame(301)
    ins = f.vehicle.state.flight.instruments
    if change == "boost":
        ins.boost.engaged = True
    else:
        ins.hydrogen_fuel = {"refuel": .9, "drop": .6, "empty": 0}[change]
    reader.process(f)
    assert reader.flight.report.calculated["hydrogenPctPerMin"] is None
    assert reader.flight.report.estimated["hydrogenSeconds"] is None


@pytest.mark.parametrize("change", ["ship", "seat", "event", "arrival", "clock", "rewind",
                                    "gap", "sequence", "quantum", "hangar", "reset"])
def test_new_segment_never_reuses_trends(reader, frame, change):
    for i in range(21):
        reader.process(frame(i))
    f = frame(21, change if change in {"quantum", "hangar"} else "vuelo")
    if change == "ship":
        f.vehicle.state.class_name = "MISC_Hull_C"
    elif change == "seat":
        f.actor.state.seat_name = "copilot"
    elif change == "event":
        f.events.events.add(type=3)
    elif change == "arrival":
        reader.now = 1.2
    elif change == "clock":
        f.header.game_time_unix_ms = 0
    elif change == "rewind":
        f.header.game_time_unix_ms -= 100
    elif change == "gap":
        f.header.game_time_unix_ms += 1500
    elif change == "sequence":
        f.header.sequence += 1
    elif change == "reset":
        reader.reset("OFFLINE")
        assert reader.flight.report is None
    reader.process(f)
    report = reader.flight.report
    assert report.samples == 1 and report.span_ms == 0
    assert all(v is None for v in (*report.calculated.values(), *report.estimated.values()))


@pytest.mark.parametrize("scene", ["hangar", "quantum", "a_pie", "menu", "missing", "loading"])
def test_no_projection_outside_flight(reader, frame, scene):
    reader.process(frame(0))
    for i in range(1, 23):
        f = frame(i, scene)
        if scene == "menu":
            f.game.menu_open = True
        elif scene == "missing":
            f.vehicle.state.flight.ClearField("instruments")
        elif scene == "loading":
            f.game.state = 2
        reader.process(f)
    report = reader.flight.report
    if scene in {"hangar", "quantum"}:
        assert all(v is None for v in (*report.calculated.values(), *report.estimated.values()))
    else:
        assert report is None


@pytest.mark.parametrize("step,count", [(10, 1201), (50, 601)])
def test_history_bounded_by_count_and_duration(step, count):
    computer = FlightComputer()
    for i in range(1350):
        point = Sample(i * step, 10, 0, None, None, 1)
        computer.update(point, sequence=i, arrival=i * step / 1000, context=(), clock="game",
                        measured={"landed": False, "drive": "IDLE"})
    assert computer.report.samples == count
    assert computer.report.span_ms == (count - 1) * step
    assert computer.report.calculated["segmentDistanceM"] == pytest.approx(10 * 1349 * step / 1000)
    assert computer.report.estimated["hydrogenSeconds"] is None


def test_monotonic_fallback_and_irregular_intervals(reader, frame):
    for i, ms in enumerate((0, 100, 1000)):
        reader.now = ms / 1000
        f = frame(i)
        f.header.game_time_unix_ms = 0
        ins = f.vehicle.state.flight.instruments
        ins.vertical_speed_indicator = ms / 100
        ins.heading = 180 if i else 0
        reader.process(f)
    assert reader.flight.report.clock == "monotonic"
    assert reader.flight.report.calculated["meanVerticalMps"] == 5
    assert reader.flight.report.calculated["headingRateDegS"] is None


def test_opt_in_http_independent_read_only_and_fresh(reader, frame, app_factory, monkeypatch):
    app = app_factory()
    seed(app)
    initial = snapshot(app)
    service = TelemetryService("demo")
    monkeypatch.setattr(service, "start", lambda: None)
    service._reader = reader
    app.state.telemetry = service
    for i in range(21):
        f = frame(i)
        f.vehicle.state.name = f.actor.state.seat_name = "private-value"
        reader.process(f)
    service.snapshot(flight=True)["flight"].measured.clear()
    with local_client(app) as client, monkeypatch.context() as guard:
        for method in ("cancel", "execute", "set_afk"):
            guard.setattr(app.state.actions, method, lambda *a, **kw: pytest.fail("action"))
        original = client.get(PATH).json()
        assert "flight" not in original
        url = PATH + "?flight=1"
        for _ in range(3):
            result = client.get(url)
            assert "no-store" in result.headers["cache-control"]
            assert "private-value" not in result.text and "seq" not in result.text
            data = result.json()
            report = data.pop("flight")
            assert data == original and data["source"] == "DEMO"
            assert report["samples"] == 21 and report["measured"]["speedMps"] == 98
            assert report["estimated"]["stopSeconds"] == 49
        assert client.post(url).status_code == 405
        assert client.get(url, headers={"Origin": "https://external.invalid"}).status_code == 404
        reader.now = 1.1
        assert "flight" not in client.get(url).json()
        assert client.get(PATH).json()["status"] == "LIVE"
        reader.now = 3
        assert client.get(url).json() == {"source": "DEMO", "status": "STALE", "data": {}}
        assert snapshot(app) == initial


def test_projection_error_isolated_from_existing_reader(frame, monkeypatch, caplog):
    def fail(*args):
        raise ValueError("private-value")

    monkeypatch.setattr("app.services.flight_reader.read_flight", fail)
    r = _make_reader(True)
    for i in range(2):
        r.process(frame(i))
    assert r.flight.report is None and r.snapshot()["status"] == "LIVE"
    assert r.data["speed"] == 99.9 and r.data["gear"] == "RETRACTED"
    assert "private-value" not in caplog.text
