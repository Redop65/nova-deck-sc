// Inert lifecycle/DOM/data doubles only; no fetch, keyboard, OBS or real JSON.
export async function runWidgetContracts({ registry, host, renderer, session, manual, ui, client, api, actions, mfd, deck, navigation, layout }) {
  const cases = [];
  function assert(value, message = "assertion failed") { if (!value) throw new Error(message); }
  function equal(a, b) { assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`); }
  async function rejects(callback, part = "") { try { await callback(); } catch (error) { assert(error.message.includes(part), error.message); return; } throw new Error("expected rejection"); }
  async function test(name, callback) { await callback(); cases.push(name); }
  const clone = (value) => JSON.parse(JSON.stringify(value));
  function node(tag = "div") {
    const listeners = new Map(), attributes = new Map();
    return { tag, children: [], dataset: {}, style: {}, attributes, listeners, value: "", textContent: "", hidden: false, disabled: false, checked: false,
      addEventListener(event, callback) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(callback); },
      removeEventListener(event, callback) { listeners.get(event)?.delete(callback); },
      setAttribute(name, value) { attributes.set(name, value); },
      append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
      async emit(event) { for (const callback of listeners.get(event) || []) await callback({ preventDefault() {} }); },
    };
  }
  function descendants(root) { return [root, ...root.children.flatMap(descendants)]; }
  function control(root, text) { return descendants(root).find((item) => item.tag === "button" && item.textContent === text); }
  const definition = { id: "scu", kind: "manual-data-display", version: 1, config: { label: "Recovered", unit: "SCU", minimum: 0, maximum: 100, precision: 2 } };
  const checklist = { id: "checks", kind: "operations-checklist", version: 1, config: { title: "Preflight", description: "Manual", steps: [{ id: "power", label: "Power reviewed" }, { id: "route", label: "Route reviewed" }] } };
  const action = { id: "actions", kind: "action-group", version: 1, config: { title: "Commands", description: "No telemetry", actions: [{ profile_id: "default", button_id: "gear" }] } };
  function widget(def) {
    const type = registry.createWidgetRegistry().catalogue().find((entry) => entry.kind === def.kind);
    return { ...clone(def), ...type, valid: true, datum: null,
      ...(def.kind === "action-group" ? { actions: [{ profile_id: "default", button_id: "gear", label: "Gear", disabled: false, type: "hotkey" }] } : {}),
    };
  }
  function snapshot(defs = [action, checklist, definition], profileId = "default", screenId = "overview") {
    return { profileId, screenId, revision: "base", screen: { id: screenId, widgets: clone(defs), layouts: { desktop: { columns: 12, rows: 8, items: defs.map((def, index) => ({ widgetId: def.id, x: index * 4, y: 0, width: 4, height: 6 })) } } }, widgets: defs.map(widget) };
  }
  function fixture({ result = snapshot(), loader, context = () => ({ testMode: true }), confirm = () => true, registryOverride, write, read, readMarket } = {}) {
    const root = node(), empty = node(), summary = node(), executions = [], writes = [], reads = [];
    let revision = "base", records = new Map();
    const engine = host.createWidgetHost({ root, empty, summary, document: { createElement: node }, registry: registryOverride,
      loadRuntime: loader || (async () => clone(result)), executionContext: context, confirm, readMarket, getWidth: () => 1200,
      execute: async (ref, options) => { executions.push({ ref, options }); return { button: ref.buttonId, test_mode: options.testMode }; },
      writeData: write || (async (scope, payload, expected) => {
        writes.push({ scope, payload, expected }); if (expected !== revision) throw Error("La configuración cambió (412)");
        const def = result.screen.widgets.find((entry) => entry.id === scope.widgetId);
        const datum = { source: "manual", value: payload.value, updatedAt: "2026-10-10T12:00:00Z", provenance: "manual" };
        revision = `revision-${writes.length}`; records.set(scope.widgetId, datum);
        return { ...scope, datum, revision, definition: clone(def) };
      }),
      readData: read || (async (scope) => { reads.push(scope); return { ...scope, datum: records.get(scope.widgetId) || null, revision, definition: clone(result.screen.widgets.find((entry) => entry.id === scope.widgetId)) }; }),
    });
    return { root, empty, summary, executions, writes, reads, engine, mount: () => engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }) };
  }
  await test("registry declares seven operational types, nine instruments and read-only warnings", () => {
    const types = registry.createWidgetRegistry().catalogue();
    equal(types.map((item) => item.kind), ["action-group", "operations-checklist", "manual-data-display", "mining-computer",
      "salvage-computer", "cargo-computer", "route-planner",
      "telemetry-flight", "telemetry-ship", "telemetry-engineering", "telemetry-quantum", "telemetry-pilot", "telemetry-diagnostics",
      "telemetry-pfd", "telemetry-flight-systems", "telemetry-landing", "telemetry-mission", "master-warning"]);
    equal(types[3].capabilities, ["read-data", "write-manual", "read-telemetry"]);
    assert(types.slice(4, 7).every(t => t.capabilities.join() === "read-data,write-manual,read-market"));
    assert(types.slice(7).every(t => t.dataSource === "telemetry" && t.capabilities.join() === "read-telemetry"));
    assert(types.every((item) => item.version === 1 && item.minimum.width >= 240 && item.capabilities.length && item.dataSource));
  });
  await test("duplicate registration and unknown versions cannot load code", async () => {
    await rejects(() => registry.createWidgetRegistry([{ kind: "x" }, { kind: "x" }]), "duplicado");
    const r = registry.createWidgetRegistry(); await rejects(() => r.resolve({ ...widget(definition), version: 2 }), "versión");
    await rejects(() => r.resolve({ ...widget(definition), kind: "external-url" }), "soportados");
    await rejects(() => r.resolve({ ...widget(definition), valid: false, error: "bad config" }), "bad config");
  });
  const mining = { id: "mine", kind: "mining-computer", version: 1, config: { title: "Mining Computer" } };
  await test("logistics excludes pending salvage and detects incomplete prices", async () => {
    const { manifest } = await import("/assets/mfd/logistics.js");
    const sheet = { crew: 2, rmc: 3, cm: 1, pending: 7, capacity: 10, costs: 50, minutes: 30, rmcPrice: 100, cmPrice: 50 };
    const m = manifest(sheet);
    equal([m.used, m.free, m.net, m.hourly], [4, 6, 300, 600]);
    equal(manifest({ ...sheet, cmPrice: null }).net, null);
    equal(manifest({ items: [{ scu: 10, buy: 5, sell: 9 }], costs: 10 }).net, 30);
  });
  await test("route limits, continuity, capital and demand", async () => {
    const { itinerary, opportunities } = await import("/assets/mfd/logistics.js");
    const base = { product: "A", id: 1 };
    const offers = [{ ...base, name: "Port", terminal: 1, stock: 8, buy: 10 },
      { ...base, name: "Station", terminal: 2, demand: 4, price: 20 }];
    const search = (budget, origin) => opportunities(offers, "a", 10, budget, 5, origin);
    equal(search(500)[0].profit, 35); equal(search(35)[0].scu, 3);
    equal(search(500, "Other"), []); offers[1].demand = 0; equal(search(500), []);
    const leg = { origin: "A", destination: "B", scu: 4, buy: 10, sell: 20, minutes: 15, cost: 5 };
    const plan = itinerary({ budget: 45, capacity: 4, legs: [leg, leg] });
    equal([plan.net, plan.balance, plan.minutes, plan.warnings.length], [70, 115, 30, 1]);
  });
  for (const kind of ["cargo-computer", "salvage-computer", "route-planner"]) {
    await test(kind + " isolated save and reload", async () => {
      const f = fixture({ result: snapshot([{ id: "ops", kind, version: 1, config: { title: "Ops" } }]) });
      await f.mount();
      await control(f.root, "GUARDAR").emit("click");
      await control(f.root, "RECARGAR").emit("click");
      equal([f.writes.length, f.reads.length, f.executions.length], [1, 1, 0]);
      f.engine.unmount();
    });
  }
  await test("destination advisor separates missing demand from zero and never combines terminals", async () => {
    const { destinations } = await import("/assets/mfd/market-advisor.js");
    const cargo = [{ id: 1, scu: 5 }, { id: 2, scu: 2 }];
    const price = (id, terminal, demand, price) => ({ id, terminal, demand, price });
    const sales = destinations(cargo, [
      price(1, 1, 8, 999), price(2, 2, 2, 999),
      price(1, 3, null, 100), price(2, 3, null, 20),
      price(1, 4, 0, 300), price(2, 4, 1, 100),
      price(1, 5, 5, 50), price(2, 5, 2, 100),
    ], 50);
    equal(sales.slice(0, 3).map(s => [s.terminal, s.net, s.expected]),
      [[5, 400, 400], [3, 490, null], [4, 1650, 50]]);
    assert(sales.slice(3).every(s => !s.complete && s.net == null));
    equal(destinations(cargo, [price(1, 1, 10, 30), price(2, 1, 10, 30)], null)[0].net, null);
  });
  await test("refinery comparison weights raw bonuses without altering yields or historical prices", async () => {
    const { evaluateLot } = await import("/assets/mfd/market-advisor.js");
    const lot = { cost: 20, ores: [{ name: "A", scu: 3 }, { name: "B", scu: 1 }] };
    const data = {
      minerals: [{ id: 1, rawId: 2, name: "a" }, { id: 3, rawId: 4, name: "B" }],
      raw: [2, 4].map(id => ({ id, terminal: 8, price: 50, demand: null })),
      refined: [1, 3].map(id => ({ id, terminal: 9, price: 100, demand: 8 })),
      bonuses: [{ id: 2, terminal: 5, bonus: -5 }, { id: 4, terminal: 5, bonus: 15 }, { id: 4, terminal: 6, bonus: 20 }],
    };
    const before = clone(lot);
    const report = evaluateLot(lot, [{ recovery: 80, fee: 30 }], data, { direct: 10, refined: 20 });
    equal([report.raw[0].net, report.plans[0].best.net, report.plans[0].difference], [170, 250, 80]);
    equal(report.refineries.map(r => r.mean), [0, null]); equal(lot, before);
    await rejects(() => evaluateLot(lot, [], { ...data, minerals: [] }, {}), "equivalencia");
    equal(evaluateLot(lot, [], { ...data, raw: [] }, {}).raw, []);
  });
  await test("destination panel requests only fixed public feeds on explicit click, never saves", async () => {
    const calls = [];
    const f = fixture({ result: snapshot([mining]), readMarket: async (_, key) => {
      calls.push(key);
      if (key === "bonuses") throw Error("offline");
      return { source: "cache", fetchedAt: 2000, stale: true,
        items: key === "minerals" ? [{ name: "A", id: 1, rawId: 2 }] :
          [{ terminal: 3, name: "Central", price: 50, demand: null, id: 2 }] };
    } });
    await f.mount();
    try {
      await control(f.root, "+ MINERAL").emit("click");
      const inputs = descendants(f.root).filter(el => el.tag === "input");
      inputs[4].value = "30"; inputs[5].value = "A"; inputs[7].value = "2";
      await descendants(f.root).find(el => el.tag === "fieldset").emit("input");
      equal(calls, []); await control(f.root, "COMPARAR DESTINOS").emit("click");
      equal(calls, ["minerals", "raw", "refined", "bonuses"]);
      assert(descendants(f.root).some(e => e.textContent.includes("Central · Neto teórico 70 aUEC")));
      assert(descendants(f.root).some(e => e.textContent.includes("ANTIGUA")));
      assert(!f.executions.length && !f.writes.length);
    } finally { f.engine.unmount(); }
  });
  await test("market opt-in, import, refresh, manual override and no lot changes", async () => {
    let calls = 0, allowed = false;
    const f = fixture({ result: snapshot([mining]), confirm: () => allowed, readMarket: async () => ({
      source: "cache", stale: true, fetchedAt: 1000, items: [{ id: 5, name: "A", price: ++calls * 10 }],
    }) });
    await f.mount();
    const click = label => control(f.root, label).emit("click");
    equal(calls, 0);
    await click("CONSULTAR UEX"); await click("IMPORTAR PRECIO");
    assert(!control(f.root, "USAR"));
    allowed = true;
    await click("IMPORTAR PRECIO"); await click("CONSULTAR UEX"); await click("ACTUALIZAR VINCULADOS");
    equal(f.writes.length, 0); await click("GUARDAR");
    const first = f.writes[0].payload.value;
    equal(first.ores, []); equal(first.intelligence.catalog, [{ name: "A", price: 20, uexId: 5, fetchedAt: 1000 }]);
    const row = descendants(f.root).find(el => el.children.includes(control(f.root, "USAR")));
    descendants(row).find(el => el.tag === "label" && el.textContent.startsWith("Precio")).children[0].value = "18";
    await row.emit("input"); await click("ACTUALIZAR VINCULADOS"); await click("GUARDAR");
    equal(f.writes[1].payload.value.intelligence.catalog, [{ name: "A", price: 18 }]);
    assert(!f.executions.length); f.engine.unmount();
  });
  await test("market bulk refresh never imports new or unavailable prices", async () => {
    const { mergeQuotes } = await import("/assets/mfd/market-picker.js");
    const old = [{ name: "A", price: 5, uexId: 1, fetchedAt: 9 }, { name: "B", price: 11 }];
    const snapshot = { fetchedAt: 10, items: [{ name: "A", price: null, id: 1 }, { name: "B", price: 10, id: 2 }] };
    equal(mergeQuotes(old, snapshot, null).rows, old);
    snapshot.items[0] = { name: "X", id: 1, price: 100 };
    await rejects(() => mergeQuotes(old, snapshot, null), "identificador");
  });
  await test("intelligence ranks estimated net then time and excludes unsold trips from site rates", async () => {
    const { compareMethods, siteStats } = await import("/assets/mfd/mining-intelligence.js");
    const lot = { site: "Zona", cost: 100, ores: [{ scu: 10, price: 100 }, { scu: 2, price: 500 }] };
    const methods = [{ name: "A", fee: 300, recovery: 90, minutes: 90 },
      { name: "B", fee: 100, recovery: 80, minutes: 30 }, { name: "C", fee: 500, recovery: 95, minutes: 10 }];
    equal(compareMethods(lot, methods).map(m => [m.name, m.net]), [["B", 1400], ["A", 1400], ["C", 1300]]);
    equal(compareMethods({ ...lot, cost: null }, methods), null);
    equal(compareMethods({ ...lot, ores: [{ scu: 1, price: null }] }, methods), null);
    const trip = { lot, minutes: 30, sale: 500, orders: [{ fee: 50 }] };
    const sites = siteStats([trip, { ...trip, sale: null },
      { ...trip, lot: { ...lot, site: "zona" }, sale: 0, minutes: 90 },
      { ...trip, lot: { ...lot, site: "Otra" }, sale: 0 }]);
    equal(sites.map(s => [s.site, s.count, s.hourly]), [["Zona", 2, 100], ["Otra", 1, -300]]);
  });
  await test("catalog applies explicitly to current ore only and persists alongside methods and historical quotes", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    const input = label => descendants(f.root).find(el => el.tag === "label" && el.textContent === label).children[0];
    const click = title => control(f.root, title).emit("click");
    await click("+ PRECIO"); await click("GUARDAR"); equal(f.writes.length, 0);
    input("Nombre del mineral").value = "A"; input("Precio · aUEC/SCU").value = "100,5";
    await click("USAR");
    input("Zona / roca").value = "Sitio"; input("Costes · aUEC").value = "10";
    input("A bordo · SCU").value = "2"; input("Trabajo activo · minutos").value = "20";
    await click("REGISTRAR EXPEDICIÓN");
    input("Precio · aUEC/SCU").value = "200"; equal(input("aUEC / SCU").value, "100.5");
    await click("USAR"); await click("+ MÉTODO");
    input("Método").value = "Prueba"; input("Recuperación · %").value = "90";
    input("Tarifa total · aUEC").value = "50"; input("Duración · min").value = "45";
    await click("GUARDAR");
    const value = f.writes[0].payload.value;
    equal([value.ores.length, value.ores[0].price, value.expeditions[0].lot.ores[0].price], [1, 200, 100.5]);
    equal(value.intelligence.methods[0].minutes, 45);
    await click("RECARGAR");
    assert(descendants(f.root).some(el => el.textContent.includes("Neto est. 300 aUEC")));
    assert(!f.executions.length); f.engine.unmount();
  });
  await test("mining log separates projected and closed net, weighted hourly income and due times", async () => {
    const { closedTotals, earnings, orderStatus } = await import("/assets/mfd/mining-operations.js");
    const order = { started: 1000, minutes: 60, fee: 20, collected: false };
    const trip = { lot: { cost: 10 }, orders: [order], minutes: 30, sale: null };
    equal(earnings(trip, 130), { net: 100, hourly: 200 });
    equal(earnings(trip, null), { net: null, hourly: null });
    equal(closedTotals([trip]).hourly, null);
    const sold = { ...trip, orders: [{ ...order, collected: true }], sale: 130 };
    equal(closedTotals([trip, sold, { ...sold, sale: 0, minutes: 90 }]),
      { count: 2, net: 70, minutes: 120, hourly: 35 });
    equal(orderStatus(order, 1000), "1 h 0 min restantes");
    equal(orderStatus(order, 3600999), "0 h 1 min restantes");
    assert(orderStatus(order, 3601000).startsWith("Lista"));
    equal(orderStatus({ ...order, collected: true }, 3601000), "Recogida");
  });
  await test("mining operation captures an independent lot and persists orders and sales only on save", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    try {
      const fields = () => descendants(f.root).filter(el => el.tag === "input");
      const input = label => descendants(f.root).find(el => el.tag === "label" && el.textContent === label).children[0];
      const click = title => control(f.root, title).emit("click");
      fields()[0].value = "Zona"; fields()[4].value = "100";
      input("Trabajo activo · minutos").value = "30";
      await click("REGISTRAR EXPEDICIÓN");
      fields()[0].value = "Otra";
      input("Refinería / proceso").value = "Centro";
      input("Minutos restantes").value = "60";
      input("Tarifa · aUEC").value = "50";
      await click("AÑADIR ORDEN");
      assert(!control(f.root, "REGISTRAR VENTA") && !f.writes.length && f.engine.busyForNavigation);
      await click("GUARDAR");
      const first = f.writes[0].payload.value;
      equal([first.site, first.expeditions[0].lot.site], ["Otra", "Zona"]);
      await click("MARCAR RECOGIDA");
      input("Venta total real · aUEC").value = "500";
      await click("REGISTRAR VENTA");
      assert(descendants(f.root).some(el => el.textContent.includes("700 aUEC/h activa")));
      await click("GUARDAR");
      equal(f.writes.length, 2);
      assert(!first.expeditions[0].orders[0].collected);
      await click("ELIMINAR EXPEDICIÓN");
      await click("RECARGAR");
      assert(control(f.root, "REABRIR") && !f.executions.length);
    } finally { f.engine.unmount(); }
  });
  await test("assistant maximizes incremental value without replacing cargo or saving projections", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    for (let i = 0; i < 2; i++) await control(f.root, "+ MINERAL").emit("click");
    const all = tag => descendants(f.root).filter(el => el.tag === tag);
    const inputs = all("input");
    ["Zona", "500", "10", "1", "500", "A", "10", "2", "20", "200", "B", "80", "1", "90", "100"]
      .forEach((v,i) => inputs[i].value = v);
    await all("fieldset")[0].emit("input");
    const panel = all("details")[0];
    const [cost, a, b] = descendants(panel).filter(el => el.tag === "input");
    const edit = () => panel.emit("input");
    const contains = s => descendants(panel).some(el => el.textContent.includes(s));
    a.value = "5"; b.value = "4,5"; await edit();
    assert(contains("Falta coste") && contains("1. B") && contains("Cargar 1,5 de 5 SCU"));
    cost.value = "65"; await edit(); assert(contains("Rentable · Neto extra: 400 aUEC"));
    cost.value = "465"; await edit(); assert(contains("Punto de equilibrio"));
    cost.value = "466"; await edit(); assert(contains("Pérdida"));
    cost.value = "-2"; await edit(); assert(!contains("Pérdida"));
    await control(f.root, "GUARDAR").emit("click");
    const saved = f.writes[0].payload.value;
    equal([saved.cost, saved.ores[0].scu, saved.ores[1].scu, saved.ores[0].available], [500, 2, 1, undefined]);
    assert(!f.executions.length);
    f.engine.unmount();
  });
  await test("assistant handles missing, full, fractional and zero-value cargo", async () => {
    const { planRock } = await import("/assets/mfd/mining-assistant.js");
    const ore = { name: "A", available: 1, recovery: 80, price: 100 };
    await rejects(() => planRock(null, [ore], 0), "capacidad");
    for (const free of [0, -1]) await rejects(() => planRock(free, [ore], 0), "Sin espacio");
    await rejects(() => planRock(1, [{ ...ore, price: null }], 0), "precio");
    await rejects(() => planRock(1, [], 0), "extraíbles");
    const plan = planRock(0.301, [{ ...ore, available: 0.3 }, ore], 0);
    equal([plan.remaining, plan.ranked[1].take, plan.net], [0, 0.001, 24.08]);
    equal(planRock(1, [{ ...ore, recovery: 0 }], 0).remaining, 1);
  });
  await test("mining estimates keep mass, cargo and projected sale distinct", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    await control(f.root, "+ MINERAL").emit("click");
    const inputs = descendants(f.root).filter(el => el.tag === "input");
    ["Site", "1200", "32", "2", "100", "Test", "25", "10,5", "90", "1000"].forEach((v,i) => inputs[i].value = v);
    const edit = () => descendants(f.root).find(el => el.tag === "fieldset").emit("input");
    const results = () => descendants(f.root).filter(el => el.tag === "dd").map(el => el.textContent);
    await edit(); assert(f.engine.busyForNavigation && !f.writes.length);
    equal(results(), ["12,5", "19,5", "25%", "9,45", "9.450 aUEC", "9.350 aUEC"]);
    assert(descendants(f.root).some(el => el.textContent.includes("Masa: 300")));
    inputs[1].value = ""; inputs[4].value = ""; inputs[2].value = "10"; await edit();
    equal(results(), ["12,5", "-2,5", "25%", "9,45", "9.450 aUEC", "—"]);
    inputs[9].value = ""; inputs[3].value = ""; await edit();
    equal(results(), ["—", "—", "25%", "9,45", "—", "—"]);
    inputs[9].value = "0"; inputs[3].value = "0"; await edit();
    equal(results()[4], "0 aUEC");
    await control(f.root, "GUARDAR").emit("click");
    assert(!f.engine.busyForNavigation && f.writes.length === 1 && !f.executions.length);
    equal(f.writes[0].payload.value.ores, [{ name: "Test", share: 25, scu: 10.5, recovery: 90, price: 0 }]);
    f.engine.unmount();
  });
  await test("mining rejects duplicate rows, invalid shares and retains draft on conflict", async () => {
    let attempts = 0;
    const f = fixture({ result: snapshot([mining]), write: async () => { attempts++; throw Error("412"); } });
    await f.mount();
    for (let i = 0; i < 2; i++) await control(f.root, "+ MINERAL").emit("click");
    const inputs = descendants(f.root).filter(el => el.tag === "input");
    const save = () => control(f.root, "GUARDAR").emit("click");
    inputs[5].value = "A"; inputs[10].value = " a "; await save();
    inputs[10].value = "B"; inputs[6].value = "60"; inputs[11].value = "40.001"; await save();
    inputs[11].value = "40"; inputs[7].value = "-1"; await save();
    equal(attempts, 0);
    inputs[7].value = "8"; await save(); equal(attempts, 1);
    assert(inputs[7].value === "8" && descendants(f.root).some(el => el.textContent.includes("412")));
    f.engine.unmount();
  });
  await test("host mount and layout are inert until explicit action click", async () => {
    const f = fixture(); await f.mount(); f.engine.renderLayout("phone-portrait"); f.engine.updateContext();
    equal([f.executions.length, f.writes.length, f.reads.length], [0, 0, 0]); assert(!f.root.hidden && f.empty.hidden);
  });
  await test("Action Group captures a catalogue reference and simulates in TEST", async () => {
    const f = fixture(); await f.mount(); await control(f.root, "Gear").emit("click");
    equal(f.executions, [{ ref: { profileId: "default", buttonId: "gear" }, options: { testMode: true } }]);
    assert(descendants(f.root).some((item) => item.textContent.includes("SIMULADO // gear")));
  });
  for (const [name, context, expected] of [["live", () => ({ testMode: false }), false], ["editing", () => ({ testMode: false, editing: true }), true], ["preview", () => ({ testMode: false, preview: true }), true], ["missing context", () => undefined, true]]) {
    await test(`execution context ${name} has explicit fail-closed policy`, async () => {
      const f = fixture({ context }); await f.mount(); await control(f.root, "Gear").emit("click");
      equal(f.executions[0].options.testMode, expected);
    });
  }
  await test("disabled/missing references never substitute or dispatch", async () => {
    const result = snapshot(); result.widgets[0].actions[0] = { profile_id: "default", button_id: "missing", label: "Missing", disabled: true, error: "inexistente" };
    const f = fixture({ result }); await f.mount(); const button = control(f.root, "Missing"); assert(button.disabled);
    await button.emit("click"); equal(f.executions, []); assert(button.attributes.get("aria-label").includes("inexistente"));
  });
  await test("success/error feedback never asserts an actual ship state", async () => {
    const f = fixture({ context: () => ({ testMode: false }) }); await f.mount(); await control(f.root, "Gear").emit("click");
    assert(descendants(f.root).some((item) => item.textContent.includes("No confirma el estado")));
    const broken = fixture(); await broken.mount();
    // A separate factory with injected failure, no network retry.
    const result = snapshot([action]), root = node(); let calls = 0;
    const engine = host.createWidgetHost({ root, document: { createElement: node }, loadRuntime: async () => result,
      executionContext: () => ({ testMode: true }), getWidth: () => 1000, execute: async () => { calls++; throw Error("OBS desconectado"); } });
    await engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }); await control(root, "Gear").emit("click");
    equal(calls, 1); assert(descendants(root).some((item) => item.textContent === "OBS desconectado"));
  });
  await test("duplicate presses are blocked while one request is pending", async () => {
    let release, calls = 0; const result = snapshot([action]), root = node();
    const engine = host.createWidgetHost({ root, document: { createElement: node }, loadRuntime: async () => result, getWidth: () => 1000,
      execute: async () => { calls++; return new Promise((resolve) => { release = resolve; }); } });
    await engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }); const button = control(root, "Gear");
    const first = button.emit("click"); await button.emit("click"); equal(calls, 1);
    engine.unmount(); release({ button: "gear", test_mode: true }); await first; assert(root.hidden);
  });
  await test("one invalid widget or corrupt datum does not block neighbours", async () => {
    const result = snapshot(); result.widgets[1].dataError = "corrupt progress"; result.widgets[2].valid = false; result.widgets[2].error = "bad config";
    const f = fixture({ result }); await f.mount(); equal(f.root.children.length, 3);
    equal(f.root.children.map((card) => card.dataset.state || "ok"), ["ok", "error", "error"]);
    await control(f.root, "Gear").emit("click"); equal(f.executions.length, 1);
  });
  await test("factory exception isolation disposes already-added listeners", async () => {
    const r = registry.createWidgetRegistry([{ kind: "action-group", version: 1, capabilities: [], validate() {}, mount({ ui }) { const button = ui.button("partial", () => {}); throw Error("factory failed"); } }]);
    const f = fixture({ result: snapshot([action]), registryOverride: r }); await f.mount();
    assert(f.root.children[0].dataset.state === "error"); equal(f.executions, []);
  });
  await test("empty runtime and failed load leave safe independent empty/error state", async () => {
    const empty = fixture({ result: snapshot([]) }); await empty.mount(); assert(empty.root.hidden && !empty.empty.hidden);
    const fail = fixture({ loader: async () => { throw Error("offline"); } }); await fail.mount();
    assert(fail.summary.textContent.includes("DECK sigue operativo")); equal(fail.executions, []);
  });
  await test("wrong-profile/screen snapshots are rejected without rendering", async () => {
    for (const result of [snapshot(undefined, "vulture"), snapshot(undefined, "default", "other")]) {
      const f = fixture({ result }); await f.mount(); equal(f.root.children.length, 0); assert(f.summary.textContent.includes("fuera de"));
    }
  });
  await test("late loading cannot resurrect an unmounted host", async () => {
    let release; const f = fixture({ loader: () => new Promise((resolve) => { release = resolve; }) });
    const pending = f.mount(); f.engine.unmount(); release(snapshot()); await pending;
    equal(f.root.children, []); assert(f.root.hidden); equal(f.executions, []);
  });
  await test("latest screen wins over a slower earlier request", async () => {
    const pending = new Map(); const f = fixture({ loader: ({ screenId }) => new Promise((resolve) => pending.set(screenId, resolve)) });
    const first = f.mount(); const second = f.engine.mount({ profileId: "default", screenId: "operations", layoutVariant: "desktop" });
    pending.get("operations")(snapshot([definition], "default", "operations")); await second;
    pending.get("overview")(snapshot()); await first; equal(f.root.children.map((item) => item.dataset.widgetId), ["scu"]);
  });
  await test("100 mount/unmount cycles release every widget listener", async () => {
    const f = fixture(); let old;
    for (let i = 0; i < 100; i++) { await f.mount(); old = descendants(f.root); f.engine.unmount(); assert(old.every((item) => [...item.listeners.values()].every((entries) => entries.size === 0))); }
    equal([f.executions.length, f.writes.length], [0, 0]);
  });
  await test("checklist is ordered, manual and does not write until Save", async () => {
    const f = fixture(); await f.mount(); const inputs = descendants(f.root).filter((item) => item.type === "checkbox");
    equal(inputs.map((item) => item.attributes.get("aria-label")), ["Power reviewed", "Route reviewed"]);
    inputs[0].checked = true; await inputs[0].emit("change"); equal(f.writes, []);
    await control(f.root.children[1], "GUARDAR").emit("click");
    equal(f.writes[0].payload.value, { power: true, route: false }); equal(f.executions, []);
  });
  await test("reset cancellation makes no write and confirmed reset uses explicit flags", async () => {
    const denied = fixture({ confirm: () => false }); await denied.mount(); await control(denied.root, "REINICIAR").emit("click"); equal(denied.writes, []);
    const f = fixture(); await f.mount(); await control(f.root, "REINICIAR").emit("click");
    equal(f.writes[0].payload, { value: { power: false, route: false }, reset: true, confirmed: true });
  });
  await test("manual entry accepts decimal comma and records only explicit save", async () => {
    const f = fixture(); await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text");
    assert(input.value === "" && input.placeholder.includes("Sin dato")); input.value = "12,5"; await input.emit("input"); equal(f.writes, []);
    await control(card, "GUARDAR").emit("click"); equal(f.writes[0].payload, { value: 12.5 });
    assert(descendants(card).some((item) => item.textContent.includes("MANUAL // 2026")));
  });
  await test("invalid manual input never triggers a write or silently rounds", async () => {
    for (const text of ["", "true", "=1+1", "Infinity", "1.234", "-1", "101", "1,2,3"]) await rejects(() => manual.parseManualValue(text, definition.config));
    equal(manual.parseManualValue("1.2500", definition.config), 1.25);
    await rejects(() => manual.parseManualValue("1.1", { ...definition.config, precision: 0 }));
    const f = fixture(); await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text");
    input.value = "1.234"; await control(card, "GUARDAR").emit("click"); equal(f.writes, []);
  });
  await test("source labels distinguish all five origins without inventing telemetry", () => equal(Object.values(ui.sourceLabels), ["MANUAL", "OBSERVADO", "CALCULADO", "SIMULADO", "NO DISPONIBLE"]));
  await test("saving one widget does not bless another stale draft", async () => {
    const f = fixture(); await f.mount(); await control(f.root.children[1], "GUARDAR").emit("click");
    const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text"); input.value = "20"; await input.emit("input");
    await control(card, "GUARDAR").emit("click"); equal(f.writes[1].expected, "base"); equal(input.value, "20");
    assert(descendants(card).some((item) => item.textContent.includes("borrador")));
    await control(card, "RECARGAR DATOS").emit("click"); input.value = "21"; await control(card, "GUARDAR").emit("click");
    equal(f.writes[2].expected, "revision-1");
  });
  await test("manual reload cancelled by user keeps local draft and does no GET", async () => {
    const f = fixture({ confirm: () => false }); await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text");
    input.value = "44"; await input.emit("input"); await control(card, "RECARGAR DATOS").emit("click"); equal(f.reads, []); equal(input.value, "44");
  });
  await test("data session keeps exact revision and never retries stale writes", async () => {
    let count = 0, alive = true; const scope = { profileId: "default", screenId: "overview", widgetId: "scu" };
    const s = session.createDataSession({ scope, definition, datum: null, revision: "old", alive: () => alive,
      writeData: async (captured, payload, expected) => { equal(captured, scope); equal(expected, "old"); count++; throw Error("412 conflict"); } });
    await rejects(() => s.save(3), "412"); equal([count, s.snapshot().revision], [1, "old"]);
    alive = false; await rejects(() => s.save(4), "activo"); equal(count, 1);
  });
  await test("wrong scope or changed widget definition cannot refresh a draft revision", async () => {
    const scope = { profileId: "default", screenId: "overview", widgetId: "scu" };
    for (const response of [{ ...scope, profileId: "vulture", revision: "new", definition }, { ...scope, revision: "new", definition: { ...definition, config: { ...definition.config, unit: "changed" } } }]) {
      const s = session.createDataSession({ scope, definition, datum: null, revision: "old", alive: () => true, readData: async () => response });
      await rejects(() => s.reload()); equal(s.snapshot().revision, "old");
    }
  });
  await test("unmount during data save leaves completion scoped to original widget", async () => {
    let release, captured; const f = fixture({ write: (scope) => { captured = scope; return new Promise((resolve) => { release = resolve; }); } });
    await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text"); input.value = "1";
    const pending = control(card, "GUARDAR").emit("click"); f.engine.unmount();
    release({ ...captured, datum: { source: "manual", value: 1 }, revision: "new", definition }); await pending;
    equal(captured, { profileId: "default", screenId: "overview", widgetId: "scu" }); assert(f.root.hidden);
  });
  await test("two devices hold independent drafts and no polling or cross-device navigation", async () => {
    const phone = fixture(), tablet = fixture(); await phone.mount(); await tablet.mount();
    const inputA = descendants(phone.root).find((item) => item.type === "text"), inputB = descendants(tablet.root).find((item) => item.type === "text");
    inputA.value = "22"; await inputA.emit("input"); equal(inputB.value, "");
    phone.engine.unmount(); assert(!tablet.root.hidden); equal(tablet.executions, []);
  });
  await test("text labels are not interpolated as executable HTML", async () => {
    const def = clone(definition); def.config.label = "<img src=x onerror=alert(1)>";
    const f = fixture({ result: snapshot([def]) }); await f.mount();
    assert(descendants(f.root).some((item) => item.tag === "h2" && item.textContent === def.config.label));
  });
  await test("valid logical grid respects coordinates and minimum geometry", () => {
    const result = snapshot(); const plan = renderer.planLayout(result.widgets, result.screen.layouts.desktop, 1200);
    assert(!plan.fallback); equal(plan.items.map((item) => [item.x, item.width]), [[0, 4], [4, 4], [8, 4]]);
  });
  for (const fault of ["missing", "overlap", "undersize", "outside", "narrow", "duplicate", "partial"]) {
    await test(`layout ${fault} uses deterministic non-overlapping safe stack`, () => {
      const result = snapshot(), grid = result.screen.layouts.desktop;
      if (fault === "overlap") grid.items[1].x = 0;
      if (fault === "undersize") grid.items[0].width = 1;
      if (fault === "outside") grid.items[2].x = 12;
      if (fault === "duplicate") grid.items[1].widgetId = "actions";
      if (fault === "partial") grid.items.pop();
      const plan = renderer.planLayout(result.widgets, fault === "missing" ? null : grid, fault === "narrow" ? 390 : 1200);
      assert(plan.fallback && plan.columns === 1 && plan.items.length === 3); equal(plan.items.map((item) => item.y), [0, 1, 2]);
    });
  }
  await test("auto/manual variants reuse mounted resources and never dispatch", async () => {
    const f = fixture(); await f.mount(); const buttons = descendants(f.root).filter((item) => item.tag === "button");
    for (const variant of layout.layoutVariants) f.engine.renderLayout(variant);
    equal(descendants(f.root).filter((item) => item.tag === "button"), buttons);
    equal([f.executions.length, f.writes.length], [0, 0]);
  });
  await test("MFD transport retains captured revision and shared API callback", async () => {
    let sent, updated; const headers = (init = {}) => { const values = new Map(Object.entries(init).map(([k,v]) => [k.toLowerCase(), v])); return { set: (k,v) => values.set(k.toLowerCase(),v), get: (k) => values.get(k.toLowerCase()) }; };
    const transport = api.createApiClient({ getRevision: () => "global-new", onRevision: (value) => { updated = value; }, makeHeaders: headers,
      fetchImpl: async (url, options) => { sent = { url, options }; return { ok: true, status: 200, text: async () => JSON.stringify({ revision: "saved" }) }; } });
    const c = client.createMfdClient(transport); await c.writeData({ profileId: "default", screenId: "overview", widgetId: "scu" }, { value: 5 }, "draft-old");
    equal(sent.options.headers.get("If-Match"), "draft-old"); equal(updated, "saved"); equal(JSON.parse(sent.options.body), { value: 5 });
  });
  await test("native shared ActionClient composes with group without raw keys", async () => {
    let request; const a = actions.createActionClient({ requestJson: async (url, options) => { request = { url, options }; return { button: "gear", test_mode: true }; } });
    const root = node(), engine = host.createWidgetHost({ root, document: { createElement: node }, loadRuntime: async () => snapshot([action]), getWidth: () => 1200, execute: a.execute });
    await engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }); await control(root, "Gear").emit("click");
    equal(request.url, "/api/commands"); equal(JSON.parse(request.options.body), { profile_id: "default", button_id: "gear", test_mode: true });
  });
  await test("missing MFD draft revision does not fall back to global or send a request", async () => {
    let calls = 0; const c = client.createMfdClient({ requestJson: () => { calls++; } });
    for (const revision of [null, undefined, "", " "]) await rejects(() => c.writeData({ profileId: "default", screenId: "overview", widgetId: "scu" }, { value: 5 }, revision), "revisión");
    equal(calls, 0);
  });
  await test("hidden DECK editor remains an editing context until explicitly closed", async () => {
    const root = node(), editor = node(), nav = node(), body = { classList: { toggle() {} } };
    const view = deck.createDeckView({ root, editor, nav, body }); view.mount(); view.setEditing(true); view.unmount();
    assert(view.editing && editor.hidden);
    const f = fixture({ context: () => ({ testMode: false, editing: view.editing }) }); await f.mount();
    await control(f.root, "Gear").emit("click"); assert(f.executions[0].options.testMode);
    view.setEditing(false); assert(!view.editing); view.mount();
  });
  await test("MFD view disposes host on profile/navigation but resize only relayouts", async () => {
    const nodes = Object.fromEntries(["root", "profileSelect", "screenSelect", "heading", "profileName", "layoutSelect", "layoutStatus", "status", "description", "workspace", "retry"].map((id) => [id, node()]));
    let mounts = 0, unmounts = 0, layouts = 0, resize;
    const view = mfd.createMfdView({ ...nodes, document: { createElement: node }, navigation: navigation.createNavigation(), getProfiles: () => [{ id: "default", name: "Default" }], getDefaultProfile: () => "default",
      loadScreens: async (profileId) => ({ profileId, screens: [{ id: "overview", name: "Overview", layouts: {} }, { id: "operations", name: "Ops", layouts: {} }] }), chooseLayout: layout.chooseMfdLayout,
      widgetHost: { mount() { mounts++; }, unmount() { unmounts++; }, renderLayout() { layouts++; } }, subscribeResize: (callback) => { resize = callback; } });
    await view.mount(); equal(mounts, 1); resize(); equal(mounts, 1); assert(layouts > 1);
    nodes.screenSelect.value = "operations"; await nodes.screenSelect.emit("change"); equal(mounts, 2); view.unmount(); assert(unmounts >= 2);
  });
  return { passed: cases.length, failed: 0, cases };
}
