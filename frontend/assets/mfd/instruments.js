import { compass, shields, frequency } from "./instrument-graphics.js";
import { pfd, flightSystems, landing } from "./flight-panels.js";
import { flightDisplay } from "./flight-display.js";
import { shipDisplay } from "./ship-display.js";
import { quantum } from "./quantum-display.js";
import { mission } from "./mission.js";

const format = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });
const number = (value, unit = "") => Number.isFinite(value) && Math.abs(value) <= 1e15 ? format.format(value) + unit : "—";
const yes = value => value === true ? "Sí" : value === false ? "No" : "—";
const on = value => value === true ? "ON" : value === false ? "OFF" : "—";
const words = new Map(Object.entries({
  DEPLOYED: "Extendido", RETRACTED: "Replegado", DEPLOYING: "Desplegando", RETRACTING: "Replegando",
  OPENED: "Abiertas", CLOSED: "Cerradas", LOCKED: "Bloqueadas", UNLOCKED: "Sin bloqueo",
  NAVIGATION: "NAV", SCM: "SCM", STEALTH: "Sigilo", ON_FOOT: "A pie", SEATED: "En asiento", EVA: "EVA",
}));
const word = value => words.get(value) || "—";
const place = d => d.place?.join(" › ") || "—";
const alarm = new Map(Object.entries({
  MAJOR_ON: "Grave", MAJOR_FLASHING: "Grave", MINOR_ON: "Aviso", MINOR_FLASHING: "Aviso",
  NOMINAL: "OK", OFF: "OFF",
}));

// Each row binds only a fixed field or a formatter defined here, never a JSON expression.
function createPanel(root, ui, remember) {
  const updates = [];
  function grid(rows, style = "") {
    const group = ui.node("dl", "instrument-grid " + style);
    for (const [label, key, unit = ""] of rows) {
      const cell = ui.node("div"), value = ui.node("dd", "", "—");
      cell.append(ui.node("dt", "", label), value);
      const bar = unit === "%" ? ui.node("progress") : null;
      if (bar) {
        bar.max = 100; bar.setAttribute("aria-label", label); cell.append(bar);
      }
      group.append(cell);
      updates.push(data => {
        const raw = typeof key === "function" ? key(data) : data[key];
        const invalidBar = bar && (!Number.isFinite(raw) || raw < 0 || raw > 100);
        const text = invalidBar ? "—" : typeof raw === "string" && !unit ? raw : number(raw, unit);
        if (value.textContent !== text) value.textContent = text;
        if (style === "alarms" || style.includes("systems-")) cell.dataset.level = text;
        if (bar) { bar.hidden = invalidBar; if (!bar.hidden) bar.value = raw; }
      });
    }
    root.append(group);
  }
  function graphic(draw) { updates.push(draw(root, number)); }
  return { grid, graphic, ui, remember, render(data, context) { for (const update of updates) update(data, context); } };
}

function flight({ graphic, grid, ui, remember }) {
  let display;
  graphic((root, format) => {
    display = flightDisplay(root, ui, format, compass, remember);
    return display.render;
  });
  grid([["Altitud", "alt", " m"], ["Fuerza", "g", " G"], ["Pico", "gmax", " G"],
    ["Tren", d => word(d.gear)], ["VTOL", d => word(d.vtol)], ["Luces", d => on(d.lights)]], "fd-systems");
  grid([["Reserva de boost", "boost", "%"]], "fd-boost");
  return display;
}

function ship({ graphic, grid, ui, remember }) {
  let display;
  graphic((root, format) => {
    display = shipDisplay(root, ui, format, shields, remember);
    return display.render;
  });
  grid([["Integridad", "health", "%"], ["Escudos", "shields", "%"]], "pairs sh-totals");
  grid([["Hidrógeno", "h2", "%"], ["Quantum", "qt", "%"]], "pairs");
  grid([["Puertas", d => word(d.doors)], ["Seguro", d => word(d.locks)], ["Modo", d => word(d.master)]]);
  return display;
}

