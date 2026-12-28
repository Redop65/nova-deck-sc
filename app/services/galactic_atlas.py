"""Static system-frame XYZ, deliberately independent of UEX route weights."""
from collections import Counter
from functools import partial
from math import dist
from time import time
from uuid import UUID

from app.market.uex import CachedFeed, download

BASE = "https://citizenhq.space/api/v1/positions?system="
URL = BASE + "stanton"
TYPES = {"Star": "star", "Planet": "planet", "Moon": "moon", "LandingZone": "city",
         "Manmade": "station", "Outpost": "outpost"}

# Selected public measurements via CitizenHQ (UEX Corp, SC Trade Tools,
# scunpacked & Star Citizen Wiki). Rounded km, absolute, not parent-relative.
# The provider does not specify a game build. Never use these as ship fixes.
REFERENCE = (
    ("Stanton", "star", None, 0, 0, 0),
    ("Hurston", "planet", "Stanton", 12850457, 0, 0),
    ("Crusader", "planet", "Stanton", -18962176, -2664960, 0),
    ("ArcCorp", "planet", "Stanton", 18587665, -22151917, 0),
    ("microTech", "planet", "Stanton", 22462085, 37185745, 0),
    ("Lorville", "city", "Hurston", 12850128, -752, 572),
    ("Orison", "city", "Crusader", -18956880, -2665823, 5282),
    ("Area18", "city", "ArcCorp", 18586917, -22152034, -262),
    ("New Babbage", "city", "microTech", 22461565, 37185326, 744),
    ("Everus Harbor", "station", "Hurston", 12849949, -903, 496),
    ("Seraphim Station", "station", "Crusader", -18956300, -2666344, 5566),
    ("Baijini Point", "station", "ArcCorp", 18586893, -22152238, -360),
    ("Port Tressler", "station", "microTech", 22461524, 37185199, 809),
    ("Aberdeen", "moon", "Hurston", 12905758, 40956, 0),
    ("Arial", "moon", "Hurston", 12892673, -31476, 0),
    ("Ita", "moon", "Hurston", 12830195, 114914, 0),
    ("Magda", "moon", "Hurston", 12792686, -74465, 0),
    ("Cellin", "moon", "Crusader", -18987611, -2709010, 0),
    ("Daymar", "moon", "Crusader", -18930540, -2610159, 0),
    ("Yela", "moon", "Crusader", -19022917, -2613996, 0),
    ("Lyria", "moon", "ArcCorp", 18703607, -22121650, 0),
    ("Wala", "moon", "ArcCorp", 18379649, -22000467, 0),
    ("Calliope", "moon", "microTech", 22398369, 37168841, 0),
    ("Clio", "moon", "microTech", 22476728, 37091020, 0),
    ("Euterpe", "moon", "microTech", 22488110, 37081124, 0),
    ("Pyro Gateway", "gateway", "Stanton", 3310459, -27979389, -2676295),
    ("Nyx Gateway", "gateway", "Stanton", -62284231, 23467600, 20198395),
    ("Terra Gateway", "gateway", "Stanton", 51118174, -5269993, -4339548),
)


