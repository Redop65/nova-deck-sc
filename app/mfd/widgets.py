"""Explicit widget contracts. Declarative JSON, no plugins or executable code."""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from math import isfinite
from typing import Annotated

from pydantic import Field, model_validator

from app.mfd.models import DocumentError, Identifier, Name, StrictModel, unique
from app.services.validation import validate_action


class ActionReference(StrictModel):
    profile_id: Identifier
    button_id: Identifier


class ActionGroupConfig(StrictModel):
    title: Name
    description: str = Field(default="", max_length=500)
    actions: list[ActionReference] = Field(min_length=1, max_length=40)

    @model_validator(mode="after")
    def references(self):
        unique([f"{ref.profile_id}\0{ref.button_id}" for ref in self.actions], "acción en grupo")
        return self


class ChecklistStep(StrictModel):
    id: Identifier
    label: Name


class ChecklistConfig(StrictModel):
    title: Name
    description: str = Field(default="", max_length=500)
    steps: list[ChecklistStep] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def stable_steps(self):
        unique([step.id for step in self.steps], "paso de checklist")
        return self


class ManualConfig(StrictModel):
    label: Name
    description: str = Field(default="", max_length=500)
    unit: str = Field(default="", max_length=80)
    minimum: float | None = Field(default=None, allow_inf_nan=False, strict=True)
    maximum: float | None = Field(default=None, allow_inf_nan=False, strict=True)
    precision: Annotated[int, Field(strict=True, ge=0, le=6)] = 2

    @model_validator(mode="after")
    def range(self):
        if self.minimum is not None and self.maximum is not None and self.minimum > self.maximum:
            raise ValueError("minimum no puede superar maximum")
        return self


@dataclass(frozen=True)
class WidgetType:
    kind: str
    version: int
    model: type[StrictModel]
    minimum: tuple[int, int, int, int]  # logical columns/rows, pixels width/height
    capabilities: tuple[str, ...]
    data_source: str

    def metadata(self):
        columns, rows, width, height = self.minimum
        return {"kind": self.kind, "version": self.version,
                "minimum": {"columns": columns, "rows": rows, "width": width, "height": height},
                "capabilities": list(self.capabilities), "dataSource": self.data_source}


class WidgetRegistry:
    def __init__(self):
        self._types = {}

    def register(self, descriptor):
        if descriptor.kind in self._types:
            raise ValueError(f"Widget ya registrado: {descriptor.kind}")
        self._types[descriptor.kind] = descriptor

    def catalogue(self):
        return [item.metadata() for item in self._types.values()]

    def validate(self, definition):
        descriptor = self._types.get(definition["kind"])
        if descriptor is None:
            raise DocumentError(f"Tipo de widget no registrado: {definition['kind']}")
        if type(definition.get("version", 1)) is not int or definition.get("version", 1) != descriptor.version:
            raise DocumentError(f"Versión no soportada para {descriptor.kind}")
        try:
            config = descriptor.model.model_validate(definition.get("config", {})).model_dump(mode="json")
        except ValueError as exc:
            raise DocumentError(f"Configuración de {definition['id']} inválida: {exc}") from exc
        return descriptor, config

    def resolve(self, definition, profile_id, catalogue):
        result = {"id": definition["id"], "kind": definition["kind"], "valid": False,
                  "visual": definition.get("visual", {"accent": "theme", "presentation": "standard"}),
                  "minimum": {"columns": 3, "rows": 3, "width": 240, "height": 180},
                  "capabilities": [], "dataSource": "unavailable"}
        try:
            descriptor, config = self.validate(definition)
            result.update(descriptor.metadata(), config=config, valid=True)
            if descriptor.kind == "action-group":
                result["actions"] = [self.action(ref, profile_id, catalogue) for ref in config["actions"]]
        except DocumentError as exc:
            result["error"] = str(exc)
        return result

    @staticmethod
    def action(reference, profile_id, catalogue):
        result = {**reference, "label": reference["button_id"], "disabled": True}
        # Never resolve an invalid reference in another ship or default profile.
        if reference["profile_id"] != profile_id:
            return {**result, "error": "La acción pertenece a otro perfil; no se sustituirá."}
        button = catalogue.get_button(reference["profile_id"], reference["button_id"])
        if button is None:
            return {**result, "error": "Referencia inexistente en DECK."}
        result["label"] = button["name"]
        try:
            action = validate_action(button)
        except ValueError as exc:
            return {**result, "error": f"Acción DECK inválida: {exc}"}
        result.update(type=action.action_type, disabled=bool(button.get("disabled", False)))
        if result["disabled"]:
            result["error"] = "Deshabilitado en DECK."
        return result


def create_widget_registry():
    registry = WidgetRegistry()
    registry.register(WidgetType("action-group", 1, ActionGroupConfig, (3, 3, 240, 180), ("execute-reference",), "command-feedback"))
    registry.register(WidgetType("operations-checklist", 1, ChecklistConfig, (3, 4, 240, 240), ("read-data", "write-manual", "reset-confirmed"), "manual"))
    registry.register(WidgetType("manual-data-display", 1, ManualConfig, (3, 3, 240, 200), ("read-data", "write-manual"), "manual"))
    return registry


def validate_value(kind, config, value):
    if kind == "operations-checklist":
        ids = {step["id"] for step in config["steps"]}
        if not isinstance(value, dict) or set(value) != ids or any(type(v) is not bool for v in value.values()):
            raise DocumentError("Checklist: envía exactamente los IDs de pasos configurados con valores booleanos.")
        return dict(value)
    if kind != "manual-data-display":
        raise DocumentError("Este widget no admite datos operacionales editables.")
    try:
        finite = type(value) in (int, float) and isfinite(value)
    except OverflowError:
        finite = False
    if not finite:
        raise DocumentError("El valor manual debe ser un número finito, no texto ni booleano.")
    if config["minimum"] is not None and value < config["minimum"]:
        raise DocumentError(f"Valor menor que el mínimo {config['minimum']}.")
    if config["maximum"] is not None and value > config["maximum"]:
        raise DocumentError(f"Valor mayor que el máximo {config['maximum']}.")
    decimal = Decimal(str(value))
    if decimal.normalize().as_tuple().exponent < -config["precision"]:
        raise DocumentError(f"Usa como máximo {config['precision']} decimales; no se redondeará silenciosamente.")
    return value
