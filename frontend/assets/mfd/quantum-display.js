import { drive } from "./telemetry.js";
import { corvette } from "./flight-mesh.js";
import { createHologram, holoControls } from "./holo-renderer.js";
import { drawQuantum, quantumPose } from "./quantum-scene.js";

const hull = corvette();
const valid = (value, max) => Number.isFinite(value) && value >= 0 && value <= max;
const percent = value => valid(value, 100) ? value : null;
const jumping = data => data.drive === "TRAVELING";
const distance = data => jumping(data) && valid(data.distance, 1e15) ? data.distance : null;
const progress = data => distance(data) == null ? null : percent(data.progress);
const label = text => typeof text === "string" ? text.trim().slice(0, 88) : "";
const destination = data => jumping(data) || data.drive === "ALIGNING" ? label(data.destination) || "—" : "—";
const location = data => Array.isArray(data.place) ? data.place.slice(0, 8).map(label).filter(Boolean).join(" › ") || "—" : "—";

function duration(data) {
  if (!jumping(data) || !valid(data.eta, 1e9)) return "—";
  const n = Math.ceil(data.eta);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(v => String(v).padStart(2, "0")).join(":");
}

function diagram(root, ui, remember) {
  const { toolbar, quality, view, mode, save } = holoControls(root, ui, "quantum", "navegación Quantum", remember);
  const hud = ui.node("div", "fd-hud qn-hud");
  const stage = ui.node("div", "qn-stage");
  const canvas = ui.node("canvas", "qn-canvas");
  canvas.setAttribute("aria-hidden", "true");
  const phase = ui.node("span", "qn-phase");
  const hint = ui.node("span", "qn-hint");
  const warning = ui.node("div", "qn-warning");
  warning.setAttribute("role", "status");
  stage.append(canvas, phase, hint);
  hud.append(stage);
  root.append(toolbar, warning, hud);
  let renderer, top = false, previous;
  let sample = { drive: null, spool: null, calibration: null, progress: null };

  function configure() {
    const classic = quality.value === "classic";
    root.dataset.quantumView = quality.value;
    hud.hidden = classic;
    view.hidden = classic || quality.value === "eco";
    view.textContent = top ? "Perspectiva" : "Dorsal";
    mode.textContent = classic ? "DATOS" : quality.value === "eco" ? "ESQUEMA 2D" : "ESQUEMA";
    if (classic) return;
    try {
      renderer ??= createHologram(canvas, hull, active => {
        if (quality.value === "classic") return;
        mode.textContent = active === "OFF" ? "DATOS" : "ESQUEMA " + active;
        view.hidden = active !== "3D";
        hud.hidden = active === "OFF";
      }, (ctx, camera) => drawQuantum(ctx, camera, sample), () => quantumPose(sample));
      renderer.configure(quality.value, top);
    } catch {
      mode.textContent = "DATOS"; view.hidden = hud.hidden = true;
    }
  }

  function render(data, { source } = {}) {
    // The LAN projection deliberately omits both names. Don't infer them from the selected cockpit.
    root.dataset.namesLocal = String((source === "SC" || source === "DEMO") &&
      !Object.hasOwn(data, "destination") && !Object.hasOwn(data, "place") && !!data.drive);
    const alert = /^MAJOR_(ON|FLASHING)$/.test(data.qdrv) ? "Grave" :
      /^MINOR_(ON|FLASHING)$/.test(data.qdrv) ? "Aviso" : "";
    warning.hidden = !alert;
    const text = alert ? "QDRV · " + (alert === "Grave" ? "Alerta grave" : "Aviso") + " del motor Quantum" : "";
    if (warning.textContent !== text) warning.textContent = text;
    warning.dataset.level = alert;

    sample = { drive: drive.has(data.drive) ? data.drive : null, progress: progress(data),
      spool: percent(data.spool), calibration: percent(data.calibration) };
    const key = JSON.stringify(sample);
    if (key === previous) return;
    previous = key;
    phase.textContent = drive.get(sample.drive) || "Sin lectura de motor";
    stage.dataset.phase = sample.drive || "";
    hint.textContent = sample.progress != null ? "Tramo observado" :
      jumping(data) ? "Sin referencia de avance" : "Carga / Calibración";
    if (!hud.hidden) renderer?.invalidate();
  }
  function change() { save(); configure(); }
  function toggle() { top = !top; configure(); }
  quality.addEventListener("change", change);
  view.addEventListener("click", toggle);
  configure();
  return { render, dispose() {
    quality.removeEventListener("change", change);
    view.removeEventListener("click", toggle);
    renderer?.dispose();
  } };
}

export function quantum({ grid, graphic, ui, remember }) {
  let display, format;
  graphic((root, number) => {
    format = number;
    display = diagram(root, ui, remember);
    return display.render;
  });
  function remaining(data) {
    const m = distance(data);
    return m == null ? "—" : m < 10000 ? format(m, " m") : format(m / 1000, " km");
  }
  grid([["Destino", destination]], "hero qn-destination");
  grid([["Ubicación", location]], "qn-location");
  grid([["Motor", d => drive.get(d.drive) || "—"], ["Tiempo restante", duration],
    ["Distancia", remaining], ["Combustible", "qt", "%"]], "pairs qn-travel");
  grid([["Avance calculado desde la primera lectura", progress, "%"]], "qn-progress");
  grid([["Carga", "spool", "%"], ["Calibración", "calibration", "%"]], "pairs qn-charge");
  return display;
}
