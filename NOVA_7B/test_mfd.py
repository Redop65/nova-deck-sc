"""Pruebas locales sin Star Citizen ni perfiles del usuario."""
import asyncio
import json
from pathlib import Path
import socket
from tempfile import TemporaryDirectory
import unittest

import uvicorn
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus
from NOVA_7A.nova7a.demo import start
from .panel import create_panel
from .sim import Simulation, frame
from .telemetry import Instruments


async def until(predicate):
    async with asyncio.timeout(5):
        while not predicate():
            await asyncio.sleep(.02)


class Readings(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.clock=1
        self.link=Instruments(Path(temp.name),clock=lambda:self.clock)

    def read(self,f):
        self.link.process(f)
        return self.link.snapshot()['data']

    def test_polaris(self):
        d=self.read(frame(0,'quantum'))
        self.assertEqual((d['ship'],d['mode'],d['drive']),('RSI Polaris Wikelo Special','QUANTUM_NAVIGATION','TRAVELING'))
        self.assertEqual([d[k] for k in ('speed','h2','qt','health','shields')],[0,95.3,78.9,100,0])
        self.assertIsNone(d['alt'])
        self.assertFalse(d['lights'])
        self.assertEqual(d['faces'],[0]*4)

    def test_salir_del_asiento(self):
        self.read(frame(0,'vuelo'))
        d=self.read(frame(1,'a_pie'))
        self.assertTrue({'ship','speed','faces','power','drive'}.isdisjoint(d))
        self.assertEqual(d['motion'],'ON_FOOT')
        self.assertEqual(d['vitals']['thirst'],74)
        self.assertTrue(d['safe'])

    def test_parcial(self):
        f=frame(0,'hangar')
        f.game.ClearField('debug')
        f.vehicle.state.flight.instruments.ClearField('quantum_fuel')
        f.vehicle.state.ClearField('health')
        d=self.read(f)
        self.assertNotIn('fps',d)
        self.assertNotIn('health',d)
        self.assertIsNone(d['qt'])
        self.assertEqual(d['gear'],'DEPLOYED')
        self.assertTrue(d['landed'])

    def test_caras(self):
        for i in (0,1,2,3,4):
            f=frame(i,'vuelo')
            del f.vehicle.state.shields.faces[i:]
            d=self.read(f)
            self.assertEqual(d.get('faces'),[98,86,91,95][:i] if i in (1,2,4) else None)

    def test_avisos(self):
        d=self.read(frame(0,'alerta'))
        self.assertEqual(d['alerts']['cool'],'MAJOR_FLASHING')
        self.assertFalse(d['power']['coolers'])
        self.assertEqual(d['faces'][1],18)

    def test_numeros_invalidos(self):
        f=frame(0,'vuelo')
        f.vehicle.state.flight.instruments.heading=float('nan')
        f.actor.vitals.oxygen.max=0
        f.vehicle.state.shields.faces[0]=float('inf')
        d=self.read(f)
        self.assertIsNone(d['heading'])
        self.assertIsNone(d['vitals']['oxygen'])
        self.assertIsNone(d['faces'][0])
        json.dumps(d,allow_nan=False)

    def test_tramo(self):
        for i,(m,name,expected) in enumerate([(8000,'A',0),(6000,'A',25),(4000,'B',0),(5000,'B',0),(0,'B',100)]):
            f=frame(i,'quantum')
            q=f.vehicle.state.quantum_travel
            q.remaining_distance_m=m
            q.destination.display_name=name
            self.assertEqual(self.read(f)['progress'],expected)
        self.assertNotIn('progress',self.read(frame(6,'vuelo')))
        self.assertEqual(self.read(frame(7,'quantum'))['progress'],0)

    def test_distancia_ausente(self):
        f=frame(0,'quantum')
        f.vehicle.state.quantum_travel.ClearField('remaining_distance_m')
        self.assertNotIn('progress',self.read(f))

    def test_expiracion(self):
        self.read(frame(0,'vuelo'))
        self.clock+=1
        self.read(frame(0,'a_pie'))
        self.assertEqual(self.link.total,1)
        self.clock+=2
        self.assertEqual(self.link.snapshot()['status'],'STALE')
        self.assertEqual(self.link.snapshot()['data'],{})
        self.link.reset('CONNECTING')
        self.assertEqual(self.read(frame(0,'quantum'))['progress'],0)

    def test_menu(self):
        f=frame(0,'vuelo')
        f.ClearField('actor')
        f.ClearField('vehicle')
        f.game.menu_open=True
        d=self.read(f)
        self.assertTrue(d['menu'])
        self.assertTrue({'role','vitals','ship','faces','destination'}.isdisjoint(d))

    def test_lista_permitida(self):
        f=frame(0,'vuelo')
        f.vehicle.state.class_name='NO_PUBLICAR'
        self.assertNotIn('NO_PUBLICAR',json.dumps(self.read(f)))


class Transport(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.link=Instruments(Path(temp.name),demo=True)
        self.sim=Simulation()
        server,self.port=await start('prueba',self.sim.stream)
        self.addAsyncCleanup(server.stop,0)

    async def test_grpc(self):
        task=asyncio.create_task(self.link.run('prueba',self.port))
        try:
            await until(lambda:self.link.total>1 and self.link.catalog==6)
            self.assertEqual(self.link.data['role'],'PILOT')
            self.sim.select('quantum')
            await until(lambda:self.link.data.get('drive')=='TRAVELING')
            self.sim.select('a_pie')
            await until(lambda:self.link.data.get('motion')=='ON_FOOT')
            self.assertNotIn('ship',self.link.data)
        finally:
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)

    async def test_clave_invalida(self):
        await asyncio.wait_for(self.link.run('otra',self.port),5)
        self.assertEqual(self.link.status,'AUTH')
        self.assertFalse(self.link.data)


class Panel(unittest.IsolatedAsyncioTestCase):
    async def serve(self,demo=True):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        sock=socket.socket()
        self.addCleanup(sock.close)
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
        self.origin=f'http://127.0.0.1:{port}'
        self.url=f'ws://127.0.0.1:{port}/live'
        link=Instruments(Path(temp.name),demo=demo)
        sim=Simulation() if demo else None
        app=create_panel(link,port,'ticket',sim)
        server=uvicorn.Server(uvicorn.Config(app,access_log=False,log_level='error',proxy_headers=False,ws='websockets'))
        task=asyncio.create_task(server.serve(sockets=[sock]))
        async def stop():
            server.should_exit=True
            await asyncio.wait_for(task,4)
        self.addAsyncCleanup(stop)
        await until(lambda:server.started)

    async def test_escenas(self):
        await self.serve()
        async with connect(self.url,origin=self.origin,proxy=None) as ws:
            await ws.send('ticket')
            packet=json.loads(await ws.recv())
            self.assertNotIn('matches',packet)
            self.assertEqual(packet['source'],'DEMO')
            await ws.send('scene/alerta')
            async with asyncio.timeout(3):
                while json.loads(await ws.recv())['scene']!='alerta':
                    pass

    async def test_no_simular_en_juego(self):
        await self.serve(False)
        async with connect(self.url,origin=self.origin,proxy=None) as ws:
            await ws.send('ticket')
            packet=json.loads(await ws.recv())
            self.assertEqual(packet['source'],'SC')
            self.assertIsNone(packet['scene'])
            await ws.send('scene/alerta')
            with self.assertRaises(ConnectionClosed):
                async with asyncio.timeout(3):
                    while True:
                        await ws.recv()

    async def test_sesion_invalida(self):
        await self.serve()
        async with connect(self.url,origin=self.origin,proxy=None) as ws:
            await ws.send('otra')
            with self.assertRaises(ConnectionClosed):
                await ws.recv()

    async def test_origen_invalido(self):
        await self.serve()
        with self.assertRaises(InvalidStatus):
            async with connect(self.url,origin="http://localhost:9999",proxy=None):
                self.fail('Origen inválido')
