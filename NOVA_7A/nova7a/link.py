"""Cliente NOVA. Solo se enlazan los dos métodos de lectura del SDK de RSI."""
import asyncio
import json
import math
import time
from collections import deque
from pathlib import Path

import grpc
from google.protobuf import descriptor_pb2, descriptor_pool, message_factory

HERE = Path(__file__).resolve().parent
pool = descriptor_pool.DescriptorPool()
for file in descriptor_pb2.FileDescriptorSet.FromString((HERE / 'sdk.pb').read_bytes()).file:
    pool.Add(file)
service = pool.FindServiceByName("sc.game.telemetry.v1.GameTelemetryService")
STREAM, LIST = "TelemetryStream", "ListTriggerableActions"


def types(method):
    descriptor = service.methods_by_name[method]
    return tuple(message_factory.GetMessageClass(t) for t in
                 (descriptor.input_type, descriptor.output_type))


Request, Frame = types(STREAM)
ListRequest, Catalog = types(LIST)
PATH = "/" + service.full_name + "/"

# Solo se comparan nombres para el diagnóstico. No se despachan comandos.
SUGGESTIONS = {
    "landing-gear": "v_toggle_landing_system", "lights": "v_lights",
    "open-all-doors": "v_open_all_doors", "landing": "v_atc_request",
    "decouple": "v_ifcs_vector_decoupling_toggle", "star-map": "v_starmap",
    "mobiglas-open": "mobiglas", "mining-mode": "v_set_mining_mode",
    "extraction-mode": "v_toggle_mining_laser_type", "salvage-mode": "v_set_salvage_mode",
    "fracture-mode": "v_salvage_focus_fracture", "flashlight": "toggle_flashlight",
}


def profiles(root):
    path = root / "config" / "buttons.json"
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        result = []
        for p in data["profiles"]:
            ids = {b.get("id") for page in p["pages"] for b in page["buttons"]}
            result.append((str(p["name"])[:56], sorted(ids & SUGGESTIONS.keys())))
        return result
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []


def number(v, factor=1, *, minimum=-1e15, maximum=1e15):
    # Finite float sentinels aren't measurements. Check before scaling or
    # rounding: a negative fraction must not become a real 0% warning.
    if not math.isfinite(v) or not minimum <= v <= maximum:
        return None
    if factor == 100 and not 0 <= v <= 1:
        return None
    return round(v * factor, 1)


def enum(obj, key, prefix):
    kind = obj.DESCRIPTOR.fields_by_name[key].enum_type
    entry = kind.values_by_number.get(getattr(obj, key))
    return entry.name.removeprefix(prefix) if entry else 'UNKNOWN'


def summarize(f):
    """Lista explícita de campos. Nunca se serializa un frame completo hacia la web."""
    if not f.HasField('header') or not f.HasField('game'):
        raise ValueError("Faltan campos esenciales")
    g = f.game
    out = dict(seq=str(f.header.sequence), game=enum(g,'state','GAME_STATE_'), menu=g.menu_open)
    if g.HasField("debug"):
        debug = g.debug
        out["fps"] = number(debug.fps, minimum=0)
        if debug.HasField("server"):
            out["server"] = number(debug.server.fps, minimum=0)
        if debug.HasField("network"):
            out.update(ping=number(debug.network.ping_ms, minimum=0),
                       loss=number(debug.network.packet_loss_percent, minimum=0, maximum=100))
    if f.actor.HasField("state"):
        a = f.actor.state
        out.update(motion=enum(a,"locomotion","ACTOR_LOCOMOTION_STATE_"),
                   mode=enum(a,"operator_mode","ACTOR_OPERATOR_MODE_") if a.HasField("operator_mode") else None)
    if not f.vehicle.HasField("state"):
        return out
    s = f.vehicle.state
    out.update(ship=(s.name or s.class_name)[:80], lights=s.lights_enabled)
    if s.HasField("health"):
        out["health"] = number(s.health, 100)
    if s.HasField("shields"):
        out["shields"] = number(s.shields.level,100)
    if s.flight.HasField("instruments"):
        i = s.flight.instruments
        out.update(speed=number(i.speed, minimum=0), h2=number(i.hydrogen_fuel,100),
                   qt=number(i.quantum_fuel,100) if i.HasField('quantum_fuel') else None)
    for name in ('gear','vtol'):
        if s.flight.state.HasField(name):
            out[name] = enum(s.flight.state,name,'VEHICLE_COMPONENT_DEPLOYMENT_STATE_')
    if s.HasField('quantum_travel'):
        q = s.quantum_travel
        out["drive"] = enum(q,"state","QUANTUM_TRAVEL_STATE_")
        if q.HasField('eta_seconds'):
            out['eta'] = number(q.eta_seconds, minimum=0)
    return out


