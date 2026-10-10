from concurrent.futures import ThreadPoolExecutor
import json
from threading import Event
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest

from app.afk import AfkController
from app.cancellation import ActionCancelled, Cancellation
from app.keyboard import KeyboardSender, press_and_release
from app.obs import ObsController


class InertKeyboard:
    def __init__(self):
        self.events = []
        self.pressed = Event()

    def press(self, key):
        self.events.append(("press", key))
        self.pressed.set()

    def release(self, key):
        self.events.append(("release", key))


def test_every_pressed_key_is_released_after_hold_cancellation():
    fake = InertKeyboard()

    def cancelled(seconds):
        if seconds is None:
            raise ActionCancelled("inert cancellation")

    with pytest.raises(ActionCancelled):
        press_and_release(fake, ["ctrl", "n"], cancelled)
    assert fake.events == [("press", "ctrl"), ("press", "n"), ("release", "n"), ("release", "ctrl")]


def test_failed_press_still_attempts_release_and_never_skips_other_keys():
    fake = InertKeyboard()

    def partial_press(key):
        fake.events.append(("press", key))
        if key == "n":
            raise OSError("inert partial press")

    fake.press = partial_press
    with pytest.raises(OSError):
        press_and_release(fake, ["ctrl", "n"], lambda seconds: None)
    assert fake.events[-2:] == [("release", "n"), ("release", "ctrl")]


def test_release_failure_does_not_skip_modifiers_and_can_be_retried():
    fake = InertKeyboard()
    sender = KeyboardSender()
    failures = {"n"}

    def release(key):
        fake.events.append(("release", key))
        if key in failures:
            failures.remove(key)
            raise OSError("inert release failure")

    fake.release = release
    with pytest.raises(RuntimeError, match="liberar"):
        press_and_release(fake, ["ctrl", "n"], lambda seconds: None, lambda key: sender._remember_unreleased(fake, key))
    assert fake.events[-1] == ("release", "ctrl")
    assert len(sender._unreleased) == 1
    assert sender.cancellation.blocked is True
    sender.drain()
    assert sender._unreleased == []
    assert fake.events[-1] == ("release", "n")


def test_cancellation_interrupts_hold_and_invalidates_a_queued_hotkey(monkeypatch):
    sender = KeyboardSender()
    fake = InertKeyboard()
    queued = Event()
    original_token = sender.cancellation.token
    count = 0

    def capture_token():
        nonlocal count
        token = original_token()
        count += 1
        if count == 2:
            queued.set()
        return token

    monkeypatch.setattr(sender.cancellation, "token", capture_token)
    monkeypatch.setattr(sender, "_send_locked", lambda combo, hold_ms=0: press_and_release(fake, [combo], lambda seconds: sender._wait(hold_ms / 1000 if seconds is None else seconds)))
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(sender.send, "N", 5000)
        second = None
        try:
            assert fake.pressed.wait(2)
            second = pool.submit(sender.send, "Q")
            assert queued.wait(2)
        finally:
            sender.cancellation.block()
        for future in (first, second):
            assert future is not None
            with pytest.raises(ActionCancelled):
                future.result(timeout=2)
    sender.drain()
    assert fake.events == [("press", "N"), ("release", "N")]


def test_cancelled_macro_does_not_resume_its_remaining_steps(monkeypatch):
    sender = KeyboardSender()
    paused = Event()
    events = []
    original_wait = sender._wait

    def pause(seconds):
        paused.set()
        original_wait(seconds)

    monkeypatch.setattr(sender, "_wait", pause)
    monkeypatch.setattr(sender, "_send_locked", lambda key, hold_ms=0: events.append(key))
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(sender.send_sequence, [{"keys": "F1", "delay_after_ms": 10000}, {"keys": "F2"}])
        try:
            assert paused.wait(2)
        finally:
            sender.cancellation.block()
        with pytest.raises(ActionCancelled):
            future.result(timeout=2)
    sender.drain()
    sender.cancellation.resume()
    sender.send("N")
    assert events == ["F1", "N"]


def test_invalid_late_macro_step_is_rejected_before_any_step(monkeypatch):
    sender = KeyboardSender()
    events = []
    monkeypatch.setattr(sender, "_send_locked", lambda key, hold_ms=0: events.append(key))
    with pytest.raises(ValueError):
        sender.send_sequence([{"keys": "F1"}, {"keys": "Mouse99"}])
    assert events == []


def test_afk_real_cycle_rejects_simulation_then_explicit_stop_allows_it(app_factory):
    application = app_factory(force_test_mode=False)
    with TestClient(application) as client:
        assert client.put("/api/afk", json={"enabled": True, "test_mode": False}).json()["test_mode"] is False
        rejected = client.put("/api/afk", json={"enabled": True, "test_mode": True})
        assert rejected.status_code == 409
        assert "Detén" in rejected.json()["detail"]
        assert client.post("/api/actions/cancel").status_code == 200
        assert client.get("/api/afk").json()["enabled"] is False
        assert client.put("/api/afk", json={"enabled": True, "test_mode": True}).json()["test_mode"] is True


