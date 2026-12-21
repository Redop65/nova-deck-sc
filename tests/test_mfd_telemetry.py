"""7C.2: synthetic telemetry in the isolated FastAPI harness."""
import asyncio
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest

from app.mfd.telemetry import summary
from tests.test_mfd_persistence import seed, snapshot


PATH = "/api/mfd/telemetry"
SCREENS = "/api/mfd/profiles/default/screens"


def sample(**changes):
    return {"source": "DEMO", "status": "LIVE", "receivedAt": "2026-12-19T11:22:33Z",
            "age": 14, "attempts": 1, "passphrase": "fake-secret",
            "data": {"speed": 0, "shields": 0, "power": {"engines": False, "extra": "fake-secret"},
                     "drive": "TRAVELING", "pulse": 72.2, "fps": 59,
                     "place": ["private"], "ship": "private", "seq": "124"}, **changes}


def stub(app, monkeypatch):
    calls = []

    def read():
        calls.append(asyncio.get_running_loop())
        return sample()

    monkeypatch.setattr(type(app.state.telemetry), "enabled", property(lambda _: True))
    monkeypatch.setattr(app.state.telemetry, "snapshot", read)
    return calls


def local_client(app):
    return TestClient(app, base_url="http://127.0.0.1:8765", client=("127.0.0.1", 51111))


def test_off_never_advertises_or_reads(app_factory, monkeypatch):
    app = app_factory()
    monkeypatch.setattr(app.state.telemetry, "snapshot", lambda: pytest.fail("reader off"))
    with local_client(app) as client:
        assert "telemetryAvailable" not in client.get(SCREENS).json()
        assert client.get(PATH).status_code == 404


def test_mfd_projection_is_private_read_only_and_independent(app_factory, monkeypatch):
    app = app_factory()
    seed(app)
    initial = snapshot(app)
    calls = stub(app, monkeypatch)
    with local_client(app) as client, monkeypatch.context() as guard:
        for method in ("cancel", "execute", "set_afk"):
            guard.setattr(app.state.actions, method, lambda *a, **kw: pytest.fail("action"))
        before = client.get(SCREENS)
        assert before.json()["telemetryAvailable"] and not calls
        for _ in range(2):
            response = client.get(PATH)
            assert response.status_code == 200 and "etag" not in response.headers
            assert "no-store" in response.headers["cache-control"]
            assert response.headers["cross-origin-resource-policy"] == "same-origin"
            assert response.json() == {
                "source": "DEMO", "status": "LIVE", "receivedAt": "2026-12-19T11:22:33+00:00",
                "age": 14, "data": {"speed": 0, "shields": 0, "engines": False,
                                    "drive": "TRAVELING", "pulse": 72.2, "fps": 59}}
        for method in ("POST", "PUT", "DELETE", "PATCH"):
            assert client.request(method, PATH).status_code == 405
        assert client.get(SCREENS).headers["etag"] == before.headers["etag"]
        for url in ("/api/status", "/api/backup/export", "/api/mfd/designer/profiles/default"):
            result = client.get(url)
            assert result.status_code == 200 and "receivedAt" not in result.text
            assert "telemetryAvailable" not in result.text
        assert len(calls) == 2 and calls[0] is calls[1]
        assert snapshot(app) == initial


@pytest.mark.parametrize("peer,host,lan,headers,allowed", [
    ("127.0.0.1", "localhost", False, {"Origin": "http://localhost:8765"}, True),
    ("::1", "[::1]", False, {}, True),
    ("192.168.1.77", "192.168.1.4", False, {}, False),
    ("192.168.1.77", "127.0.0.1", False, {"X-Forwarded-For": "127.0.0.1"}, False),
    ("192.168.1.77", "192.168.1.4", True, {}, True),
    ("::ffff:10.0.0.2", "10.0.0.1", True, {}, True),
    ("8.8.8.8", "10.0.0.1", True, {}, False),
    ("127.0.0.1", "external.invalid", True, {}, False),
    ("127.0.0.1", "127.0.0.1", True, {"Origin": "https://external.invalid"}, False),
    ("127.0.0.1", "127.0.0.1", True, {"Sec-Fetch-Site": "cross-site"}, False),
])
def test_visibility_requires_local_peer_and_explicit_lan(app_factory, monkeypatch, peer, host, lan, headers, allowed):
    app = app_factory()
    app.state.telemetry_lan = lan
    calls = stub(app, monkeypatch)
    # Starlette's test transport splits base_url at the first colon, even for
    # bracketed IPv6. Supply the actual HTTP Host independently of the peer.
    with TestClient(app, client=(peer, 50000), headers={"Host": f"{host}:8765", **headers}) as client:
        assert client.get(SCREENS).json().get("telemetryAvailable", False) is allowed
        assert client.get(PATH).status_code == (200 if allowed else 404)
        assert bool(calls) is allowed


@pytest.mark.parametrize("status", ["OFFLINE", "STALE", "AUTH", "DENIED", "CONNECTING", "LIMIT", "ERROR", "SCHEMA"])
def test_interrupted_stream_cannot_leak_prior_data(status):
    assert summary(SimpleNamespace(snapshot=lambda: sample(source="SC", status=status))) == {
        "source": "SC", "status": status, "data": {}}


@pytest.mark.parametrize("age", [None, -1, 3000, float("nan"), "0", True])
def test_unreliable_age_clears_readings(age):
    result = summary(SimpleNamespace(snapshot=lambda: sample(age=age)))
    assert result["status"] == "STALE" and not result["data"]


def test_malformed_or_omitted_values_do_not_become_fake_zeros():
    values = {"speed": False, "shields": "88", "power": {"engines": 1},
              "drive": "fake-secret", "fps": float("inf")}
    result = summary(SimpleNamespace(snapshot=lambda: sample(source="SC", data=values)))
    assert result["source"] == "SC" and set(result["data"].values()) == {None}


def test_unexpected_reader_error_preserves_mfd_and_hides_exceptions(app_factory, monkeypatch, caplog):
    app = app_factory()
    stub(app, monkeypatch)

    def broken():
        raise RuntimeError("fake-secret")

    monkeypatch.setattr(app.state.telemetry, "snapshot", broken)
    with local_client(app) as client:
        assert client.get(PATH).json() == {"source": "NONE", "status": "UNAVAILABLE", "data": {}}
        assert client.get(SCREENS).status_code == client.get("/api/profiles").status_code == 200
    assert "fake-secret" not in caplog.text
