"""Public, system-wide UEX snapshots. No player data in requests or cache keys."""
from functools import partial
import re
from threading import Lock
import time
import unicodedata

from app.market.uex import CachedFeed, download
from app.services.galactic_atlas import GalacticAtlas

SYSTEMS = {"Stanton": 68, "Pyro": 64, "Nyx": 55}
BASE = "https://api.uexcorp.uk/2.0/"
# Names only: never invent distances or conflate a game record ID with a UEX ID.
SEED = {
    "Stanton": {"ArcCorp": ["Area18", "Baijini Point"], "Hurston": ["Lorville", "Everus Harbor"],
                "Crusader": ["Orison", "Seraphim Station"], "microTech": ["New Babbage", "Port Tressler"]},
    "Pyro": {"": ["Checkmate", "Ruin Station", "Orbituary"]},
    "Nyx": {"Delamar": ["Levski"]},
}


def words(text):
    value = unicodedata.normalize("NFKD", text.casefold())
    value = "".join(c for c in value if not unicodedata.combining(c))
    value = re.sub(r"\barea[\s-]*18\b", "area18", value)
    value = re.sub(r"\bmicro[ -]+tech\b", "microtech", value)
    return re.findall(r"[^\W_]+", value)


def _valid_id(v):
    return type(v) is int and 0 < v <= 10**9


def _name(v):
    return v.strip() if isinstance(v, str) and v.isprintable() and len(v) <= 120 else ""


def normalize(payload, system, kind):
    if not isinstance(payload, dict) or payload.get("status") != "ok" or not isinstance(payload.get("data"), list):
        raise ValueError("Respuesta geográfica inválida")
    rows, conflicts = {}, set()
    rejected = duplicates = 0
    for item in payload["data"]:
        if not isinstance(item, dict):
            raise ValueError("Registro inválido")
        if kind == "distances":
            a, b = item.get("id_orbit_origin"), item.get("id_orbit_destination")
            version = _name(item.get("game_version"))
            raw = item.get("distance")
            try:
                distance = float(raw)
            except (ValueError, TypeError, OverflowError):
                distance = 0
            if (not all(item.get("id_star_system_" + side) == system for side in ("origin", "destination"))
                    or not _valid_id(a) or not _valid_id(b) or a == b or isinstance(raw, bool)
                    or not 0 < distance <= 1e6 or not re.fullmatch(r"\d{1,3}(?:\.\d{1,3}){1,3}", version)):
                rejected += 1
                continue
            key, row = (a, b), (distance, version)
        else:
            key = item.get("id")
            if (not _valid_id(key) or item.get("id_star_system") != system
                    or item.get("is_available_live") != 1 or item.get("is_visible") == 0):
                rejected += 1
                continue
            if kind == "orbits":
                name = _name(item.get("name"))
                feature = next((label for flag, label in (
                    ("is_jump_point", "gateway"), ("is_planet", "planet"), ("is_star", "star"),
                    ("is_man_made", "station")) if item.get(flag) == 1), "orbit")
                row = (name, feature) if name else None
            else:
                orbit = item.get("id_orbit")
                names = tuple(_name(item.get(k + "_name")) for k in
                              ("city", "space_station", "outpost", "moon"))
                row = (orbit, names) if _valid_id(orbit) and any(names) else None
            if not row:
                rejected += 1
                continue
        if key in rows:
            duplicates += 1
            if rows[key] != row:
                conflicts.add(key)
        else:
            rows[key] = row
    for key in conflicts:
        del rows[key]
    if not rows:
        raise ValueError("No hay registros geográficos utilizables")
    return dict(rows=rows, rejected=rejected, duplicates=duplicates, conflicts=len(conflicts))


