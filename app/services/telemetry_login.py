"""PC-only LIVE setup. No network-facing interface, disk settings or secret logs."""
from __future__ import annotations

import ctypes as ct
from ctypes import wintypes as win

TARGET = "NOVA-DECK-SC/Telemetry"
GENERIC = 1
LOCAL_MACHINE = 2  # current Windows user, no roaming
NOT_FOUND = 1168


class _Credential(ct.Structure):
    _fields_ = [
        ("Flags", win.DWORD), ("Type", win.DWORD), ("TargetName", win.LPWSTR),
        ("Comment", win.LPWSTR), ("LastWritten", win.FILETIME),
        ("CredentialBlobSize", win.DWORD), ("CredentialBlob", ct.c_void_p),
        ("Persist", win.DWORD), ("AttributeCount", win.DWORD),
        ("Attributes", ct.c_void_p), ("TargetAlias", win.LPWSTR), ("UserName", win.LPWSTR),
    ]


class WindowsVault:
    """Access exactly one generic credential, never enumerate the user's vault."""
    target = TARGET

    def __init__(self):
        api = ct.WinDLL("advapi32", use_last_error=True)
        pointer = ct.POINTER(_Credential)
        api.CredReadW.argtypes = [win.LPCWSTR, win.DWORD, win.DWORD, ct.POINTER(pointer)]
        api.CredWriteW.argtypes = [pointer, win.DWORD]
        api.CredDeleteW.argtypes = [win.LPCWSTR, win.DWORD, win.DWORD]
        api.CredFree.argtypes = [ct.c_void_p]
        api.CredFree.restype = None
        self.api = api

    def read(self):
        ptr = ct.POINTER(_Credential)()
        if not self.api.CredReadW(self.target, GENERIC, 0, ct.byref(ptr)):
            if ct.get_last_error() == NOT_FOUND:
                return None
            raise OSError("No se pudo abrir la credencial de NOVA.")
        try:
            item = ptr.contents
            if not item.CredentialBlob or not 1 <= item.CredentialBlobSize <= 128:
                raise OSError("Credencial no válida.")
            try:
                return ct.string_at(item.CredentialBlob, item.CredentialBlobSize).decode("ascii")
            except UnicodeError:
                raise OSError("Credencial no válida.") from None
        finally:
            self.api.CredFree(ptr)

    def save(self, key):
        blob = ct.create_string_buffer(normalize(key).encode("ascii"))
        try:
            item = _Credential(Type=GENERIC, TargetName=self.target, UserName="Telemetry",
                               Persist=LOCAL_MACHINE, CredentialBlobSize=len(blob) - 1,
                               CredentialBlob=ct.addressof(blob))
            if not self.api.CredWriteW(ct.byref(item), 0):
                raise OSError("Windows no pudo guardar la credencial.")
        finally:
            ct.memset(ct.addressof(blob), 0, len(blob))

    def forget(self):
        if not self.api.CredDeleteW(self.target, GENERIC, 0) and ct.get_last_error() != NOT_FOUND:
            raise OSError("Windows no pudo eliminar la credencial.")


def normalize(raw):
    # Do not collapse internal spaces, change case or discard embedded controls.
    key = raw.strip(" \r\n\t\u00a0\u200b\ufeff")
    if not key:
        raise ValueError("Introduce la frase de telemetría que muestra el juego.")
    if len(key) > 128 or not key.isascii() or not key.isprintable():
        raise ValueError("Hay caracteres no válidos o más de 128 caracteres. Copia solo la frase.")
    return key


MESSAGES = {
    "OK": "Lectura confirmada. Pulsa Conectar para abrir NOVA.",
    "AUTH": "El juego rechazó la frase. Copia la última generada y vuelve a probar.",
    "DENIED": "Permiso denegado. Revisa Local Services Access y Game Telemetry en el juego.",
    "OFFLINE": "Sin conexión. Abre el juego en este PC y activa Game Telemetry.",
    "LIMIT": "El juego limitó los intentos. Espera unos segundos y vuelve a probar.",
    "TIMEOUT": "No llegaron lecturas a tiempo. Comprueba el juego y vuelve a probar.",
    "SCHEMA": "Datos incompatibles. Comprueba las versiones del juego y de NOVA.",
    "MISSING": "Falta el lector de telemetría. Reinstala NOVA con el instalador completo.",
    "ERROR": "No se pudo comprobar la telemetría. Revisa el servicio local y vuelve a probar.",
}


def probe(key, *, port=2942):
    """Read one frame on loopback. Close this stream before starting the MFD reader."""
    try:
        import grpc
        from NOVA_7A.nova7a.link import Frame, PATH, Request, STREAM
    except (ImportError, OSError):
        return "MISSING"
    try:
        with grpc.insecure_channel(f"127.0.0.1:{port}", options=(
            ("grpc.enable_http_proxy", 0), ("grpc.enable_retries", 0),
        )) as channel:
            rpc = channel.unary_stream(PATH + STREAM, request_serializer=Request.SerializeToString,
                                       response_deserializer=Frame.FromString)
            call = rpc(Request(), metadata=(("authorization", "Bearer " + key),), timeout=6)
            try:
                frame = next(call, None)
                if frame is None:
                    return "OFFLINE"
                return "OK" if frame.HasField("header") and frame.HasField("game") else "SCHEMA"
            finally:
                call.cancel()
    except grpc.RpcError as exc:
        return {
            grpc.StatusCode.UNAUTHENTICATED: "AUTH", grpc.StatusCode.PERMISSION_DENIED: "DENIED",
            grpc.StatusCode.RESOURCE_EXHAUSTED: "LIMIT", grpc.StatusCode.DEADLINE_EXCEEDED: "TIMEOUT",
            grpc.StatusCode.UNAVAILABLE: "OFFLINE", grpc.StatusCode.UNIMPLEMENTED: "SCHEMA",
        }.get(exc.code(), "ERROR")