function engineering({ grid }) {
  const systems = { powerplants: "Reactores", engines: "Motores", weapons: "Armas", coolers: "Refrigeración",
    life_support: "Soporte vital", gravity_generators: "Gravedad", sensors: "Sensores",
    shield_generators: "Gen. escudos", shield_emitters: "Emisores" };
  const indicators = { pwr: "Energía", wpn: "Armas", thr: "Propulsión", shld: "Escudos", cool: "Refrigeración",
    qdrv: "Quantum", radr: "Radar", prox: "Proximidad", hit: "Impacto", misl: "Misil" };
  grid(Object.entries(systems).map(([key, name]) => [name, d => on(d.power?.[key])]), "power");
  grid(Object.entries(indicators).map(([key, name]) => [name, d => alarm.get(d.alerts?.[key]) || "—"]), "alarms");
}

function pilot({ grid }) {
  grid([["Pulso", "pulse", " lpm"], ["Estado", d => word(d.motion)]], "hero");
  grid([["Salud", d => d.vitals?.health, "%"], ["Oxígeno", d => d.vitals?.oxygen, "%"],
    ["Nutrición", d => d.vitals?.hunger, "%"], ["Hidratación", d => d.vitals?.thirst, "%"]], "pairs");
  grid([["Temperatura", "temp", " °C"], ["Presión", "pressure", " atm"], ["Gravedad", "gravity", " G"],
    ["Exterior", "ambient", " °C"], ["Aire respirable", d => yes(d.air)], ["CrimeStat", "crime"]]);
  grid([["Ubicación", place], ["Jurisdicción", d => d.law || "—"], ["Armisticio", d => yes(d.safe)]], "lines");
}

function diagnostics({ graphic, grid }) {
  grid([["Flujo gRPC", "hz", " Hz"], ["Antigüedad", "age", " ms"]], "hero");
  graphic(frequency);
  grid([["FPS PC", "fps"], ["FPS servidor", "server"], ["Latencia", "ping", " ms"], ["CPU", "cpu", " ms"],
    ["GPU", "gpu", " ms"], ["Render", "render", " ms"], ["Pérdida", "loss", "%"],
    ["VRAM usada", "vram", " MB"], ["Presupuesto", "budget", " MB"]]);
  grid([["Muestras", "total"], ["Acciones declaradas", "count"]], "lines");
}

const panels = { flight, ship, engineering, quantum, pilot, diagnostics, pfd, "flight-systems": flightSystems, landing, mission };
export const instruments = Object.entries(panels).map(([name, build]) => ({
  kind: "telemetry-" + name, version: 1, dataSource: "telemetry", capabilities: ["read-telemetry"],
  minimum: { columns: 3, rows: 4, width: 240, height: 280 },
  validate(config) {
    if (typeof config?.title !== "string" || !config.title.trim() || config.title.length > 120 ||
        (config.description !== undefined && (typeof config.description !== "string" || config.description.length > 500)) ||
        Object.keys(config).some(k => !["title", "description"].includes(k))) throw Error("Configuración de instrumento inválida.");
  },
  mount({ root, widget, ui, alive, subscribeTelemetry, missions, preview = false }) {
    root.dataset.instrument = name;
    ui.header(widget.config.title, widget.config.description);
    const status = ui.node("p", "instrument-source", "Sin telemetría");
    const body = ui.node("div", "instrument-body");
    root.append(status, body);
    const panel = createPanel(body, ui, !preview);
    const display = build(panel, preview ? undefined : missions);
    panel.render({});
    const dispose = subscribeTelemetry?.(widget.kind, ({ source, label, data, shipId }) => {
      if (!alive()) return;
      const origin = { PREVIEW: "VISTA PREVIA", DEMO: "DEMO · SIMULADO", SC: "JUEGO" }[source];
      root.dataset.source = source;
      const message = [origin, data ? label : label === "Conectado" ? "Sin lecturas" : label].filter(Boolean).join(" · ");
      if (status.textContent !== message) status.textContent = message;
      panel.render(data || {}, { source, shipId });
    });
    // Same request loop as the other widgets. The approach report expires at
    // one second, independently of the original three-second dial readings.
    const unsubscribe = display?.approach && subscribeTelemetry?.("telemetry-landing", ({ data }) => {
      if (alive()) display.approach(data);
    });
    return { dispose() { dispose?.(); unsubscribe?.(); display?.dispose(); } };
  },
}));
