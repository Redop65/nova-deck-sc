"""7C.5: fleet templates and temporary launchers. Never connect to the game."""
import pytest

from app.mfd.templates.service import TEMPLATES
from app.mfd.widgets import INSTRUMENTS
from app.services import telemetry
from tests.test_mfd_telemetry import local_client
from tests.test_mfd_widgets import revision, seed, snapshot
from tests.test_ship_operations import choice
from tests.test_telemetry import FakeReader, wait_for_stream
from tools.preview import isolated_preview, preview_options, preview_reader


SHIPS = {
    "vulture": ("salvage", "cargo"),
    "prospector": ("mining", "refinery"),
    "polaris": ("command", "hangar"),
    "corsair": ("exploration", "surface"),
    "hullc": ("cargo", "route"),
}


@pytest.mark.parametrize("ship", SHIPS)
@pytest.mark.parametrize("actions", [[], ["landing-gear", "mobiglas-to-map", "obs-record"]])
def test_ship_install_matches_preview_and_validates_in_designer(app_factory, ship, actions):
    app = app_factory()
    seed(app)
    original = app.state.mfd.read("mfd")[0]
    before = snapshot(app)
    tid = ship + "-cockpit"
    url = "/api/mfd/templates/" + tid
    body = choice(actions=actions)
    with local_client(app) as client:
        catalogue = client.get("/api/mfd/templates").json()
        info = next(t for t in catalogue["templates"] if t["id"] == tid)
        assert info["name"] == f"{'Hull C' if ship == 'hullc' else ship.title()} // Cabina"
        headers = revision(client)
        assert client.post(url + "/preview", headers=headers, json=choice(new=True)).status_code == 422
        assert client.put(url, headers=headers, json=body).status_code == 409
        preview = client.post(url + "/preview", headers=headers, json=body).json()
        assert snapshot(app) == before and not preview["createsProfile"]
        assert preview["screenIds"] == [f"{tid}-{key}" for key in ("bridge", "systems", *SHIPS[ship])]
        screens = preview["preview"]["profile"]["screens"]
        assert screens[2]["name"].endswith("// " + info["controlsScreen"])
        assert sorted(w["kind"] for s in screens[:2] for w in s["widgets"]) == sorted(INSTRUMENTS)
        mining = [w for w in screens[2]["widgets"] if w["kind"] == "mining-computer"]
        assert len(mining) == int(ship == "prospector")
        assert all(w["kind"] in {"operations-checklist", "manual-data-display", "action-group", "mining-computer",
                                 "salvage-computer", "cargo-computer", "route-planner"}
                   for s in screens[2:] for w in s["widgets"])
        groups = [w for s in screens for w in s["widgets"] if w["kind"] == "action-group"]
        assert len(groups) == int(bool(actions))
        if actions:
            assert groups[0] in screens[2]["widgets"]
            assert groups[0]["config"]["actions"] == [{"profile_id": "default", "button_id": key} for key in actions]
        saved = client.put(url, headers=headers, json={**body, "confirmed": True})
        assert saved.status_code == 200, saved.text
        design = saved.json()["design"]
        assert design["profile"]["screens"][-4:] == screens
        assert design["profile"]["screens"][:-4] == original["profiles"][0]["screens"]
        assert design["profile"]["initialScreenId"] == original["profiles"][0]["initialScreenId"]
        assert app.state.mfd.read("mfd")[0]["profiles"][1:] == original["profiles"][1:]
        assert (app.state.backup.backups_dir / saved.json()["local_backup"]).is_file()
        payload = {"profile": design["profile"], "documentRevision": design["documentRevision"]}
        result = client.post("/api/mfd/designer/profiles/default/validate", headers=revision(client), json=payload)
        assert result.status_code == 200 and result.json()["effects"] == []
        for sid in preview["screenIds"]:
            runtime = client.get(f"/api/mfd/profiles/default/screens/{sid}/runtime").json()
            assert all(w["valid"] and w.get("datum") is None for w in runtime["widgets"])
        assert client.put(url, headers=headers, json={**body, "confirmed": True}).status_code == 412
        after = snapshot(app)
        assert {k for k in before if after[k] != before[k]} == {"mfd"}


