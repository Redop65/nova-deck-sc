import { headingTape } from "./flight-panels.js";
import { landingState } from "./landing.js";
import { corvette } from "./flight-mesh.js";
import { createHologram, holoControls } from "./holo-renderer.js";

const hull = corvette();
const valid = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const decimals = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1, useGrouping: false });
function compact(n) {
  return Math.abs(n) >= 1e5 ? n.toExponential(1) : decimals.format(Math.abs(n) < .05 ? 0 : n);
}

// Fixed tape windows: the scale moves, but labels and the exact value never
// cross into the neighbouring instrument, even with very large altitudes.
function tape(parent, ui, speed) {
  const el = ui.node("div", "fd-tape " + (speed ? "fd-speed" : "fd-alt"));
  const scale = ui.node("div", "fd-ticks");
  scale.setAttribute("aria-hidden", "true");
  const ticks = Array.from({ length: 9 }, (_, i) => {
    const tick = ui.node("span");
    tick.style.top = (50 + (i - 4) * 19) + "%";
    scale.append(tick);
    return tick;
  });
  const value = ui.node("strong", "", "—"), unit = ui.node("small");
  const slot = ui.node("div", "fd-slot");
  const window = ui.node("div", "fd-window");
  window.append(scale);
  slot.append(window, value);
  el.append(ui.node("b", "", speed ? "VEL" : "ALT"), slot, unit);
  parent.append(el);
  let previous;
  return raw => {
    const ok = speed ? valid(raw, 0, 1e9) : valid(raw, -1e15, 1e15);
    const kilo = ok && Math.abs(raw) >= 10000;
    const n = kilo ? raw / 1000 : raw;
    const text = ok ? compact(n) : "—";
    value.textContent = text;
    value.dataset.long = String(text.length > 5);
    unit.textContent = (kilo ? "k" : "") + (speed ? "m/s" : "m");
    scale.hidden = !ok || Math.abs(n) >= 99900;
    if (scale.hidden) { previous = null; return; }
    const step = Math.max(kilo ? .1 : speed ? 5 : 10, 10 ** (Math.floor(Math.log10(Math.abs(n) || 1)) - 1));
    const anchor = Math.round(n / step);
    const key = [anchor, step, kilo].join(":");
    if (key !== previous) {
      ticks.forEach((tick, i) => {
        const mark = (anchor + 4 - i) * step;
        tick.hidden = speed && mark < 0;
        tick.textContent = compact(mark);
      });
      scale.style.transition = "none";
    } else scale.style.transition = "";
    previous = key;
    scale.style.transform = "translateY(" + ((n / step - anchor) * 19) + "%)";
  };
}

function dial(parent, ui) {
  const gauge = ui.node("div", "fd-core");
  const stage = ui.node("div", "fd-stage");
  const canvas = ui.node("canvas", "fd-hull");
  canvas.setAttribute("aria-hidden", "true");
  const ring = ui.node("div", "fd-ring");
  ring.setAttribute("aria-hidden", "true");
  const g = ui.node("strong", "fd-g", "—");
  g.title = "Fuerza actual · escala del arco de 0 a 10 G en magnitud";
  stage.append(ring, canvas);
  gauge.append(stage, g);
  parent.append(gauge);
  return { canvas, update(n) {
    const ok = valid(n, -1e6, 1e6);
    g.textContent = ok ? compact(n) + " G" : "— G";
    ring.style.setProperty("--sweep", (ok ? Math.min(10, Math.abs(n)) * 28 : 0) + "deg");
  } };
}

export function flightDisplay(root, ui, number, compass, remember) {
  const { toolbar, quality, view, mode, save } = holoControls(root, ui, "flight", "vuelo", remember);
  const classic = ui.node("div", "fd-classic");
  const drawClassic = compass(classic, number);
  const hud = ui.node("div", "fd-hud");
  const heading = headingTape(hud, ui);
  const frame = ui.node("div", "fd-frame");
  const speed = tape(frame, ui, true), core = dial(frame, ui), alt = tape(frame, ui, false);
  const readouts = ui.node("div", "fd-readouts");
  const radar = ui.node("strong"), vertical = ui.node("strong");
  for (const [title, field] of [["RADAR", radar], ["V/S", vertical]]) {
    const box = ui.node("div");
    box.append(ui.node("span", "", title), field); readouts.append(box);
  }
  const alert = ui.node("div", "fd-approach");
  alert.setAttribute("role", "status");
  hud.append(frame, readouts, alert);
  root.append(toolbar, hud, classic);
  let top = false, latest = {}, renderer;
  function render(data) {
    latest = data;
    if (hud.hidden) { drawClassic(data); return; }
    heading({ measured: { headingDeg: data.heading } });
    speed(data.speed); alt(data.alt); core.update(data.g);
    const r = data.radar, v = data.vs;
    radar.textContent = !valid(r, 0, 1e7) ? "—" : r >= 10000 ? compact(r/1000) + " km" : compact(r) + " m";
    vertical.textContent = !valid(v, -1e9, 1e9) ? "—" :
      (v >= .05 ? "↑ +" : v <= -.05 ? "↓ " : "") +
      (Math.abs(v) >= 10000 ? compact(v/1000) + " km/s" : compact(v) + " m/s");
  }
  function approach(report) {
    const state = landingState(report);
    const proximity = report?.measured?.proximity;
    const level = /^MAJOR_(ON|FLASHING)$/.test(proximity) ? 0 : /^MINOR_(ON|FLASHING)$/.test(proximity) ? 1 : null;
    const labels = [state.label];
    if (state.eta != null) labels.push("Est. " + (state.eta < .1 ? "<0,1" : compact(state.eta)) + " s");
    if (level != null) labels.push("Proximidad");
    const message = labels.join(" · ");
    if (message !== alert.textContent) alert.textContent = message;
    alert.dataset.level = String(Math.min(state.level ?? 2, level ?? 2));
  }
  function configure() {
    const legacy = quality.value === "classic";
    root.dataset.flightView = quality.value;
    hud.hidden = legacy; classic.hidden = !legacy;
    view.hidden = legacy || quality.value === "eco";
    view.textContent = top ? "Perspectiva" : "Dorsal";
    mode.textContent = legacy ? "DIAL" : "ESQUEMA";
    if (!legacy) {
      try {
        renderer ??= createHologram(core.canvas, hull, active => {
          if (hud.hidden) return;
          mode.textContent = active === "OFF" ? "DATOS" : "ESQUEMA " + active;
          view.hidden = active !== "3D";
        });
        renderer.configure(quality.value, top);
      } catch {
        mode.textContent = "DATOS"; view.hidden = true;
      }
    }
    render(latest);
  }
  function change() {
    save();
    configure();
  }
  function toggle() { top = !top; configure(); }
  quality.addEventListener("change", change);
  view.addEventListener("click", toggle);
  configure(); approach();
  return { render, approach, dispose() {
    quality.removeEventListener("change", change);
    view.removeEventListener("click", toggle);
    renderer?.dispose();
  } };
}
