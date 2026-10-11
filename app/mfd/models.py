"""Strict, versioned MFD documents. Widget references reserve space, not code."""
from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.persistence import json_bytes

LAYOUTS = ("phone-portrait", "phone-landscape", "tablet-portrait", "tablet-landscape", "desktop")
Identifier = Annotated[str, Field(min_length=1, max_length=200)]
Name = Annotated[str, Field(min_length=1, max_length=120)]
Count = Annotated[int, Field(strict=True, ge=0, le=1_000_000_000)]


class DocumentError(ValueError):
    pass


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Placement(StrictModel):
    widgetId: Identifier
    x: Annotated[int, Field(strict=True, ge=0, le=120)]
    y: Annotated[int, Field(strict=True, ge=0, le=120)]
    width: Annotated[int, Field(strict=True, ge=1, le=120)]
    height: Annotated[int, Field(strict=True, ge=1, le=120)]


class Layout(StrictModel):
    columns: Annotated[int, Field(strict=True, ge=1, le=120)] = 12
    rows: Annotated[int, Field(strict=True, ge=1, le=120)] = 12
    items: list[Placement] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def geometry(self):
        unique([item.widgetId for item in self.items], "widgetId en layout")
        for item in self.items:
            if item.x + item.width > self.columns or item.y + item.height > self.rows:
                raise ValueError(f"{item.widgetId}: posición fuera de la grilla lógica")
        return self


class WidgetVisual(StrictModel):
    accent: Literal["theme", "cyan", "amber"] = "theme"
    presentation: Literal["standard", "compact", "large"] = "standard"


class WidgetReference(StrictModel):
    id: Identifier
    kind: Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]{0,63}$")]
    # Additive v1 fields. Semantic errors are isolated by WidgetRegistry, not
    # allowed to invalidate neighbouring widgets. JSON never supplies code.
    version: Any = 1
    config: Any = Field(default_factory=dict)
    visual: WidgetVisual = Field(default_factory=WidgetVisual)


class Visual(StrictModel):
    accent: Literal["theme", "cyan", "amber"] = "theme"
    grid: bool = Field(default=True, strict=True)
    density: Literal["comfortable", "compact"] = "comfortable"


class Screen(StrictModel):
    id: Identifier
    name: Name
    description: str = Field(default="", max_length=500)
    widgets: list[WidgetReference] = Field(default_factory=list, max_length=100)
    layouts: dict[str, Layout] = Field(default_factory=dict, max_length=5)
    visual: Visual = Field(default_factory=Visual)

    @model_validator(mode="after")
    def references(self):
        unique([widget.id for widget in self.widgets], "widget en pantalla")
        if not set(self.layouts) <= set(LAYOUTS):
            raise ValueError("Variante de layout no soportada")
        ids = {widget.id for widget in self.widgets}
        for layout in self.layouts.values():
            if any(item.widgetId not in ids for item in layout.items):
                raise ValueError("El layout referencia un widget no declarado")
        return self


class Profile(StrictModel):
    id: Identifier
    screens: list[Screen] = Field(default_factory=list, max_length=100)
    initialScreenId: Identifier | None = None

    @model_validator(mode="after")
    def screens_unique(self):
        unique([screen.id for screen in self.screens], "pantalla en perfil")
        if self.initialScreenId is not None and self.initialScreenId not in {screen.id for screen in self.screens}:
            raise ValueError("La pantalla inicial no existe en este perfil")
        return self


class MfdConfig(StrictModel):
    schemaVersion: Literal[1]
    revision: Count
    profiles: list[Profile] = Field(default_factory=list, max_length=100)

    @field_validator("schemaVersion", mode="before")
    @classmethod
    def version(cls, value):
        if type(value) is not int or value != 1:
            raise ValueError("schemaVersion debe ser el entero 1")
        return value

    @model_validator(mode="after")
    def profiles_unique(self):
        unique([profile.id for profile in self.profiles], "perfil")
        return self


