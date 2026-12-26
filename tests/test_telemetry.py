"""7C.1: no real game, transport, native actions, credentials or profiles."""
import asyncio
from datetime import datetime, timezone
import json
from types import SimpleNamespace
import warnings

from fastapi.testclient import TestClient
import pytest

from app.main import create_app
from app.services import telemetry
from app.services.telemetry import TelemetryService


def test_default_off_never_loads_reader_or_prompts(app_factory, monkeypatch):
    def forbidden(*args):
        pytest.fail("Unexpected SDK, simulator or console use")

    for name in ("_make_reader", "_start_simulator", "console_passphrase"):
        monkeypatch.setattr(telemetry, name, forbidden)
    app = app_factory()
    with TestClient(app) as client:
        assert app.state.telemetry.snapshot()["status"] == "DISABLED"
        assert app.state.telemetry._task is None
        assert "telemetry" not in client.get("/api/status").json()
        assert client.get("/api/telemetry").status_code == 404
        assert client.get("/api/telemetry/snapshot").status_code == 404
    assert app.state.telemetry.snapshot()["data"] == {}


def test_unknown_mode_is_rejected():
    with pytest.raises(ValueError):
        TelemetryService("other")


@pytest.mark.parametrize("key", [None, "", "x" * 129, "line\nbreak", "ñ", "\0"])
def test_invalid_passphrase_never_starts_a_task(key):
    service = TelemetryService("live", passphrase=key)
    service.start()
    assert service.snapshot()["status"] == "AUTH"
    assert service._passphrase is None and service._task is None


def test_console_rejects_redirection_and_echo_fallback(monkeypatch):
    def unsafe(prompt):
        warnings.warn("echo fallback", telemetry.getpass.GetPassWarning)
        pytest.fail("must not read an echoed key")

    monkeypatch.setattr(telemetry.getpass, "getpass", unsafe)
    monkeypatch.setattr(telemetry.sys, "stdin", SimpleNamespace(isatty=lambda: True))
    assert telemetry.console_passphrase() is None
    monkeypatch.setattr(telemetry.sys, "stdin", SimpleNamespace(isatty=lambda: False))
    monkeypatch.setattr(telemetry.getpass, "getpass", lambda _: pytest.fail("unexpected prompt"))
    assert telemetry.console_passphrase() is None


@pytest.mark.parametrize("error,expected", [
    (ImportError, "UNAVAILABLE"), (FileNotFoundError, "UNAVAILABLE"), (RuntimeError, "ERROR")
])
def test_failed_setup_keeps_app_available(config_path, settings_path, monkeypatch, caplog, error, expected):
    def fail(demo):
        raise error("private-metadata")

    monkeypatch.setattr(telemetry, "_make_reader", fail)
    service = TelemetryService("live", passphrase="private-metadata")
    app = create_app(config_path, True, settings_path=settings_path, telemetry=service)
    with TestClient(app) as client:
        client.portal.call(asyncio.wait_for, service._task, 4)
        assert service.snapshot()["status"] == expected
        assert not service.snapshot()["data"]
        assert client.get("/api/profiles").status_code == 200
        assert client.get("/api/mfd/widget-types").status_code == 200
        assert client.get("/api/status").json()["force_test_mode"] is True
    assert "private-metadata" not in caplog.text


class FakeReader:
    def __init__(self):
        self.calls = []
        self.status = "STARTING"
        self.received_at = "2026-01-01T12:00:00+00:00"
        self.data = {"seq": "0", "faces": [0, 80], "speed": 0}
        self.closed = False

    def snapshot(self):
        return dict(status=self.status, data=self.data, matches=["personal"], config="ok",
                    count=6, hz=20, age=0, total=3, attempts=1)

    async def run(self, key, port):
        self.calls.append((key, port))
        self.status = "LIVE"
        try:
            await asyncio.Event().wait()
        finally:
            self.closed = True


async def wait_for_stream(service):
    async with asyncio.timeout(4):
        while service.snapshot()["status"] != "LIVE":
            await asyncio.sleep(.01)


