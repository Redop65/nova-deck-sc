from __future__ import annotations

import json
from pathlib import Path
from threading import RLock
from typing import Any

from app.cancellation import ActionCancelled, Cancellation
from app.persistence import path_lock
from app.settings import validate_settings


class ObsError(RuntimeError):
    """Error de OBS seguro para mostrar al usuario."""


class ObsController:
    def __init__(self, settings_path: Path, cancellation: Cancellation | None = None, *, force_test_mode=False) -> None:
        self.settings_path = settings_path
        self._lock = RLock()
        self.cancellation = cancellation or Cancellation()
        self._force_test_mode = force_test_mode

    def public_status(self) -> dict[str, Any]:
        try:
            obs = self._settings()["obs"]
        except ObsError as exc:
            return {"enabled": False, "configured": False, "error": str(exc)}
        return {
            "enabled": obs["enabled"],
            "host": obs["host"],
            "port": obs["port"],
            "configured": bool(obs["password"]),
        }

    def execute(self, action: str, **params: Any) -> dict[str, Any]:
        if self._force_test_mode:
            return {"action": action, "test_mode": True}
        token = self.cancellation.token()
        with self._lock:
            Cancellation.check(token)
            settings = self._settings()["obs"]
            if not settings["enabled"]:
                raise ObsError("La integración OBS está deshabilitada en config/settings.json.")
            try:
                import obsws_python as obs

                client = obs.ReqClient(
                    host=settings["host"], port=settings["port"],
                    password=settings["password"], timeout=settings["timeout_seconds"],
                )
                Cancellation.check(token)
                class CheckedClient:
                    def __getattr__(self, name):
                        def invoke(*args):
                            Cancellation.check(token)
                            return getattr(client, name)(*args)
                        return invoke
                return {"action": action, **self._dispatch(CheckedClient(), action, params)}
            except (ObsError, ActionCancelled):
                raise
            except Exception as exc:
                raise ObsError(
                    "OBS no respondió. Comprueba que esté abierto, WebSocket habilitado y los datos de settings.json sean correctos."
                ) from exc

    def drain(self, timeout=2):
        if not self._lock.acquire(timeout=timeout):
            raise RuntimeError("OBS todavía tiene una llamada en curso; la salida permanece bloqueada.")
        self._lock.release()

    @staticmethod
    def _dispatch(client: Any, action: str, params: dict[str, Any]) -> dict[str, Any]:
        if action == "start_recording": client.start_record()
        elif action == "stop_recording": client.stop_record()
        elif action == "toggle_recording":
            status = client.get_record_status()
            client.stop_record() if status.output_active else client.start_record()
        elif action == "pause_recording": client.pause_record()
        elif action == "resume_recording": client.resume_record()
        elif action == "set_scene": client.set_current_program_scene(params["scene_name"])
        elif action == "toggle_mute": client.toggle_input_mute(params["input_name"])
        elif action == "set_source_visibility":
            scene = params["scene_name"]
            item = client.get_scene_item_id(scene, params["source_name"])
            client.set_scene_item_enabled(scene, item.scene_item_id, params["visible"])
        else: raise ObsError(f"Acción OBS no soportada: {action}")
        return {key: value for key, value in params.items() if value is not None}

    def _settings(self) -> dict[str, Any]:
        try:
            with path_lock(self.settings_path):
                raw = json.loads(self.settings_path.read_text(encoding="utf-8"))
            validate_settings(raw)
            obs = raw.get("obs", {})
            return {"obs": {
                "enabled": bool(obs.get("enabled", False)),
                "host": str(obs.get("host", "127.0.0.1")),
                "port": int(obs.get("port", 4455)),
                "password": str(obs.get("password", "")),
                "timeout_seconds": max(1, min(int(obs.get("timeout_seconds", 3)), 15)),
            }}
        except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
            raise ObsError(f"Configuración OBS inválida en {self.settings_path.name}; revisa la estructura y los valores.") from exc
