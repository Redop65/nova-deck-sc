import { closedTotals } from "./mining-operations.js";
import { createMarketPicker } from "./market-picker.js";
import { createAdvisor } from "./market-advisor.js";

export function compareMethods(lot, methods) {
  if (!lot || lot.cost == null || !lot.ores.some(o => o.scu > 0) ||
      lot.ores.some(o => o.scu == null || (o.scu > 0 && o.price == null))) return null;
  const volume = lot.ores.reduce((sum, o) => sum + o.scu, 0);
  const base = lot.ores.reduce((sum, o) => sum + o.scu * (o.price ?? 0), 0);
  return methods.map(method => ({
    ...method,
    refined: volume * method.recovery / 100,
    net: base * method.recovery / 100 - method.fee - lot.cost,
  })).sort((a, b) => b.net - a.net || a.minutes - b.minutes);
}

export function siteStats(trips) {
  const groups = new Map();
  for (const trip of trips) {
    if (trip.sale == null) continue;
    const key = trip.lot.site.trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(trip);
  }
  return Array.from(groups.values(), group => ({
    site: group[0].lot.site, ...closedTotals(group),
  })).sort((a, b) => b.hourly - a.hourly);
}

export function createIntelligence({ ui, fields, confirm, edit, applyPrice, credits, fmt, readMarket }) {
  const { node } = ui;
  const root = node("details", "mine-assist mine-ops mine-intel");
  const notice = node("p", "mine-note");
  const plans = node("div", "mine-plan"), stats = node("div", "mine-plan");
  root.append(node("summary", "", "MINING INTELLIGENCE // Catálogo y análisis"),
    node("p", "mine-hint", "Precios manuales por SCU refinado. USAR añade el mineral o actualiza su precio en el lote actual. Pulsa GUARDAR para conservar los cambios."));

  function section(title, addText, spec, limit, mineral) {
    const group = node("div", "mine-list"), rows = [];
    function append(value) {
      const row = node("div", "mine-general mine-row");
      const readFields = fields(row, spec, value);
      const source = node("p", "mine-hint");
      let origin = value?.uexId ? { uexId: value.uexId, fetchedAt: value.fetchedAt } : {};
      if (mineral) {
        source.textContent = origin.uexId ? "UEX · Descarga " + new Date(origin.fetchedAt * 1000).toLocaleString("es-CL") : "Manual";
        row.append(source);
        row.addEventListener("input", () => { origin = {}; source.textContent = "Manual"; });
      }
      const read = () => ({ ...readFields(), ...origin });
      function action(text, callback) {
        const button = node("button", "mfd-widget-control", text);
        button.type = "button";
        button.addEventListener("click", callback);
        row.append(button);
      }
      if (mineral) action("USAR", () => {
        try {
          readAll();
          if (applyPrice(read())) edit();
        } catch (error) { notice.textContent = error.message; }
      });
      action("ELIMINAR", () => {
        if (!confirm("¿Eliminar esta entrada? No cambiará el lote ni el historial.")) return;
        rows.splice(rows.indexOf(read), 1);
        row.remove(); add.disabled = false; edit();
      });
      rows.push(read); group.append(row);
      add.disabled = rows.length >= limit;
    }
    const add = ui.button(addText, () => {
      if (rows.length < limit) { append(); edit(); }
    });
    root.append(node("p", "mine-marker", title), group, add);
    function readAll() {
      const names = new Set();
      return rows.map(read => {
        const entry = read();
        if (!entry.name || Object.values(entry).includes(null)) throw Error(title + ": completa cada campo.");
        const key = entry.name.toLowerCase();
        if (names.has(key)) throw Error(title + ": nombre repetido.");
        names.add(key);
        if (!mineral && (!Number.isInteger(entry.minutes) || entry.minutes < 1))
          throw Error("Duración: usa minutos enteros positivos.");
        return entry;
      });
    }
    return { readAll, load(items) {
      rows.length = 0; group.replaceChildren(); add.disabled = false;
      items.forEach(append);
    } };
  }
  const catalog = section("CATÁLOGO", "+ PRECIO", [
    ["name", "Nombre del mineral", "text", 48], ["price", "Precio · aUEC/SCU"],
  ], 100, true);
  const picker = readMarket && createMarketPicker({ ui, readMarket, catalog, edit, confirm, credits });
  const advisor = readMarket && createAdvisor({ ui, readMarket, fmt, credits });
  if (picker) root.append(picker.root);
  root.append(node("p", "mine-hint", "Simulación del lote a bordo. Cada método sustituye el rendimiento de todas las filas por un porcentaje común. Tarifa por lote, sin incluirla en los costes de arriba."));
  const methods = section("REFINADO", "+ MÉTODO", [
    ["name", "Método", "text", 48], ["recovery", "Recuperación · %", "decimal", 100],
    ["fee", "Tarifa total · aUEC"], ["minutes", "Duración · min", "decimal", 525600],
  ], 12, false);
  root.append(notice, plans, node("p", "mine-marker", "ZONAS // Ventas por hora activa"), stats);
  ui.listen(root, "input", edit);
  function read() {
    return { catalog: catalog.readAll(), methods: methods.readAll() };
  }
  function update(lot, trips) {
    notice.textContent = ""; notice.dataset.state = "error";
    plans.replaceChildren();
    try {
      const { methods } = read();
      advisor?.update(lot, methods);
      const results = compareMethods(lot, methods);
      if (methods.length && !results) plans.append(node("p", "mine-hint", "Completa costes, SCU a bordo y precios del lote para comparar."));
      results?.forEach((m, i) => {
        plans.append(node("p", "mine-priority", (i + 1) + ". " + m.name + " · Neto est. " + credits(m.net) +
          " · " + fmt(m.refined) + " SCU · " + m.minutes + " min"));
      });
    } catch (error) { advisor?.update(lot, []); notice.textContent = error.message; }
    stats.replaceChildren();
    const sites = siteStats(trips);
    if (!sites.length) stats.append(node("p", "mine-hint", "Registra ventas en MINING OPS para comparar zonas."));
    const peak = Math.max(1, ...sites.map(s => Math.abs(s.hourly)));
    for (const s of sites) {
      const row = node("div", "mine-priority");
      const bar = node("progress");
      bar.max = peak; bar.value = Math.abs(s.hourly);
      bar.setAttribute("aria-hidden", "true");
      if (s.hourly < 0) bar.dataset.loss = "true";
      row.append(node("strong", "", s.site + " · " + credits(s.hourly) + "/h"),
        node("p", "", s.count + " ventas · " + s.minutes + " min · Neto " + credits(s.net)), bar);
      stats.append(row);
    }
  }
  return { root, read, update, advisor, dispose() { picker?.dispose(); advisor?.dispose(); }, load(data) {
    catalog.load(data?.catalog ?? []); methods.load(data?.methods ?? []);
  } };
}
