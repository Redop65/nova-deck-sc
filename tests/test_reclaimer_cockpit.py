"""Phase 7C.4 · synthetic configurations and fail-closed outputs only."""
from copy import deepcopy

from fastapi.testclient import TestClient
import pytest

from app.mfd.models import LAYOUTS
from app.mfd.templates.reclaimer_cockpit import cockpit_screens
from app.mfd.widgets import INSTRUMENTS, create_widget_registry
from app.persistence import atomic_json_write
from tests.test_mfd_widgets import data_url, revision, seed, snapshot
from tests.test_ship_operations import choice, install as manual_install

URL = "/api/mfd/templates/reclaimer-cockpit"


def incorporate(client, body):
    headers = revision(client)
    preview = client.post(URL + "/preview", headers=headers, json=body)
    assert preview.status_code == 200, preview.text
    result = client.put(URL, headers=headers, json={**body, "confirmed": True})
    assert result.status_code == 200, result.text
    saved, prepared = result.json(), preview.json()
    assert saved["templateId"] == prepared["templateId"] == "reclaimer-cockpit"
    assert saved["screenIds"] == prepared["screenIds"]
    assert saved["design"]["profile"]["screens"][-4:] == prepared["preview"]["profile"]["screens"]
    return saved


@pytest.mark.parametrize("actions", [[], ["gear"], [f"button-{n}" for n in range(12)]])
def test_cockpit_cards_are_native_sized_and_disjoint_in_every_variant(actions):
    registry = create_widget_registry()
    screens = cockpit_screens("ship", actions, set())
    assert len(screens) == 4
    widgets = [w for screen in screens for w in screen["widgets"]]
    assert sorted(w["kind"] for w in widgets if w["kind"].startswith("telemetry-")) == sorted(INSTRUMENTS)
    groups = [w for w in widgets if w["kind"] == "action-group"]
    assert len(groups) == int(bool(actions))
    if actions:
        assert groups[0] in screens[2]["widgets"]
        assert groups[0]["config"]["actions"] == [{"profile_id": "ship", "button_id": key} for key in actions]
    for screen in screens:
        types = {w["id"]: registry.validate(w)[0] for w in screen["widgets"]}
        assert set(screen["layouts"]) == set(LAYOUTS)
        for layout in screen["layouts"].values():
            assert {p["widgetId"] for p in layout["items"]} == set(types)
            cells = set()
            for p in layout["items"]:
                minimum = types[p["widgetId"]].minimum
                assert p["width"] >= minimum[0] and p["height"] >= minimum[1]
                assert 0 <= p["x"] < p["x"] + p["width"] <= layout["columns"]
                assert 0 <= p["y"] < p["y"] + p["height"] <= layout["rows"] <= 120
                area = {(p["x"] + x, p["y"] + y) for x in range(p["width"]) for y in range(p["height"])}
                assert not cells.intersection(area)
                cells.update(area)
            assert len(cells) == layout["columns"] * layout["rows"]


def test_cockpit_preview_is_read_only_and_install_is_designer_compatible(app_factory, monkeypatch):
    app = app_factory()
    seed(app)
    before = snapshot(app)
    original = app.state.mfd.read("mfd")[0]
    with TestClient(app) as client, monkeypatch.context() as guard:
        def forbidden(*args, **kwargs):
            pytest.fail("A template must not invoke actions or AFK")

        for method in ("execute", "cancel", "set_afk"):
            guard.setattr(app.state.actions, method, forbidden)
        catalogue = client.get("/api/mfd/templates").json()
        assert [t["id"] for t in catalogue["templates"]][:2] == ["reclaimer", "reclaimer-cockpit"]
        preview = client.post(URL + "/preview", headers=revision(client), json=choice())
        assert preview.status_code == 200
        assert not preview.json()["createsProfile"] and preview.json()["preview"]["records"] == []
        assert '"keys"' not in preview.text and "password" not in preview.text
        assert snapshot(app) == before and not app.state.backup.backups_dir.exists()
        result = incorporate(client, choice())
        assert (app.state.backup.backups_dir / result["local_backup"]).is_file()
        after = snapshot(app)
        assert {key for key in before if after[key] != before[key]} == {"mfd"}
        current = app.state.mfd.read("mfd")[0]
        assert current["profiles"][1:] == original["profiles"][1:]
        first = current["profiles"][0]
        assert first["screens"][:-4] == original["profiles"][0]["screens"]
        assert first["initialScreenId"] == original["profiles"][0]["initialScreenId"]
        design = result["design"]
        payload = {"profile": design["profile"], "documentRevision": design["documentRevision"], "confirmations": []}
        check = client.post("/api/mfd/designer/profiles/default/validate", headers=revision(client), json=payload)
        assert check.status_code == 200 and check.json()["effects"] == []
        for screen_id in result["screenIds"]:
            runtime = client.get(f"/api/mfd/profiles/default/screens/{screen_id}/runtime").json()
            assert all(w["valid"] and not w.get("dataError") and w.get("datum") is None for w in runtime["widgets"])
        assert snapshot(app) == after


