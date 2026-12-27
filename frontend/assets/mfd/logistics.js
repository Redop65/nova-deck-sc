import { parseManualValue } from "./manual-data-display.js";
import { destinations } from "./market-advisor.js";

const format = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 });
const fmt = (n, unit = "") => n == null ? "—" : format.format(n) + unit;
const money = n => fmt(n, " aUEC");
const key = name => name.trim().toLowerCase();
const sum = xs => xs.reduce((a, b) => a + b, 0);
const materials = ["Recycled Material Composite", "Construction Materials"];
const value = (items, side) => items.some(i => i.scu && i[side] == null) ? null :
  sum(items.map(i => i.scu * (i[side] ?? 0)));

export function manifest(sheet) {
  const salvage = sheet.crew != null;
  const items = salvage ? [
    { name: materials[0], scu: sheet.rmc, buy: 0, sell: sheet.rmcPrice },
    { name: materials[1], scu: sheet.cm, buy: 0, sell: sheet.cmPrice },
  ] : sheet.items;
  const used = Math.round(sum(items.map(i => i.scu)) * 1000) / 1000;
  const free = sheet.capacity == null ? null : Math.round((sheet.capacity - used) * 1000) / 1000;
  const investment = value(items, "buy"), gross = value(items, "sell");
  const costs = investment == null || sheet.costs == null ? null : investment + sheet.costs;
  const net = costs == null || gross == null ? null : gross - costs;
  return { items, used, free, investment, costs, gross, net,
    hourly: net == null || !sheet.minutes ? null : net * 60 / sheet.minutes };
}

export function itinerary(sheet) {
  let balance = sheet.budget, net = 0, minutes = 0;
  const warnings = [];
  const legs = sheet.legs.map((leg, i) => {
    const stop = "Tramo " + (i + 1) + ": ";
    if (i && key(sheet.legs[i - 1].destination) !== key(leg.origin)) warnings.push(stop + "falta enlace desde la escala anterior.");
    if (sheet.capacity != null && leg.scu > sheet.capacity) warnings.push(stop + "excede capacidad.");
    const buy = value([leg], "buy"), sale = value([leg], "sell");
    if (balance != null && buy != null && buy + leg.cost > balance) warnings.push(stop + "fondos insuficientes.");
    const gain = buy == null || sale == null ? null : sale - buy - leg.cost;
    net = net == null || gain == null ? null : net + gain;
    balance = balance == null || gain == null ? null : balance + gain;
    minutes += leg.minutes;
    return gain;
  });
  return { net, minutes, balance, legs, warnings };
}

export function opportunities(prices, product, capacity, budget, cost, origin = "") {
  const offers = prices.filter(p => key(p.product) === key(product));
  const routes = [];
  for (const from of offers) {
    if (!from.buy || (origin && key(from.name) !== key(origin))) continue;
    for (const to of offers) {
      if (!to.price || from.terminal === to.terminal || from.id !== to.id || to.price <= from.buy) continue;
      const limit = Math.min(capacity, (budget - cost) / from.buy, from.stock ?? Infinity, to.demand ?? Infinity);
      const scu = Math.floor(limit * 1000) / 1000;
      const profit = scu * (to.price - from.buy) - cost;
      if (scu > 0 && profit > 0) routes.push({ from, to, scu, profit });
    }
  }
  return routes.sort((a, b) => b.profit - a.profit);
}

const capacity = ["capacity", "Capacidad · SCU"], budget = ["budget", "Capital · aUEC"];
const costs = ["costs", "Gastos · aUEC"], minutes = ["minutes", "Minutos", "time"];
const product = [["name", "Mercancía", "text"], ["scu", "Carga · SCU", "required"],
  ["buy", "Compra / SCU"], ["sell", "Venta / SCU"]];
