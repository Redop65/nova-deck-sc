"""Explicit widget contracts. Declarative JSON, no plugins or executable code."""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from math import isfinite
from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.mfd.models import DocumentError, Identifier, Name, StrictModel, unique
from app.mfd.mining import validate_run
from app.mfd.logistics import LOGISTICS, validate_sheet
from app.services.validation import validate_action


INSTRUMENTS = {
    "telemetry-flight": ("Vuelo", "✧", "Velocidad, rumbo, altitudes, tren y boost."),
    "telemetry-ship": ("Nave", "⬡", "Escudos por cara, integridad, combustible y puertas."),
    "telemetry-engineering": ("Ingeniería", "⚙", "Alimentación de sistemas e indicadores de alerta."),
    "telemetry-quantum": ("Navegación Quantum", "◎", "Trayecto, distancia, tiempo y carga del motor."),
    "telemetry-pilot": ("Piloto", "♡", "Signos vitales, entorno y armisticio."),
    "telemetry-diagnostics": ("Diagnóstico", "⌁", "Frecuencia del lector, rendimiento y latencia."),
}

# These subscribe to the shared 7C.8A flight report, not the six 7B projections.
FLIGHT_INSTRUMENTS = {
    "telemetry-pfd": ("PFD", "⌖", "Rumbo, velocidad, altitud, radar, vertical, fuerzas G y tendencias calculadas."),
    "telemetry-flight-systems": ("Flight Systems", "◈", "Estado IFCS, asistencias, boost, tren y VTOL. Solo lectura."),
    "telemetry-landing": ("Landing Assist", "⇣", "Radar, descenso, tren, VTOL y estimaciones de contacto y frenado."),
}


class InstrumentConfig(StrictModel):
    title: Name
    description: str = Field(default="", max_length=500)


Threshold = Annotated[int, Field(strict=True, ge=1, le=100)]


class MasterWarningConfig(InstrumentConfig):
    shields: Threshold = 20
    hull: Threshold = 50
    hydrogen: Threshold = 25
    quantum: Threshold = 20
    oxygen: Threshold = 30
    priority: Literal["auto", "standard", "reclaimer", "vulture", "prospector", "polaris", "corsair", "hullc"] = "auto"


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


class ManualConfigV2(ManualConfig):
    # Explicit opt-in widget version. Version 1 remains number-only.
    valueType: Literal["number", "text"]
    maxLength: Annotated[int, Field(strict=True, ge=1, le=2000)] = 500

    @model_validator(mode="after")
    def text_units(self):
        if self.valueType == "text" and (self.unit or self.minimum is not None or self.maximum is not None):
            raise ValueError("Texto manual no admite unidades ni límites numéricos")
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
        self._versions = {}

    def register(self, descriptor):
        if descriptor.kind in self._types:
            raise ValueError(f"Widget ya registrado: {descriptor.kind}")
        self._types[descriptor.kind] = descriptor
        self._versions[(descriptor.kind, descriptor.version)] = descriptor

    def register_version(self, descriptor):
        if descriptor.kind not in self._types or (descriptor.kind, descriptor.version) in self._versions:
            raise ValueError("Versión duplicada o tipo no registrado")
        self._versions[(descriptor.kind, descriptor.version)] = descriptor

    def catalogue(self):
        return [{**item.metadata(), "supportedVersions": sorted(version for kind, version in self._versions if kind == item.kind)}
                for item in self._types.values()]

    def validate(self, definition):
        kind, version = definition["kind"], definition.get("version", 1)
        if kind not in self._types:
            raise DocumentError(f"Tipo de widget no registrado: {definition['kind']}")
        if type(version) is not int or (kind, version) not in self._versions:
            raise DocumentError(f"Versión no soportada para {kind}")
        descriptor = self._versions[(kind, version)]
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
    registry.register_version(WidgetType("manual-data-display", 2, ManualConfigV2, (3, 3, 240, 200), ("read-data", "write-manual"), "manual"))
    registry.register(WidgetType("mining-computer", 1, InstrumentConfig, (3, 6, 240, 360),
                                 ("read-data", "write-manual", "read-telemetry"), "manual"))
    for kind in LOGISTICS:
        registry.register(WidgetType(kind, 1, InstrumentConfig, (3, 6, 240, 360),
                                     ("read-data", "write-manual", "read-market"), "manual"))
    for kind in (*INSTRUMENTS, *FLIGHT_INSTRUMENTS, "telemetry-mission"):
        registry.register(WidgetType(kind, 1, InstrumentConfig, (3, 4, 240, 280), ("read-telemetry",), "telemetry"))
    registry.register(WidgetType("master-warning", 1, MasterWarningConfig, (3, 5, 240, 300), ("read-telemetry",), "telemetry"))
    return registry


def validate_value(kind, config, value):
    if kind in LOGISTICS:
        return validate_sheet(kind, value)
    if kind == "mining-computer":
        return validate_run(value)
    if kind == "operations-checklist":
        ids = {step["id"] for step in config["steps"]}
        if not isinstance(value, dict) or set(value) != ids or any(type(v) is not bool for v in value.values()):
            raise DocumentError("Checklist: envía exactamente los IDs de pasos configurados con valores booleanos.")
        return dict(value)
    if kind != "manual-data-display":
        raise DocumentError("Este widget no admite datos operacionales editables.")
    if config.get("valueType") == "text":
        if not isinstance(value, str) or len(value) > config["maxLength"] or any(ord(c) < 32 and c not in "\n\r\t" for c in value):
            raise DocumentError(f"Texto manual: máximo {config['maxLength']} caracteres, sin controles binarios.")
        return value  # Text only, never HTML, formulas or executable commands.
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
