from __future__ import annotations

import json
from threading import Event
from pathlib import Path

from tests.client import RevisionClient as TestClient

from app.afk import AfkController, AfkModeConflict
import pytest


def test_afk_controller_runs_repeatedly_without_browser() -> None:
    calls: list[str] = []
    completed = Event()

    def capture(key: str) -> None:
        calls.append(key)
        if len(calls) >= 2:
            completed.set()

    controller = AfkController(
        capture, min_delay_seconds=0.01, max_delay_seconds=0.01
    )
    controller.start()
    try:
        assert completed.wait(timeout=1)
    finally:
        status = controller.stop()

    assert calls[:2] == ["F2", "F2"]
    assert status["enabled"] is False


def test_afk_test_mode_cycles_without_sending_key() -> None:
    called = Event()
    controller = AfkController(
        lambda key: called.set(), min_delay_seconds=0.01, max_delay_seconds=0.01
    )
    controller.start(test_mode=True)
    try:
        assert not called.wait(timeout=0.05)
        status = controller.status()
    finally:
        controller.stop()

    assert status["enabled"] is True
    assert status["test_mode"] is True
    assert status["last_run"] is not None


def test_afk_range_can_be_reconfigured() -> None:
    controller = AfkController(lambda key: None)
    status = controller.configure_range(60, 180)

    assert status["min_delay_seconds"] == 60
    assert status["max_delay_seconds"] == 180
    assert status["interval_seconds"] == 120


def test_afk_api_can_start_report_and_stop(app_factory) -> None:
    app = app_factory(force_test_mode=True)
    with TestClient(app) as client:
        initial = client.get("/api/afk")
        started = client.put("/api/afk", json={"enabled": True})
        current = client.get("/api/afk")
        stopped = client.put("/api/afk", json={"enabled": False})

    assert initial.json()["enabled"] is False
    assert started.json()["enabled"] is True
    assert started.json()["test_mode"] is True
    assert current.json()["next_in_seconds"] > 0
    assert stopped.json()["enabled"] is False


def test_afk_api_saves_interval_in_settings(tmp_path: Path, config_path: Path, app_factory) -> None:
    buttons = tmp_path / "buttons.json"
    settings = tmp_path / "settings.json"
    buttons.write_text(config_path.read_text(encoding="utf-8"), encoding="utf-8")
    settings.write_text(json.dumps({"app": {}, "obs": {}}), encoding="utf-8")

    with TestClient(app_factory(buttons, force_test_mode=True, settings_path=settings)) as client:
        response = client.put("/api/afk/settings", json={"min_interval_seconds": 60, "max_interval_seconds": 180})
        status = client.get("/api/afk")

    assert response.status_code == 200
    assert response.json()["min_delay_seconds"] == 60
    assert response.json()["max_delay_seconds"] == 180
    assert status.json()["interval_seconds"] == 120
    assert json.loads(settings.read_text(encoding="utf-8"))["afk"] == {
        "min_interval_seconds": 60, "max_interval_seconds": 180,
    }


@pytest.mark.parametrize("minimum,maximum", [(30, 180), (60, 1801), (180, 60)])
def test_invalid_afk_range_never_changes_settings(app_factory, settings_path, minimum, maximum):
    old = settings_path.read_bytes()
    with TestClient(app_factory()) as client:
        result = client.put("/api/afk/settings", json={"min_interval_seconds": minimum, "max_interval_seconds": maximum})
    assert result.status_code == 422
    assert settings_path.read_bytes() == old


def test_forced_test_mode_cannot_start_a_live_afk_cycle(app_factory):
    application = app_factory()
    with TestClient(application) as client:
        started = client.put("/api/afk", json={"enabled": True, "test_mode": False})
        assert started.json()["test_mode"] is True
        assert client.get("/api/afk").json()["test_mode"] is True
    assert application.state.afk.status()["enabled"] is False


def test_running_afk_requires_explicit_stop_before_changing_mode():
    # Reject a misleading transition; the callback cannot affect the PC.
    controller = AfkController(lambda key: None)
    try:
        assert controller.start(test_mode=False)["test_mode"] is False
        with pytest.raises(AfkModeConflict):
            controller.start(test_mode=True)
        assert controller.status()["test_mode"] is False
    finally:
        controller.stop()


def test_afk_scheduler_uses_the_full_configured_random_range(monkeypatch):
    calls = []

    def midpoint(minimum, maximum):
        calls.append((minimum, maximum))
        return (minimum + maximum) / 2

    monkeypatch.setattr("app.afk.random.uniform", midpoint)
    controller = AfkController(lambda key: None, min_delay_seconds=60, max_delay_seconds=180)
    try:
        first = controller.start(test_mode=True)
        assert 119 <= first["next_in_seconds"] <= 120
        second = controller.configure_range(120, 300)
        assert 209 <= second["next_in_seconds"] <= 210
        assert calls == [(60, 180), (120, 300)]
    finally:
        controller.stop()
