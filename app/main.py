from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import socket
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from threading import Lock

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from app.afk import AfkController, AfkModeConflict
from app.backup import BACKUP_FORMAT, BACKUP_LIMIT, BackupError, BackupManager, BackupWriteError
from app.config import ButtonConfig
from app.keyboard import KeyboardSender
from app.models import AfkRequest, AfkSettingsRequest, ButtonMutation, CommandRequest
from app.obs import ObsController
from app.settings import load_app_settings, save_afk_range
from app.persistence import PersistenceError, RevisionConflict, RevisionRequired
from app.cancellation import ActionCancelled, Cancellation
from app.services.actions import ActionError, ActionService
from app.services.telemetry import MODES as TELEMETRY_MODES, TelemetryService, live_passphrase
from app.services.validation import validate_action
from app.mfd.api import install_mfd_api
from app.market.uex import Market
from app.services.geography import Geography
from app.mfd.ships import ShipRegistry
from app.version import APP_VERSION

ROOT = Path(__file__).resolve().parents[1]
LOGGER = logging.getLogger("nova_deck")


def button_payload(payload: ButtonMutation) -> dict:
    button = payload.button.model_dump(exclude_none=True, by_alias=True)
    try:
        validate_action(button)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return button


def local_ip() -> str:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("192.0.2.1", 80))
        return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        sock.close()


