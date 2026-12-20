import asyncio
import secrets
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response

WEB = Path(__file__).parent / "web"
HEADERS = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
           "Referrer-Policy":"no-referrer", "X-Frame-Options":"DENY",
           "Content-Security-Policy":"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"}


def create_panel(link, port, token):
    app = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)
    host = "127.0.0.1:"+str(port)

    @app.get("/{asset:path}")
    async def static(asset: str):
        if asset not in ("","panel.js","panel.css"):
            return Response(status_code=404)
        return FileResponse(WEB / (asset or "index.html"),headers=HEADERS)

    @app.websocket("/live")
    async def live(ws: WebSocket):
        if (not ws.client or ws.client.host!="127.0.0.1" or
                ws.headers.get('host')!=host or ws.headers.get('origin')!='http://'+host):
            await ws.close()
            return
        await ws.accept()
        try:
            candidate = await asyncio.wait_for(ws.receive_text(), 4)
            if not candidate.isascii() or not secrets.compare_digest(candidate,token):
                await ws.close(1008)
                return
            while True:
                await ws.send_json(link.snapshot())
                await asyncio.sleep(.2)
        except (WebSocketDisconnect, OSError):
            pass
        except (TimeoutError, KeyError):
            await ws.close(1008)
    return app
