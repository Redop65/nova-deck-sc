from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from threading import Event

from tests.client import RevisionClient as TestClient
import pytest

from app.keyboard import KeyboardSender
from app.models import ButtonInput


ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.contract


@pytest.mark.parametrize("button_id", ["landing-gear", "mobiglas-to-map", "obs-record"])
def test_server_test_lock_cannot_be_disabled_by_request(app_factory, button_id):
    application = app_factory()
    with TestClient(application) as client:
        result = client.post("/api/commands", json={"button_id": button_id, "test_mode": False})
    assert result.status_code == 200
    assert result.json()["test_mode"] is True


@pytest.mark.parametrize("button_id", ["landing-gear", "mobiglas-to-map", "obs-record"])
def test_request_test_mode_prevents_all_output(app_factory, button_id):
    with TestClient(app_factory(force_test_mode=False)) as client:
        result = client.post("/api/commands", json={"button_id": button_id, "test_mode": True})
    assert result.status_code == 200
    assert result.json()["test_mode"] is True


def test_clients_select_profiles_independently_and_share_saved_configuration(app_factory, config_path):
    application = app_factory(force_test_mode=False)
    sent = []
    application.state.keyboard.send = lambda keys, hold_ms=0: sent.append(keys)
    original = config_path.read_bytes()
    with TestClient(application) as phone, TestClient(application) as tablet:
        assert phone.get("/api/profiles/default").json()["profile"]["id"] == "default"
        assert tablet.get("/api/profiles/vulture").json()["profile"]["id"] == "vulture"
        simulated = phone.post("/api/commands", json={"profile_id": "default", "button_id": "landing-gear", "test_mode": True})
        dispatched = tablet.post("/api/commands", json={"profile_id": "vulture", "button_id": "salvage-mode", "test_mode": False})
        assert simulated.json()["test_mode"] is True
        assert dispatched.json()["test_mode"] is False
        assert sent == ["M"]
        assert config_path.read_bytes() == original

        created = phone.post("/api/buttons", json={"profile_id": "default", "page_id": "flight", "button": {"id": "shared-control", "name": "Shared", "keys": "K"}})
        assert created.status_code == 201
        default = tablet.get("/api/profiles/default").json()["profile"]
        assert any(button["id"] == "shared-control" for page in default["pages"] for button in page["buttons"])
        vulture = tablet.get("/api/profiles/vulture").json()["profile"]
        assert not any(button["id"] == "shared-control" for page in vulture["pages"] for button in page["buttons"])


def test_macro_and_hotkey_share_one_serial_execution_lock(monkeypatch):
    sender = KeyboardSender()
    started = Event()
    release = Event()
    events = []

    def inert_key(keys, hold_ms=0):
        events.append((keys, hold_ms))
        if keys == "F1":
            started.set()
            assert release.wait(2)

    monkeypatch.setattr(sender, "_send_locked", inert_key)
    monkeypatch.setattr(sender, "_wait", lambda seconds: events.append(("delay", seconds)))
    with ThreadPoolExecutor(max_workers=2) as pool:
        macro = pool.submit(sender.send_sequence, [{"keys": "F1", "delay_after_ms": 500}, {"keys": "F2", "hold_ms": 100}])
        try:
            assert started.wait(2)
            hotkey = pool.submit(sender.send, "N")
        finally:
            release.set()
        macro.result(timeout=2)
        hotkey.result(timeout=2)
    assert events == [("F1", 0), ("delay", 0.5), ("F2", 100), ("N", 0)]