# Pyro IV is a planet with a planetary parent in this catalogue, not a moon.
PYRO = (
    ("Pyro", "star", None, 0, 0, 0),
    ("Pyro I", "planet", "Pyro", 1720027, -8091981, 0),
    ("Monox", "planet", "Pyro", 9198417, 5310746, 0),
    ("Bloom", "planet", "Pyro", -8900812, -15417126, 0),
    ("Pyro IV", "planet", "Pyro V", 42614452, -7273027, 0),
    ("Pyro V", "planet", "Pyro", 42285288, -7454573, 0),
    ("Terminus", "planet", "Pyro", -52336520, -43918228, 0),
    ("Adir", "moon", "Pyro V", 42263800, -7355658, 0),
    ("Fairo", "moon", "Pyro V", 42403147, -7498534, 0),
    ("Fuego", "moon", "Pyro V", 42364518, -7328410, 0),
    ("Ignis", "moon", "Pyro V", 42296899, -7508634, 0),
    ("Vatra", "moon", "Pyro V", 42216747, -7426185, 0),
    ("Vuur", "moon", "Pyro V", 42164444, -7582532, 0),
    ("Orbituary", "station", "Bloom", -8900433, -15417845, 226),
    ("Ruin Station", "station", "Terminus", -52336835, -43917925, -100),
    ("Checkmate", "station", "Pyro", 1833362, 10434543, 2571),
    ("Dudley & Daughters", "station", "Pyro", 23342576, -64225960, -10765),
    ("Endgame", "station", "Pyro", 48296755, 48291979, 2736),
    ("Gaslight", "station", "Pyro", 46494449, -8190926, 17665),
    ("Megumi Refueling", "station", "Pyro", -59145571, 34145523, 12706),
    ("Patch City", "station", "Pyro", 11445283, 13622341, 2753),
    ("Rat's Nest", "station", "Pyro", 3732646, -42766914, 18514),
    ("Rod's Fuel 'N Supplies", "station", "Pyro", 14664316, 40338625, -9519),
    ("Starlight Service Station", "station", "Pyro", -7756636, -14008864, 1358),
    ("Nyx Gateway", "gateway", "Pyro", 32993982, -38151730, 7),
    ("Stanton Gateway", "gateway", "Pyro", -37609223, 37435744, 7),
)

NYX = (
    ("Nyx", "star", None, 0, 0, 0),
    ("Nyx I", "planet", "Nyx", 6495194, -3749995, 0),
    ("Nyx II", "planet", "Nyx", -3591211, 9866771, 0),
    ("Nyx III", "planet", "Nyx", -29109694, -24425931, 0),
    ("Levski", "station", "Nyx", -9641673, -11490734, -94),
    ("People's Service Station Alpha", "station", "Nyx", -45804304, -14351319, 30),
    ("People's Service Station Delta", "station", "Nyx", -6432457, -47567013, 14),
    ("People's Service Station Lambda", "station", "Nyx", 43327760, 20656827, 26),
    ("People's Service Station Theta", "station", "Nyx", 40472701, -25806232, 41),
    ("QV Breaker Station BRK-127", "station", "Nyx", 47270353, -8335028, 0),
    ("QV Breaker Station BRK-204", "station", "Nyx", -45105002, 16416858, 0),
    ("QV Breaker Station BRK-320", "station", "Nyx", -27531183, 39318601, 0),
    ("QV Breaker Station BRK-425", "station", "Nyx", 27531032, -39318356, 0),
    ("QV Breaker Station BRK-546", "station", "Nyx", 16416937, 45105181, 0),
    ("Transit Point Glaciem Alpha", "station", "Nyx", -13592383, 6338234, 0),
    ("Transit Point Glaciem Bravo", "station", "Nyx", 9640229, -11488780, 0),
    ("Transit Point Glaciem Charlie", "station", "Nyx", 9640231, 11488780, 0),
    ("Pyro Gateway", "gateway", "Nyx", -12000045, 20784581, -39),
    ("Stanton Gateway", "gateway", "Nyx", -13499932, -23382702, -37),
)
REFERENCES = {"Stanton": REFERENCE, "Pyro": PYRO, "Nyx": NYX}


