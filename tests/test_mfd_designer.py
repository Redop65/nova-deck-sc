"""Phase 5. TEMP fixtures only; the global harness blocks personal/native I/O."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import json
from pathlib import Path
from threading import Barrier

from fastapi.testclient import TestClient
import pytest

from app.mfd.models import LAYOUTS
from app.backup import BackupError
from app.persistence import atomic_json_write, RevisionConflict
from tests.test_mfd_widgets import seed, snapshot, revision, data_url

URL = "/api/mfd/designer/profiles/default"


def draft(client):
    response = client.get(URL)
    assert response.status_code == 200, response.text
    result = response.json()
    return {"profile": result["profile"], "documentRevision": result["documentRevision"], "confirmations": []}, {"If-Match": result["revision"]}


def remove_widget(body, wid):
    screen = body["profile"]["screens"][0]
    screen["widgets"] = [w for w in screen["widgets"] if w["id"] != wid]
    for grid in screen["layouts"].values():
        grid["items"] = [p for p in grid["items"] if p["widgetId"] != wid]


def seed_values(client):
    assert client.put(data_url(), headers=revision(client), json={"value": 12.5}).status_code == 200
    assert client.put(data_url("checklist"), headers=revision(client), json={"value": {"controls": True, "route": False, "cargo": True}}).status_code == 200


def confirmed(client, body, headers):
    planned = client.post(URL + "/validate", headers=headers, json=body)
    assert planned.status_code == 200, planned.text
    body["confirmations"] = [e["key"] for e in planned.json()["effects"]]
    result = client.put(URL, headers=headers, json=body)
    assert result.status_code == 200, result.text
    return result.json()


def test_catalogue_snapshot_is_scoped_secret_free_and_inert(app_factory, monkeypatch):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client, monkeypatch.context() as guard:
        def forbidden(*args, **kwargs): pytest.fail("Designer reached an action/AFK executor")
        for method in ("execute", "cancel", "set_afk"):
            guard.setattr(app.state.actions, method, forbidden)
        result = client.get(URL)
        assert result.headers["ETag"] == result.json()["revision"]
        assert result.headers["Cache-Control"] == "no-store"
        assert len(result.json()["types"]) == 18
        assert any(t["kind"] == "telemetry-mission" and t["capabilities"] == ["read-telemetry"]
                   for t in result.json()["types"])
        assert sum(t["dataSource"] == "telemetry" for t in result.json()["types"]) == 11
        assert all(a["profile_id"] == "default" for a in result.json()["actions"])
        assert "password" not in result.text and '"keys"' not in result.text
        body, headers = draft(client)
        assert client.post(URL + "/validate", headers=headers, json=body).status_code == 200
        assert snapshot(app) == before
        assert client.put(URL, headers=headers, json=body).status_code == 200
    assert all(snapshot(app)[k] == before[k] for k in ("buttons", "settings", "mfd-data"))


def test_create_rename_duplicate_reorder_initial_delete_screen(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        body, headers = draft(client)
        copy = deepcopy(body["profile"]["screens"][1]); copy.update(id="new-screen", name="Nueva pantalla")
        body["profile"]["screens"].insert(0, copy); body["profile"]["initialScreenId"] = copy["id"]
        result = confirmed(client, body, headers)
        assert result["profile"]["screens"][0]["name"] == "Nueva pantalla"
        assert client.get("/api/mfd/profiles/default/screens").json()["initialScreenId"] == "new-screen"
        body, headers = draft(client); body["profile"]["screens"].pop(0); body["profile"]["initialScreenId"] = "overview"
        confirmed(client, body, headers)
        assert len(client.get(URL).json()["profile"]["screens"]) == 2


@pytest.mark.parametrize("variant", LAYOUTS)
def test_five_layout_edits_do_not_change_neighbours_or_other_profiles(app_factory, variant):
    app = app_factory(); seed(app); original = app.state.mfd.read("mfd")[0]
    with TestClient(app) as client:
        body, headers = draft(client); grids = deepcopy(body["profile"]["screens"][0]["layouts"])
        body["profile"]["screens"][0]["layouts"][variant]["rows"] += 1
        result = confirmed(client, body, headers)
        new_grids = result["profile"]["screens"][0]["layouts"]
        assert all(new_grids[v] == grids[v] for v in LAYOUTS if v != variant)
    assert app.state.mfd.read("mfd")[0]["profiles"][1:] == original["profiles"][1:]


@pytest.mark.parametrize("fault", ["overlap", "minimum", "missing-layout", "missing-placement", "outside", "arbitrary-kind", "script", "duplicate-step", "empty-step", "bad-range", "bad-precision", "invalid-accent", "initial-screen", "scope", "revision"])
def test_invalid_design_never_writes_or_creates_backup(app_factory, fault):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        body, headers = draft(client); s = body["profile"]["screens"][0]; w = s["widgets"][0]; g = s["layouts"]["desktop"]
        if fault == "overlap": g["items"][1]["x"] = 0
        elif fault == "minimum": g["items"][0]["width"] = 2
        elif fault == "missing-layout": del s["layouts"]["desktop"]
        elif fault == "missing-placement": g["items"].pop()
        elif fault == "outside": g["items"][0]["x"] = 120
        elif fault == "arbitrary-kind": w["kind"] = "js-plugin"
        elif fault == "script": w["config"]["script"] = "alert(1)"
        elif fault == "duplicate-step": s["widgets"][1]["config"]["steps"].append(deepcopy(s["widgets"][1]["config"]["steps"][0]))
        elif fault == "empty-step": s["widgets"][1]["config"]["steps"][0]["label"] = "  "
        elif fault == "bad-range": s["widgets"][2]["config"].update(minimum=10, maximum=1)
        elif fault == "bad-precision": s["widgets"][2]["config"]["precision"] = 7
        elif fault == "invalid-accent": w["visual"]["accent"] = "script"
        elif fault == "initial-screen": body["profile"]["initialScreenId"] = "missing"
        elif fault == "scope": body["profile"]["id"] = "vulture"
        else: body["documentRevision"] += 1
        code = 412 if fault == "revision" else 422
        assert client.post(URL + "/validate", headers=headers, json=body).status_code == code
        assert client.put(URL, headers=headers, json=body).status_code == code
    assert snapshot(app) == before
    assert not list(app.state.config.path.parent.glob("backups/*.json"))


@pytest.mark.parametrize("condition,code", [(None, 428), ('"stale"', 412), ("*", 412)])
def test_design_validation_and_save_require_captured_revision(app_factory, condition, code):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        body, _ = draft(client); headers = {} if condition is None else {"If-Match": condition}
        assert client.post(URL + "/validate", headers=headers, json=body).status_code == code
        assert client.put(URL, headers=headers, json=body).status_code == code
    assert snapshot(app) == before


@pytest.mark.parametrize("operation", ["widget", "screen", "step", "unit", "bounds", "precision", "kind"])
def test_destructive_changes_require_exact_confirmation_and_archive_original(app_factory, operation):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client); before = snapshot(app); original = app.state.mfd.read("mfd-data")[0]["records"]
        body, headers = draft(client); s = body["profile"]["screens"][0]
        if operation == "widget": remove_widget(body, "scu")
        elif operation == "screen": body["profile"]["screens"].pop(0)
        elif operation == "step": s["widgets"][1]["config"]["steps"].pop()
        elif operation == "unit": s["widgets"][2]["config"]["unit"] = "kg"
        elif operation == "bounds": s["widgets"][2]["config"]["maximum"] = 5
        elif operation == "precision": s["widgets"][2]["config"]["precision"] = 0
        else: s["widgets"][2].update(kind="action-group", config=deepcopy(s["widgets"][0]["config"]))
        planned = client.post(URL + "/validate", headers=headers, json=body).json()
        assert planned["effects"]
        assert snapshot(app) == before
        assert client.put(URL, headers=headers, json=body).status_code == 409
        body["confirmations"] = ["forged"]
        assert client.put(URL, headers=headers, json=body).status_code == 409
        assert snapshot(app) == before
        result = confirmed(client, body, headers)
        data = app.state.mfd.read("mfd-data")[0]
        assert len(data["archives"]) == len(planned["effects"])
        assert all(a["record"] in original and a["screen"]["id"] == "overview" for a in data["archives"])
        if operation == "step":
            assert next(r for r in data["records"] if r["widgetId"] == "checklist")["value"] == {"controls": True, "route": False}
        backup_path = app.state.config.path.parent / "backups" / result["local_backup"]
        backup = json.loads(backup_path.read_text(encoding="utf-8"))
        assert backup["configuration"]["mfd-data"]["records"] == original
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 200
        assert app.state.mfd.read("mfd-data")[0]["records"] == original
        assert client.get(data_url()).json()["datum"]["value"] == 12.5


def test_step_addition_text_reorder_preserve_ids_progress_and_existing_data(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client); before = app.state.mfd.read("mfd-data")[0]["records"]
        body, headers = draft(client); steps = body["profile"]["screens"][0]["widgets"][1]["config"]["steps"]
        steps.reverse(); steps[0]["label"] = "Nuevo texto"; steps.append({"id": "new-step", "label": "Verificar"})
        assert client.post(URL + "/validate", headers=headers, json=body).json()["effects"] == []
        confirmed(client, body, headers)
        data = app.state.mfd.read("mfd-data")[0]
        assert not data["archives"]
        checklist = next(r for r in data["records"] if r["widgetId"] == "checklist")
        assert checklist["id"] == before[1]["id"]
        assert checklist["value"] == {"cargo": True, "route": False, "controls": True, "new-step": False}
        assert data["records"][0] == before[0]


def test_duplicate_definitions_never_copy_operational_data(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client); data = snapshot(app)["mfd-data"]
        body, headers = draft(client); copy = deepcopy(body["profile"]["screens"][0]); copy["id"] = "copy"
        mapping = {w["id"]: w["id"] + "-copy" for w in copy["widgets"]}
        for w in copy["widgets"]: w["id"] = mapping[w["id"]]
        for g in copy["layouts"].values():
            for p in g["items"]: p["widgetId"] = mapping[p["widgetId"]]
        body["profile"]["screens"].append(copy); confirmed(client, body, headers)
        assert snapshot(app)["mfd-data"] == data
        assert client.get(data_url("scu-copy", screen="copy")).json()["datum"] is None


def test_invalid_and_disabled_deck_references_are_explicit_warnings_not_substituted(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        body, headers = draft(client)
        refs = [{"profile_id": "default", "button_id": "missing"}, {"profile_id": "vulture", "button_id": "landing-gear"}, {"profile_id": "default", "button_id": "missile-mode"}]
        body["profile"]["screens"][0]["widgets"][0]["config"]["actions"] = refs
        result = confirmed(client, body, headers)
        assert len(result["warnings"]) == 3
        assert result["profile"]["screens"][0]["widgets"][0]["config"]["actions"] == refs
        runtime = client.get("/api/mfd/profiles/default/screens/overview/runtime").json()
        assert all(a["disabled"] for a in runtime["widgets"][0]["actions"])


def test_two_devices_or_operational_write_invalidate_entire_stale_draft(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as phone, TestClient(app) as tablet:
        a, ah = draft(phone); b, bh = draft(tablet); a["profile"]["screens"][0]["name"] = "Phone"
        assert phone.put(URL, headers=ah, json=a).status_code == 200
        protected = snapshot(app); b["profile"]["screens"][0]["name"] = "Tablet"
        assert tablet.put(URL, headers=bh, json=b).status_code == 412
        assert snapshot(app) == protected and b["profile"]["screens"][0]["name"] == "Tablet"
        b, bh = draft(tablet)
        assert phone.put(data_url(), headers=revision(phone), json={"value": 2}).status_code == 200
        assert tablet.post(URL + "/validate", headers=bh, json=b).status_code == 412


def test_concurrent_profile_saves_have_one_winner(app_factory):
    app = app_factory(); seed(app); gate = Barrier(2)
    payload = app.state.designer.snapshot("default"); expected = payload["revision"]
    def save(name):
        body = {"profile": deepcopy(payload["profile"]), "documentRevision": payload["documentRevision"]}
        body["profile"]["screens"][0]["name"] = name; gate.wait(timeout=5)
        try: return app.state.designer.save("default", body, expected)["ok"]
        except RevisionConflict: return "conflict"
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(save, ["phone", "tablet"]))
    assert results.count(True) == 1 and results.count("conflict") == 1


def test_data_write_failure_rolls_back_design_and_operational_files(app_factory, monkeypatch):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client); before = snapshot(app); body, headers = draft(client); remove_widget(body, "scu")
        planned = client.post(URL + "/validate", headers=headers, json=body).json()
        body["confirmations"] = [e["key"] for e in planned["effects"]]
        original = app.state.backup._atomic_json_write
        def failed(path, payload):
            if Path(path).name == "mfd-data.json": raise OSError("Synthetic disk error")
            return original(path, payload)
        monkeypatch.setattr(app.state.backup, "_atomic_json_write", failed)
        assert client.put(URL, headers=headers, json=body).status_code == 503
        assert snapshot(app) == before
        assert list(app.state.config.path.parent.glob("backups/*.json"))


@pytest.mark.parametrize("origin,code", [("http://testserver", 200), ("http://evil.example", 403), ("null", 403)])
def test_designer_same_origin_and_malformed_payloads(app_factory, origin, code):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        body, headers = draft(client); headers["Origin"] = origin
        assert client.post(URL + "/validate", headers=headers, json=body).status_code == code
        assert client.put(URL, headers=revision(client), content=b"{").status_code == 422
        assert client.put(URL, headers=revision(client), content=b" " * (2 * 1024 * 1024 + 1)).status_code == 413


def test_old_configuration_read_without_disk_migration_and_new_visual_persisted(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        body, headers = draft(client); assert snapshot(app) == before
        body["profile"]["screens"][0]["widgets"][2]["visual"] = {"accent": "amber", "presentation": "large"}
        confirmed(client, body, headers)
        runtime = client.get("/api/mfd/profiles/default/screens/overview/runtime").json()
        assert runtime["widgets"][2]["visual"] == {"accent": "amber", "presentation": "large"}
        assert client.get(URL.replace("default", "missing")).status_code == 404


def test_archive_backup_export_import_roundtrip_without_obs_password(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client); body, headers = draft(client); remove_widget(body, "scu"); confirmed(client, body, headers)
        export = client.get("/api/backup/export").json()
        assert len(export["configuration"]["mfd-data"]["archives"]) == 1
        assert "password" not in export["configuration"]["settings"]["obs"]
        assert client.post("/api/backup/import", headers=revision(client), json=export).status_code == 200
        assert len(app.state.mfd.read("mfd-data")[0]["archives"]) == 1


def test_missing_mfd_profile_can_be_created_without_read_side_effect(app_factory):
    app = app_factory(); seed(app)
    app.state.mfd.store.paths["mfd"].unlink()
    atomic_json_write(app.state.mfd.store.paths["mfd-data"], {"schemaVersion": 1, "revision": 0, "records": []})
    before = snapshot(app)
    with TestClient(app) as client:
        body, headers = draft(client); assert not body["profile"]["screens"]
        assert snapshot(app) == before
        body["profile"]["screens"] = [{"id": "new", "name": "Bridge", "layouts": {v: {"columns": 4, "rows": 12, "items": []} for v in LAYOUTS}}]
        body["profile"]["initialScreenId"] = "new"
        confirmed(client, body, headers)
    assert app.state.mfd.read("mfd")[0]["profiles"][0]["initialScreenId"] == "new"


def test_other_ship_operational_records_are_not_archived_or_replaced(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client)
        vulture = client.put(data_url(profile="vulture"), headers=revision(client), json={"value": 25}).json()["datum"]
        body, headers = draft(client); remove_widget(body, "scu")
        plan = client.post(URL + "/validate", headers=headers, json=body).json()
        assert "record" not in plan["effects"][0] and "screen" not in plan["effects"][0]
        confirmed(client, body, headers)
        assert client.get(data_url(profile="vulture")).json()["datum"] == vulture
        assert client.get(URL.replace("default", "vulture")).json()["archiveCount"] == 0


def test_backup_failure_aborts_before_any_configuration_write(app_factory, monkeypatch):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        body, headers = draft(client); before = snapshot(app)
        def failed(): raise BackupError("Synthetic backup failure")
        monkeypatch.setattr(app.state.backup, "create_local_backup", failed)
        assert client.put(URL, headers=headers, json=body).status_code == 503
        assert snapshot(app) == before


def test_archive_limit_rejects_destructive_plan_and_keeps_every_record(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client); data = app.state.mfd.read("mfd-data")[0]
        data["archives"] = [{"id": f"archive-{i}", "record": data["records"][0], "screen": None,
                             "createdAt": "2026-10-11T00:00:00+00:00", "reason": "Historical"} for i in range(1000)]
        atomic_json_write(app.state.mfd.store.paths["mfd-data"], data)
        body, headers = draft(client); remove_widget(body, "scu"); before = snapshot(app)
        response = client.post(URL + "/validate", headers=headers, json=body)
        assert response.status_code == 422 and "1000" in response.text
        assert client.put(URL, headers=headers, json=body).status_code == 422
        assert snapshot(app) == before


@pytest.mark.parametrize("name", ["core/designer-client", "mfd/designer-draft", "mfd/designer", "mfd/local-preview"])
def test_designer_native_modules_are_served_locally_with_correct_mime(app_factory, name):
    with TestClient(app_factory()) as client:
        result = client.get(f"/assets/{name}.js")
        assert result.status_code == 200 and "javascript" in result.headers["Content-Type"]
        assert result.headers["Cache-Control"] == "no-cache, must-revalidate"


def test_local_preview_has_no_transport_or_native_execution_dependency():
    root = Path(__file__).resolve().parents[1]
    for name in ("designer", "designer-draft", "local-preview"):
        source = (root / f"frontend/assets/mfd/{name}.js").read_text(encoding="utf-8")
        assert not any(token in source for token in ("fetch(", "requestJson(", "/api/commands", "ActionClient", "actionClient", "innerHTML", "eval(", "setInterval("))
    css = (root / "frontend/assets/mfd-designer.css").read_text(encoding="utf-8")
    assert "#button-grid" not in css and ".deck-button" not in css


def test_preflight_confirmation_cannot_bless_newer_operational_data(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        seed_values(client); body, headers = draft(client); remove_widget(body, "scu")
        plan = client.post(URL + "/validate", headers=headers, json=body).json()
        body["confirmations"] = [e["key"] for e in plan["effects"]]
        assert client.put(data_url(), headers=revision(client), json={"value": 99}).status_code == 200
        before = snapshot(app)
        assert client.put(URL, headers=headers, json=body).status_code == 412
        assert snapshot(app) == before and client.get(data_url()).json()["datum"]["value"] == 99
