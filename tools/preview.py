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


def _instrument_demo(application, directory, *, mission_only=False):
    """Seed only the temporary preview, never a normal application profile."""
    from app.mfd.models import LAYOUTS
    from app.mfd.widgets import FLIGHT_INSTRUMENTS, INSTRUMENTS
    from app.persistence import atomic_json_write

    service = application.state.mfd
    document = service.read("mfd")[0]
    profile = next(p for p in document["profiles"] if p["id"] == "default")
    for index, (screen_id, title, types) in enumerate([
        ("instruments", "Instrumentos 7B", INSTRUMENTS),
        ("mission", "Mission Control", {"telemetry-mission": ("Mission Computer", "", "")}),
        ("flight-instruments", "PFD // Flight Systems", {k: v for k, v in FLIGHT_INSTRUMENTS.items()
                                                       if k != "telemetry-landing"}),
        ("landing", "Landing Assist // MASTER WARNING", {
            "telemetry-landing": FLIGHT_INSTRUMENTS["telemetry-landing"],
            "master-warning": ("MASTER WARNING", "", ""),
        }),
    ]):
        if mission_only and screen_id != "mission":
            continue
        widgets = [{"id": kind, "kind": kind, "version": 1, "config": {"title": name}}
                   for kind, (name, _, _) in types.items()]
        layouts = {}
        for variant in LAYOUTS:
            across = min(len(widgets), 1 if variant == "phone-portrait" else 3 if variant == "desktop" else 2)
            rows = (len(widgets) + across - 1) // across
            layouts[variant] = {"columns": 4 * across, "rows": 7 * rows,
                                "items": [{"widgetId": w["id"], "x": 4 * (i % across), "y": 7 * (i // across),
                                           "width": 4, "height": 7} for i, w in enumerate(widgets)]}
        profile["screens"].insert(index, {"id": screen_id, "name": title,
                                           "widgets": widgets, "layouts": layouts})
    if not mission_only:
        profile["initialScreenId"] = "instruments"
    atomic_json_write(directory / "mfd.json", service.validate("mfd", document))


@contextmanager
def isolated_preview(directory: Path, *, host="127.0.0.1", port=18765, widgets=False, instruments=False, cockpit=None):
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
        if widgets or instruments or cockpit:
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
            if cockpit:
                application.state.temporary_cockpit = True
                from app.persistence import atomic_json_write
                from app.mfd.templates.service import TEMPLATES
                service = application.state.mfd
                document = service.read("mfd")[0]
                profile = next(p for p in document["profiles"] if p["id"] == "default")
                # Replace only the synthetic example screens, before serving requests.
                ids = ([key for key in TEMPLATES if key.endswith("-cockpit")]
                       if cockpit == "all" else [f"{cockpit}-cockpit"])
                profile["screens"] = [screen for key in ids for screen in TEMPLATES[key][1]("default", [], set())]
                profile["initialScreenId"] = profile["screens"][0]["id"]
                atomic_json_write(directory / "mfd.json", service.validate("mfd", document))
                if instruments:
                    _instrument_demo(application, directory, mission_only=True)
            elif instruments:
                _instrument_demo(application, directory)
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


def _choose(title, options):
    print(title)
    for index, (_, label) in enumerate(options, 1):
        print(f"  {index}. {label}")
    while True:
        value = input("Número (Enter para cancelar): ").strip()
        if not value:
            raise SystemExit("Cancelado.")
        if value in {str(i) for i in range(1, len(options) + 1)}:
            return options[int(value) - 1][0]
        print("Selecciona un número de la lista.")


def preview_options(argv=None):
    from app.mfd.templates.service import TEMPLATES

    ships = [(key.removesuffix("-cockpit"), info["name"]) for key, (info, _) in TEMPLATES.items()
             if key.endswith("-cockpit")]
    ships.append(("all", "Todas las cabinas · Prueba de cambio AUTO"))
    parser = argparse.ArgumentParser(description="Preview seguro con configuración sintética temporal")
    parser.add_argument("--host", choices=["127.0.0.1", "0.0.0.0"], default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18765)
    parser.add_argument("--widgets", action="store_true", help="Demo de los tres widgets, siempre en TEST y TEMP")
    parser.add_argument("--cockpit", choices=[key for key, _ in ships], help="Cabina temporal del perfil Default")
    parser.add_argument("--choose-cockpit", action="store_true", help="Elegir nave y fuente en la consola del PC")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--telemetry-demo", action="store_true", help="Datos ficticios de 7B")
    source.add_argument("--demo-quantum", action="store_true", help="DEMO de salto Quantum con datos ficticios")
    source.add_argument("--telemetry-live", action="store_true", help="Lector local del juego en solo lectura")
    parser.add_argument("--telemetry-lan", action="store_true", help="Compartir lecturas LIVE filtradas con la LAN privada")
    args = parser.parse_args(argv)
    if args.choose_cockpit:
        if args.cockpit or args.telemetry_demo or args.demo_quantum or args.telemetry_live or args.telemetry_lan or args.host != "127.0.0.1":
            parser.error("El menú de cabinas no admite opciones de nave, fuente ni red.")
        args.cockpit = _choose("Selecciona la cabina temporal:", ships)
        mode = _choose("Fuente de instrumentos:", [
            ("demo", "DEMO · Datos simulados"),
            ("live", "LIVE · Juego local, solo lectura"),
            ("quantum", "DEMO Quantum · Salto simulado"),
        ])
        args.telemetry_demo, args.telemetry_live = mode == "demo", mode == "live"
        args.demo_quantum = mode == "quantum"
        args.host = _choose("Acceso al panel temporal:", [
            ("127.0.0.1", "Solo este PC"),
            ("0.0.0.0", "PC y red privada de confianza · Sin login, comparte lecturas y editor"),
        ])
        args.telemetry_lan = args.telemetry_live and args.host == "0.0.0.0"
    if args.demo_quantum:
        args.telemetry_demo = True
    if args.telemetry_lan and not (args.telemetry_live and args.host == "0.0.0.0"):
        parser.error("--telemetry-lan requiere --telemetry-live y --host 0.0.0.0")
    return args


def preview_reader(args):
    from app.services.telemetry import TelemetryService, live_passphrase

    if args.telemetry_live:
        print("LIVE · Solo lectura. Usa la frase de telemetría del juego, nunca la contraseña RSI.")
        key = live_passphrase()
        if not key:
            raise SystemExit("Sin frase de telemetría. Inicia LIVE desde una consola interactiva del PC.")
        return TelemetryService("live", passphrase=key)
    return TelemetryService("demo" if args.telemetry_demo else "off",
                            demo_scene="quantum" if args.demo_quantum else "vuelo")


def main():
    args = preview_options()
    reader = preview_reader(args)
    if reader.enabled:
        import platform
        platform.system()  # Detect Windows before the preview blocks subprocesses.
    with tempfile.TemporaryDirectory(prefix="nova-deck-preview-") as directory:
        with isolated_preview(Path(directory), host=args.host, port=args.port, widgets=args.widgets,
                              instruments=reader.enabled, cockpit=args.cockpit) as application:
            import uvicorn
            application.state.telemetry = reader
            application.state.telemetry_lan = args.telemetry_lan or (args.telemetry_demo and args.host == "0.0.0.0")
            if args.demo_quantum:
                print("MFD DEMO Quantum: salto simulado de 3 minutos en bucle. Sin conexión al juego.", flush=True)
            elif args.telemetry_demo:
                print("MFD DEMO: solo datos ficticios de 7B.", flush=True)
            if args.cockpit == "all":
                print("MFD > Default > SHIP TRACKING > AUTO. Solo se cambia de cabina con lecturas compatibles.")
            elif args.cockpit:
                print(f"MFD > Default > {args.cockpit.title()} // Puente. Selecciona SCREEN para cambiar de puesto.")
            print(f"TEST LOCK: http://127.0.0.1:{args.port} | Configuración temporal | Sin teclas ni OBS reales", flush=True)
            if args.host == "0.0.0.0":
                print("LAN confiable: usar IP_DEL_PC con el mismo puerto. No abrir puertos públicos.", flush=True)
            uvicorn.run(application, host=args.host, port=args.port, access_log=False, proxy_headers=False)


if __name__ == "__main__":
    main()