@pytest.mark.parametrize("patch", [
    {"createProfile": True, "targetProfileId": "reclaimer"},
    {"sourceProfileId": "prospector"}, {"targetProfileId": "missing"},
    {"templateVersion": 7}, {"actionIds": ["missile-mode"]}, {"actionIds": ["missing"]},
    {"actionIds": ["landing-gear", "landing-gear"]}, {"screens": []},
])
def test_invalid_cockpit_never_installs_or_creates_deck(app_factory, patch):
    app = app_factory()
    seed(app)
    before = snapshot(app)
    with TestClient(app) as client:
        body = {**choice(), **patch}
        headers = revision(client)
        assert client.post(URL + "/preview", headers=headers, json=body).status_code == 422
        assert client.put(URL, headers=headers, json={**body, "confirmed": True}).status_code == 422
    assert snapshot(app) == before and not app.state.backup.backups_dir.exists()


def test_unknown_template_confirmation_and_concurrent_configuration(app_factory):
    app = app_factory()
    seed(app)
    with TestClient(app) as client:
        before = snapshot(app)
        headers = revision(client)
        body = choice(actions=[])
        confirmed = {**body, "confirmed": True}
        assert client.post("/api/mfd/templates/invalid/preview", headers=headers, json=body).status_code == 404
        assert client.put("/api/mfd/templates/invalid", headers=headers, json=confirmed).status_code == 404
        assert client.put(URL, headers=headers, json=body).status_code == 409
        assert client.put(URL, json=confirmed).status_code == 428
        assert client.put(URL, headers={**headers, "Origin": "https://other.invalid"}, json=confirmed).status_code == 403
        assert client.post(URL + "/preview", headers=headers, json=body).status_code == 200
        assert snapshot(app) == before
        manual_install(client)
        after = snapshot(app)
        assert client.put(URL, headers=headers, json=confirmed).status_code == 412
        assert snapshot(app) == after


def test_cockpit_coexists_with_manual_reclaimer_and_never_reuses_progress(app_factory):
    app = app_factory()
    seed(app)
    with TestClient(app) as client:
        legacy = manual_install(client, choice(new=True))
        before = snapshot(app)
        body = {**choice(actions=[]), "sourceProfileId": "reclaimer", "targetProfileId": "reclaimer"}
        first = incorporate(client, body)
        field = data_url("rmc", profile="reclaimer", screen=first["screenIds"][2])
        assert client.put(field, headers=revision(client), json={"value": 12.5}).status_code == 200
        data = snapshot(app)["mfd-data"]
        second = incorporate(client, body)
        profile = second["design"]["profile"]
        assert profile["initialScreenId"] == legacy["screenIds"][0]
        assert profile["screens"][:-4] == first["design"]["profile"]["screens"]
        assert second["screenIds"] == [sid + "-2" for sid in first["screenIds"]]
        assert all(s["name"].startswith("Reclaimer 2 // ") for s in profile["screens"][-4:])
        assert client.get(field).json()["datum"]["value"] == 12.5
        assert client.get(data_url("rmc", profile="reclaimer", screen=second["screenIds"][2])).json()["datum"] is None
        assert snapshot(app)["mfd-data"] == data and snapshot(app)["buttons"] == before["buttons"]


@pytest.mark.parametrize("existing", [96, 97])
def test_cockpit_needs_exactly_four_free_slots(app_factory, existing):
    app = app_factory()
    document = seed(app)
    screens = document["profiles"][0]["screens"]
    screens.extend({**deepcopy(screens[1]), "id": f"existing-{i}"} for i in range(existing - len(screens)))
    atomic_json_write(app.state.backup.store.paths["mfd"], document)
    before = snapshot(app)
    with TestClient(app) as client:
        if existing == 96:
            assert len(incorporate(client, choice())["design"]["profile"]["screens"]) == 100
        else:
            assert client.put(URL, headers=revision(client), json={**choice(), "confirmed": True}).status_code == 422
            assert snapshot(app) == before and not app.state.backup.backups_dir.exists()