def test_forced_afk_service_itself_never_enters_live_mode():
    calls = []
    controller = AfkController(calls.append, force_test_mode=True)
    try:
        assert controller.start(test_mode=False)["test_mode"] is True
    finally:
        controller.stop()
    assert calls == []


def test_forced_server_services_are_inert_even_when_called_directly(app_factory):
    application = app_factory(force_test_mode=True)
    # The harness's low-level sender and ReqClient would raise if reached.
    application.state.keyboard.send("N", hold_ms=1000)
    application.state.keyboard.send_sequence([{"keys": "F1", "delay_after_ms": 500}, {"keys": "F2"}])
    assert application.state.obs.execute("start_recording")["test_mode"] is True


def test_cancelled_request_generation_cannot_be_used_after_output_resumes():
    cancellation = Cancellation()
    old = cancellation.token()
    cancellation.block()
    cancellation.resume()
    with pytest.raises(ActionCancelled):
        with cancellation.request_token(old):
            pytest.fail("obsolete command")
    assert not cancellation.token().is_set()


def test_incomplete_stop_keeps_output_blocked_until_confirmed_retry(app_factory, monkeypatch):
    application = app_factory(force_test_mode=False)
    with TestClient(application) as client:
        with monkeypatch.context() as context:
            context.setattr(application.state.keyboard, "drain", lambda: (_ for _ in ()).throw(RuntimeError("inert drain failure")))
            failed = client.post("/api/actions/cancel")
            assert failed.status_code == 503
            assert client.get("/api/status").json()["action_output_blocked"] is True
            assert client.post("/api/commands", json={"button_id": "landing-gear"}).status_code == 409
            assert client.post("/api/commands", json={"button_id": "landing-gear", "test_mode": True}).status_code == 200
        assert client.post("/api/actions/cancel").status_code == 200
        assert client.get("/api/status").json()["action_output_blocked"] is False


def test_command_accepted_before_cancel_cannot_escape_after_lookup_finishes(app_factory, monkeypatch):
    application = app_factory(force_test_mode=False)
    entered, release = Event(), Event()
    original_lookup = application.state.config.get_button
    events = []

    def delayed_lookup(profile, button):
        entered.set()
        assert release.wait(2)
        return original_lookup(profile, button)

    monkeypatch.setattr(application.state.config, "get_button", delayed_lookup)
    monkeypatch.setattr(application.state.keyboard, "send", lambda *args, **kwargs: events.append(args))
    with TestClient(application) as client, ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(client.post, "/api/commands", json={"button_id": "landing-gear"})
        try:
            assert entered.wait(2)
            assert client.post("/api/actions/cancel").status_code == 200
        finally:
            release.set()
        assert future.result(timeout=2).status_code == 409
    assert events == []


def test_cancel_is_not_starved_by_the_command_worker_pool(app_factory, monkeypatch):
    application = app_factory(force_test_mode=False)
    entered = Event()

    def long_inert_hold(*args, **kwargs):
        entered.set()
        application.state.keyboard._wait(5)

    monkeypatch.setattr(application.state.keyboard, "_send_locked", long_inert_hold)

    async def single_worker():
        import anyio
        anyio.to_thread.current_default_thread_limiter().total_tokens = 1

    with TestClient(application) as client, ThreadPoolExecutor(max_workers=1) as pool:
        client.portal.call(single_worker)
        command = pool.submit(client.post, "/api/commands", json={"button_id": "quantum-drive"})
        try:
            assert entered.wait(2)
            assert client.post("/api/actions/cancel").status_code == 200
        finally:
            application.state.cancellation.block()
        assert command.result(timeout=2).status_code == 409


def test_obs_pending_mutation_is_not_sent_after_cancelled_status_query(settings_path, monkeypatch):
    data = json.loads(settings_path.read_text(encoding="utf-8"))
    data["obs"]["enabled"] = True
    settings_path.write_text(json.dumps(data), encoding="utf-8")
    cancellation = Cancellation()
    obs = ObsController(settings_path, cancellation)
    entered, release = Event(), Event()
    calls = []

    class InertObs:
        def get_record_status(self):
            calls.append("status")
            entered.set()
            assert release.wait(2)
            return SimpleNamespace(output_active=True)

        def stop_record(self):
            calls.append("stop")

    monkeypatch.setattr("obsws_python.ReqClient", lambda **kwargs: InertObs())
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(obs.execute, "toggle_recording")
        try:
            assert entered.wait(2)
            cancellation.block()
        finally:
            release.set()
        with pytest.raises(ActionCancelled):
            future.result(timeout=2)
    obs.drain()
    assert calls == ["status"]
