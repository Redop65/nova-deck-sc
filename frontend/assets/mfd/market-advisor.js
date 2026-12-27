import { parseManualValue } from "./manual-data-display.js";

// Every destination must independently cover the lot. Never combine the
// best per-ore quotes from different stations into one fictional sale.
export function destinations(cargo, prices, costs) {
  const byTerminal = new Map();
  const amounts = new Map(cargo.filter(o => o.id && o.scu > 0).map(o => [o.id, o]));
  for (const p of prices) {
    const ore = amounts.get(p.id);
    if (!ore) continue;
    if (!byTerminal.has(p.terminal)) byTerminal.set(p.terminal, {
      terminal: p.terminal, name: p.name, lines: [], gross: 0, forecast: 0, limited: false,
    });
    const row = byTerminal.get(p.terminal);
    row.lines.push({ ...p, ore: ore.name, scu: ore.scu });
    row.gross += p.price * ore.scu;
    if (p.demand == null) row.forecast = null;
    else {
      if (p.demand + 1e-9 < ore.scu) row.limited = true;
      if (row.forecast != null) row.forecast += p.price * Math.min(p.demand, ore.scu);
    }
  }
  const positive = cargo.filter(o => o.scu > 0).length;
  const rows = [...byTerminal.values()];
  for (const r of rows) {
    r.complete = r.lines.length === positive;
    r.net = r.complete && costs != null ? r.gross - costs : null;
    r.expected = r.complete && costs != null && r.forecast != null ? r.forecast - costs : null;
  }
  return rows.sort((a, b) => Number(b.complete) - Number(a.complete) ||
    Number(a.limited) - Number(b.limited) || Number(b.forecast != null) - Number(a.forecast != null) ||
    (b.forecast ?? b.gross) - (a.forecast ?? a.gross) || b.gross - a.gross);
}

export function refineryOptions(cargo, bonuses) {
  const stations = new Map();
  for (const b of bonuses) {
    if (!cargo.some(o => o.rawId === b.id)) continue;
    if (!stations.has(b.terminal)) stations.set(b.terminal, { name: b.name, rates: new Map() });
    stations.get(b.terminal).rates.set(b.id, b);
  }
  const rows = [...stations.values()];
  const total = cargo.reduce((sum, o) => sum + o.scu, 0);
  for (const row of rows) {
    row.mean = cargo.every(o => row.rates.has(o.rawId))
      ? cargo.reduce((sum, o) => sum + o.scu * row.rates.get(o.rawId).bonus, 0) / total : null;
  }
  return rows.sort((a, b) => (b.mean ?? -Infinity) - (a.mean ?? -Infinity));
}

export function evaluateLot(lot, methods, data, travel) {
  if (!lot || lot.ores.some(o => o.scu == null) || !lot.ores.some(o => o.scu > 0))
    throw Error("Completa los SCU a bordo del lote. Usa 0 para minerales sin carga.");
  const cargo = lot.ores.filter(o => o.scu > 0).map(o => {
    const mineral = data.minerals.find(m => m.name.toLowerCase() === o.name.toLowerCase());
    if (!mineral) throw Error("Sin equivalencia UEX para " + o.name + ". Usa el nombre del catálogo refinado.");
    return { ...o, id: mineral.id, rawId: mineral.rawId };
  });
  const cost = lot.cost == null ? null : lot.cost;
  const raw = destinations(cargo.map(o => ({ ...o, id: o.rawId })), data.raw,
    cost == null ? null : cost + travel.direct);
  const refineries = refineryOptions(cargo, data.bonuses);
  const plans = methods.map(method => {
    const output = cargo.map(o => ({ ...o, scu: o.scu * method.recovery / 100 }));
    const sales = destinations(output, data.refined, cost == null ? null : cost + method.fee + travel.refined);
    const best = sales.find(r => r.complete);
    const difference = best?.net != null && raw[0]?.net != null ? best.net - raw[0].net : null;
    return { method, sales, best, difference };
  });
  return { cargo, raw, plans, refineries };
}

