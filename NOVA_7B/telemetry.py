"""Extiende el cliente de solo lectura de la fase 7A."""
from NOVA_7A.nova7a.link import Link, enum, number

POWER = ('powerplants','engines','weapons','coolers','life_support','gravity_generators',
         'sensors','shield_generators','shield_emitters')
ANN = ('pwr','wpn','thr','shld','cool','qdrv','radr','prox','hit','misl')


def optional(m, name, **limits):
    return number(getattr(m, name), **limits) if m.HasField(name) else None


def pct(m, key):
    gauge = getattr(m, key)
    if m.HasField(key) and 0 < gauge.max <= 1e15 and 0 <= gauge.current <= gauge.max:
        return number(gauge.current / gauge.max, 100)


def extend(f, d):
    """Incluye solo instrumentos. Nunca expone el frame, identificadores o credenciales."""
    if f.game.HasField("debug"):
        g = f.game.debug
        d.update(gpu=optional(g,'gpu_ms', minimum=0), cpu=number(g.main_thread_ms, minimum=0),
                 render=number(g.render_thread_ms, minimum=0), frame=number(g.frame_time_ms, minimum=0))
        if g.HasField('vram'):
            d.update(vram=g.vram.used_mb, budget=g.vram.budget_mb)
        if g.HasField('server'):
            d.update(hitches=g.server.hitch_count)
    if f.actor.HasField('vitals'):
        v=f.actor.vitals
        d.update(pulse=number(v.heart_rate, minimum=0), gravity=number(v.gravity), pressure=number(v.pressure, minimum=0),
                 temp=number(v.body_temperature.current) if v.HasField('body_temperature') else None,
                 vitals={key:pct(v,key) for key in ('health','oxygen','hunger','thirst')})
    if f.actor.HasField('environment'):
        e=f.actor.environment
        d.update(ambient=number(e.external_temperature),air=e.breathable_atmosphere)
    if f.actor.HasField('state'):
        a=f.actor.state
        if a.HasField('location'):
            loc=a.location
            d.update(place=[n.display_name[:72] for n in loc.hierarchy[:8] if n.display_name],
                     safe=loc.armistice_zone,law=loc.jurisdiction.display_name[:64])
        d.update(crime=a.crime_stat,role=enum(a,'crew_role','ACTOR_CREW_ROLE_'))
    if not f.vehicle.HasField('state'):
        return
    s=f.vehicle.state
    if s.HasField("master_mode"):
        d['master']=enum(s.master_mode,'mode','VEHICLE_MASTER_MODE_')
    if s.HasField('doors'):
        d.update(doors=enum(s.doors,'open_state','DOOR_OPEN_STATE_'),
                 locks=enum(s.doors,'lock_state','DOOR_LOCK_STATE_'))
    if s.HasField('power'):
        d['power']={name:getattr(s.power,name) for name in POWER}
    if s.HasField('annunciators'):
        d['alerts']={name:enum(s.annunciators,name,'ANNUNCIATOR_STATE_') for name in ANN}
    if s.HasField('shields') and len(s.shields.faces) in (1,2,4):
        d['faces']=[number(face,100) for face in s.shields.faces]
    if s.flight.HasField('state'):
        d['landed']=s.flight.state.is_landed
    if s.flight.HasField('instruments'):
        i=s.flight.instruments
        # NOVA display guard, not a ship-specific range or a Quantum mode rule.
        heading = number(i.heading, minimum=0, maximum=360)
        d.update(alt=optional(i,'altitude'), radar=number(i.radar_altitude, minimum=0, maximum=10_000_000),
                 vs=number(i.vertical_speed_indicator), heading=0 if heading == 360 else heading,
                 density=number(i.atmospheric_density))
        if i.HasField('boost'):
            d.update(boost=number(i.boost.reserves,100), boosted=i.boost.engaged)
        if i.HasField('g_meter'):
            d.update(g=number(i.g_meter.current),gmax=number(i.g_meter.max))
    if s.HasField('quantum_travel'):
        q=s.quantum_travel
        d.update(destination=q.destination.display_name[:88] or None,
                 distance=optional(q,'remaining_distance_m', minimum=0),spool=number(q.spool_ratio,100),
                 calibration=number(q.calibration_ratio,100))


class Instruments(Link):
    def reset(self, status):
        super().reset(status)
        self._leg=None

    def process(self, frame):
        n=self.total
        previous_distance=self.data.get('distance')
        super().process(frame)
        if n==self.total:
            return
        d=self.data
        extend(frame,d)
        # Progreso observado desde la primera distancia disponible para el destino.
        r=d.get('distance')
        if d.get('drive')!='TRAVELING' or r is None or r<0:
            self._leg=None
        else:
            # A localized label need not be unique. Keep the SDK identity in
            # the reader only, never in the projected data or the browser.
            state=frame.vehicle.state
            target=state.quantum_travel.destination
            leg=(state.class_name, state.name, target.id or target.display_name)
            if self._leg is None or self._leg[0]!=leg or r>self._leg[1] or (previous_distance==0 and r>0):
                self._leg=(leg,r)
            if self._leg[1]>0:
                # A long journey can round to 100% while kilometres remain.
                d['progress']=min(99.9,round((1-r/self._leg[1])*100,1)) if r else 100
