"""Cancellation generations shared by keyboard, OBS and explicit PC stop."""
from threading import Event, Lock, local
from contextlib import contextmanager


class ActionCancelled(RuntimeError):
    pass


class Cancellation:
    def __init__(self):
        self._lock = Lock()
        self._token = Event()
        self._blocked = False
        self._context = local()

    def token(self):
        with self._lock:
            if self._blocked:
                raise ActionCancelled("Salida detenida; completa la cancelación antes de enviar nuevas acciones.")
            token = getattr(self._context, "token", None) or self._token
            self.check(token)
            return token

    @contextmanager
    def request_token(self, token):
        previous = getattr(self._context, "token", None)
        self._context.token = token
        try:
            self.check(token)
            yield
        finally:
            self._context.token = previous

    @staticmethod
    def check(token):
        if token.is_set():
            raise ActionCancelled("Acción cancelada; no se ejecutarán los pasos pendientes.")

    def block(self):
        with self._lock:
            self._blocked = True
            self._token.set()

    def resume(self):
        with self._lock:
            self._token = Event()
            self._blocked = False

    @property
    def blocked(self):
        with self._lock:
            return self._blocked
