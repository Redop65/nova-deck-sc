import { parseManualValue } from "./manual-data-display.js";

// Fractional, selective extraction. Never infer cargo volume from scanned mass.
export function planRock(free, candidates, cost) {
  if (free == null) throw Error("Completa capacidad, inertes y SCU a bordo. Usa 0 si no hay carga.");
  if (free <= 0) throw Error("Sin espacio libre. El plan no descarta carga a bordo.");
  const ranked = candidates.filter(o => o.available > 0).map(o => {
    if (o.recovery == null || o.price == null) throw Error(o.name + ": completa rendimiento y precio.");
    return { name: o.name, available: o.available, rate: o.price * o.recovery / 100 };
  }).sort((a, b) => b.rate - a.rate);
  if (!ranked.length) throw Error("Indica los SCU extraíbles de al menos un mineral.");
  let remaining = Math.round(free * 1000), gross = 0;
  for (const ore of ranked) {
    const take = ore.rate > 0 ? Math.min(remaining, Math.round(ore.available * 1000)) : 0;
    remaining -= take;
    ore.take = take / 1000;
    gross += ore.take * ore.rate;
  }
  gross = Math.round(gross * 100) / 100;
  const net = cost == null ? null : (Math.round(gross * 100) - Math.round(cost * 100)) / 100;
  return { ranked, gross, net, remaining: remaining / 1000 };
}

export function createAssistant(ui, fmt, credits) {
  const { node } = ui;
  const root = node("details", "mine-assist");
  const result = node("div", "mine-plan"), fields = node("div", "mine-general");
  const amounts = new Map();
  function field(label) {
    const wrapper = node("label", "", label);
    const input = node("input");
    input.type = "text"; input.inputMode = "decimal"; input.maxLength = 18;
    input.placeholder = "—"; input.autocomplete = "off";
    wrapper.append(input);
    return { wrapper, input };
  }
  const cost = field("Coste adicional de esta roca · aUEC");
  root.append(node("summary", "", "MINING ASSISTANT // Evaluar roca"),
    node("p", "mine-hint", "Simulación temporal · Solo espacio libre. Estima los SCU extraíbles por separado, sin nuevos inertes. Una fila vacía se excluye. No modifica la carga ni se guarda."),
    cost.wrapper, fields, result);
  const read = input => input.value.trim() ? parseManualValue(input.value, { minimum: 0, maximum: 1e9, precision: 3 }) : null;
  let current;
  function draw() {
    result.replaceChildren();
    result.dataset.state = "";
    try {
      if (!current) throw Error("Revisa los datos del lote.");
      const candidates = current.ores.map(o => ({ ...o, available: read(amounts.get(o.name).input) }));
      const plan = planRock(current.free, candidates, read(cost.input));
      const verdict = plan.net == null ? "Falta coste adicional (0 si no hay)"
        : plan.net > 0 ? "Rentable" : plan.net < 0 ? "Pérdida" : "Punto de equilibrio";
      result.dataset.state = plan.net == null ? "" : plan.net > 0 ? "gain" : plan.net < 0 ? "loss" : "";
      result.append(node("strong", "", verdict + " · Neto extra: " + credits(plan.net)),
        node("p", "", "Venta extra: " + credits(plan.gross) + " · Quedarían " + fmt(plan.remaining) + " SCU libres"));
      plan.ranked.forEach((o, i) => {
        result.append(node("p", "mine-priority", (i + 1) + ". " + o.name + " · " + credits(o.rate) +
          "/SCU bruto · Cargar " + fmt(o.take) + " de " + fmt(o.available) + " SCU"));
      });
    } catch (error) {
      result.append(node("p", "mine-hint", error.message));
    }
  }
  ui.listen(root, "input", draw);
  function update(ores, free) {
    current = ores ? { ores, free } : null;
    if (ores) {
      const names = new Set(ores.map(o => o.name));
      for (const name of amounts.keys()) {
        if (!names.has(name)) {
          amounts.delete(name);
        }
      }
      for (const name of names) {
        if (amounts.has(name)) continue;
        const entry = field(name + " · SCU extraíbles");
        amounts.set(name, entry);
      }
      fields.replaceChildren(...Array.from(amounts.values(), entry => entry.wrapper));
    }
    draw();
  }
  function reset() {
    fields.replaceChildren(); amounts.clear(); cost.input.value = "";
  }
  return { root, update, reset };
}
