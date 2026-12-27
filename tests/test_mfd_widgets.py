"""Phase 4: synthetic TEMP JSON and fail-closed executors; never personal config."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import json
from pathlib import Path
from threading import Barrier

from fastapi.testclient import TestClient
import pytest

from app.mfd.models import DocumentError, validate_document
from app.mfd.widgets import create_widget_registry, validate_value
from app.persistence import atomic_json_write
from tools.preview import isolated_preview

ROOT = Path(__file__).resolve().parents[1]
BASE = "/api/mfd/profiles/default/screens/overview"


def seed(app):
    document = json.loads((ROOT / "examples/mfd-widgets.json").read_text(encoding="utf-8"))
    atomic_json_write(app.state.backup.store.paths["mfd"], document)
    atomic_json_write(app.state.backup.store.paths["mfd-data"], {"schemaVersion": 1, "revision": 0, "records": []})
    return document


def revision(client):
    return {"If-Match": client.get("/api/mfd/revision").headers["ETag"]}


def data_url(widget="scu", profile="default", screen="overview"):
    return f"/api/mfd/profiles/{profile}/screens/{screen}/widgets/{widget}/data"


def snapshot(app):
    return {name: path.read_bytes() if path.exists() else None for name, path in app.state.backup.store.paths.items()}


def test_explicit_registry_and_duplicate_registration():
    registry = create_widget_registry()
    assert [item["kind"] for item in registry.catalogue()] == [
        "action-group", "operations-checklist", "manual-data-display", "mining-computer",
        "salvage-computer", "cargo-computer", "route-planner",
        "telemetry-flight", "telemetry-ship", "telemetry-engineering", "telemetry-quantum",
        "telemetry-pilot", "telemetry-diagnostics", "telemetry-pfd", "telemetry-flight-systems", "telemetry-landing", "telemetry-mission", "master-warning"]
    for descriptor in registry.catalogue():
        assert descriptor["version"] == 1 and descriptor["capabilities"]
        assert min(descriptor["minimum"].values()) > 0
        if descriptor["kind"].startswith("telemetry-") or descriptor["kind"] == "master-warning":
            assert descriptor["dataSource"] == "telemetry" and descriptor["capabilities"] == ["read-telemetry"]
        else:
            assert descriptor["dataSource"] in {"manual", "command-feedback"}
    with pytest.raises(ValueError, match="registrado"):
        registry.register(registry._types["action-group"])


def test_demo_all_layouts_and_references_are_valid(app_factory):
    app = app_factory(); doc = seed(app)
    normalized = validate_document("mfd", doc, app.state.mfd.profile_ids())
    assert len(normalized["profiles"]) == 3
    with TestClient(app) as client:
        assert client.get("/api/mfd/widget-types").status_code == 200
        for profile in doc["profiles"]:
            for screen in profile["screens"]:
                assert len(screen["layouts"]) == 5
                result = client.get(f"/api/mfd/profiles/{profile['id']}/screens/{screen['id']}/runtime")
                assert result.status_code == 200
                assert result.headers["ETag"] == result.json()["revision"]
                assert result.headers["Cache-Control"] == "no-store"
                for widget in result.json()["widgets"]:
                    assert widget["valid"] and "dataError" not in widget
                    assert all("error" not in action or action["button_id"] == "missile-mode" for action in widget.get("actions", []))


@pytest.mark.parametrize("fault", ["unknown-type", "unknown-version", "bool-version", "empty-title", "extra-script", "not-an-object", "duplicate-steps", "bad-range", "bad-precision", "action-definitions"])
def test_bad_widget_isolated_from_neighbours_and_deck(app_factory, fault):
    app = app_factory(); doc = seed(app); widgets = doc["profiles"][0]["screens"][0]["widgets"]
    widget = widgets[0]
    if fault == "unknown-type": widget["kind"] = "arbitrary-module"
    elif fault == "unknown-version": widget["version"] = 2
    elif fault == "bool-version": widget["version"] = True
    elif fault == "empty-title": widget["config"]["title"] = ""
    elif fault == "extra-script": widget["config"]["script"] = "alert(1)"
    elif fault == "not-an-object": widget["config"] = []
    elif fault == "duplicate-steps":
        widget = widgets[1]; widget["config"]["steps"].append(deepcopy(widget["config"]["steps"][0]))
    elif fault == "bad-range":
        widget = widgets[2]; widget["config"].update(minimum=10, maximum=2)
    elif fault == "bad-precision": widget = widgets[2]; widget["config"]["precision"] = True
    else: widget["config"]["actions"][0]["keys"] = "F1"
    atomic_json_write(app.state.backup.store.paths["mfd"], doc)
    before = snapshot(app)
    with TestClient(app) as client:
        runtime = client.get(BASE + "/runtime").json()
        assert len([w for w in runtime["widgets"] if not w["valid"]]) == 1
        assert len([w for w in runtime["widgets"] if w["valid"]]) == 2
        assert client.get("/api/profiles/default").status_code == 200
        invalid = next(w for w in runtime["widgets"] if not w["valid"])
        assert invalid["error"]
        assert client.put(data_url(invalid["id"]), headers=revision(client), json={"value": 1}).status_code == 422
    assert snapshot(app) == before


@pytest.mark.parametrize("reference,detail", [
    ({"profile_id": "default", "button_id": "deleted"}, "inexistente"),
    ({"profile_id": "vulture", "button_id": "landing-gear"}, "otro perfil"),
    ({"profile_id": "not-real", "button_id": "landing-gear"}, "otro perfil"),
])
def test_missing_actions_are_disabled_never_substituted(app_factory, reference, detail):
    app = app_factory(); doc = seed(app)
    doc["profiles"][0]["screens"][0]["widgets"][0]["config"]["actions"] = [reference]
    atomic_json_write(app.state.backup.store.paths["mfd"], doc)
    with TestClient(app) as client:
        result = client.get(BASE + "/runtime").json()["widgets"][0]["actions"][0]
        assert result["disabled"] and detail in result["error"]
        assert result["profile_id"] == reference["profile_id"] and result["button_id"] == reference["button_id"]


def test_navigation_and_operational_edits_never_execute_or_mutate_afk(app_factory, monkeypatch):
    app = app_factory(); seed(app)
    def forbidden(*args, **kwargs):
        pytest.fail("Read/manual operation reached execution or AFK")
    with TestClient(app) as client, monkeypatch.context() as guard:
        for method in ("execute", "cancel", "set_afk"):
            guard.setattr(app.state.actions, method, forbidden)
        for _ in range(10):
            for profile in ("default", "prospector", "vulture"):
                assert client.get(f"/api/mfd/profiles/{profile}/screens/overview/runtime").status_code == 200
        assert client.put(data_url("checklist"), headers=revision(client), json={"value": {"controls": True, "route": False, "cargo": False}}).status_code == 200
        assert client.put(data_url(), headers=revision(client), json={"value": 12.5}).status_code == 200


@pytest.mark.parametrize("button,kind", [("quantum-drive", "hotkey"), ("mobiglas-to-map", "macro"), ("obs-record", "obs")])
@pytest.mark.parametrize("forced,requested", [(True, False), (False, True)])
def test_mfd_references_dispatch_via_shared_service_and_test_is_inert(app_factory, monkeypatch, button, kind, forced, requested):
    app = app_factory(force_test_mode=forced); seed(app)
    original = app.state.actions.execute; calls = []
    def observed(*args, **kwargs):
        calls.append((args, kwargs)); return original(*args, **kwargs)
    monkeypatch.setattr(app.state.actions, "execute", observed)
    def forbidden(*args, **kwargs): pytest.fail("Test action reached native executor")
    monkeypatch.setattr(app.state.keyboard, "send", forbidden)
    monkeypatch.setattr(app.state.keyboard, "send_sequence", forbidden)
    monkeypatch.setattr(app.state.obs, "execute", forbidden)
    with TestClient(app) as client:
        actions = client.get(BASE + "/runtime").json()["widgets"][0]["actions"]
        ref = next(a for a in actions if a["button_id"] == button)
        result = client.post("/api/commands", json={"profile_id": ref["profile_id"], "button_id": ref["button_id"], "test_mode": requested})
        assert result.status_code == 200 and result.json()["test_mode"] is True
        assert result.json()["action_type"] == kind
        assert len(calls) == 1


@pytest.mark.parametrize("button,executor", [("quantum-drive", "send"), ("mobiglas-to-map", "send_sequence"), ("obs-record", "execute")])
def test_live_mfd_uses_same_existing_executor_once_with_fakes_only(app_factory, monkeypatch, button, executor):
    app = app_factory(force_test_mode=False); seed(app); calls = []
    target = app.state.obs if executor == "execute" else app.state.keyboard
    monkeypatch.setattr(target, executor, lambda *args, **kwargs: calls.append((args, kwargs)))
    with TestClient(app) as client:
        result = client.post("/api/commands", json={"profile_id": "default", "button_id": button, "test_mode": False})
        assert result.status_code == 200 and result.json()["test_mode"] is False
    assert len(calls) == 1


def test_action_deleted_disabled_or_cancellation_changed_after_screen_load(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        assert client.get(BASE + "/runtime").json()["widgets"][0]["actions"][-1]["disabled"]
        assert client.post("/api/commands", json={"profile_id": "default", "button_id": "missile-mode", "test_mode": True}).status_code == 409
        assert client.delete("/api/buttons/landing-gear?profile_id=default", headers=revision(client)).status_code == 200
        assert client.post("/api/commands", json={"profile_id": "default", "button_id": "landing-gear", "test_mode": True}).status_code == 404
        assert client.get(BASE + "/runtime").json()["widgets"][0]["actions"][0]["disabled"]
        app.state.actions.force_test_mode = False
        app.state.cancellation.block()
        assert client.post("/api/commands", json={"button_id": "quantum-drive", "test_mode": False}).status_code == 409
        assert client.post("/api/commands", json={"button_id": "quantum-drive", "test_mode": True}).status_code == 200


@pytest.mark.parametrize("value", [None, True, "2", "=1+1", [], {}, -1, 10001, 1.234, float("inf"), float("nan"), 10**500])
def test_numeric_validation_rejects_without_overwrite(app_factory, value):
    app = app_factory(); seed(app); before = snapshot(app)
    with pytest.raises(DocumentError):
        app.state.widgets.write_data("default", "overview", "scu", {"value": value}, app.state.mfd.store.revision())
    assert snapshot(app) == before


@pytest.mark.parametrize("value", [0, 1, 1.2, 1.25, 10000, -0.0])
def test_manual_values_persist_with_server_provenance_timestamp_and_backup(app_factory, value):
    app = app_factory(); seed(app); protected = snapshot(app)
    with TestClient(app) as client:
        assert client.get(data_url()).json()["datum"] is None
        result = client.put(data_url(), headers=revision(client), json={"value": value})
        assert result.status_code == 200, result.text
        datum = result.json()["datum"]
        assert datum["value"] == value and datum["source"] == "manual" and datum["units"] == "SCU"
        assert datum["updatedAt"].endswith("+00:00") and "no es telemetría" in datum["provenance"]
        assert client.get(data_url()).json()["datum"] == datum
        backup = app.state.mfd.store.paths["buttons"].parent / "backups" / result.json()["local_backup"]
        contents = json.loads(backup.read_text(encoding="utf-8"))
        assert contents["configuration"]["mfd-data"]["records"] == []
    after = snapshot(app)
    assert all(after[k] == protected[k] for k in ("buttons", "settings", "mfd"))


def test_precision_zero_large_finite_and_trailing_decimal_zeros():
    config = {"minimum": None, "maximum": None, "precision": 0}
    assert validate_value("manual-data-display", config, 1.0) == 1
    assert validate_value("manual-data-display", config, 1e200) == 1e200
    with pytest.raises(DocumentError): validate_value("manual-data-display", config, 1.1)


@pytest.mark.parametrize("value", [{}, {"controls": True}, {"controls": 1, "route": False, "cargo": False}, {"controls": True, "route": False, "cargo": False, "unknown": False}, []])
def test_checklist_requires_exact_stable_boolean_step_ids(app_factory, value):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        assert client.put(data_url("checklist"), headers=revision(client), json={"value": value}).status_code == 422
    assert snapshot(app) == before


def test_checklist_save_uncheck_and_confirmed_reset(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        initial = {"controls": True, "route": True, "cargo": False}
        first = client.put(data_url("checklist"), headers=revision(client), json={"value": initial})
        assert first.status_code == 200
        key = first.json()["datum"]["id"]
        initial["controls"] = False
        assert client.put(data_url("checklist"), headers=revision(client), json={"value": initial}).json()["datum"]["id"] == key
        before = snapshot(app); reset = {step: False for step in initial}
        assert client.put(data_url("checklist"), headers=revision(client), json={"value": reset, "reset": True}).status_code == 422
        assert snapshot(app) == before
        assert client.put(data_url("checklist"), headers=revision(client), json={"value": initial, "reset": True, "confirmed": True}).status_code == 422
        assert client.put(data_url("checklist"), headers=revision(client), json={"value": reset, "reset": True, "confirmed": True}).json()["datum"]["value"] == reset


@pytest.mark.parametrize("extra", [{"source": "observed"}, {"updatedAt": "fake"}, {"units": "wrong"}, {"profileId": "vulture"}, {"reset": True, "confirmed": True}])
def test_cannot_forge_source_scope_timestamp_or_reset_manual_data(app_factory, extra):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        assert client.put(data_url(), headers=revision(client), json={"value": 1, **extra}).status_code == 422
    assert snapshot(app) == before


def test_widget_screen_profile_scopes_are_independent(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        keys = []
        for profile, screen, value in [("default", "overview", 1), ("default", "operations", 2), ("vulture", "overview", 3), ("prospector", "overview", 4)]:
            result = client.put(data_url(profile=profile, screen=screen), headers=revision(client), json={"value": value})
            assert result.status_code == 200
            keys.append(result.json()["datum"]["id"])
        assert len(set(keys)) == 4
        for profile, screen, value in [("default", "overview", 1), ("default", "operations", 2), ("vulture", "overview", 3), ("prospector", "overview", 4)]:
            assert client.get(data_url(profile=profile, screen=screen)).json()["datum"]["value"] == value


@pytest.mark.parametrize("url,code", [(data_url("missing"), 404), (data_url(profile="missing"), 404), (data_url(screen="missing"), 404), (data_url("actions"), 422)])
def test_unknown_scope_or_non_data_widget_never_creates_records(app_factory, url, code):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        assert client.get(url).status_code == code
        assert client.put(url, headers=revision(client), json={"value": 1}).status_code == code
    assert snapshot(app) == before


def test_conflicts_across_devices_and_missing_revision_preserve_draft(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as phone, TestClient(app) as tablet:
        old = revision(phone)
        assert phone.put(data_url(), headers=old, json={"value": 10}).status_code == 200
        protected = snapshot(app)
        assert tablet.put(data_url(), headers=old, json={"value": 20}).status_code == 412
        assert tablet.put(data_url(), json={"value": 20}).status_code == 428
        assert tablet.put(data_url(), headers={"If-Match": "*"}, json={"value": 20}).status_code == 412
        assert snapshot(app) == protected
        assert tablet.get(data_url()).json()["datum"]["value"] == 10


def test_parallel_scoped_writes_have_exactly_one_winner(app_factory):
    app = app_factory(); seed(app); expected = app.state.mfd.store.revision(); barrier = Barrier(2)
    def update(value):
        from app.persistence import RevisionConflict
        barrier.wait()
        try:
            return app.state.widgets.write_data("default", "overview", "scu", {"value": value}, expected)["datum"]["value"]
        except RevisionConflict:
            return "conflict"
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(update, [1, 2]))
    assert results.count("conflict") == 1
    assert len(app.state.mfd.read("mfd-data")[0]["records"]) == 1


def test_failed_atomic_write_rolls_back_all_configs_and_keeps_safety_copy(app_factory, monkeypatch):
    app = app_factory(); seed(app); before = snapshot(app)
    original = app.state.backup._atomic_json_write
    def failed(path, payload):
        if Path(path).name == "mfd-data.json": raise OSError("Synthetic disk error")
        return original(path, payload)
    monkeypatch.setattr(app.state.backup, "_atomic_json_write", failed)
    with TestClient(app) as client:
        assert client.put(data_url(), headers=revision(client), json={"value": 5}).status_code == 503
    assert snapshot(app) == before
    assert list((app.state.mfd.store.paths["buttons"].parent / "backups").glob("*.json"))


def test_backup_v2_roundtrip_all_widget_definitions_and_manual_records(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        assert client.put(data_url(), headers=revision(client), json={"value": 12.5}).status_code == 200
        exported = client.get("/api/backup/export").json()
        assert exported["version"] == 2
        assert len(exported["configuration"]["mfd"]["profiles"][0]["screens"][0]["widgets"]) == 3
        assert client.put(data_url(), headers=revision(client), json={"value": 99}).status_code == 200
        imported = client.post("/api/backup/import", headers=revision(client), json=exported)
        assert imported.status_code == 200, imported.text
        assert client.get(data_url()).json()["datum"]["value"] == 12.5


@pytest.mark.parametrize("source", ["manual", "observed", "calculated", "simulated", "unavailable"])
def test_sources_are_preserved_on_read_only_manual_on_user_write(app_factory, source):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        first = client.put(data_url(), headers=revision(client), json={"value": 1}).json()["datum"]
        first.update(source=source, value=None if source == "unavailable" else 3)
        atomic_json_write(app.state.mfd.store.paths["mfd-data"], {"schemaVersion": 1, "revision": 1, "records": [first]})
        assert client.get(data_url()).json()["datum"]["source"] == source
        assert client.put(data_url(), headers=revision(client), json={"value": 2}).json()["datum"]["source"] == "manual"


@pytest.mark.parametrize("damage", ["bad-json", "duplicate-scope", "wrong-kind", "unknown-step", "out-of-range", "wrong-unit"])
def test_bad_operational_data_never_silently_replaced_and_actions_stay_available(app_factory, damage):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        first = client.put(data_url(), headers=revision(client), json={"value": 1}).json()["datum"]
        doc = {"schemaVersion": 1, "revision": 1, "records": [first]}
        if damage == "duplicate-scope": doc["records"].append({**first, "id": "second"})
        elif damage == "wrong-kind": first.update(kind="checklist", value={"a": False})
        elif damage == "unknown-step": first.update(widgetId="checklist", kind="checklist", value={"old-step": True})
        elif damage == "out-of-range": first["value"] = 10001
        elif damage == "wrong-unit": first["units"] = "different units"
        path = app.state.mfd.store.paths["mfd-data"]
        if damage == "bad-json": path.write_bytes(b"{")
        else: atomic_json_write(path, doc)
        before = snapshot(app)
        runtime = client.get(BASE + "/runtime")
        assert runtime.status_code == 200
        assert runtime.json()["widgets"][0]["valid"]
        widget_id = "checklist" if damage == "unknown-step" else "scu"
        selected = next(w for w in runtime.json()["widgets"] if w["id"] == widget_id)
        assert selected["dataError"]
        assert client.put(data_url(widget_id), headers=revision(client), json={"value": {"controls": False, "route": False, "cargo": False} if widget_id == "checklist" else 2}).status_code == 422
        assert client.get("/api/profiles/default").status_code == 200
        assert snapshot(app) == before


def test_cross_origin_and_oversize_writes_blocked(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        assert client.put(data_url(), headers={**revision(client), "Origin": "https://external.invalid"}, json={"value": 1}).status_code == 403
        assert client.put(data_url(), headers=revision(client), content=" " * (2 * 1024 * 1024 + 1)).status_code == 413
    assert snapshot(app) == before


def test_widget_preview_demo_is_always_inert_and_only_temporary(tmp_path):
    with isolated_preview(tmp_path / "widgets-preview", widgets=True) as app, TestClient(app) as client:
        assert len(client.get(BASE + "/runtime").json()["widgets"]) == 3
        assert client.put(data_url(), headers=revision(client), json={"value": 8}).status_code == 200
        assert client.post("/api/commands", json={"button_id": "quantum-drive", "test_mode": False}).json()["test_mode"] is True
        assert app.state.mfd.store.paths["mfd-data"].parent == tmp_path / "widgets-preview"
        assert client.get("/__preview__/contracts/widgets.js").status_code == 200


@pytest.mark.parametrize("path", ["/assets/mfd/registry.js", "/assets/mfd/host.js", "/assets/mfd/layout-renderer.js", "/assets/mfd/action-group.js", "/assets/mfd/operations-checklist.js", "/assets/mfd/manual-data-display.js", "/assets/mfd/data-session.js", "/assets/mfd/ui.js", "/assets/core/mfd-client.js", "/assets/mfd-widgets.css"])
def test_widget_assets_are_local_and_revalidated(app_factory, path):
    with TestClient(app_factory()) as client:
        result = client.get(path)
        assert result.status_code == 200
        assert result.headers["Cache-Control"] == "no-cache, must-revalidate"


def test_no_executable_json_plugins_or_telemetry_and_reference_only_execution():
    for path in (ROOT / "frontend/assets/mfd").glob("*.js"):
        source = path.read_text(encoding="utf-8")
        assert not any(term in source for term in ("innerHTML", "eval(", "new Function", "import(", "fetch(", "setInterval(", "WebSocket("))
    app = (ROOT / "frontend/assets/app.js").read_text(encoding="utf-8")
    assert "execute: (reference, options) => actionClient.execute(reference, options)" in app
    assert "editing: state.deckEditMode || deck.editing" in app
    source = (ROOT / "frontend/assets/mfd/action-group.js").read_text(encoding="utf-8")
    assert "context.testMode !== false" in source and "Boolean(context.preview)" in source
    assert not any(key in source for key in ("keys:", "macro:", "obsAction:"))
