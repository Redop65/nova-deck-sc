from pathlib import Path
import socket

import pytest
from fastapi.testclient import TestClient

from app.keyboard import KeyboardSender


ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["buttons.json", "settings.json"])
def test_real_configuration_reads_are_blocked(name):
    with pytest.raises(AssertionError, match="config/ real"):
        (ROOT / "config" / name).read_bytes()


def test_real_configuration_writes_are_blocked_before_open():
    with pytest.raises(AssertionError, match="config/ real"):
        (ROOT / "config" / "settings.json").write_text("should never be written")


def test_generated_files_cannot_be_written_into_repository():
    with pytest.raises(AssertionError, match="temporales"):
        (ROOT / "tests" / "forbidden-output.json").write_text("blocked")


def test_factory_rejects_non_temporary_configuration(app_factory):
    with pytest.raises(AssertionError, match="tmp_path"):
        app_factory(ROOT / "config" / "buttons.json")


def test_real_keyboard_output_is_blocked():
    with pytest.raises(AssertionError, match="Salida real"):
        KeyboardSender().send("F2")


def test_real_obs_client_is_blocked():
    import obsws_python
    with pytest.raises(AssertionError, match="Salida real"):
        obsws_python.ReqClient(host="127.0.0.1", port=4455)


def test_even_local_service_connections_are_blocked():
    with socket.socket() as connection:
        with pytest.raises(AssertionError, match="socket.connect"):
            connection.connect(("127.0.0.1", 4455))


def test_global_application_is_also_isolated():
    from app.main import app
    assert app.state.force_test_mode is True
    assert ROOT not in app.state.config.path.resolve().parents
    assert ROOT not in app.state.obs.settings_path.resolve().parents
    with TestClient(app) as client:
        assert client.post("/api/commands", json={"button_id": "landing-gear", "test_mode": False}).json()["test_mode"] is True
