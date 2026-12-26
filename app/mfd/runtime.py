"""Scoped operational data over the Phase 3 store, not a second persistence engine."""
from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json

from app.mfd.models import DocumentError, StrictModel
from app.mfd.widgets import create_widget_registry, validate_value
from pydantic import Field
from typing import Any


class DataWrite(StrictModel):
    value: Any
    reset: bool = Field(default=False, strict=True)
    confirmed: bool = Field(default=False, strict=True)


class WidgetRuntime:
    def __init__(self, service):
        self.service = service
        self.registry = create_widget_registry()

    def screen(self, profile_id, screen_id):
        screen = self.service.screen(self.service.read("mfd")[0], profile_id, screen_id)
        if screen is None:
            raise LookupError("Pantalla MFD no encontrada en este perfil")
        return screen

    def widget(self, profile_id, screen_id, widget_id):
        definition = next((w for w in self.screen(profile_id, screen_id)["widgets"] if w["id"] == widget_id), None)
        if definition is None:
            raise LookupError("Widget no encontrado en esta pantalla y perfil")
        descriptor, config = self.registry.validate(definition)
        return definition, descriptor, config

    @staticmethod
    def record(document, profile_id, screen_id, widget_id):
        matches = [r for r in document["records"] if (r["profileId"], r["screenId"], r["widgetId"]) == (profile_id, screen_id, widget_id)]
        if len(matches) > 1:
            raise DocumentError("Hay varios registros para este widget. Resuelve la ambigüedad antes de guardar.")
        return matches[0] if matches else None

    def datum(self, document, profile_id, screen_id, widget_id, kind, config):
        record = self.record(document, profile_id, screen_id, widget_id)
        if record is not None:
            expected = "checklist" if kind == "operations-checklist" else "value"
            if record["kind"] != expected:
                raise DocumentError("El dato guardado no coincide con el tipo de widget.")
            if kind == "manual-data-display" and (record["units"] or "") != config["unit"]:
                raise DocumentError("La unidad del dato guardado difiere de la configuración. Revisa la definición antes de continuar.")
            if record["source"] != "unavailable":
                validate_value(kind, config, record["value"])
        return record

    def snapshot(self, profile_id, screen_id):
        with self.service.store.locked():
            screen = self.screen(profile_id, screen_id)
            data_error = None
            try:
                document = self.service.read("mfd-data")[0]
            except DocumentError as exc:
                document = None
                data_error = str(exc)
            widgets = []
            for definition in screen["widgets"]:
                widget = self.registry.resolve(definition, profile_id, self.service.config)
                if widget["valid"] and "read-data" in widget["capabilities"]:
                    try:
                        if data_error:
                            raise DocumentError(data_error)
                        widget["datum"] = self.datum(document, profile_id, screen_id, widget["id"], widget["kind"], widget["config"])
                    except DocumentError as exc:
                        widget["dataError"] = str(exc)
                widgets.append(widget)
            return {"ok": True, "profileId": profile_id, "screenId": screen_id, "screen": screen,
                    "widgets": widgets, "revision": self.service.store.revision()}

    def read_data(self, profile_id, screen_id, widget_id):
        with self.service.store.locked():
            definition, descriptor, config = self.widget(profile_id, screen_id, widget_id)
            if "read-data" not in descriptor.capabilities:
                raise DocumentError("Este widget no almacena datos operacionales.")
            datum = self.datum(self.service.read("mfd-data")[0], profile_id, screen_id, widget_id, descriptor.kind, config)
            return {"ok": True, "profileId": profile_id, "screenId": screen_id, "widgetId": widget_id,
                    "datum": datum, "definition": definition, "revision": self.service.store.revision()}

    def write_data(self, profile_id, screen_id, widget_id, payload, expected):
        try:
            change = DataWrite.model_validate(payload)
        except ValueError as exc:
            raise DocumentError(f"Datos de widget inválidos: {exc}") from exc
        with self.service.store.mutation(expected):
            definition, descriptor, config = self.widget(profile_id, screen_id, widget_id)
            if change.reset:
                if descriptor.kind != "operations-checklist" or not change.confirmed:
                    raise DocumentError("Reiniciar checklist requiere confirmación explícita.")
                if not isinstance(change.value, dict) or any(v is not False for v in change.value.values()):
                    raise DocumentError("El reinicio solo admite pasos desmarcados.")
            value = validate_value(descriptor.kind, config, change.value)
            document = deepcopy(self.service.read("mfd-data")[0])
            # Reading also validates existing scope/type; never discard damaged
            # data or unknown checklist steps through a routine UI write.
            previous = self.datum(document, profile_id, screen_id, widget_id, descriptor.kind, config)
            if descriptor.kind == "mining-computer" and previous:
                for section in ("expeditions", "intelligence"):
                    if (previous["value"] or {}).get(section) and section not in value:
                        raise DocumentError("Faltan datos mineros. Actualiza NOVA y recarga antes de guardar.")
            key = "widget-" + sha256(json.dumps([profile_id, screen_id, widget_id], ensure_ascii=False).encode("utf-8")).hexdigest()
            if previous is None and any(r["id"] == key for r in document["records"]):
                raise DocumentError("Colisión de identificador de datos; no se reemplazó otro registro.")
            datum = {"id": previous["id"] if previous else key, "profileId": profile_id, "screenId": screen_id,
                     "widgetId": widget_id, "kind": "checklist" if descriptor.kind == "operations-checklist" else "value",
                     "source": "manual", "value": value, "units": config.get("unit"),
                     "updatedAt": datetime.now(timezone.utc).isoformat(),
                     "provenance": "Confirmación manual del usuario; no es telemetría de Star Citizen."}
            if previous is None:
                document["records"].append(datum)
            else:
                document["records"][document["records"].index(previous)] = datum
            result = self.service.save("mfd-data", document, expected)
            return {"ok": True, "profileId": profile_id, "screenId": screen_id, "widgetId": widget_id,
                    "datum": datum, "definition": definition, "revision": result["revision"], "local_backup": result["local_backup"]}
