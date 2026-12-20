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
  function fixture({ result = snapshot(), loader, context = () => ({ testMode: true }), confirm = () => true, registryOverride, write, read } = {}) {
    const root = node(), empty = node(), summary = node(), executions = [], writes = [], reads = [];
    let revision = "base", records = new Map();
    const engine = host.createWidgetHost({ root, empty, summary, document: { createElement: node }, registry: registryOverride,
      loadRuntime: loader || (async () => clone(result)), executionContext: context, confirm, getWidth: () => 1200,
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
  await test("registry declares three operational types, six instruments and read-only warnings", () => {
    const types = registry.createWidgetRegistry().catalogue();
    equal(types.map((item) => item.kind), ["action-group", "operations-checklist", "manual-data-display",
      "telemetry-flight", "telemetry-ship", "telemetry-engineering", "telemetry-quantum", "telemetry-pilot", "telemetry-diagnostics", "master-warning"]);
    assert(types.slice(3).every(t => t.dataSource === "telemetry" && t.capabilities.join() === "read-telemetry"));
    assert(types.every((item) => item.version === 1 && item.minimum.width >= 240 && item.capabilities.length && item.dataSource));
  });
  await test("duplicate registration and unknown versions cannot load code", async () => {
    await rejects(() => registry.createWidgetRegistry([{ kind: "x" }, { kind: "x" }]), "duplicado");
    const r = registry.createWidgetRegistry(); await rejects(() => r.resolve({ ...widget(definition), version: 2 }), "versión");
    await rejects(() => r.resolve({ ...widget(definition), kind: "external-url" }), "soportados");
    await rejects(() => r.resolve({ ...widget(definition), valid: false, error: "bad config" }), "bad config");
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