def normalize_positions(payload, system="Stanton"):
    """Accept a coherent snapshot, never mix coordinate frames or guess parents."""
    if system not in REFERENCES or not isinstance(payload, list) or not 1 <= len(payload) <= 5000:
        raise ValueError("Catálogo XYZ inválido")
    reference = REFERENCES[system]
    standalone = {name for name, kind, parent, *_ in reference if kind == "station" and parent == system}
    index = {}
    for row in payload:
        if not isinstance(row, dict) or row.get("system") != system.lower():
            raise ValueError("Sistema incorrecto")
        source_type = row.get("type")
        name = row.get("name")
        # Pyro uses this type for nine publicly named UEX stations. Do not
        # automatically expose other interaction-only objects.
        if (system == "Pyro" and source_type == "Manmade_VisibleOnInteraction"
                and isinstance(name, str) and name in standalone):
            source_type = "Manmade"
        if not isinstance(source_type, str) or source_type not in TYPES:
            continue
        if source_type != "Star" and row.get("qtValid") is not True:
            continue
        uid = str(UUID(str(row.get("uuid"))))
        parent = row.get("parentUuid")
        if parent is not None:
            parent = str(UUID(str(parent)))
        if (uid in index or not isinstance(name, str) or not name.strip()
                or not name.isprintable() or len(name) > 120):
            raise ValueError("Identidad XYZ inválida")
        xyz = [row.get(axis) for axis in "xyz"]
        if not all(type(n) in (int, float) and -1e11 <= n <= 1e11 for n in xyz):
            raise ValueError("Coordenadas inválidas")
        kind = TYPES[source_type]
        if kind == "station" and name.endswith(" Gateway"):
            kind = "gateway"
        index[uid] = (name.strip(), kind, parent, [v / 1000 for v in xyz])

    counts = Counter(name.casefold() for name, *_ in index.values())
    valid, points = {}, {}
    # Resolve parents before children, independent of the provider's row order.
    nested = {name for name, kind, parent, *_ in reference if kind == "planet" and parent != system}
    for group in (("star",), ("planet", "gateway"), ("nested",), ("moon",), ("city", "station", "outpost")):
        for uid, (name, kind, parent, xyz) in index.items():
            stage = "nested" if kind == "planet" and name in nested else kind
            if stage not in group or counts[name.casefold()] != 1:
                continue
            if kind == "star":
                if name != system or parent is not None or any(xyz):
                    raise ValueError("Origen XYZ inválido")
            else:
                body = valid.get(parent)
                if not body or not any(xyz):
                    continue
                if stage in ("planet", "gateway") or (kind == "station" and name in standalone):
                    if body["kind"] != "star":
                        continue
                else:
                    parents = ("planet",) if kind in ("planet", "moon", "city") else ("planet", "moon")
                    limit = 500000 if kind in ("planet", "moon") else 30000
                    if body["kind"] not in parents or not 0 < dist(xyz, body["xyz"]) <= limit:
                        continue
            points[name] = valid[uid] = dict(name=name, kind=kind,
                                             parent=valid[parent]["name"] if parent else None, xyz=xyz)

    # Fail closed on partial downloads, unit/axis changes or reassigned landmarks.
    if sum(p["kind"] == "planet" for p in points.values()) != sum(row[1] == "planet" for row in reference):
        raise ValueError("Configuración planetaria desconocida")
    for name, kind, parent, *ref in reference:
        point = points.get(name)
        if (not point or point["kind"] != kind or point["parent"] != parent
                or dist(ref, point["xyz"]) > (2 if kind in ("planet", "gateway", "moon") or name in standalone else 20000)):
            raise ValueError(f"Referencia de {system} incompleta o incompatible")
    return list(points.values())


class GalacticAtlas:
    def __init__(self, directory, *, offline, loader=download, clock=time):
        self.feeds = {
            name: CachedFeed(directory, enabled=True, offline=offline, clock=clock,
                             filename=f"citizenhq-{name.lower()}-v1.json", cache_dir="geography-cache",
                             loader=partial(loader, BASE + name.lower()),
                             normalize=partial(normalize_positions, system=name), ttl=86400)
            for name in REFERENCES
        }
        self.feed = self.feeds["Stanton"]

    def report(self, system="Stanton", *, live, refresh=False):
        feed = self.feeds[system]
        online = live and not feed.offline
        sample = feed.catalog(allow_download=online and refresh)
        points = sample["items"] or [dict(name=n, kind=k, parent=p, xyz=xyz) for n, k, p, *xyz in REFERENCES[system]]
        return dict(system=system, frame="star", unit="km", provider="CitizenHQ", gameVersion=None,
                    points=points, source="cache" if sample["items"] else "local",
                    fetchedAt=sample.get("fetchedAt"), stale=sample.get("stale", False),
                    memoryOnly=sample.get("memoryOnly", False), canRefresh=online)
