"""Append-only opt-in template transaction over the existing persistence core."""
from copy import deepcopy

from pydantic import Field

from app.mfd.models import DocumentError, Identifier, StrictModel, validate_document, unique
from app.mfd.templates.fleet import FLEET
from app.mfd.ships import template
from app.mfd.templates.reclaimer import TEMPLATE, reclaimer_screens
from app.mfd.templates.reclaimer_cockpit import TEMPLATE as COCKPIT, cockpit_screens


# Only code-owned factories; neither the catalogue nor the client supplies widgets.
TEMPLATES = {
    TEMPLATE["id"]: (TEMPLATE, reclaimer_screens),
    COCKPIT["id"]: (COCKPIT, cockpit_screens),
    **{info["id"]: (info, build) for info, build in FLEET},
}


class TemplateWrite(StrictModel):
    targetProfileId: Identifier
    sourceProfileId: Identifier
    createProfile: bool = Field(default=False, strict=True)
    templateVersion: int = Field(default=1, strict=True)
    actionIds: list[Identifier] = Field(default_factory=list, max_length=12)
    confirmed: bool = Field(default=False, strict=True)


class TemplateConfirmationRequired(DocumentError):
    pass


class TemplateService:
    def __init__(self, designer, ships=None):
        self.designer, self.service = designer, designer.service
        self.ships = ships

    def definitions(self):
        if not self.ships:
            return TEMPLATES
        return {**TEMPLATES, **{code + "-cockpit": template(code, *details)
                for code, details in self.ships.index.models.items()}}

    def catalogue(self):
        with self.service.store.locked():
            profiles = []
            for profile in self.service.config.list_profiles():
                design = self.designer.snapshot(profile["id"])
                profiles.append({**profile, "actions": design["actions"]})
            return {"ok": True, "templates": [info for info, _ in self.definitions().values()], "profiles": profiles,
                    "canCreateReclaimer": not any(p["id"] == "reclaimer" or p["name"].casefold() in {"reclaimer", "aegis reclaimer"} for p in profiles),
                    "revision": self.service.store.revision()}

    def _prepare(self, payload, template_id):
        info, build_screens = self.definitions()[template_id]
        try:
            change = TemplateWrite.model_validate(payload)
            unique(change.actionIds, "acción de plantilla")
        except ValueError as exc:
            raise DocumentError(f"Plantilla inválida: {exc}") from exc
        if change.templateVersion != info["version"]:
            raise DocumentError("Versión de plantilla no soportada; vuelve a previsualizar.")
        if change.createProfile and template_id != TEMPLATE["id"]:
            raise DocumentError("La cabina solo agrega pantallas MFD a un perfil existente.")
        ids = self.service.profile_ids()
        if change.sourceProfileId not in ids:
            raise DocumentError("Perfil origen no encontrado")
        if not change.createProfile and (change.targetProfileId not in ids or change.sourceProfileId != change.targetProfileId):
            raise DocumentError("En un perfil existente solo se usan sus propias acciones DECK.")
        buttons = None
        if change.createProfile:
            if change.targetProfileId != "reclaimer" or not self.catalogue()["canCreateReclaimer"]:
                raise DocumentError("No se creará ni reemplazará un perfil existente. Reclaimer ya existe o el ID solicitado no es válido.")
            buttons = self.service.config.export_data()
            source = next(p for p in buttons["profiles"] if p["id"] == change.sourceProfileId)
            buttons["profiles"].append({**deepcopy(source), "id": "reclaimer", "name": "Reclaimer"})
            ids = ids | {"reclaimer"}
        actions = []
        for id in change.actionIds:
            ref = self.designer.runtime.registry.action({"profile_id": change.sourceProfileId, "button_id": id}, change.sourceProfileId, self.service.config)
            if ref.get("disabled") or ref.get("error"):
                raise DocumentError(f"La acción {id} no es válida/activa en el perfil origen. No se sustituirá.")
            actions.append({**ref, "profile_id": change.targetProfileId})
        document = deepcopy(self.service.read("mfd")[0])
        profile = next((p for p in document["profiles"] if p["id"] == change.targetProfileId), None)
        if profile is None:
            profile = {"id": change.targetProfileId, "screens": [], "initialScreenId": None}
            document["profiles"].append(profile)
        added = build_screens(change.targetProfileId, change.actionIds, {s["id"] for s in profile["screens"]})
        if len(profile["screens"]) + len(added) > 100:
            raise DocumentError(f"No caben {len(added)} pantallas: máximo 100 por perfil. No se reemplazó ninguna.")
        for screen in added:
            for widget in screen["widgets"]: self.designer.runtime.registry.validate(widget)
        was_empty = not profile["screens"]
        profile["screens"].extend(added)
        if was_empty: profile["initialScreenId"] = added[0]["id"]
        document = validate_document("mfd", document, ids)
        # Append-only: existing operational data and archives are not rewritten.
        validate_document("mfd-data", self.service.read("mfd-data")[0], ids, document)
        preview_profile = {"id": change.targetProfileId, "initialScreenId": added[0]["id"], "screens": added}
        preview = {"profileId": change.targetProfileId, "profile": preview_profile, "records": [], "actions": actions,
                   "types": self.designer.service_type_catalogue(), "revision": self.service.store.revision(), "documentRevision": document["revision"]}
        return change, buttons, document, added, preview

    def preview(self, payload, expected, template_id=TEMPLATE["id"]):
        with self.service.store.mutation(expected):
            change, buttons, document, added, preview = self._prepare(payload, template_id)
            return {"ok": True, "templateId": template_id, "preview": preview, "screenIds": [s["id"] for s in added], "createsProfile": buttons is not None,
                    "warning": "Copia páginas/botones del perfil origen elegido; no inventa teclas." if buttons else "Agrega pantallas; no reemplaza las existentes.",
                    "revision": self.service.store.revision()}

    def install(self, payload, expected, template_id=TEMPLATE["id"]):
        with self.service.store.mutation(expected):
            change, buttons, document, added, preview = self._prepare(payload, template_id)
            if not change.confirmed:
                raise TemplateConfirmationRequired("La incorporación requiere confirmación explícita. No se guardó nada.")
            if document["revision"] >= 1_000_000_000: raise DocumentError("Revisión MFD agotada")
            document["revision"] += 1
            ids = self.service.profile_ids() | ({"reclaimer"} if buttons is not None else set())
            document = validate_document("mfd", document, ids)
            changes = {"mfd": document}
            if buttons is not None:
                self.service.backup._validate_buttons(buttons)
                changes["buttons"] = buttons
            safety = self.service.backup.create_local_backup()
            self.service.store.replace_many(changes, self.service.backup._atomic_json_write)
            if buttons is not None:
                self.service.config.invalidate()
            return {"ok": True, "templateId": template_id, "profileId": change.targetProfileId, "screenIds": [s["id"] for s in added],
                    "design": self.designer.snapshot(change.targetProfileId), "local_backup": safety,
                    "profiles": self.service.config.list_profiles(),
                    "revision": self.service.store.revision()}
