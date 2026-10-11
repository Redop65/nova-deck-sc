"""Isolated browser preview: synthetic TEMP configs and fail-closed output.

Run: python -B -m tools.preview --port 18765
Optional trusted-LAN check: --host 0.0.0.0 (never forward this port).
Not a production launcher and never reads/copies personal configuration.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager, ExitStack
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

ROOT = Path(__file__).resolve().parents[1]
TEMP = Path(tempfile.gettempdir()).resolve()


class PreviewViolation(RuntimeError):
    pass


def inside(path, directory):
    return path == directory or directory in path.parents


@contextmanager
def isolated_preview(directory: Path, *, host="127.0.0.1", port=18765, widgets=False):
    directory = Path(directory).resolve()
    if not inside(directory, TEMP) or inside(directory, ROOT):
        raise PreviewViolation("Preview requiere un directorio TEMP fuera del repositorio.")
    if host not in {"127.0.0.1", "0.0.0.0"}:
        raise PreviewViolation("Preview solo permite loopback o LAN explícita.")
    active = True
    network = local()

    def check_path(value, writing=False):
        if isinstance(value, int) or value is None:
            return
        path = Path(os.fsdecode(value)).resolve()
        if path == Path(os.devnull).resolve() or (os.name == "nt" and path.name.lower() == "nul"):
            return
        if inside(path, ROOT / "config"):
            raise PreviewViolation("Preview no puede acceder a config/ personal.")
        if writing and (not inside(path, TEMP) or inside(path, ROOT)):
            raise PreviewViolation("Preview solo escribe en TEMP.")

    def audit(event, args):
        if not active:
            return
        if event == "open":
            _, mode, flags = args
            writing = bool((flags or 0) & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND))
            check_path(args[0], writing or bool(mode and any(c in mode for c in "wax+")))
        elif event in {"os.remove", "os.rmdir", "os.mkdir", "os.chmod", "os.truncate"}:
            check_path(args[0], True)
        elif event in {"os.rename", "os.link", "os.symlink"}:
            check_path(args[0], True)
            check_path(args[1], True)
        elif event in {"socket.connect", "socket.bind"}:
            address = args[1]
            if getattr(network, "socketpair", False) and address[0] in {"127.0.0.1", "::1"}:
                return
            if event == "socket.bind" and address == (host, port):
                return
            raise PreviewViolation("Preview bloquea conexiones salientes y otros puertos.")
        elif event in {"socket.sendto", "subprocess.Popen", "os.system"}:
            raise PreviewViolation("Salida externa bloqueada en preview.")

    def blocked(*args, **kwargs):
        raise PreviewViolation("Teclado/OBS real bloqueado en preview.")

    sys.addaudithook(audit)
    sys.dont_write_bytecode = True
    try:
        directory.mkdir(parents=True, exist_ok=True)
        for source, destination in (("deck.json", "buttons.json"), ("settings.json", "settings.json"), ("mfd.json", "mfd.json"), ("mfd-data.json", "mfd-data.json")):
            shutil.copyfile(ROOT / "tests/fixtures" / source, directory / destination)
        if widgets:
            shutil.copyfile(ROOT / "examples/mfd-widgets.json", directory / "mfd.json")
        with ExitStack() as stack:
            original_pair = socket.socketpair

            def socketpair(*args, **kwargs):
                network.socketpair = True
                try:
                    return original_pair(*args, **kwargs)
                finally:
                    network.socketpair = False

            stack.enter_context(patch.object(socket, "socketpair", socketpair))
            from app.keyboard import KeyboardSender
            from app import settings
            original_loader = settings.load_app_settings
            stack.enter_context(patch.object(KeyboardSender, "_send_locked", blocked))
            pynput, keyboard, obs = ModuleType("pynput"), ModuleType("pynput.keyboard"), ModuleType("obsws_python")
            pynput.__path__ = []
            pynput.keyboard = keyboard
            keyboard.Controller = obs.ReqClient = blocked
            stack.enter_context(patch.dict(sys.modules, {"pynput": pynput, "pynput.keyboard": keyboard, "obsws_python": obs}))
            # Protect app.main's eager default-app settings read on first import.
            with patch.object(settings, "load_app_settings", lambda path: original_loader(directory / "settings.json")):
                main = importlib.import_module("app.main")
            stack.enter_context(patch.object(main, "load_app_settings", original_loader))
            stack.enter_context(patch.object(main, "local_ip", lambda: "127.0.0.1"))
            application = main.create_app(directory / "buttons.json", force_test_mode=True, settings_path=directory / "settings.json")
            # Test runner routes exist ONLY in this isolated preview process.
            from fastapi.responses import FileResponse

            @application.get("/__preview__/contracts", include_in_schema=False)
            def contracts_page():
                return FileResponse(ROOT / "tests/frontend_contracts.html", headers={"Cache-Control": "no-store"})

            @application.get("/__preview__/contracts/{suite}.js", include_in_schema=False)
            def contracts_script(suite: str):
                from fastapi import HTTPException
                names = {"core": "frontend_contracts.js", "dual": "dual_mode_contracts.js", "mfd": "mfd_contracts.js", "widgets": "widget_contracts.js", "designer": "designer_contracts.js", "ship": "ship_contracts.js"}
                if suite not in names:
                    raise HTTPException(404, "Suite desconocida")
                return FileResponse(ROOT / "tests" / names[suite], media_type="text/javascript", headers={"Cache-Control": "no-store"})

            try:
                yield application
            finally:
                application.state.actions.cancel(resume=False)
    finally:
        active = False


def main():
    parser = argparse.ArgumentParser(description="Preview seguro con configuración sintética temporal")
    parser.add_argument("--host", choices=["127.0.0.1", "0.0.0.0"], default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18765)
    parser.add_argument("--widgets", action="store_true", help="Demo de los tres widgets, siempre en TEST y TEMP")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="nova-deck-preview-") as directory:
        with isolated_preview(Path(directory), host=args.host, port=args.port, widgets=args.widgets) as application:
            import uvicorn
            print(f"PREVIEW INERTE: http://127.0.0.1:{args.port} | JSON sintéticos en TEMP | Sin teclas ni OBS reales", flush=True)
            if args.host == "0.0.0.0":
                print("LAN confiable: usar IP_DEL_PC con el mismo puerto. No abrir puertos públicos.", flush=True)
            uvicorn.run(application, host=args.host, port=args.port, access_log=False)


if __name__ == "__main__":
    main()
