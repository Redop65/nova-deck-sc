import asyncio
import secrets
import json
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response
from NOVA_7A.nova7a.panel import HEADERS

WEB=Path(__file__).parent/'web'
DECK='http://127.0.0.1:8765'
SECURITY={**HEADERS,"Content-Security-Policy":HEADERS["Content-Security-Policy"]+
          "; frame-src "+DECK+"; img-src 'self' data:"}


class LocalOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def deck_ready():
    try:
        with build_opener(ProxyHandler({}),LocalOnly()).open(DECK+'/api/status',timeout=1) as r:
            data=json.loads(r.read(65536))
        if data.get('ok') is True and 'configuration' in data and type(data.get('force_test_mode')) is bool:
            return 'test' if data['force_test_mode'] else 'normal'
    except (OSError,ValueError,AttributeError):
        pass
    return 'missing'


def create_panel(link, port, token, sim=None):
    app=FastAPI(openapi_url=None,docs_url=None,redoc_url=None)
    host='127.0.0.1:'+str(port)

    @app.get("/{asset:path}")
    async def static(asset:str):
        if asset not in ('','panel.css','panel.js'):
            return Response(status_code=404)
        return FileResponse(WEB/(asset or 'index.html'),headers=SECURITY)

    @app.websocket("/live")
    async def live(ws:WebSocket):
        if (not ws.client or ws.client.host!='127.0.0.1' or ws.headers.get('host')!=host or
                ws.headers.get('origin')!='http://'+host):
            await ws.close()
            return
        await ws.accept()
        task=None
        try:
            candidate=await asyncio.wait_for(ws.receive_text(),4)
            if not candidate.isascii() or not secrets.compare_digest(candidate,token):
                await ws.close(1008)
                return
            deck=''
            async def inputs():
                nonlocal deck
                while True:
                    message=await ws.receive_text()
                    if sim and message.startswith('scene/'):
                        sim.select(message[6:])
                    elif message=='deck':
                        deck=await asyncio.to_thread(deck_ready)
                    else:
                        return
                    await asyncio.sleep(.08)
            task=asyncio.create_task(inputs())
            while not task.done():
                packet=link.snapshot()
                packet.pop("matches",None)
                packet['scene']=sim.scene if sim else None
                packet['deck']=deck
                deck=''
                await ws.send_json(packet)
                await asyncio.sleep(.2)
            await task
            await ws.close(1008)
        except (WebSocketDisconnect,OSError):
            pass
        except (TimeoutError,KeyError):
            await ws.close(1008)
        finally:
            if task:
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)
    return app
