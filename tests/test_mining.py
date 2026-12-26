"""8A: synthetic mineral records and SDK frames only."""
from copy import deepcopy

import pytest

from app.mfd.mining import validate_run
from app.mfd.models import DocumentError
from app.mfd.telemetry import summary
from app.services.telemetry import TelemetryService, _make_reader
from tests.test_mfd_designer import URL, confirmed, draft
from tests.test_mfd_telemetry import local_client
from tests.test_mfd_widgets import data_url, revision, snapshot
from tools.preview import isolated_preview


RUN = dict(site="Zona 1", mass=1200.5, capacity=32, inerts=1, cost=200,
           ores=[dict(name="A", share=40.002, scu=10, recovery=90, price=1500),
                 dict(name="B", share=59.998, scu=5, recovery=None, price=None)])


@pytest.mark.parametrize("fault", [
    {"name": ""}, {"name": " b "}, {"share": 40.003}, {"scu": False}, {"scu": -1},
    {"price": 1e10}, {"price": "10"}, {"price": float("nan")}, {"recovery": 101},
    {"share": 0.0001}, {"estimated": 3}, {"name": "a\nb"},
])
def test_mining_rejects_invalid_inputs(fault):
    value = deepcopy(RUN)
    value["ores"][0].update(fault)
    with pytest.raises(DocumentError):
        validate_run(value)


def test_mining_roundtrip_and_conflicts(tmp_path):
    with isolated_preview(tmp_path / "run", cockpit="prospector") as app, local_client(app) as client:
        before = snapshot(app)
        path = data_url("mining-run", screen="prospector-cockpit-mining")
        headers = revision(client)
        for bad in [dict(capacity=0), dict(ores=RUN["ores"] * 7), dict(operatorMode="MINING")]:
            assert client.put(path, headers=headers, json={"value": RUN | bad}).status_code == 422
        assert snapshot(app) == before
        saved = client.put(path, headers=headers, json={"value": RUN})
        assert saved.status_code == 200 and saved.json()["local_backup"]
        assert client.put(path, headers=headers, json={"value": RUN | {"site": "X"}}).status_code == 412
        datum = client.get(path).json()["datum"]
        assert datum["source"] == "manual" and datum["value"] == RUN
        assert all(snapshot(app)[k] == before[k] for k in ("buttons", "settings", "mfd"))
        body, headers = draft(client)
        widget = body["profile"]["screens"][2]["widgets"][0]
        assert widget["kind"] == "mining-computer"
        widget["config"]["title"] = "Turno 2"
        confirmed(client, body, headers)
        assert client.get(path).json()["datum"] == datum
        backup = client.get("/api/backup/export").json()
        assert client.put(path, headers=revision(client), json={"value": RUN | {"cost": None}}).status_code == 200
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 200
        assert client.get(path).json()["datum"] == datum
        body, headers = draft(client)
        body["profile"]["screens"].pop(2)
        assert client.put(URL, headers=headers, json=body).status_code == 409
        assert client.get(path).json()["datum"] == datum


ORDER = dict(station="Estación", started=1800000000000, minutes=120, fee=250, collected=False)
TRIP = dict(lot=RUN, logged=1800000000000, minutes=45, orders=[ORDER], sale=None)


@pytest.mark.parametrize("changes", [
    {"minutes": 0}, {"minutes": True}, {"sale": 0}, {"logged": "ayer"},
    {"lot": RUN | {"expeditions": []}}, {"lot": RUN | {"cost": None}},
    {"orders": [ORDER] * 13}, {"orders": [ORDER | {"station": " "}]},
    {"orders": [ORDER | {"fee": -1}]}, {"orders": [ORDER | {"collected": 1}]},
    {"orders": [ORDER | {"minutes": 0}]}, {"orders": [], "sale": -1},
])
def test_invalid_expedition(changes):
    with pytest.raises(DocumentError):
        validate_run(RUN | {"expeditions": [TRIP | changes]})


