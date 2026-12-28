import { createMissionRoute } from "./mission-route.js";

const actions = { pickup: "Recogida", delivery: "Entrega", visit: "Visita" };
const states = { manual: "Manual", matched: "Sugerencia", review: "Revisar", unknown: "Sin identificar" };

export function createCollector(ui, root, api, announce) {
  const { node } = ui;
  function select(label, options) {
    const field = node("select");
    field.setAttribute("aria-label", label);
    for (const [key, title] of Object.entries(options)) {
      const option = node("option", "", title);
      option.value = key;
      field.append(option);
    }
    return field;
  }
  const box = node("details", "mc-panel");
  const title = node("summary"), location = node("small", "mw-source");
  const controls = node("div", "mc-row");
  const system = select("Sistema del catálogo", { Stanton: "Stanton", Pyro: "Pyro", Nyx: "Nyx" });
  const catalog = ui.button("Consultar catálogo", () => loadAtlas(system.value));
  const coverage = node("small", "mw-source");
  const list = node("div", "mc-list");
  const note = node("small", "mc-note");
  note.setAttribute("role", "status");
  const reload = ui.button("Recargar registro", () => { editing = null; return read(); });
  const editor = node("div", "mc-editor");
  const prompt = node("span");
  const action = select("Operación", { "": "Elige operación", ...actions });
  const destination = node("input");
  destination.setAttribute("aria-label", "Destino");
  destination.placeholder = "Nombre del destino";
  destination.maxLength = 120;
  const save = ui.button("Confirmar", async () => {
    if (!editing || !action.value || !destination.value.trim()) {
      note.textContent = "Indica la operación y el destino.";
      return;
    }
    const { signal } = controller;
    save.disabled = true;
    try {
      await api.edit({ ...editing, action: action.value, destination: destination.value.trim() }, signal);
      if (signal.aborted) return;
      editing = null;
      await read();
    } catch (error) {
      if (!signal.aborted) note.textContent = error.message;
    } finally { if (!signal.aborted) save.disabled = false; }
  });
  editor.append(prompt, action, destination, save);
  controls.append(system, catalog);
  box.append(title, location, controls, coverage,
    node("small", "mw-source", "Seguimientos observados · Cambiar de contrato no confirma su finalización."),
    list, editor, note, reload);
  box.hidden = editor.hidden = true;
  root.append(box);
  const route = createMissionRoute(ui, root, announce, undefined, undefined, loadAtlas, loadPositions);
  let controller, revision, snapshot, editing, lastSource, serial = 0, atlasTicket = 0;
  const loadingPositions = new Set();
  const inflight = new Map();

  function render(data) {
    snapshot = data;
    route.render(data);
    editor.hidden = true;
    const current = data.records.find(r => r.id === data.current);
    const steps = current?.steps;
    title.textContent = ["Registro de misiones", data.records.length, steps?.[steps.length - 1]?.destination]
      .filter(v => v != null).join(" · ");
    list.replaceChildren(...data.records.map(record => {
      const entry = node("details");
      entry.open = record === current;
      entry.append(node("summary", "", (entry.open ? "En seguimiento" : "Observado") + " · " +
        (record.title || "Contrato") + " · " + new Date(record.at).toLocaleTimeString("es-CL")));
      for (const step of record.steps) {
        const row = node("div", "mc-step");
        const edit = node("button", "mfd-widget-control", step.manual ? "Editar" : "Revisar");
        edit.type = "button";
        edit.dataset.step = String(step.id);
        const matches = step.candidates.map(p => [p.name, p.orbit, p.system].filter(Boolean).join(" / "));
        row.append(node("strong", "", [actions[step.action], step.destination, states[step.confidence]]
          .filter(Boolean).join(" · ")), node("span", "", step.text || "Sin objetivo visible"));
        if (matches.length) row.append(node("small", "mw-source", matches.join(" · ")));
        row.append(edit);
        entry.append(row);
      }
      return entry;
    }));
  }

  ui.listen(list, "click", event => {
    const id = Number(event.target.dataset.step);
    if (!id || save.disabled) return;
    const step = snapshot.records.flatMap(r => r.steps).find(s => s.id === id);
    if (!step) return;
    editing = { step: id, revision: snapshot.revision };
    prompt.textContent = step.text || "Objetivo manual";
    action.value = actions[step.action] ? step.action : "";
    destination.value = step.destination || "";
    editor.hidden = false;
    destination.focus();
  });
  async function read() {
    const ticket = ++serial;
    const { signal } = controller;
    if (editing) {
      note.textContent = "Hay cambios. Recarga para descartar el borrador y verlos.";
      return;
    }
    editor.hidden = true;
    note.textContent = "Leyendo registro…";
    try {
      const data = await api.read(signal);
      if (signal.aborted || ticket !== serial || editing) return;
      render(data);
      note.textContent = data.records.length ? "Correcciones compartidas solo durante esta sesión." : "Sigue un contrato para comenzar.";
    } catch (error) {
      if (!signal.aborted && ticket === serial) note.textContent = error.message;
    }
  }
  async function loadPositions(name, refresh) {
    if (!controller || !api.positions || loadingPositions.has(name)) return;
    loadingPositions.add(name);
    route.loadingPositions(name);
    const { signal } = controller;
    try {
      const response = await api.positions(name, refresh, signal);
      if (!signal.aborted) route.positions(response, refresh, name);
    } catch {
      if (!signal.aborted) route.positions(null, refresh, name);
    } finally {
      if (!signal.aborted) loadingPositions.delete(name);
    }
  }
  async function loadAtlas(name) {
    const ticket = ++atlasTicket;
    const { signal } = controller;
    if (route.active(name)) void loadPositions(name, false);
    system.value = name;
    catalog.disabled = system.disabled = true;
    coverage.textContent = "Consultando " + system.value + "…";
    try {
      const pending=inflight.get(name) || {response:api.geography(name,signal)};
      pending.ticket=ticket;
      inflight.set(name,pending);
      const data = await pending.response;
      if (signal.aborted || pending.ticket!==ticket) return;
      inflight.delete(name);
      route.catalog(data);
      if (ticket !== atlasTicket) {
        if (!editing && route.active(name)) await read();
        return;
      }
      const sources = Object.values(data.feeds);
      const status = sources.every(f => f.source === "unavailable") ? "Solo nombres locales" :
        sources.some(f => f.stale || f.source === "unavailable") ? "Cobertura parcial o antigua" :
        sources.some(f => f.source === "uex") ? "UEX" : "Caché UEX";
      coverage.textContent = [data.system, status, data.places + " ubicaciones",
        data.reference + "/" + data.pairs + " pares de referencia"].join(" · ");
      if (!editing) await read();
    } catch (error) {
      if (signal.aborted) return;
      if (ticket === atlasTicket) coverage.textContent = error.message;
      if (inflight.get(name)?.ticket===ticket) {
        inflight.delete(name);
        route.failed(name, error.message);
      }
    } finally {
      if (!signal.aborted) {
        if (ticket === atlasTicket) catalog.disabled = system.disabled = false;
      }
    }
  }
  function dispose() {
    route.dispose();
    controller?.abort();
    loadingPositions.clear();
    inflight.clear();
    controller = revision = snapshot = editing = lastSource = null;
    box.hidden = editor.hidden = true;
    save.disabled = catalog.disabled = system.disabled = false;
    list.replaceChildren();
    destination.value = prompt.textContent = note.textContent = location.textContent = title.textContent = "";
  }
  return { dispose, update(data, source) {
    if (controller && source === lastSource && data.state === "pending" && !data.restricted && data.collectionRevision) {
      if (revision !== null) {
        ++serial;
        revision = null;
        route.invalidate();
        box.hidden = true;
      }
      return;
    }
    if (data.restricted || !data.collectionRevision || !["SC", "DEMO"].includes(source) ||
        !["active", "idle"].includes(data.state)) {
      if (controller) dispose();
      return;
    }
    if (lastSource && source !== lastSource) dispose();
    lastSource = source;
    location.textContent = data.location?.join(" › ") || "";
    const changed = revision !== data.collectionRevision;
    if (!controller) {
      controller = new AbortController();
      title.textContent = "Registro de misiones";
    }
    if (changed) route.invalidate();
    route.update(data, source);
    box.hidden = false;
    if (!changed) return;
    revision = data.collectionRevision;
    void read();
  } };
}
