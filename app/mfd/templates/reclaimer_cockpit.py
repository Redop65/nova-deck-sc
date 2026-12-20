"""Reclaimer watch stations, using only the native MFD widget vocabulary."""
from app.mfd.templates.components import checklist, cockpit, controls, manual

TEMPLATE = {
    "id": "reclaimer-cockpit", "version": 1, "name": "Reclaimer // Cabina",
    "description": "Puente y Sistemas: seis instrumentos de solo lectura. Salvage y Bodega: listas y registros manuales. No activa la telemetría ni crea perfiles DECK.",
    "controlsScreen": "Salvage",
}


def cockpit_screens(profile_id, action_ids, occupied):
    salvage = [
        checklist("crew", "Preparación de la Reclaimer", [
            ("roles", "Asignar piloto, operadores, garra y bodega"),
            ("target", "Confirmar objetivo y zona de trabajo"),
            ("space", "Comprobar tolvas y espacio para cajas"),
        ]),
        checklist("recovery", "Recuperación por objetivo", [
            ("hull", "Confirmar fin del raspado del casco"),
            ("clear", "Verificar zona libre antes de usar la garra"),
            ("fracture", "Confirmar fractura y desintegración"),
            ("handoff", "Coordinar salida de cajas con bodega"),
        ]),
        manual("target", "Objetivo y turno", text=True),
        manual("rmc", "RMC recuperado // MANUAL"),
        manual("cm", "Construction Materials // MANUAL"),
    ]
    if action_ids:
        salvage.insert(0, controls("salvage-controls", profile_id, action_ids))
    cargo = [
        checklist("packing", "Procesado y estiba", [
            ("material", "Confirmar material y formato de caja"),
            ("output", "Comprobar salida del procesador"),
            ("secure", "Verificar estiba y acceso a la bodega"),
        ]),
        manual("containers", "Cajas estibadas // MANUAL", unit="cajas", precision=0),
        manual("loaded", "Volumen a bordo // MANUAL"),
        checklist("unload", "Descarga y cierre", [
            ("arrival", "Confirmar destino y equipo de descarga"),
            ("unload", "Comprobar cajas descargadas y remanentes"),
            ("compare", "Contrastar el recuento con lo observado"),
        ]),
        manual("destination", "Destino / punto de entrega", text=True),
        manual("handover", "Incidencias y relevo de turno", text=True),
    ]
    return cockpit("Reclaimer", occupied, [
        ("salvage", "Salvage", "amber", "Recuperación manual por objetivo. Los controles elegidos no confirman estados.", salvage),
        ("cargo", "Bodega", "amber", "Registro manual de carga. No se calcula desde Salvage ni se lee el inventario.", cargo),
    ])
