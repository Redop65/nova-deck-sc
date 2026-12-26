import { corvette } from "./flight-mesh.js";
import { createHologram, holoControls } from "./holo-renderer.js";
import { drawShields, shieldTone } from "./shield-shell.js";

const hull = corvette().map(({ points, shade }) => ({
  shade, points: points.map(point => point.map(v => .74 * v)),
}));
const labels = ["Proa", "Popa", "Babor", "Estribor"];
const percent = n => Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;

function readings(data) {
  const health = percent(data.health), total = percent(data.shields);
  const faces = Array.isArray(data.faces) && [1, 2, 4].includes(data.faces.length)
    ? data.faces.map(percent) : [];
  const sectors = faces.length ? faces : total != null ? [total] : [];
  const hit = /^MAJOR_(ON|FLASHING)$/.test(data.hit) ? "critical"
    : /^MINOR_(ON|FLASHING)$/.test(data.hit) ? "low" : null;
  return { health, total, faces, sectors, hit };
}

export function shipDisplay(root, ui, number, shields, remember) {
  const { toolbar, quality, view, mode, save } = holoControls(root, ui, "ship", "nave", remember);
  const classic = ui.node("div", "fd-classic");
  const drawClassic = shields(classic, number);
  const hud = ui.node("div", "fd-hud sh-hud");
  const stage = ui.node("div", "sh-stage");
  const canvas = ui.node("canvas", "sh-canvas");
  canvas.setAttribute("aria-hidden", "true");
  const type = ui.node("span", "sh-type");
  const faces = ui.node("div", "sh-faces");
  const cells = labels.map(() => {
    const box = ui.node("div", "sh-face");
    const title = ui.node("span"), value = ui.node("strong");
    box.append(title, value); faces.append(box);
    return { box, title, value };
  });
  const status = ui.node("div", "sh-status");
  status.setAttribute("role", "status");
  stage.append(canvas, type);
  hud.append(stage, faces);
  root.append(toolbar, hud, classic, status);

  let renderer, top = false, latest = readings({}), previous, graphicKey;
  function configure() {
    const legacy = quality.value === "classic";
    hud.hidden = legacy; classic.hidden = !legacy;
    view.hidden = legacy || quality.value === "eco";
    view.textContent = top ? "Perspectiva" : "Dorsal";
    mode.textContent = legacy ? "DIAL" : "ESQUEMA";
    if (legacy) return;
    try {
      renderer ??= createHologram(canvas, hull, active => {
        if (hud.hidden) return;
        mode.textContent = active === "OFF" ? "DATOS" : "ESQUEMA " + active;
        view.hidden = active !== "3D";
        stage.hidden = active === "OFF";
      }, (ctx, camera) => drawShields(ctx, camera, latest));
      renderer.configure(quality.value, top);
    } catch {
      mode.textContent = "DATOS"; view.hidden = stage.hidden = true;
    }
  }
  function render(data, { source, shipId } = {}) {
    latest = readings(data);
    const { health, total, faces: values, sectors, hit } = latest;
    const same = previous && previous.source === source && previous.shipId === shipId &&
      previous.faces.length === values.length;
    const loss = same && health != null && previous.health != null && health < previous.health;
    const event = hit ? (hit === "critical" ? "Impacto grave" : "Impacto")
      : loss ? "Baja de integridad" : null;
    const state = health == null ? "Integridad sin datos" : health < 50 ? "Integridad crítica"
      : health < 100 ? "Integridad reducida" : "Integridad completa";
    const text = event ? event + " · " + state : state;
    if (status.textContent !== text) status.textContent = text;
    const tone = health == null ? "unknown" : health < 50 ? "critical" : health < 100 ? "low" : "normal";
    status.dataset.tone = tone === "critical" ? tone : hit || tone;
    root.dataset.hull = tone;
    root.dataset.shield = shieldTone(total);
    // A shield drain (including Quantum) alone is NOT a projectile hit.
    stage.dataset.pulse = hit && (!same || !previous.hit) ? hit : loss ? tone : "";
    previous = { ...latest, source, shipId };

    const key = JSON.stringify([health, values.length, sectors]);
    if (key === graphicKey) return;
    graphicKey = key;
    const count = values.length;
    type.textContent = count === 4 ? "4 CARAS" : count === 2 ? "2 CARAS" : count ? "BURBUJA"
      : sectors.length ? "GLOBAL" : "ESCUDOS SIN DATOS";
    cells.forEach(({ box, title, value }, i) => {
      box.hidden = i >= sectors.length;
      const n = sectors[i] ?? null;
      title.textContent = count > 1 ? labels[i] : count ? "Burbuja" : "Global";
      value.textContent = number(n, "%");
      box.dataset.tone = shieldTone(n);
      box.style.setProperty("--charge", (n ?? 0) + "%");
    });
    drawClassic({ faces: values });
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