def test_history_roundtrip_conflict_and_legacy_client(tmp_path):
    with isolated_preview(tmp_path / "run", cockpit="prospector") as app, local_client(app) as client:
        path = data_url("mining-run", screen="prospector-cockpit-mining")
        initial = revision(client)
        value = RUN | {"expeditions": [TRIP, TRIP | {"orders": [], "sale": 0}]}
        assert client.put(path, headers=initial, json={"value": value}).status_code == 200
        assert client.put(path, headers=initial, json={"value": value}).status_code == 412
        assert client.put(path, headers=revision(client), json={"value": RUN}).status_code == 422
        backup = client.get("/api/backup/export").json()
        closed = TRIP | {"orders": [ORDER | {"collected": True}], "sale": 1500}
        update = RUN | {"expeditions": [closed]}
        assert client.put(path, headers=revision(client), json={"value": update}).status_code == 200
        assert client.get(path).json()["datum"]["value"] == update
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 200
        assert client.get(path).json()["datum"]["value"] == value


QUOTE = dict(name="A", price=1200.25)
METHOD = dict(name="Proceso", recovery=87.5, fee=220, minutes=90)
INTEL = dict(catalog=[QUOTE], methods=[METHOD])


@pytest.mark.parametrize("invalid", [
    {"catalog": [QUOTE, QUOTE | {"name": " a "}]}, {"catalog": [QUOTE | {"price": -1}]},
    {"catalog": [QUOTE | {"price": True}]}, {"catalog": [QUOTE | {"price": 1.0001}]},
    {"methods": [METHOD, METHOD]}, {"methods": [METHOD | {"recovery": 101}]},
    {"methods": [METHOD | {"fee": -1}]}, {"methods": [METHOD | {"minutes": 1.5}]},
    {"methods": [METHOD | {"net": 200}]}, {"methods": [METHOD | {"minutes": 0}]},
])
def test_invalid_intelligence(invalid):
    with pytest.raises(DocumentError):
        validate_run(RUN | {"intelligence": INTEL | invalid})


def test_intelligence_legacy_and_backup(tmp_path):
    assert validate_run(RUN) == RUN
    with isolated_preview(tmp_path / "run", cockpit="prospector") as app, local_client(app) as client:
        path = data_url("mining-run", screen="prospector-cockpit-mining")
        old = RUN | {"expeditions": [TRIP]}
        new = old | {"intelligence": INTEL}
        headers = revision(client)
        assert client.put(path, headers=headers, json={"value": new}).status_code == 200
        assert client.put(path, headers=headers, json={"value": new}).status_code == 412
        assert client.put(path, headers=revision(client), json={"value": old}).status_code == 422
        backup = client.get("/api/backup/export").json()
        cleared = old | {"intelligence": {"catalog": [], "methods": []}}
        assert client.put(path, headers=revision(client), json={"value": cleared}).status_code == 200
        assert client.post("/api/backup/import", headers=revision(client), json=backup).status_code == 200
        assert client.get(path).json()["datum"]["value"] == new


def test_only_fresh_seated_operator_mode_is_shared():
    sim = pytest.importorskip("NOVA_7B.sim")
    service = TelemetryService("demo")
    service._reader = reader = _make_reader(True)
    reader.clock = lambda: 0
    for i, mode in enumerate([7, 6, 999, 7, 7]):
        f = sim.frame(i, "vuelo")
        f.actor.state.operator_mode = mode
        if i == 3:
            f.game.menu_open = True
        if i == 4:
            f.actor.state.locomotion = 1
        reader.process(f)
        assert "mining" not in summary(service)
        report = summary(service, mining=True)
        if i < 2:
            assert report["mining"] == {"operatorMode": ["MINING", "SCANNING"][i]}
        else:
            assert "mining" not in report
    reader.clock = lambda: 4
    assert "mining" not in summary(service, mining=True)
