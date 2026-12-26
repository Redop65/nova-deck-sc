"""Declarative building blocks for native ship templates. No data or execution."""
from app.mfd.models import LAYOUTS
from app.mfd.widgets import INSTRUMENTS


def checklist(id, title, steps):
    return {"id": id, "kind": "operations-checklist", "version": 1,
            "config": {"title": title, "description": "Confirmaciones del operador; marcar no ejecuta comandos.",
                       "steps": [{"id": key, "label": label} for key, label in steps]},
            "visual": {"accent": "cyan", "presentation": "compact"}}


def manual(id, label, *, text=False, unit="SCU", precision=2):
    config = {"label": label, "description": "Registro manual independiente de esta pantalla; no es inventario real ni telemetría.",
              "unit": "" if text else unit, "precision": 2 if text else precision,
              "minimum": None if text else 0, "maximum": None}
    if text: config.update(valueType="text", maxLength=1000)
    return {"id": id, "kind": "manual-data-display", "version": 2 if text else 1, "config": config,
            "visual": {"accent": "amber", "presentation": "standard"}}


def controls(id, profile_id, action_ids):
    return {"id": id, "kind": "action-group", "version": 1,
            "config": {"title": "Controles DECK", "description": "Acciones elegidas del perfil; no confirman estados de nave.",
                       "actions": [{"profile_id": profile_id, "button_id": key} for key in action_ids]},
            "visual": {"accent": "cyan", "presentation": "standard"}}


def instrument(key, accent="cyan"):
    kind = f"telemetry-{key}"
    title, _, description = INSTRUMENTS[kind]
    return {"id": key, "kind": kind, "version": 1,
            "config": {"title": title, "description": description},
            "visual": {"accent": accent, "presentation": "standard"}}


def cockpit_layouts(widgets):
    """One, two or three cards per row, distributing leftover space evenly."""
    layouts = {}
    for variant in LAYOUTS:
        across = {"phone-portrait": 1, "phone-landscape": 2, "tablet-portrait": 2}.get(variant, 3)
        columns = across * 4
        items, y = [], 0
        start = 0
        while start < len(widgets):
            # A multi-mineral worksheet gets a full row, including when preceded by controls.
            row = widgets[start:start + across]
            for index, entry in enumerate(row):
                if entry["kind"] in ("mining-computer", "salvage-computer", "cargo-computer", "route-planner"):
                    row = row[:max(1, index)]
                    break
            start += len(row)
            width = columns // len(row)
            height = 7 if any(w["kind"] in INSTRUMENTS or w["kind"] == "operations-checklist" for w in row) else 6
            if row[0]["kind"] in ("mining-computer", "salvage-computer", "cargo-computer", "route-planner"):
                height = 8
            for index, widget in enumerate(row):
                items.append({"widgetId": widget["id"], "x": index * width, "y": y,
                              "width": width, "height": height})
            y += height
        layouts[variant] = {"columns": columns, "rows": y, "items": items}
    return layouts


def cockpit(ship, occupied, operations):
    """Shared bridge and systems, followed by ship-specific manual stations."""
    for key, _, _, _, widgets in operations:
        kind = {"salvage": "salvage-computer", "cargo": "cargo-computer", "route": "route-planner"}.get(key)
        if kind and ship in ("Vulture", "Reclaimer", "Hull C"):
            title = {"salvage": "Salvage Computer", "cargo": "Cargo & Trading", "route": "Trade Route Planner"}[key]
            widgets.insert(0, {"id": kind, "kind": kind, "version": 1, "config": {"title": title},
                               "visual": {"accent": "amber", "presentation": "standard"}})
    stations = [
        ("bridge", "Puente", "cyan", "Maniobra, estado de nave y salto Quantum.",
         [instrument("flight"), instrument("ship"), instrument("quantum")]),
        ("systems", "Sistemas", "cyan", "Sistemas de la nave, piloto y diagnóstico del lector.",
         [instrument("engineering", "amber"), instrument("pilot"), instrument("diagnostics")]),
        *operations,
    ]
    # A collision on any station numbers the whole set, not just that screen.
    def screen_id(key, number):
        return f"{ship.lower().replace(' ', '')}-cockpit-{key}" + (f"-{number}" if number > 1 else "")

    number = 1
    while any(screen_id(key, number) in occupied for key, *_ in stations):
        number += 1
    prefix = ship if number == 1 else f"{ship} {number}"
    return [
        {"id": screen_id(key, number), "name": f"{prefix} // {name}", "description": description,
         "widgets": widgets, "layouts": cockpit_layouts(widgets),
         "visual": {"accent": accent, "grid": True, "density": "comfortable"}}
        for key, name, accent, description, widgets in stations
    ]
