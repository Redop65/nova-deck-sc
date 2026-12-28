"""Optional in-process reader. Only the FastAPI event loop owns this service."""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import datetime, timezone
import getpass
import logging
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory
from time import time_ns
import warnings

from app.services.missions import MissionTracker

LOGGER = logging.getLogger("nova_deck.telemetry")
MODES = ("off", "demo", "live")


def live_passphrase() -> str | None:
    if sys.platform == "win32":
        try:
            import tkinter
            from app.telemetry_dialog import prompt
        except ImportError:
            LOGGER.warning("Falta la interfaz gráfica. Reinstala NOVA o usa Python con Tcl/Tk.")
        else:
            try:
                return prompt()
            except (tkinter.TclError, OSError):
                LOGGER.warning("No se pudo abrir la ventana local de telemetría.")
        print("Entrada alternativa por consola, sin guardado.")
    return console_passphrase()


def console_passphrase() -> str | None:
    """Local interactive input only. Refuse getpass's echoing fallback."""
    if not sys.stdin or not sys.stdin.isatty():
        return None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            from app.services.telemetry_login import normalize
            return normalize(getpass.getpass("Game Telemetry Passphrase (no es tu contraseña RSI): "))
    except (EOFError, OSError, ValueError, getpass.GetPassWarning):
        return None


def _make_reader(demo: bool):
    # The standalone 7A diagnostic probes <root>/config/buttons.json once.
    # Give the original package an empty root, never the user's directory.
    from NOVA_7B.telemetry import Instruments
    from app.mfd.cockpits import ship_id
    from app.services.flight_computer import FlightComputer
    from app.services.flight_reader import read_flight

    class Reader(Instruments):
        waiting = False

        def __init__(self, *args, **kwargs):
            self.missions = MissionTracker()
            super().__init__(*args, **kwargs)

        def reset(self, status):
            if status in {"OFFLINE", "STALE", "LIMIT"} and not self.waiting:
                LOGGER.warning("Sin lecturas de telemetría (%s). Se reintentará automáticamente.", status)
                self.waiting = True
            super().reset(status)
            self.missions.reset()
            self.flight = FlightComputer()
            self.received_at = None

        def process(self, frame):
            previous = self.total
            super().process(frame)
            if previous != self.total:
                try:
                    read_flight(self.flight, frame, self.data, self.samples[-1])
                except Exception:
                    # A schema or calculation error must not disrupt existing instruments.
                    self.flight.reset()
                    if not getattr(self, "flight_error", False):
                        LOGGER.warning("Cálculos de vuelo no disponibles. El lector continúa.")
                    self.flight_error = True
                else:
                    self.flight_error = False
                self.identity = None
                if frame.vehicle.HasField("state"):
                    state = frame.vehicle.state
                    self.identity = (state.class_name, state.type)
                    # A custom display name can mask a supported vehicle class in 7A.
                    model = ship_id(frame.vehicle.state.class_name)
                    if model:
                        self.data["ship"] = model
                if self.received_at is None:
                    self.waiting = False
                    LOGGER.info("Recibiendo telemetría %s.", "simulada" if demo else "del juego")
                self.received_at = datetime.now(timezone.utc).isoformat()
                try:
                    if self.data.get("game") == "IN_GAME":
                        self.missions.observe(frame, self.received_at)
                    else:
                        self.missions.reset()
                except Exception:
                    # Older SDKs must not block flight instruments.
                    self.missions.reset()
                    if not getattr(self, "mission_error", False):
                        LOGGER.warning("Contrato no disponible. El lector continúa sin datos de misión.")
                        self.mission_error = True

    with TemporaryDirectory(prefix="nova-reader-") as empty:
        return Reader(Path(empty), demo=demo)


async def _start_simulator(key: str, scene: str):
    from NOVA_7A.nova7a.demo import start
    from NOVA_7B.sim import Simulation

    simulation = Simulation()
    simulation.select(scene)
    return await start(key, simulation.stream)


