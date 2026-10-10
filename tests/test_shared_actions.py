"""Shared core regression: temporary catalogue, inert output only."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from fastapi.testclient import TestClient
import pytest

from app.afk import AfkModeConflict
from app.cancellation import ActionCancelled
from app.services.actions import ActionError
from app.services.validation import validate_action


@pytest.mark.parametrize("button_id,expected", [
    ("landing-gear", {"button": "Landing Gear", "action_type": "hotkey", "keys": "N", "hold_ms": 0}),
    ("quantum-drive", {"button": "Quantum Drive", "action_type": "hotkey", "keys": "B", "hold_ms": 1000}),
    ("mobiglas-to-map", {"button": "MobiGlas to Map", "action_type": "macro", "steps": 2, "macro": [
        {"keys": "F1", "hold_ms": 0, "delay_after_ms": 500},
        {"keys": "F2", "hold_ms": 0, "delay_after_ms": 0},
    ]}),
    ("obs-record", {"button": "REC", "action_type": "obs", "obs_action": "toggle_recording"}),
])
def test_shared_service_and_api_have_exact_legacy_success_payloads(app_factory, button_id, expected):
    application = app_factory(force_test_mode=False)
    expected = {"ok": True, "test_mode": True, **expected}
    # No stubs needed: simulation must bypass both native executors entirely.
    assert application.state.actions.execute(button_id, test_mode=True) == expected
    with TestClient(application) as client:
        response = client.post("/api/commands", json={"button_id": button_id, "test_mode": True})
        assert response.status_code == 200
        assert response.json() == expected


def test_core_reuses_every_controller_lock_and_cancellation_instance(app_factory):
    state = app_factory().state
    core = state.actions
    assert core.config is state.config
    assert core.store is state.backup.store
    assert core.keyboard is state.keyboard
    assert core.obs is state.obs
    assert core.afk is state.afk
    assert core.stop_lock is state.stop_lock
    assert core.cancellation is state.cancellation
    assert core.keyboard.cancellation is core.obs.cancellation is core.cancellation
    assert core.afk._send_key.__self__ is core.keyboard


@pytest.mark.parametrize("button_id,kind", [("quantum-drive", "key"), ("mobiglas-to-map", "macro"), ("obs-scene", "obs")])
def test_each_real_request_dispatches_once_to_the_existing_engine(app_factory, monkeypatch, button_id, kind):
    state = app_factory(force_test_mode=False).state
    calls = []
    monkeypatch.setattr(state.keyboard, "send", lambda *args, **kwargs: calls.append(("key", args, kwargs)))
    monkeypatch.setattr(state.keyboard, "send_sequence", lambda *args, **kwargs: calls.append(("macro", args, kwargs)))
    monkeypatch.setattr(state.obs, "execute", lambda *args, **kwargs: calls.append(("obs", args, kwargs)))
    result = state.actions.execute(button_id)
    assert result["test_mode"] is False
    assert len(calls) == 1
    assert calls[0][0] == kind
    if kind == "key":
        assert calls[0][1:] == (("B",), {"hold_ms": 1000})
    elif kind == "macro":
        assert calls[0][1][0] == result["macro"]
        assert result["macro"][0]["delay_after_ms"] == 500
    else:
        assert calls[0][1:] == (("set_scene",), {"scene_name": "Test Scene", "input_name": None, "source_name": None, "visible": None})


@pytest.mark.parametrize("button_id", ["landing-gear", "mobiglas-to-map", "obs-record"])
def test_forced_service_cannot_be_bypassed_by_direct_request(app_factory, monkeypatch, button_id):
    state = app_factory(force_test_mode=True).state

    def forbidden(*args, **kwargs):
        pytest.fail("simulation reached an executor")

    monkeypatch.setattr(state.keyboard, "send", forbidden)
    monkeypatch.setattr(state.keyboard, "send_sequence", forbidden)
    monkeypatch.setattr(state.obs, "execute", forbidden)
    assert state.actions.execute(button_id, test_mode=False)["test_mode"] is True


@pytest.mark.parametrize("button_id,code,detail", [
    ("missing", 404, "Botón no encontrado."),
    ("missile-mode", 409, "Este botón está deshabilitado en la configuración."),
])
def test_core_and_api_share_legacy_error_contracts(app_factory, button_id, code, detail):
    application = app_factory()
    with pytest.raises(ActionError) as error:
        application.state.actions.execute(button_id)
    assert (error.value.status_code, error.value.detail) == (code, detail)
    with TestClient(application) as client:
        response = client.post("/api/commands", json={"button_id": button_id})
        assert response.status_code == code
        assert response.json() == {"detail": detail}


def test_all_macro_steps_are_validated_before_dispatch_even_in_future_callers(app_factory, monkeypatch):
    state = app_factory(force_test_mode=False).state
    calls = []
    monkeypatch.setattr(state.config, "get_button", lambda *args: {
        "id": "future-action", "name": "Future", "macro": [{"keys": "F1"}, {"keys": "Mouse99"}],
    })
    monkeypatch.setattr(state.keyboard, "send_sequence", calls.append)
    with pytest.raises(ActionError, match="Acción inválida") as error:
        state.actions.execute("future-action")
    assert error.value.status_code == 422
    assert calls == []


def test_unknown_action_types_never_reach_an_executor():
    with pytest.raises(ValueError):
        validate_action({"id": "bad-type", "name": "Bad", "type": "shell", "keys": "N"})


def test_bad_caller_does_not_poison_the_shared_core(app_factory, monkeypatch):
    state = app_factory(force_test_mode=False).state
    with pytest.raises(ActionError):
        state.actions.execute("missing")
    calls = []
    monkeypatch.setattr(state.keyboard, "send", lambda *args, **kwargs: calls.append(args))
    assert state.actions.execute("landing-gear")["ok"] is True
    assert calls == [("N",)]


def test_shared_macro_serializes_hotkey_without_duplicate_steps(app_factory, monkeypatch):
    state = app_factory(force_test_mode=False).state
    core = state.actions
    paused, release = Event(), Event()
    calls, waits = [], []
    monkeypatch.setattr(state.keyboard, "_send_locked", lambda key, hold_ms=0: calls.append((key, hold_ms)))

    def wait(seconds):
        waits.append(seconds)
        paused.set()
        assert release.wait(2)

    monkeypatch.setattr(state.keyboard, "_wait", wait)
    with ThreadPoolExecutor(max_workers=2) as pool:
        macro = pool.submit(core.execute, "mobiglas-to-map")
        try:
            assert paused.wait(2)
            key = pool.submit(core.execute, "quantum-drive")
        finally:
            release.set()
        assert macro.result(timeout=2)["steps"] == 2
        assert key.result(timeout=2)["hold_ms"] == 1000
    assert waits == [0.5]
    assert calls == [("F1", 0), ("F2", 0), ("B", 1000)]


def test_shared_cancel_interrupts_macro_and_never_replays_it(app_factory, monkeypatch):
    state = app_factory(force_test_mode=False).state
    paused, calls = Event(), []
    original_wait = state.keyboard._wait
    monkeypatch.setattr(state.keyboard, "_send_locked", lambda key, hold_ms=0: calls.append(key))

    def wait(seconds):
        paused.set()
        original_wait(10)

    monkeypatch.setattr(state.keyboard, "_wait", wait)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(state.actions.execute, "mobiglas-to-map")
        try:
            assert paused.wait(2)
        finally:
            assert state.actions.cancel() == {"ok": True, "afk_stopped": True, "pending_cancelled": True}
        with pytest.raises(ActionError) as error:
            future.result(timeout=2)
        assert error.value.status_code == 409
    state.actions.execute("landing-gear")
    assert calls == ["F1", "N"]


def test_shared_cancel_attempts_all_drains_and_preserves_quarantine(app_factory, monkeypatch):
    state = app_factory(force_test_mode=False).state
    calls = []

    def failing():
        calls.append("keyboard")
        raise RuntimeError("inert release failure")

    monkeypatch.setattr(state.afk, "stop", lambda: calls.append("afk"))
    monkeypatch.setattr(state.keyboard, "drain", failing)
    monkeypatch.setattr(state.obs, "drain", lambda: calls.append("obs"))
    with pytest.raises(RuntimeError, match="Parada incompleta"):
        state.actions.cancel()
    assert calls == ["afk", "keyboard", "obs"]
    assert state.cancellation.blocked is True
    with pytest.raises(ActionError) as error:
        state.actions.execute("landing-gear")
    assert error.value.status_code == 409
    assert state.actions.execute("obs-record", test_mode=True)["test_mode"] is True


def test_shared_afk_keeps_conflict_and_explicit_stop_policy(app_factory):
    state = app_factory(force_test_mode=False).state
    try:
        assert state.actions.set_afk(enabled=True)["test_mode"] is False
        with pytest.raises(AfkModeConflict):
            state.actions.set_afk(enabled=True, test_mode=True)
        state.actions.cancel()
        assert state.actions.set_afk(enabled=True, test_mode=True)["test_mode"] is True
    finally:
        state.actions.cancel(resume=False)
    assert state.cancellation.blocked is True


def test_shared_core_uses_only_server_catalogue_not_extra_wire_keys(app_factory, monkeypatch):
    application = app_factory(force_test_mode=False)
    calls = []
    monkeypatch.setattr(application.state.keyboard, "send", lambda *args, **kwargs: calls.append(args))
    with TestClient(application) as client:
        result = client.post("/api/commands", json={"button_id": "landing-gear", "keys": "X", "macro": [{"keys": "Q"}]})
        assert result.status_code == 200
        assert result.json()["keys"] == "N"
    assert calls == [("N",)]


def test_core_and_http_use_profile_scoped_ids_without_global_navigation(app_factory):
    application = app_factory()
    core = application.state.actions
    assert core.execute("salvage-mode", profile_id="vulture")["button"] == "Salvage"
    with pytest.raises(ActionError) as error:
        core.execute("salvage-mode", profile_id="prospector")
    assert error.value.status_code == 404
    assert core.execute("landing-gear")["button"] == "Landing Gear"


def test_existing_command_schema_has_no_new_required_fields(app_factory):
    with TestClient(app_factory()) as client:
        schema = client.get("/openapi.json").json()["components"]["schemas"]["CommandRequest"]
        assert schema["required"] == ["button_id"]
        assert set(schema["properties"]) == {"button_id", "profile_id", "test_mode"}
        assert schema["properties"]["profile_id"]["default"] == "default"
        assert schema["properties"]["test_mode"]["default"] is False
