import { parseManualValue } from "./manual-data-display.js";

export function earnings(trip, gross) {
  const fees = trip.orders.reduce((sum, order) => sum + order.fee, 0);
  const revenue = trip.sale ?? gross;
  const net = revenue == null ? null : revenue - trip.lot.cost - fees;
  return { net, hourly: net == null ? null : net * 60 / trip.minutes };
}

export function closedTotals(trips) {
  let net = 0, minutes = 0, count = 0;
  for (const trip of trips) {
    if (trip.sale == null) continue;
    net += earnings(trip).net;
    minutes += trip.minutes;
    count++;
  }
  return { count, net, minutes, hourly: minutes ? net * 60 / minutes : null };
}

export function orderStatus(order, now) {
  if (order.collected) return "Recogida";
  const left = Math.ceil((order.started + order.minutes * 60000 - now) / 60000);
  if (left <= 0) return "Lista para recoger · estimado";
  return Math.floor(left / 60) + " h " + left % 60 + " min restantes";
}

export function createOperations({ ui, confirm, refresh, edit, calculateRun, credits, fmt }) {
  const { node } = ui;
  const root = node("details", "mine-assist mine-ops");
  const totals = node("p", "mine-yield"), list = node("div", "mine-list");
  const alert = node("p", "mine-ready"), notice = node("p", "mine-note");
  alert.setAttribute("role", "status");
  let trips = [], clocks = [], timer;
  const expanded = new WeakSet();
  const date = ms => new Date(ms).toLocaleString("es-CL");
  function field(parent, title, text = false) {
    const label = node("label", "", title), input = node("input");
    input.type = "text"; input.inputMode = text ? "text" : "decimal";
    input.maxLength = text ? 80 : 18; input.autocomplete = "off";
    label.append(input); parent.append(label);
    return input;
  }
  function number(input, minutes = false) {
    try {
      return parseManualValue(input.value, minutes
        ? { minimum: 1, maximum: 525600, precision: 0 }
        : { minimum: 0, maximum: 1e9, precision: 3 });
    } catch {
      throw Error(minutes ? "Indica entre 1 y 525600 minutos enteros." : "Indica un importe válido (0 si no hay).");
    }
  }
  function action(parent, label, change) {
    const button = node("button", "mfd-widget-control", label);
    button.type = "button";
    button.addEventListener("click", () => {
      try {
        if (!change()) return;
        paint(); edit();
        notice.dataset.state = "";
        notice.textContent = "Cambio en borrador · Pulsa GUARDAR para conservarlo.";
      } catch (error) {
        notice.dataset.state = "error"; notice.textContent = error.message;
      }
    });
    parent.append(button);
  }
  const entry = node("div", "mine-general");
  const duration = field(entry, "Trabajo activo · minutos");
  action(entry, "REGISTRAR EXPEDICIÓN", () => {
    const lot = refresh();
    if (!lot || !lot.site || lot.cost == null) throw Error("Completa zona y costes del lote (sin tarifas de refinería).");
    const minutes = number(duration, true);
    if (trips.length >= 100) throw Error("Máximo 100 expediciones. Exporta un respaldo antes de eliminar registros.");
    trips.unshift({ lot, minutes, logged: Date.now(), orders: [], sale: null });
    duration.value = "";
    return true;
  });
  root.append(node("summary", "", "MINING OPS // Expediciones y refinería"),
    node("p", "mine-hint", "Captura el lote de arriba sin vaciarlo. Costes sin refinería. Excluye la espera del tiempo activo. Confirma cada operación y luego guarda."),
    entry, totals, notice, list);

  function tick() {
    const now = Date.now();
    let ready = 0;
    let next = Infinity;
    for (const { order, tag } of clocks) {
      const state = orderStatus(order, now);
      if (state.startsWith("Lista")) ready++;
      else next = Math.min(next, (order.started + order.minutes * 60000 - now - 1) % 60000 + 1);
      if (tag.textContent !== state) tag.textContent = state;
    }
    const message = ready ? "REFINERÍA // Para recoger (estimado): " + ready : "";
    if (alert.textContent !== message) alert.textContent = message;
    alert.hidden = !ready;
    if (Number.isFinite(next)) timer = setTimeout(tick, next);
  }
  function paint() {
    clearTimeout(timer);
    clocks = [];
    const total = closedTotals(trips);
    totals.textContent = "Ventas registradas: " + total.count + "/" + trips.length +
      " · Neto: " + credits(total.net) + " · " + credits(total.hourly) + "/h activa";
    list.replaceChildren();
    for (const trip of trips) {
      const { lot, orders } = trip;
      const card = node("details", "mine-trip");
      card.open = expanded.has(trip);
      card.addEventListener("toggle", () => card.open ? expanded.add(trip) : expanded.delete(trip));
      const calculated = calculateRun(lot);
      const { net, hourly } = earnings(trip, calculated.gross);
      const sold = trip.sale != null;
      card.append(node("summary", "", lot.site + " · " + (sold ? "Venta" : "Estimación") + " · " + credits(hourly) + "/h"),
        node("p", "mine-hint", date(trip.logged) + " · " + trip.minutes + " min · Costes: " + credits(lot.cost)),
        node("p", "mine-hint", lot.ores.map(o => o.name + ": " + fmt(o.scu) + " SCU").join(" · ")),
        node("p", "mine-yield", "Venta: " + credits(trip.sale ?? calculated.gross) + " · Neto: " + credits(net)));
      for (const order of orders) {
        const row = node("div", "mine-row"), tag = node("strong", "mine-yield");
        row.append(node("p", "", order.station + " · " + credits(order.fee)),
          node("p", "mine-hint", "Fin previsto: " + date(order.started + order.minutes * 60000)), tag);
        if (order.collected) tag.textContent = "Recogida";
        else {
          clocks.push({ order, tag });
          action(row, "MARCAR RECOGIDA", () => {
            if (!confirm("¿Confirmas la recogida en " + order.station + "?")) return false;
            order.collected = true;
            return true;
          });
        }
        if (!sold) action(row, "QUITAR ORDEN", () => {
          if (!confirm("¿Quitar esta orden y su tarifa del registro?")) return false;
          orders.splice(orders.indexOf(order), 1);
          return true;
        });
        card.append(row);
      }
      if (!sold) {
        const form = node("div", "mine-general");
        const station = field(form, "Refinería / proceso", true);
        const remaining = field(form, "Minutos restantes"), fee = field(form, "Tarifa · aUEC");
        action(form, "AÑADIR ORDEN", () => {
          if (!station.value.trim()) throw Error("Indica la refinería.");
          if (orders.length >= 12) throw Error("Máximo 12 órdenes por expedición.");
          orders.push({ station: station.value.trim(), started: Date.now(), minutes: number(remaining, true),
            fee: number(fee), collected: false });
          return true;
        });
        card.append(form);
        if (orders.every(order => order.collected)) {
          const sale = field(card, "Venta total real · aUEC");
          action(card, "REGISTRAR VENTA", () => {
            trip.sale = number(sale);
            return true;
          });
        }
      } else action(card, "REABRIR", () => {
        if (!confirm("¿Retirar la venta del total y reabrir la expedición?")) return false;
        trip.sale = null;
        return true;
      });
      action(card, "ELIMINAR EXPEDICIÓN", () => {
        if (!confirm("¿Eliminar " + lot.site + " y sus órdenes del historial?")) return false;
        trips.splice(trips.indexOf(trip), 1);
        return true;
      });
      list.append(card);
    }
    tick();
  }
  return { root, alert, value: () => trips,
    load(value) {
      trips = JSON.parse(JSON.stringify(value?.expeditions ?? []));
      duration.value = ""; notice.textContent = ""; paint();
    },
    dispose() { clearTimeout(timer); },
  };
}
