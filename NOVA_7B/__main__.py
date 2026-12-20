import argparse
import asyncio
import getpass
from pathlib import Path
import secrets
import socket
import sys
import webbrowser

import uvicorn

from .telemetry import Instruments
from .sim import Simulation
from .panel import create_panel


async def launch(demo, key):
    token = secrets.token_urlsafe(32)
    link = Instruments(Path(__file__).resolve().parents[1], demo=demo)
    sim = Simulation() if demo else None
    mock, port = None,2942
    if demo:
        from NOVA_7A.nova7a.demo import start
        mock, port = await start(key,sim.stream)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        local = sock.getsockname()[1]
        panel = create_panel(link,local,token,sim)
        server = uvicorn.Server(uvicorn.Config(panel,log_level="error",access_log=False,
                    proxy_headers=False,ws_max_size=256, ws_max_queue=2,
                    timeout_graceful_shutdown=2, ws='websockets'))
        async def open_panel():
            while not server.started:
                await asyncio.sleep(.05)
            url = f"http://127.0.0.1:{local}/#{token}"
            print("Panel local listo. No compartas el enlace privado de esta sesión.")
            print("Si no se abre, copia este enlace en el navegador de este PC:",url)
            print("Para salir de NOVA 7B presiona Ctrl+C en esta ventana.",flush=True)
            await asyncio.to_thread(webbrowser.open,url)
        tasks = [asyncio.create_task(link.run(key,port)),asyncio.create_task(open_panel())]
        try:
            await server.serve(sockets=[sock])
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks,return_exceptions=True)
            if mock:
                await mock.stop(0)


def main():
    parser = argparse.ArgumentParser(description="NOVA 7B · Telemetría de solo lectura")
    parser.add_argument("--live",action="store_true",help="Usar el juego local en vez del simulador")
    args = parser.parse_args()
    if args.live:
        if not sys.stdin.isatty():
            raise SystemExit("Abre el lanzador en una consola local interactiva.")
        print("Activa Game Telemetry en Star Citizen. Mantén Local Only y Actions en No.")
        print("Usa la frase de telemetría del juego. Nunca escribas la contraseña de tu cuenta RSI.")
        key = getpass.getpass("Game Telemetry Passphrase (entrada oculta): ")
        if not (1<=len(key)<=128 and key.isascii() and key.isprintable()):
            raise SystemExit("La frase debe tener entre 1 y 128 caracteres ASCII imprimibles.")
    else:
        key = secrets.token_urlsafe()
        print("DEMOSTRACIÓN · Todos los datos son ficticios.")
    asyncio.run(launch(not args.live,key))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