const specs = {
  "salvage-computer": {
    hint: "SCU estibados por material. El depósito pendiente no se suma al inventario ni a la venta.",
    fields: [["site", "Casco / sector", "text"], capacity, ["crew", "Tripulantes", "crew"], minutes,
      ["rmc", "RMC · SCU", "required"], ["rmcPrice", "RMC · aUEC/SCU"],
      ["cm", "Construction Materials · SCU", "required"], ["cmPrice", "CM · aUEC/SCU"],
      ["pending", "Depósito pendiente · SCU", "required"], costs],
    initial: { crew: 1, rmc: 0, cm: 0, pending: 0 },
  },
  "cargo-computer": {
    hint: "Una fila por mercancía. Introduce 0 si no hubo compra. Los gastos son del viaje completo.",
    fields: [capacity, budget, costs, minutes], list: "items", add: "+ MERCANCÍA", row: product,
  },
  "route-planner": {
    hint: "Una mercancía por tramo. Cada venta financia la siguiente compra. Las marcas de progreso no cambian la previsión total.",
    fields: [capacity, budget], list: "legs", add: "+ TRAMO",
    row: [["origin", "Origen", "text"], ["destination", "Destino", "text"], ...product,
      ["cost", "Gastos del tramo", "required"], minutes, ["done", "Completado", "check"]],
  },
};

