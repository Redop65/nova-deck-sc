"""Shell contracts and inert backend regressions. No real configs or executors."""
from pathlib import Path
import re

from fastapi.testclient import TestClient
import pytest

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "frontend/assets"


def test_shell_and_views_have_no_execution_or_configuration_dependencies():
    for relative in ("shell/controller.js", "views/deck.js", "views/mfd.js", "core/navigation.js"):
        source = (ASSETS / relative).read_text(encoding="utf-8")
        assert not re.search(r"(?:requestJson|fetch|WebSocket|setInterval|setTimeout|eval)\(", source)
        assert "/api/" not in source
        assert "ActionClient" not in source
        assert "innerHTML" not in source
        assert not re.search(r"addEventListener\([\"']storage", source)


def test_additive_mfd_markup_has_recovery_selector_and_no_fictitious_telemetry(app_factory):
    with TestClient(app_factory()) as client:
        response = client.get("/")
        assert response.headers["cache-control"] == "no-cache, must-revalidate"
        html = response.text
        assert 'id="mode-deck"' in html and 'id="mode-mfd"' in html
        assert 'id="mfd-view"' in html and 'id="mfd-workspace"' in html
        assert "EN DESARROLLO" in html and "Sin telemetría" in html
        assert 'id="mfd-widget-grid"' in html
        assert 'aria-controls="deck-view editor-view"' in html
        stylesheet = client.get("/assets/dual-mode.css?v=2-dual-mode")
        assert stylesheet.status_code == 200
        assert "text/css" in stylesheet.headers["content-type"]
        assert stylesheet.headers["cache-control"] == "no-cache, must-revalidate"
        assert "overflow-anchor: none" in stylesheet.text


@pytest.mark.parametrize("path", ["/__preview__/contracts", "/__preview__/contracts/core.js", "/__preview__/contracts/dual.js"])
def test_production_application_never_serves_test_runners(app_factory, path):
    with TestClient(app_factory()) as client:
        assert client.get(path).status_code == 404


def test_loading_two_modes_never_touches_afk_or_commands_or_configuration(app_factory, config_path, monkeypatch):
    application = app_factory()
    original = config_path.read_bytes()
    original_settings = application.state.obs.settings_path.read_bytes()

    def forbidden(*args, **kwargs):
        pytest.fail("Navigation must not call shared execution or AFK mutation")

    with TestClient(application) as phone, TestClient(application) as tablet:
        # The normal shutdown cancellation is expected; prohibit output only
        # during navigation, then restore before the TestClient lifespan ends.
        with monkeypatch.context() as guard:
            for name in ("execute", "cancel", "set_afk"):
                guard.setattr(application.state.actions, name, forbidden)
            for client in (phone, tablet):
                for path in ("/", "/assets/app.js", "/assets/views/deck.js", "/assets/views/mfd.js", "/api/profiles/default", "/api/profiles/vulture"):
                    assert client.get(path).status_code == 200
            assert config_path.read_bytes() == original
            assert application.state.obs.settings_path.read_bytes() == original_settings


def test_commands_still_dispatch_once_through_the_same_action_service(app_factory, monkeypatch):
    application = app_factory()
    original = application.state.actions.execute
    calls = []

    def observed(*args, **kwargs):
        calls.append((args, kwargs))
        return original(*args, **kwargs)

    monkeypatch.setattr(application.state.actions, "execute", observed)
    with TestClient(application) as client:
        response = client.post("/api/commands", json={"button_id": "mobiglas-to-map", "profile_id": "default", "test_mode": False})
        assert response.status_code == 200
        assert response.json()["test_mode"] is True
        assert response.json()["action_type"] == "macro"
    assert len(calls) == 1


def test_only_one_shell_and_one_deck_adapter_are_assembled():
    source = (ASSETS / "app.js").read_text(encoding="utf-8")
    assert source.count("const shell = createModeShell(") == 1
    assert source.count("const deck = createDeckView(") == 1
    assert source.count('await import("./views/mfd.js")') == 1
    assert source.count("await shell.start()") == 1
    assert "navigation.snapshot().deckProfile || preferences.get(\"profile\")" in source


def test_active_simulated_afk_is_not_stopped_or_restarted_by_view_reads(app_factory):
    application = app_factory()
    with TestClient(application) as client:
        started = client.put("/api/afk", json={"enabled": True, "test_mode": False}).json()
        assert started["enabled"] and started["test_mode"]
        for path in ("/assets/views/mfd.js", "/assets/views/deck.js", "/api/profiles/vulture", "/api/profiles/default"):
            assert client.get(path).status_code == 200
        current = client.get("/api/afk").json()
        assert current["enabled"] and current["test_mode"]
        assert 0 < current["next_in_seconds"] <= started["next_in_seconds"]
        assert current["last_run"] == started["last_run"]
        assert client.put("/api/afk", json={"enabled": False}).json()["enabled"] is False