def test_simultaneous_clients_preserve_buttons_with_inert_backups(app_factory, monkeypatch):
    application = app_factory()
    # Catalogue/API locking only. The real backup collision has its own
    # deterministic expected-failure test below; never hide it here.
    monkeypatch.setattr(application.state.backup, "create_local_backup", lambda: "inert-backup.json")
    with TestClient(application) as phone, TestClient(application) as tablet:
        def create(client, suffix):
            return client.post("/api/buttons", json={"page_id": "flight", "button": {"id": f"concurrent-{suffix}", "name": suffix, "keys": "K"}})
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(create, phone, "phone")
            second = pool.submit(create, tablet, "tablet")
            results = [first.result(timeout=5), second.result(timeout=5)]
            assert all(result.status_code in {201, 412} for result in results)
            for client, suffix, result in zip((phone, tablet), ("phone", "tablet"), results):
                if result.status_code == 412:
                    # Explicit reload/retry of independent creates only.
                    assert create(client, suffix).status_code == 201
        pages = phone.get("/api/profiles/default").json()["profile"]["pages"]
        ids = {button["id"] for page in pages for button in page["buttons"]}
        assert {"concurrent-phone", "concurrent-tablet"} <= ids


def test_local_backups_have_distinct_names_when_clock_timestamps_coincide(app_factory, monkeypatch):
    class FrozenClock:
        @staticmethod
        def now(tz=None):
            return datetime(2026, 10, 10, 12, 0, 0, tzinfo=tz)

    monkeypatch.setattr("app.backup.datetime", FrozenClock)
    manager = app_factory().state.backup
    first = manager.create_local_backup()
    second = manager.create_local_backup()
    assert first != second
    assert len(list(manager.backups_dir.glob("before-import-*.json"))) == 2


def test_editor_rejects_stale_write_without_replacing_first_edit(app_factory):
    application = app_factory()
    with TestClient(application) as phone, TestClient(application) as tablet:
        original = phone.get("/api/profiles/default").json()["profile"]["pages"][0]["buttons"][0]
        revision = tablet.get("/api/profiles/default").headers["ETag"]
        first = phone.put("/api/buttons/landing-gear", headers={"If-Match": revision}, json={"page_id": "flight", "button": {**original, "name": "First edit"}})
        second = tablet.put("/api/buttons/landing-gear", headers={"If-Match": revision}, json={"page_id": "flight", "button": {**original, "name": "Second edit"}})
        assert first.status_code == 200
        assert second.status_code == 412
        pages = phone.get("/api/profiles/default").json()["profile"]["pages"]
        latest = next(button for page in pages for button in page["buttons"] if button["id"] == "landing-gear")
        assert latest["name"] == "First edit"


@pytest.mark.parametrize("button_id", ["landing-gear", "mobiglas-to-map", "obs-record"])
def test_duplicating_a_button_preserves_its_action_without_changing_original(app_factory, button_id):
    with TestClient(app_factory()) as client:
        pages = client.get("/api/profiles/default").json()["profile"]["pages"]
        page = next(page for page in pages if any(button["id"] == button_id for button in page["buttons"]))
        original = next(button for button in page["buttons"] if button["id"] == button_id)
        copy = {**original, "id": button_id + "-copy", "name": original["name"] + " Copy"}
        result = client.post("/api/buttons", json={"page_id": page["id"], "button": copy})
        assert result.status_code == 201
        normalized = ButtonInput.model_validate(original).model_dump(exclude_none=True, by_alias=True)
        for key, value in normalized.items():
            if key not in {"id", "name"}:
                assert result.json()["button"][key] == value
        current = client.get("/api/profiles/default").json()["profile"]["pages"]
        unchanged = next(button for page in current for button in page["buttons"] if button["id"] == button_id)
        assert unchanged == original
        assert client.post("/api/commands", json={"button_id": copy["id"]}).json()["test_mode"] is True


def test_missing_icon_does_not_disable_button_or_break_command(app_factory):
    with TestClient(app_factory()) as client:
        created = client.post("/api/buttons", json={"page_id": "flight", "button": {
            "id": "missing-icon", "name": "Missing Icon", "keys": "N",
            "icon": "assets/icons/fixture-does-not-exist.svg",
        }})
        assert created.status_code == 201
        assert client.get("/assets/icons/fixture-does-not-exist.svg").status_code == 404
        result = client.post("/api/commands", json={"button_id": "missing-icon"})
        assert result.status_code == 200
        assert result.json()["button"] == "Missing Icon"


