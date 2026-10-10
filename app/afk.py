from __future__ import annotations

import logging
import random
from datetime import datetime, timezone
from threading import Event, Lock, Thread, current_thread
from time import monotonic
from typing import Callable


class AfkModeConflict(RuntimeError):
    pass


class AfkController:
    """Ejecuta F2 en el PC sin depender del ciclo de vida del navegador móvil."""

    def __init__(
        self,
        send_key: Callable[[str], None],
        *,
        min_delay_seconds: float = 210,
        max_delay_seconds: float = 270,
        logger: logging.Logger | None = None,
        force_test_mode: bool = False,
    ) -> None:
        self._send_key = send_key
        self._min_delay = min_delay_seconds
        self._max_delay = max_delay_seconds
        self._logger = logger or logging.getLogger("nova_deck.afk")
        self._lock = Lock()
        self._wake = Event()
        self._thread: Thread | None = None
        self._enabled = False
        self._test_mode = False
        self._next_run = 0.0
        self._last_run: str | None = None
        self._last_error: str | None = None
        self._force_test_mode = force_test_mode

    def start(self, *, test_mode: bool = False) -> dict:
        test_mode = test_mode or self._force_test_mode
        with self._lock:
            if self._enabled:
                if test_mode != self._test_mode:
                    raise AfkModeConflict("AFK ya está activo en otro modo. Detén el ciclo explícitamente antes de reiniciarlo en prueba o real.")
                return self._status_locked()
            if self._thread is not None and self._thread.is_alive():
                raise AfkModeConflict("AFK todavía se está deteniendo; espera y vuelve a intentar.")
            self._enabled = True
            self._test_mode = test_mode
            self._last_error = None
            self._schedule_locked()
            self._wake.clear()
            self._thread = Thread(target=self._run, name="nova-deck-afk", daemon=True)
            self._thread.start()
            status = self._status_locked()
        self._logger.info("Modo AFK activado (%s)", "prueba" if test_mode else "real")
        return status

    def stop(self) -> dict:
        with self._lock:
            self._enabled = False
            self._next_run = 0.0
            self._wake.set()
            thread = self._thread
        if thread and thread is not current_thread():
            thread.join(timeout=1)
            if thread.is_alive():
                raise RuntimeError("AFK todavía está terminando una acción; no se iniciará otro ciclo.")
        with self._lock:
            if self._thread is thread:
                self._thread = None
        self._logger.info("Modo AFK desactivado")
        return self.status()

    def status(self) -> dict:
        with self._lock:
            return self._status_locked()

    def configure_range(self, min_delay_seconds: int, max_delay_seconds: int) -> dict:
        if not 60 <= min_delay_seconds <= 1800 or not 60 <= max_delay_seconds <= 1800:
            raise ValueError("El rango AFK debe estar entre 60 y 1800 segundos.")
        if min_delay_seconds > max_delay_seconds:
            raise ValueError("El mínimo del rango AFK no puede ser mayor que el máximo.")
        with self._lock:
            self._min_delay = min_delay_seconds
            self._max_delay = max_delay_seconds
            if self._enabled:
                self._schedule_locked()
                self._wake.set()
            return self._status_locked()

    def configure_interval(self, interval_seconds: int) -> dict:
        """Compatibility helper for callers using the pre-range average setting."""
        return self.configure_range(
            max(60, interval_seconds - 30), min(1800, interval_seconds + 30)
        )

    def _status_locked(self) -> dict:
        remaining = max(0, int(round(self._next_run - monotonic()))) if self._enabled else 0
        return {
            "enabled": self._enabled,
            "test_mode": self._test_mode,
            "next_in_seconds": remaining,
            "last_run": self._last_run,
            "last_error": self._last_error,
            "min_delay_seconds": int(round(self._min_delay)),
            "max_delay_seconds": int(round(self._max_delay)),
            "interval_seconds": int(round((self._min_delay + self._max_delay) / 2)),
            "jitter_seconds": int(round((self._max_delay - self._min_delay) / 2)),
        }

    def _schedule_locked(self) -> None:
        self._next_run = monotonic() + random.uniform(self._min_delay, self._max_delay)

    def _run(self) -> None:
        while True:
            with self._lock:
                if not self._enabled:
                    return
                delay = max(0, self._next_run - monotonic())
            if self._wake.wait(delay):
                self._wake.clear()
                continue

            try:
                with self._lock:
                    if not self._enabled:
                        return
                    test_mode = self._test_mode
                if not test_mode:
                    self._send_key("F2")
                with self._lock:
                    self._last_run = datetime.now(timezone.utc).isoformat()
                    self._last_error = None
                self._logger.info("Modo AFK: F2 %s", "simulado" if test_mode else "enviado")
            except (ValueError, RuntimeError, OSError) as exc:
                with self._lock:
                    self._last_error = str(exc)
                self._logger.warning("Modo AFK: no se pudo enviar F2: %s", exc)
            finally:
                with self._lock:
                    if not self._enabled:
                        return
                    self._schedule_locked()
