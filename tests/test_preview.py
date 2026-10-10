from pathlib import Path
import socket

from fastapi.testclient import TestClient
import pytest

from tools.preview import isolated_preview, PreviewViolation


def test_preview_uses_temp_configs_and_force_test_bypasses_all_native_output(tmp_path):
    with isolated_preview(tmp_path / "preview") as app:
        assert app.state.force_test_mode is True
        assert app.state.config.path.parent == tmp_path / "preview"
        assert app.state.obs.settings_path.parent == tmp_path / "preview"
        with TestClient(app) as client:
            for button in ("quantum-drive", "mobiglas-to-map", "obs-record"):
                result = client.post("/api/commands", json={"button_id": button, "test_mode": False})
                assert result.status_code == 200
                assert result.json()["test_mode"] is True
            revision = client.get("/api/config/revision").headers["ETag"]
            saved = client.post("/api/buttons", headers={"If-Match": revision}, json={"page_id": "flight", "button": {"id": "preview-only", "name": "Preview", "keys": "N"}})
            assert saved.status_code == 201


def test_preview_blocks_real_config_and_outbound_obs_even_after_force_flag_mistake(tmp_path):
    with isolated_preview(tmp_path / "preview") as app:
        with pytest.raises((PreviewViolation, AssertionError)):
            (Path(__file__).resolve().parents[1] / "config/settings.json").read_bytes()
        with pytest.raises((PreviewViolation, AssertionError)):
            with socket.socket() as connection:
                connection.connect(("127.0.0.1", 4455))
        with pytest.raises(PreviewViolation):
            app.state.keyboard._send_locked("N")


def test_preview_refuses_a_repository_directory_before_writing():
    with pytest.raises(PreviewViolation, match="TEMP"):
        with isolated_preview(Path(__file__).resolve().parents[1]):
            pytest.fail("unsafe preview")


def test_preview_contract_runner_is_explicit_and_does_not_boot_the_app(tmp_path):
    with isolated_preview(tmp_path / "preview") as app, TestClient(app) as client:
        page = client.get("/__preview__/contracts")
        assert page.status_code == 200
        assert "import * as navigation" in page.text
        assert 'src="/assets/app.js' not in page.text
        assert client.get("/__preview__/contracts/core.js").status_code == 200
        assert client.get("/__preview__/contracts/dual.js").status_code == 200
        assert client.get("/__preview__/contracts/settings.js").status_code == 404