def create_app(
    config_path: Path | None = None,
    force_test_mode: bool = False,
    debug_override: bool | None = None,
    settings_path: Path | None = None,
    mfd_path: Path | None = None,
    mfd_data_path: Path | None = None,
    *,
    telemetry: TelemetryService | None = None,
    telemetry_lan: bool = False,
    mission_text_lan: bool = False,
) -> FastAPI:
    settings_path = settings_path or ROOT / "config" / "settings.json"
    runtime = load_app_settings(settings_path)
    debug = runtime.debug if debug_override is None else debug_override
    log_level = "DEBUG" if debug else runtime.log_level
    logging.basicConfig(
        level=getattr(logging, log_level),
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    )
    LOGGER.setLevel(getattr(logging, log_level))
    # Debug aumenta los logs, pero no expone tracebacks HTTP a la red local.
    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        if app_instance.state.cancellation.blocked:
            app_instance.state.actions.cancel()
        with app_instance.state.backup.store.locked():
            recovered = load_app_settings(settings_path)
            app_instance.state.runtime = recovered
            app_instance.state.debug_mode = recovered.debug if debug_override is None else debug_override
            app_instance.state.afk.configure_range(recovered.afk_min_delay_seconds, recovered.afk_max_delay_seconds)
        app_instance.state.telemetry.start()
        try:
            yield
        finally:
            try:
                app_instance.state.actions.cancel(resume=False)
            finally:
                await app_instance.state.telemetry.stop()

    app = FastAPI(
        title="Star Citizen Deck", version=APP_VERSION, debug=False, lifespan=lifespan
    )
    buttons_path = config_path or ROOT / "config" / "buttons.json"
    app.state.config = ButtonConfig(buttons_path)
    app.state.backup = BackupManager(buttons_path, settings_path, APP_VERSION, mfd_path=mfd_path, mfd_data_path=mfd_data_path)
    app.state.cancellation = Cancellation()
    app.state.stop_lock = Lock()
    app.state.keyboard = KeyboardSender(app.state.cancellation, force_test_mode=force_test_mode)
    app.state.afk = AfkController(
        app.state.keyboard.send,
        min_delay_seconds=runtime.afk_min_delay_seconds,
        max_delay_seconds=runtime.afk_max_delay_seconds,
        logger=LOGGER,
        force_test_mode=force_test_mode,
    )
    app.state.obs = ObsController(settings_path, app.state.cancellation, force_test_mode=force_test_mode)
    app.state.force_test_mode = force_test_mode
    app.state.debug_mode = debug
    app.state.runtime = runtime
    app.state.telemetry = telemetry if telemetry is not None else TelemetryService()
    app.state.telemetry_lan = telemetry_lan
    app.state.mission_text_lan = mission_text_lan and telemetry_lan
    app.state.market = Market(settings_path.parent, enabled=not force_test_mode and os.getenv("NOVA_UEX") == "1",
                              offline=os.getenv("NOVA_OFFLINE") == "1" or (settings_path.parent / ".offline").exists())
    # Legacy state names remain aliases to these SAME instances for DECK and
    # its regression harness. Never create an executor per mode/device.
    app.state.actions = ActionService(
        app.state.config, app.state.backup.store, app.state.keyboard,
        app.state.obs, app.state.afk, app.state.cancellation, app.state.stop_lock,
        force_test_mode=force_test_mode, logger=LOGGER,
    )

    @app.post("/api/actions/cancel")
    async def stop_actions():
        try:
            # Do not queue the stop behind commands occupying AnyIO's workers.
            return await asyncio.to_thread(app.state.actions.cancel)
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @app.exception_handler(PersistenceError)
    async def persistence_error(request: Request, exc: PersistenceError):
        code = 428 if isinstance(exc, RevisionRequired) else 412 if isinstance(exc, RevisionConflict) else 503
        LOGGER.warning("Persistencia rechazada: %s", exc)
        return JSONResponse(status_code=code, content={"detail": str(exc)})

    def config_response(request: Request, response: Response, data: dict) -> dict:
        revision = request.app.state.backup.store.revision()
        response.headers["ETag"] = revision
        response.headers["Cache-Control"] = "no-store"
        return {**data, "revision": revision}

    @app.get("/api/config/revision")
    def config_revision(request: Request, response: Response) -> dict:
        with request.app.state.backup.store.locked():
            return config_response(request, response, {"ok": True})

    @app.middleware("http")
    async def request_log(request: Request, call_next):
        try:
            response = await call_next(request)
        except Exception:
            LOGGER.exception("Fallo no controlado en %s %s", request.method, request.url.path)
            raise
        LOGGER.debug("%s %s -> %s", request.method, request.url.path, response.status_code)
        if request.url.path in {
            "/assets/app.js", "/assets/styles.css", "/assets/themes.css",
            "/", "/manifest.webmanifest", "/assets/dual-mode.css", "/assets/mfd-widgets.css"
        } or (request.url.path.startswith("/assets/") and request.url.path.endswith(".js")):
            response.headers["Cache-Control"] = "no-cache, must-revalidate"
        return response

    @app.get("/api/status")
    def status(request: Request, response: Response) -> dict:
        with request.app.state.backup.store.locked():
            return status_locked(request, response)

    def status_locked(request: Request, response: Response) -> dict:
        try:
            request.app.state.config.load()
            config_status = {
                "ok": True,
                "warnings": request.app.state.config.issues(),
            }
        except RuntimeError as exc:
            config_status = {"ok": False, "error": str(exc), "warnings": []}
        return config_response(request, response, {
            "ok": True,
            "force_test_mode": request.app.state.force_test_mode,
            "action_output_blocked": request.app.state.cancellation.blocked,
            "debug": request.app.state.debug_mode,
            "default_theme": request.app.state.runtime.default_theme,
            "local_ip": local_ip(),
            "obs": request.app.state.obs.public_status(),
            "configuration": config_status,
        })

    @app.get("/api/buttons")
    def buttons(request: Request, response: Response) -> dict:
        try:
            with request.app.state.backup.store.locked():
                data = request.app.state.config.load()
                profile = request.app.state.config.get_profile("default") or data["profiles"][0]
                return config_response(request, response, {
                    "title": data.get("title", "NOVA DECK // SC"), "pages": profile["pages"],
                    "warnings": request.app.state.config.issues(),
                })
        except PersistenceError:
            raise
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.get("/api/profiles")
    def profiles(request: Request, response: Response) -> dict:
        try:
            with request.app.state.backup.store.locked():
                data = request.app.state.config.load()
                return config_response(request, response, {
                    "title": data.get("title", "NOVA DECK // SC"),
                    "profiles": request.app.state.config.list_profiles(), "warnings": request.app.state.config.issues(),
                })
        except PersistenceError:
            raise
        except RuntimeError as exc:
            LOGGER.error("No se pudo cargar la configuración: %s", exc)
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.get("/api/profiles/{profile_id}")
    def profile(profile_id: str, request: Request, response: Response) -> dict:
        with request.app.state.backup.store.locked():
            return profile_locked(profile_id, request, response)

    def profile_locked(profile_id: str, request: Request, response: Response) -> dict:
        try:
            selected = request.app.state.config.get_profile(profile_id)
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        if selected is None:
            raise HTTPException(status_code=404, detail="Perfil no encontrado.")
        warnings = [
            issue for issue in request.app.state.config.issues()
            if issue["path"].startswith(f"profiles.{profile_id}.")
        ]
        return config_response(request, response, {"profile": selected, "warnings": warnings})

    @app.post("/api/buttons", status_code=201)
    def create_button(payload: ButtonMutation, request: Request, response: Response) -> dict:
        button = button_payload(payload)
        try:
            with request.app.state.backup.store.mutation(request.headers.get("If-Match")):
                safety_backup = request.app.state.backup.create_local_backup()
                created = request.app.state.config.create_button(payload.profile_id, payload.page_id, button)
                return config_response(request, response, {"ok": True, "button": created, "local_backup": safety_backup})
        except PersistenceError:
            raise
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.put("/api/buttons/{button_id}")
    def update_button(button_id: str, payload: ButtonMutation, request: Request, response: Response) -> dict:
        button = button_payload(payload)
        try:
            with request.app.state.backup.store.mutation(request.headers.get("If-Match")):
                safety_backup = request.app.state.backup.create_local_backup()
                updated = request.app.state.config.update_button(
                    payload.profile_id, button_id, payload.page_id, button,
                    target_profile_id=payload.target_profile_id, position=payload.position,
                )
                return config_response(request, response, {"ok": True, "button": updated, "local_backup": safety_backup})
        except PersistenceError:
            raise
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="Botón no encontrado.") from exc
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.delete("/api/buttons/{button_id}")
    def delete_button(button_id: str, request: Request, response: Response, profile_id: str = "default") -> dict:
        try:
            with request.app.state.backup.store.mutation(request.headers.get("If-Match")):
                safety_backup = request.app.state.backup.create_local_backup()
                removed = request.app.state.config.delete_button(profile_id, button_id)
                return config_response(request, response, {"ok": True, "button": removed, "local_backup": safety_backup})
        except PersistenceError:
            raise
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="Botón no encontrado.") from exc
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.get("/api/backup/export")
    def export_backup(request: Request) -> Response:
        try:
            with request.app.state.backup.store.locked():
                backup = request.app.state.backup.export(include_secrets=False)
                revision = request.app.state.backup.store.revision()
        except BackupError as exc:
            LOGGER.error("No se pudo exportar el backup: %s", exc)
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        filename = f"nova-deck-backup-{datetime.now():%Y%m%d-%H%M%S}.json"
        LOGGER.info("Backup seguro exportado sin contraseña OBS")
        return Response(
            content=json.dumps(backup, ensure_ascii=False, indent=2) + "\n",
            media_type="application/json",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Cache-Control": "no-store",
                "ETag": revision,
            },
        )

    @app.post("/api/backup/import")
    async def import_backup(request: Request, response: Response) -> dict:
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > BACKUP_LIMIT:
                raise HTTPException(status_code=413, detail="El backup supera el límite de 8 MB.")
            body.extend(chunk)
        legacy_oversized = len(body) > 2 * 1024 * 1024
        try:
            payload = json.loads(body.decode("utf-8-sig"))
        except (UnicodeDecodeError, ValueError, RecursionError) as exc:
            if legacy_oversized:
                raise HTTPException(status_code=413, detail="El backup antiguo o no reconocido supera el límite de 2 MB.") from exc
            raise HTTPException(status_code=422, detail=f"JSON mal formado: {exc}") from exc
        if legacy_oversized and not (isinstance(payload, dict) and payload.get("format") == BACKUP_FORMAT and type(payload.get("version")) is int and payload["version"] == 2):
            raise HTTPException(status_code=413, detail="El backup antiguo o no reconocido supera el límite de 2 MB.")
        try:
            with request.app.state.backup.store.mutation(request.headers.get("If-Match")):
                result = request.app.state.backup.import_backup(payload)
                request.app.state.config.invalidate()
                request.app.state.config.load()
                result = config_response(request, response, {"ok": True, **result})
        except PersistenceError:
            raise
        except BackupWriteError as exc:
            LOGGER.warning("Importación fallida por almacenamiento: %s", exc)
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except BackupError as exc:
            LOGGER.warning("Importación rechazada: %s", exc)
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RuntimeError as exc:
            LOGGER.exception("El backup fue escrito pero no se pudo recargar")
            raise HTTPException(status_code=500, detail=f"Backup importado, pero falló la recarga: {exc}") from exc
        LOGGER.info("Backup importado; respaldo local: %s", result["local_backup"])
        return result

    @app.post("/api/commands")
    def command(payload: CommandRequest, request: Request) -> dict:
        try:
            return request.app.state.actions.execute(
                payload.button_id, profile_id=payload.profile_id, test_mode=payload.test_mode,
            )
        except ActionError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    @app.get("/api/afk")
    def afk_status(request: Request) -> dict:
        return {"ok": True, **request.app.state.afk.status()}

    @app.put("/api/afk")
    def set_afk(payload: AfkRequest, request: Request) -> dict:
        try:
            status = request.app.state.actions.set_afk(enabled=payload.enabled, test_mode=payload.test_mode)
        except (AfkModeConflict, ActionCancelled) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"ok": True, **status}

    @app.put("/api/afk/settings")
    def set_afk_settings(payload: AfkSettingsRequest, request: Request, response: Response) -> dict:
        try:
            with request.app.state.backup.store.mutation(request.headers.get("If-Match")):
                safety_backup = request.app.state.backup.create_local_backup()
                save_afk_range(settings_path, payload.min_interval_seconds, payload.max_interval_seconds)
                status = request.app.state.afk.configure_range(payload.min_interval_seconds, payload.max_interval_seconds)
                result = config_response(request, response, {"ok": True, "local_backup": safety_backup, **status})
        except PersistenceError:
            raise
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        LOGGER.info(
            "Rango AFK actualizado a %s-%s segundos",
            payload.min_interval_seconds,
            payload.max_interval_seconds,
        )
        return result

    app.state.ships = ShipRegistry(settings_path.parent, app.state.market)
    app.state.geography = Geography(settings_path.parent, app.state.market)
    install_mfd_api(app)
    frontend = ROOT / "frontend"
    app.mount(
        "/assets/icons",
        StaticFiles(directory=ROOT / "assets" / "icons"),
        name="button-icons",
    )
    app.mount("/assets", StaticFiles(directory=frontend / "assets"), name="assets")

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        return FileResponse(frontend / "index.html")

    @app.get("/manifest.webmanifest", include_in_schema=False)
    def manifest() -> FileResponse:
        return FileResponse(frontend / "manifest.webmanifest", media_type="application/manifest+json")

    @app.get("/favicon.ico", include_in_schema=False)
    def favicon() -> FileResponse:
        return FileResponse(ROOT / "assets" / "icons" / "nova-deck.svg", media_type="image/svg+xml")

    return app


