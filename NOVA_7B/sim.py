"""Escenarios ilustrativos de la Polaris, sin conectar al juego."""
import asyncio
from time import time
from math import sin
from NOVA_7A.nova7a.demo import sample
from .telemetry import ANN, POWER

SCENES=('vuelo','quantum','a_pie','hangar','alerta')


def frame(i,scene):
    t=i/20
    f=sample(i)
    g=f.game.debug
    g.fps=63.3+3*sin(t)
    g.server.fps=12.4+sin(t/4)
    g.network.ping_ms=124.6+sin(t)
    g.frame_time_ms=1000/g.fps
    g.main_thread_ms=12.2+sin(t)
    g.render_thread_ms=9.2
    g.gpu_ms=13.5
    g.vram.used_mb,g.vram.budget_mb=10340,16384
    a=f.actor.state
    a.location.hierarchy.add(display_name='Stanton')
    a.location.hierarchy.add(display_name='microTech')
    a.location.hierarchy.add(display_name='Port Tressler')
    a.location.jurisdiction.display_name='microTech'
    a.location.armistice_zone=scene in ('a_pie','hangar')
    v=f.actor.vitals
    for k,n in [('health',100),('thirst',74),('hunger',91),('oxygen',98)]:
        gauge=getattr(v,k)
        gauge.current,gauge.max=n,100
    v.body_temperature.current=36.8
    v.heart_rate=76+3*sin(t)
    v.pressure=1
    v.gravity=1
    f.actor.environment.external_temperature=21
    f.actor.environment.breathable_atmosphere=True
    if scene=='a_pie':
        a.locomotion,a.crew_role=1,0
        a.ClearField('operator_mode')
        f.ClearField("vehicle")
        return f
    qt,land,hit=scene=='quantum',scene=='hangar',scene=='alerta'
    a.operator_mode=8 if qt else 2
    s=f.vehicle.state
    s.name="RSI Polaris Wikelo Special"
    s.class_name="DEMO"
    s.health=.89 if hit else 1
    s.master_mode.mode=1 if qt else 2
    s.lights_enabled=land
    s.doors.open_state=1 if land else 2
    s.doors.lock_state=1 if land else 2
    for k in POWER:
        setattr(s.power,k,not ((qt and k.startswith("shield")) or (hit and k=='coolers')))
    for k in ANN:
        setattr(s.annunciators,k,1)
    if qt:
        s.annunciators.shld=2
    if hit:
        s.annunciators.cool=5
        s.annunciators.hit=3
    faces=[0]*4 if qt else ([.82,.18,.57,.84] if hit else [.98,.86,.91,.95])
    s.shields.level=sum(faces)/4
    s.shields.faces.extend(faces)
    st=s.flight.state
    st.is_landed=land
    st.gear=st.vtol=3 if land else 1
    ins=s.flight.instruments
    ins.hydrogen_fuel,ins.quantum_fuel=.953,.789
    ins.speed=0 if land or qt else 186+30*sin(t/3)
    ins.heading=(274+12*sin(t/7))%360
    ins.vertical_speed_indicator=0 if land or qt else 6*sin(t/2)
    if not qt:
        ins.altitude=250 if land else 5100+20*sin(t)
        ins.radar_altitude=0 if land else 1070+15*sin(t)
    ins.g_meter.current=1.0 if land else 1.4+.36*sin(t)
    ins.g_meter.max=3.4
    ins.boost.reserves=.88
    if qt:
        q=s.quantum_travel
        q.state=4
        q.destination.display_name="ArcCorp · Area18"
        q.spool_ratio=q.calibration_ratio=1
        q.eta_seconds=180-t%180
        q.remaining_distance_m=q.eta_seconds*65000000
    return f


class Simulation:
    def __init__(self):
        self.scene='vuelo'
        self.start=0
        self.index=0

    def select(self,scene):
        if scene in SCENES and self.scene!=scene:
            self.scene=scene
            self.start=self.index

    async def stream(self,ctx):
        first = True
        while True:
            f=frame(self.index-self.start,self.scene)
            # Exercise sparse contract revisions, including an untracked interval.
            phase = self.index % 1600
            if first or phase == 0:
                deadline = int(time() * 1000) + 70000 - phase * 50
            if phase < 1400:
                contract = f.actor.state.tracked_contract
                contract.revision = self.index // 400 + 1
                if phase % 400 == 0 or first:
                    d = contract.details
                    second = (self.index // 1600) % 2
                    d.title, d.giver_name = ("Repuestos" if second else "Suministros orbitales"), "Logística"
                    d.objectives_completed, d.objectives_total = phase // 400, 3
                    d.ends_at_unix_ms = deadline
                    objectives = (("Recoge los suministros en Port Tressler", "Viaja a Area18",
                                   "Entrega los suministros en Area18", ""),
                                  ("Collect parts at Lorville", "Travel to Orison", "Deliver to Orison", ""))
                    d.current_objective.text = objectives[second][phase // 400]
            # Demo stream only. Keep the base frame useful for missing-field tests.
            if f.vehicle.state.HasField("flight"):
                for key in ("coupled", "esp", "gravity_compensation", "g_safe", "cruise_mode",
                            "speed_limiter", "proximity_assist", "proximity_assist_landing", "stability"):
                    setting = getattr(f.vehicle.state.flight.settings, "ifcs_" + key)
                    setting.enabled = self.scene != "quantum"
                    setting.active = self.scene != "quantum" and key != "cruise_mode"
            first = False
            f.header.sequence=self.index
            self.index+=1
            yield f
            await asyncio.sleep(.05)