class TelemetryService:
    """One optional stream per application, independent of profiles and actions."""

    def __init__(self, mode: str = "off", *, passphrase: str | None = None, demo_scene: str = "vuelo"):
        if mode not in MODES:
            raise ValueError("Modo de telemetría desconocido.")
        if demo_scene != "vuelo" and (mode != "demo" or demo_scene != "quantum"):
            raise ValueError("La escena Quantum requiere telemetría DEMO.")
        self._demo_scene = demo_scene
        self._mode = mode
        self._passphrase = passphrase if mode == "live" else None
        self._reader = None
        self._task: asyncio.Task | None = None
        self._status = "DISABLED" if mode == "off" else "STOPPED"

    @property
    def enabled(self) -> bool:
        """Session capability, independent of the current connection status."""
        return self._mode != "off"

    @property
    def vehicle_identity(self):
        return getattr(self._reader, "identity", None)

    def mission_view(self, *, text=False):
        tracker = getattr(self._reader, "missions", None)
        return tracker.project(text=text, now_ms=time_ns() // 1_000_000) if tracker else {}

    @property
    def collector(self):
        tracker = getattr(self._reader, "missions", None)
        return tracker.collector if tracker else None

    def snapshot(self, *, flight=False) -> dict:
        """Return a detached, filtered view. Call from the owning event loop."""
        view = self._reader.snapshot() if self._reader is not None else {}
        status = view.get("status", self._status)
        live = status == "LIVE"
        result = {
            "source": {"off": "NONE", "demo": "DEMO", "live": "SC"}[self._mode],
            "status": status,
            "receivedAt": self._reader.received_at if live else None,
            "data": deepcopy(view["data"]) if live else {},
            "total": view.get("total", 0),
            "attempts": view.get("attempts", 0),
            "age": view.get("age"),
            "hz": view.get("hz") if live else None,
            "count": view.get("count") if live else None,
        }
        if flight and live:
            computer = getattr(self._reader, "flight", None)
            if (computer and computer.report and view.get("age") is not None
                    and 0 <= view["age"] < computer.MAX_GAP_MS):
                result["flight"] = deepcopy(computer.report)
        return result

    def start(self) -> None:
        if self._mode == "off" or self._task is not None:
            return
        key, self._passphrase = self._passphrase, None
        if self._mode == "demo":
            key = secrets.token_urlsafe()
        elif not (isinstance(key, str) and 1 <= len(key) <= 128 and key.isascii() and key.isprintable()):
            self._status = "AUTH"
            LOGGER.warning("Telemetría inactiva. Falta una frase válida en la consola local.")
            return
        self._status = "STARTING"
        self._task = asyncio.create_task(self._run(key), name="nova-telemetry")

    async def _run(self, key: str) -> None:
        simulator = None
        try:
            demo = self._mode == "demo"
            # Only imports and local setup run off-loop. gRPC calls and the
            # reader's mutable state stay on the application's asyncio loop.
            self._reader = await asyncio.to_thread(_make_reader, demo)
            port = 2942
            if demo:
                # If shutdown races server.start(), acquire the server handle
                # before leaving so finally can also close its loopback port.
                starting = asyncio.create_task(_start_simulator(key, self._demo_scene))
                try:
                    simulator, port = await asyncio.shield(starting)
                except asyncio.CancelledError:
                    simulator, _ = await starting
                    raise
            LOGGER.info("Telemetría %s iniciada en solo lectura.", self._mode)
            await self._reader.run(key, port)
            self._status = self._reader.status if self._reader.status in {"AUTH", "DENIED", "SCHEMA"} else "OFFLINE"
            LOGGER.warning("Telemetría detenida (%s). Revisa la frase, permisos o versión del SDK.", self._status)
        except (ImportError, FileNotFoundError):
            self._status = "UNAVAILABLE"
            LOGGER.warning("Telemetría no disponible. Revisa NOVA_7A, NOVA_7B y requirements-telemetry.txt.")
        except Exception:
            # Never forward SDK exceptions, metadata, credentials or frames to logs.
            self._status = "ERROR"
            LOGGER.error("Error del lector de telemetría. NOVA sigue funcionando sin lecturas.")
        finally:
            self._reader = None
            if simulator is not None:
                await simulator.stop(0)

    async def stop(self) -> None:
        self._passphrase = None
        task = self._task
        if task is None:
            return
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        self._task = None
        self._status = "STOPPED"
