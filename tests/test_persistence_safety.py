from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
from threading import Barrier, Event

from fastapi.testclient import TestClient
import pytest

from app.backup import BackupError, BackupManager
from app.config import ButtonConfig
from app.persistence import ConfigurationStore, RecoveryError, atomic_json_write
from app.settings import load_app_settings


def revision(client):
    return {"If-Match": client.get("/api/config/revision").headers["ETag"]}


@pytest.mark.parametrize("operation", ["create", "update", "delete", "import", "afk"])
@pytest.mark.parametrize("condition,expected", [(None, 428), ('"stale"', 412), ("*", 412)])
def test_every_configuration_write_requires_a_matching_revision(app_factory, config_path, settings_path, operation, condition, expected):
    before = config_path.read_bytes(), settings_path.read_bytes()
    with TestClient(app_factory()) as client:
        headers = {} if condition is None else {"If-Match": condition}
        button = {"id": "safe", "name": "Safe", "keys": "N"}
        if operation == "create":
            result = client.post("/api/buttons", headers=headers, json={"page_id": "flight", "button": button})
        elif operation == "update":
            result = client.put("/api/buttons/landing-gear", headers=headers, json={"page_id": "flight", "button": button})
        elif operation == "delete":
            result = client.delete("/api/buttons/landing-gear", headers=headers)
        elif operation == "import":
            result = client.post("/api/backup/import", headers=headers, json=client.get("/api/backup/export").json())
        else:
            result = client.put("/api/afk/settings", headers=headers, json={"min_interval_seconds": 60, "max_interval_seconds": 180})
        assert result.status_code == expected
        assert (config_path.read_bytes(), settings_path.read_bytes()) == before
        assert not list(config_path.parent.glob("backups/before-import-*.json"))


def test_concurrent_editor_writes_conflict_without_backup_collisions_or_lost_first_write(app_factory, config_path):
    application = app_factory()
    gate = Barrier(2)
    with TestClient(application) as phone, TestClient(application) as tablet:
        headers = revision(phone)

        def create(client, name):
            gate.wait(timeout=2)
            return client.post("/api/buttons", headers=headers, json={"page_id": "flight", "button": {"id": name, "name": name, "keys": "N"}})

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(create, phone, "phone"), pool.submit(create, tablet, "tablet")]
            results = [future.result(timeout=5) for future in futures]
        assert sorted(result.status_code for result in results) == [201, 412]
        assert len(list(config_path.parent.glob("backups/before-import-*.json"))) == 1
        failed = next(index for index, result in enumerate(results) if result.status_code == 412)
        client, name = ((phone, "phone"), (tablet, "tablet"))[failed]
        assert client.post("/api/buttons", headers=revision(client), json={"page_id": "flight", "button": {"id": name, "name": name, "keys": "N"}}).status_code == 201
        pages = phone.get("/api/profiles/default").json()["profile"]["pages"]
        assert {"phone", "tablet"} <= {button["id"] for page in pages for button in page["buttons"]}
        copies = list(config_path.parent.glob("backups/before-import-*.json"))
        assert len(copies) == 2
        for copy in copies:
            assert json.loads(copy.read_text(encoding="utf-8"))["format"] == "nova-deck-backup"
        assert not list(config_path.parent.rglob("*.tmp"))


def test_parallel_backup_managers_create_all_unique_valid_copies(config_path, settings_path):
    def backup(index):
        return BackupManager(config_path, settings_path, "test").create_local_backup()

    with ThreadPoolExecutor(max_workers=4) as pool:
        names = list(pool.map(backup, range(16)))
    assert len(set(names)) == 16
    for name in names:
        data = json.loads((config_path.parent / "backups" / name).read_text(encoding="utf-8"))
        assert data["configuration"]["buttons"] == json.loads(config_path.read_text(encoding="utf-8"))


