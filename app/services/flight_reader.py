"""Fixed projection from the optional SDK. Never retain protobuf messages."""
from NOVA_7A.nova7a.link import enum
from app.services.flight_computer import FlightComputer, Sample


_AVAILABILITY = (
    "ifcs_coupled", "ifcs_esp", "ifcs_gravity_compensation", "ifcs_g_safe",
    "ifcs_cruise_mode", "ifcs_speed_limiter", "ifcs_proximity_assist",
    "ifcs_proximity_assist_landing", "ifcs_stability", "ifcs_core",
    "ifcs_wind_compensation", "ifcs_command_behaviour",
)
_FLAGS = (
    "ifcs_spacebreak_enables_boost", "ifcs_g_safe_disabled_by_boost",
    "advanced_hud_enabled_scm", "advanced_hud_enabled_nav", "advanced_hud_labels",
    "course_prediction", "flight_light_amplification",
)


def _settings(flight):
    if not flight.HasField("settings"):
        return None
    settings = flight.settings
    result = {key: getattr(settings, key) for key in _FLAGS}
    for key in _AVAILABILITY:
        field = getattr(settings, key)
        result[key] = {"enabled": field.enabled, "active": field.active} if settings.HasField(key) else None
    return result


def _valid(value, low, high):
    return value if low <= value <= high else None


def _state(message, field, prefix):
    if not message.HasField(field):
        return None
    value = enum(message, field, prefix)
    return None if value in {"UNKNOWN", "UNSPECIFIED"} else value


def read_flight(computer: FlightComputer, frame, data, arrival):
    state = frame.vehicle.state
    flight = state.flight
    actor = frame.actor.state
    if (data.get("game") != "IN_GAME" or data.get("menu")
            or data.get("motion") != "SEATED"
            or not state.HasField("flight") or not flight.HasField("instruments")):
        computer.reset()
        return
    if any(event.type for event in frame.events.events):
        # v1 events cover seat, spawn and character life transitions.
        computer.reset()
    instruments = flight.instruments
    game_time = frame.header.game_time_unix_ms
    clock = "game" if game_time > 0 else "monotonic"
    sample = Sample(
        time_ms=game_time if game_time > 0 else int(arrival * 1000),
        speed=_valid(instruments.speed, 0, 1e9),
        vertical=_valid(instruments.vertical_speed_indicator, -1e9, 1e9),
        radar=_valid(instruments.radar_altitude, 0, 10_000_000),
        heading=_valid(instruments.heading, 0, 360),
        hydrogen=_valid(instruments.hydrogen_fuel, 0, 1),
    )
    boost = instruments.boost if instruments.HasField("boost") else None
    gauge = instruments.g_meter if instruments.HasField("g_meter") else None
    drive = data.get("drive")
    proximity = data.get("alerts", {}).get("prox")
    landed = data.get("landed")
    measured = {
        "speedMps": sample.speed, "verticalMps": sample.vertical,
        "radarM": sample.radar, "headingDeg": sample.heading,
        "altitudeM": _valid(instruments.altitude, -1e15, 1e15) if instruments.HasField("altitude") else None,
        "densityKgM3": _valid(instruments.atmospheric_density, 0, 1e6),
        "gForce": _valid(gauge.current, -1e6, 1e6) if gauge is not None else None,
        "peakG": _valid(gauge.max, -1e6, 1e6) if gauge is not None else None,
        "hydrogenFraction": sample.hydrogen,
        "quantumFraction": _valid(instruments.quantum_fuel, 0, 1) if instruments.HasField("quantum_fuel") else None,
        "boostEngaged": boost.engaged if boost is not None else None,
        "boostCritical": boost.critical if boost is not None else None,
        "boostOutput": _valid(boost.output, 0, 1) if boost is not None else None,
        "boostReserves": _valid(boost.reserves, 0, 1) if boost is not None else None,
        "landed": landed,
        "lights": state.lights_enabled,
        "drive": drive if drive not in {"UNKNOWN", "UNSPECIFIED"} else None,
        "settings": _settings(flight),
        "proximity": proximity if proximity not in {"UNKNOWN", "UNSPECIFIED"} else None,
    }
    for key in ("gear", "vtol", "transformation"):
        measured[key] = _state(flight.state, key, "VEHICLE_COMPONENT_DEPLOYMENT_STATE_")
    # Internal comparison only. No name, class, seat or game identifiers in the report.
    vehicle_seat = hash((state.class_name, state.name, actor.seat_name))
    context = (clock, vehicle_seat, actor.crew_role,
               landed, drive, data.get("master"))
    computer.update(sample, sequence=frame.header.sequence, arrival=arrival,
                    context=context, clock=clock, measured=measured)
