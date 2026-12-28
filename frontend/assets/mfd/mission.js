import { createCollector } from "./mission-collector.js";

// The server owns the observation journal. No game commands, storage or extra polling.
const events = { tracked: "Seguimiento", updated: "Actualización", untracked: "Fin de seguimiento" };
const clock = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function progress(item) {
  return item.total > 0 && Number.isInteger(item.completed) ? item.completed + " / " + item.total : "—";
}

export function countdown(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds < 0) return "Sin plazo informado";
  if (!seconds) return "Plazo alcanzado";
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
}

// Only fixed phrases are spoken, never game text or player information.
export function missionAlerts() {
  let sequence, limit, lastSeconds;
  return data => {
    if (data.state === "pending") return;
    if (!["active", "idle"].includes(data.state)) {
      sequence = limit = lastSeconds = undefined;
      return;
    }
    const entry = data.history?.[0];
    if (!entry) {
      if (data.state === "idle") sequence = 0;
      return;
    }
    const changed = entry.sequence !== sequence;
    const first = sequence === undefined;
    sequence = entry.sequence;
    if (limit !== data.endsAt || (changed && entry.event === "tracked")) lastSeconds = undefined;
    limit = data.endsAt;
    const previous = lastSeconds;
    lastSeconds = data.seconds;
    if (Number.isFinite(previous) && Number.isFinite(data.seconds)) {
      for (const [threshold, phrase] of [[0, "Plazo alcanzado"], [60, "Queda un minuto"], [300, "Quedan cinco minutos"]]) {
        if (previous > threshold && data.seconds <= threshold) return phrase;
      }
    }
    if (changed && !first) return { tracked: "Nuevo contrato en seguimiento",
      updated: "Misión actualizada", untracked: "Fin del seguimiento" }[entry.event];
  };
}

let owner;
export function voiceControl(ui, root, synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance) {
  let voice, current;
  const button = ui.button("VOZ OFF", toggle);
  const note = ui.node("small", "mw-source");
  const controls = ui.node("div", "mw-controls");
  controls.append(button);
  root.append(controls, note);
  function silence() {
    if (!current) return;
    current = null;
    synth.cancel();
  }
  function stop(message = "") {
    if (owner === stop) owner = undefined;
    voice = null;
    button.textContent = "VOZ OFF";
    button.setAttribute("aria-pressed", "false");
    note.textContent = message;
    note.hidden = !message;
    silence();
  }
  function say(text) {
    if (!voice || !text) return;
    try {
      silence();
      const line = new Utterance(text);
      current = line;
      line.voice = voice;
      line.lang = voice.lang;
      line.onend = () => { if (current === line) current = null; };
      line.onerror = () => { if (current === line) stop("Voz no disponible. Vuelve a intentarlo."); };
      synth.speak(line);
    } catch { stop("El navegador no pudo reproducir la voz."); }
  }
  function toggle() {
    if (voice) return stop();
    voice = synth.getVoices().find(v => v.localService && /^es($|[-_])/i.test(v.lang));
    if (!voice) return stop("Falta una voz local en español. Instálala en tu dispositivo y vuelve a intentar.");
    owner?.();
    owner = stop;
    button.textContent = "VOZ ON";
    button.setAttribute("aria-pressed", "true");
    note.hidden = true;
    say("Avisos de misión activados");
  }
  stop();
  if (!synth?.getVoices || !Utterance) {
    button.disabled = true;
    button.textContent = "VOZ NO DISPONIBLE";
  } else synth.getVoices(); // Some browsers populate the list asynchronously.
  return { stop, say, silence };
}

export function mission({ ui, graphic, remember }, missions) {
  let voice, collector;
  graphic(root => {
    const headline = ui.node("strong", "mission-title");
    const giver = ui.node("span", "mw-source");
    const objective = ui.node("div", "mission-objective");
    const metrics = ui.node("div", "mission-metrics");
    const count = ui.node("span"), time = ui.node("strong");
    metrics.append(count, time);
    const bar = ui.node("progress");
    bar.setAttribute("aria-label", "Objetivos visibles completados");
    const log = ui.node("details", "mw-history");
    const title = ui.node("summary"), list = ui.node("ol");
    log.append(title, list);
    root.append(headline, giver, objective, metrics, bar, log);
    if (remember && missions) collector = createCollector(ui, root, missions, phrase => voice?.say(phrase));
    if (remember) voice = voiceControl(ui, root);
    const nextAlert = missionAlerts();
    let lastHistory;
    return (data, { source } = {}) => {
      collector?.update(data, source);
      const active = data.state === "active";
      headline.textContent = active ? data.title || "Contrato en seguimiento" :
        ({ idle: "Sin contrato en seguimiento", pending: "Recibiendo objetivo…" })[data.state] || "Sin lectura de contrato";
      giver.textContent = active ? data.giver || "" : "";
      giver.hidden = !giver.textContent;
      objective.hidden = metrics.hidden = !active;
      objective.textContent = !active ? "" : data.restricted ? "Texto privado · ver en el PC" :
        data.objective || "Sin objetivo visible";
      count.textContent = active ? "Objetivos · " + progress(data) : "";
      time.textContent = active ? countdown(data.seconds) : "";
      time.dataset.urgent = String(active && Number.isFinite(data.seconds) && data.seconds <= 300);
      bar.hidden = !active || !(data.total > 0);
      if (!bar.hidden) { bar.max = data.total; bar.value = data.completed; }
      const entries = data.history || [];
      const signature = JSON.stringify([source, entries[0], entries.length]);
      if (signature !== lastHistory) {
        lastHistory = signature;
        title.textContent = "Historial de sesión · " + entries.length;
        list.replaceChildren(...entries.map(entry => ui.node("li", "", [
          clock.format(new Date(entry.at)), events[entry.event], entry.title, progress(entry), entry.objective,
        ].filter(Boolean).join(" · "))));
      }
      if (source === "SC" || source === "DEMO") {
        const phrase = nextAlert(data);
        if (!data.state || data.state === "unknown") voice?.silence();
        if (phrase) voice?.say(source === "DEMO" ? "Simulación. " + phrase : phrase);
      } else { nextAlert({}); voice?.silence(); }
    };
  });
  return { dispose() { voice?.stop(); collector?.dispose(); } };
}
