from copy import deepcopy
import json

from tests.client import RevisionClient as TestClient
import pytest

from app.backup import BackupError, BackupManager
from app.config import ButtonConfig


def test_round_trip_preserves_profiles_macros_colors_icons_obs_and_afk(config_path, settings_path):
    manager = BackupManager(config_path, settings_path, "phase0")
    buttons_before = json.loads(config_path.read_text(encoding="utf-8"))
    settings_before = json.loads(settings_path.read_text(encoding="utf-8"))
    exported = manager.export()
    result = manager.import_backup(exported)
    assert json.loads(config_path.read_text(encoding="utf-8")) == buttons_before
    assert json.loads(settings_path.read_text(encoding="utf-8")) == settings_before
    safety_copy = json.loads((config_path.parent / "backups" / result["local_backup"]).read_text(encoding="utf-8"))
    assert safety_copy["configuration"]["buttons"] == buttons_before
    assert safety_copy["configuration"]["settings"] == settings_before
    assert "password" not in exported["configuration"]["settings"]["obs"]


@pytest.mark.parametrize("damage", ["version", "afk-range", "duplicate-button", "macro-limit"])
def test_invalid_backup_leaves_every_file_unchanged(config_path, settings_path, damage):
    manager = BackupManager(config_path, settings_path, "phase0")
    backup = manager.export()
    old_buttons = config_path.read_bytes()
    old_settings = settings_path.read_bytes()
    if damage == "version":
        backup["version"] = 999
    elif damage == "afk-range":
        backup["configuration"]["settings"]["afk"] = {"min_interval_seconds": 180, "max_interval_seconds": 60}
    elif damage == "duplicate-button":
        buttons = backup["configuration"]["buttons"]["profiles"][0]["pages"][0]["buttons"]
        buttons.append(deepcopy(buttons[0]))
    else:
        button = backup["configuration"]["buttons"]["profiles"][0]["pages"][1]["buttons"][-1]
        button["macro"] = [{"keys": "F1"}] * 21
    with pytest.raises(BackupError):
        manager.import_backup(backup)
    assert config_path.read_bytes() == old_buttons
    assert settings_path.read_bytes() == old_settings


def test_import_rolls_back_buttons_when_settings_write_fails(config_path, settings_path, monkeypatch):
    manager = BackupManager(config_path, settings_path, "phase0")
    backup = manager.export()
    backup["configuration"]["buttons"]["title"] = "Temporary new title"
    old_buttons = config_path.read_bytes()
    old_settings = settings_path.read_bytes()
    original_write = manager._atomic_json_write

    def fail_settings(path, data):
        if path == settings_path:
            raise OSError("inert disk failure")
        original_write(path, data)

    monkeypatch.setattr(manager, "_atomic_json_write", fail_settings)
    with pytest.raises(BackupError, match="restauró"):
        manager.import_backup(backup)
    assert config_path.read_bytes() == old_buttons
    assert settings_path.read_bytes() == old_settings


@pytest.mark.parametrize("overrides", [
    {"hold_ms": 5001},
    {"type": "macro", "keys": None, "macro": [{"keys": "F1", "delay_after_ms": 10001}]},
    {"type": "macro", "keys": None, "macro": [{"keys": "F1", "hold_ms": 5000, "delay_after_ms": 10000}] * 5},
    {"type": "obs", "keys": None, "obsAction": "set_scene"},
])
def test_invalid_action_parameters_are_rejected_without_saving(app_factory, config_path, overrides):
    old = config_path.read_bytes()
    with TestClient(app_factory()) as client:
        result = client.post("/api/buttons", json={"page_id": "flight", "button": {"id": "invalid", "name": "Invalid", "keys": "N", **overrides}})
    assert result.status_code == 422
    assert config_path.read_bytes() == old


def test_profile_object_format_and_button_lookup_remain_compatible(tmp_path):
    path = tmp_path / "legacy-profiles.json"
    path.write_text(json.dumps({"profiles": {"Default": {"pages": {"Flight": [{"id": "gear", "name": "Gear", "keys": "N"}]}}}}), encoding="utf-8")
    catalogue = ButtonConfig(path)
    assert catalogue.list_profiles() == [{"id": "default", "name": "Default"}]
    assert catalogue.get_button("default", "gear")["keys"] == "N"
    assert catalogue.get_profile("default")["pages"][0]["id"] == "flight"


def test_import_api_rejects_oversized_backup_before_saving(app_factory, config_path, settings_path):
    old = (config_path.read_bytes(), settings_path.read_bytes())
    with TestClient(app_factory()) as client:
        result = client.post("/api/backup/import", content=b" " * (2 * 1024 * 1024 + 1))
    assert result.status_code == 413
    assert (config_path.read_bytes(), settings_path.read_bytes()) == old