@pytest.mark.parametrize("locked,local_test", [(False, False), (True, False), (False, True)])
def test_live_controls_independent_from_read_only_stream(
    config_path, settings_path, monkeypatch, locked, local_test
):
    reader = FakeReader()
    monkeypatch.setattr(telemetry, "_make_reader", lambda demo: reader)
    service = TelemetryService("live", passphrase="fixture-only")
    app = create_app(config_path, locked, settings_path=settings_path, telemetry=service, telemetry_lan=True)
    calls = []
    monkeypatch.setattr(app.state.keyboard, "send", lambda *a, **kw: calls.append("key"))
    monkeypatch.setattr(app.state.keyboard, "send_sequence", lambda *a, **kw: calls.append("macro"))
    monkeypatch.setattr(app.state.obs, "execute", lambda *a, **kw: calls.append("obs"))
    # AFK captures the original bound method during construction. Stub it separately.
    monkeypatch.setattr(app.state.afk, "_send_key", lambda key: calls.append("cycle"))
    initial = app.state.backup.store.revision()
    simulated = locked or local_test
    with TestClient(app, base_url="http://192.168.1.2:8765", client=("192.168.1.9", 51111)) as client:
        client.portal.call(wait_for_stream, service)
        assert client.get("/api/status").json()["force_test_mode"] is locked
        for speed in (0, 150):
            reader.data["speed"] = speed
            assert client.get("/api/mfd/telemetry").json()["data"]["speed"] == speed
        assert not calls and not client.get("/api/afk").json()["enabled"]
        for button_id in ("landing-gear", "mobiglas-to-map", "obs-record"):
            command = client.post("/api/commands", json={"button_id": button_id, "test_mode": local_test})
            assert command.json()["test_mode"] is simulated
        assert calls == ([] if simulated else ["key", "macro", "obs"])
        started = client.put("/api/afk", json={"enabled": True, "test_mode": local_test}).json()
        assert started["enabled"] and started["test_mode"] is simulated
        reader.status = "STALE"
        assert client.get("/api/mfd/telemetry").json()["status"] == "STALE"
        assert client.get("/api/afk").json()["enabled"]
        assert client.post("/api/actions/cancel").json()["afk_stopped"]
        assert not client.get("/api/afk").json()["enabled"]
        assert calls == ([] if simulated else ["key", "macro", "obs"])
    assert reader.closed and len(reader.calls) == 1
    assert app.state.backup.store.revision() == initial


def test_live_single_reader_does_not_affect_deck_mfd_or_backups(
    config_path, settings_path, monkeypatch, caplog
):
    reader = FakeReader()
    monkeypatch.setattr(telemetry, "_make_reader", lambda demo: reader if not demo else pytest.fail())
    service = TelemetryService("live", passphrase="private-key")
    app = create_app(config_path, True, settings_path=settings_path, telemetry=service)
    store = app.state.backup.store
    initial = store.revision()
    calls = []
    for method in ("execute", "set_afk"):
        monkeypatch.setattr(app.state.actions, method, lambda *a, **kw: calls.append("action"))
    with TestClient(app) as client:
        client.portal.call(wait_for_stream, service)
        client.portal.call(service.start)
        first = client.portal.call(service.snapshot)
        assert first["data"]["speed"] == 0 and first["source"] == "SC"
        first["data"]["faces"].clear()
        assert client.portal.call(service.snapshot)["data"]["faces"] == [0, 80]
        assert "matches" not in first and "config" not in first
        assert "private-key" not in json.dumps(first)
        for path in ("/api/status", "/api/profiles", "/api/mfd/widget-types", "/api/backup/export"):
            result = client.get(path)
            assert result.status_code == 200
            assert "private-key" not in result.text and "receivedAt" not in result.text
        assert reader.calls == [("private-key", 2942)]
        assert service._passphrase is None
        assert not calls
    assert reader.closed and service.snapshot()["status"] == "STOPPED"
    assert service.snapshot()["data"] == {} and service._task is None
    assert store.revision() == initial
    assert not list(store.backups_dir.glob("*.json"))
    assert "private-key" not in caplog.text


