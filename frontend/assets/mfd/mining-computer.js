import { parseManualValue } from "./manual-data-display.js";
import { createAssistant } from "./mining-assistant.js";
import { createOperations } from "./mining-operations.js";
import { createIntelligence } from "./mining-intelligence.js";

const number = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 });
const money = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
const fmt = (n, unit = "") => n == null ? "—" : number.format(n) + unit;
const credits = n => n == null ? "—" : money.format(n) + " aUEC";
const modes = new Map(Object.entries({
  MINING: "Minería", SCANNING: "Escaneo", FLIGHT: "Vuelo", INACTIVE: "Inactivo",
  COMBAT: "Combate", TURRET: "Torreta", MISSILE: "Misiles", QUANTUM_NAVIGATION: "Quantum",
  REFUEL: "Repostaje", SALVAGE: "Salvage",
}));
const sum = values => values.reduce((a, b) => a + b, 0);
const milli = n => Math.round(n * 1000);

// Composition applies to scanned mass only. Cargo is an independent observation.
export function calculateRun({ mass, capacity, inerts, cost, ores }) {
  const names = new Set();
  const rows = ores.map(o => {
    if (!o.name) throw Error("Indica el nombre de cada mineral.");
    const key = o.name.toLowerCase();
    if (names.has(key)) throw Error("Combina las filas del mismo mineral.");
    names.add(key);
    const part = mass != null && o.share != null ? mass * o.share / 100 : null;
    const refined = o.scu === 0 ? 0 : o.scu != null && o.recovery != null ? o.scu * o.recovery / 100 : null;
    const value = refined === 0 ? 0 : refined != null && o.price != null ? refined * o.price : null;
    return { part, refined, value };
  });
  const shares = ores.filter(o => o.share != null);
  const share = shares.length ? sum(shares.map(o => milli(o.share))) / 1000 : null;
  if (share > 100) throw Error("Los porcentajes de la roca superan el 100 %.");
  if (capacity === 0) throw Error("La capacidad debe ser mayor que cero.");
  const complete = inerts != null && ores.every(o => o.scu != null);
  const used = complete ? (milli(inerts) + sum(ores.map(o => milli(o.scu)))) / 1000 : null;
  const free = used != null && capacity != null ? (milli(capacity) - milli(used)) / 1000 : null;
  const total = field => rows.length && rows.every(r => r[field] != null) ? sum(rows.map(r => r[field])) : null;
  const gross = total("value");
  return { rows, share, used, free, refined: total("refined"), gross,
    net: gross != null && cost != null ? gross - cost : null };
}

const runFields = [
  ["site", "Zona / roca", "text", 100], ["mass", "Masa escaneada"],
  ["capacity", "Capacidad · SCU"], ["inerts", "Inertes · SCU"], ["cost", "Costes · aUEC"],
];
const oreFields = [
  ["name", "Mineral", "text", 48], ["share", "Roca · %", "decimal", 100],
  ["scu", "A bordo · SCU"], ["recovery", "Rinde · %", "decimal", 100], ["price", "aUEC / SCU"],
];

