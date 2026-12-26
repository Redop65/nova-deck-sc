// One request loop per visible MFD. Subscribers have no transport of their own.
import { warningInputs } from "./warning-engine.js";
const states = new Map(Object.entries({
  STARTING: "Iniciando", CONNECTING: "Conectando", OFFLINE: "Sin conexión",
  LIMIT: "En espera", STALE: "Lecturas vencidas", AUTH: "Clave rechazada", DENIED: "Permiso denegado",
  SCHEMA: "SDK incompatible", UNAVAILABLE: "No disponible", STOPPED: "Detenido", ERROR: "Error del lector",
}));
export const drive = new Map(Object.entries({
  OFF: "Apagado", IDLE: "En espera", ALIGNING: "Alineando", TRAVELING: "En tránsito", COOLDOWN: "Enfriando",
}));
const units = { speed: " m/s", shields: " %", pulse: " lpm", fps: "" };
const numbers = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });
const flightKinds = new Set(["telemetry-pfd", "telemetry-flight-systems", "telemetry-landing"]);

function display(key, value) {
  if (key === "drive") return drive.get(value) || "—";
  if (key === "engines") return value === true ? "ON" : value === false ? "OFF" : "—";
  return Number.isFinite(value) ? numbers.format(value) + units[key] : "—";
}

export function createTelemetryStrip({ root, notice, document, read,
  now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout }) {
  const status = root?.querySelector("[data-feed-status]");
  if (!status || typeof read !== "function" || typeof AbortController !== "function") return null;
  const fields = [...root.querySelectorAll("[data-reading]")];
  const listeners = new Map();
  const observers = new Set();
  let active = false, generation = 0, pending, next, expiry, flightExpiry, deadline;
  let state = { source: "", label: "Sin telemetría" };

  function paint(source, label, data = {}, instruments = {}, shipId = null, flight) {
    cancel(expiry); cancel(flightExpiry);
    state = { source, label };
    root.dataset.source = source;
    const prefix = source === "DEMO" ? "DEMO · Simulado" : source === "SC" ? "JUEGO" : "";
    const message = [prefix, label].filter(Boolean).join(" · ");
    if (status.textContent !== message) status.textContent = message;
    for (const field of fields) {
      const value = display(field.dataset.reading, data[field.dataset.reading]);
      if (field.textContent !== value) field.textContent = value;
    }
    const warnings = flight ? { ...instruments, "telemetry-landing": flight } : instruments;
    for (const [listener, kind] of listeners) {
      const reading = flightKinds.has(kind) ? flight : kind === "master-warning" ? warnings : instruments?.[kind];
      try { listener({ source, label, shipId, data: reading }); }
      catch { /* One broken card cannot stop the shared refresh loop. */ }
    }
    for (const observe of observers) {
      try { observe(source, shipId); } catch { /* Navigation must not interrupt readings. */ }
    }
  }

  async function poll(ticket) {
    if (!active || ticket !== generation || document.hidden) return;
    const controller = new AbortController();
    pending = controller;
    const started = now();
    deadline = schedule(() => controller.abort(), 2500);
    let delay = 2000;
    try {
      const kinds = [...listeners.values()].flatMap(kind => kind === "master-warning" ? warningInputs : [kind]);
      const needsFlight = kinds.some(kind => flightKinds.has(kind)) || [...listeners.values()].includes("master-warning");
      const mining = kinds.includes("mining-computer");
      const panels = [...new Set(kinds.filter(kind => !flightKinds.has(kind) && kind !== "mining-computer"))];
      const sample = await read(controller.signal, panels, needsFlight, mining);
      if (ticket !== generation) return;
      if (controller.signal.aborted) throw new Error();
      const source = sample.source;
      if (sample.status === "UNAVAILABLE") {
        paint("", states.get("UNAVAILABLE"));
      } else if (source !== "SC" && source !== "DEMO") {
        paint("", "Datos no válidos");
      } else if (sample.status !== "LIVE") {
        paint(source, states.get(sample.status) || "Sin datos");
        if (["AUTH", "DENIED", "SCHEMA", "STOPPED", "ERROR"].includes(sample.status)) delay = 0;
      } else {
        // Budget the full round trip against the server's three-second expiry.
        const remaining = 3000 - sample.age - (now() - started);
        if (!Number.isFinite(sample.age) || sample.age < 0 || remaining <= 0 || !sample.data) {
          paint(source, states.get("STALE"));
        } else {
          // The computer discards flight data sooner than the legacy instruments.
          const flightRemaining = remaining - 2000;
          const flight = needsFlight && flightRemaining > 0 ? sample.flight : undefined;
          const readings = mining ? { ...sample.instruments, "mining-computer": sample.mining } : sample.instruments;
          paint(source, "Conectado", sample.data, readings, sample.shipId, flight);
          if (flight) flightExpiry = schedule(() => {
            if (ticket !== generation) return;
            for (const [listener, kind] of listeners) {
              if (!flightKinds.has(kind) && kind !== "master-warning") continue;
              // Expire only the flight signal, preserving other alerts and ACKs.
              try { listener(kind === "master-warning"
                ? { source, label: "Conectado", shipId: sample.shipId, data: sample.instruments || {} }
                : { source, label: states.get("STALE") }); }
              catch { /* Keep other instruments live. */ }
            }
          }, flightRemaining);
          expiry = schedule(() => paint(source, states.get("STALE")), remaining);
          delay = 500;
        }
      }
    } catch {
      if (ticket === generation) paint("", "Sin conexión con NOVA");
    } finally {
      if (ticket === generation) {
        cancel(deadline);
        pending = null;
        if (delay) next = schedule(() => poll(ticket), delay);
      }
    }
  }

  function reset() {
    ++generation;
    cancel(next); cancel(deadline);
    pending?.abort(); pending = null;
    paint("", "Esperando datos");
    if (active && !document.hidden) void poll(generation);
  }
  return {
    observeShip(listener) {
      observers.add(listener);
      return () => observers.delete(listener);
    },
    subscribe(kind, listener) {
      listener(state);
      listeners.set(listener, kind);
      return () => listeners.delete(listener);
    },
    start() {
      if (active) return;
      active = true;
      document.addEventListener("visibilitychange", reset);
      if (notice) notice.hidden = true;
      root.hidden = false;
      reset();
    },
    stop() {
      if (!active) return;
      active = false;
      document.removeEventListener("visibilitychange", reset);
      reset();
      state = { source: "", label: "Sin telemetría" };
      root.hidden = true;
      if (notice) notice.hidden = false;
    },
  };
}
