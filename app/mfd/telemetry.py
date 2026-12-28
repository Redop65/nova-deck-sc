"""Small, non-persistent projection for the original MFD runtime."""
from datetime import datetime, timezone
from ipaddress import ip_address, ip_network

from fastapi import Request

from app.mfd.cockpits import ship_id
from app.mfd.widgets import INSTRUMENTS
from app.services.flight_computer import FlightReport


_PRIVATE = tuple(map(ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7")))
_STATES = {"STARTING", "CONNECTING", "OFFLINE", "STALE", "LIMIT", "AUTH", "DENIED",
           "SCHEMA", "UNAVAILABLE", "STOPPED", "ERROR", "LIVE"}
_DRIVE = {"OFF", "IDLE", "ALIGNING", "TRAVELING", "COOLDOWN"}
_ANNUNCIATORS = {"NOMINAL", "OFF", "MINOR_FLASHING", "MINOR_ON", "MAJOR_FLASHING", "MAJOR_ON"}
_EMPTY = {"source": "NONE", "status": "UNAVAILABLE", "data": {}}
PANELS = {*INSTRUMENTS, "telemetry-mission"}


def _local(address: str, lan: bool) -> bool:
    ip = ip_address(address)
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_loopback or (lan and any(ip in block for block in _PRIVATE))


def available(request: Request) -> bool:
    """Never authorize by Host alone. The panel has no device login."""
    state = request.app.state
    if not state.telemetry.enabled or not request.client:
        return False
    try:
        if not _local(request.client.host, state.telemetry_lan):
            return False
        host = request.url.hostname
        if host != "localhost" and not _local(host, state.telemetry_lan):
            return False
        if request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
            return False
        origin = request.headers.get("origin")
        return origin is None or origin == f"{request.url.scheme}://{request.url.netloc}"
    except ValueError:
        return False


def loopback(request: Request) -> bool:
    # available() has already validated the peer. Location stays on the PC.
    return _local(request.client.host, False)


_PERCENT = {"health", "shields", "h2", "qt", "boost", "progress", "spool", "calibration",
            "oxygen", "hunger", "thirst", "loss", "face"}
_LIMITS = {
    "radar": (0, 10_000_000), "heading": (0, 360), "speed": (0, 1e9), "vs": (-1e9, 1e9),
    "alt": (-1e15, 1e15), "distance": (0, 1e15), "g": (-1e6, 1e6), "gmax": (-1e6, 1e6),
    "gravity": (-1e6, 1e6), "temp": (-273.2, 1e6), "ambient": (-273.2, 1e6),
    "total": (0, 1e15),
}


def _number(value, key):
    # Also protect the MFD boundary when the optional reader is an older version.
    low, high = (0, 100) if key in _PERCENT else _LIMITS.get(key, (0, 1e9))
    if type(value) in (int, float) and low <= value <= high:
        return value
    return None


def _flag(value):
    return value if isinstance(value, bool) else None


def _choice(value, allowed):
    return value if isinstance(value, str) and value in allowed else None


def _text(value):
    return value[:88] if isinstance(value, str) and value.isprintable() else None


def _numbers(data, keys):
    return {key: _number(data.get(key), key) for key in keys}


def _section(data, key):
    section = data.get(key)
    return section if isinstance(section, dict) else {}


def _instrument(kind, data, view, local):
    # Explicit per-instrument lists. No profile matches, identifiers, ship names,
    # secrets, raw frames or user-selected field paths.
    if kind == "telemetry-flight":
        values = _numbers(data, ("speed", "heading", "vs", "alt", "radar", "g", "gmax", "boost"))
        for key in ("gear", "vtol"):
            values[key] = _choice(data.get(key), {"RETRACTED", "DEPLOYING", "DEPLOYED", "RETRACTING"})
        values["lights"] = _flag(data.get("lights"))
    elif kind == "telemetry-ship":
        values = _numbers(data, ("health", "shields", "h2", "qt"))
        values["hit"] = _choice(_section(data, "alerts").get("hit"), _ANNUNCIATORS)
        faces = data.get("faces")
        if isinstance(faces, list) and len(faces) in (1, 2, 4):
            values["faces"] = [_number(face, "face") for face in faces]
        values["doors"] = _choice(data.get("doors"), {"OPENED", "CLOSED"})
        values["locks"] = _choice(data.get("locks"), {"UNLOCKED", "LOCKED"})
        values["master"] = _choice(data.get("master"), {"NAVIGATION", "SCM", "STEALTH"})
    elif kind == "telemetry-engineering":
        power = _section(data, "power")
        alerts = _section(data, "alerts")
        values = {
            "power": {k: _flag(power.get(k)) for k in ("powerplants", "engines", "weapons", "coolers",
                      "life_support", "gravity_generators", "sensors", "shield_generators", "shield_emitters")},
            "alerts": {k: _choice(alerts.get(k), _ANNUNCIATORS) for k in
                       ("pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr", "prox", "hit", "misl")},
        }
    elif kind == "telemetry-quantum":
        values = _numbers(data, ("eta", "distance", "progress", "spool", "calibration", "qt"))
        values["drive"] = _choice(data.get("drive"), _DRIVE)
        values["qdrv"] = _choice(_section(data, "alerts").get("qdrv"), _ANNUNCIATORS)
        if values["drive"] != "TRAVELING":
            values["eta"] = values["distance"] = values["progress"] = None
        elif values["distance"] is None:
            values["progress"] = None
        if local:
            values["destination"] = (_text(data.get("destination"))
                                     if values["drive"] in {"ALIGNING", "TRAVELING"} else None)
    elif kind == "telemetry-pilot":
        values = _numbers(data, ("pulse", "temp", "pressure", "gravity", "ambient"))
        values["vitals"] = _numbers(_section(data, "vitals"), ("health", "oxygen", "hunger", "thirst"))
        values["motion"] = _choice(data.get("motion"), {"ON_FOOT", "EVA", "SEATED"})
        values["air"] = _flag(data.get("air"))
        values["safe"] = _flag(data.get("safe"))
        if local:
            values.update(law=_text(data.get("law")), crime=_number(data.get("crime"), "crime"))
    elif kind == "telemetry-diagnostics":
        values = _numbers(data, ("fps", "server", "ping", "loss", "cpu", "gpu", "render", "vram", "budget"))
        values.update(_numbers(view, ("age", "hz", "total", "count")))
    else:
        return {}
    if local and kind in ("telemetry-quantum", "telemetry-pilot"):
        place = data.get("place")
        if isinstance(place, list):
            values["place"] = [name for part in place[:8] if (name := _text(part))]
    return values


def summary(service, instruments=(), *, local=False, flight=False, mining=False, index=None,
            mission_text=False) -> dict:
    """Allow only fields actually displayed. Never forward a frame or SDK error."""
    try:
        view = service.snapshot(flight=True) if flight else service.snapshot()
        source, status = view["source"], view["status"]
        if source not in {"DEMO", "SC"} or status not in _STATES:
            return _EMPTY
        result = {"source": source, "status": status, "data": {}}
        if status != "LIVE":
            return result
        age = _number(view["age"], "age")
        if age is None or not 0 <= age < 3000:
            return {**result, "status": "STALE"}
        received = datetime.fromisoformat(view["receivedAt"])
        if received.tzinfo is None:
            return _EMPTY
        data = view["data"]
        if (mining and data.get("game") == "IN_GAME" and data.get("menu") is False
                and data.get("motion") == "SEATED"):
            mode = _choice(data.get("mode"), {"MINING", "SCANNING", "FLIGHT", "INACTIVE", "COMBAT",
                                              "TURRET", "MISSILE", "QUANTUM_NAVIGATION", "REFUEL", "SALVAGE"})
            if mode:
                result["mining"] = {"operatorMode": mode}
        model = ship_id(data.get("ship"))
        identity = getattr(service, "vehicle_identity", None)
        if index and identity:
            model = index.detect(identity, data.get("ship"))
        if model and data.get("motion") not in ("ON_FOOT", "EVA"):
            result["shipId"] = model
        values = _numbers(data, ("speed", "shields", "pulse", "fps"))
        values["engines"] = _flag(_section(data, "power").get("engines"))
        values["drive"] = _choice(data.get("drive"), _DRIVE)
        report = view.get("flight")
        if flight and isinstance(report, FlightReport):
            result["flight"] = {
                "measured": report.measured, "calculated": report.calculated,
                "estimated": report.estimated, "clock": report.clock,
                "samples": report.samples, "spanMs": report.span_ms,
            }
        if instruments:
            result["instruments"] = {kind: _instrument(kind, data, view, local)
                                     for kind in dict.fromkeys(instruments) if kind in INSTRUMENTS}
            if "telemetry-mission" in instruments:
                mission = service.mission_view(text=local or mission_text or source == "DEMO")
                if not mission.get("restricted", True):
                    mission["quantum"] = _numbers(data, ("qt", "eta", "distance"))
                    mission["quantum"]["traveling"] = data.get("drive") == "TRAVELING"
                if local and service.collector:
                    mission["location"] = [name for _, name in service.collector.location if name]
                result["instruments"]["telemetry-mission"] = mission
        return {**result, "age": age, "receivedAt": received.astimezone(timezone.utc).isoformat(), "data": values}
    except Exception:
        # Isolate reader failures from manual widgets and from the request log.
        return _EMPTY
