"""Coordinated JSON persistence; no game actions or public file endpoints."""
from __future__ import annotations

from base64 import b64decode, b64encode
from contextlib import contextmanager, ExitStack
from hashlib import sha256
import hmac
import json
import logging
import os
from pathlib import Path
from threading import Lock, RLock
import tempfile


_registry_guard = Lock()
_locks: dict[str, RLock] = {}
_revision_key = os.urandom(32)


class PersistenceError(RuntimeError):
    pass


class RevisionConflict(PersistenceError):
    pass


class RevisionRequired(PersistenceError):
    pass


class RecoveryError(PersistenceError):
    pass


def path_lock(path: Path) -> RLock:
    key = os.path.normcase(str(path.resolve().parent))
    with _registry_guard:
        return _locks.setdefault(key, RLock())


def json_bytes(data) -> bytes:
    return (json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")


def atomic_write_bytes(path: Path, content: bytes, *, exclusive=False) -> None:
    """Flush a unique sibling file before replacing, never truncate the target."""
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(prefix=f".{path.name}-", suffix=".tmp", dir=path.parent, delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        if exclusive:
            # Windows rename refuses an existing destination. POSIX rename
            # overwrites, so use an atomic no-clobber link there instead.
            if os.name == "nt":
                temporary.rename(path)
            else:
                os.link(temporary, path)
        else:
            temporary.replace(path)
    finally:
        if temporary is not None:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                logging.getLogger("nova_deck").warning("No se pudo retirar un temporal de escritura; el destino no se trunca.")


def atomic_json_write(path: Path, data, *, exclusive=False) -> None:
    atomic_write_bytes(path, json_bytes(data), exclusive=exclusive)


class ConfigurationStore:
    """Coordinated documents. Single server process, shared thread locks."""

    def __init__(self, buttons_path: Path, settings_path: Path, *, extra_paths=None):
        self.paths = {"buttons": Path(buttons_path), "settings": Path(settings_path)}
        self.backups_dir = Path(buttons_path).parent / "backups"
        # Retain the Phase 1A journal identity: recover old interrupted imports
        # before serving. Entries whitelist determines the actual destinations.
        identity = "\0".join(os.path.normcase(str(p.resolve())) for p in self.paths.values())
        self.journal = self.backups_dir / f".transaction-{sha256(identity.encode()).hexdigest()[:20]}.json"
        self.paths.update({name: Path(path) for name, path in (extra_paths or {}).items()})
        if len({os.path.normcase(str(p.resolve())) for p in self.paths.values()}) != len(self.paths):
            raise ValueError("Los documentos deben usar archivos distintos.")

    @contextmanager
    def locked(self):
        # Canonical ordering matters when --config puts buttons elsewhere.
        directories = {os.path.normcase(str(p.resolve().parent)): p for p in self.paths.values()}
        with ExitStack() as stack:
            for key in sorted(directories):
                stack.enter_context(path_lock(directories[key]))
            self._recover_locked()
            yield self

    def revision(self) -> str:
        digest = hmac.new(_revision_key, digestmod="sha256")
        for name, path in self.paths.items():
            content = path.read_bytes() if path.exists() else None
            digest.update(name.encode() + (b"missing" if content is None else len(content).to_bytes(8, "big") + content))
        return '"' + digest.hexdigest() + '"'

    @contextmanager
    def mutation(self, expected: str | None):
        with self.locked():
            if not expected:
                raise RevisionRequired("Falta la revisión de configuración. Recarga la app antes de guardar.")
            if expected != self.revision():
                raise RevisionConflict("La configuración cambió en otro dispositivo o archivo. Tu borrador se conserva; recarga y revisa antes de guardar.")
            yield self

    def replace_many(self, changes: dict[str, dict], write_json=atomic_json_write) -> None:
        """Prepared journal => rollback, deleted journal => committed transaction."""
        with self.locked():
            entries = {}
            for name, data in changes.items():
                path = self.paths[name]
                before = path.read_bytes() if path.exists() else None
                after = json_bytes(data)  # serialization must succeed before any write
                entries[name] = {
                    "before": None if before is None else b64encode(before).decode("ascii"),
                    "before_hash": None if before is None else sha256(before).hexdigest(),
                    "after_hash": sha256(after).hexdigest(),
                }
            self.backups_dir.mkdir(parents=True, exist_ok=True)
            try:
                atomic_json_write(self.journal, {"format": "nova-deck-transaction", "version": 1, "entries": entries})
            except OSError as exc:
                raise PersistenceError("No se pudo preparar la recuperación; no se reemplazó ningún archivo de configuración.") from exc
            try:
                for name, data in changes.items():
                    write_json(self.paths[name], data)
                self.journal.unlink()  # completion marker; no ACK before this
            except Exception as exc:
                try:
                    self._recover_locked()
                except RecoveryError as recovery:
                    raise recovery from exc
                raise PersistenceError("No se pudo guardar; se restauró la configuración anterior.") from exc

    def _recover_locked(self) -> None:
        if not self.journal.exists():
            return
        try:
            data = json.loads(self.journal.read_text(encoding="utf-8"))
            if not isinstance(data, dict) or data.get("format") != "nova-deck-transaction" or data.get("version") != 1:
                raise ValueError("journal inválido")
            entries = data.get("entries")
            if not isinstance(entries, dict) or not entries or not set(entries) <= self.paths.keys():
                raise ValueError("destinos inválidos")
            restore = {}
            # Check ALL entries before reverting any: never clobber an external edit.
            for name, entry in entries.items():
                before = None if entry["before"] is None else b64decode(entry["before"], validate=True)
                old_hash = None if before is None else sha256(before).hexdigest()
                if old_hash != entry["before_hash"]:
                    raise ValueError("snapshot inválido")
                path = self.paths[name]
                current = path.read_bytes() if path.exists() else None
                current_hash = None if current is None else sha256(current).hexdigest()
                if current_hash not in {old_hash, entry["after_hash"]}:
                    raise ValueError("se detectó una modificación externa")
                if current_hash != old_hash:
                    restore[name] = before
            for name, before in restore.items():
                if before is None:
                    self.paths[name].unlink(missing_ok=True)
                else:
                    atomic_write_bytes(self.paths[name], before)
            self.journal.unlink()
        except Exception as exc:
            raise RecoveryError("Recuperación pendiente: no se modificará la configuración. Conserva backups y el journal privado; revisa el almacenamiento y solicita recuperación manual.") from exc
