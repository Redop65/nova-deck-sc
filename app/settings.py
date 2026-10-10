from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path

from app.persistence import atomic_json_write, json_bytes, path_lock

THEMES = {
    "dark-default", "space-blue", "amber-cockpit", "red-alert", "industrial-mining"
}
MIN_AFK_INTERVAL_SECONDS = 60
MAX_AFK_INTERVAL_SECONDS = 1800
DEFAULT_AFK_MIN_DELAY_SECONDS = 210
DEFAULT_AFK_MAX_DELAY_SECONDS = 270

@dataclass(frozen=True)
class AppSettings:
    debug: bool = False
    log_level: str = "INFO"
    default_theme: str = "dark-default"
    afk_min_delay_seconds: int = DEFAULT_AFK_MIN_DELAY_SECONDS
    afk_max_delay_seconds: int = DEFAULT_AFK_MAX_DELAY_SECONDS

    @property
    def afk_interval_seconds(self) -> int:
        """Promedio legado del rango AFK, para consumidores antiguos."""
        return round((self.afk_min_delay_seconds + self.afk_max_delay_seconds) / 2)


def _valid_afk_seconds(value: object) -> bool:
    return (
        not isinstance(value, bool)
        and isinstance(value, int)
        and MIN_AFK_INTERVAL_SECONDS <= value <= MAX_AFK_INTERVAL_SECONDS
    )


def _afk_range(afk: object) -> tuple[int, int]:
    """Load the explicit range, falling back to the previous average format."""
    if not isinstance(afk, dict):
        return DEFAULT_AFK_MIN_DELAY_SECONDS, DEFAULT_AFK_MAX_DELAY_SECONDS

    minimum = afk.get("min_interval_seconds")
    maximum = afk.get("max_interval_seconds")
    if _valid_afk_seconds(minimum) and _valid_afk_seconds(maximum) and minimum <= maximum:
        return minimum, maximum

    # v1.2.6 stored only an average and applied a 30 second variation at runtime.
    # Preserve that behavior for existing local settings files.
    interval = afk.get("interval_seconds")
    if _valid_afk_seconds(interval):
        return (
            max(MIN_AFK_INTERVAL_SECONDS, interval - 30),
            min(MAX_AFK_INTERVAL_SECONDS, interval + 30),
        )
    return DEFAULT_AFK_MIN_DELAY_SECONDS, DEFAULT_AFK_MAX_DELAY_SECONDS


def load_app_settings(path: Path) -> AppSettings:
    try:
        with path_lock(path):
            raw = json.loads(path.read_text(encoding="utf-8"))
        validate_settings(raw)
        app = raw.get("app", {})
        level = str(app.get("log_level", "INFO")).upper()
        if level not in {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}:
            level = "INFO"
        theme = str(app.get("default_theme", "dark-default"))
        if theme not in THEMES:
            theme = "dark-default"
        afk_min_delay, afk_max_delay = _afk_range(raw.get("afk", {}))
        return AppSettings(
            debug=bool(app.get("debug", False)), log_level=level, default_theme=theme,
            afk_min_delay_seconds=afk_min_delay,
            afk_max_delay_seconds=afk_max_delay,
        )
    except (OSError, ValueError, TypeError):
        logging.getLogger("nova_deck").warning("Settings inválidos o ausentes en %s; se usarán valores seguros sin sobrescribir el archivo.", path.name)
        return AppSettings()


def validate_settings(settings: object) -> None:
    if not isinstance(settings, dict):
        raise ValueError("La raíz de settings debe ser un objeto JSON.")
    app, obs, afk = (settings.get(name, {}) for name in ("app", "obs", "afk"))
    if not all(isinstance(section, dict) for section in (app, obs, afk)):
        raise ValueError("settings.app, settings.obs y settings.afk deben ser objetos.")
    if "debug" in app and not isinstance(app["debug"], bool):
        raise ValueError("settings.app.debug debe ser true o false.")
    if "log_level" in app and str(app["log_level"]).upper() not in {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}:
        raise ValueError("settings.app.log_level no es válido.")
    if "default_theme" in app and (not isinstance(app["default_theme"], str) or app["default_theme"] not in THEMES):
        raise ValueError("settings.app.default_theme no es válido.")
    if "enabled" in obs and not isinstance(obs["enabled"], bool):
        raise ValueError("settings.obs.enabled debe ser true o false.")
    for name, default, maximum in (("port", 4455, 65535), ("timeout_seconds", 3, 15)):
        value = obs.get(name, default)
        # Older local settings accepted numeric strings; retain that coercion,
        # but not booleans or silently truncated floating-point ports.
        if isinstance(value, bool) or not isinstance(value, (int, str)):
            raise ValueError(f"settings.obs.{name} debe ser entero entre 1 y {maximum}.")
        try:
            parsed = int(value)
        except ValueError as exc:
            raise ValueError(f"settings.obs.{name} debe ser entero entre 1 y {maximum}.") from exc
        if not 1 <= parsed <= maximum:
            raise ValueError(f"settings.obs.{name} debe ser entero entre 1 y {maximum}.")
    for name in ("host", "password"):
        if name in obs and not isinstance(obs[name], str):
            raise ValueError(f"settings.obs.{name} debe ser texto.")
    if "interval_seconds" in afk and not _valid_afk_seconds(afk["interval_seconds"]):
        raise ValueError("settings.afk.interval_seconds debe estar entre 60 y 1800.")
    has_min, has_max = "min_interval_seconds" in afk, "max_interval_seconds" in afk
    if has_min != has_max:
        raise ValueError("settings.afk requiere mínimo y máximo juntos.")
    if has_min and (not _valid_afk_seconds(afk["min_interval_seconds"]) or not _valid_afk_seconds(afk["max_interval_seconds"]) or afk["min_interval_seconds"] > afk["max_interval_seconds"]):
        raise ValueError("El rango AFK debe estar entre 60 y 1800 segundos y en orden.")
    json_bytes(settings)  # reject non-finite/invalid JSON even in unknown fields


def save_afk_range(path: Path, min_interval_seconds: int, max_interval_seconds: int) -> None:
    with path_lock(path):
        _save_afk_range_locked(path, min_interval_seconds, max_interval_seconds)


def _save_afk_range_locked(path: Path, min_interval_seconds: int, max_interval_seconds: int) -> None:
    """Persist the explicit AFK random range without altering OBS data."""
    if not _valid_afk_seconds(min_interval_seconds) or not _valid_afk_seconds(max_interval_seconds):
        raise ValueError(
            f"El rango AFK debe estar entre {MIN_AFK_INTERVAL_SECONDS} y {MAX_AFK_INTERVAL_SECONDS} segundos."
        )
    if min_interval_seconds > max_interval_seconds:
        raise ValueError("El mínimo del rango AFK no puede ser mayor que el máximo.")
    try:
        raw = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"No se puede leer settings.json: {exc}") from exc
    if not isinstance(raw, dict):
        raise ValueError("settings.json debe contener un objeto JSON.")
    afk = raw.setdefault("afk", {})
    if not isinstance(afk, dict):
        raise ValueError("settings.afk debe ser un objeto.")
    afk["min_interval_seconds"] = min_interval_seconds
    afk["max_interval_seconds"] = max_interval_seconds
    # Remove the legacy average so a subsequent edit remains unambiguous.
    afk.pop("interval_seconds", None)
    validate_settings(raw)
    try:
        atomic_json_write(path, raw)
    except OSError as exc:
        raise ValueError("No se puede guardar settings.json; el archivo anterior se conserva.") from exc
