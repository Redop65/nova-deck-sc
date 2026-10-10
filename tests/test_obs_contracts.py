import json
from types import SimpleNamespace

from tests.client import RevisionClient as TestClient
import pytest


class InertObs:
    """Captures the OBS protocol without sockets, processes, or recordings."""
    def __init__(self, recording=True):
        self.calls = []
        self.recording = recording

    def __getattr__(self, name):
        def request(*args):
            self.calls.append((name, args))
            if name == "get_record_status":
                return SimpleNamespace(output_active=self.recording)
            if name == "get_scene_item_id":
                return SimpleNamespace(scene_item_id=17)
        return request


@pytest.mark.parametrize("action,params,expected", [
    ("start_recording", {}, [("start_record", ())]),
    ("stop_recording", {}, [("stop_record", ())]),
    ("toggle_recording", {}, [("get_record_status", ()), ("stop_record", ())]),
    ("pause_recording", {}, [("pause_record", ())]),
    ("resume_recording", {}, [("resume_record", ())]),
    ("set_scene", {"sceneName": "Test Scene"}, [("set_current_program_scene", ("Test Scene",))]),
    ("toggle_mute", {"inputName": "Test Mic"}, [("toggle_input_mute", ("Test Mic",))]),
    ("set_source_visibility", {"sceneName": "Test Scene", "sourceName": "Test Camera", "visible": False}, [("get_scene_item_id", ("Test Scene", "Test Camera")), ("set_scene_item_enabled", ("Test Scene", 17, False))]),
])
def test_obs_actions_dispatch_only_to_inert_client(app_factory, settings_path, monkeypatch, action, params, expected):
    settings = json.loads(settings_path.read_text(encoding="utf-8"))
    settings["obs"]["enabled"] = True
    settings_path.write_text(json.dumps(settings), encoding="utf-8")
    fake = InertObs()
    monkeypatch.setattr("obsws_python.ReqClient", lambda **kwargs: fake)
    with TestClient(app_factory(force_test_mode=False)) as client:
        created = client.post("/api/buttons", json={"page_id": "camera-obs", "button": {"id": "test-obs", "name": "Test OBS", "type": "obs", "obsAction": action, **params}})
        assert created.status_code == 201
        result = client.post("/api/commands", json={"button_id": "test-obs"})
    assert result.status_code == 200
    assert result.json()["obs_action"] == action
    assert fake.calls == expected


def test_toggle_recording_starts_when_inert_obs_reports_stopped(app_factory, settings_path, monkeypatch):
    settings = json.loads(settings_path.read_text(encoding="utf-8"))
    settings["obs"]["enabled"] = True
    settings_path.write_text(json.dumps(settings), encoding="utf-8")
    fake = InertObs(recording=False)
    monkeypatch.setattr("obsws_python.ReqClient", lambda **kwargs: fake)
    with TestClient(app_factory(force_test_mode=False)) as client:
        assert client.post("/api/commands", json={"button_id": "obs-record"}).status_code == 200
    assert fake.calls == [("get_record_status", ()), ("start_record", ())]


def test_obs_failure_is_clear_does_not_leak_password_or_block_hotkeys(app_factory, settings_path, monkeypatch):
    settings = json.loads(settings_path.read_text(encoding="utf-8"))
    settings["obs"]["enabled"] = True
    settings_path.write_text(json.dumps(settings), encoding="utf-8")

    def unavailable(**kwargs):
        raise TimeoutError("fake failure with " + kwargs["password"])

    monkeypatch.setattr("obsws_python.ReqClient", unavailable)
    with TestClient(app_factory(force_test_mode=False)) as client:
        failed = client.post("/api/commands", json={"button_id": "obs-record"})
        unaffected = client.post("/api/commands", json={"button_id": "landing-gear", "test_mode": True})
    assert failed.status_code == 503
    assert "OBS no respondió" in failed.json()["detail"]
    assert settings["obs"]["password"] not in failed.text
    assert unaffected.status_code == 200
