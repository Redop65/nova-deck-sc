"""Validated MFD persistence, sharing the existing locks and recovery journal."""
from __future__ import annotations

import json
from copy import deepcopy

from app.mfd.models import DocumentError, LAYOUTS, Layout, validate_document
from app.persistence import RevisionConflict


def empty_document(kind):
    return {"schemaVersion": 1, "revision": 0, "profiles" if kind == "mfd" else "records": []}


def read_document(path, kind, profile_ids, config=None):
    if not path.exists():
        return empty_document(kind), "missing"
    try:
        payload = json.loads(path.read_text(encoding="utf-8-sig"))
        return validate_document(kind, payload, profile_ids, config), "ready"
    except (OSError, UnicodeError, ValueError, RecursionError) as exc:
        raise DocumentError(f"No se puede cargar {path.name}; el original se conserva. {exc}") from exc


class MfdService:
    def __init__(self, config, backup):
        self.config = config
        self.backup = backup
        self.store = backup.store

    def profile_ids(self):
        return {profile["id"] for profile in self.config.list_profiles()}

    def read(self, kind):
        config = self.read("mfd")[0] if kind == "mfd-data" else None
        return read_document(self.store.paths[kind], kind, self.profile_ids(), config)

    def validate(self, kind, payload):
        config = self.read("mfd")[0] if kind == "mfd-data" else None
        validated = validate_document(kind, payload, self.profile_ids(), config)
        if kind == "mfd":
            # A screen/widget cannot disappear while stored records reference it.
            read_document(self.store.paths["mfd-data"], "mfd-data", self.profile_ids(), validated)
        return validated

    def save(self, kind, payload, expected):
        with self.store.mutation(expected):
            document = self.validate(kind, payload)
            try:
                previous = self.read(kind)[0]
            except DocumentError:
                # Explicit replacement of a corrupt file requires current ETag
                # AND a raw private safety copy. Never overwrite it on GET.
                previous = empty_document(kind)
            if document["revision"] != previous["revision"]:
                raise RevisionConflict("La revisión del documento MFD cambió. Recarga y revisa el borrador.")
            if previous["revision"] >= 1_000_000_000:
                raise DocumentError("Revisión MFD agotada; requiere revisión manual antes de guardar.")
            document["revision"] = previous["revision"] + 1
            document = self.validate(kind, document)
            safety = self.backup.create_local_backup()
            self.store.replace_many({kind: document}, self.backup._atomic_json_write)
            return {"ok": True, "document": document, "revision": self.store.revision(), "local_backup": safety}

    def save_layout(self, profile_id, screen_id, variant, payload, expected):
        if variant not in LAYOUTS:
            raise DocumentError("Variante de layout no soportada")
        try:
            layout = Layout.model_validate(payload).model_dump()
        except ValueError as exc:
            raise DocumentError(f"Layout inválido: {exc}") from exc
        with self.store.mutation(expected):
            document = deepcopy(self.read("mfd")[0])
            screen = self.screen(document, profile_id, screen_id)
            if screen is None:
                raise LookupError("Pantalla MFD no encontrada en este perfil")
            screen["layouts"][variant] = layout
            return self.save("mfd", document, expected)

    @staticmethod
    def screen(document, profile_id, screen_id):
        return next((screen for profile in document["profiles"] if profile["id"] == profile_id
                     for screen in profile["screens"] if screen["id"] == screen_id), None)