class Link:
    def __init__(self, root, *, demo=False, stale_after=3., clock=time.monotonic):
        self.demo = demo
        self.clock, self.stale_after = clock, stale_after
        self.local = profiles(root)
        self.attempts = 0
        self.total = 0
        self.reset("STARTING")

    def reset(self, status):
        self.status = status
        self.data = {}
        self.catalog = None
        self.matches = []
        self.samples = deque(maxlen=120)

    def process(self, frame):
        now = self.clock()
        summary = summarize(frame)
        if self.samples and now - self.samples[-1] >= self.stale_after:
            raise TimeoutError
        if summary["seq"] == self.data.get("seq"):
            return
        self.data = summary
        self.status = "LIVE"
        self.total += 1
        self.samples.append(now)
        while len(self.samples)>2 and now-self.samples[0]>2:
            self.samples.popleft()

    def snapshot(self):
        age = self.clock()-self.samples[-1] if self.samples else None
        stale = age is not None and age >= self.stale_after
        dt = self.samples[-1]-self.samples[0] if self.samples else 0
        return dict(source="DEMO" if self.demo else "SC", status="STALE" if stale else self.status,
                    data={} if stale else self.data, total=self.total, attempts=self.attempts,
                    age=round(age*1000) if age is not None else None,
                    hz=round((len(self.samples)-1)/dt,1) if dt and not stale else None,
                    count=self.catalog, matches=self.matches,
                    config="absent" if self.local is None else ("ok" if self.local else "unknown"))

    async def inspect(self, channel, auth):
        rpc = channel.unary_unary(PATH+LIST, request_serializer=ListRequest.SerializeToString,
                                    response_deserializer=Catalog.FromString)
        try:
            response = await rpc(ListRequest(), metadata=auth, timeout=2)
        except grpc.aio.AioRpcError:
            return  # El catálogo es opcional. La lectura sigue sin permiso de acciones.
        names = {a.action_name for a in response.actions if a.action_name}
        self.catalog = len(names)
        self.matches = [dict(name=name, hits=[k for k in ids if SUGGESTIONS[k] in names])
                        for name, ids in (self.local or [])]

    async def receive(self, channel, auth):
        rpc = channel.unary_stream(PATH+STREAM, request_serializer=Request.SerializeToString,
                                   response_deserializer=Frame.FromString)
        call = rpc(Request(), metadata=auth)
        check = None
        try:
            while True:
                frame = await asyncio.wait_for(call.read(), self.stale_after if check else 6.)
                if frame is grpc.aio.EOF:
                    return
                self.process(frame)
                if check is None:
                    check = asyncio.create_task(self.inspect(channel,auth))
        finally:
            call.cancel()
            if check is not None:
                check.cancel()
                await asyncio.gather(check, return_exceptions=True)

    async def run(self, key, port=2942):
        auth = (("authorization", "Bearer "+key),)
        delay = 1
        while True:
            self.attempts += 1
            self.reset("CONNECTING")
            before = self.total
            reason = "OFFLINE"
            try:
                async with grpc.aio.insecure_channel("127.0.0.1:"+str(port),
                       options=(("grpc.enable_http_proxy",0),("grpc.enable_retries",0))) as channel:
                    await self.receive(channel, auth)
            except grpc.aio.AioRpcError as error:
                if error.code() in (grpc.StatusCode.UNAUTHENTICATED, grpc.StatusCode.PERMISSION_DENIED):
                    self.reset("DENIED" if error.code() == grpc.StatusCode.PERMISSION_DENIED else "AUTH")
                    return
                if error.code() == grpc.StatusCode.UNIMPLEMENTED:
                    self.reset("SCHEMA")
                    return
                if error.code() == grpc.StatusCode.RESOURCE_EXHAUSTED:
                    reason = "LIMIT"
                    delay = max(2,delay)
            except TimeoutError:
                reason = "STALE"
            except ValueError:
                self.reset("SCHEMA")
                return
            self.reset(reason)
            if self.total != before and reason != "LIMIT":
                delay = 1
            await asyncio.sleep(delay)
            delay = min(delay*2,15)
