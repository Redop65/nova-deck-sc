"""7C.7 · Native warning widgets use synthetic TEMP profiles, never live outputs."""
import json

import pytest

from app.mfd.models import LAYOUTS
from tests.test_mfd_designer import URL, confirmed, draft
from tests.test_mfd_telemetry import local_client
from tests.test_mfd_widgets import data_url, revision, seed, snapshot


def panel(**settings):
    return {"id": "warnings", "name": "Alertas",
            "widgets": [{"id": "master", "kind": "master-warning", "version": 1,
                         "config": {"title": "MASTER WARNING", **settings}}],
            "layouts": {variant: {"columns": 4, "rows": 7, "items": [
                {"widgetId": "master", "x": 0, "y": 0, "width": 4, "height": 7}]}
                for variant in LAYOUTS}}


def test_warning_design_roundtrip_without_telemetry_or_data_writes(app_factory, monkeypatch):
    app = app_factory()
    seed(app)
    before = snapshot(app)
    with local_client(app) as client, monkeypatch.context() as guard:
        for method in ("execute", "cancel", "set_afk"):
            guard.setattr(app.state.actions, method, lambda *a, **kw: pytest.fail("action"))
        body, headers = draft(client)
        body["profile"]["screens"].append(panel(shields=42, priority="polaris"))
        saved = confirmed(client, body, headers)
        widget = client.get("/api/mfd/profiles/default/screens/warnings/runtime").json()["widgets"][0]
        assert widget["valid"] and widget["capabilities"] == ["read-telemetry"]
        assert widget["config"] == dict(title="MASTER WARNING", description="", shields=42, hull=50,
                                        hydrogen=25, quantum=20, oxygen=30, priority="polaris")
        assert not {"actions", "datum"} & widget.keys()
        assert client.put(data_url("master", screen="warnings"), headers=revision(client),
                          json={"value": 10}).status_code == 422
        backup = client.get("/api/backup/export").json()
        assert "master-warning" in json.dumps(backup)
        assert all(snapshot(app)[key] == before[key] for key in ("buttons", "settings", "mfd-data"))
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 200
        assert client.get(URL).json()["profile"] == saved["profile"]
        restored = client.get("/api/backup/export").json()["configuration"]
        for key, document in backup["configuration"].items():
            if "revision" in document:
                assert restored[key]["revision"] > document["revision"]
                document["revision"] = restored[key]["revision"]
        assert restored == backup["configuration"]


@pytest.mark.parametrize("config", [
    {"shields": True}, {"hull": -1}, {"quantum": 101}, {"hydrogen": "20"},
    {"oxygen": 1.5}, {"oxygen": 0}, {"priority": "unknown"}, {"actions": []},
    {"history": []}, {"muted": True}, {"endpoint": "external"}, {"sound": True},
])
def test_invalid_warning_settings_do_not_overwrite(app_factory, config):
    app = app_factory()
    seed(app)
    before = snapshot(app)
    with local_client(app) as client:
        body, headers = draft(client)
        body["profile"]["screens"].append(panel(**config))
        assert client.put(URL, headers=headers, json=body).status_code == 422
        assert snapshot(app) == before
