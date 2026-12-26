"""Manual inputs only. Prices, yields and deposits are not game telemetry."""
from decimal import Decimal
from typing import Annotated

from pydantic import Field, field_validator, model_validator

from app.mfd.models import StrictModel, DocumentError


Amount = Annotated[float, Field(strict=True, ge=0, le=1_000_000_000, allow_inf_nan=False)]
Percent = Annotated[float, Field(strict=True, ge=0, le=100, allow_inf_nan=False)]


class Inputs(StrictModel):
    @field_validator("*", mode="before")
    @classmethod
    def check_input(cls, value):
        if isinstance(value, str):
            if not value.isprintable() and value:
                raise ValueError("Texto con caracteres de control")
            return value.strip()
        if isinstance(value, float) and Decimal(str(value)).as_tuple().exponent < -3:
            raise ValueError("Se admiten hasta tres decimales")
        return value


class Mineral(Inputs):
    name: str = Field(min_length=1, max_length=48)
    share: Percent | None
    scu: Amount | None
    recovery: Percent | None
    price: Amount | None


class MiningRun(Inputs):
    site: str = Field(max_length=100)
    mass: Amount | None
    capacity: Amount | None
    inerts: Amount | None
    cost: Amount | None
    ores: list[Mineral] = Field(max_length=12)

    @model_validator(mode="after")
    def totals(self):
        if self.capacity == 0:
            raise ValueError("La capacidad debe ser positiva")
        if len({ore.name.lower() for ore in self.ores}) != len(self.ores):
            raise ValueError("Combina las filas del mismo mineral")
        if sum(Decimal(str(ore.share or 0)) for ore in self.ores) > 100:
            raise ValueError("La composición supera el 100 %")
        return self


class RefineryOrder(Inputs):
    station: str = Field(min_length=1, max_length=80)
    started: int = Field(strict=True, ge=1, le=253402300799999)
    minutes: int = Field(strict=True, ge=1, le=525600)
    fee: Amount
    collected: bool = Field(strict=True)


class Expedition(Inputs):
    lot: MiningRun
    logged: int = Field(strict=True, ge=1, le=253402300799999)
    minutes: int = Field(strict=True, ge=1, le=525600)
    orders: list[RefineryOrder] = Field(max_length=12)
    sale: Amount | None

    @model_validator(mode="after")
    def complete(self):
        if not self.lot.site or self.lot.cost is None:
            raise ValueError("Faltan zona o costes de expedición")
        if self.sale is not None and any(not order.collected for order in self.orders):
            raise ValueError("Hay órdenes pendientes de recoger")
        return self


class Quote(Inputs):
    name: str = Field(min_length=1, max_length=48)
    price: Amount
    uexId: int | None = Field(default=None, strict=True, ge=1, le=1_000_000_000)
    fetchedAt: int | None = Field(default=None, strict=True, ge=1, le=253402300799)

    @model_validator(mode="after")
    def provenance(self):
        if (self.uexId is None) != (self.fetchedAt is None):
            raise ValueError("Referencia UEX incompleta")
        return self


class RefiningMethod(Inputs):
    name: str = Field(min_length=1, max_length=48)
    recovery: Percent
    fee: Amount
    minutes: int = Field(strict=True, ge=1, le=525600)


class Intelligence(Inputs):
    catalog: list[Quote] = Field(max_length=100)
    methods: list[RefiningMethod] = Field(max_length=12)

    @model_validator(mode="after")
    def distinct_names(self):
        for entries in (self.catalog, self.methods):
            if len({item.name.lower() for item in entries}) != len(entries):
                raise ValueError("Nombre repetido en catálogo o métodos")
        return self


class MiningLog(MiningRun):
    expeditions: list[Expedition] = Field(default_factory=list, max_length=100)
    intelligence: Intelligence = Field(default_factory=lambda: Intelligence(catalog=[], methods=[]))


def validate_run(value):
    try:
        return MiningLog.model_validate(value).model_dump(mode="json", exclude_unset=True)
    except (ValueError, OverflowError, TypeError) as exc:
        raise DocumentError("Registro minero inválido. Revisa nombres únicos, composición ≤ 100 %, "
                            "capacidad positiva, importes no negativos de hasta tres decimales, "
                            "duraciones, órdenes pendientes, catálogo y métodos.") from exc