class Atlas:
    def __init__(self, system, samples):
        self.system = system
        self.places = {}
        self.distances = {}
        self.feeds = {}
        for kind, sample in samples.items():
            self.feeds[kind] = {k: v for k, v in sample.items() if k != "items"}
            if sample["items"]:
                self.feeds[kind].update({k: v for k, v in sample["items"].items() if k != "rows"})

        def rows(kind):
            items = samples.get(kind, {}).get("items")
            return items["rows"] if items else {}

        def add(name, orbit, orbit_id, kind="location"):
            tokens = tuple(words(name))
            if not tokens:
                return
            place = {"name": name, "system": system, "orbit": orbit or None, "orbitId": orbit_id, "kind": kind}
            self.places.setdefault(tokens, {}).setdefault(orbit_id, place)

        orbits = rows("orbits")
        for oid, (name, feature) in orbits.items():
            add(name, name, oid, feature)
        for oid, names in rows("terminals").values():
            if oid in orbits:
                for name, kind in zip(names, ("city", "station", "outpost", "moon")):
                    if name:
                        add(name, orbits[oid][0], oid, kind)
        for orbit, names in SEED[system].items():
            for name in [orbit, *names]:
                if name and tuple(words(name)) not in self.places:
                    if name == "Checkmate" and ("checkmate", "station") in self.places:
                        continue
                    match = self.places.get(tuple(words(orbit)), {})
                    add(name, orbit, next(iter(match)) if len(match) == 1 else None)
        for (a, b), (gm, version) in rows("distances").items():
            if a in orbits and b in orbits:
                stale = samples["distances"]["stale"] or samples["orbits"]["stale"]
                self.distances[a, b] = dict(gm=gm, version=version,
                                            quality="reference" if version.startswith("5.") and not stale else "review")

    def report(self):
        return dict(system=self.system, places=sum(map(len, self.places.values())),
                    pairs=len(self.distances), reference=sum(d["quality"] == "reference"
                                                           for d in self.distances.values()), feeds=self.feeds)

    def route_data(self, now):
        """Public, directed orbital references only. No player or contract information."""
        def remaining(kind, ttl):
            feed = self.feeds.get(kind, {})
            stamp = feed.get("fetchedAt")
            return max(0, int(stamp + ttl - now)) if stamp and stamp <= now and not feed.get("stale") else 0

        ttl = min(remaining("orbits", 86400), remaining("distances", 86400))
        if self.feeds.get("terminals", {}).get("fetchedAt"):
            ttl = min(ttl, remaining("terminals", 43200))
        places = [p for group in self.places.values() for p in group.values() if p["orbitId"]]
        edges = [[a, b, d["gm"]] for (a, b), d in self.distances.items()
                 if d["quality"] == "reference" and ttl]
        # Older game versions and expired feeds are different things. Even
        # opt-in historical legs must come from a fresh, validated catalogue.
        historical = [[a, b, d["gm"], d["version"]] for (a, b), d in self.distances.items()
                      if ttl and d["version"].startswith("4.")]
        return {"system": self.system, "places": places, "edges": edges,
                "historical": historical, "validSeconds": ttl}


class Geography:
    def __init__(self, directory, market, loader=download, clock=time.time):
        self.clock = clock
        self.positions = GalacticAtlas(directory, offline=market.offline or not market.enabled,
                                       loader=loader, clock=clock)
        self.atlases = {system: Atlas(system, {}) for system in SYSTEMS}
        self.locks = {system: Lock() for system in SYSTEMS}
        self.feeds = {}
        for system, sid in SYSTEMS.items():
            urls = {"orbits": f"orbits?id_star_system={sid}", "terminals": f"terminals?id_star_system={sid}",
                    "distances": f"orbits_distances?id_star_system_origin={sid}&id_star_system_destination={sid}"}
            self.feeds[system] = {
                kind: CachedFeed(directory, enabled=True, offline=market.offline or not market.enabled,
                                 clock=clock, filename=f"{sid}-{kind}-v1.json", cache_dir="geography-cache",
                                 loader=partial(loader, BASE + path), normalize=partial(normalize, system=sid, kind=kind),
                                 ttl=43200 if kind == "terminals" else 86400)
                for kind, path in urls.items()}

    def refresh(self, system):
        # Called only by a synchronous FastAPI worker, never by the gRPC loop.
        lock = self.locks[system]
        if not lock.acquire(blocking=False):
            return {"busy": True}
        try:
            atlas = Atlas(system, {k: feed.catalog() for k, feed in self.feeds[system].items()})
            self.atlases[system] = atlas
            report = atlas.report()
            report["route"] = atlas.route_data(self.clock())
            return report
        finally:
            lock.release()

    def resolve(self, text):
        tokens = words(text or "")
        hits = []
        for system in SYSTEMS:
            atlas = self.atlases[system]
            for start in range(len(tokens)):
                for end in range(min(len(tokens), start + 16), start, -1):
                    label = tuple(tokens[start:end])
                    match = atlas.places.get(label)
                    if not match and system == "Pyro" and label == ("checkmate",):
                        match = atlas.places.get(("checkmate", "station"))
                    if match:
                        hits.extend((start, end, p) for p in match.values())
                        break
        # Prefer "Hurston Lagrange Point 1" over a contained "Hurston".
        unique = {}
        for i, j, place in hits:
            if any(a <= i and b >= j and b-a > j-i for a, b, _ in hits):
                continue
            unique[place["system"], place["name"], place["orbitId"]] = place
        return list(unique.values())[:8]
