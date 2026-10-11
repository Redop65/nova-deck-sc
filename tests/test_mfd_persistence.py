"""All files TEMP, all actions/output blocked by the Phase 0 harness."""
from base64 import b64decode
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import json
from pathlib import Path
from threading import Barrier

from fastapi.testclient import TestClient
import pytest

from app.mfd.models import DocumentError, LAYOUTS, validate_document
from app.persistence import ConfigurationStore, RecoveryError, atomic_json_write, json_bytes


def config_document():
    return {"schemaVersion": 1, "revision": 0, "profiles": [{"id": "default", "screens": [{
        "id": "overview", "name": "Overview", "description": "No game data",
        "widgets": [{"id": "reserved", "kind": "future-placeholder"}],
        "layouts": {variant: {"columns": 12, "rows": 12, "items": [{"widgetId": "reserved", "x": 0, "y": 0, "width": 2, "height": 2}]} for variant in LAYOUTS},
    }, {"id": "operations", "name": "Operations", "widgets": [], "layouts": {}}]}]}


def data_document(source="manual"):
    return {"schemaVersion": 1, "revision": 0, "records": [{"id": "note", "profileId": "default", "screenId": "overview",
        "source": source, "value": None if source == "unavailable" else "Manual test entry — not telemetry",
        "units": None, "updatedAt": "2026-10-10T12:00:00Z", "provenance": "Synthetic isolated fixture"}]}


def revision(client):
    return {"If-Match": client.get("/api/mfd/revision").headers["ETag"]}


def paths(app):
    return app.state.backup.store.paths


def snapshot(app):
    return {name: path.read_bytes() if path.exists() else None for name, path in paths(app).items()}


def seed(app):
    atomic_json_write(paths(app)["mfd"], config_document())
    atomic_json_write(paths(app)["mfd-data"], data_document())


def test_missing_documents_are_read_only_empty_and_deck_works(app_factory):
    app = app_factory()
    before = snapshot(app)
    with TestClient(app) as client:
        for kind, field in (("mfd", "profiles"), ("mfd-data", "records")):
            response = client.get(f"/api/mfd/documents/{kind}")
            assert response.status_code == 200
            assert response.json()["status"] == "missing"
            assert response.json()["document"][field] == []
        assert client.get("/api/mfd/profiles/default/screens").json()["screens"] == []
        assert client.get("/api/profiles/default").status_code == 200
    assert snapshot(app) == before


def test_create_and_read_screens_data_revision_and_private_backup(app_factory):
    app = app_factory()
    with TestClient(app) as client:
        saved = client.put("/api/mfd/documents/mfd", headers=revision(client), json=config_document())
        assert saved.status_code == 200, saved.text
        assert saved.json()["document"]["revision"] == 1
        backup = paths(app)["buttons"].parent / "backups" / saved.json()["local_backup"]
        assert backup.is_file()
        result = client.get("/api/mfd/profiles/default/screens/overview")
        assert result.json()["screen"]["name"] == "Overview"
        assert len(client.get("/api/mfd/profiles/default/screens").json()["screens"]) == 2
        saved_data = client.put("/api/mfd/documents/mfd-data", headers=revision(client), json=data_document())
        assert saved_data.status_code == 200, saved_data.text
        assert saved_data.json()["document"]["records"][0]["source"] == "manual"
        assert client.get("/api/mfd/revision").json()["documents"]["mfd-data"]["documentRevision"] == 1


@pytest.mark.parametrize("kind", ["mfd", "mfd-data"])
@pytest.mark.parametrize("version", [0, 2, "1", True, None])
def test_invalid_versions_never_write(app_factory, kind, version):
    app = app_factory()
    before = snapshot(app)
    payload = config_document() if kind == "mfd" else data_document()
    payload["schemaVersion"] = version
    with TestClient(app) as client:
        assert client.put(f"/api/mfd/documents/{kind}", headers=revision(client), json=payload).status_code == 422
    assert snapshot(app) == before


