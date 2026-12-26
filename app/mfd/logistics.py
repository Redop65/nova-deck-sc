"""Manual, independent worksheets. Never persist market responses or computed totals."""
from pydantic import Field, model_validator

from app.mfd.mining import Amount, Inputs
from app.mfd.models import DocumentError


class Worksheet(Inputs):
    capacity: Amount | None
    costs: Amount | None
    minutes: int | None = Field(strict=True, ge=1, le=525600)


class Salvage(Worksheet):
    site: str = Field(max_length=100)
    crew: int = Field(strict=True, ge=1, le=100)
    rmc: Amount
    cm: Amount
    pending: Amount
    rmcPrice: Amount | None
    cmPrice: Amount | None


class Item(Inputs):
    name: str = Field(min_length=1, max_length=100)
    scu: Amount
    buy: Amount | None
    sell: Amount | None


class Cargo(Worksheet):
    budget: Amount | None
    items: list[Item] = Field(max_length=24)

    @model_validator(mode="after")
    def unique(self):
        if len({i.name.lower() for i in self.items}) != len(self.items):
            raise ValueError("Mercancía repetida")
        return self


class Leg(Item):
    origin: str = Field(min_length=1, max_length=100)
    destination: str = Field(min_length=1, max_length=100)
    cost: Amount
    minutes: int = Field(strict=True, ge=1, le=525600)
    done: bool = Field(strict=True)

    @model_validator(mode="after")
    def distinct(self):
        if self.origin.lower() == self.destination.lower():
            raise ValueError("Origen y destino coinciden")
        return self


class Route(Inputs):
    capacity: Amount | None
    budget: Amount | None
    legs: list[Leg] = Field(max_length=24)


LOGISTICS = {"salvage-computer": Salvage, "cargo-computer": Cargo, "route-planner": Route}


def validate_sheet(kind, value):
    try:
        return LOGISTICS[kind].model_validate(value).model_dump(mode="json")
    except (ValueError, TypeError, OverflowError) as exc:
        raise DocumentError("Registro inválido: revisa nombres, cantidades, minutos y escalas.") from exc
