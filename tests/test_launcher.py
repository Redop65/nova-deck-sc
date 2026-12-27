import asyncio
from pathlib import Path
import webbrowser
from unittest.mock import AsyncMock

import pytest
import uvicorn

from app import launcher, main


def test_windows_uex_auto_only_in_live():
    startup = (Path(__file__).resolve().parents[1] / "start.bat").read_text(encoding="utf-8")
    assert 'if /I "%~1"=="--live" set "MODE=LIVE"' in startup
    before, selected = startup.split("\n:selected\n")
    assert 'set "NOVA_UEX=0"' in before
    live, other = selected.split('if "%MODE%"=="TEST" (', 1)
    assert live.startswith('if "%MODE%"=="LIVE" (')
    locked, normal_live = live.split("  ) else (", 1)
    assert 'set "NOVA_UEX=1"' in normal_live
    assert 'set "NOVA_UEX=' not in locked + other
    assert 'if "%OFFLINE%"=="YES" set "NOVA_OFFLINE=1"' in before


def test_windows_live_and_locked_entrypoints():
    root = Path(__file__).resolve().parents[1]
    startup = (root / "start.bat").read_text(encoding="utf-8")
    assert 'if "%SELECTION%"=="12" set "MODE=LIVE"' in startup
    live = startup.split('if "%MODE%"=="LIVE" (', 1)[1].split('if "%MODE%"=="TEST" (', 1)[0]
    assert 'set "TELEMETRY_ARG=--telemetry live --telemetry-lan"' in live
    assert 'if /I "%~1"=="--private-missions" set "MISSION_TEXT=NO"' in startup
    assert ':args_done\nif not defined MISSION_TEXT if not defined TEST_ARG set "MISSION_TEXT=YES"' in startup
    assert 'if "%MISSION_TEXT%"=="YES" (\n    set "TELEMETRY_ARG=--telemetry live --telemetry-lan --mission-text-lan"' in live
    assert 'set "TEST_ARG=' not in live
    assert 'if /I "%~1"=="--test-mode" set "TEST_ARG=--test-mode"' in startup
    assert 'if "%MODE%"=="TEST" (\n  set "TEST_ARG=--test-mode"' in startup
    assert 'if "%MODE%"=="DEMO" goto :demo' in startup
    assert "-m tools.preview" in startup
    assert "-m app.main --host 0.0.0.0 --port %PORT% %TEST_ARG% %TELEMETRY_ARG%" in startup
    installer = (root / "windows/nova.iss").read_text(encoding="utf-8")
    shortcut = next(line for line in installer.splitlines() if "LIVE solo lectura" in line)
    assert 'Parameters: "--live --test-mode"' in shortcut
    assert 'set "DEMO_SOURCE=--demo-quantum"' in startup
    assert '--cockpit all %DEMO_SOURCE%' in startup
    for marker in ("{userdesktop}", "[Run]"):
        assert 'Filename: "{app}\\start.bat"; Parameters: "--browser"' in installer.split(marker)[1].splitlines()[int(marker=="[Run]")]


@pytest.mark.parametrize("choice,code", [("1", 11), ("2", 12), ("3", 13), ("4", 14), ("6", 16), ("7", 17), ("0", 0)])
def test_menu_only_returns_fixed_codes(monkeypatch, capsys, choice, code):
    choices = iter(["", "xyz", "8", choice])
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
    monkeypatch.setattr(main, "live_passphrase", lambda: calls.append("prompt"))
    assert not main.session_reader("off").enabled
    assert main.session_reader("demo").enabled
    assert not calls
    with pytest.raises(SystemExit, match="Passphrase"):
        main.session_reader("live")
    assert calls == ["prompt"]
    monkeypatch.setattr(main, "live_passphrase", lambda: "fixture-only")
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