@pytest.mark.parametrize("fault", ["unknown-profile", "duplicate-profile", "duplicate-screen", "unknown-layout", "duplicate-widget", "unknown-widget", "outside-grid", "negative", "fraction", "extra-field", "missing-version", "bad-visual"])
def test_structural_errors_report_without_overwrite(app_factory, fault):
    app = app_factory(); seed(app)
    before = snapshot(app); doc = config_document(); profile = doc["profiles"][0]; screen = profile["screens"][0]
    if fault == "unknown-profile": profile["id"] = "not-a-deck-profile"
    elif fault == "duplicate-profile": doc["profiles"].append(deepcopy(profile))
    elif fault == "duplicate-screen": profile["screens"].append(deepcopy(screen))
    elif fault == "unknown-layout": screen["layouts"]["watch"] = screen["layouts"]["desktop"]
    elif fault == "duplicate-widget": screen["widgets"].append(deepcopy(screen["widgets"][0]))
    elif fault == "unknown-widget": screen["layouts"]["desktop"]["items"][0]["widgetId"] = "missing"
    elif fault == "outside-grid": screen["layouts"]["desktop"]["items"][0]["width"] = 13
    elif fault == "negative": screen["layouts"]["desktop"]["items"][0]["x"] = -1
    elif fault == "fraction": screen["layouts"]["desktop"]["items"][0]["x"] = 1.5
    elif fault == "extra-field": screen["executable"] = "no"
    elif fault == "missing-version": doc.pop("schemaVersion")
    elif fault == "bad-visual": screen["visual"] = {"accent": "url(javascript:no)"}
    with TestClient(app) as client:
        result = client.put("/api/mfd/documents/mfd", headers=revision(client), json=doc)
        assert result.status_code == 422, result.text
        assert "detail" in result.json()
    assert snapshot(app) == before


@pytest.mark.parametrize("corrupt", [b"", b"{", b"null", b"[]", b"\xff"])
def test_damaged_mfd_never_blocks_deck_editor_and_original_is_backed_up(app_factory, corrupt):
    app = app_factory(); paths(app)["mfd"].write_bytes(corrupt)
    with TestClient(app) as client:
        assert client.get("/api/mfd/profiles/default/screens").status_code == 422
        assert client.get("/api/mfd/revision").json()["documents"]["mfd"]["status"] == "invalid"
        assert client.get("/api/profiles").status_code == 200
        saved = client.post("/api/buttons", headers=revision(client), json={"page_id": "flight", "button": {"id": "safe-deck", "name": "Safe", "keys": "N"}})
        assert saved.status_code == 201, saved.text
        assert paths(app)["mfd"].read_bytes() == corrupt
        backup = json.loads((paths(app)["buttons"].parent / "backups" / saved.json()["local_backup"]).read_text(encoding="utf-8"))
        assert b64decode(backup["private_recovery"]["mfd"]["bytes"]) == corrupt
        # Damaged bytes are never included in a downloadable backup.
        assert client.get("/api/backup/export").status_code == 422
        repaired = client.put("/api/mfd/documents/mfd", headers=revision(client), json=config_document())
        assert repaired.status_code == 200


