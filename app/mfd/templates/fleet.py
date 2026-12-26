"""Native cockpit catalogue. Each construction returns independent widget trees."""
from app.mfd.templates.components import checklist, cockpit, controls, manual


def _vulture():
    return [
        checklist("recovery", "Ciclo de recuperación", [
            ("target", "Confirmar casco y espacio de maniobra"),
            ("heads", "Revisar cabezales y área de raspado"),
            ("buffer", "Comprobar el depósito antes de continuar"),
        ]),
        manual("target", "Casco / sector de trabajo", text=True),
        manual("rmc", "RMC recuperado"),
        manual("cm", "Construction Materials recuperados"),
        manual("buffer", "Material pendiente de procesar"),
    ], [
        checklist("packing", "Procesado individual", [
            ("safe", "Asegurar la nave antes de dejar el asiento"),
            ("printer", "Comprobar salida del procesador"),
            ("stow", "Estibar cajas y despejar el acceso"),
        ]),
        manual("boxes", "Cajas estibadas", unit="cajas", precision=0),
        manual("cargo", "Carga declarada"),
        manual("destination", "Destino de entrega", text=True),
        manual("notes", "Descarga / siguiente salida", text=True),
    ]


def _prospector():
    return [
        {"id": "mining-run", "kind": "mining-computer", "version": 1,
         "config": {"title": "Mining Computer"}, "visual": {"accent": "amber", "presentation": "standard"}},
        checklist("survey", "Inspección del depósito", [
            ("scan", "Examinar composición y resistencia"),
            ("laser", "Revisar cabezal y módulos"),
            ("fracture", "Confirmar fragmentos aptos para extracción"),
        ]),
        manual("site", "Zona / referencia de roca", text=True),
        manual("ore", "Mineral prioritario", text=True),
        manual("mass", "Masa indicada por el escáner", unit="masa"),
        manual("composition", "Composición observada", text=True),
    ], [
        checklist("delivery", "Retorno y refinado", [
            ("saddlebags", "Revisar bolsas y material extraído"),
            ("route", "Comprobar destino y prioridad de entrega"),
            ("order", "Verificar orden de refinería"),
        ]),
        manual("extracted", "Material extraído"),
        manual("inert", "Material inerte"),
        manual("refinery", "Refinería / proceso", text=True),
        manual("order", "Orden y hora de recogida", text=True),
    ]


def _polaris():
    return [
        checklist("watch", "Guardia de mando", [
            ("crew", "Confirmar puestos de puente e ingeniería"),
            ("comms", "Verificar comunicaciones con escolta y hangar"),
            ("brief", "Revisar misión y punto de reunión"),
        ]),
        manual("mission", "Misión / indicativo", text=True),
        manual("stations", "Asignación de torretas y puestos", text=True),
        manual("torpedoes", "Torpedos declarados", unit="unidades", precision=0),
        manual("handover", "Novedades y relevo de guardia", text=True),
    ], [
        checklist("launch", "Salida de hangar", [
            ("pilot", "Confirmar piloto y canal de enlace"),
            ("clear", "Verificar pasillo de salida despejado"),
            ("departure", "Confirmar salida con el puente"),
        ]),
        manual("craft", "Nave embarcada / piloto", text=True),
        manual("rally", "Punto de recuperación", text=True),
        checklist("return", "Recuperación de nave", [
            ("approach", "Coordinar aproximación con el puente"),
            ("landed", "Confirmar aterrizaje y zona despejada"),
            ("secure", "Revisar cierre del hangar"),
        ]),
        manual("service", "Reabastecimiento y reparaciones", text=True),
    ]


def _corsair():
    return [
        checklist("expedition", "Salida de exploración", [
            ("crew", "Confirmar tripulación y provisiones"),
            ("wings", "Revisar alas y espacio de maniobra"),
            ("return", "Acordar ruta alternativa y regreso"),
        ]),
        manual("sector", "Sector de exploración", text=True),
        manual("waypoint", "Próxima escala", text=True),
        manual("poi", "Puntos de interés", text=True),
        manual("log", "Bitácora de la expedición", text=True),
    ], [
        checklist("landing", "Despliegue en superficie", [
            ("terrain", "Verificar terreno y espacio para la rampa"),
            ("vehicle", "Confirmar desembarco del equipo"),
            ("return", "Revisar vehículo, personal y carga al regresar"),
        ]),
        manual("vehicle", "Vehículo y equipo de tierra", text=True),
        manual("cargo", "Carga a bordo"),
        manual("pickup", "Zona de recogida", text=True),
        manual("supplies", "Suministros pendientes", text=True),
    ]


def _hull_c():
    return [
        checklist("transfer", "Transferencia de carga", [
            ("dock", "Confirmar estación y zona de transferencia"),
            ("spindle", "Verificar espacio y extensión del eje de carga"),
            ("manifest", "Cotejar contenedores con el manifiesto"),
        ]),
        manual("goods", "Mercancía y contrato", text=True),
        manual("loaded", "Carga embarcada"),
        manual("delivered", "Carga entregada"),
        manual("notes", "Incidencias de transferencia", text=True),
    ], [
        checklist("departure", "Salida y llegada", [
            ("fuel", "Revisar combustible y escalas"),
            ("clear", "Confirmar separación de la estación"),
            ("arrival", "Coordinar descarga y atraque"),
        ]),
        manual("origin", "Estación de origen", text=True),
        manual("destination", "Estación de destino", text=True),
        manual("stop", "Escala de combustible", text=True),
        manual("escort", "Escolta y canal de coordinación", text=True),
    ]


def _template(ship, primary, secondary, widgets):
    info = {
        "id": f"{ship.lower().replace(' ', '')}-cockpit", "version": 1, "name": f"{ship} // Cabina",
        "controlsScreen": primary[1],
        "description": f"Puente y Sistemas: seis instrumentos de solo lectura. {primary[1]} y {secondary[1]}: "
                       "listas y registros manuales. No activa la telemetría ni crea perfiles DECK.",
    }

    def build(profile_id, action_ids, occupied):
        first, second = widgets()
        if action_ids:
            first.insert(0, controls(f"{primary[0]}-controls", profile_id, action_ids))
        return cockpit(ship, occupied, [
            (*primary, "amber", "Registro manual. Los controles vinculados no confirman estados.", first),
            (*secondary, "amber", "Registro manual independiente. No se completa con telemetría.", second),
        ])

    return info, build


FLEET = [
    _template("Vulture", ("salvage", "Salvage"), ("cargo", "Bodega"), _vulture),
    _template("Prospector", ("mining", "Minería"), ("refinery", "Refinería"), _prospector),
    _template("Polaris", ("command", "Mando"), ("hangar", "Hangar"), _polaris),
    _template("Corsair", ("exploration", "Exploración"), ("surface", "Superficie"), _corsair),
    _template("Hull C", ("cargo", "Carga"), ("route", "Ruta"), _hull_c),
]