def test_keyboard_error_is_clear_and_does_not_break_later_commands(app_factory, monkeypatch):
    application = app_factory(force_test_mode=False)

    def unavailable(*args, **kwargs):
        raise RuntimeError("inert keyboard unavailable")

    monkeypatch.setattr(application.state.keyboard, "send", unavailable)
    with TestClient(application) as client:
        failed = client.post("/api/commands", json={"button_id": "landing-gear"})
        assert failed.status_code == 422
        assert "No se pudo ejecutar" in failed.json()["detail"]
        later = client.post("/api/commands", json={"button_id": "landing-gear", "test_mode": True})
        assert later.status_code == 200
        assert later.json()["test_mode"] is True


def test_layout_styles_and_manifest_match_phase0_visual_baseline():
    baseline = json.loads((Path(__file__).parent / "fixtures" / "frontend-baseline.json").read_text(encoding="utf-8"))
    for relative, expected in baseline["sha256"].items():
        if relative == "frontend/assets/app.js":
            continue  # Phase 1A changes protocol/safety only; style/markup stay exact.
        content = (ROOT / relative).read_text(encoding="utf-8")
        if relative == "frontend/index.html":
            # Remove ONLY the additive Phase 2 shell/MFD blocks. Hash DECK and
            # editor markup against the original unchanged Phase 0 reference.
            content = re.sub(r"  <!-- PHASE 2 ADDITION START -->\n.*?  <!-- PHASE 2 ADDITION END -->\n", "", content, flags=re.S)
            content = content.replace(
                '<script type="module" src="/assets/app.js?v=2-dual-mode"></script>',
                '<script src="/assets/app.js?v=1.2.7-afk-range" defer></script>',
            )
        assert sha256(content.encode("utf-8")).hexdigest() == expected, relative


class HtmlContract(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.select_id = None
        self.themes = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        if tag == "select":
            self.select_id = attrs.get("id")
        if tag == "option" and self.select_id == "theme-select":
            self.themes.add(attrs["value"])

    def handle_endtag(self, tag):
        if tag == "select":
            self.select_id = None


def test_frontend_dom_preferences_and_theme_contracts():
    parser = HtmlContract()
    parser.feed((ROOT / "frontend" / "index.html").read_text(encoding="utf-8"))
    script = "\n".join(path.read_text(encoding="utf-8") for path in (ROOT / "frontend/assets").rglob("*.js"))
    ids = set(re.findall(r'querySelector\("#([a-z0-9-]+)"\)', script))
    assert ids <= parser.ids  # prevents a missing required node at startup
    assert {"deck-view", "editor-view", "button-grid", "fullscreen-toggle", "cockpit-toggle"} <= parser.ids
    assert parser.themes == {"dark-default", "space-blue", "amber-cockpit", "red-alert", "industrial-mining"}
    assert set(re.findall(r'"(nova-deck-(?:profile|test|cockpit|theme))"', script)) == {
        "nova-deck-profile", "nova-deck-test", "nova-deck-cockpit", "nova-deck-theme",
    }


def test_frontend_awaited_helpers_exist_and_drafts_keep_their_revision():
    script = (ROOT / "frontend/assets/app.js").read_text(encoding="utf-8")
    modules = "\n".join(path.read_text(encoding="utf-8") for path in (ROOT / "frontend/assets/core").glob("*.js"))
    declared = set(re.findall(r"function\s+(\w+)\(", script + modules))
    awaited = set(re.findall(r"await\s+(\w+)\(", script))
    assert awaited <= declared | {"fetch", "import"}  # native ES dynamic import, not a missing helper
    assert script.count("revision: state.editingRevision") == 4
    assert 'headers.set("If-Match"' in modules
    assert 'requestJson("/api/actions/cancel"' in modules
    assert "await actionClient.cancelPending()" in script
    assert "if (window.confirm(" in script
    assert "const testMode = testToggle.checked || state.forceTestMode" in script


@pytest.mark.parametrize("relative", ["/config/buttons.json", "/config/settings.json", "/config/backups/backup.json", "/assets/../config/settings.json", "/assets/icons/../../config/settings.json"])
def test_configuration_and_backups_are_not_served(app_factory, relative):
    with TestClient(app_factory()) as client:
        assert client.get(relative).status_code == 404