export function createAdvisor({ ui, readMarket, fmt, credits }) {
  const { node } = ui;
  const root = node("details", "mine-assist mine-ops mine-intel");
  const info = node("p", "mine-hint"), output = node("div", "mine-list");
  const fields = node("div", "mine-general");
  let lot, methods, data, pending, disposed = false;
  const labels = { minerals: "Catálogo", raw: "Bruto", refined: "Comercio", bonuses: "Refinerías" };
  const date = stamp => stamp ? new Date(stamp * 1000).toLocaleDateString("es-CL") : "sin fecha";
  function travelField(name) {
    const label = node("label", "", name), input = node("input");
    input.inputMode = "decimal"; input.value = "0"; input.maxLength = 18;
    label.append(input); fields.append(label);
    return () => parseManualValue(input.value, { minimum: 0, maximum: 1e9, precision: 3 });
  }
  const direct = travelField("Transporte directo · aUEC"), refined = travelField("Transporte con refinería · aUEC");
  function section(title, parent = output) {
    const group = node("details", "mine-trip");
    group.append(node("summary", "", title)); parent.append(group);
    return group;
  }
  function salesList(parent, sales) {
    if (!sales.length) parent.append(node("p", "mine-hint", "Sin cotizaciones para este lote."));
    for (const r of sales) {
      const state = !r.complete ? "Parcial" : r.limited ? "Demanda insuficiente" :
        r.forecast == null ? "Demanda desconocida" : "Demanda prevista suficiente";
      const item = section(r.name + " · " + state + (r.complete ? " · Neto teórico " + credits(r.net) : ""), parent);
      item.append(node("p", "mine-yield", "Venta teórica " + credits(r.gross) +
        (r.expected == null ? "" : " · Neto según demanda " + credits(r.expected))));
      for (const l of r.lines) item.append(node("p", "mine-priority",
        l.ore + " · " + fmt(l.scu) + " SCU × " + credits(l.price) + "/SCU · Demanda " +
        fmt(l.demand, " SCU") + " · " + date(l.modified)));
    }
  }
  function paint() {
    output.replaceChildren();
    if (!data) return;
    try {
      const report = evaluateLot(lot, methods, data, { direct: direct(), refined: refined() });
      const sale = report.raw.find(r => r.complete);
      if (lot.cost == null) output.append(node("p", "mine-yield", "Introduce costes del lote (0 si no hay) para calcular netos."));
      output.append(node("p", "mine-marker", "VENTA DIRECTA // BRUTO"));
      output.append(node("p", "mine-priority", sale ? sale.name + " · Neto teórico " + credits(sale.net) +
        " · Demanda " + (sale.forecast == null ? "desconocida" : sale.limited ? "insuficiente" : "prevista suficiente")
        : "Sin precio completo para el lote en una sola terminal."));
      salesList(section("Terminales de venta directa · " + report.raw.length), report.raw);
      output.append(node("p", "mine-marker", "REFINAR Y VENDER // ESCENARIOS"));
      if (!methods.length) output.append(node("p", "mine-hint", "Configura + MÉTODO en Mining Intelligence con recuperación, tarifa y duración."));
      for (const { method, best, sales, difference } of report.plans) {
        const card = node("div", "mine-row");
        card.append(node("strong", "", method.name + " · " + method.recovery + "% · " + method.minutes + " min · " + credits(method.fee)));
        if (best) {
          card.append(node("p", "mine-yield", best.name + " · Neto teórico " + credits(best.net)),
            node("p", "mine-hint", best.limited ? "Demanda insuficiente" : best.forecast == null ?
              "Demanda desconocida" : "Demanda prevista suficiente"));
          if (best.expected != null) card.append(node("p", "", "Neto según demanda: " + credits(best.expected)));
          if (difference != null) card.append(node("p", "", "Diferencia teórica frente a venta directa: " +
            (difference > 0 ? "+" : "") + credits(difference)));
        } else card.append(node("p", "mine-hint", "Sin destino con cotización completa."));
        salesList(section("Venta de refinados · " + sales.length, card), sales);
        output.append(card);
      }
      output.append(node("p", "mine-marker", "REFINERÍAS // BONIFICACIONES"),
        node("p", "mine-hint", "Promedio orientativo ponderado por SCU en bruto. No se añade al rendimiento de tu método."));
      if (!report.refineries.length) output.append(node("p", "mine-hint", "Sin bonificaciones publicadas para esta carga."));
      for (const station of report.refineries) {
        const card = section(station.name + " · " + (station.mean == null ? "Datos parciales" : fmt(station.mean, "%")));
        for (const ore of report.cargo) {
          const record = station.rates.get(ore.rawId);
          card.append(node("p", "mine-priority", ore.name + " · " + fmt(record?.bonus, "%") + " · " + date(record?.modified)));
        }
      }
    } catch (error) { output.replaceChildren(node("p", "mine-yield", error.message)); }
  }
  const query = ui.button("COMPARAR DESTINOS", async () => {
    if (pending) return;
    query.disabled = true; pending = new AbortController();
    const timer = setTimeout(() => pending?.abort(), 18000);
    info.textContent = "Consultando UEX…"; data = null; paint();
    try {
      const feeds = await Promise.all(Object.keys(labels).map(async key => {
        try { return [key, await readMarket(pending.signal, key)]; }
        catch { return [key, { items: [] }]; }
      }));
      if (disposed) return;
      if (feeds[0][1].source === "disabled") throw Error("Inicia start.bat y elige LIVE o 7 → NORMAL.");
      if (!feeds[0][1].items?.length) throw Error("Sin catálogo UEX. Puedes continuar en modo manual.");
      data = Object.fromEntries(feeds.map(([key, result]) => [key, result.items || []]));
      info.textContent = feeds.map(([key, result]) => labels[key] + ": " + (!result.items?.length ? "no disponible" :
        (result.source === "cache" ? "caché " : "UEX ") + (result.stale ? "ANTIGUA " : "") +
        new Date(result.fetchedAt * 1000).toLocaleString("es-CL"))).join(" · ");
      paint();
    } catch (error) { info.textContent = error.message; }
    finally { clearTimeout(timer); pending = null; query.disabled = false; }
  });
  ui.listen(fields, "input", paint);
  ui.listen(root, "toggle", () => { if (root.open) paint(); });
  root.append(node("summary", "", "MARKET DESTINATION ADVISOR // UEX"),
    node("p", "mine-hint", "Lote actual · Una parada de venta. Transporte por ruta, temporal. Precios comunitarios. El neto teórico supone vender todo; la demanda es una previsión, no una garantía."),
    fields, query, info, output);
  return { root, update(value, options) { lot = value; methods = options; if (root.open) paint(); },
    dispose() { disposed = true; pending?.abort(); } };
}
