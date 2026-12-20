"""Servidor gRPC de prueba local con datos sintéticos. No inicia el juego."""
import asyncio
import math
import grpc
from .link import Frame, Catalog, Request, ListRequest, service, LIST, STREAM


def sample(i):
    f = Frame()
    f.header.sequence = i
    f.game.state = 3
    f.game.debug.fps = 91+math.sin(i/14)*4
    f.game.debug.network.ping_ms = 65+math.sin(i/32)*5
    f.game.debug.server.fps = 28
    a = f.actor.state
    a.locomotion, a.crew_role = 3,1
    a.operator_mode = 2 if (i//240)%2 == 0 else 11
    s = f.vehicle.state
    s.name, s.class_name = "Aegis Reclaimer", "AEGS_Reclaimer"
    s.health = .94
    s.shields.level = .82+.05*math.sin(i/55)
    s.lights_enabled = True
    s.flight.state.gear, s.flight.state.vtol = 1,1
    s.flight.instruments.speed = 128+math.cos(i/42)*23
    s.flight.instruments.hydrogen_fuel = .73
    s.flight.instruments.quantum_fuel = .58
    s.quantum_travel.state = 2
    return f


async def start(key, provider=None):
    async def verify(ctx):
        if dict(ctx.invocation_metadata()).get('authorization') != "Bearer "+key:
            await ctx.abort(grpc.StatusCode.UNAUTHENTICATED, "Autenticación inválida")

    async def stream(request, ctx):
        await verify(ctx)
        if provider:
            async for f in provider(ctx):
                yield f
            return
        i=0
        while True:
            yield sample(i)
            i+=1
            await asyncio.sleep(.05)

    async def listing(request, ctx):
        await verify(ctx)
        c=Catalog()
        for action in ('v_lights','v_toggle_landing_system','v_atc_request','v_set_salvage_mode',
                       'v_salvage_focus_fracture','v_open_all_doors'):
            c.actions.add(action_name=action)
        return c

    server = grpc.aio.server()
    server.add_generic_rpc_handlers((grpc.method_handlers_generic_handler(service.full_name,{
        STREAM:grpc.unary_stream_rpc_method_handler(stream,request_deserializer=Request.FromString,
                                                     response_serializer=Frame.SerializeToString),
        LIST:grpc.unary_unary_rpc_method_handler(listing,request_deserializer=ListRequest.FromString,
                                                 response_serializer=Catalog.SerializeToString)
    }),))
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()
    return server,port
