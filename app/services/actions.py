"""Shared action coordination. No HTTP, device navigation or arbitrary payloads.

The only execution entry point resolves (profile_id, button_id) in the trusted
catalogue. Existing keyboard/OBS locks, AFK scheduler and cancellation generations
are reused, not replaced by a second execution engine.
"""
from __future__ import annotations

from typing import TYPE_CHECKING
import logging
from threading import Lock

from pydantic import ValidationError

from app.afk import AfkController
from app.cancellation import ActionCancelled, Cancellation
from app.keyboard import KeyboardSender
from app.obs import ObsController
from app.persistence import ConfigurationStore, PersistenceError
from app.services.validation import validate_action

if TYPE_CHECKING:
    from app.config import ButtonConfig


class ActionError(RuntimeError):
    """Presentation-neutral failure with the existing HTTP error contract."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class ActionService:
    def __init__(
        self, config: ButtonConfig, store: ConfigurationStore,
        keyboard: KeyboardSender, obs: ObsController, afk: AfkController,
        cancellation: Cancellation, stop_lock: Lock,
        *, force_test_mode: bool = False, logger: logging.Logger | None = None,
    ):
        self.config = config
        self.store = store
        self.keyboard = keyboard
        self.obs = obs
        self.afk = afk
        self.cancellation = cancellation
        self.stop_lock = stop_lock
        self.force_test_mode = force_test_mode
        self.logger = logger or logging.getLogger("nova_deck")

    def execute(self, button_id: str, *, profile_id: str = "default", test_mode: bool = False) -> dict:
        is_test = test_mode or self.force_test_mode
        try:
            # Capture before lookup/locks: a queued request must never escape
            # cancellation by acquiring a new generation after output resumes.
            token = None if is_test else self.cancellation.token()
        except ActionCancelled as exc:
            raise ActionError(409, str(exc)) from exc
        try:
            with self.store.locked():
                button = self.config.get_button(profile_id, button_id)
        except PersistenceError:
            raise
        except RuntimeError as exc:
            raise ActionError(500, str(exc)) from exc
        if button is None:
            raise ActionError(404, "Botón no encontrado.")
        if button.get("disabled", False):
            raise ActionError(409, "Este botón está deshabilitado en la configuración.")
        try:
            action = validate_action(button)
        except (ValidationError, ValueError) as exc:
            raise ActionError(422, f"Acción inválida: {exc}") from exc

        if not is_test:
            try:
                with self.cancellation.request_token(token):
                    if action.action_type == "macro":
                        self.keyboard.send_sequence([step.model_dump() for step in action.macro])
                    elif action.action_type == "hotkey":
                        self.keyboard.send(action.keys, hold_ms=action.hold_ms)
                    else:
                        self.obs.execute(
                            action.obs_action, scene_name=action.scene_name,
                            input_name=action.input_name, source_name=action.source_name, visible=action.visible,
                        )
            except ActionCancelled as exc:
                raise ActionError(409, str(exc)) from exc
            except (ValueError, RuntimeError, OSError) as exc:
                self.logger.warning("Falló acción %s/%s (%s): %s", profile_id, button_id, action.action_type, exc)
                raise ActionError(
                    503 if action.action_type == "obs" else 422,
                    f"No se pudo ejecutar la acción: {exc}",
                ) from exc

        self.logger.info(
            "Acción %s/%s (%s) %s", profile_id, button_id, action.action_type,
            "simulada" if is_test else "ejecutada",
        )
        result = {"ok": True, "button": action.name, "action_type": action.action_type, "test_mode": is_test}
        if action.action_type == "macro":
            result.update(steps=len(action.macro), macro=[step.model_dump() for step in action.macro])
        elif action.action_type == "obs":
            result.update(obs_action=action.obs_action)
        else:
            result.update(keys=action.keys, hold_ms=action.hold_ms)
        return result

    def set_afk(self, *, enabled: bool, test_mode: bool = False) -> dict:
        token = self.cancellation.token() if enabled else None
        with self.stop_lock:
            if enabled:
                with self.cancellation.request_token(token):
                    self.cancellation.token()
                    return self.afk.start(test_mode=test_mode or self.force_test_mode)
            return self.afk.stop()

    def cancel(self, *, resume: bool = True) -> dict:
        with self.stop_lock:
            self.cancellation.block()
            errors = []
            # All drains attempted, even if one fails. Controller locks keep
            # macro+hotkey+AFK keyboard output serialized and OBS serialized.
            for stop in (self.afk.stop, self.keyboard.drain, self.obs.drain):
                try:
                    stop()
                except RuntimeError as exc:
                    errors.append(str(exc))
            if errors:
                raise RuntimeError("Parada incompleta; la salida permanece bloqueada. " + " ".join(errors))
            if resume:
                self.cancellation.resume()
            return {"ok": True, "afk_stopped": True, "pending_cancelled": True}
