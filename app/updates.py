"""Windows console only. No HTTP route, game data or Git credentials."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import socket
import ssl
import subprocess
import tempfile
import time
import urllib.request
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from app.version import APP_VERSION

REPO = "Redop65/nova-deck-sc"
API = f"https://api.github.com/repos/{REPO}/releases/latest"
RELEASES = f"https://github.com/{REPO}/releases/latest"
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
    if not isinstance(data, dict) or not isinstance(data.get("assets"), list):
        raise ValueError("Respuesta de GitHub no válida")
    tag = data.get("tag_name")
    if (data.get("draft") is not False or data.get("prerelease") is not False
            or not isinstance(tag, str) or not re.fullmatch(r"v[0-9]{1,6}(?:\.[0-9]{1,6}){2}", tag)):
        raise ValueError("Versión no válida")
    version = tag[1:]
    if tuple(map(int, version.split("."))) <= tuple(map(int, current.split("."))):
        return None
    for asset in data.get("assets", []):
        if not isinstance(asset, dict) or asset.get("name") != f"NOVA-Deck-SC-{version}-win64.exe":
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
    for attempt in range(2):
        try:
            with fetch(API, 6) as response:
                body = response.read(1024 * 1024 + 1)
            break
        except HTTPError as error:
            if attempt or error.code not in {502, 503, 504}:
                raise
            error.close()
        except (URLError, OSError) as error:
            if attempt or not isinstance(getattr(error, "reason", error), (TimeoutError, ConnectionResetError)):
                raise
        time.sleep(0.5)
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


def remember_check(stamp):
    try:
        stamp.touch()
    except OSError:
        print("Consulta completada, pero no se pudo guardar la fecha en config. Revisa permisos de escritura.")


def checked_recently(stamp):
    try:
        modified = stamp.stat().st_mtime
    except OSError:
        return False
    # Windows can round the file timestamp slightly ahead of the process clock.
    # A larger clock correction must not suppress future checks indefinitely.
    return -2 <= time.time() - modified < 86400


def check(automatic=False):
    stamp = STATE / ".update-check"
    if automatic and ((STATE / ".offline").exists() or checked_recently(stamp)):
        return False
    print(f"NOVA DECK {APP_VERSION} | Buscando actualizaciones en GitHub...")
    update = latest()
    if not update:
        if automatic:
            remember_check(stamp)
        print("NOVA DECK está al día.")
        return False
    print(f"Nueva versión: {update.version}. Cierra otras ventanas de NOVA antes de actualizar.")
    if input("¿Descargar, verificar e iniciar el instalador? [s/N] ").strip().lower() not in {"s", "si", "sí"}:
        if automatic:
            remember_check(stamp)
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


def explain_failure(error):
    if isinstance(error, HTTPError):
        if error.code == 429 or (error.code == 403 and error.headers and error.headers.get("X-RateLimit-Remaining") == "0"):
            return f"GitHub limitó las consultas (HTTP {error.code}). Vuelve a intentarlo más tarde."
        if error.code == 403:
            return "Acceso denegado (HTTP 403). Revisa la red, el proxy o los límites de GitHub."
        if error.code == 404:
            return "GitHub no encontró la versión o el instalador (HTTP 404)."
        return f"GitHub devolvió HTTP {error.code}. Vuelve a intentarlo más tarde."
    reason = error.reason if isinstance(error, URLError) else error
    if isinstance(reason, ssl.SSLError):
        return "No se pudo validar la conexión TLS. Revisa fecha, hora, certificados de Windows y proxy."
    if isinstance(reason, socket.gaierror):
        return "No se pudo resolver el servidor de GitHub. Revisa Internet y DNS."
    if isinstance(reason, TimeoutError):
        return "Se agotó el tiempo de espera. Comprueba la conexión con GitHub."
    if isinstance(error, URLError) or isinstance(error, (ConnectionError, HTTPException)):
        return "Falló la conexión con GitHub. Revisa Internet, firewall o proxy."
    if isinstance(error, (json.JSONDecodeError, UnicodeError)):
        return "La respuesta de GitHub no es válida. Comprueba si la red requiere iniciar sesión."
    if isinstance(error, ValueError):
        return f"{error}. No se ejecutó ningún archivo."
    if isinstance(error, OSError):
        return f"Error local {error.errno}: comprueba permisos, espacio en TEMP y acceso al instalador."
    return f"Fallo inesperado ({type(error).__name__})."


def run_check(automatic=False):
    try:
        return check(automatic)
    except EOFError:
        print("Sin confirmación en la consola. Actualización aplazada.")
    except Exception as error:
        print("[ACTUALIZACIÓN]", explain_failure(error))
        print("Puedes seguir usando NOVA. Descarga manual:", RELEASES)
    return False


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--startup", action="store_true")
    args = parser.parse_args()
    installed = run_check(args.startup)
    # The launcher must not start its old server after an upgrade.
    raise SystemExit(10 if installed else 0)
