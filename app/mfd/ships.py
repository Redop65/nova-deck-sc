"""Per-server ship index. Only public catalogue data is cached or sent to MFD."""
import re
import time
from threading import Lock

from app.market.uex import CachedFeed, download
from app.mfd.cockpits import ship_id
from app.mfd.templates.components import cockpit, controls, instrument, manual

URL = "https://api.uexcorp.uk/2.0/vehicles"
ROLES = {
    "mining": "Minería", "salvage": "Salvage", "medical": "Médica",
    "exploration": "Exploración", "cargo": "Carga", "capital": "Mando",
    "transport": "Transporte", "fighter": "Combate", "general": "Universal",
}
BASE = {
    13: ("Origin 890 Jump", "capital"), 25: ("RSI Aurora Mk I MR", "fighter"),
    35: ("Crusader C2 Hercules Starlifter", "cargo"), 39: ("Anvil Carrack", "exploration"),
    52: ("Drake Cutlass Black", "fighter"), 55: ("Drake Cutlass Red", "medical"),
    79: ("Anvil F8C Lightning", "fighter"), 103: ("MISC Hull B", "cargo"),
    122: ("Argo MOLE", "mining"), 179: ("Crusader C1 Spirit", "cargo"),
}
CODES = {"anvil": "anvl", "aegis": "aegs", "drake": "drak", "crusader": "crus",
         "origin": "orig", "consolidated": "cnou", "mirai": "mrai", "esperia": "espr",
         "gatac": "gatc", "tumbril": "tmbl", "banu": "banu"}
EXTRA = {25: ("RSI_Aurora_MR",), 35: ("CRUS_Starlifter_C2",),
         79: ("ANVL_Lightning_F8C", "ANVL_F8C"), 179: ("CRUS_Spirit_C1",)}


def normalize(payload):
    if not isinstance(payload, dict) or payload.get("status") != "ok":
        raise ValueError("Catálogo no disponible")
    rows = payload.get("data")
    if not isinstance(rows, list) or not 1 <= len(rows) <= 3000:
        raise ValueError("Catálogo inválido")
    ships = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Registro inválido")
        if row.get("is_spaceship") != 1 or any(row.get("is_" + k) != 0 for k in ("addon", "concept", "ground_vehicle")):
            continue
        uid = row.get("id")
        name, short, slug = (row.get(k) for k in ("name_full", "name", "slug"))
        if (type(uid) is not int or not 0 < uid <= 10**9 or uid in ships or
                not all(isinstance(s, str) and s.strip() and s.isprintable() and len(s) <= 90
                        and not any(ch in s for ch in "<>/") for s in (name, short, slug))):
            raise ValueError("Identificador o nombre inválido")
        role = next((role for flag, role in (
            ("mining", "mining"), ("salvage", "salvage"), ("medical", "medical"),
            ("exploration", "exploration"), ("cargo", "cargo"), ("carrier", "capital"),
            ("hangar", "capital"), ("passenger", "transport"), ("military", "fighter"),
            ("bomber", "fighter")) if row.get("is_" + flag) == 1), "general")
        ships[uid] = (name.strip(), short.strip(), slug, role)
    if len(ships) < 100:
        raise ValueError("Catálogo incompleto")
    return ships


def token(value):
    if not isinstance(value, str) or not value.isascii() or not value.isprintable() or len(value) > 100:
        return ""
    return re.sub(r"[ _-]+", "", value.lower())


class Index:
    def __init__(self, rows, source="local"):
        self.source = source
        self.models = {"universal": ("Universal", "general")}
        self.aliases = {}
        for uid, (name, short, slug, role) in sorted(rows.items(), key=lambda item: item[1][0]):
            known = ship_id(name) or ship_id(short)
            code = known or f"uex{uid}"
            if not known:
                self.models[code] = (name, role)
            maker = name.split()[0].lower()
            extra = EXTRA.get(uid, ()) if uid in BASE and BASE[uid][0] == name else ()
            for alias in (name, short, slug, CODES.get(maker, maker) + short, *extra):
                key = token(alias)
                if key and self.aliases.setdefault(key, code) != code:
                    self.aliases[key] = None

    def detect(self, identity, display):
        internal, vehicle_type = identity
        if vehicle_type not in (0, 1):
            return None
        if internal and internal != "DEMO":
            match = ship_id(internal) or self.aliases.get(token(internal))
            if match or vehicle_type == 1:
                return match or "universal"
        return ship_id(display) or self.aliases.get(token(display)) or ("universal" if vehicle_type == 1 else None)


class ShipRegistry:
    def __init__(self, directory, market, loader=download, clock=time.time):
        self.feed = CachedFeed(directory, enabled=True, offline=market.offline or not market.enabled,
                               loader=lambda: loader(URL), clock=clock, filename="ships-v1.json",
                               normalize=normalize, ttl=86400)
        self.index = Index({uid: (name, name.split(" ", 1)[1], name, role)
                            for uid, (name, role) in BASE.items()})
        self.lock = Lock()
        self.stamp = None

    def refresh(self):
        with self.lock:
            sample = self.feed.catalog()
            if sample["items"] and sample["fetchedAt"] != self.stamp:
                self.index = Index(sample["items"], "UEX")
                self.stamp = sample["fetchedAt"]
            return self.index


def operations(role):
    sheets = {"mining": ("mining-computer", "Mining Computer"),
              "salvage": ("salvage-computer", "Salvage Computer"),
              "cargo": ("cargo-computer", "Cargo & Trading"),
              "transport": ("route-planner", "Trade Route Planner")}
    if role in sheets:
        kind, title = sheets[role]
        widgets = [{"id": kind, "kind": kind, "version": 1, "config": {"title": title},
                    "visual": {"accent": "amber", "presentation": "standard"}}]
        if role == "cargo":
            widgets.extend(operations("transport"))
        return widgets
    keys = {"fighter": ("ship", "engineering"), "exploration": ("quantum", "flight"),
            "capital": ("engineering", "ship", "diagnostics"), "medical": ("pilot",)}.get(role, ("flight",))
    widgets = [instrument(key) for key in keys]
    if role in ("fighter", "capital"):
        widgets.append({"id": "warning", "kind": "master-warning", "version": 1,
                        "config": {"title": "MASTER WARNING", "priority": "auto", "shields": 20,
                                   "hull": 50, "hydrogen": 25, "quantum": 20, "oxygen": 30},
                        "visual": {"accent": "amber", "presentation": "standard"}})
    return widgets + [manual("notes", "Bitácora", text=True)]


def template(code, name, role):
    label = ROLES[role]
    info = {"id": code + "-cockpit", "name": name + " // " + label, "version": 1,
            "controlsScreen": label, "description": "Puente, sistemas y operaciones por función. No crea perfiles."}

    def build(profile, actions, occupied):
        widgets = operations(role)
        if actions:
            widgets.insert(0, controls("controls", profile, actions))
        stations = cockpit(code, occupied, [
            ("ops", label, "amber", "Cabina por función · registros manuales independientes.", widgets)])
        for station in stations:
            station["name"] = name + " // " + station["name"].split(" // ")[1]
        return stations

    return info, build
