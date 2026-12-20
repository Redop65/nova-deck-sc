"""Windows console only. No HTTP route, game data or Git credentials."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from app.version import APP_VERSION

REPO = "Redop65/nova-deck-sc"
API = f"https://api.github.com/repos/{REPO}/releases/latest"
MAX_SIZE = 256 * 1024 * 1024
STATE = Path(__file__).resolve().parents[1] / "config"


@dataclass(frozen=True)
class Release:
    version: str
    digest: str
    size: int

    @property
    def filename(self):
        return f"NOVA-Deck-SC-{self.version}-win64.exe"

    @property
    def url(self):
        return f"https://github.com/{REPO}/releases/download/v{self.version}/{self.filename}"


def candidate(data, current=APP_VERSION):
    tag = data.get("tag_name")
    if (data.get("draft") is not False or data.get("prerelease") is not False
            or not isinstance(tag, str) or not re.fullmatch(r"v[0-9]{1,6}(?:\.[0-9]{1,6}){2}", tag)):
        raise ValueError("Versión no válida")
    version = tag[1:]
    if tuple(map(int, version.split("."))) <= tuple(map(int, current.split("."))):
        return None
    for asset in data.get("assets", []):
        if asset.get("name") != f"NOVA-Deck-SC-{version}-win64.exe":
            continue
        digest, size = asset.get("digest"), asset.get("size")
        if (isinstance(digest, str) and re.fullmatch(r"sha256:[0-9a-f]{64}", digest)
                and type(size) is int and 0 < size <= MAX_SIZE):
            return Release(version, digest[7:], size)
    raise ValueError("Falta un instalador verificable")


class GitHubRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        dest = urlsplit(newurl)
        if dest.scheme != "https" or dest.netloc not in {
            "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"
        }:
            raise ValueError("Destino no permitido")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url, timeout):
    req = urllib.request.Request(url, headers={"User-Agent": "NOVA-Deck-Updater"})
    return urllib.request.build_opener(GitHubRedirects()).open(req, timeout=timeout)


def latest():
    with fetch(API, 4) as response:
        body = response.read(1024 * 1024 + 1)
    if len(body) > 1024 * 1024:
        raise ValueError("Respuesta demasiado grande")
    return candidate(json.loads(body))


def download(release, directory):
    target = directory / release.filename
    h = hashlib.sha256()
    size = 0
    with fetch(release.url, 30) as response, target.open("xb") as out:
        while block := response.read(256 * 1024):
            size += len(block)
            if size > release.size:
                raise ValueError("Tamaño incorrecto")
            h.update(block)
            out.write(block)
    if size != release.size or h.hexdigest() != release.digest:
        raise ValueError("La descarga no coincide con GitHub")
    return target


def check(automatic=False):
    stamp = STATE / ".update-check"
    if automatic and ((STATE / ".offline").exists() or
                      (stamp.is_file() and 0 <= time.time() - stamp.stat().st_mtime < 86400)):
        return False
    print(f"NOVA DECK {APP_VERSION} | Buscando actualizaciones en GitHub...")
    update = latest()
    if not update:
        if automatic:
            stamp.touch()
        print("NOVA DECK está al día.")
        return False
    print(f"Nueva versión: {update.version}. Cierra otras ventanas de NOVA antes de actualizar.")
    if input("¿Descargar, verificar e iniciar el instalador? [s/N] ").strip().lower() not in {"s", "si", "sí"}:
        if automatic:
            stamp.touch()
        return False
    # Let the updater exit before Setup replaces its embedded Python DLLs.
    temp = Path(tempfile.mkdtemp(prefix="nova-update-"))
    try:
        path = download(update, temp)
        print("SHA-256 verificado. Sigue las instrucciones de instalación.")
        subprocess.Popen([str(path)], cwd=temp, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
    except Exception:
        shutil.rmtree(temp, ignore_errors=True)
        raise
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--startup", action="store_true")
    args = parser.parse_args()
    try:
        installed = check(args.startup)
    except Exception:
        print("No se pudo comprobar o instalar la actualización. Puedes seguir usando NOVA sin conexión.")
        installed = False
    # The launcher must not start its old server after an upgrade.
    raise SystemExit(10 if installed else 0)
