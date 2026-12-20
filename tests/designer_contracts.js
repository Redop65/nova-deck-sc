// Inert modules + DOM doubles. No real server, configuration, keyboard or OBS.
export async function runDesignerContracts({ draftModule, designer, previewModule, designerClient, registry, mfd, navigation }) {
  const cases = [];
  const clone = (v) => JSON.parse(JSON.stringify(v));
  function assert(v, m = "assertion failed") { if (!v) throw Error(m); }
  function equal(a, b) { assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`); }
  async function rejects(fn, part = "") { try { await fn(); } catch (e) { assert(e.message.includes(part), e.message); return; } throw Error("expected rejection"); }
  async function test(name, fn) { await fn(); cases.push(name); }
  const types = registry.createWidgetRegistry().catalogue().map((t) => ({ ...t, name: t.kind, icon: "◇", description: "Generic", recommended: { width: 4, height: 4 } }));
  const actions = [{ profile_id: "default", button_id: "gear", label: "Landing Gear", page: "Flight", type: "hotkey", disabled: false },
    { profile_id: "default", button_id: "macro", label: "Open Map", page: "Flight", type: "macro", disabled: false },
    { profile_id: "default", button_id: "obs", label: "REC", page: "Camera", type: "obs", disabled: false },
    { profile_id: "default", button_id: "disabled", label: "Disabled", page: "Combat", disabled: true, error: "Deshabilitado" }];
  function empty() { return { profileId: "default", profile: { id: "default", screens: [], initialScreenId: null }, revision: "base", documentRevision: 0, types: clone(types), actions: clone(actions), records: [] }; }
  function seeded() {
    let counter = 0; const result = empty(), d = draftModule.createDesignerDraft(result, { makeId: (p) => `${p}-${++counter}` });
    const sid = d.createScreen("Bridge");
    const aid = d.addWidget(sid, "action-group"); d.widget(sid, aid).config.actions = actions.slice(0, 3).map(({ profile_id, button_id }) => ({ profile_id, button_id }));
    const cid = d.addWidget(sid, "operations-checklist"), mid = d.addWidget(sid, "manual-data-display");
    result.profile = d.payload().profile; result.records = [{ id: "progress", screenId: sid, widgetId: cid, source: "manual", value: { [d.widget(sid, cid).config.steps[0].id]: true } }];
    return { result, sid, aid, cid, mid };
  }
  function getDraft() { const f = seeded(); return { ...f, d: draftModule.createDesignerDraft(f.result) }; }
  function node(tag = "div") {
    const listeners = new Map(), attrs = new Map();
    return { tag, children: [], dataset: {}, style: {}, value: "", textContent: "", hidden: false, disabled: false, clientWidth: 900,
      addEventListener(e, f) { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e).add(f); },
      removeEventListener(e, f) { listeners.get(e)?.delete(f); }, listeners,
      setAttribute(k, v) { attrs.set(k, v); }, getAttribute(k) { return attrs.get(k); },
      append(...nodes) { this.children.push(...nodes); }, replaceChildren(...nodes) { this.children = nodes; },
      querySelector(selector) { const match = /\[data-role="([^"]+)"\]/.exec(selector); return descendants(this).find((n) => n.dataset.role === match?.[1]); },
      setPointerCapture() {},
      async emit(event, extra = {}) { for (const f of [...(listeners.get(event) || [])]) await f({ preventDefault() {}, ...extra }); },
    };
  }
  function descendants(root) { return [root, ...root.children.flatMap(descendants)]; }
  function text(root) { return descendants(root).map((n) => n.textContent).join("\n"); }
  function control(root, label) { const n = descendants(root).find((n) => n.tag === "button" && n.textContent === label); assert(n, `missing control ${label}`); return n; }
  function input(root, label) { const n = descendants(root).find((n) => n.getAttribute("aria-label") === label); assert(n, `missing input ${label}`); return n; }
  function fixture({ validate, save, confirm = () => true } = {}) {
    const f = seeded(), root = node(), calls = [], allNodes = [];
    let saved = clone(f.result);
    const client = { load: async (id) => { calls.push({ kind: "load", id }); return clone(saved); },
      validate: validate || (async (id, body, revision) => { calls.push({ kind: "validate", id, body: clone(body), revision }); return { effects: [], warnings: [] }; }),
      save: save || (async (id, body, revision) => { calls.push({ kind: "save", id, body: clone(body), revision }); saved = { ...saved, profile: clone(body.profile), revision: "next", documentRevision: 1, local_backup: "safe.json" }; return clone(saved); }),
    };
    const engine = designer.createMfdDesigner({ root, document: { createElement(tag) { const n = node(tag); allNodes.push(n); return n; } }, client, getProfiles: () => [{ id: "default", name: "Default" }], confirm });
    return { ...f, root, calls, engine, allNodes, setCurrent: (value) => { saved = value; }, open: () => engine.open("default") };
  }
  await test("screens create rename initial and delete are local", () => {
    const snap = empty(), d = draftModule.createDesignerDraft(snap), a = d.createScreen("A"), b = d.createScreen("B");
    d.renameScreen(a, "Alpha", "Manual"); d.setInitial(b); d.deleteScreen(b);
    assert(d.screen(a).name === "Alpha" && d.profile.initialScreenId === a && d.dirty); equal(snap.profile.screens, []);
  });
  await test("screen duplicate remaps widget IDs in all five variants without records", () => {
    const { d, sid, result } = getDraft(), copyId = d.duplicateScreen(sid), copy = d.screen(copyId), original = d.screen(sid);
    assert(copy.id !== sid); assert(copy.widgets.every((w) => !original.widgets.some((o) => o.id === w.id)));
    for (const variant of draftModule.designerVariants) equal(copy.layouts[variant].items.map((p) => p.widgetId), copy.widgets.map((w) => w.id));
    equal(d.records(copyId), []); assert(result.records.length === 1);
  });
  await test("screen reorder retains IDs and explicit initial selection", () => {
    const { d, sid } = getDraft(), other = d.createScreen("Second"); d.reorderScreen(other, -1); d.setInitial(sid);
    equal(d.profile.screens.map((s) => s.id), [other, sid]); assert(d.profile.initialScreenId === sid);
  });
  await test("adding a screen does not replace the existing implicit initial screen", () => {
    const f = seeded(); f.result.profile.initialScreenId = null; const d = draftModule.createDesignerDraft(f.result); d.createScreen("New");
    assert(d.profile.initialScreenId === null && d.profile.screens[0].id === f.sid);
  });
  await test("discard restores entire base profile without transport", () => {
    const { d, result } = getDraft(); d.createScreen(); assert(d.dirty); d.discard(); equal(d.profile, result.profile); assert(!d.dirty);
  });
  for (const {kind} of types) await test(`add ${kind} places all variants safely`, () => {
    const d = draftModule.createDesignerDraft(empty()), sid = d.createScreen(), wid = d.addWidget(sid, kind);
    for (const variant of draftModule.designerVariants) { const g = d.screen(sid).layouts[variant]; assert(g.items.length === 1 && g.items[0].widgetId === wid); }
    assert(d.widget(sid, wid).version === 1);
    if (kind.startsWith("telemetry-")) {
      const original = JSON.stringify(d.screen(sid).layouts["phone-portrait"]);
      d.geometry(sid, wid, "desktop", { x: 1, y: 1, width: 5, height: 6 });
      equal(JSON.stringify(d.screen(sid).layouts["phone-portrait"]), original);
      const copy = d.duplicateWidget(sid, wid);
      assert(copy !== wid && !d.errors().length); d.deleteWidget(sid, copy);
      const data = d.payload(); let sample;
      previewModule.createLocalPreview(d, sid).subscribeTelemetry(kind, value => { sample = value; });
      assert(sample.source === "PREVIEW" && Object.keys(sample.data).length > 0);
      equal(d.payload(), data);
    }
  });
  await test("arbitrary code type cannot enter the draft", () => rejects(() => getDraft().d.addWidget(getDraft().sid, "external-script"), "registrado"));
  await test("widget duplicate new ID without manual values/progress", () => {
    const { d, sid, cid } = getDraft(), copy = d.duplicateWidget(sid, cid);
    assert(copy !== cid); equal(d.widget(sid, copy).config.steps, d.widget(sid, cid).config.steps); equal(d.records(sid, copy), []);
  });
  await test("widget deletion removes all placements but leaves source records intact", () => {
    const { d, sid, cid, result } = getDraft(); d.deleteWidget(sid, cid);
    assert(d.screen(sid).widgets.every((w) => w.id !== cid)); assert(Object.values(d.screen(sid).layouts).every((g) => g.items.every((p) => p.widgetId !== cid)));
    assert(result.records.length === 1 && d.records(sid, cid).length === 1);
  });
  await test("widget property changes retain identity and visual whitelist values", () => {
    const { d, sid, mid } = getDraft(); d.updateWidget(sid, mid, { label: "Cargo", description: "User", unit: "SCU", precision: 1, minimum: 0, maximum: 100 }, { accent: "amber", presentation: "large" });
    assert(d.widget(sid, mid).id === mid && d.widget(sid, mid).config.unit === "SCU"); equal(d.widget(sid, mid).visual, { accent: "amber", presentation: "large" });
  });
  await test("checklist text reorder addition and deletion retain stable IDs", () => {
    const { d, sid, cid } = getDraft(), old = d.widget(sid, cid).config.steps[0].id, next = d.addStep(sid, cid);
    d.widget(sid, cid).config.steps[0].label = "Updated"; d.reorderStep(sid, cid, next, -1);
    equal(d.widget(sid, cid).config.steps.map((s) => s.id), [next, old]); d.deleteStep(sid, cid, next); assert(d.widget(sid, cid).config.steps[0].id === old);
  });
  await test("changing code type retains ID without moving layouts or converting data", () => {
    const { d, sid, mid, result } = getDraft(), before = clone(d.screen(sid).layouts), records = clone(result.records);
    d.changeKind(sid, mid, "operations-checklist"); assert(d.widget(sid, mid).id === mid && d.widget(sid, mid).config.steps.length === 1);
    equal(d.screen(sid).layouts, before); equal(result.records, records);
  });
  for (const variant of draftModule.designerVariants) await test(`geometry edit isolated to ${variant}`, () => {
    const { d, sid, mid } = getDraft(), before = clone(d.screen(sid).layouts), p = before[variant].items.find((p) => p.widgetId === mid);
    d.grid(sid, variant, before[variant].columns, before[variant].rows + 2);
    d.geometry(sid, mid, variant, { x: p.x, y: p.y + 1, width: p.width, height: p.height });
    for (const other of draftModule.designerVariants.filter((v) => v !== variant)) equal(d.screen(sid).layouts[other], before[other]);
  });
  for (const fault of ["overlap", "minimum", "out-of-bounds", "fractional"]) await test(`invalid geometry ${fault} leaves draft byte-equivalent`, async () => {
    const { d, sid, aid, cid } = getDraft(), before = d.payload();
    const p = d.screen(sid).layouts.desktop.items.find((p) => p.widgetId === aid), other = d.screen(sid).layouts.desktop.items.find((p) => p.widgetId === cid);
    const values = { x: p.x, y: p.y, width: p.width, height: p.height };
    if (fault === "overlap") values.x = other.x; else if (fault === "minimum") values.width = 2; else if (fault === "out-of-bounds") values.y = 120; else values.x = .5;
    await rejects(() => d.geometry(sid, aid, "desktop", values), "rechazada"); equal(d.payload(), before);
  });
  await test("safe repair restores missing layout and placement only in selected variant", () => {
    const { d, sid } = getDraft(), before = clone(d.screen(sid).layouts); delete d.screen(sid).layouts.desktop;
    assert(d.errors().some((e) => e.includes("desktop"))); d.repair(sid, "desktop"); assert(!d.errors().length);
    for (const v of draftModule.designerVariants.filter((v) => v !== "desktop")) equal(d.screen(sid).layouts[v], before[v]);
  });
  await test("grid shrinking cannot silently crush widgets", async () => {
    const { d, sid } = getDraft(), before = d.payload(); await rejects(() => d.grid(sid, "desktop", 2, 2), "inválidos"); equal(d.payload(), before);
  });
  await test("bad config is reported and can be removed without breaking editor", () => {
    const { d, sid, aid } = getDraft(); d.widget(sid, aid).config = [];
    assert(d.errors().some((e) => e.includes("configuración inválida"))); d.deleteWidget(sid, aid); assert(!d.errors().length);
  });
  await test("empty action group cannot save until references selected", () => {
    const d = draftModule.createDesignerDraft(empty()), sid = d.createScreen(); d.addWidget(sid, "action-group"); assert(d.errors().some((e) => e.includes("acción DECK")));
  });
  await test("draft payload holds captured global and document revisions", () => {
    const { d } = getDraft(); assert(d.revision === "base"); equal(d.payload().confirmations, []); assert(d.payload().documentRevision === 0);
  });
  await test("preview hotkey macro OBS are locally simulated with no client", async () => {
    const { d, sid } = getDraft(), local = previewModule.createLocalPreview(d, sid), context = local.executionContext();
    assert(context.editing && context.preview && context.testMode);
    for (const ref of actions.slice(0, 3)) assert((await local.execute({ profileId: ref.profile_id, buttonId: ref.button_id }, { testMode: false })).test_mode);
  });
  await test("preview checklist and numeric writes are transient simulated data", async () => {
    const { d, sid, cid, mid } = getDraft(), before = d.payload(), local = previewModule.createLocalPreview(d, sid);
    for (const [wid, value] of [[cid, { example: true }], [mid, 42]]) {
      const scope = { profileId: "default", screenId: sid, widgetId: wid }; const result = await local.writeData(scope, { value });
      assert(result.datum.source === "simulated" && result.revision === "local-preview"); equal((await local.readData(scope)).datum.value, value);
    }
    equal(d.payload(), before); assert(d.records(sid).length === 1);
    equal((await previewModule.createLocalPreview(d, sid).readData({ profileId: "default", screenId: sid, widgetId: mid })).datum, null);
  });
  await test("preview rejects foreign scope instead of borrowing another ship", async () => {
    const { d, sid, mid } = getDraft(); await rejects(() => previewModule.createLocalPreview(d, sid).readData({ profileId: "vulture", screenId: sid, widgetId: mid }), "ámbito");
  });
  await test("designer transport uses captured revisions for validate and save", async () => {
    const calls = [], c = designerClient.createDesignerClient({ requestJson: async (...a) => { calls.push(a); return {}; } });
    await c.load("cutlass/black"); await c.validate("default", { profile: {} }, '"captured"'); await c.save("default", {}, '"captured"');
    assert(calls[0][0].endsWith("cutlass%2Fblack")); equal(calls.slice(1).map((a) => [a[1].method, a[1].headers["If-Match"]]), [["POST", '"captured"'], ["PUT", '"captured"']]);
    await rejects(() => c.save("default", {}, null), "revisión"); equal(calls.length, 3);
  });
  await test("designer opens once and 100 resumes never duplicate listeners or loads", async () => {
    const f = fixture(); await f.open(); const initialNodes = descendants(f.root).length;
    for (let i = 0; i < 100; i++) { f.engine.suspend(); f.engine.resume(); }
    equal(f.calls.map((c) => c.kind), ["load"]); equal(descendants(f.root).length, initialNodes);
    const retained = new Set(descendants(f.root)); assert(f.allNodes.filter((n) => !retained.has(n)).every((n) => [...n.listeners.values()].every((set) => !set.size)));
  });
  await test("editor widget selection properties and touch resizing are inert", async () => {
    const f = fixture(); await f.open(); f.engine.selectWidget(f.mid);
    const label = input(f.root, "Nombre del widget"); label.value = "Updated"; await label.emit("input"); assert(f.engine.draft.widget(f.sid, f.mid).config.label === "Updated");
    await control(f.root, "ALTO +").emit("click"); assert(f.engine.draft.dirty); equal(f.calls.map((c) => c.kind), ["load"]);
  });
  await test("mouse movement snaps and rejects collision without mutating positions", async () => {
    const f = fixture(); await f.open(); const move = control(f.root, "↔ MOVER"), before = f.engine.draft.payload();
    await move.emit("pointerdown", { pointerType: "mouse", button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    await move.emit("pointermove", { pointerId: 1, clientX: 300, clientY: 0 }); await move.emit("pointerup", { pointerId: 1 });
    equal(f.engine.draft.payload(), before); assert(text(f.root).includes("rechazada"));
  });
  await test("touch dragging does not capture or mutate grid and scrolling remains possible", async () => {
    const f = fixture(); await f.open(); const move = control(f.root, "↔ MOVER"), before = f.engine.draft.payload();
    await move.emit("pointerdown", { pointerType: "touch", button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    await move.emit("pointermove", { pointerId: 1, clientX: 800, clientY: 300 }); await move.emit("pointerup", { pointerId: 1 }); equal(f.engine.draft.payload(), before);
  });
  await test("valid mouse move and resize commit only after release and select their widget", async () => {
    const f = fixture(); await f.open(); const move = control(f.root, "↔ MOVER");
    await move.emit("pointerdown", { pointerType: "mouse", button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    await move.emit("pointermove", { pointerId: 1, clientX: 0, clientY: 76 });
    assert(f.engine.draft.screen(f.sid).layouts.desktop.items.find((p) => p.widgetId === f.aid).y === 0);
    await move.emit("pointerup", { pointerId: 1 });
    const size = control(f.root, "↘ TAMAÑO"); await size.emit("pointerdown", { pointerType: "mouse", button: 0, pointerId: 2, clientX: 0, clientY: 0 });
    await size.emit("pointermove", { pointerId: 2, clientX: 0, clientY: 76 }); await size.emit("pointerup", { pointerId: 2 });
    const p = f.engine.draft.screen(f.sid).layouts.desktop.items.find((p) => p.widgetId === f.aid);
    assert(p.y === 1 && p.height === 5); assert(input(f.root, "Tipo del widget").value === "action-group"); equal(f.calls.map((c) => c.kind), ["load"]);
  });
  await test("three-column minimum on phone canvas is physically legible without false fallback", async () => {
    const f = fixture(); await f.open(); const p = f.engine.draft.screen(f.sid).layouts["phone-portrait"].items.find((p) => p.widgetId === f.mid);
    f.engine.draft.geometry(f.sid, f.mid, "phone-portrait", { x: p.x, y: p.y, width: 3, height: p.height }); f.engine.selectVariant("phone-portrait");
    const canvas = descendants(f.root).find((n) => n.className === "mfd-design-canvas"); assert(canvas.dataset.fallback === "false");
  });
  await test("cancelled pointer gesture leaves positions untouched", async () => {
    const f = fixture(); await f.open(); const move = control(f.root, "↔ MOVER"), before = f.engine.draft.payload();
    await move.emit("pointerdown", { pointerType: "mouse", button: 0, pointerId: 2, clientX: 0, clientY: 0 }); await move.emit("pointermove", { pointerId: 2, clientX: 0, clientY: 300 }); await move.emit("pointercancel", {}); await move.emit("pointerup", { pointerId: 2 }); equal(f.engine.draft.payload(), before);
  });
  await test("preview widget clicks do not reach injected design transport", async () => {
    const f = fixture(); await f.open(); f.engine.togglePreview(); await Promise.resolve();
    for (const label of ["Landing Gear", "Open Map", "REC"]) await control(f.root, label).emit("click");
    assert(text(f.root).includes("SIMULADO")); equal(f.calls.map((c) => c.kind), ["load"]);
    f.engine.suspend(); assert(f.root.hidden);
  });
  await test("save validates then performs exactly one coherent profile transaction", async () => {
    const f = fixture(); await f.open(); f.engine.draft.renameScreen(f.sid, "Updated"); await f.engine.save();
    equal(f.calls.map((c) => c.kind), ["load", "validate", "save"]); assert(f.calls[2].revision === "base"); assert(!f.engine.draft.dirty && f.engine.draft.revision === "next");
  });
  await test("save conflict retains draft and captured revision without retry", async () => {
    const f = fixture({ save: async () => { throw Error("412 La configuración cambió"); } }); await f.open(); f.engine.draft.renameScreen(f.sid, "Local"); await f.engine.save();
    assert(f.engine.draft.screen(f.sid).name === "Local" && f.engine.draft.dirty && f.engine.draft.revision === "base"); assert(text(f.root).includes("borrador se conserva"));
    const current = clone(f.result); current.profile.screens[0].name = "Tablet"; current.revision = "tablet"; f.setCurrent(current); await f.engine.review();
    assert(f.engine.draft.screen(f.sid).name === "Local" && f.engine.draft.revision === "base" && text(f.root).includes("Tablet"));
    await f.engine.reload(); assert(f.engine.draft.screen(f.sid).name === "Tablet" && !f.engine.draft.dirty && f.engine.draft.revision === "tablet");
  });
  await test("unconfirmed destructive save keeps local draft without persistence", async () => {
    let writes = 0; const f = fixture({ validate: async () => ({ effects: [{ key: "data", reason: "Widget eliminado", screenId: "s", widgetId: "w" }], warnings: [] }), save: async () => { writes++; }, confirm: () => false });
    await f.open(); f.engine.draft.deleteWidget(f.sid, f.cid); await f.engine.save(); assert(f.engine.draft.dirty && writes === 0 && text(f.root).includes("cancelado"));
  });
  await test("confirmed effects are forwarded with same captured revision", async () => {
    let sent; const f = fixture({ validate: async () => ({ effects: [{ key: "exact", reason: "Removed" }], warnings: [] }), save: async (id, body, revision) => { sent = { body, revision }; return { ...f.result, profile: body.profile, revision: "next", local_backup: "safe" }; } });
    await f.open(); await f.engine.save(); equal(sent.body.confirmations, ["exact"]); assert(sent.revision === "base");
  });
  await test("pending save locks editor mutations and duplicate save", async () => {
    let release, writes = 0; const f = fixture({ validate: async () => new Promise((r) => { release = r; }), save: async (id, body) => { writes++; return { ...f.result, profile: body.profile, revision: "next" }; } });
    await f.open(); const pending = f.engine.save(), before = f.engine.draft.payload(); await f.engine.save();
    await control(f.root, "+ PANTALLA").emit("click"); f.engine.selectVariant("phone-portrait"); equal(f.engine.draft.payload(), before);
    release({ effects: [], warnings: [] }); await pending; equal(writes, 1);
  });
  await test("close releases preview and allows runtime without discarding local draft", async () => {
    const f = fixture(); await f.open(); f.engine.draft.renameScreen(f.sid, "Local"); f.engine.togglePreview(); await Promise.resolve(); f.engine.close();
    assert(!f.engine.editing && f.root.hidden && f.engine.draft.dirty); await f.open(); assert(f.engine.editing && f.engine.draft.screen(f.sid).name === "Local");
    equal(f.calls.map((c) => c.kind), ["load"]);
  });
  await test("widget deletion is explicitly confirmed before draft mutation", async () => {
    const f = fixture({ confirm: () => false }); await f.open(); f.engine.selectWidget(f.cid); const before = f.engine.draft.payload();
    await control(f.root, "ELIMINAR WIDGET").emit("click"); equal(f.engine.draft.payload(), before);
  });
  await test("type conversion can be cancelled without editing definitions or data", async () => {
    const f = fixture({ confirm: () => false }); await f.open(); f.engine.selectWidget(f.mid); const before = f.engine.draft.payload();
    const select = input(f.root, "Tipo del widget"); select.value = "operations-checklist"; await select.emit("change"); equal(f.engine.draft.payload(), before);
  });
  await test("profile screen navigation ignores editor transport and actions", async () => {
    const root = node(), profiles = node(), screens = node(), heading = node(), name = node(), runtime = node(), open = node();
    let mounts = 0, unmounts = 0, editorActive = false, resumed = 0;
    const nav = navigation.createNavigation();
    const view = mfd.createMfdView({ root, profileSelect: profiles, screenSelect: screens, heading, profileName: name, navigation: nav,
      getProfiles: () => [{ id: "default", name: "Default" }], getDefaultProfile: () => "default", document: { createElement: node }, onError: (e) => { throw e; },
      loadScreens: async () => ({ profileId: "default", screens: [{ id: "overview", name: "First" }, { id: "initial", name: "Initial" }], initialScreenId: "initial" }),
      widgetHost: { mount() { mounts++; }, unmount() { unmounts++; }, renderLayout() {} }, runtimeRoot: runtime, designOpen: open,
      designer: { get editing() { return editorActive; }, open() { editorActive = true; }, resume() { resumed++; }, suspend() {} } });
    await view.mount(); assert(screens.value === "initial"); await open.emit("click"); assert(runtime.hidden); const before = mounts;
    for (let i = 0; i < 20; i++) { view.unmount(); await view.mount(); } assert(mounts === before && resumed === 20 && unmounts > 0);
    editorActive = false; await view.resumeRuntime(); assert(!runtime.hidden && mounts === before + 1);
  });
  return { passed: cases.length, cases };
}
