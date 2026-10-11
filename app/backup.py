from __future__ import annotations

import json
from base64 import b64encode
from copy import deepcopy
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.config import ButtonConfig
from app.persistence import ConfigurationStore, PersistenceError, RecoveryError, atomic_json_write, json_bytes
from app.settings import validate_settings
from app.mfd.models import DocumentError, validate_document
from app.mfd.service import read_document

BACKUP_FORMAT = "nova-deck-backup"
BACKUP_VERSION = 2
BACKUP_LIMIT = 8 * 1024 * 1024


class BackupError(RuntimeError):
    pass


class BackupWriteError(BackupError):
    pass


class BackupManager:
    def __init__(self, buttons_path: Path, settings_path: Path, app_version: str, *, mfd_path=None, mfd_data_path=None) -> None:
        self.buttons_path = buttons_path
        self.settings_path = settings_path
        self.app_version = app_version
        self.backups_dir = buttons_path.parent / "backups"
        self.store = ConfigurationStore(buttons_path, settings_path, extra_paths={
            "mfd": mfd_path or buttons_path.parent / "mfd.json",
            "mfd-data": mfd_data_path or buttons_path.parent / "mfd-data.json",
        })

    def export(self, include_secrets: bool = False) -> dict[str, Any]:
        with self.store.locked():
            result = self._export_locked(include_secrets)
            if len(json_bytes(result)) > BACKUP_LIMIT:
                raise BackupError("El backup completo supera 8 MB; reduce datos antes de exportar o utiliza documentos individuales.")
            return result

    def _export_locked(self, include_secrets: bool, *, preserve_invalid=False) -> dict[str, Any]:
        buttons = ButtonConfig(self.buttons_path)
        try:
            button_data = buttons.export_data()
        except RuntimeError as exc:
            raise BackupError(f"No se puede exportar buttons.json: {exc}") from exc
        settings = self._read_settings()
        password = str(settings.get("obs", {}).get("password", ""))
        if not include_secrets:
            settings.setdefault("obs", {}).pop("password", None)
        configuration = {"buttons": button_data, "settings": settings}
        private_recovery = {}
        profiles = {profile["id"] for profile in buttons.list_profiles()}
        for kind in ("mfd", "mfd-data"):
            path = self.store.paths[kind]
            if not path.exists():
                continue  # Old/missing documents stay missing during restore.
            try:
                document, _ = read_document(path, kind, profiles, configuration.get("mfd"))
                configuration[kind] = document
            except DocumentError as exc:
                if not preserve_invalid:
                    raise BackupError(f"No se puede exportar: {exc}") from exc
                private_recovery[kind] = {"encoding": "base64", "bytes": b64encode(path.read_bytes()).decode("ascii")}
        result = {
            "format": BACKUP_FORMAT,
            "version": BACKUP_VERSION,
            "created_at": datetime.now(UTC).isoformat(),
            "app_version": self.app_version,
            "configuration": configuration,
            "schema_versions": {kind: value["schemaVersion"] for kind, value in configuration.items() if kind in {"mfd", "mfd-data"}},
            "icon_references": self._icon_references(button_data),
            "secrets": {
                "obs_password_included": bool(include_secrets and password),
            },
        }
        if private_recovery:
            # PC-only safety copies; never downloadable and never automatically
            # imported as valid configuration. DECK edits tolerate damaged MFD.
            result["private_recovery"] = private_recovery
        return result

    def import_backup(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self.store.locked():
            return self._import_locked(payload)

    def _import_locked(self, payload: dict[str, Any]) -> dict[str, Any]:
        buttons, imported_settings, password_included, legacy = self._unpack(payload)
        incoming_ids = self._validate_buttons(buttons)
        if imported_settings is not None:
            self._validate_settings(imported_settings)
        additions = {}
        configuration = payload.get("configuration", {}) if payload.get("format") == BACKUP_FORMAT else {}
        for kind in ("mfd", "mfd-data"):
            if kind in configuration:
                if payload.get("version") != 2:
                    raise BackupError("Los documentos MFD requieren backup versión 2.")
                additions[kind] = configuration[kind]
        if additions:
            # Validate against the INCOMING DECK catalogue, not the live one.
            ids = incoming_ids
            try:
                candidate = additions.get("mfd")
                if "mfd" in additions:
                    additions["mfd"] = validate_document("mfd", candidate, ids)
                    candidate = additions["mfd"]
                else:
                    candidate = read_document(self.store.paths["mfd"], "mfd", ids)[0]
                if "mfd-data" in additions:
                    additions["mfd-data"] = validate_document("mfd-data", additions["mfd-data"], ids, candidate)
                else:
                    read_document(self.store.paths["mfd-data"], "mfd-data", ids, candidate)
            except DocumentError as exc:
                raise BackupError(str(exc)) from exc

        current_settings = self._read_settings()
        settings_to_write = None
        if imported_settings is not None:
            settings_to_write = deepcopy(imported_settings)
            if not password_included:
                existing = str(current_settings.get("obs", {}).get("password", ""))
                settings_to_write.setdefault("obs", {})["password"] = existing

        changes = {"buttons": buttons}
        if settings_to_write is not None:
            changes["settings"] = settings_to_write
        # Restored documents receive a NEW revision; an import is not a rewind
        # of concurrency history. Missing legacy members are never overwritten.
        for kind, document in additions.items():
            try:
                previous = read_document(self.store.paths[kind], kind, self._current_profile_ids(), self._current_mfd())[0]
            except DocumentError:
                previous = {"revision": 0}
            if previous["revision"] >= 1_000_000_000:
                raise BackupError("Revisión MFD agotada; no se reemplazó ningún documento.")
            changes[kind] = {**document, "revision": previous["revision"] + 1}
        try:
            candidate = changes.get("mfd") or (self._current_mfd() if "mfd-data" in changes else None)
            for kind in additions:
                changes[kind] = validate_document(kind, changes[kind], incoming_ids, candidate)
        except DocumentError as exc:
            raise BackupError(str(exc)) from exc
        local_backup = self._save_local_backup()
        try:
            self.store.replace_many(changes, self._atomic_json_write)
        except RecoveryError:
            raise
        except PersistenceError as exc:
            raise BackupWriteError(str(exc)) from exc

        return {
            "local_backup": local_backup.name,
            "legacy_import": legacy,
            "obs_password_restored": password_included,
            "icon_references": self._icon_references(buttons),
            "mfd_restored": sorted(additions),
            "mfd_preserved": [kind for kind in ("mfd", "mfd-data") if kind not in additions],
        }

    def create_local_backup(self) -> str:
        """Create a full PC-local safety copy and return only its filename."""
        with self.store.locked():
            return self._save_local_backup().name

    def _unpack(
        self, payload: dict[str, Any]
    ) -> tuple[dict[str, Any], dict[str, Any] | None, bool, bool]:
        if not isinstance(payload, dict):
            raise BackupError("La raíz del archivo debe ser un objeto JSON.")
        if payload.get("format") == BACKUP_FORMAT:
            if type(payload.get("version")) is not int or payload.get("version") not in {1, BACKUP_VERSION}:
                raise BackupError(
                    f"Versión de backup no soportada: {payload.get('version')}. Se esperaba {BACKUP_VERSION}."
                )
            configuration = payload.get("configuration")
            if not isinstance(configuration, dict) or not isinstance(configuration.get("buttons"), dict):
                raise BackupError("El backup necesita configuration.buttons.")
            settings = configuration.get("settings")
            if payload.get("version") == 2 and not set(configuration) <= {"buttons", "settings", "mfd", "mfd-data"}:
                raise BackupError("El backup contiene documentos desconocidos.")
            if payload.get("version") == 2 and "schema_versions" in payload:
                versions = payload["schema_versions"]
                members = set(configuration) & {"mfd", "mfd-data"}
                if not isinstance(versions, dict) or set(versions) != members or any(
                    type(versions[kind]) is not int or versions[kind] != 1
                    for kind in members
                ):
                    raise BackupError("Versiones de esquema inconsistentes.")
            if settings is not None and not isinstance(settings, dict):
                raise BackupError("configuration.settings debe ser un objeto.")
            secrets = payload.get("secrets", {})
            password_included = bool(
                isinstance(secrets, dict) and secrets.get("obs_password_included")
            )
            return configuration["buttons"], settings, password_included, False
        if "profiles" in payload or "pages" in payload:
            return payload, None, False, True
        raise BackupError(
            "El archivo no es un backup de NOVA DECK ni una configuración buttons.json compatible."
        )

    def _validate_buttons(self, data: dict[str, Any]) -> set[str]:
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        validation_path = self.backups_dir / f".validate-{uuid4().hex}.json"
        try:
            json_bytes(data)
            validation_path.write_text(
                json.dumps(data, ensure_ascii=False), encoding="utf-8"
            )
            candidate = ButtonConfig(validation_path)
            candidate.load()
            issues = candidate.issues()
            if issues:
                first = issues[0]
                raise BackupError(
                    f"Botón inválido en {first['path']}: {first['message']}"
                )
            return {profile["id"] for profile in candidate.list_profiles()}
        except BackupError:
            raise
        except (OSError, RuntimeError, TypeError, ValueError) as exc:
            raise BackupError(f"Configuración de botones inválida: {exc}") from exc
        finally:
            validation_path.unlink(missing_ok=True)

    @staticmethod
    def _validate_settings(settings: dict[str, Any]) -> None:
        try:
            validate_settings(settings)
        except (ValueError, TypeError) as exc:
            raise BackupError(str(exc)) from exc

    def _read_settings(self) -> dict[str, Any]:
        if not self.settings_path.exists():
            return {"app": {"debug": False, "log_level": "INFO"}, "obs": {}}
        try:
            data = json.loads(self.settings_path.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError("la raíz debe ser un objeto")
            self._validate_settings(data)
            return deepcopy(data)
        except (OSError, json.JSONDecodeError, ValueError, BackupError) as exc:
            raise BackupError(f"No se puede leer settings.json: {exc}") from exc

    def _save_local_backup(self) -> Path:
        self.backups_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        destination = self.backups_dir / f"before-import-{stamp}-{uuid4().hex}.json"
        try:
            atomic_json_write(destination, self._export_locked(True, preserve_invalid=True), exclusive=True)
        except OSError as exc:
            raise BackupWriteError("No se pudo crear el respaldo local; no se modificó la configuración.") from exc
        return destination

    def _current_profile_ids(self):
        return {profile["id"] for profile in ButtonConfig(self.buttons_path).list_profiles()}

    def _current_mfd(self):
        try:
            return read_document(self.store.paths["mfd"], "mfd", self._current_profile_ids())[0]
        except DocumentError:
            return {"profiles": []}

    @staticmethod
    def _atomic_json_write(path: Path, data: dict[str, Any]) -> None:
        atomic_json_write(path, data)

    @staticmethod
    def _icon_references(buttons: dict[str, Any]) -> list[str]:
        references: set[str] = set()
        for profile in buttons.get("profiles", []):
            if not isinstance(profile, dict):
                continue
            for page in profile.get("pages", []):
                if not isinstance(page, dict):
                    continue
                for button in page.get("buttons", []):
                    if isinstance(button, dict):
                        icon = button.get("icon")
                        if isinstance(icon, str) and icon.startswith("assets/icons/"):
                            references.add(icon)
        return sorted(references)