def test_fleet_namespaces_and_fresh_copies():
    occupied = set()
    for ship in ["reclaimer", *SHIPS]:
        _, build = TEMPLATES[f"{ship}-cockpit"]
        screens = build("default", [], occupied)
        assert all(s["id"] not in occupied for s in screens)
        occupied.add(screens[-1]["id"])
        screens[0]["widgets"].clear()
        repeated = build("default", [], occupied)
        assert len(repeated[0]["widgets"]) == 3
        assert all(s["id"].endswith("-2") for s in repeated)
        occupied.update(s["id"] for s in screens + repeated)
    assert len(occupied) == 48


@pytest.mark.parametrize("ship", ["reclaimer", *SHIPS])
def test_temporary_cockpit_opens_at_bridge_without_controls(tmp_path, ship):
    with isolated_preview(tmp_path / ship, cockpit=ship) as app, local_client(app) as client:
        assert app.state.force_test_mode and app.state.config.path.parent == tmp_path / ship
        response = client.get("/api/mfd/profiles/default/screens").json()
        assert response["initialScreenId"] == ship + "-cockpit-bridge"
        assert len(response["screens"]) == 4 and not response.get("telemetryAvailable")
        assert not any(w["kind"] == "action-group" for s in response["screens"] for w in s["widgets"])


@pytest.mark.parametrize("args", [
    ["--telemetry-demo", "--telemetry-live"], ["--telemetry-live", "--telemetry-lan"],
    ["--telemetry-lan", "--host", "0.0.0.0"], ["--cockpit", "../polaris"],
    ["--choose-cockpit", "--telemetry-demo"],
    ["--demo-quantum", "--telemetry-live"], ["--demo-quantum", "--telemetry-demo"],
    ["--choose-cockpit", "--demo-quantum"], ["--demo-quantum", "--telemetry-lan"],
])
def test_preview_rejects_ambiguous_options(args):
    with pytest.raises(SystemExit):
        preview_options(args)


def test_preview_cannot_silently_fall_back_to_demo(monkeypatch):
    monkeypatch.setattr(telemetry, "live_passphrase", lambda: None)
    with pytest.raises(SystemExit, match="Sin frase"):
        preview_reader(preview_options(["--telemetry-live"]))
    assert preview_reader(preview_options([])).snapshot()["source"] == "NONE"
    assert preview_reader(preview_options(["--telemetry-demo"])).snapshot()["source"] == "DEMO"


def test_quantum_demo_is_explicit_and_never_prompts_for_a_key(monkeypatch):
    answers = iter(["4", "3", "1"])
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    monkeypatch.setattr(telemetry, "live_passphrase", lambda: pytest.fail("LIVE prompt"))
    menu = preview_options(["--choose-cockpit"])
    assert menu.cockpit == "polaris"
    for args in (menu, preview_options(["--demo-quantum"])):
        assert args.telemetry_demo and not args.telemetry_live and not args.telemetry_lan
        service = preview_reader(args)
        assert service.snapshot()["source"] == "DEMO" and service._demo_scene == "quantum"
    with pytest.raises(ValueError):
        telemetry.TelemetryService("live", demo_scene="quantum")


def test_polaris_live_menu_uses_only_local_reader_and_temporary_data(tmp_path, monkeypatch):
    answers = iter(["4", "2", "1"])
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    args = preview_options(["--choose-cockpit"])
    assert args.cockpit == "polaris" and args.telemetry_live and not args.telemetry_demo
    assert args.host == "127.0.0.1" and not args.telemetry_lan
    reader = FakeReader()
    monkeypatch.setattr(telemetry, "live_passphrase", lambda: "synthetic-key")
    monkeypatch.setattr(telemetry, "_make_reader", lambda demo: pytest.fail("demo") if demo else reader)
    with isolated_preview(tmp_path / "session", cockpit=args.cockpit) as app:
        app.state.telemetry = preview_reader(args)
        before = snapshot(app)
        with local_client(app) as client:
            client.portal.call(wait_for_stream, app.state.telemetry)
            response = client.get("/api/mfd/telemetry?instrument=telemetry-ship").json()
            assert response["source"] == "SC" and response["status"] == "LIVE"
            assert response["instruments"]["telemetry-ship"]["faces"] == [0, 80]
            assert "synthetic-key" not in str(response)
            assert "synthetic-key" not in client.get("/api/backup/export").text
            reader.status = "OFFLINE"
            assert client.get("/api/mfd/telemetry").json() == {"source": "SC", "status": "OFFLINE", "data": {}}
            assert snapshot(app) == before
        assert reader.closed and reader.calls == [("synthetic-key", 2942)]
