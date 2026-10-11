"""Fail-closed harness: temporary data, no keyboard or external network.

Safety is installed before collection, including app.main's global app.
Production files and service implementations are not changed by this harness.
"""
from __future__ import annotations

import importlib
import os
from pathlib import Path
import shutil
import socket
import sys
import tempfile
from threading import local
from types import ModuleType
from unittest.mock import patch

import pytest

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).parent / "fixtures"
TEMP_ROOT = Path(tempfile.gettempdir()).resolve()
_network_context = local()
_active = False
_patches = []
_bootstrap = None


class IsolationViolation(AssertionError):
    """An operation attempted to leave the inert test environment."""


def _inside(path: Path, directory: Path) -> bool:
    return path == directory or directory in path.parents


def _check_path(value, *, writing: bool = False) -> None:
    if isinstance(value, int) or value is None:
        return
    path = Path(os.fsdecode(value)).resolve()
    if path == Path(os.devnull).resolve() or (os.name == "nt" and path.name.lower() == "nul"):
        return  # pytest's null log sink is an OS device, not a generated file.
    if _inside(path, ROOT / "config"):
        raise IsolationViolation("Las pruebas no pueden acceder a config/ real.")
    if writing and (_inside(path, ROOT) or not _inside(path, TEMP_ROOT)):
        raise IsolationViolation("Las pruebas solo pueden generar archivos en directorios temporales.")


def _audit(event: str, args: tuple) -> None:
    if not _active:
        return
    if event == "open":
        _, mode, flags = args
        writing = bool((flags or 0) & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND))
        _check_path(args[0], writing=writing or bool(mode and any(c in mode for c in "wax+")))
    elif event in {"os.remove", "os.rmdir", "os.mkdir", "os.chmod", "os.truncate"}:
        _check_path(args[0], writing=True)
    elif event in {"os.rename", "os.link", "os.symlink"}:
        _check_path(args[0], writing=True)
        _check_path(args[1], writing=True)
    elif event in {"socket.connect", "socket.bind"}:
        # Windows implements the stdlib socketpair with private loopback
        # sockets. Only allow that scoped operation, not localhost services.
        address = args[1]
        if getattr(_network_context, "socketpair", False) and isinstance(address, tuple) and address[0] in {"127.0.0.1", "::1"}:
            return
        raise IsolationViolation(f"Operación externa bloqueada durante pruebas: {event}")
    elif event in {"socket.sendto", "subprocess.Popen", "os.system"}:
        raise IsolationViolation(f"Operación externa bloqueada durante pruebas: {event}")


def _blocked_output(*args, **kwargs):
    raise IsolationViolation("Salida real de teclado/OBS bloqueada; usa un doble de prueba.")


def pytest_configure(config) -> None:
    global _active, _bootstrap
    sys.addaudithook(_audit)
    _active = True
    _bootstrap = tempfile.TemporaryDirectory(prefix="nova-deck-test-bootstrap-")
    directory = Path(_bootstrap.name)
    for name in ("deck.json", "settings.json"):
        shutil.copyfile(FIXTURES / name, directory / name)

    original_socketpair = socket.socketpair

    def internal_socketpair(*args, **kwargs):
        _network_context.socketpair = True
        try:
            return original_socketpair(*args, **kwargs)
        finally:
            _network_context.socketpair = False

    socketpair_patch = patch.object(socket, "socketpair", internal_socketpair)
    socketpair_patch.start()
    _patches.append(socketpair_patch)

    from app.keyboard import KeyboardSender
    import app.settings as settings_module

    keyboard_patch = patch.object(KeyboardSender, "_send_locked", staticmethod(_blocked_output))
    keyboard_patch.start()
    _patches.append(keyboard_patch)
    pynput = ModuleType("pynput")
    pynput.__path__ = []
    keyboard = ModuleType("pynput.keyboard")
    keyboard.Controller = _blocked_output
    pynput.keyboard = keyboard
    obs = ModuleType("obsws_python")
    obs.ReqClient = _blocked_output
    module_patch = patch.dict(sys.modules, {"pynput": pynput, "pynput.keyboard": keyboard, "obsws_python": obs})
    module_patch.start()
    _patches.append(module_patch)

    original_loader = settings_module.load_app_settings
    # app.main constructs a default app on import. Redirect its initial read.
    with patch.object(settings_module, "load_app_settings", lambda path: original_loader(directory / "settings.json")):
        main = importlib.import_module("app.main")
    main.load_app_settings = original_loader
    ip_patch = patch.object(main, "local_ip", lambda: "127.0.0.1")
    ip_patch.start()
    _patches.append(ip_patch)
    main.app = main.create_app(
        directory / "deck.json", force_test_mode=True,
        settings_path=directory / "settings.json",
    )


def pytest_unconfigure(config) -> None:
    global _active
    _active = False
    for active_patch in reversed(_patches):
        active_patch.stop()
    if _bootstrap is not None:
        _bootstrap.cleanup()


@pytest.fixture
def config_path(tmp_path: Path) -> Path:
    path = tmp_path / "buttons.json"
    shutil.copyfile(FIXTURES / "deck.json", path)
    return path


@pytest.fixture
def settings_path(tmp_path: Path) -> Path:
    path = tmp_path / "settings.json"
    shutil.copyfile(FIXTURES / "settings.json", path)
    return path


@pytest.fixture
def app_factory(config_path: Path, settings_path: Path, tmp_path: Path):
    from app.main import create_app

    applications = []

    def factory(config_path=config_path, force_test_mode=True, debug_override=None, settings_path=settings_path, mfd_path=None, mfd_data_path=None):
        for candidate in (config_path, settings_path, mfd_path or Path(config_path).parent / "mfd.json", mfd_data_path or Path(config_path).parent / "mfd-data.json"):
            if not _inside(Path(candidate).resolve(), tmp_path.resolve()):
                raise IsolationViolation("app_factory exige configuraciones dentro del tmp_path del caso.")
        application = create_app(config_path, force_test_mode, debug_override, settings_path, mfd_path, mfd_data_path)
        applications.append(application)
        return application

    yield factory
    for application in applications:
        application.state.afk.stop()
