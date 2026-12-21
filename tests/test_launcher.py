import asyncio
import webbrowser
from unittest.mock import AsyncMock

import pytest
import uvicorn

from app import launcher, main


@pytest.mark.parametrize("choice,code", [("1", 11), ("2", 12), ("3", 13), ("4", 14), ("0", 0)])
def test_menu_only_returns_fixed_codes(monkeypatch, capsys, choice, code):
    choices = iter(["", "xyz", "6", choice])
    monkeypatch.setattr("builtins.input", lambda _: next(choices))
    assert launcher.menu() == code
    output = capsys.readouterr().out
    assert launcher.APP_VERSION in output and "LIVE" in output and "DEMO" in output


@pytest.mark.parametrize("installed,code", [(False, 12), (True, 0)])
def test_menu_only_stops_for_update_when_setup_opens(monkeypatch, installed, code):
    choices = iter(["5", "2"])
    monkeypatch.setattr("builtins.input", lambda _: next(choices))
    monkeypatch.setattr(launcher.updates, "run_check", lambda: installed)
    assert launcher.menu() == code


def test_only_live_prompts_for_key_and_no_silent_fallback(monkeypatch):
    calls = []
    monkeypatch.setattr(main, "console_passphrase", lambda: calls.append("prompt"))
    assert not main.session_reader("off").enabled
    assert main.session_reader("demo").enabled
    assert not calls
    with pytest.raises(SystemExit, match="Passphrase"):
        main.session_reader("live")
    assert calls == ["prompt"]
    monkeypatch.setattr(main, "console_passphrase", lambda: "fixture-only")
    assert main.session_reader("live").snapshot()["source"] == "SC"


@pytest.mark.parametrize("started", [False, True])
def test_browser_waits_for_server(monkeypatch, started):
    server = main.BrowserServer(uvicorn.Config(None, port=8888, log_config=None))
    server.started = started
    monkeypatch.setattr(uvicorn.Server, "startup", AsyncMock())
    opened = []
    monkeypatch.setattr(webbrowser, "open", lambda url: opened.append(url) or True)
    asyncio.run(server.startup())
    assert opened == (["http://localhost:8888/"] if started else [])
