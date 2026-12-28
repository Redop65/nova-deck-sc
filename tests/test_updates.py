import hashlib
import json
import socket
import ssl
from io import BytesIO
from urllib.error import HTTPError, URLError
from unittest.mock import Mock

import pytest

from app import updates


def metadata(tag="v2.10.0"):
    return {"tag_name": tag, "draft": False, "prerelease": False, "assets": [{
        "name": f"NOVA-Deck-SC-{tag[1:]}-win64.exe",
        "digest": "sha256:" + hashlib.sha256(b"test").hexdigest(), "size": 4,
        "browser_download_url": "http://example.invalid/untrusted",
    }]}


def test_version_and_fixed_origin():
    release = updates.candidate(metadata(), "2.9.9")
    assert release.url == "https://github.com/Redop65/nova-deck-sc/releases/download/v2.10.0/NOVA-Deck-SC-2.10.0-win64.exe"
    assert updates.candidate(metadata("v2.9.9"), "2.9.9") is None
    assert updates.candidate(metadata("v1.99.0"), "2.9.9") is None


@pytest.mark.parametrize("changes", [{"draft": True}, {"prerelease": True}, {"tag_name": "v2.2.2-beta"},
                                     {"tag_name": "v2.5.1/../"}, {"assets": []}])
def test_no_preview_or_broken_release(changes):
    with pytest.raises(ValueError):
        updates.candidate(metadata() | changes, "2.0.0")


@pytest.mark.parametrize("value", ["", "sha256:bad", None])
def test_missing_digest(value):
    data = metadata()
    data["assets"][0]["digest"] = value
    with pytest.raises(ValueError):
        updates.candidate(data, "2.0.0")


@pytest.mark.parametrize("body", [b"tes", b"fake", b"test-extra"])
def test_invalid_download_never_launched(body, tmp_path, monkeypatch):
    monkeypatch.setattr(updates, "latest", lambda: updates.candidate(metadata(), "2.0.0"))
    monkeypatch.setattr(updates, "fetch", lambda *_: BytesIO(body))
    monkeypatch.setattr("builtins.input", lambda *_: "s")
    with pytest.raises(ValueError):
        updates.check()


def test_valid_download_only_after_consent(monkeypatch):
    monkeypatch.setattr(updates, "latest", lambda: updates.candidate(metadata(), "2.0.0"))
    monkeypatch.setattr("builtins.input", lambda *_: "")
    assert not updates.check()
    monkeypatch.setattr("builtins.input", lambda *_: "s")
    monkeypatch.setattr(updates, "fetch", lambda *_: BytesIO(b"test"))
    monkeypatch.setattr(updates.subprocess, "CREATE_NEW_PROCESS_GROUP", 0, raising=False)
    paths = []
    monkeypatch.setattr(updates.subprocess, "Popen", lambda args, **kw: paths.append(updates.Path(args[0])))
    assert updates.check()
    assert len(paths) == 1 and paths[0].read_bytes() == b"test"
    paths[0].unlink()
    paths[0].parent.rmdir()


def test_offline_and_daily_check(monkeypatch, tmp_path):
    monkeypatch.setattr(updates, "STATE", tmp_path)
    calls = []
    monkeypatch.setattr(updates, "latest", lambda: calls.append(1))
    (tmp_path / ".offline").touch()
    assert not updates.check(True) and not calls
    (tmp_path / ".offline").unlink()
    assert not updates.check(True) and not updates.check(True)
    assert calls == [1]
    assert not updates.check() and calls == [1, 1]


@pytest.mark.parametrize("age,recent", [(-30, False), (-2, True), (-0.01, True),
                                         (0, True), (86399, True), (86400, False)])
def test_check_timestamp_skew_and_expiry(tmp_path, monkeypatch, age, recent):
    stamp = tmp_path / ".update-check"
    stamp.touch()
    now = stamp.stat().st_mtime + age
    monkeypatch.setattr(updates.time, "time", lambda: now)
    assert updates.checked_recently(stamp) is recent


def test_missing_daily_marker_does_not_block_check():
    stamp = Mock()
    stamp.stat.side_effect = FileNotFoundError()
    assert not updates.checked_recently(stamp)


@pytest.mark.parametrize("url", ["http://github.com/a", "https://github.com.example.invalid/a", "file:///test"])
def test_untrusted_redirect(url):
    with pytest.raises(ValueError):
        updates.GitHubRedirects().redirect_request(None, None, 302, "", {}, url)


@pytest.mark.parametrize("failure,expected", [
    (URLError(socket.gaierror()), "DNS"),
    (URLError(ssl.SSLCertVerificationError()), "TLS"),
    (URLError(TimeoutError()), "tiempo"),
    (PermissionError(), "permisos"),
    (HTTPError("hidden", 403, "", {"X-RateLimit-Remaining": "0"}, None), "limitó"),
    (HTTPError("hidden", 403, "", {}, None), "denegado"),
    (HTTPError("hidden", 404, "", {}, None), "404"),
    (HTTPError("hidden", 429, "", {}, None), "429"),
    (HTTPError("hidden", 503, "", {}, None), "503"),
    (json.JSONDecodeError("hidden", "", 0), "válida"),
])
def test_update_errors_do_not_stop_menu_or_leak_metadata(monkeypatch, capsys, failure, expected):
    monkeypatch.setattr(updates, "latest", Mock(side_effect=failure))
    assert updates.run_check() is False
    output = capsys.readouterr().out
    assert expected in output and updates.RELEASES in output and "hidden" not in output


@pytest.mark.parametrize("error", [TimeoutError(), URLError(ConnectionResetError()),
                                   HTTPError("hidden", 502, "", {}, None)])
def test_one_retry_for_transient_failure(monkeypatch, error):
    fetch = Mock(side_effect=[error, BytesIO(json.dumps(metadata("v2.0.0")).encode())])
    monkeypatch.setattr(updates, "fetch", fetch)
    monkeypatch.setattr(updates.time, "sleep", lambda _: None)
    assert updates.latest() is None
    assert fetch.call_count == 2


def test_failed_timestamp_does_not_report_a_network_problem(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(updates, "STATE", tmp_path)
    monkeypatch.setattr(updates, "latest", lambda: None)
    monkeypatch.setattr(updates.Path, "touch", Mock(side_effect=PermissionError()))
    assert not updates.run_check(True)
    output = capsys.readouterr().out
    assert "escritura" in output and "al día" in output and updates.RELEASES not in output
