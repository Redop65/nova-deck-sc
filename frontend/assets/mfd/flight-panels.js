// Both panels consume the same read-only 7C.8A report. Nothing here polls the SDK.
import { landingState } from "./landing.js";
const valid = (v, min, max) => Number.isFinite(v) && min <= v && v <= max;
const format = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });
function reading(v, min, max, unit, signed = false) {
  if (!valid(v, min, max)) return "—";
  const kilo = (unit === "m" || unit === "m/s") && Math.abs(v) >= 10000;
  const value = kilo ? v / 1000 : v;
  return (signed && value >= .05 ? "+" : "") + format.format(Math.abs(value) < .05 ? 0 : value)
    + " " + (kilo ? "k" : "") + unit;
}

// Recycle the same compass ticks. Only the short angular distance around north
// is visible; a wrap or a recovered signal never spins through a full turn.
export function headingTape(root, ui) {
  const box = ui.node("div", "pfd-course");
  const heading = ui.node("strong", "pfd-heading", "—");
  const strip = ui.node("div", "pfd-strip");
  strip.setAttribute("aria-hidden", "true");
  const cardinal = new Map([[0, "N"], [90, "E"], [180, "S"], [270, "W"]]);
  const ticks = [];
  for (let i = -5; i <= 5; i++) {
    const tick = ui.node("span");
    tick.style.left = (50 + i * 14) + "%";
    strip.append(tick); ticks.push(tick);
  }
  const scale = ui.node("div", "pfd-scale");
  scale.append(strip);
  box.append(ui.node("span", "pfd-caption", "RUMBO"), heading, scale);
  root.append(box);
  let previous;
  return ({ measured: m }) => {
    const angle = m?.headingDeg;
    const ok = valid(angle, 0, 360);
    strip.hidden = !ok;
    if (!ok) { previous = undefined; heading.textContent = "—"; return; }
    const center = Math.round(angle / 10) * 10;
    if (center !== previous) {
      for (let i = 0; i < ticks.length; i++) {
        const mark = (center + (i - 5) * 10 + 360) % 360;
        ticks[i].textContent = cardinal.get(mark) || String(mark).padStart(3, "0");
        ticks[i].className = cardinal.has(mark) ? "cardinal" : "";
      }
      strip.style.transition = "none";
    } else strip.style.transition = "";
    previous = center;
    strip.style.transform = "translateX(" + ((center - angle) * 1.4) + "%)";
    heading.textContent = format.format(Math.round(angle * 10) % 3600 / 10) + "°";
  };
}

export function pfd({ ui, grid, graphic }) {
  graphic(root => headingTape(root, ui));
  grid([
    ["Velocidad", d => reading(d.measured?.speedMps, 0, 1e9, "m/s")],
    ["Altitud", d => reading(d.measured?.altitudeM, -1e15, 1e15, "m")],
  ], "hero pfd-primary");
  grid([
    ["Vertical", d => reading(d.measured?.verticalMps, -1e9, 1e9, "m/s", true)],
    ["Radar", d => reading(d.measured?.radarM, 0, 1e7, "m")],
    ["Fuerza G", d => reading(d.measured?.gForce, -1e6, 1e6, "G")],
    ["Pico G", d => reading(d.measured?.peakG, -1e6, 1e6, "G")],
  ], "pairs pfd-readings");
  grid([
    ["Aceleración · calc.", d => reading(d.calculated?.speedChangeMps2, -1e9, 1e9, "m/s²", true)],
    ["Giro · calc.", d => reading(d.calculated?.headingRateDegS, -180000, 180000, "°/s", true)],
  ], "pairs pfd-trends");
}

const deployments = new Map(Object.entries({
  RETRACTED: "Replegado", RETRACTING: "Replegando", DEPLOYED: "Extendido", DEPLOYING: "Desplegando",
}));
const assists = [
  ["Cruise", "cruise_mode"], ["Limitador", "speed_limiter"], ["G-Safe", "g_safe"], ["ESP", "esp"],
  ["Gravedad", "gravity_compensation"], ["Estabilidad", "stability"],
  ["Proximidad", "proximity_assist"], ["Aterrizaje", "proximity_assist_landing"],
];
const percent = v => valid(v, 0, 1) ? v * 100 : null;
const state = (value, yes = "ON", no = "OFF") => value === true ? yes : value === false ? no : "—";

export function landing({ ui, grid, graphic }) {
  let approach;
  graphic(root => {
    const banner = ui.node("strong", "landing-status");
    banner.setAttribute("role", "status");
    const gauge = ui.node("div", "landing-gauge");
    const track = ui.node("div", "landing-track"), bar = ui.node("span");
    track.setAttribute("aria-hidden", "true");
    track.append(bar);
    gauge.append(ui.node("span", "", "↓ −10"), track, ui.node("span", "", "+10 ↑"));
    root.append(banner, gauge);
    return report => {
      approach = landingState(report);
      const m = report.measured, v = m?.verticalMps;
      if (banner.textContent !== approach.label) banner.textContent = approach.label;
      root.dataset.approach = String(approach.level ?? "none");
      gauge.hidden = m?.drive === "TRAVELING" || !valid(v, -1e9, 1e9);
      const offset = gauge.hidden ? 0 : Math.max(-10, Math.min(10, v)) * 5;
      bar.style.left = (50 + Math.min(0, offset)) + "%";
      bar.style.width = Math.abs(offset) + "%";
    };
  });
  grid([
    ["Altura radar", d => reading(d.measured?.radarM, 0, 1e7, "m")],
    ["Vertical", d => reading(d.measured?.verticalMps, -1e9, 1e9, "m/s", true)],
  ], "hero pfd-primary");
  grid([
    ["Al terreno · est.", () => approach.eta === 0 ? "<0,1 s" : reading(approach.eta, 0, 60, "s")],
    ["Frenado total · est.", d => d.measured?.landed === false && d.measured.drive !== "TRAVELING"
      ? reading(d.estimated?.stopDistanceM, 0, 3e10, "m") : "—"],
  ], "pairs landing-estimates");
  grid([["Tren", d => deployments.get(d.measured?.gear) || "—"],
    ["VTOL", d => deployments.get(d.measured?.vtol) || "—"]], "pairs systems-gear");
}

export function flightSystems({ grid }) {
  grid([
    ["IFCS", d => state(d.measured?.settings?.ifcs_coupled?.active, "Coupled", "Decoupled")],
    ["Boost", d => d.measured?.boostCritical === true ? "Crítico" : state(d.measured?.boostEngaged)],
  ], "hero systems-mode");
  grid(assists.map(([label, key]) => [label, d => state(d.measured?.settings?.["ifcs_" + key]?.active)]),
    "systems-assist");
  grid([["Salida boost", d => percent(d.measured?.boostOutput), "%"],
    ["Reserva boost", d => percent(d.measured?.boostReserves), "%"]], "pairs");
  grid([["Tren", d => deployments.get(d.measured?.gear) || "—"],
    ["VTOL", d => deployments.get(d.measured?.vtol) || "—"]], "pairs systems-gear");
}
