"""Opt-in, local gRPC smoke check. Run with python -B -m tools.check_telemetry."""
import asyncio
from pathlib import Path
import platform
from tempfile import TemporaryDirectory

from tools.preview import isolated_preview


async def check(app):
    from app.services.telemetry import TelemetryService

    if not app.state.force_test_mode:
        raise RuntimeError("Se requiere TEST LOCK.")
    service = TelemetryService("demo")
    app.state.telemetry = service
    async with app.router.lifespan_context(app):
        first = None
        async with asyncio.timeout(10):
            while True:
                sample = service.snapshot(flight=True)
                if sample["status"] in {"ERROR", "UNAVAILABLE", "SCHEMA", "AUTH"}:
                    raise RuntimeError(f"Demo no disponible: {sample['status']}")
                if sample["source"] == "DEMO" and sample["status"] == "LIVE":
                    seq = int(sample["data"]["seq"])
                    if first is None:
                        first = seq
                    elif (seq > first and sample["count"] == 6 and "flight" in sample
                          and sample["flight"].calculated["speedChangeMps2"] is not None):
                        break
                await asyncio.sleep(.05)
        if sample["attempts"] != 1 or not sample["receivedAt"] or "speed" not in sample["data"]:
            raise RuntimeError("Lectura incompleta o conexión inestable.")
    final = service.snapshot()
    if final["status"] != "STOPPED" or final["data"]:
        raise RuntimeError("El servicio no cerró correctamente.")
    print(f"OK - DEMO - secuencias {first} -> {seq} - cálculo de vuelo - una conexión local - lector detenido")


if __name__ == "__main__":
    platform.system()  # Initialize Windows platform detection before preview lockdown.
    with TemporaryDirectory(prefix="nova-telemetry-check-") as directory:
        with isolated_preview(Path(directory)) as application:
            asyncio.run(check(application))
