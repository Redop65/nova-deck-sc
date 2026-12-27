"""Profile-scoped design transactions. No executor, keyboard, OBS or AFK dependency."""
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json
from uuid import uuid4

from pydantic import Field

from app.mfd.models import Count, DocumentError, LAYOUTS, Profile, StrictModel, validate_document
from app.mfd.widgets import FLIGHT_INSTRUMENTS, INSTRUMENTS, validate_value
from app.mfd.logistics import LOGISTICS
from app.persistence import RevisionConflict, json_bytes


class DesignWrite(StrictModel):
    profile: Profile
    documentRevision: Count
    confirmations: list[str] = Field(default_factory=list, max_length=1000)


class ConfirmationRequired(DocumentError):
    pass


class DesignerService:
    def __init__(self, service, runtime):
        self.service, self.runtime = service, runtime

    def snapshot(self, profile_id):
        with self.service.store.locked():
            deck = self.service.config.get_profile(profile_id)
            if deck is None:
                raise LookupError("Perfil DECK no encontrado")
            config = self.service.read("mfd")[0]
            data = self.service.read("mfd-data")[0]
            profile = next((p for p in config["profiles"] if p["id"] == profile_id), {"id": profile_id, "screens": [], "initialScreenId": None})
            actions = []
            for page in deck["pages"]:
                for button in page["buttons"]:
                    ref = self.runtime.registry.action({"profile_id": profile_id, "button_id": button["id"]}, profile_id, self.service.config)
                    actions.append({**ref, "page": page["name"]})
            return {"ok": True, "profileId": profile_id, "profile": deepcopy(profile),
                    "records": [r for r in data["records"] if r["profileId"] == profile_id],
                    "archiveCount": sum(a["record"]["profileId"] == profile_id for a in data.get("archives", [])),
                    "actions": actions, "types": self.service_type_catalogue(),
                    "documentRevision": config["revision"], "revision": self.service.store.revision()}

    def service_type_catalogue(self):
        descriptions = {
            "salvage-computer": ("Salvage Computer", "◩", "RMC, materiales, capacidad y reparto por tripulante."),
            "cargo-computer": ("Cargo & Trading", "▦", "Manifiesto, inversión, ventas y margen."),
            "route-planner": ("Trade Route Planner", "⇄", "Escalas comerciales y planificación de beneficios."),
            "action-group": ("Action Group", "◇", "Acciones DECK existentes; no telemetría."),
            "operations-checklist": ("Operations Checklist", "☑", "Procedimientos y confirmaciones manuales."),
            "manual-data-display": ("Manual Data Display", "#", "Valores introducidos por el operador."),
            "mining-computer": ("Mining Computer", "⬢", "Prospección, bodega y estimación de refinado por mineral."),
            **INSTRUMENTS,
            **FLIGHT_INSTRUMENTS,
            "telemetry-mission": ("Mission Computer", "◈", "Contrato seguido, objetivo, plazo, historial de sesión y voz opcional."),
            "master-warning": ("MASTER WARNING", "⚠", "Alertas por prioridad, reconocimiento e historial local."),
        }
        return [{**item, "name": descriptions.get(item["kind"], (item["kind"], "◇", "Widget registrado en código."))[0],
                 "icon": descriptions.get(item["kind"], (item["kind"], "◇", "Widget registrado en código."))[1],
                 "description": descriptions.get(item["kind"], (item["kind"], "◇", "Widget registrado en código."))[2],
                 "recommended": {"width": 8 if item["kind"] in {"mining-computer", *LOGISTICS} else max(4, item["minimum"]["columns"]),
                                 "height": 7 if item["dataSource"] == "telemetry" else max(4, item["minimum"]["rows"])}}
                for item in self.runtime.registry.catalogue()]

    def plan(self, profile_id, payload, expected):
        with self.service.store.mutation(expected):
            change, config, data, effects, warnings = self._prepare(profile_id, payload)
            public_effects = [{key: effect[key] for key in ("key", "recordId", "screenId", "widgetId", "reason")} for effect in effects]
            return {"ok": True, "profile": change.profile.model_dump(mode="json"), "effects": public_effects,
                    "warnings": warnings, "revision": self.service.store.revision()}

    def _prepare(self, profile_id, payload):
        try:
            change = DesignWrite.model_validate(payload)
        except ValueError as exc:
            raise DocumentError(f"Diseño inválido: {exc}") from exc
        if change.profile.id != profile_id or profile_id not in self.service.profile_ids():
            raise DocumentError("El borrador debe pertenecer exactamente al perfil seleccionado.")
        config = deepcopy(self.service.read("mfd")[0])
        if change.documentRevision != config["revision"]:
            raise RevisionConflict("La revisión del diseño cambió. Conserva el borrador y revisa la versión actual.")
        data = deepcopy(self.service.read("mfd-data")[0])
        old_profile = next((p for p in config["profiles"] if p["id"] == profile_id), None)
        new_profile = change.profile.model_dump(mode="json")
        warnings = []
        for screen in new_profile["screens"]:
            if not screen["name"].strip(): raise DocumentError("El nombre de pantalla no puede estar vacío.")
            if set(screen["layouts"]) != set(LAYOUTS):
                raise DocumentError(f"{screen['name']}: completa las cinco variantes antes de guardar.")
            descriptors = {}
            for widget in screen["widgets"]:
                descriptor, normalized = self.runtime.registry.validate(widget)
                if not (normalized.get("title") or normalized.get("label", "")).strip():
                    raise DocumentError("El nombre del widget no puede estar vacío.")
                if descriptor.kind == "operations-checklist" and any(not step["label"].strip() for step in normalized["steps"]):
                    raise DocumentError("Los textos de pasos no pueden estar vacíos.")
                if descriptor.kind == "action-group":
                    for ref in normalized["actions"]:
                        resolved = self.runtime.registry.action(ref, profile_id, self.service.config)
                        if resolved.get("error"):
                            warnings.append(f"{screen['name']}/{widget['id']}: {resolved['label']} — {resolved['error']}")
                descriptors[widget["id"]] = descriptor
            for variant, layout in screen["layouts"].items():
                if {i["widgetId"] for i in layout["items"]} != set(descriptors):
                    raise DocumentError(f"{screen['name']}/{variant}: cada widget necesita una posición válida.")
                placed = []
                for item in layout["items"]:
                    minimum = descriptors[item["widgetId"]].minimum
                    if item["width"] < minimum[0] or item["height"] < minimum[1]:
                        raise DocumentError(f"{variant}/{item['widgetId']}: tamaño menor que el mínimo.")
                    if any(item["x"] < p["x"] + p["width"] and p["x"] < item["x"] + item["width"] and item["y"] < p["y"] + p["height"] and p["y"] < item["y"] + item["height"] for p in placed):
                        raise DocumentError(f"{variant}: widgets superpuestos; utiliza ubicación segura.")
                    placed.append(item)
        if old_profile is None: config["profiles"].append(new_profile)
        else: config["profiles"][config["profiles"].index(old_profile)] = new_profile
        config = validate_document("mfd", config, self.service.profile_ids())
        effects = []
        budget = len(json_bytes(data)) + 64  # revision/empty-array indentation headroom
        def nested_size(value):
            encoded = json_bytes(value)
            return len(encoded) + 4 * encoded.count(b"\n") + 8
        for record in list(data["records"]):
            if record["profileId"] != profile_id or not record["screenId"]:
                continue
            old_screen = self.service.screen({"profiles": [old_profile]} if old_profile else {"profiles": []}, profile_id, record["screenId"])
            screen = self.service.screen(config, profile_id, record["screenId"])
            reason, replacement = None, deepcopy(record)
            widget = next((w for w in (screen or {}).get("widgets", []) if w["id"] == record["widgetId"]), None) if record["widgetId"] else None
            if screen is None: reason, replacement = "Pantalla eliminada", None
            elif record["widgetId"] and widget is None: reason, replacement = "Widget eliminado", None
            elif widget:
                descriptor, normalized = self.runtime.registry.validate(widget)
                if descriptor.kind == "operations-checklist" and record["kind"] == "checklist":
                    if record["source"] != "unavailable":
                        ids = [s["id"] for s in normalized["steps"]]
                        old_values = record["value"]
                        replacement["value"] = {step: old_values.get(step, False) for step in ids}
                        if set(old_values) - set(ids): reason = "Pasos eliminados; se archiva el progreso original"
                elif descriptor.kind in {"manual-data-display", "mining-computer", *LOGISTICS} and record["kind"] == "value":
                    try:
                        if (record["units"] or "") != normalized.get("unit", ""): raise DocumentError("Unidad modificada")
                        if record["source"] != "unavailable": validate_value(descriptor.kind, normalized, record["value"])
                    except DocumentError:
                        reason, replacement = "Unidad o restricciones incompatibles; no se convierte el valor", None
                else: reason, replacement = "Tipo de widget incompatible con el dato", None
            if reason:
                key = sha256(json.dumps([record, reason, replacement], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
                # Bound archival growth before copying/serializing a large list.
                # The final document still undergoes exact strict size validation.
                historical = {"id": "archive-" + "0" * 32, "record": record, "screen": old_screen,
                              "createdAt": "2026-01-01T00:00:00.000000+00:00", "reason": reason}
                budget += nested_size(historical) - nested_size(record)
                if replacement is not None: budget += nested_size(replacement)
                if budget > 2 * 1024 * 1024 or len(data.get("archives", [])) + len(effects) >= 1000:
                    raise DocumentError("El archivo protector superaría el límite de 2 MB o 1000 entradas. No se guardó nada; exporta un respaldo y revisa el archivo antes de continuar.")
                effects.append({"key": key, "recordId": record["id"], "screenId": record["screenId"], "widgetId": record["widgetId"],
                                "reason": reason, "record": deepcopy(record), "screen": old_screen, "replacement": replacement})
            # The saved data are not mutated here. Apply only after confirmation.
            elif replacement != record:
                budget += nested_size(replacement) - nested_size(record)
                if budget > 2 * 1024 * 1024:
                    raise DocumentError("Los nuevos datos operacionales superarían 2 MB. No se guardó ningún archivo.")
                data["records"][data["records"].index(record)] = replacement
        return change, config, data, effects, warnings

    def save(self, profile_id, payload, expected):
        with self.service.store.mutation(expected):
            change, config, data, effects, warnings = self._prepare(profile_id, payload)
            if set(change.confirmations) != {e["key"] for e in effects}:
                raise ConfirmationRequired("Cambios con datos guardados requieren revisar y confirmar el archivo protector. No se guardó ningún archivo.")
            previous_data = self.service.read("mfd-data")[0]
            data.setdefault("archives", [])
            for effect in effects:
                record = next(r for r in data["records"] if r["id"] == effect["recordId"])
                data["records"].remove(record)
                if effect["replacement"] is not None: data["records"].append(effect["replacement"])
                data["archives"].append({"id": "archive-" + uuid4().hex, "record": effect["record"], "screen": effect["screen"],
                                         "createdAt": datetime.now(timezone.utc).isoformat(), "reason": effect["reason"]})
            if config["revision"] >= 1_000_000_000: raise DocumentError("Revisión MFD agotada")
            config["revision"] += 1
            config = validate_document("mfd", config, self.service.profile_ids())
            changes = {"mfd": config}
            if data != previous_data:
                if data["revision"] >= 1_000_000_000: raise DocumentError("Revisión operacional agotada")
                data["revision"] += 1
                changes["mfd-data"] = validate_document("mfd-data", data, self.service.profile_ids(), config)
            else:
                validate_document("mfd-data", data, self.service.profile_ids(), config)
            safety = self.service.backup.create_local_backup()
            self.service.store.replace_many(changes, self.service.backup._atomic_json_write)
            result = self.snapshot(profile_id)
            return {**result, "local_backup": safety, "archived": len(effects), "warnings": warnings}
