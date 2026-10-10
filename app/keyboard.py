from __future__ import annotations

from dataclasses import dataclass
from threading import Lock, local

from app.cancellation import Cancellation


ALIASES = {
    "ALT": "alt",
    # AltGr is exposed by pynput as a separate key. Star Citizen commonly
    # labels the Spanish Ñ key as a semicolon, so both need explicit handling.
    # Key.alt_r sets the Windows extended-key flag. Key.alt_gr has the same
    # virtual key but omits that flag, which some games read as left Alt.
    "ALTGR": "alt_r",
    "ALT_GR": "alt_r",
    "ALT GR": "alt_r",
    "ALTRIGHT": "alt_r",
    "ALT_RIGHT": "alt_r",
    "RIGHTALT": "alt_r",
    "RIGHT ALT": "alt_r",
    "CTRL": "ctrl",
    "CONTROL": "ctrl",
    "SHIFT": "shift",
    "WIN": "cmd",
    "WINDOWS": "cmd",
    "ENTER": "enter",
    "RETURN": "enter",
    "ESC": "esc",
    "ESCAPE": "esc",
    "SPACE": "space",
    "TAB": "tab",
    "BACKSPACE": "backspace",
    "DELETE": "delete",
    "DEL": "delete",
    "INSERT": "insert",
    "HOME": "home",
    "END": "end",
    "PAGEUP": "page_up",
    "PAGEDOWN": "page_down",
    "UP": "up",
    "DOWN": "down",
    "LEFT": "left",
    "RIGHT": "right",
}

# Star Citizen reads the physical US-semicolon position (scan code 0x27)
# instead of the localized character. On Spanish keyboards that position is Ñ.
PHYSICAL_KEY_ALIASES = {
    "Ñ": ("oem_semicolon", 0x27),
    "SEMICOLON": ("oem_semicolon", 0x27),
}


@dataclass(frozen=True)
class ParsedKey:
    name: str
    is_special: bool
    scan_code: int | None = None


def parse_combo(combo: str) -> list[ParsedKey]:
    parts = [part.strip() for part in combo.split("+")]
    if not parts or any(not part for part in parts):
        raise ValueError("La combinación contiene una tecla vacía.")
    if len(parts) > 5:
        raise ValueError("La combinación admite un máximo de 5 teclas.")

    parsed: list[ParsedKey] = []
    for raw in parts:
        upper = raw.upper()
        if upper in ALIASES:
            parsed.append(ParsedKey(ALIASES[upper], True))
        elif upper in PHYSICAL_KEY_ALIASES:
            name, scan_code = PHYSICAL_KEY_ALIASES[upper]
            parsed.append(ParsedKey(name, False, scan_code))
        elif upper.startswith("F") and upper[1:].isdigit() and 1 <= int(upper[1:]) <= 24:
            parsed.append(ParsedKey(upper.lower(), True))
        elif len(raw) == 1:
            parsed.append(ParsedKey(raw.lower(), False))
        else:
            raise ValueError(f"Tecla no soportada: {raw}")
    return parsed


def press_and_release(keyboard, keys, wait, failed_release=None):
    """Inert-testable primitive; release all own keys even after one failure."""
    pressed = []
    release_errors = []
    try:
        for index, key in enumerate(keys):
            wait(0)
            pressed.append(key)  # press may raise after reaching the OS
            keyboard.press(key)
            if index < len(keys) - 1:
                wait(0.025)
        wait(None)
    finally:
        for key in reversed(pressed):
            try:
                keyboard.release(key)
            except Exception:
                release_errors.append(key)
                if failed_release is not None:
                    failed_release(key)
        if release_errors:
            raise RuntimeError("No se pudieron liberar todas las teclas propias; cancela acciones para reintentar la liberación.")


class KeyboardSender:
    def __init__(self, cancellation: Cancellation | None = None, *, force_test_mode=False) -> None:
        self._lock = Lock()
        self.cancellation = cancellation or Cancellation()
        self._context = local()
        self._unreleased = []
        self._force_test_mode = force_test_mode

    def _wait(self, seconds):
        token = self._context.token
        Cancellation.check(token)
        token.wait(seconds)
        Cancellation.check(token)

    def send(self, combo: str, hold_ms: int = 0) -> None:
        parse_combo(combo)
        if self._force_test_mode:
            return
        token = self.cancellation.token()
        with self._lock:
            Cancellation.check(token)
            self._context.token = token
            self._send_locked(combo, hold_ms)

    def send_sequence(self, steps: list[dict]) -> None:
        # Validate every step before any output, including direct service calls.
        for step in steps:
            parse_combo(step["keys"])
        if self._force_test_mode:
            return
        token = self.cancellation.token()
        with self._lock:
            Cancellation.check(token)
            self._context.token = token
            for index, step in enumerate(steps):
                Cancellation.check(token)
                self._send_locked(step["keys"], int(step.get("hold_ms", 0)))
                if index < len(steps) - 1:
                    delay_ms = int(step.get("delay_after_ms", 0))
                    if delay_ms > 0:
                        self._wait(delay_ms / 1000)

    def drain(self, timeout=2):
        if not self._lock.acquire(timeout=timeout):
            raise RuntimeError("El teclado todavía está terminando una acción; la salida permanece bloqueada.")
        try:
            remaining = []
            for keyboard, key in self._unreleased:
                try:
                    keyboard.release(key)
                except Exception:
                    remaining.append((keyboard, key))
            self._unreleased = remaining
            if remaining:
                raise RuntimeError("Hay teclas propias cuya liberación no se pudo confirmar; la salida permanece bloqueada.")
        finally:
            self._lock.release()

    def _remember_unreleased(self, keyboard, key):
        self._unreleased.append((keyboard, key))
        self.cancellation.block()

    def _send_locked(self, combo: str, hold_ms: int = 0) -> None:
        parsed = parse_combo(combo)
        try:
            from pynput.keyboard import Controller, Key, KeyCode
        except ImportError as exc:
            raise RuntimeError("pynput no está instalado.") from exc

        keys = []
        for item in parsed:
            if item.scan_code is not None:
                # KEYEVENTF_SCANCODE (0x0008) makes SendInput use the physical
                # key position. VK_OEM_1 is supplied only as descriptive data;
                # Windows ignores it while the scan-code flag is present.
                keys.append(KeyCode.from_vk(0xBA, _scan=item.scan_code, _flags=0x0008))
            elif item.is_special:
                try:
                    keys.append(getattr(Key, item.name))
                except AttributeError as exc:
                    raise ValueError(f"Tecla no disponible: {item.name}") from exc
            else:
                keys.append(item.name)

        keyboard = Controller()
        press_and_release(
            keyboard, keys,
            lambda seconds: self._wait(max(0.025, hold_ms / 1000) if seconds is None else seconds),
            lambda key: self._remember_unreleased(keyboard, key),
        )
