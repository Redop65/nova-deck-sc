// Deliberately accepts NO transport/executor. Every preview operation is in memory.
const examples = {
  "telemetry-mission": { state: "active", title: "Suministros orbitales", giver: "Logística",
    objective: "Entrega los suministros en la estación.", completed: 2, total: 3, seconds: 548, history: [] },
  "mining-computer": { operatorMode: "MINING" },
  "telemetry-landing": {
    measured: { radarM: 42, verticalMps: -6, landed: false, gear: "DEPLOYED", vtol: "DEPLOYED", drive: "IDLE" },
    estimated: { terrainSeconds: 7, stopDistanceM: 64 },
  },
  "telemetry-pfd": {
    measured: { speedMps: 184, headingDeg: 274, verticalMps: 6, altitudeM: 5100, radarM: 1070, gForce: 1.4, peakG: 3.4 },
    calculated: { speedChangeMps2: 2.8, headingRateDegS: -1.2 },
  },
  "telemetry-flight-systems": { measured: {
    gear: "RETRACTED", vtol: "DEPLOYED", boostEngaged: true, boostCritical: false, boostOutput: .62, boostReserves: .88,
    settings: { ifcs_coupled: { active: true }, ifcs_esp: { active: true }, ifcs_g_safe: { active: false },
      ifcs_cruise_mode: { active: false }, ifcs_speed_limiter: { active: true }, ifcs_stability: { active: true },
      ifcs_proximity_assist: { active: true }, ifcs_proximity_assist_landing: { active: false }, ifcs_gravity_compensation: { active: true } },
  } },
  "telemetry-flight": { speed: 184, heading: 274, vs: 6, alt: 5100, radar: 1070, g: 1.4, gmax: 3.4, gear: "RETRACTED", vtol: "RETRACTED", lights: false, boost: 88 },
  "telemetry-ship": { faces: [98, 86, 91, 95], health: 100, shields: 92.5, h2: 95, qt: 79, doors: "CLOSED", locks: "LOCKED", master: "SCM" },
  "telemetry-engineering": {
    power: { powerplants: true, engines: true, weapons: true, coolers: false, life_support: true, gravity_generators: true, sensors: true, shield_generators: true, shield_emitters: true },
    alerts: { pwr: "NOMINAL", wpn: "NOMINAL", thr: "NOMINAL", shld: "NOMINAL", cool: "MAJOR_ON", qdrv: "OFF", radr: "NOMINAL", prox: "MINOR_ON", hit: "NOMINAL", misl: "NOMINAL" },
  },
  "telemetry-quantum": { drive: "TRAVELING", place: ["Sector 04"], destination: "Estación 12", progress: 42, distance: 3500000000, eta: 95, spool: 100, calibration: 100, qt: 79 },
  "telemetry-pilot": { pulse: 76, motion: "SEATED", vitals: { health: 100, oxygen: 98, hunger: 91, thirst: 74 }, temp: 36.8, pressure: 1, gravity: 1, ambient: 21, air: true, crime: 0, safe: false, place: ["Sector 04"], law: "Zona 1" },
  "telemetry-diagnostics": { hz: 20, age: 18, fps: 65, server: 13, ping: 84, cpu: 12, gpu: 13.5, render: 9, loss: 0, vram: 8430, budget: 16384, total: 1250, count: 6 },
};

export function createLocalPreview(draft, screenId) {
  const runtime = draft.runtime(screenId), records = new Map();
  function response(scope) {
    const definition = runtime.screen.widgets.find((w) => w.id === scope.widgetId);
    if (scope.profileId !== runtime.profileId || scope.screenId !== screenId || !definition) throw new Error("Vista previa fuera de ámbito.");
    return { ...scope, definition, datum: records.get(scope.widgetId) || null, revision: "local-preview" };
  }
  return {
    loadRuntime: async () => runtime,
    subscribeTelemetry(kind, update) {
      const data = kind === "master-warning" ? { ...examples,
        "telemetry-ship": { shields: 18, health: 88, h2: 23, qt: 75 },
        "telemetry-flight": { gear: "DEPLOYED" },
      } : examples[kind];
      update({ source: "PREVIEW", label: "Simulado", data });
      return () => {};
    },
    executionContext: () => ({ testMode: true, editing: true, preview: true }),
    execute: async (ref) => ({ button: ref.buttonId, test_mode: true, message: "Simulación local; no enviada al servidor" }),
    readData: async (scope) => response(scope),
    writeData: async (scope, payload) => {
      response(scope);
      records.set(scope.widgetId, { source: "simulated", value: payload.value, updatedAt: new Date().toISOString(), provenance: "Vista previa local; no guardada en configuración ni datos operacionales" });
      return response(scope);
    },
  };
}
