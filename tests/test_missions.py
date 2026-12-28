"""Synthetic protobufs only. No game, keystrokes, OBS or personal profiles."""
import asyncio

import pytest
from fastapi.testclient import TestClient

from app.services.telemetry import TelemetryService, _make_reader
from tests.test_mfd_telemetry import PATH, local_client
from tools.preview import isolated_preview

sim = pytest.importorskip("NOVA_7B.sim")
KIND = "telemetry-mission"
HEADERS = {"X-Nova-Mission": "collector"}
JOURNAL = "/api/mfd/missions"


def frame(seq, revision=1, title=None):
    sample = sim.frame(seq, "a_pie")
    contract = sample.actor.state.tracked_contract
    contract.revision = revision
    if title:
        d = contract.details
        d.contract_id = "internal-id"
        d.title = title
        d.giver_name = "Private giver"
        d.current_objective.text = "Private destination"
        d.objectives_completed = 1
        d.objectives_total = 3
        d.ends_at_unix_ms = 100001
    return sample


def test_sparse_details_history_timeout_and_reconnect():
    reader = _make_reader(True)
    def view():
        return reader.missions.project(text=True, now_ms=40000)
    reader.process(frame(1))
    assert view()["state"] == "pending"
    reader.process(frame(2, title="A"))
    reader.process(frame(3))
    assert view()["title"] == "A" and view()["seconds"] == 61
    assert reader.missions.project(text=True, now_ms=100002)["seconds"] == 0
    reader.process(frame(4, 2))
    assert "title" not in view() and view()["state"] == "pending"
    reader.process(frame(5, 2, "B"))
    reader.process(frame(6, 2, "B"))
    assert view()["title"] == "B" and len(view()["history"]) == 2
    reader.process(sim.frame(7, "vuelo"))
    reader.process(sim.frame(8, "vuelo"))
    assert view()["state"] == "idle"
    assert [i["event"] for i in view()["history"]] == ["untracked", "updated", "tracked"]
    reader.reset("OFFLINE")
    reader.process(frame(9, 2))
    assert view()["state"] == "pending" and len(view()["history"]) == 3
    for i in range(10, 40):
        reader.process(frame(i, i, str(i)))
    assert len(view()["history"]) == 24
    assert "internal-id" not in str(view())


def test_no_actor_invalid_counts_and_no_deadline():
    reader = _make_reader(True)
    sample = frame(1, title="Example")
    d = sample.actor.state.tracked_contract.details
    d.ClearField("ends_at_unix_ms")
    d.objectives_total = 0
    reader.process(sample)
    result = reader.missions.project(text=True, now_ms=0)
    assert result["total"] is None and "seconds" not in result
    missing = sim.frame(2, "vuelo")
    missing.ClearField("actor")
    reader.process(missing)
    assert reader.missions.state == "unknown" and len(reader.missions.history) == 1


@pytest.mark.parametrize("lan,allow", [(False, False), (True, False), (True, True)])
def test_contract_endpoint_privacy_and_expiry(app_factory, lan, allow):
    app = app_factory()
    app.state.telemetry_lan = lan
    app.state.mission_text_lan = allow
    service = TelemetryService("live")
    reader = service._reader = _make_reader(False)
    reader.clock = lambda: 1
    reader.process(frame(1, title="Private title"))
    with (TestClient(app, client=("192.168.1.42", 50000), base_url="http://192.168.1.2:8765")
          if lan else local_client(app)) as client:
        # Attach only after startup so no service task or real socket can start.
        app.state.telemetry = service
        assert "Private" not in client.get(PATH).text
        url = PATH + "?instrument=" + KIND
        response = client.get(url)
        assert "no-store" in response.headers["cache-control"]
        data = response.json()["instruments"][KIND]
        assert data["completed"] == 1 and data["total"] == 3
        assert "internal-id" not in response.text
        assert ("Private" in response.text) == (not lan or allow)
        assert data["restricted"] == (lan and not allow)
        assert ("quantum" in data) == (not lan or allow)
        if "quantum" in data:
            assert set(data["quantum"]) == {"qt", "eta", "distance", "traveling"}
        assert ("location" in data) == (not lan)
        journal = client.get(JOURNAL, headers=HEADERS)
        assert journal.status_code == (403 if lan and not allow else 200)
        assert ("Private" in journal.text) == (not lan or allow)
        assert "internal-id" not in journal.text
        assert client.get(JOURNAL).status_code == 404
        assert "Private" not in client.get("/api/backup/export").text
        assert client.get(url, headers={"Origin": "http://example.org"}).status_code == 404
        reader.clock = lambda: 5
        assert "instruments" not in client.get(url).json()
        assert client.get(JOURNAL, headers=HEADERS).status_code != 200


def test_manual_session_correction_and_conflict(app_factory):
    app = app_factory()
    service = TelemetryService("live")
    reader = service._reader = _make_reader(False)
    reader.clock = lambda: 1
    reader.process(frame(1, title="Test"))
    with local_client(app) as client:
        app.state.telemetry = service
        geo = "/api/mfd/geography/"
        assert client.get(geo + "Earth", headers=HEADERS).status_code == 404
        assert client.get(geo + "Stanton", headers=HEADERS).json()["places"] > 0
        data = client.get(JOURNAL, headers=HEADERS).json()
        change = dict(revision=data["revision"], step=1, action="delivery", destination="Lorville")
        assert client.post(JOURNAL, headers=dict(HEADERS, Origin="https://example.org"), json=change).status_code == 404
        for invalid in ({"step": True}, {"destination": " "}, {"action": "run"}, {"extra": 1}):
            assert client.post(JOURNAL, headers=HEADERS, json=change | invalid).status_code == 422
        assert client.post(JOURNAL, headers=HEADERS, json=change).status_code == 200
        assert client.post(JOURNAL, headers=HEADERS, json=change).status_code == 409
        step = client.get(JOURNAL, headers=HEADERS).json()["records"][0]["steps"][0]
        assert step["confidence"] == "manual" and step["destination"] == "Lorville"
        assert step["text"] == "Private destination"
        assert "Private destination" not in client.get("/api/backup/export").text


def test_demo_contract_is_in_temporary_cockpit(tmp_path):
    with isolated_preview(tmp_path / "mission", instruments=True, cockpit="all") as app, local_client(app) as client:
        result = client.get("/api/mfd/profiles/default/screens/mission/runtime").json()
        assert result["widgets"][0]["valid"] and result["widgets"][0]["kind"] == KIND

    async def example():
        stream = sim.Simulation().stream(None)
        sample = await anext(stream)
        await stream.aclose()
        return sample.actor.state.tracked_contract.details
    assert asyncio.run(example()).objectives_total == 3
