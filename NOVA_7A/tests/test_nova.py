import asyncio
import json
from pathlib import Path
import tempfile
import unittest

import grpc
import uvicorn
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from nova7a import demo
from nova7a.link import Link, Frame, summarize, profiles
from nova7a.panel import create_panel


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root=Path(folder.name)
        self.state=Link(self.root)

    def test_menu_without_actor(self):
        frame = Frame()
        frame.header.sequence=0
        frame.game.state=1
        self.state.process(frame)
        self.assertEqual(self.state.status,'LIVE')
        self.assertNotIn('ship',self.state.data)
        self.assertEqual(self.state.data['game'],'FRONT_END')

    def test_vanish_on_exit(self):
        self.state.process(demo.sample(0))
        f=demo.sample(1)
        f.ClearField('vehicle')
        f.actor.state.locomotion=1
        self.state.process(f)
        self.assertNotIn('speed',self.state.data)
        self.assertEqual(self.state.data['motion'],'ON_FOOT')

    def test_no_sensitive_fields(self):
        frame=demo.sample(15)
        frame.actor.state.player_name='secret'
        frame.actor.state.uec_balance=934567
        frame.game.debug.shard_id='secret'
        frame.actor.state.location.hierarchy.add(display_name='secret')
        self.state.process(frame)
        self.assertNotIn('secret',json.dumps(self.state.snapshot()))
        self.assertNotIn('934567',json.dumps(self.state.snapshot()))

    def test_zero_vs_missing_and_nan(self):
        f=demo.sample(0)
        f.vehicle.state.flight.instruments.ClearField('quantum_fuel')
        f.vehicle.state.health=0
        f.vehicle.state.flight.instruments.speed=float('nan')
        data=summarize(f)
        self.assertEqual(data['health'],0)
        self.assertIsNone(data['qt'])
        self.assertIsNone(data['speed'])
        json.dumps(data,allow_nan=False)

    def test_unknown_mode(self):
        f=demo.sample(1)
        f.actor.state.operator_mode=999
        self.assertEqual(summarize(f)['mode'],'UNKNOWN')

    def test_duplicate_and_stale(self):
        now=[0.]
        self.state.clock=lambda:now[0]
        self.state.process(demo.sample(20))
        now[0]=1.
        self.state.process(demo.sample(20))
        self.assertEqual(self.state.total,1)
        now[0]=3.2
        self.assertEqual(self.state.snapshot()['data'],{})
        self.assertRaises(TimeoutError,self.state.process,demo.sample(20))

    def test_missing_header(self):
        self.assertRaises(ValueError,self.state.process,Frame())

    def test_unknown_format_unchanged(self):
        (self.root/'config').mkdir()
        path=self.root/'config/buttons.json'
        path.write_text('{broken')
        self.assertEqual(profiles(self.root),[])
        self.assertEqual(path.read_text(),'{broken')

    def test_estimated_hz(self):
        self.state.clock=lambda:0
        self.state.process(demo.sample(1))
        self.state.clock=lambda:.05
        self.state.process(demo.sample(2))
        self.assertEqual(self.state.snapshot()['hz'],20)


async def until(check,seconds=3):
    async with asyncio.timeout(seconds):
        while not check():
            await asyncio.sleep(.01)


class TransportTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root=tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root=Path(root.name)
        (self.root/'config').mkdir()
        (self.root/'config/buttons.json').write_text(json.dumps({'profiles':[
            {'name':'Test','pages':[{'buttons':[{'id':'lights'},{'id':'other'}]}]}]}))
        self.link=Link(self.root,demo=True,stale_after=.25)
        self.key='Key1'

    async def begin(self,provider=None,key='Key1'):
        server,port=await demo.start(self.key,provider)
        self.addAsyncCleanup(server.stop,0)
        task=asyncio.create_task(self.link.run(key,port))
        async def shutdown():
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)
        self.addAsyncCleanup(shutdown)
        return task

    async def test_real_grpc_and_catalog(self):
        await self.begin()
        await until(lambda:self.link.total>=3 and self.link.catalog is not None)
        self.assertEqual(self.link.data['ship'],'Aegis Reclaimer')
        self.assertEqual(self.link.catalog,6)
        self.assertEqual(self.link.matches,[{'name':'Test','hits':['lights']}])
        self.assertNotIn(self.key,json.dumps(self.link.snapshot()))

    async def test_bad_key_stops(self):
        t=await self.begin(key='bad')
        await asyncio.wait_for(t,2)
        self.assertEqual((self.link.status,self.link.attempts),('AUTH',1))

    async def test_revoke_clears(self):
        async def disconnect(ctx):
            yield demo.sample(1)
            await asyncio.sleep(.06)
            await ctx.abort(grpc.StatusCode.UNAUTHENTICATED,'invalid')
        t=await self.begin(disconnect)
        await asyncio.wait_for(t,2)
        self.assertEqual(self.link.total,1)
        self.assertEqual(self.link.status,'AUTH')
        self.assertEqual(self.link.data,{})

    async def test_freeze(self):
        async def freeze(ctx):
            yield demo.sample(1)
            await asyncio.sleep(6)
        await self.begin(freeze)
        await until(lambda:self.link.status=='STALE')
        self.assertEqual(self.link.data,{})

    async def test_resume(self):
        async def disconnect(ctx):
            yield demo.sample(0)
            await asyncio.sleep(.06)
        await self.begin(disconnect)
        await until(lambda:self.link.status=='OFFLINE')
        self.assertFalse(self.link.data)
        await until(lambda:self.link.total>=2)
        self.assertEqual(self.link.attempts,2)

    async def test_limit(self):
        async def limit(ctx):
            await ctx.abort(grpc.StatusCode.RESOURCE_EXHAUSTED,'rate limit')
            yield
        await self.begin(limit)
        await until(lambda:self.link.status=='LIMIT')
        self.assertEqual(self.link.attempts,1)

    async def test_schema(self):
        async def incompatible(ctx):
            yield Frame()
        await asyncio.wait_for(await self.begin(incompatible),2)
        self.assertEqual(self.link.status,'SCHEMA')


class WebTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import socket
        import logging
        sock=socket.socket()
        sock.bind(('127.0.0.1',0))
        self.addCleanup(sock.close)
        port=sock.getsockname()[1]
        self.origin=f'http://127.0.0.1:{port}'
        self.url=f'ws://127.0.0.1:{port}/live'
        app=create_panel(Link(Path('.'),demo=True),port,'session')
        server=uvicorn.Server(uvicorn.Config(app,access_log=False,log_level=logging.ERROR,
                                            proxy_headers=False,ws='websockets'))
        task=asyncio.create_task(server.serve(sockets=[sock]))
        async def stop():
            server.should_exit=True
            await asyncio.wait_for(task,3)
        self.addAsyncCleanup(stop)
        await until(lambda:server.started)

    async def test_expected(self):
        async with connect(self.url,origin=self.origin,proxy=None) as ws:
            await ws.send('session')
            self.assertEqual(json.loads(await ws.recv())['source'],'DEMO')

    async def test_invalid_token(self):
        async with connect(self.url,origin=self.origin,proxy=None) as ws:
            await ws.send('wrong')
            with self.assertRaises(ConnectionClosed):
                await ws.recv()

    async def test_wrong_origin(self):
        with self.assertRaises(InvalidStatus):
            async with connect(self.url,origin="http://localhost:9999",proxy=None):
                self.fail("Origin inválido")