def test_external_edit_with_unchanged_mtime_invalidates_revision_and_catalogue(app_factory, config_path):
    with TestClient(app_factory()) as client:
        headers = revision(client)
        stamp = config_path.stat()
        data = json.loads(config_path.read_text(encoding="utf-8"))
        data["profiles"][0]["pages"][0]["buttons"][0]["name"] = "Manual external edit"
        config_path.write_text(json.dumps(data), encoding="utf-8")
        os.utime(config_path, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        result = client.delete("/api/buttons/landing-gear", headers=headers)
        assert result.status_code == 412
        buttons = client.get("/api/profiles/default").json()["profile"]["pages"][0]["buttons"]
        assert buttons[0]["name"] == "Manual external edit"


@pytest.mark.parametrize("fault", ["replace", "fsync", "serialize"])
def test_atomic_write_failure_preserves_original_bytes_and_removes_temporary(tmp_path, monkeypatch, fault):
    path = tmp_path / "safe.json"
    original = b'{"safe": true}\n'
    path.write_bytes(original)

    def fail(*args):
        raise OSError("inert storage failure")

    if fault == "replace":
        monkeypatch.setattr(Path, "replace", fail)
    elif fault == "fsync":
        monkeypatch.setattr("app.persistence.os.fsync", fail)
    with pytest.raises((OSError, ValueError)):
        atomic_json_write(path, {"number": float("nan")} if fault == "serialize" else {"safe": False})
    assert path.read_bytes() == original
    assert not list(tmp_path.glob("*.tmp"))


def test_exclusive_backup_write_can_never_replace_an_existing_copy(tmp_path):
    path = tmp_path / "backup.json"
    old = b'{"previous": true}'
    path.write_bytes(old)
    with pytest.raises(FileExistsError):
        atomic_json_write(path, {"previous": False}, exclusive=True)
    assert path.read_bytes() == old
    assert not list(tmp_path.glob("*.tmp"))


def test_backup_failure_prevents_editor_write(app_factory, config_path, settings_path, monkeypatch):
    before = config_path.read_bytes(), settings_path.read_bytes()

    def unavailable(*args, **kwargs):
        raise OSError("inert backup storage failure")

    with TestClient(app_factory()) as client:
        headers = revision(client)
        monkeypatch.setattr("app.backup.atomic_json_write", unavailable)
        result = client.delete("/api/buttons/landing-gear", headers=headers)
        assert result.status_code == 500
    assert (config_path.read_bytes(), settings_path.read_bytes()) == before


def test_editor_replace_failure_retains_catalogue_and_safety_backup(app_factory, config_path, monkeypatch):
    before = config_path.read_bytes()
    original_replace = Path.replace

    def unavailable(path, target):
        if Path(target) == config_path:
            raise OSError("inert catalogue replace failure")
        return original_replace(path, target)

    with TestClient(app_factory()) as client:
        headers = revision(client)
        monkeypatch.setattr(Path, "replace", unavailable)
        result = client.delete("/api/buttons/landing-gear", headers=headers)
        assert result.status_code == 500
    assert config_path.read_bytes() == before
    assert len(list(config_path.parent.glob("backups/before-import-*.json"))) == 1
    assert not list(config_path.parent.rglob("*.tmp"))


def test_afk_settings_write_failure_keeps_file_and_active_range(app_factory, settings_path, monkeypatch):
    before = settings_path.read_bytes()

    def unavailable(*args):
        raise OSError("inert settings write failure")

    with TestClient(app_factory()) as client:
        headers = revision(client)
        initial = client.get("/api/afk").json()
        monkeypatch.setattr("app.settings.atomic_json_write", unavailable)
        result = client.put("/api/afk/settings", headers=headers, json={"min_interval_seconds": 60, "max_interval_seconds": 180})
        assert result.status_code == 422
        current = client.get("/api/afk").json()
        assert (current["min_delay_seconds"], current["max_delay_seconds"]) == (initial["min_delay_seconds"], initial["max_delay_seconds"])
    assert settings_path.read_bytes() == before


@pytest.mark.parametrize("target", ["buttons", "settings"])
def test_nonfinite_import_data_is_rejected_without_any_configuration_write(config_path, settings_path, target):
    manager = BackupManager(config_path, settings_path, "test")
    payload = manager.export()
    payload["configuration"][target]["unknown-number"] = float("nan")
    before = config_path.read_bytes(), settings_path.read_bytes()
    with pytest.raises(BackupError):
        manager.import_backup(payload)
    assert (config_path.read_bytes(), settings_path.read_bytes()) == before


def test_invalid_direct_catalogue_action_cannot_overwrite_configuration(config_path):
    original = config_path.read_bytes()
    with pytest.raises(ValueError):
        ButtonConfig(config_path).create_button("default", "flight", {"id": "bad", "name": "Bad", "keys": "Mouse99"})
    assert config_path.read_bytes() == original


@pytest.mark.parametrize("target,key,value", [("profile", "id", []), ("profile", "name", 7), ("page", "id", {}), ("page", "name", " ")])
def test_malformed_profile_or_page_is_reported_without_unhandled_type_error(app_factory, config_path, target, key, value):
    data = json.loads(config_path.read_text(encoding="utf-8"))
    selected = data["profiles"][0] if target == "profile" else data["profiles"][0]["pages"][0]
    selected[key] = value
    config_path.write_text(json.dumps(data), encoding="utf-8")
    before = config_path.read_bytes()
    with TestClient(app_factory()) as client:
        result = client.get("/api/status")
        assert result.status_code == 200
        assert result.json()["configuration"]["ok"] is False
        assert "necesita" in result.json()["configuration"]["error"]
    assert config_path.read_bytes() == before


class InertCrash(BaseException):
    pass


def interrupted_import(config_path, settings_path):
    manager = BackupManager(config_path, settings_path, "test")
    payload = manager.export()
    payload["configuration"]["buttons"]["title"] = "Interrupted title"
    payload["configuration"]["settings"]["app"]["default_theme"] = "amber-cockpit"
    original = manager._atomic_json_write

    def crash(path, data):
        if path == settings_path:
            raise InertCrash()
        original(path, data)

    manager._atomic_json_write = crash
    with pytest.raises(InertCrash):
        manager.import_backup(payload)
    return manager.store


def test_process_interruption_recovers_both_files_before_serving(app_factory, config_path, settings_path):
    before = config_path.read_bytes(), settings_path.read_bytes()
    store = interrupted_import(config_path, settings_path)
    assert store.journal.exists()
    assert config_path.read_bytes() != before[0]
    with TestClient(app_factory()) as client:
        assert client.get("/api/profiles").status_code == 200
    assert (config_path.read_bytes(), settings_path.read_bytes()) == before
    assert not store.journal.exists()


def test_readers_never_observe_half_an_import(app_factory, settings_path, monkeypatch):
    application = app_factory()
    written, release, read_started = Event(), Event(), Event()
    original_write = application.state.backup._atomic_json_write

    def staged_write(path, data):
        original_write(path, data)
        if path != settings_path:
            written.set()
            assert release.wait(2)

    monkeypatch.setattr(application.state.backup, "_atomic_json_write", staged_write)
    with TestClient(application) as phone, TestClient(application) as tablet:
        payload = phone.get("/api/backup/export").json()
        payload["configuration"]["buttons"]["title"] = "Paired import"
        payload["configuration"]["settings"]["app"]["default_theme"] = "amber-cockpit"
        headers = revision(phone)

        def read():
            read_started.set()
            return tablet.get("/api/backup/export")

        with ThreadPoolExecutor(max_workers=2) as pool:
            imported = pool.submit(phone.post, "/api/backup/import", headers=headers, json=payload)
            try:
                assert written.wait(2)
                reading = pool.submit(read)
                assert read_started.wait(2)
                assert not reading.done()
            finally:
                release.set()
            assert imported.result(timeout=2).status_code == 200
            data = reading.result(timeout=2).json()["configuration"]
        assert data["buttons"]["title"] == "Paired import"
        assert data["settings"]["app"]["default_theme"] == "amber-cockpit"


def test_failed_rollback_keeps_private_recovery_data_and_blocks_writes(config_path, settings_path, monkeypatch):
    before = config_path.read_bytes(), settings_path.read_bytes()
    store = interrupted_import(config_path, settings_path)

    def unavailable(*args):
        raise OSError("inert rollback failure")

    with monkeypatch.context() as context:
        context.setattr("app.persistence.atomic_write_bytes", unavailable)
        with pytest.raises(RecoveryError):
            with store.mutation('"anything"'):
                pytest.fail("must not reach writer")
    assert store.journal.exists()
    with ConfigurationStore(config_path, settings_path).locked():
        pass
    assert (config_path.read_bytes(), settings_path.read_bytes()) == before
    assert not store.journal.exists()


def test_import_rollback_failure_is_reported_as_unavailable_and_later_recoverable(app_factory, config_path, settings_path, monkeypatch):
    import app.persistence as persistence
    application = app_factory()
    before = config_path.read_bytes(), settings_path.read_bytes()
    original_json = application.state.backup._atomic_json_write
    original_bytes = persistence.atomic_write_bytes
    rollback = False

    def fail_settings(path, data):
        nonlocal rollback
        if path == settings_path:
            rollback = True
            raise OSError("inert settings failure")
        original_json(path, data)

    def fail_rollback(path, content, **kwargs):
        if rollback and path == config_path:
            raise OSError("inert rollback failure")
        original_bytes(path, content, **kwargs)

    with TestClient(application) as client:
        payload = client.get("/api/backup/export").json()
        payload["configuration"]["buttons"]["title"] = "Temporary interrupted title"
        headers = revision(client)
        with monkeypatch.context() as context:
            context.setattr(application.state.backup, "_atomic_json_write", fail_settings)
            context.setattr(persistence, "atomic_write_bytes", fail_rollback)
            result = client.post("/api/backup/import", headers=headers, json=payload)
            assert result.status_code == 503
            assert "Recuperación pendiente" in result.json()["detail"]
            assert application.state.backup.store.journal.exists()
            assert client.get("/api/config/revision").status_code == 503
        assert client.get("/api/config/revision").status_code == 200
    assert (config_path.read_bytes(), settings_path.read_bytes()) == before
    assert not application.state.backup.store.journal.exists()


def test_recovery_never_overwrites_an_unrelated_external_edit(config_path, settings_path):
    store = interrupted_import(config_path, settings_path)
    settings_path.write_text(json.dumps({"app": {"default_theme": "red-alert"}}), encoding="utf-8")
    before = config_path.read_bytes(), settings_path.read_bytes()
    with pytest.raises(RecoveryError):
        with store.locked():
            pytest.fail("unsafe read")
    assert (config_path.read_bytes(), settings_path.read_bytes()) == before
    assert store.journal.exists()


def test_rollback_removes_settings_created_when_original_was_absent(config_path, settings_path, monkeypatch):
    settings_path.unlink()
    manager = BackupManager(config_path, settings_path, "test")
    before = config_path.read_bytes()
    payload = manager.export()
    payload["configuration"]["buttons"]["title"] = "New title"
    original_unlink = Path.unlink
    failed = False

    def fail_commit(path, *args, **kwargs):
        nonlocal failed
        if path == manager.store.journal and not failed:
            failed = True
            raise OSError("inert commit marker failure")
        return original_unlink(path, *args, **kwargs)

    monkeypatch.setattr(Path, "unlink", fail_commit)
    with pytest.raises(BackupError, match="restauró"):
        manager.import_backup(payload)
    assert config_path.read_bytes() == before
    assert not settings_path.exists()
    assert not manager.store.journal.exists()


@pytest.mark.parametrize("payload", [[], {"app": None}, {"obs": []}, {"afk": None}, {"obs": {"port": True}}, {"app": {"default_theme": []}}, {"unknown": float("nan")}])
def test_invalid_settings_diagnosed_without_overwrite_or_secret_leak(settings_path, caplog, payload):
    settings_path.write_text(json.dumps(payload), encoding="utf-8")
    before = settings_path.read_bytes()
    result = load_app_settings(settings_path)
    assert result.default_theme == "dark-default"
    assert settings_path.read_bytes() == before
    assert "sin sobrescribir" in caplog.text


def test_legacy_obs_numeric_strings_remain_compatible(config_path, settings_path):
    from app.obs import ObsController
    data = json.loads(settings_path.read_text(encoding="utf-8"))
    data["obs"]["port"] = "4455"
    data["obs"]["timeout_seconds"] = "3"
    settings_path.write_text(json.dumps(data), encoding="utf-8")
    before = settings_path.read_bytes()
    assert ObsController(settings_path).public_status()["port"] == 4455
    assert BackupManager(config_path, settings_path, "test").export()["configuration"]["settings"]["obs"]["port"] == "4455"
    assert settings_path.read_bytes() == before
