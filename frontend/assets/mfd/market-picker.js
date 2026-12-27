// Quotes are suggestions. Never change the current lot or historical sales.
export function mergeQuotes(existing, snapshot, selectedId) {
  const rows = existing.slice();
  let changed = 0;
  for (const item of snapshot.items) {
    if (selectedId != null && selectedId !== item.id) continue;
    if (!Number.isFinite(item.price) || item.price <= 0) continue;
    const key = item.name.toLowerCase();
    const byName = rows.findIndex(r => r.name.toLowerCase() === key);
    const byId = rows.findIndex(r => r.uexId === item.id);
    if (selectedId == null && byId < 0) continue;
    if ((byId >= 0 && byId !== byName) || (byName >= 0 && rows[byName].uexId && byId !== byName))
      throw Error("Cambió el identificador o nombre UEX de " + item.name + ". Revisa el catálogo.");
    const entry = { name: item.name, price: item.price, uexId: item.id, fetchedAt: snapshot.fetchedAt };
    if (byName < 0) {
      if (rows.length >= 100) throw Error("Catálogo lleno (100 minerales).");
      rows.push(entry);
    } else rows[byName] = entry;
    changed++;
  }
  return { rows, changed };
}

export function createMarketPicker({ ui, readMarket, catalog, edit, confirm, credits }) {
  const { node } = ui;
  const root = node("div", "mine-row");
  const info = node("p", "mine-hint"), message = node("p", "mine-note");
  message.setAttribute("role", "status");
  const select = node("select");
  select.setAttribute("aria-label", "Mineral refinado UEX");
  let snapshot, pending, disposed = false;
  function apply(single) {
    if (!snapshot || pending) return;
    try {
      const { rows, changed } = mergeQuotes(catalog.readAll(), snapshot, single ? Number(select.value) : null);
      if (!changed) throw Error(single ? "Sin precio disponible." : "Primero importa minerales de UEX.");
      const chosen = single && snapshot.items.find(item => item.id === Number(select.value));
      const title = single ? chosen.name + " · " + credits(chosen.price) : changed + " referencias vinculadas a UEX";
      if (!confirm((snapshot.stale ? "Caché antigua. " : "") + "¿Aplicar " + title +
          " al catálogo? Se reemplazarán los precios coincidentes. El lote no cambia.")) return;
      catalog.load(rows); edit();
      message.textContent = "Catálogo actualizado · Pulsa GUARDAR. USAR copia el precio al lote.";
    } catch (error) { message.textContent = error.message; }
  }
  const one = ui.button("IMPORTAR PRECIO", () => apply(true));
  const linked = ui.button("ACTUALIZAR VINCULADOS", () => apply(false));
  function show(visible) { select.hidden = one.hidden = linked.hidden = !visible; }
  show(false);
  const query = ui.button("CONSULTAR UEX", async () => {
    if (pending) return;
    pending = new AbortController();
    query.disabled = true;
    show(false); snapshot = null;
    info.textContent = "Consultando el servidor NOVA…"; message.textContent = "";
    const timer = setTimeout(() => pending?.abort(), 15000);
    try {
      const data = await readMarket(pending.signal);
      if (disposed) return;
      if (data.source === "disabled") {
        info.textContent = "UEX desactivado. En el PC inicia start.bat y elige LIVE o 7 → NORMAL.";
        return;
      }
      if (!data.items?.length) throw Error("Sin datos UEX ni caché válida. Puedes usar precios manuales.");
      select.replaceChildren();
      for (const item of data.items) {
        const option = node("option", "", item.name + " · " + (item.price ? credits(item.price) : "Sin precio"));
        option.value = String(item.id); option.disabled = !item.price;
        select.append(option);
      }
      select.value = String(data.items.find(item => item.price > 0).id);
      info.textContent = (data.source === "uex" ? "UEX" : "UEX · Caché") +
        (data.stale ? " · ANTIGUA" : "") + (data.offline ? " · Sin conexión" : "") +
        (data.memoryOnly ? " · Solo en memoria" : "") + " · Descarga " + new Date(data.fetchedAt * 1000).toLocaleString("es-CL");
      snapshot = data; show(true);
    } catch (error) {
      if (!disposed) info.textContent = "Mercado no disponible. " + error.message;
    } finally {
      clearTimeout(timer); pending = null; query.disabled = false;
    }
  });
  root.append(node("p", "mine-marker", "UEX // MERCADO"), node("p", "mine-hint",
    "Precio medio de venta por SCU refinado · Datos comunitarios, no en vivo. Consulta de nuevo para renovar la lista."),
    query, info, select, one, linked, message);
  return { root, dispose() { disposed = true; pending?.abort(); } };
}
