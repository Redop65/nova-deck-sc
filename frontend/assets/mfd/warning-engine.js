// Interpret one coherent, filtered MFD sample. No transport, storage or game actions.
import { landingState } from "./landing.js";
export const thresholds = {
  shields: ["Escudos", 20], hull: ["Integridad", 50], hydrogen: ["Hidrógeno", 25],
  quantum: ["Combustible Quantum", 20], oxygen: ["Oxígeno", 30],
};
const priority = {
  standard: [],
  polaris: ["shields", "hull", "power", "cooling"],
  reclaimer: ["cooling", "power", "hydrogen", "quantum"],
  vulture: ["hull", "hydrogen", "quantum", "power"],
  prospector: ["power", "cooling", "hydrogen", "quantum"],
  corsair: ["quantum", "hydrogen", "hull", "shields"],
  hullc: ["quantum", "power", "hull", "shields"],
};
export const priorities = ["auto", ...Object.keys(priority)];
export const defaults = Object.fromEntries(Object.entries(thresholds).map(([key, [, limit]]) => [key, limit]));

export function validateWarning(config) {
  if (typeof config?.title !== "string" || !config.title.trim() || config.title.length > 120 ||
      (config.description !== undefined && (typeof config.description !== "string" || config.description.length > 500)) ||
      Object.keys(config).some(k => !["title", "description", "priority", ...Object.keys(thresholds)].includes(k)) ||
      (config.priority !== undefined && !priorities.includes(config.priority))) throw Error("Configuración MASTER WARNING inválida.");
  for (const [key, [label]] of Object.entries(thresholds)) {
    const value = config[key];
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > 100)) throw Error(label + ": usa un porcentaje entero de 1 a 100.");
  }
}

export const warningInputs = ["telemetry-ship", "telemetry-flight", "telemetry-engineering", "telemetry-pilot"];

export function evaluate(config, data, shipId) {
  const ship = data?.["telemetry-ship"], flight = data?.["telemetry-flight"];
  const alerts = data?.["telemetry-engineering"]?.alerts;
  const values = { shields: ship?.shields, hull: ship?.health, hydrogen: ship?.h2, quantum: ship?.qt,
    oxygen: data?.["telemetry-pilot"]?.vitals?.oxygen };
  const rows = [], valid = new Set();
  function add(id, label, level, value) { rows.push({ id, label, level, value }); }
  for (const [id, value] of Object.entries(values)) {
    if (!Number.isFinite(value) || value < 0 || value > 100) continue;
    valid.add(id);
    const limit = config[id] ?? defaults[id];
    if (value < limit) {
      const text = value.toLocaleString("es-CL", { maximumFractionDigits: 2 });
      add(id, thresholds[id][0], ["shields", "hull"].includes(id) ? 0 : 1, text + "% < " + limit + "%");
    }
  }
  for (const [key, id, label] of [["pwr", "power", "Alimentación"], ["cool", "cooling", "Refrigeración"]]) {
    const state = alerts?.[key];
    if (["NOMINAL", "OFF"].includes(state)) valid.add(id);
    if (!["MINOR_ON", "MINOR_FLASHING", "MAJOR_ON", "MAJOR_FLASHING"].includes(state)) continue;
    valid.add(id);
    const major = state.startsWith("MAJOR");
    add(id, label, major ? 0 : 1, major ? "MAJOR" : "MINOR");
  }
  if (["DEPLOYED", "DEPLOYING", "RETRACTED", "RETRACTING"].includes(flight?.gear)) {
    valid.add("gear");
    if (flight.gear === "DEPLOYED") add("gear", "Tren de aterrizaje", 2, "Extendido");
  }
  const landing = landingState(data?.["telemetry-landing"]);
  if (landing.valid) valid.add("descent");
  if (landing.level !== undefined) {
    const seconds = landing.eta === 0 ? "<0,1" : landing.eta.toLocaleString("es-CL");
    add("descent", "Descenso rápido", landing.level, seconds + " s al terreno · est.");
  }
  const mode = config.priority && config.priority !== "auto" ? config.priority : shipId;
  const order = Object.hasOwn(priority, mode) ? priority[mode] : priority.standard;
  const rank = id => order.includes(id) ? order.indexOf(id) : order.length;
  rows.sort((a, b) => a.level - b.level || rank(a.id) - rank(b.id));
  return { rows, valid };
}

export function createWarningSession(now = Date.now) {
  let active = new Map(), context = "", mutedUntil = 0;
  const history = [], sounded = new Map();
  function record(row, event) {
    history.unshift({ time: now(), label: row.label, event, value: row.value, level: row.level, context });
    history.length = Math.min(history.length, 40);
  }
  return {
    history,
    get muted() { return now() < mutedUntil; },
    remaining() { return Math.max(0, mutedUntil - now()); },
    toggleMute() { mutedUntil = this.muted ? 0 : now() + 120000; },
    acknowledge() {
      for (const row of active.values()) {
        if (!row.ack) { row.ack = true; record(row, "ACK"); }
      }
    },
    update(config, sample) {
      const { source, data, shipId } = sample;
      const usable = ["SC", "DEMO", "PREVIEW"].includes(source) ? data : null;
      const { rows, valid } = evaluate(config, usable, shipId);
      const nextContext = source + (shipId ? " / " + shipId : "");
      const next = new Map();
      let tone = false;
      for (const old of active.values()) {
        if (context !== nextContext || !valid.has(old.id)) record(old, "Sin lectura");
        else if (!rows.some(r => r.id === old.id)) record(old, "Fin");
      }
      if (context !== nextContext) active.clear();
      context = nextContext;
      for (const row of rows) {
        const old = active.get(row.id);
        const escalated = old && row.level < old.level;
        row.ack = Boolean(old?.ack && !escalated);
        if (!old || escalated) {
          record(row, old ? "Escala" : "Nueva");
          if (row.level < 2 && !this.muted && (escalated || now() - (sounded.get(row.id) ?? -Infinity) >= 30000)) {
            sounded.set(row.id, now()); tone = true;
          }
        }
        next.set(row.id, row);
      }
      active = next;
      return { rows, coverage: valid.size, tone };
    },
  };
}
