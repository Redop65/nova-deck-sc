"""Generic operator-confirmed salvage procedures; no keys or ship capacities."""
from app.mfd.models import LAYOUTS

TEMPLATE = {"id": "reclaimer", "version": 1, "name": "Reclaimer // Ship Operations",
            "description": "Tres pantallas manuales: Bridge, Salvage y Cargo. Sin telemetría, inventario automático ni acciones al navegar."}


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


def reclaimer_screens(profile_id, action_ids, occupied):
    def unique(base):
        value, counter = base, 2
        while value in occupied:
            value, counter = f"{base}-{counter}", counter + 1
        occupied.add(value)
        return value

    bridge = [checklist("preflight", "Preflight // MANUAL", [
        ("crew", "Confirmar roles y comunicación de la tripulación"),
        ("controls", "Revisar controles DECK y asignaciones del juego"),
        ("route", "Revisar ruta y punto de retorno manualmente"),
        ("readiness", "Confirmar preparación observada de la nave")]),
        manual("operation", "Nombre / referencia de operación", text=True),
        manual("bridge-notes", "Observaciones de puente", text=True)]
    if action_ids:
        bridge.insert(0, {"id": "bridge-controls", "kind": "action-group", "version": 1,
                          "config": {"title": "Controles DECK", "description": "Acciones elegidas del perfil; no confirman estados de nave.",
                                     "actions": [{"profile_id": profile_id, "button_id": id} for id in action_ids]},
                          "visual": {"accent": "cyan", "presentation": "standard"}})
    salvage = [checklist("salvage-prepare", "Preparación de salvage", [
        ("site", "Revisar el área y el objetivo manualmente"), ("roles", "Confirmar roles de recuperación y carga"),
        ("storage", "Revisar espacio disponible observándolo en el juego"), ("systems", "Confirmar preparación de sistemas manualmente")]),
        checklist("salvage-operation", "Operación de recuperación", [
        ("target", "Confirmar objetivo de la operación"), ("monitor", "Observar la recuperación en el juego"),
        ("record", "Registrar cantidades por material manualmente"), ("handoff", "Coordinar organización de contenedores")]),
        manual("salvage-rmc", "RMC recuperado // MANUAL"),
        manual("salvage-cm", "Construction Materials recuperados // MANUAL"),
        manual("salvage-notes", "Observaciones de salvage", text=True)]
    cargo = [manual("cargo-material", "Tipo / identificación de material", text=True),
        manual("cargo-scu", "Carga declarada // MANUAL"),
        manual("cargo-containers", "Contenedores declarados // MANUAL", unit="contenedores", precision=0),
        checklist("cargo-organize", "Organización de carga", [
        ("identify", "Identificar material y contenedores manualmente"), ("arrange", "Revisar organización observada en el juego"),
        ("count", "Registrar SCU y cantidad de contenedores"), ("verify", "Comparar registros con lo observado; no se valida automáticamente")]),
        checklist("cargo-unload", "Descarga y cierre", [
        ("destination", "Confirmar destino y coordinación de descarga"), ("unload", "Confirmar descarga observada en el juego"),
        ("reconcile", "Actualizar registros manuales"), ("close", "Registrar observaciones de cierre")]),
        manual("cargo-notes", "Observaciones de carga / cierre", text=True)]
    screens = []
    for key, name, widgets, accent in [("bridge", "Overview / Bridge", bridge, "cyan"),
                                      ("salvage", "Salvage Operations", salvage, "amber"),
                                      ("cargo", "Cargo Management", cargo, "amber")]:
        layouts = {}
        for variant in LAYOUTS:
            columns = 4 if variant == "phone-portrait" else 8 if variant == "tablet-portrait" else 12
            items, x, y, row_height = [], 0, 0, 0
            for widget in widgets:
                if x + 4 > columns: x, y, row_height = 0, y + row_height, 0
                height = 7 if widget["kind"] == "operations-checklist" else 6 if widget["kind"] == "action-group" or widget["version"] == 2 else 5
                items.append({"widgetId": widget["id"], "x": x, "y": y, "width": 4, "height": height})
                x += 4; row_height = max(row_height, height)
            layouts[variant] = {"columns": columns, "rows": max(1, y + row_height), "items": items}
        screens.append({"id": unique(f"reclaimer-{key}"), "name": name,
                        "description": "Plantilla Reclaimer · Perfil seleccionado por el usuario · Registros manuales independientes. Navega con SCREEN a Bridge, Salvage y Cargo; no representa estados reales.",
                        "widgets": widgets, "layouts": layouts,
                        "visual": {"accent": accent, "grid": True, "density": "comfortable"}})
    return screens
