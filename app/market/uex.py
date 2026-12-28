"""UEX 2.0 public mineral catalogue. No user inputs or credentials go upstream."""
import json
import time
from math import isfinite
from threading import Lock
from urllib.request import HTTPRedirectHandler, Request, build_opener

from app.persistence import atomic_json_write

URL = "https://api.uexcorp.uk/2.0/commodities"
LIMIT = 2 * 1024 * 1024
TTL = 3600


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def download(url=URL):
    request = Request(url, headers={"Accept": "application/json", "User-Agent": "NOVA-Deck/UEX-2.0"})
    with build_opener(NoRedirect).open(request, timeout=8) as response:
        if response.status != 200:
            raise ValueError("Respuesta incompleta")
        raw = response.read(LIMIT + 1)
        if len(raw) > LIMIT:
            raise ValueError("Respuesta demasiado grande")
        return json.loads(raw)


def minerals(payload):
    if not isinstance(payload, dict) or payload.get("status") != "ok" or not isinstance(payload.get("data"), list):
        raise ValueError("UEX no disponible")
    rows = []
    ids, names = set(), set()
    for item in payload["data"]:
        if not isinstance(item, dict):
            raise ValueError("Fila inválida")
        if not all(type(item.get(k)) is int and item[k] == v for k, v in
                   (("is_mineral", 1), ("is_refined", 1), ("is_raw", 0), ("is_available_live", 1))):
            continue
        name, key, price = item.get("name"), item.get("id"), item.get("price_sell")
        if (not isinstance(name, str) or not name.strip() or not name.isprintable() or len(name) > 48
                or type(key) is not int or not 0 < key <= 1_000_000_000
                or key in ids or name.strip().lower() in names):
            raise ValueError("Mineral ambiguo")
        ids.add(key)
        names.add(name.strip().lower())
        if type(price) not in (float, int) or not 0 < price <= 1e9 or not isfinite(price):
            price = None
        row = {"id": key, "name": name.strip(), "price": (round(price, 3) or None) if price else None}
        parent = item.get("id_parent")
        if type(parent) is int and 0 < parent <= 1_000_000_000 and parent != key:
            row["rawId"] = parent
        rows.append(row)
    if not any(row["price"] for row in rows):
        raise ValueError("Sin precios válidos")
    return sorted(rows, key=lambda row: row["name"].lower())


def observations(payload, kind):
    if not isinstance(payload, dict) or payload.get("status") != "ok" or not isinstance(payload.get("data"), list):
        raise ValueError("Sin datos UEX")
    rows = {}
    for record in payload["data"]:
        if not isinstance(record, dict):
            raise ValueError("Registro UEX inválido")
        mineral, terminal = record.get("id_commodity"), record.get("id_terminal")
        name = record.get("terminal_name")
        if (not all(type(i) is int and 0 < i <= 10**9 for i in (mineral, terminal))
                or not isinstance(name, str) or not name.strip() or not name.isprintable() or len(name) > 180):
            continue
        stamp = record.get("date_modified")
        row = {"id": mineral, "terminal": terminal, "name": name.strip(),
               "modified": stamp if type(stamp) is int and 0 < stamp < 253402300800 else None}
        if kind == "trade":
            product = record.get("commodity_name")
            if not isinstance(product, str) or not product.strip() or not product.isprintable() or len(product) > 100:
                continue
            def amount(key):
                n = record.get(key)
                return n if type(n) in (float, int) and 0 <= n <= 1e9 else None
            row.update(product=product.strip(), buy=amount("price_buy") or None,
                       price=amount("price_sell") or None, stock=amount("scu_buy"), demand=amount("scu_sell"))
            if not row["buy"] and not row["price"]:
                continue
        elif kind == "bonuses":
            bonus = record.get("value")
            if type(bonus) not in (int, float) or not -100 <= bonus <= 100:
                continue
            row["bonus"] = bonus
        else:
            price = record.get("price_sell")
            if type(price) not in (int, float) or not 0 < price <= 1e9:
                continue
            demand = record.get("scu_sell")
            row.update(price=price, demand=demand if type(demand) in (int, float) and 0 <= demand <= 1e9 else None)
        prior = rows.get((mineral, terminal))
        if not prior or (row["modified"] or 0) > (prior["modified"] or 0):
            rows[mineral, terminal] = row
    if not rows:
        raise ValueError("Sin observaciones válidas")
    return list(rows.values())


class CachedFeed:
    def __init__(self, directory, *, enabled, offline, loader, clock, filename, normalize, ttl,
                 cache_dir="market-cache"):
        self.path = directory / cache_dir / filename
        self.normalize = normalize
        self.ttl = ttl
        self.enabled = enabled
        self.offline = offline
        self.loader, self.clock = loader, clock
        self.lock = Lock()
        self.snapshot = None
        self.retry = 0
        self.memory_only = False

    def _restore(self, now):
        try:
            if self.path.stat().st_size > 3 * LIMIT:
                return
            data = json.loads(self.path.read_bytes())
            stamp = data["fetchedAt"]
            if type(stamp) is int and 0 < stamp <= now:
                self.snapshot = (stamp, self.normalize(data["payload"]))
        except (OSError, ValueError, TypeError, KeyError, RecursionError):
            return

    def catalog(self, *, allow_download=True):
        if not self.enabled:
            return {"source": "disabled", "items": []}
        with self.lock:
            now = int(self.clock())
            if not self.snapshot:
                self._restore(now)
            if self.snapshot and self.snapshot[0] > now:
                self.snapshot = None
            source = "cache"
            if (allow_download and not self.offline and now >= self.retry and
                    (not self.snapshot or now - self.snapshot[0] >= self.ttl)):
                try:
                    payload = self.loader()
                    rows = self.normalize(payload)
                except Exception:
                    # A failed external service must not replace the last good sample.
                    self.retry = now + 300
                else:
                    source = "uex"
                    self.snapshot = (now, rows)
                    try:
                        self.path.parent.mkdir(parents=True, exist_ok=True)
                        atomic_json_write(self.path, {"fetchedAt": now, "payload": payload})
                        self.memory_only = False
                    except (OSError, ValueError, RecursionError):
                        self.memory_only = True
            if not self.snapshot:
                return {"source": "unavailable", "offline": self.offline, "items": []}
            stamp, rows = self.snapshot
            return {"source": source, "items": rows, "fetchedAt": stamp,
                    "offline": self.offline, "memoryOnly": self.memory_only, "stale": now - stamp >= self.ttl}


class Market(CachedFeed):
    def __init__(self, directory, *, enabled=False, offline=False, loader=download, clock=time.time):
        options = dict(enabled=enabled, offline=offline, clock=clock)
        super().__init__(directory, filename="uex-v1.json", loader=loader, normalize=minerals, ttl=TTL, **options)
        self.feeds = {}
        for kind, resource in (("refined", "commodities_prices_all"), ("raw", "commodities_raw_prices_all"),
                               ("bonuses", "refineries_yields")):
            self.feeds[kind] = CachedFeed(
                directory, filename=f"uex-{kind}-v1.json", ttl=86400 if kind == "bonuses" else TTL,
                loader=lambda r=resource: download("https://api.uexcorp.uk/2.0/" + r),
                normalize=lambda payload, k=kind: observations(payload, "trade" if k == "refined" else k), **options)