function mount({ root, ui, widget, session, confirm, temporary, readMarket }) {
  const spec = specs[widget.kind], route = spec.list === "legs";
  const { node } = ui;
  ui.header(widget.config.title, "MANUAL // Proyección · No es inventario del juego");
  const panel = node("div", "mine-panel mine-ops mine-intel");
  const body = node("fieldset", "mine-fields"), common = node("div", "mine-general");
  const list = node("div", "mine-list"), summary = node("dl", "mine-summary");
  const warning = node("p", "mine-note"), market = node("div", "mine-list");
  const source = node("p", "mine-hint"), footer = node("div", "mfd-widget-footer");
  root.append(panel, source, footer);
  const status = ui.status();
  let dirty = false, pending = false, disposed = false, controller, prices, main;
  const rows = [];
  function fields(parent, schema, values) {
    const readers = schema.map(([id, title, type]) => {
      const label = node("label", "", title), input = node("input");
      input.type = type === "check" ? "checkbox" : "text";
      input.inputMode = type === "text" ? "text" : "decimal";
      input.maxLength = type === "text" ? 100 : 18;
      input.value = String(values[id] ?? ""); input.checked = values[id] === true;
      label.append(input); parent.append(label);
      return () => {
        const raw = input.value.trim();
        if (type === "check") return [id, input.checked];
        if (type === "text") {
          if (!raw && id !== "site") throw Error("Completa " + title);
          return [id, raw];
        }
        const integer = type === "crew" || type === "time";
        if (!raw && type !== "required" && type !== "crew" && !(route && type === "time")) return [id, null];
        try {
          return [id, parseManualValue(raw, { minimum: integer ? 1 : 0,
            maximum: type === "crew" ? 100 : integer ? 525600 : 1e9, precision: integer ? 0 : 3 })];
        } catch (e) { throw Error(title + ": " + e.message); }
      };
    });
    return () => Object.fromEntries(readers.map(read => read()));
  }
  function append(values = {}) {
    const block = node("div", "mine-row"), group = node("div", "mine-general");
    const read = fields(group, spec.row, values), result = node("p", "mine-yield");
    const remove = node("button", "mfd-widget-control", "Quitar");
    remove.type = "button";
    remove.addEventListener("click", () => {
      if (!confirm("¿Quitar esta fila del borrador?")) return;
      rows.splice(rows.findIndex(r => r.block === block), 1); block.remove(); edit();
    });
    block.append(group, result, remove); list.append(block); rows.push({ block, read, result });
  }
  const add = spec.list && ui.button(spec.add, () => {
    if (rows.length < 24) { append(); edit(); }
  });
  body.append(common, list);
  if (add) body.append(add);
  panel.append(node("p", "mine-hint", spec.hint), summary, warning, body);
  function metric(title, value) {
    const box = node("div"); box.append(node("dt", "", title), node("dd", "", value)); summary.append(box);
  }
  const search = node("div", "mine-general"), origin = node("input"), goods = node("select");
  const overhead = node("input"), duration = node("input"), provenance = node("p", "mine-hint");
  function suggestions(sheet, cargo) {
    if (!prices) return;
    if (!route) {
      const items = cargo.items.filter(i => i.scu > 0).map(i => {
        const ids = new Set(prices.filter(p => key(p.product) === key(i.name)).map(p => p.id));
        return { ...i, id: ids.size === 1 ? [...ids][0] : null };
      });
      const sales = destinations(items, prices.filter(p => p.price), cargo.costs).filter(r => r.complete);
      if (!sales.length) market.append(node("p", "mine-hint", "Sin terminal para el lote completo. Comprueba los nombres UEX y los SCU."));
      for (const r of sales.slice(0, 6)) market.append(node("p", "mine-priority",
        r.name + " · Neto teórico " + money(r.net) + " · Según demanda " + money(r.expected) +
        " · " + r.lines.map(l => l.ore + ": " + money(l.price) + "/SCU · demanda " + fmt(l.demand, " SCU")).join(" / ")));
      return;
    }
    try {
      const result = itinerary(sheet);
      if (!sheet.capacity || result.balance == null || result.warnings.length)
        throw Error("Completa capacidad, capital y corrige los tramos anteriores para buscar rutas.");
      const cost = parseManualValue(overhead.value, { minimum: 0, maximum: 1e9, precision: 3 });
      const minutes = parseManualValue(duration.value, { minimum: 1, maximum: 525600, precision: 0 });
      const last = sheet.legs.at(-1)?.destination;
      const options = opportunities(prices, goods.value, sheet.capacity, result.balance, cost, last || origin.value.trim());
      if (!options.length) throw Error("Sin rutas con margen positivo para esos límites y origen.");
      for (const { from, to, scu, profit } of options.slice(0, 5)) {
        const card = node("div", "mine-row"), pick = node("button", "mfd-widget-control", "Añadir tramo");
        pick.type = "button"; pick.disabled = rows.length >= 24;
        pick.addEventListener("click", () => {
          if (pending || rows.length >= 24) return;
          append({ origin: from.name, destination: to.name, name: from.product, scu,
            buy: from.buy, sell: to.price, cost, minutes, done: false });
          edit();
        });
        card.append(node("strong", "", from.name + " → " + to.name),
          node("p", "mine-hint", fmt(scu, " SCU") + " · " + money(from.buy) + " → " + money(to.price) +
            "/SCU · Stock " + fmt(from.stock) + " · Demanda " + fmt(to.demand)),
          node("p", "mine-yield", "Neto estimado " + money(profit) +
            (from.stock == null || to.demand == null ? " · Disponibilidad sin confirmar" : "")), pick);
        market.append(card);
      }
    } catch (e) { market.append(node("p", "mine-hint", e.message)); }
  }
  function refresh() {
    summary.replaceChildren(); warning.textContent = ""; market.replaceChildren();
    for (const row of rows) row.result.textContent = "";
    if (add) add.disabled = rows.length >= 24;
    try {
      const sheet = main(), warnings = [];
      if (spec.list) sheet[spec.list] = rows.map(row => row.read());
      if (route) {
        if (sheet.legs.some(l => key(l.origin) === key(l.destination))) throw Error("El origen y destino deben ser distintos.");
        const plan = itinerary(sheet);
        warnings.push(...plan.warnings);
        metric("Completados", sheet.legs.filter(l => l.done).length + "/" + rows.length);
        metric("Tiempo", fmt(plan.minutes, " min")); metric("Saldo final", money(plan.balance));
        metric("Neto previsto", money(plan.net));
        metric("Por hora", money(plan.minutes && plan.net != null ? plan.net * 60 / plan.minutes : null));
        rows.forEach((r, i) => { r.result.textContent = "Tramo " + (i + 1) + " · " + money(plan.legs[i]); });
        suggestions(sheet);
      } else {
        const m = manifest(sheet);
        if (new Set(m.items.map(i => key(i.name))).size !== m.items.length) throw Error("Combina las filas de la misma mercancía.");
        metric("Estibado", fmt(m.used, " SCU")); metric("Libre", fmt(m.free, " SCU"));
        if (m.free < 0) warnings.push("Capacidad excedida.");
        if (sheet.crew) {
          metric("Pendiente", fmt(sheet.pending, " SCU"));
          if (m.free != null && sheet.pending > m.free) warnings.push("No cabe todo el material pendiente.");
          metric("Por tripulante", money(m.net == null ? null : m.net / sheet.crew));
        } else {
          metric("Inversión", money(m.investment));
          if (sheet.budget != null && (m.costs ?? m.investment) > sheet.budget) warnings.push("Capital insuficiente.");
          metric("Retorno sobre coste", fmt(m.costs && m.net != null ? m.net / m.costs * 100 : null, "%"));
        }
        metric("Venta", money(m.gross)); metric("Neto previsto", money(m.net)); metric("Por hora", money(m.hourly));
        suggestions(sheet, m);
      }
      warning.textContent = warnings.join(" ");
      return sheet;
    } catch (e) { warning.textContent = e.message; return null; }
  }
  function edit() { dirty = true; refresh(); status.set("Borrador manual sin guardar."); }
  ui.listen(body, "input", edit);
  if (readMarket) {
    const query = ui.button("CONSULTAR UEX", async () => {
      if (controller) return;
      controller = new AbortController(); query.disabled = true;
      const timeout = setTimeout(() => controller?.abort(), 15000);
      prices = null; market.replaceChildren(); provenance.textContent = "Consultando…";
      try {
        const data = await readMarket(controller.signal, "trade");
        if (disposed) return;
        if (!data.items?.length) throw Error(data.source === "disabled" ? "Inicia start.bat y elige LIVE o 7 → NORMAL." : "Sin datos UEX.");
        prices = data.items;
        const names = [...new Set(prices.map(p => p.product))].sort();
        const old = goods.value;
        goods.replaceChildren(...names.map(name => node("option", "", name)));
        goods.value = names.includes(old) ? old : names[0];
        provenance.textContent = "UEX · " + (data.source === "cache" ? "Caché " : "") +
          (data.stale ? "ANTIGUA " : "") + new Date(data.fetchedAt * 1000).toLocaleString("es-CL") +
          " · Stock y demanda estimados, no garantizados.";
        refresh();
      } catch (e) { if (!disposed) provenance.textContent = e.message; }
      finally { clearTimeout(timeout); controller = null; query.disabled = false; }
    });
    panel.append(query, provenance);
    if (route) {
      overhead.value = "0"; duration.placeholder = "Minutos previstos";
      for (const [name, field] of [["Mercancía UEX", goods], ["Origen inicial exacto (opcional)", origin],
        ["Gastos por tramo", overhead], ["Minutos por tramo", duration]]) {
        const label = node("label", "", name); label.append(field); search.append(label);
      }
      panel.append(search, node("p", "mine-hint", "Hasta 5 alternativas para el próximo tramo. Desde la última parada si ya hay tramos. No calcula distancias ni accesos."));
      ui.listen(search, "input", refresh);
    }
    panel.append(market);
  }
  function load(datum) {
    const sheet = datum?.value ?? spec.initial ?? {};
    common.replaceChildren(); list.replaceChildren(); rows.length = 0;
    main = fields(common, spec.fields, sheet);
    if (spec.list) (sheet[spec.list] || []).forEach(append);
    source.textContent = temporary ? "TEMPORAL // Solo esta pestaña" : ui.provenance(datum);
    dirty = false; refresh();
  }
  async function run(save) {
    if (pending || (!save && dirty && !confirm("¿Descartar cambios y recargar?"))) return;
    const value = save && refresh();
    if (save && !value) return status.set(warning.textContent, "error");
    pending = body.disabled = saveButton.disabled = reload.disabled = true;
    try {
      const result = await (save ? session.save(value) : session.reload());
      if (!disposed) { load(result.datum); status.set(save ? "Registro guardado." : "Recargado.", "success"); }
    } catch (e) { if (!disposed) status.set(e.message + " Se conserva el borrador.", "error"); }
    finally { pending = body.disabled = saveButton.disabled = reload.disabled = false; }
  }
  const saveButton = ui.button(temporary ? "GUARDAR TEMPORAL" : "GUARDAR", () => run(true));
  const reload = ui.button("RECARGAR", () => run(false));
  footer.append(saveButton, reload); load(session.snapshot().datum);
  return { get dirty() { return dirty || pending; }, dispose() { disposed = true; controller?.abort(); } };
}

export const logistics = Object.keys(specs).map(kind => ({
  kind, version: 1, dataSource: "manual", capabilities: ["read-data", "write-manual", "read-market"],
  minimum: { columns: 3, rows: 6, width: 240, height: 360 },
  validate(config) {
    if (typeof config?.title !== "string" || !config.title.trim() || config.title.length > 120 ||
        Object.keys(config).some(k => !["title", "description"].includes(k))) throw Error("Configuración logística inválida.");
  },
  mount,
}));