def test_profile_isolation_and_missing_screen(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        assert client.get("/api/mfd/profiles/vulture/screens").json()["screens"] == []
        assert client.get("/api/mfd/profiles/vulture/screens/overview").status_code == 404
        assert client.get("/api/mfd/profiles/unknown/screens").status_code == 404
        assert client.get("/api/mfd/profiles/default/screens/unknown").status_code == 404


@pytest.mark.parametrize("variant", LAYOUTS)
def test_layout_write_changes_exactly_one_variant_and_conflicts(app_factory, variant):
    app = app_factory(); seed(app)
    before = deepcopy(config_document()["profiles"][0]["screens"][0]["layouts"])
    with TestClient(app) as client:
        headers = revision(client)
        url = f"/api/mfd/profiles/default/screens/overview/layouts/{variant}"
        replacement = {"columns": 8, "rows": 9, "items": []}
        assert client.put(url, headers=headers, json=replacement).status_code == 200
        assert client.put(url, headers=headers, json=before[variant]).status_code == 412
        now = client.get("/api/mfd/profiles/default/screens/overview").json()["screen"]["layouts"]
        assert now == {**before, variant: replacement}


@pytest.mark.parametrize("condition,expected", [(None, 428), ('"stale"', 412), ("*", 412)])
def test_mfd_writes_require_etag_without_implicit_retry(app_factory, condition, expected):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        headers = {} if condition is None else {"If-Match": condition}
        assert client.put("/api/mfd/documents/mfd", headers=headers, json=config_document()).status_code == expected
    assert snapshot(app) == before


def test_document_revision_and_external_edit_conflicts(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        doc = config_document(); doc["revision"] = 2
        assert client.put("/api/mfd/documents/mfd", headers=revision(client), json=doc).status_code == 412
        headers = revision(client)
        paths(app)["mfd"].write_text(json.dumps(config_document()) + "\n", encoding="utf-8")
        assert client.put("/api/mfd/documents/mfd", headers=headers, json=config_document()).status_code == 412


def test_two_device_concurrent_saves_have_one_winner(app_factory):
    app = app_factory(); seed(app); gate = Barrier(2)
    with TestClient(app) as phone, TestClient(app) as tablet:
        headers = revision(phone)
        def save(client, name):
            doc = config_document(); doc["profiles"][0]["screens"][0]["name"] = name
            gate.wait(timeout=3)
            return client.put("/api/mfd/documents/mfd", headers=headers, json=doc)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = [f.result(timeout=5) for f in [pool.submit(save, phone, "Phone"), pool.submit(save, tablet, "Tablet")]]
        assert sorted(result.status_code for result in results) == [200, 412]
        assert len(list(paths(app)["buttons"].parent.glob("backups/before-import-*.json"))) == 1


@pytest.mark.parametrize("source", ["manual", "calculated", "observed", "simulated", "unavailable"])
def test_data_provenance_round_trip_without_calculations(source):
    doc = validate_document("mfd-data", data_document(source), {"default"}, validate_document("mfd", config_document(), {"default"}))
    assert doc["records"][0]["source"] == source


@pytest.mark.parametrize("fault", ["source", "timezone", "profile", "screen", "widget", "unavailable", "checklist", "duplicate", "nonfinite"])
def test_invalid_operational_data(fault):
    doc = data_document(); record = doc["records"][0]
    if fault == "source": record["source"] = "live-telemetry"
    elif fault == "timezone": record["updatedAt"] = "2026-10-10T12:00:00"
    elif fault == "profile": record["profileId"] = "unknown"
    elif fault == "screen": record["screenId"] = "unknown"
    elif fault == "widget": record["widgetId"] = "unknown"
    elif fault == "unavailable": record["source"] = "unavailable"
    elif fault == "checklist": record["kind"] = "checklist"; record["value"] = {"step": "true"}
    elif fault == "duplicate": doc["records"].append(deepcopy(record))
    elif fault == "nonfinite": record["value"] = float("nan")
    with pytest.raises(DocumentError):
        validate_document("mfd-data", doc, {"default"}, validate_document("mfd", config_document(), {"default"}))


def test_checklist_progress_is_only_stored_not_executed():
    doc = data_document(); doc["records"][0].update(kind="checklist", value={"inspect": True, "launch": False})
    assert validate_document("mfd-data", doc, {"default"}, validate_document("mfd", config_document(), {"default"}))["records"][0]["value"]["inspect"] is True


def test_cannot_remove_screen_referenced_by_data(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    doc = config_document(); doc["profiles"][0]["screens"] = []
    with TestClient(app) as client:
        assert client.put("/api/mfd/documents/mfd", headers=revision(client), json=doc).status_code == 422
    assert snapshot(app) == before


@pytest.mark.parametrize("origin,expected", [("http://testserver", 200), ("http://evil.example", 403), ("null", 403), ("https://testserver", 403), ("http://[invalid", 403)])
def test_mfd_origin_validation_is_applied_to_writes_and_validation(app_factory, origin, expected):
    with TestClient(app_factory()) as client:
        assert client.post("/api/mfd/documents/mfd/validate", headers={"Origin": origin}, json=config_document()).status_code == expected


@pytest.mark.parametrize("body,expected", [(b"{", 422), (b"\xff", 422), (b" " * (2 * 1024 * 1024 + 1), 413)], ids=["malformed", "invalid-utf8", "oversized"])
def test_malformed_and_oversized_input_never_writes(app_factory, body, expected):
    app = app_factory(); before = snapshot(app)
    with TestClient(app) as client:
        assert client.put("/api/mfd/documents/mfd", headers=revision(client), content=body).status_code == expected
    assert snapshot(app) == before


def test_validation_is_inert_and_navigation_never_calls_actions(app_factory, monkeypatch):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        with monkeypatch.context() as guard:
            def forbidden(*args, **kwargs): pytest.fail("MFD accessed an action controller")
            for name in ("execute", "cancel", "set_afk"):
                guard.setattr(app.state.actions, name, forbidden)
            for _ in range(10):
                assert client.get("/api/mfd/profiles/default/screens").status_code == 200
                assert client.get("/api/profiles/vulture").status_code == 200
            assert client.post("/api/mfd/documents/mfd/validate", json=config_document()).status_code == 200
    assert snapshot(app) == before


def test_new_backup_contains_mfd_layouts_data_versions_and_no_obs_password(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        exported = client.get("/api/backup/export").json()
        assert exported["version"] == 2
        assert exported["schema_versions"] == {"mfd": 1, "mfd-data": 1}
        assert "password" not in exported["configuration"]["settings"]["obs"]
        assert "private_recovery" not in exported
        imported = client.post("/api/backup/import", headers=revision(client), json=exported)
        assert imported.status_code == 200, imported.text
        assert imported.json()["mfd_restored"] == ["mfd", "mfd-data"]
        after = client.get("/api/backup/export").json()
        for kind in ("mfd", "mfd-data"):
            assert after["configuration"][kind] == {**exported["configuration"][kind], "revision": 1}


@pytest.mark.parametrize("format", ["v1", "legacy", "v2-without-mfd"])
def test_old_imports_preserve_both_mfd_files_exactly(app_factory, format):
    app = app_factory(); seed(app)
    before = snapshot(app)
    with TestClient(app) as client:
        exported = client.get("/api/backup/export").json()
        exported["configuration"].pop("mfd"); exported["configuration"].pop("mfd-data")
        exported["schema_versions"] = {}
        if format == "v1": exported["version"] = 1
        payload = exported["configuration"]["buttons"] if format == "legacy" else exported
        assert client.post("/api/backup/import", headers=revision(client), json=payload).status_code == 200
    assert paths(app)["mfd"].read_bytes() == before["mfd"]
    assert paths(app)["mfd-data"].read_bytes() == before["mfd-data"]


@pytest.mark.parametrize("target", ["mfd", "mfd-data", "settings", "buttons"])
def test_bad_document_in_backup_rejects_all_changes(app_factory, target):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        exported = client.get("/api/backup/export").json()
        exported["configuration"][target] = []
        assert client.post("/api/backup/import", headers=revision(client), json=exported).status_code == 422
    assert snapshot(app) == before


@pytest.mark.parametrize("failure", ["buttons", "settings", "mfd", "mfd-data"])
def test_import_write_failure_rolls_back_all_four_documents(app_factory, monkeypatch, failure):
    app = app_factory(); seed(app); before = snapshot(app)
    original = app.state.backup._atomic_json_write
    def fail(path, data):
        if path == paths(app)[failure]: raise OSError("Inert storage failure")
        original(path, data)
    with TestClient(app) as client:
        exported = client.get("/api/backup/export").json()
        exported["configuration"]["buttons"]["title"] = "New"
        monkeypatch.setattr(app.state.backup, "_atomic_json_write", fail)
        result = client.post("/api/backup/import", headers=revision(client), json=exported)
        assert result.status_code == 503, result.text
    assert snapshot(app) == before
    assert not app.state.backup.store.journal.exists()


def test_mfd_backup_failure_prevents_write(app_factory, monkeypatch):
    app = app_factory(); seed(app); before = snapshot(app)
    def fail(*args, **kwargs): raise OSError("Inert backup failure")
    with TestClient(app) as client:
        monkeypatch.setattr("app.backup.atomic_json_write", fail)
        assert client.put("/api/mfd/documents/mfd", headers=revision(client), json=config_document()).status_code == 503
    assert snapshot(app) == before


class Crash(BaseException): pass


def test_interrupted_four_document_import_recovers_before_serving(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    manager = app.state.backup; exported = manager.export()
    exported["configuration"]["buttons"]["title"] = "Incomplete"
    original = manager._atomic_json_write
    def crash(path, data):
        if path == paths(app)["mfd-data"]: raise Crash()
        original(path, data)
    manager._atomic_json_write = crash
    with pytest.raises(Crash): manager.import_backup(exported)
    assert manager.store.journal.exists()
    with TestClient(app_factory()) as client:
        assert client.get("/api/profiles").status_code == 200
    assert snapshot(app) == before
    assert not manager.store.journal.exists()


def test_failed_mfd_rollback_preserves_journal_and_can_be_recovered(app_factory, monkeypatch):
    app = app_factory(); seed(app); before = snapshot(app)
    manager = app.state.backup; exported = manager.export()
    original = manager._atomic_json_write
    def crash(path, data):
        original(path, data)
        if path == paths(app)["mfd"]: raise Crash()
    manager._atomic_json_write = crash
    with pytest.raises(Crash): manager.import_backup(exported)
    def fail(*args, **kwargs): raise OSError("Inert recovery failure")
    with monkeypatch.context() as guard:
        guard.setattr("app.persistence.atomic_write_bytes", fail)
        with pytest.raises(RecoveryError):
            with manager.store.locked(): pass
    assert manager.store.journal.exists()
    with manager.store.locked(): pass
    assert snapshot(app) == before


def test_old_two_file_journal_identity_is_retained(app_factory):
    app = app_factory()
    legacy = ConfigurationStore(paths(app)["buttons"], paths(app)["settings"])
    assert legacy.journal == app.state.backup.store.journal


def test_no_personal_mfd_paths_allowed_in_factory(app_factory):
    with pytest.raises(AssertionError):
        app_factory(mfd_path=Path(__file__).resolve().parents[1] / "config/mfd.json")


def test_unknown_routes_layout_and_screen_never_write(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        for url, expected in [("/api/mfd/documents/unknown", 404),
                              ("/api/mfd/profiles/default/screens/overview/layouts/watch", 422),
                              ("/api/mfd/profiles/default/screens/unknown/layouts/desktop", 404)]:
            assert client.put(url, headers=revision(client), json={"columns": 12, "rows": 12, "items": []}).status_code == expected
    assert snapshot(app) == before


def test_mfd_atomic_replace_failure_leaves_missing_document_missing(app_factory, monkeypatch):
    app = app_factory(); before = snapshot(app); original = Path.replace
    def fail(path, target):
        if Path(target) == paths(app)["mfd"]: raise OSError("Inert rename failure")
        return original(path, target)
    with TestClient(app) as client:
        monkeypatch.setattr(Path, "replace", fail)
        assert client.put("/api/mfd/documents/mfd", headers=revision(client), json=config_document()).status_code == 503
    assert snapshot(app) == before
    assert not list(paths(app)["buttons"].parent.rglob("*.tmp"))


def test_four_document_recovery_never_clobbers_an_external_edit(app_factory):
    app = app_factory(); seed(app); manager = app.state.backup
    original = manager._atomic_json_write
    def crash(path, data):
        original(path, data)
        if path == paths(app)["mfd"]: raise Crash()
    manager._atomic_json_write = crash
    with pytest.raises(Crash): manager.import_backup(manager.export())
    paths(app)["mfd-data"].write_bytes(b'{"external": true}')
    before = snapshot(app)
    with pytest.raises(RecoveryError):
        with manager.store.locked(): pass
    assert snapshot(app) == before
    assert manager.store.journal.exists()


def test_restore_validates_mfd_against_incoming_not_previous_profiles(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        backup = client.get("/api/backup/export").json()
        backup["configuration"]["buttons"]["profiles"].append({"id": "new-ship", "name": "New ship", "pages": [{"id": "flight", "name": "Flight", "buttons": []}]})
        backup["configuration"]["mfd"]["profiles"].append({"id": "new-ship", "screens": [{"id": "new", "name": "New"}]})
        result = client.post("/api/backup/import", headers=revision(client), json=backup)
        assert result.status_code == 200, result.text
        assert client.get("/api/mfd/profiles/new-ship/screens/new").status_code == 200


def test_bad_schema_manifest_rejects_whole_backup(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        backup = client.get("/api/backup/export").json(); backup["schema_versions"]["mfd"] = 9
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 422
    assert snapshot(app) == before


@pytest.mark.parametrize("manifest", [{"mfd": True, "mfd-data": 1}, {"mfd": 1}, {"mfd": 1, "mfd-data": 1, "unknown": 1}, []])
def test_schema_manifest_must_match_included_documents_exactly(app_factory, manifest):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        backup = client.get("/api/backup/export").json(); backup["schema_versions"] = manifest
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 422
    assert snapshot(app) == before


def test_corrupt_data_does_not_block_deck_or_mfd_screen_reads(app_factory):
    app = app_factory(); seed(app); paths(app)["mfd-data"].write_bytes(b"{")
    with TestClient(app) as client:
        assert client.get("/api/mfd/profiles/default/screens").status_code == 200
        assert client.get("/api/mfd/documents/mfd-data").status_code == 422
        assert client.get("/api/profiles/default").status_code == 200
        saved = client.delete("/api/buttons/landing-gear", headers=revision(client))
        assert saved.status_code == 200
    assert paths(app)["mfd-data"].read_bytes() == b"{"


def test_valid_full_import_can_repair_two_corrupt_mfd_documents(app_factory):
    app = app_factory(); seed(app)
    with TestClient(app) as client:
        backup = client.get("/api/backup/export").json()
        paths(app)["mfd"].write_bytes(b"{"); paths(app)["mfd-data"].write_bytes(b"[")
        saved = client.post("/api/backup/import", headers=revision(client), json=backup)
        assert saved.status_code == 200, saved.text
        safety = json.loads((paths(app)["buttons"].parent / "backups" / saved.json()["local_backup"]).read_text(encoding="utf-8"))
        assert set(safety["private_recovery"]) == {"mfd", "mfd-data"}
        assert client.get("/api/mfd/documents/mfd").status_code == 200
        assert client.get("/api/mfd/documents/mfd-data").status_code == 200


def test_old_backup_preserves_even_orphaned_existing_mfd_bytes(app_factory):
    app = app_factory(); seed(app); before = snapshot(app)
    with TestClient(app) as client:
        backup = client.get("/api/backup/export").json(); backup["version"] = 1
        backup["configuration"].pop("mfd"); backup["configuration"].pop("mfd-data")
        backup["configuration"]["buttons"]["profiles"][0]["id"] = "renamed-profile"
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 200
        assert client.get("/api/profiles").status_code == 200
        assert client.get("/api/mfd/documents/mfd").status_code == 422
    assert paths(app)["mfd"].read_bytes() == before["mfd"]
    assert paths(app)["mfd-data"].read_bytes() == before["mfd-data"]


@pytest.mark.parametrize("kind", ["mfd", "mfd-data"])
def test_mfd_revision_exhaustion_is_safe(app_factory, kind):
    app = app_factory(); seed(app)
    doc = config_document() if kind == "mfd" else data_document(); doc["revision"] = 1_000_000_000
    atomic_json_write(paths(app)[kind], doc); before = snapshot(app)
    with TestClient(app) as client:
        assert client.put(f"/api/mfd/documents/{kind}", headers=revision(client), json=doc).status_code == 422
    assert snapshot(app) == before


def test_mfd_reads_and_writes_do_not_stop_an_active_simulated_afk(app_factory):
    app = app_factory()
    with TestClient(app) as client:
        started = client.put("/api/afk", json={"enabled": True, "test_mode": False}).json()
        assert started["enabled"] and started["test_mode"]
        assert client.put("/api/mfd/documents/mfd", headers=revision(client), json=config_document()).status_code == 200
        assert client.get("/api/mfd/profiles/default/screens").status_code == 200
        current = client.get("/api/afk").json()
        assert current["enabled"] and current["last_run"] == started["last_run"]
        assert client.put("/api/afk", json={"enabled": False}).json()["enabled"] is False


@pytest.mark.parametrize("url", ["/config/mfd.json", "/config/mfd-data.json", "/config/backups", "/assets/../../config/mfd-data.json", "/__preview__/contracts/mfd.js"])
def test_production_never_serves_private_mfd_files_or_runners(app_factory, url):
    with TestClient(app_factory()) as client:
        assert client.get(url).status_code == 404


def test_deep_json_backup_error_is_clear_not_an_unhandled_traceback(app_factory):
    app = app_factory(); before = snapshot(app)
    with TestClient(app) as client:
        response = client.post("/api/backup/import", headers=revision(client), content=b"[" * 2000 + b"0" + b"]" * 2000)
        assert response.status_code == 422
        assert response.json()["detail"]  # Decoder depth limits vary by runtime.
    assert snapshot(app) == before


def test_version_two_large_roundtrip_and_legacy_limit(app_factory):
    app = app_factory(); seed(app)
    # Inert storage payloads: unknown DECK metadata is preserved as before.
    deck = json.loads(paths(app)["buttons"].read_text(encoding="utf-8")); deck["fixturePadding"] = "A" * 1_100_000
    atomic_json_write(paths(app)["buttons"], deck)
    data = data_document(); data["records"][0]["value"] = "A" * 1_100_000
    atomic_json_write(paths(app)["mfd-data"], data)
    with TestClient(app) as client:
        exported = client.get("/api/backup/export")
        assert exported.status_code == 200, exported.text[:500]
        assert len(exported.content) > 2 * 1024 * 1024
        backup = exported.json()
        result = client.post("/api/backup/import", headers=revision(client), json=backup)
        assert result.status_code == 200, result.text[:500]
        # Same large payload with legacy version must retain its old 2 MB cap.
        backup["version"] = 1
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 413


def test_version_two_aggregate_limit_rejects_before_persisting(app_factory):
    app = app_factory(); before = snapshot(app)
    with TestClient(app) as client:
        assert client.post("/api/backup/import", headers=revision(client), content=b" " * (8 * 1024 * 1024 + 1)).status_code == 413
    assert snapshot(app) == before


def test_normalized_document_cannot_exceed_storage_size_limit():
    doc = data_document(); record = doc["records"][0]; record["value"] = ""
    record["value"] = "A" * (2 * 1024 * 1024 - len(json_bytes(doc)) - 1)
    assert len(json_bytes(doc)) < 2 * 1024 * 1024
    with pytest.raises(DocumentError, match="normalizado"):
        validate_document("mfd-data", doc, {"default"}, validate_document("mfd", config_document(), {"default"}))


def test_revision_increment_cannot_create_an_oversized_document(app_factory):
    app = app_factory(); seed(app)
    doc = validate_document("mfd-data", data_document(), {"default"}, validate_document("mfd", config_document(), {"default"}))
    doc["revision"] = 9; doc["records"][0]["value"] = ""
    doc["records"][0]["value"] = "A" * (2 * 1024 * 1024 - len(json_bytes(doc)))
    assert len(json_bytes(doc)) == 2 * 1024 * 1024
    atomic_json_write(paths(app)["mfd-data"], doc); before = snapshot(app)
    with TestClient(app) as client:
        result = client.put("/api/mfd/documents/mfd-data", headers=revision(client), json=doc)
        assert result.status_code == 422, result.text[:500]
    assert snapshot(app) == before