class Datum(StrictModel):
    id: Identifier
    profileId: Identifier
    screenId: Identifier | None = None
    widgetId: Identifier | None = None
    kind: Literal["value", "checklist"] = "value"
    source: Literal["manual", "calculated", "observed", "simulated", "unavailable"]
    value: Any
    units: str | None = Field(default=None, max_length=80)
    updatedAt: str
    provenance: str = Field(default="", max_length=500)

    @field_validator("updatedAt")
    @classmethod
    def timestamp(cls, value):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                raise ValueError("sin zona horaria")
        except ValueError as exc:
            raise ValueError("updatedAt necesita fecha ISO 8601 con zona horaria") from exc
        return value

    @model_validator(mode="after")
    def honest_value(self):
        if self.source == "unavailable" and self.value is not None:
            raise ValueError("Un dato no disponible debe tener value: null")
        if self.kind == "checklist" and self.source != "unavailable":
            if not isinstance(self.value, dict) or any(type(v) is not bool for v in self.value.values()):
                raise ValueError("El progreso checklist debe ser un objeto de booleanos")
        if self.widgetId and not self.screenId:
            raise ValueError("widgetId requiere screenId")
        return self


class ArchivedDatum(StrictModel):
    id: Identifier
    record: Datum
    screen: Screen | None = None
    createdAt: str
    reason: str = Field(min_length=1, max_length=500)

    @field_validator("createdAt")
    @classmethod
    def timestamp(cls, value):
        return Datum.timestamp(value)


class MfdData(StrictModel):
    schemaVersion: Literal[1]
    revision: Count
    records: list[Datum] = Field(default_factory=list, max_length=1000)
    # Historical records intentionally may reference deleted screens/widgets.
    # They remain JSON-only and are never loaded as live operational data.
    archives: list[ArchivedDatum] = Field(default_factory=list, max_length=1000)

    @field_validator("schemaVersion", mode="before")
    @classmethod
    def version(cls, value):
        return MfdConfig.version(value)

    @model_validator(mode="after")
    def record_ids(self):
        unique([record.id for record in self.records], "dato operacional")
        unique([archive.id for archive in self.archives], "archivo operacional")
        return self


def unique(ids, description):
    if any(not item.strip() for item in ids) or len(ids) != len(set(ids)):
        raise ValueError(f"Identificador vacío o duplicado: {description}")


def validate_document(kind, payload, profile_ids, config=None):
    try:
        # Reject NaN/infinity/non-JSON values before any persistence. Max encoded
        # size applies equally to direct service calls and imported backups.
        if len(json_bytes(payload)) > 2 * 1024 * 1024:
            raise ValueError("El documento supera 2 MB")
        model = (MfdConfig if kind == "mfd" else MfdData).model_validate(payload)
        ids = set(profile_ids)
        if kind == "mfd":
            if any(profile.id not in ids for profile in model.profiles):
                raise ValueError("Un perfil MFD no existe en DECK; usa el mismo id")
        else:
            screens = {p["id"]: {s["id"]: {w["id"] for w in s["widgets"]} for s in p["screens"]} for p in (config or {}).get("profiles", [])}
            for record in model.records:
                if record.profileId not in ids:
                    raise ValueError("El dato referencia un perfil inexistente en DECK")
                if record.screenId and record.screenId not in screens.get(record.profileId, {}):
                    raise ValueError("El dato referencia una pantalla inexistente en su perfil")
                if record.widgetId and record.widgetId not in screens[record.profileId][record.screenId]:
                    raise ValueError("El dato referencia un widget no declarado")
        result = model.model_dump(mode="json")
        if len(json_bytes(result)) > 2 * 1024 * 1024:
            raise ValueError("El documento normalizado supera 2 MB")
        return result
    except (ValueError, TypeError, OverflowError, RecursionError) as exc:
        raise DocumentError(f"{kind}.json inválido: {exc}") from exc
