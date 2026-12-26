import pytest
from fastapi.testclient import TestClient

from app.mfd.logistics import validate_sheet
from app.mfd.models import DocumentError
from tests.test_mfd_widgets import data_url, revision
from tools.preview import isolated_preview


SALVAGE = dict(site="A", capacity=20, costs=100, minutes=60, crew=2, rmc=4, cm=3, pending=2,
               rmcPrice=100, cmPrice=50)
ITEM = dict(name="A", scu=5, buy=40, sell=50)
CARGO = dict(capacity=10, costs=20, minutes=30, budget=500, items=[ITEM])
LEG = ITEM | dict(origin="A", destination="B", minutes=30, done=False, cost=20)
ROUTE = dict(capacity=10, budget=500, legs=[LEG])


@pytest.mark.parametrize("kind,value", [
    ("salvage-computer", SALVAGE | {"crew": 0}), ("salvage-computer", SALVAGE | {"rmc": -1}),
    ("cargo-computer", CARGO | {"items": [ITEM, ITEM]}), ("cargo-computer", CARGO | {"budget": True}),
    ("route-planner", ROUTE | {"legs": [LEG | {"destination": " a "}]}),
    ("route-planner", ROUTE | {"legs": [LEG | {"done": 1}]}),
])
def test_invalid_logistics(kind, value):
    with pytest.raises(DocumentError):
        validate_sheet(kind, value)


@pytest.mark.parametrize("ship,screen,kind,value", [
    ("reclaimer", "salvage", "salvage-computer", SALVAGE),
    ("vulture", "salvage", "salvage-computer", SALVAGE),
    ("hullc", "cargo", "cargo-computer", CARGO),
    ("hullc", "route", "route-planner", ROUTE),
])
def test_logistics_save(tmp_path, ship, screen, kind, value):
    with isolated_preview(tmp_path / "demo", cockpit=ship) as app, TestClient(app) as client:
        path = data_url(kind, screen=f"{ship}-cockpit-{screen}")
        headers = revision(client)
        assert client.put(path, headers=headers, json={"value": value}).status_code == 200
        assert client.put(path, headers=headers, json={"value": value}).status_code == 412
        assert client.get(path).json()["datum"]["value"] == value