def test_demo_uses_its_own_port_and_stops_with_reader(monkeypatch):
    reader = FakeReader()
    closed = []

    async def simulate(key, scene):
        assert scene == "vuelo"
        assert key and key != "real-key"
        return SimpleNamespace(stop=stop), 45678

    async def stop(grace):
        closed.append(grace)

    monkeypatch.setattr(telemetry, "_make_reader", lambda demo: reader if demo else pytest.fail())
    monkeypatch.setattr(telemetry, "_start_simulator", simulate)

    async def scenario():
        service = TelemetryService("demo", passphrase="real-key")
        service.start()
        try:
            await wait_for_stream(service)
            assert reader.calls[0][1] == 45678
            assert service.snapshot()["source"] == "DEMO"
            reader.status = "STALE"
            view = service.snapshot()
            assert view["data"] == {} and view["receivedAt"] is None
            assert view["hz"] is None and view["count"] is None
        finally:
            await service.stop()
            await service.stop()
        assert closed == [0] and reader.closed

    asyncio.run(scenario())


def test_shutdown_during_demo_startup_closes_listener(monkeypatch):
    reader = FakeReader()
    closed = []

    async def scenario():
        opening, ready = asyncio.Event(), asyncio.Event()

        async def simulate(key, scene):
            assert scene == "vuelo"
            opening.set()
            await ready.wait()
            return SimpleNamespace(stop=stop), 45678

        async def stop(grace):
            closed.append(grace)

        monkeypatch.setattr(telemetry, "_make_reader", lambda demo: reader)
        monkeypatch.setattr(telemetry, "_start_simulator", simulate)
        service = TelemetryService("demo")
        service.start()
        await asyncio.wait_for(opening.wait(), 4)
        closing = asyncio.create_task(service.stop())
        await asyncio.sleep(0)
        ready.set()
        await asyncio.wait_for(closing, 4)
        assert not reader.calls and closed == [0]
        assert service.snapshot()["status"] == "STOPPED"

    asyncio.run(scenario())


@pytest.mark.parametrize("reason", ["AUTH", "DENIED", "SCHEMA", "ERROR"])
def test_terminated_reader_drops_all_data_without_retry(monkeypatch, caplog, reason):
    reader = FakeReader()

    async def finish(key, port):
        reader.calls.append(port)
        if reason == "ERROR":
            raise RuntimeError(key)
        reader.status = reason

    reader.run = finish
    monkeypatch.setattr(telemetry, "_make_reader", lambda demo: reader)

    async def scenario():
        service = TelemetryService("live", passphrase="secret-value")
        service.start()
        await asyncio.wait_for(service._task, 4)
        service.start()
        assert reader.calls == [2942]
        assert service.snapshot()["status"] == reason
        assert service.snapshot()["data"] == {}
        await service.stop()

    asyncio.run(scenario())
    assert "secret-value" not in caplog.text


def test_7b_mapping_without_network_or_personal_profiles(caplog):
    pytest.importorskip("grpc")
    pytest.importorskip("google.protobuf")
    sim = pytest.importorskip("NOVA_7B.sim")
    reader = telemetry._make_reader(True)
    now = [0.]
    reader.clock = lambda: now[0]
    assert reader.local is None
    frame = sim.frame(1, "quantum")
    frame.actor.state.player_name = "hidden-player"
    frame.actor.state.uec_balance = 78912345
    frame.game.debug.shard_id = "hidden-shard"
    reader.process(frame)
    first = reader.received_at
    assert datetime.fromisoformat(first).tzinfo == timezone.utc
    assert reader.data["progress"] == 0 and reader.data["speed"] == 0
    assert all(k not in json.dumps(reader.snapshot()) for k in ("hidden-player", "78912345", "hidden-shard"))
    now[0] = 1
    reader.process(frame)
    assert reader.total == 1 and reader.received_at == first
    now[0] = 3
    assert reader.snapshot()["status"] == "STALE" and reader.snapshot()["data"] == {}
    for _ in range(3):
        reader.reset("OFFLINE")
        reader.reset("CONNECTING")
    assert caplog.text.count("Sin lecturas de telemetría") == 1
    assert reader.received_at is None
    reader.process(sim.frame(2, "a_pie"))
    assert "speed" not in reader.data and "ship" not in reader.data
    reader.reset("STALE")
    assert caplog.text.count("Sin lecturas de telemetría") == 2
