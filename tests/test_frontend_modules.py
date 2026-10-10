"""Module serving/linkage contracts, not a browser/rendering certification."""
from pathlib import Path
import re

from fastapi.testclient import TestClient
import pytest

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "frontend/assets"


@pytest.mark.parametrize("name", ["core/api", "core/actions", "core/preferences", "core/feedback", "core/utils", "core/navigation", "shell/controller", "views/deck", "views/mfd"])
def test_native_modules_served_locally_with_javascript_mime_and_revalidation(app_factory, name):
    with TestClient(app_factory()) as client:
        response = client.get(f"/assets/{name}.js")
        assert response.status_code == 200
        assert "javascript" in response.headers["content-type"]
        assert response.headers["cache-control"] == "no-cache, must-revalidate"
        assert "export " in response.text


def test_module_graph_is_local_resolvable_and_acyclic():
    visited, stack = set(), set()

    def walk(path):
        assert path not in stack, "circular module dependency"
        if path in visited:
            return
        stack.add(path)
        source = path.read_text(encoding="utf-8")
        specifiers = re.findall(r'from\s+"([^"]+)"', source) + re.findall(r'import\("([^"]+)"\)', source)
        for specifier in specifiers:
            assert specifier.startswith("./")
            target = (path.parent / specifier).resolve()
            assert ASSETS in target.parents
            assert target.is_file()
            walk(target)
        stack.remove(path)
        visited.add(path)

    walk(ASSETS / "app.js")
    assert visited == set(ASSETS.rglob("*.js"))


def test_single_module_bootstrap_and_no_second_deck_mount():
    html = (ROOT / "frontend/index.html").read_text(encoding="utf-8")
    assert html.count('<script type="module"') == 1
    assert html.count("app.js?") == 1
    script = (ASSETS / "app.js").read_text(encoding="utf-8")
    assert script.count("\nboot();") == 1
    assert script.count("addEventListener(\"click\", toggleActivityReminder)") == 1
    assert script.count("setInterval(syncAfkStatus, 1000)") == 1
    assert "fetch(" not in script
    assert "localStorage." not in script


def test_action_client_is_reference_only_and_never_retries():
    source = (ASSETS / "core/actions.js").read_text(encoding="utf-8")
    assert source.count('requestJson("/api/commands"') == 1
    assert "profile_id: profileId, button_id: buttonId, test_mode: testMode" in source
    assert not re.search(r"\b(?:keys|macro|obsAction)\s*:", source)
    assert not any(word in source for word in ["setInterval(", "setTimeout(", "eval(", "WebSocket("])


def test_preferences_and_feedback_do_not_execute_or_sync_navigation():
    for name in ("preferences", "feedback", "utils"):
        source = (ASSETS / f"core/{name}.js").read_text(encoding="utf-8")
        assert not any(word in source for word in ["fetch(", "requestJson(", "WebSocket(", "eval("])
    source = (ASSETS / "core/preferences.js").read_text(encoding="utf-8")
    assert "addEventListener(" not in source
    assert "storage.setItem(" in source