export const miningComputer = Object.freeze({
  kind: "mining-computer", version: 1, dataSource: "manual",
  capabilities: ["read-data", "write-manual", "read-telemetry"],
  minimum: { columns: 3, rows: 6, width: 240, height: 360 },
  validate(config) {
    if (typeof config?.title !== "string" || !config.title.trim() || config.title.length > 120 ||
        (config.description !== undefined && (typeof config.description !== "string" || config.description.length > 500)) ||
        Object.keys(config).some(k => !["title", "description"].includes(k))) throw Error("Configuración minera inválida.");
  },
  mount({ root, widget, ui, session, alive, confirm, temporary, subscribeTelemetry, readMarket }) {
    const node = ui.node;
    ui.header(widget.config.title, widget.config.description);
    const panel = node("div", "mine-panel"), mode = node("div", "mine-mode", "OPERADOR // Sin telemetría");
    const summary = node("dl", "mine-summary"), meter = node("progress");
    meter.setAttribute("aria-label", "Ocupación manual de bodega");
    const cells = {};
    for (const [key, title] of [["used", "Carga · SCU"], ["free", "Libres · SCU"], ["share", "Roca registrada"],
      ["refined", "Refinado · SCU"], ["gross", "Venta est."], ["net", "Neto est."]]) {
      const box = node("div");
      cells[key] = node("dd", "", "—");
      box.append(node("dt", "", title), cells[key]); summary.append(box);
    }
    const inputs = node("fieldset", "mine-fields"), common = node("div", "mine-general");
    const list = node("div", "mine-list"), rows = [];
    const notice = node("p", "mine-note");
    const provenance = node("p", "mfd-widget-provenance");
    const footer = node("div", "mfd-widget-footer");
    root.append(mode, panel, provenance, footer);
    const status = ui.status();
    let dirty = false, busy = false;

    function fields(parent, spec, values, controls = {}) {
      const result = {};
      for (const [key, caption, kind = "decimal", max = 1e9] of spec) {
        const label = node("label", "", caption);
        const input = node("input");
        controls[key] = input;
        input.type = "text"; input.inputMode = kind; input.autocomplete = "off";
        input.maxLength = kind === "text" ? max : 18;
        input.value = String(values?.[key] ?? "");
        input.placeholder = kind === "text" ? (key === "site" ? "Referencia" : "Nombre") : "—";
        label.append(input); parent.append(label);
        result[key] = () => {
          const raw = input.value.trim();
          if (kind === "text") return raw;
          if (!raw) return null;
          try { return parseManualValue(raw, { minimum: 0, maximum: max, precision: 3 }); }
          catch (error) { throw Error(caption + ": " + error.message); }
        };
      }
      return () => Object.fromEntries(Object.entries(result).map(([key, read]) => [key, read()]));
    }
    let readCommon;
    function appendOre(ore) {
      const block = node("div", "mine-row"), group = node("div", "mine-ore");
      const controls = {};
      const read = fields(group, oreFields, ore, controls), output = node("p", "mine-yield");
      const remove = node("button", "mfd-widget-control", "Quitar");
      remove.type = "button";
      group.append(remove); block.append(group, output); list.append(block);
      rows.push({ read, output, block, remove, controls });
    }
    function applyPrice(quote) {
      const match = rows.find(row => row.controls.name.value.trim().toLowerCase() === quote.name.toLowerCase());
      if (match) {
        const input = match.controls.price;
        if (input.value.trim() && !confirm("¿Reemplazar el precio de " + quote.name + " en este lote?")) return false;
        input.value = String(quote.price);
      } else {
        if (rows.length >= 12) throw Error("El lote ya tiene 12 minerales.");
        appendOre(quote);
      }
      return true;
    }
    const add = ui.button("+ MINERAL", () => {
      if (busy || rows.length >= 12) return;
      appendOre(); edit();
    });
    inputs.append(common, list, add);
    const assistant = createAssistant(ui, fmt, credits);
    const operations = createOperations({ ui, confirm, refresh, edit, calculateRun, credits, fmt });
    const intelligence = createIntelligence({ ui, fields, confirm, edit, applyPrice, credits, fmt, readMarket });
    const history = node("fieldset", "mine-fields");
    history.append(operations.root, intelligence.root);
    if (intelligence.advisor) history.append(intelligence.advisor.root);
    panel.append(node("p", "mine-marker", "CÁLCULO // Datos manuales"), summary, meter, notice,
      node("p", "mine-hint", "Masa y % de una roca. SCU a bordo por mineral. Rinde = recuperación prevista en refinería. Precio por SCU refinado."),
      operations.alert, inputs, assistant.root, history);
    function refresh() {
      for (const cell of Object.values(cells)) cell.textContent = "—";
      for (const row of rows) row.output.textContent = "";
      meter.hidden = true; notice.dataset.state = ""; panel.dataset.over = "";
      add.disabled = rows.length >= 12;
      try {
        const value = { ...readCommon(), ores: rows.map(row => row.read()) };
        const result = calculateRun(value);
        for (const key of ["used", "free", "refined"]) cells[key].textContent = fmt(result[key]);
        cells.share.textContent = fmt(result.share, "%");
        cells.gross.textContent = credits(result.gross);
        cells.net.textContent = credits(result.net);
        if (result.free != null) {
          meter.max = value.capacity; meter.value = result.used; meter.hidden = false;
        }
        const over = result.free != null && result.free < 0;
        panel.dataset.over = String(over);
        notice.textContent = over ? "Exceso de " + fmt(-result.free, " SCU") + " sobre la capacidad."
          : result.used == null ? "Completa inertes y SCU por mineral. Escribe 0 si no hay."
          : result.net == null ? "Para calcular el neto, completa rendimiento, precio y costes."
          : "Estimación del lote declarado. No es una cotización en vivo.";
        result.rows.forEach((r, i) => {
          rows[i].output.textContent = "Masa: " + fmt(r.part) + "  ·  Refinado: " + fmt(r.refined, " SCU") + "  ·  " + credits(r.value);
        });
        assistant.update(value.ores, result.free);
        intelligence.update(value, operations.value());
        return value;
      } catch (e) {
        assistant.update(null);
        intelligence.update(null, operations.value());
        notice.dataset.state = "error"; notice.textContent = e.message;
        return null;
      }
    }
    function edit() {
      dirty = true; refresh(); status.set("Borrador manual sin guardar.");
    }
    ui.listen(inputs, "input", edit);
    ui.listen(list, "click", event => {
      const i = rows.findIndex(row => row.remove === event.target);
      if (busy || i < 0 || !confirm("¿Quitar esta fila del borrador?")) return;
      rows.splice(i, 1)[0].block.remove(); edit();
    });
    function render(record) {
      const value = record?.value;
      common.replaceChildren();
      readCommon = fields(common, runFields, value);
      list.replaceChildren(); rows.length = 0;
      for (const ore of value?.ores || []) appendOre(ore);
      operations.load(value);
      intelligence.load(value?.intelligence);
      provenance.textContent = temporary ? "TEMPORAL // No modifica tu perfil" : ui.provenance(record);
      dirty = false; refresh();
    }
    async function run(save) {
      if (busy || session.pending) return;
      const value = save && refresh();
      if (save && !value) { status.set(notice.textContent, "error"); return; }
      if (save) {
        try {
          const data = intelligence.read();
          if (data.catalog.length || data.methods.length || session.snapshot().datum?.value?.intelligence)
            value.intelligence = data;
        } catch (error) { status.set(error.message, "error"); return; }
      }
      if (save && (operations.value().length || session.snapshot().datum?.value?.expeditions)) {
        value.expeditions = operations.value();
      }
      if (!save && dirty && !confirm("¿Descartar el borrador y recuperar el registro guardado?")) return;
      busy = history.disabled = inputs.disabled = saveButton.disabled = reloadButton.disabled = true;
      try {
        const result = await (save ? session.save(value) : session.reload());
        if (!alive()) return;
        if (!save) assistant.reset();
        render(result.datum);
        status.set(save ? (temporary ? "Registro temporal actualizado." : "Registro manual guardado.") : "Datos recargados.", "success");
      } catch (e) {
        if (alive()) status.set(e.message + " Se conserva el borrador.", "error");
      } finally {
        busy = history.disabled = inputs.disabled = saveButton.disabled = reloadButton.disabled = false;
      }
    }
    const saveButton = ui.button(temporary ? "GUARDAR TEMPORAL" : "GUARDAR", () => run(true));
    const reloadButton = ui.button("RECARGAR", () => run(false));
    footer.append(saveButton, reloadButton);
    render(session.snapshot().datum);
    const dispose = subscribeTelemetry?.(widget.kind, ({ source, data, label }) => {
      if (!alive()) return;
      const origin = { SC: "JUEGO", DEMO: "DEMO · SIMULADO", PREVIEW: "VISTA PREVIA · SIMULADO" }[source];
      const current = modes.get(data?.operatorMode);
      const text = [origin, "OPERADOR", current || (label === "Conectado" ? "Sin lectura" : label)].filter(Boolean).join(" // ");
      if (mode.textContent !== text) mode.textContent = text;
      mode.dataset.active = String(current === "Minería");
    });
    return { dispose() { intelligence.dispose(); operations.dispose(); dispose?.(); }, get dirty() { return dirty || busy; } };
  },
});
