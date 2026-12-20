import { createWarningSession, validateWarning } from "./warning-engine.js";

const levels = ["CRÍTICA", "AVISO", "INFO"];
const sources = { SC: "JUEGO", DEMO: "DEMO · SIMULADO", PREVIEW: "VISTA PREVIA · SIMULADO" };
const clock = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function chime(context) {
  const oscillator = context.createOscillator(), volume = context.createGain();
  const start = context.currentTime;
  oscillator.frequency.value = 740;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(0.07, start + 0.015);
  volume.gain.linearRampToValueAtTime(0, start + 0.18);
  oscillator.connect(volume); volume.connect(context.destination);
  oscillator.start(start); oscillator.stop(start + 0.19);
}

export const masterWarning = Object.freeze({
  kind: "master-warning", version: 1, minimum: { columns: 3, rows: 5, width: 240, height: 300 },
  capabilities: ["read-telemetry"], dataSource: "telemetry", validate: validateWarning,
  mount({ root, widget, ui, alive, subscribeTelemetry, sessionFor }) {
    const session = sessionFor(createWarningSession);
    let audio = null, timer, lastPaint = "", rows = [], coverage = 0, source = "", label = "Sin telemetría";
    ui.header(widget.config.title, widget.config.description);
    const origin = ui.node("small", "mw-source"), count = ui.node("strong", "mw-count");
    count.setAttribute("role", "status");
    const list = ui.node("ul", "mw-list"), controls = ui.node("div", "mw-controls");
    const history = ui.node("details", "mw-history"), summary = ui.node("summary"), log = ui.node("ol");
    const ack = ui.button("ACK", () => { session.acknowledge(); paint(); });
    ack.setAttribute("aria-label", "Reconocer alertas activas");
    const mute = ui.button("MUTE 2 MIN", () => { session.toggleMute(); paint(); });
    const sound = ui.button("SONIDO OFF", async () => {
      if (audio) { closeAudio(); paint(); return; }
      if (source === "PREVIEW") return;
      try {
        const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
        audio = new Audio();
        await audio.resume();
        if (alive() && audio) {
          if (audio.state !== "running") throw Error();
          paint();
        }
      } catch {
        closeAudio();
        if (alive()) { sound.textContent = "SIN AUDIO"; sound.disabled = true; }
      }
    });
    controls.append(ack, mute, sound);
    history.append(summary, log);
    root.append(origin, count, list, controls, history);
    function closeAudio() {
      if (audio) { void audio.close().catch(() => {}); audio = null; }
    }
    function paint() {
      const muted = session.muted;
      const signature = JSON.stringify([source, label, rows, coverage, muted, Boolean(audio), session.history[0]]);
      if (lastPaint === signature) return;
      lastPaint = signature;
      clearTimeout(timer);
      if (muted) timer = setTimeout(() => { if (alive()) paint(); }, session.remaining());
      root.dataset.source = source;
      root.dataset.warning = rows.length ? String(rows[0].level) : "none";
      origin.textContent = [sources[source], source === "PREVIEW" ? "" : label, coverage + "/8 señales"].filter(Boolean).join(" · ");
      count.textContent = rows.length ? rows.length + (rows.length === 1 ? " ACTIVA" : " ACTIVAS") + " · " + rows.filter(r => !r.ack).length + " SIN ACK"
        : coverage ? "Sin alertas en las señales disponibles" : "Sin lecturas válidas";
      list.replaceChildren(...rows.map(row => {
        const item = ui.node("li");
        item.dataset.level = String(row.level);
        item.append(ui.node("small", "", levels[row.level] + (row.ack ? " · ACK" : "")),
          ui.node("span", "", row.label), ui.node("b", "", row.value));
        return item;
      }));
      ack.disabled = !rows.some(r => !r.ack);
      mute.textContent = muted ? "REANUDAR" : "MUTE 2 MIN";
      mute.setAttribute("aria-pressed", String(muted));
      sound.disabled = source === "PREVIEW" || sound.textContent === "SIN AUDIO";
      if (sound.textContent !== "SIN AUDIO") sound.textContent = audio ? "SONIDO ON" : "SONIDO OFF";
      sound.setAttribute("aria-pressed", String(Boolean(audio)));
      summary.textContent = "HISTORIAL · " + session.history.length;
      log.replaceChildren(...session.history.map(entry => ui.node("li", "",
        clock.format(entry.time) + " · " + entry.context + " · " + entry.event + " · " + entry.label + " · " + entry.value)));
    }
    paint();
    const unsubscribe = subscribeTelemetry?.(widget.kind, sample => {
      if (!alive()) return;
      source = sample.source; label = sample.label;
      if (!Object.hasOwn(sample, "data")) { paint(); return; } // Subscription, not a new frame.
      const update = session.update(widget.config, sample);
      rows = update.rows; coverage = update.coverage;
      if (audio && update.tone && source !== "PREVIEW") {
        try { chime(audio); } catch { closeAudio(); }
      }
      paint();
    });
    return { dispose() { unsubscribe?.(); clearTimeout(timer); closeAudio(); } };
  },
});
