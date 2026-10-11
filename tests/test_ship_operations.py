"""Phase 6A uses TEMP fixtures, inert outputs and existing recovery contracts."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import json
from pathlib import Path
from threading import Barrier

from fastapi.testclient import TestClient
import pytest

from app.backup import BackupError
from app.mfd.models import LAYOUTS, DocumentError
from app.mfd.templates.reclaimer import reclaimer_screens
from app.mfd.widgets import create_widget_registry, validate_value
from app.persistence import RevisionConflict, atomic_json_write
from tests.test_mfd_widgets import seed, snapshot, revision, data_url

URL = "/api/mfd/templates/reclaimer"


def choice(new=False, actions=None):
    return {"targetProfileId": "reclaimer" if new else "default", "sourceProfileId": "default", "createProfile": new,
            "templateVersion": 1, "actionIds": ["landing-gear", "quantum-drive", "mobiglas-to-map", "obs-record"] if actions is None else actions,
            "confirmed": False}


def install(client, body=None):
    body = body or choice()
    headers = revision(client)
    preview = client.post(URL + "/preview", headers=headers, json=body)
    assert preview.status_code == 200, preview.text
    result = client.put(URL, headers=headers, json={**body, "confirmed": True})
    assert result.status_code == 200, result.text
    return result.json()


def stored(app, name):
    return json.loads(app.state.backup.store.paths[name].read_bytes())


def test_catalogue_preview_cancel_create_no_files_or_execution(app_factory, monkeypatch):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client, monkeypatch.context() as guard:
        def forbidden(*args, **kwargs): pytest.fail("Template called an action/AFK executor")
        for method in ("execute", "cancel", "set_afk"): guard.setattr(app.state.actions, method, forbidden)
        catalogue = client.get("/api/mfd/templates")
        assert catalogue.status_code == 200 and catalogue.json()["canCreateReclaimer"]
        assert catalogue.headers["Cache-Control"] == "no-store"
        assert '"keys"' not in catalogue.text and "password" not in catalogue.text
        for new in (False, True):
            result = client.post(URL + "/preview", headers=revision(client), json=choice(new))
            assert result.status_code == 200, result.text
            assert result.headers["ETag"] == result.json()["revision"]
            assert len(result.json()["preview"]["profile"]["screens"]) == 3
        assert snapshot(app) == before
        assert not app.state.backup.backups_dir.exists()


@pytest.mark.parametrize("new", [False, True])
def test_install_preserves_original_profiles_screens_settings_data_and_initial(app_factory, new):
    app = app_factory(); seed(app)
    old_buttons = app.state.config.export_data(); old_mfd = app.state.mfd.read("mfd")[0]; before = snapshot(app)
    with TestClient(app) as client:
        result = install(client, choice(new))
        target = result["profileId"]
        assert len(result["screenIds"]) == 3 and result["local_backup"].endswith(".json")
        assert (app.state.backup.backups_dir / result["local_backup"]).exists()
        current = app.state.mfd.read("mfd")[0]
        if new:
            assert current["profiles"][:-1] == old_mfd["profiles"]
            assert stored(app, "buttons")["profiles"][:-1] == old_buttons["profiles"]
            clone = stored(app, "buttons")["profiles"][-1]
            assert clone["id"] == "reclaimer" and clone["name"] == "Reclaimer"
            assert clone["pages"] == old_buttons["profiles"][0]["pages"]
        else:
            assert snapshot(app)["buttons"] == before["buttons"]
            assert current["profiles"][0]["screens"][:-3] == old_mfd["profiles"][0]["screens"]
            assert current["profiles"][0]["initialScreenId"] == old_mfd["profiles"][0]["initialScreenId"]
            assert current["profiles"][1:] == old_mfd["profiles"][1:]
        assert snapshot(app)["settings"] == before["settings"] and snapshot(app)["mfd-data"] == before["mfd-data"]
        design = client.get(f"/api/mfd/designer/profiles/{target}").json()
        body = {"profile": design["profile"], "documentRevision": design["documentRevision"], "confirmations": []}
        validated = client.post(f"/api/mfd/designer/profiles/{target}/validate", headers={"If-Match": design["revision"]}, json=body)
        assert validated.status_code == 200, validated.text
        for screen_id in result["screenIds"]:
            runtime = client.get(f"/api/mfd/profiles/{target}/screens/{screen_id}/runtime").json()
            assert all(w["valid"] and "dataError" not in w and w.get("datum") is None for w in runtime["widgets"])
            assert all(not action["disabled"] and action["profile_id"] == target for w in runtime["widgets"] for action in w.get("actions", []))


@pytest.mark.parametrize("variant", LAYOUTS)
def test_three_screens_five_safe_independent_layouts_and_stable_steps(variant):
    screens = reclaimer_screens("default", ["gear"], set())
    assert [s["name"] for s in screens] == ["Overview / Bridge", "Salvage Operations", "Cargo Management"]
    assert screens == reclaimer_screens("default", ["gear"], set())
    registry = create_widget_registry()
    for screen in screens:
        assert set(screen["layouts"]) == set(LAYOUTS)
        grid, used = screen["layouts"][variant], []
        assert grid["rows"] <= 120
        for p in grid["items"]:
            descriptor, _ = registry.validate(next(w for w in screen["widgets"] if w["id"] == p["widgetId"]))
            assert p["width"] >= descriptor.minimum[0] and p["height"] >= descriptor.minimum[1]
            assert p["x"] + p["width"] <= grid["columns"] and p["y"] + p["height"] <= grid["rows"]
            assert not any(p["x"] < q["x"] + q["width"] and q["x"] < p["x"] + p["width"] and p["y"] < q["y"] + q["height"] and q["y"] < p["y"] + p["height"] for q in used)
            used.append(p)


def test_repeat_install_generates_new_scopes_without_cloning_progress(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        a = install(client); sid = a["screenIds"][0]
        value = {"crew": True, "controls": False, "route": False, "readiness": True}
        assert client.put(data_url("preflight", screen=sid), headers=revision(client), json={"value": value}).status_code == 200
        before_data = snapshot(app)["mfd-data"]
        b = install(client)
        assert not set(a["screenIds"]) & set(b["screenIds"])
        assert snapshot(app)["mfd-data"] == before_data
        assert client.get(data_url("preflight", screen=b["screenIds"][0])).json()["datum"] is None


def test_no_selected_actions_never_invents_group_or_keys(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        result = install(client, choice(actions=[]))
        bridge = next(s for s in result["design"]["profile"]["screens"] if s["id"] == result["screenIds"][0])
        assert not any(w["kind"] == "action-group" for w in bridge["widgets"])
        assert '"keys"' not in json.dumps(bridge)


@pytest.mark.parametrize("fault", ["unknown-target", "unknown-source", "cross-profile", "invalid-action", "disabled-action", "duplicate-actions", "arbitrary-target", "template-version", "script", "too-many-actions", "bool-version"])
def test_invalid_opt_in_does_not_write_or_backup(app_factory, fault):
    app = app_factory(); seed(app); body = choice(); before = snapshot(app)
    if fault == "unknown-target": body["targetProfileId"] = "missing"
    elif fault == "unknown-source": body["sourceProfileId"] = "missing"
    elif fault == "cross-profile": body["sourceProfileId"] = "prospector"
    elif fault == "invalid-action": body["actionIds"] = ["not-real"]
    elif fault == "disabled-action": body["actionIds"] = ["missile-mode"]
    elif fault == "duplicate-actions": body["actionIds"] *= 2
    elif fault == "arbitrary-target": body.update(createProfile=True, targetProfileId="other")
    elif fault == "template-version": body["templateVersion"] = 99
    elif fault == "script": body["script"] = "execute()"
    elif fault == "too-many-actions": body["actionIds"] = [f"x{i}" for i in range(13)]
    else: body["templateVersion"] = True
    with TestClient(app) as client:
        headers = revision(client)
        assert client.post(URL + "/preview", headers=headers, json=body).status_code == 422
        assert client.put(URL, headers=headers, json={**body, "confirmed": True}).status_code == 422
    assert snapshot(app) == before and not app.state.backup.backups_dir.exists()


def test_confirmation_origin_revisions_and_malformed_json(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        assert client.put(URL, headers=revision(client), json=choice()).status_code == 409
        assert client.post(URL + "/preview", json=choice()).status_code == 428
        assert client.put(URL, json={**choice(), "confirmed": True}).status_code == 428
        assert client.post(URL + "/preview", headers={**revision(client), "Origin": "https://external.invalid"}, json=choice()).status_code == 403
        assert client.post(URL + "/preview", headers=revision(client), content="{").status_code == 422
        assert client.put(URL, headers=revision(client), content=b"x" * (2 * 1024 * 1024 + 1)).status_code == 413
    assert snapshot(app) == before and not app.state.backup.backups_dir.exists()


@pytest.mark.parametrize("field,screen_index,widget,value", [
    ("rmc", 1, "salvage-rmc", 12.5), ("cm", 1, "salvage-cm", 0), ("scu", 2, "cargo-scu", 99.25),
    ("containers", 2, "cargo-containers", 5), ("material", 2, "cargo-material", "RMC / Construction Materials"),
    ("notes", 1, "salvage-notes", "Observación del operador\nSin lectura del juego"),
    ("operation", 0, "operation", "Operación manual A"), ("xss", 2, "cargo-notes", "<script>alert(1)</script>")])
def test_manual_materials_text_provenance_and_restore(app_factory, field, screen_index, widget, value):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        result = install(client); sid = result["screenIds"][screen_index]
        saved = client.put(data_url(widget, screen=sid), headers=revision(client), json={"value": value})
        assert saved.status_code == 200, saved.text
        datum = saved.json()["datum"]
        assert datum["source"] == "manual" and datum["value"] == value and datum["updatedAt"]
        assert "no es telemetría" in datum["provenance"]
        backup = app.state.backup.export()
        other = "Otro registro" if isinstance(value, str) else 1
        assert client.put(data_url(widget, screen=sid), headers=revision(client), json={"value": other}).status_code == 200
        app.state.backup.import_backup(backup)
        restored = client.get(data_url(widget, screen=sid)).json()["datum"]
        assert restored == datum


@pytest.mark.parametrize("value", [True, 3, {}, "\x00", "x" * 1001])
def test_text_rejects_invalid_types_or_size_without_mutating_data(app_factory, value):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        result = install(client); before = snapshot(app)
        response = client.put(data_url("cargo-notes", screen=result["screenIds"][2]), headers=revision(client), json={"value": value})
        assert response.status_code == 422
        assert snapshot(app) == before


def test_v1_still_numeric_and_v2_is_explicit_with_no_document_migration():
    registry = create_widget_registry(); definition = {"id": "value", "kind": "manual-data-display", "version": 1, "config": {"label": "SCU"}}
    _, config = registry.validate(definition)
    with pytest.raises(DocumentError): validate_value("manual-data-display", config, "RMC")
    definition["version"] = 2
    with pytest.raises(DocumentError): registry.validate(definition)
    definition["config"].update(valueType="text", maxLength=500)
    _, config = registry.validate(definition)
    assert validate_value("manual-data-display", config, "manual") == "manual"
    definition["config"]["unit"] = "SCU"
    with pytest.raises(DocumentError): registry.validate(definition)
    with pytest.raises(ValueError): registry.register_version(registry._versions[("manual-data-display", 2)])


def test_progress_text_edit_keeps_id_and_data_and_format_change_archives(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        result = install(client); sid = result["screenIds"][2]
        assert client.put(data_url("cargo-notes", screen=sid), headers=revision(client), json={"value": "RMC observado"}).status_code == 200
        design = client.get("/api/mfd/designer/profiles/default").json()
        screen = next(s for s in design["profile"]["screens"] if s["id"] == sid)
        widget = next(w for w in screen["widgets"] if w["id"] == "cargo-notes")
        widget["config"]["label"] = "Nota renombrada"
        body = {"profile": design["profile"], "documentRevision": design["documentRevision"], "confirmations": []}
        headers = {"If-Match": design["revision"]}
        assert client.put("/api/mfd/designer/profiles/default", headers=headers, json=body).status_code == 200
        assert client.get(data_url("cargo-notes", screen=sid)).json()["datum"]["value"] == "RMC observado"
        design = client.get("/api/mfd/designer/profiles/default").json()
        widget = next(w for s in design["profile"]["screens"] if s["id"] == sid for w in s["widgets"] if w["id"] == "cargo-notes")
        widget["config"]["valueType"] = "number"
        body = {"profile": design["profile"], "documentRevision": design["documentRevision"], "confirmations": []}
        headers = {"If-Match": design["revision"]}
        plan = client.post("/api/mfd/designer/profiles/default/validate", headers=headers, json=body).json()
        assert len(plan["effects"]) == 1
        assert client.put("/api/mfd/designer/profiles/default", headers=headers, json=body).status_code == 409
        body["confirmations"] = [e["key"] for e in plan["effects"]]
        assert client.put("/api/mfd/designer/profiles/default", headers=headers, json=body).status_code == 200
        assert client.get(data_url("cargo-notes", screen=sid)).json()["datum"] is None
        assert app.state.mfd.read("mfd-data")[0]["archives"][-1]["record"]["value"] == "RMC observado"


def test_data_write_invalidates_template_preview_without_retry(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        headers = revision(client)
        assert client.post(URL + "/preview", headers=headers, json=choice()).status_code == 200
        assert client.put(data_url(), headers=revision(client), json={"value": 12}).status_code == 200
        before = snapshot(app)
        assert client.put(URL, headers=headers, json={**choice(), "confirmed": True}).status_code == 412
        assert snapshot(app) == before


def test_simultaneous_template_install_has_one_winner(app_factory):
    app = app_factory(); seed(app); barrier = Barrier(2)
    with TestClient(app) as client: expected = revision(client)["If-Match"]
    def save():
        barrier.wait()
        try: app.state.templates.install({**choice(), "confirmed": True}, expected); return "saved"
        except RevisionConflict: return "conflict"
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(save) for _ in range(2)]
        assert sorted(f.result() for f in futures) == ["conflict", "saved"]
    assert len(app.state.mfd.read("mfd")[0]["profiles"][0]["screens"]) == 5


@pytest.mark.parametrize("new", [False, True])
def test_backup_failure_keeps_all_documents(app_factory, monkeypatch, new):
    app = app_factory(); seed(app); before = snapshot(app)
    monkeypatch.setattr(app.state.backup, "create_local_backup", lambda: (_ for _ in ()).throw(BackupError("disk failure")))
    with TestClient(app) as client:
        assert client.put(URL, headers=revision(client), json={**choice(new), "confirmed": True}).status_code == 503
    assert snapshot(app) == before


def test_new_profile_second_write_failure_restores_both_files(app_factory, monkeypatch):
    app = app_factory(); seed(app); before = snapshot(app); original = app.state.backup._atomic_json_write
    def fail(path, data):
        if path == app.state.backup.buttons_path: raise OSError("synthetic second-file failure")
        original(path, data)
    monkeypatch.setattr(app.state.backup, "_atomic_json_write", fail)
    with TestClient(app) as client:
        response = client.put(URL, headers=revision(client), json={**choice(True), "confirmed": True})
        assert response.status_code == 503, response.text
    assert snapshot(app) == before
    assert "reclaimer" not in app.state.mfd.profile_ids()


def test_existing_reclaimer_is_never_recreated_and_backup_can_remove_opt_in(app_factory):
    app = app_factory(); seed(app); baseline = app.state.backup.export()
    with TestClient(app) as client:
        install(client, choice(True)); before = snapshot(app)
        assert not client.get("/api/mfd/templates").json()["canCreateReclaimer"]
        assert client.put(URL, headers=revision(client), json={**choice(True), "confirmed": True}).status_code == 422
        assert snapshot(app) == before
        app.state.backup.import_backup(baseline); app.state.config.invalidate()
        assert "reclaimer" not in app.state.mfd.profile_ids()
        assert len(app.state.mfd.read("mfd")[0]["profiles"][0]["screens"]) == 2


def test_screen_limit_does_not_partially_install(app_factory):
    app = app_factory(); document = seed(app); base = document["profiles"][0]["screens"][1]
    document["profiles"][0]["screens"] += [{**deepcopy(base), "id": f"existing-{i}"} for i in range(96)]
    atomic_json_write(app.state.backup.store.paths["mfd"], document); before = snapshot(app)
    with TestClient(app) as client:
        assert client.put(URL, headers=revision(client), json={**choice(), "confirmed": True}).status_code == 422
    assert snapshot(app) == before


@pytest.mark.parametrize("asset", ["core/template-client.js", "mfd/template-picker.js"])
def test_new_assets_native_and_inert(app_factory, asset):
    with TestClient(app_factory()) as client:
        result = client.get("/assets/" + asset)
        assert result.status_code == 200 and "javascript" in result.headers["content-type"]
        assert all(word not in result.text for word in ["/api/commands", "innerHTML", "eval(", "WebSocket(", "setInterval("])
