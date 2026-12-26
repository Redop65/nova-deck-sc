"""Recognize supported models and existing native cockpit screens without renaming anything."""
import re
from functools import lru_cache


_MAKERS = {
    "reclaimer": ("aegs", "aegis", "aegis dynamics"),
    "vulture": ("drak", "drake", "drake interplanetary"),
    "prospector": ("misc",),
    "polaris": ("rsi", "roberts space industries"),
    "corsair": ("drak", "drake", "drake interplanetary"),
    "hullc": ("misc",),
}
_ALIASES = {
    f"{maker} {name}{edition}".strip(): model
    for model, makers in _MAKERS.items()
    for name in (("hull c", "hullc") if model == "hullc" else (model,))
    for maker in ("", *makers)
    for edition in ("", " wikelo", " wikelo special")
}


def ship_id(value):
    """Exact aliases only: never send a player's custom ship name to the panel."""
    if not isinstance(value, str) or len(value) > 100 or not value.isascii() or not value.isprintable():
        return None
    return _ALIASES.get(re.sub(r"[ _-]+", " ", value.strip().lower()))


@lru_cache(maxsize=None)
def _station_ids(ship):
    from app.mfd.templates.service import TEMPLATES

    _, build = TEMPLATES[f"{ship}-cockpit"]
    return tuple(s["id"] for s in build("default", [], set()))


def installed_cockpits(profiles, models=()):
    """Use stable IDs from the factories, never display names or DECK profile guesses."""
    result = []
    for ship in (*_MAKERS, *models):
        stations = (_station_ids(ship) if ship in _MAKERS else
                    tuple(f"{ship}-cockpit-{key}" for key in ("bridge", "systems", "ops")))
        bridge = re.compile(re.escape(stations[0]) + r"(-(?:[2-9]|[1-9][0-9]+))?")
        for profile in profiles:
            ids = {s["id"] for s in profile["screens"]}
            for screen in profile["screens"]:
                match = bridge.fullmatch(screen["id"])
                if not match:
                    continue
                suffix = match[1] or ""
                members = [sid + suffix for sid in stations if sid + suffix in ids]
                result.append({"shipId": ship, "profileId": profile["id"],
                               "bridgeId": screen["id"], "screenIds": members})
    return result


def factory_cockpits(profile_id, screens):
    """Read-only catalogue. Never append generated definitions to stored profiles."""
    from app.mfd.templates.service import TEMPLATES

    occupied = {s["id"] for s in screens}
    for key, (info, build) in TEMPLATES.items():
        if not key.endswith("-cockpit"):
            continue
        stations = build(profile_id, [], set())
        for station in stations:
            sid = "factory-" + station["id"]
            while sid in occupied:
                sid = "f-" + sid
            station["id"] = sid
        yield {"shipId": key.removesuffix("-cockpit"), "profileId": profile_id,
               "name": info["name"].split(" //")[0], "factory": True,
               "bridgeId": stations[0]["id"], "screenIds": [s["id"] for s in stations]}, stations