app = create_app()


class BrowserServer(uvicorn.Server):
    """Open the local page only after startup succeeds, including the LIVE prompt."""

    async def startup(self, sockets=None):
        await super().startup(sockets=sockets)
        if self.started and not self.should_exit:
            import webbrowser
            url = f"http://localhost:{self.config.port}/"
            try:
                if webbrowser.open(url):
                    return
            except (OSError, webbrowser.Error):
                pass
            LOGGER.warning("Abre el panel en %s", url)


def session_reader(mode):
    phrase = live_passphrase() if mode == "live" else None
    if mode == "live" and not phrase:
        raise SystemExit("LIVE cancelado. No se recibió una Game Telemetry Passphrase.")
    return TelemetryService(mode, passphrase=phrase)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Panel táctil local para Star Citizen")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", default=8765, type=int)
    parser.add_argument("--config", type=Path, help="Ruta alternativa a buttons.json")
    parser.add_argument("--test-mode", action="store_true", help="Nunca inyectar teclas")
    parser.add_argument("--debug", action="store_true", help="Logs detallados para diagnóstico")
    parser.add_argument("--browser", action="store_true", help="Abrir el panel local al iniciar")
    parser.add_argument("--telemetry", choices=TELEMETRY_MODES, default="off",
                        help="Lector opcional de solo lectura: off, demo o live (solo en el PC)")
    parser.add_argument("--telemetry-lan", action="store_true",
                        help="Compartir el resumen MFD con la red privada de confianza durante esta sesión")
    parser.add_argument("--mission-text-lan", action="store_true",
                        help="Compartir textos de contratos con los paneles de la LAN de confianza")
    args = parser.parse_args()
    runtime = load_app_settings(ROOT / "config" / "settings.json")
    debug_enabled = args.debug or runtime.debug
    telemetry = session_reader(args.telemetry)
    config = uvicorn.Config(
        create_app(
            config_path=args.config,
            force_test_mode=args.test_mode,
            debug_override=debug_enabled,
            telemetry=telemetry,
            telemetry_lan=args.telemetry_lan,
            mission_text_lan=args.mission_text_lan,
        ),
        host=args.host,
        port=args.port,
        log_level="debug" if debug_enabled else runtime.log_level.lower(),
    )
    server = BrowserServer(config) if args.browser else uvicorn.Server(config)
    server.run()
    if not server.started:
        raise SystemExit(3)
