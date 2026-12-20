// Inert DOM, API and data doubles. Never app.js, real keyboard or OBS.
export async function runShipContracts({ templateClient, templatePicker, designer, draftModule, registry, manual, previewModule, mfd, navigation }) {
  const cases = [], clone = (v) => JSON.parse(JSON.stringify(v));
  function assert(v, message = "assertion failed") { if (!v) throw Error(message); }
  function equal(a, b) { assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`); }
  async function test(name, fn) { try { await fn(); cases.push(name); } catch (error) { throw Error(`${name}: ${error.message}`); } }
  async function rejects(fn, part = "") { try { await fn(); } catch (e) { assert(e.message.includes(part), e.message); return; } throw Error("expected rejection"); }
  function node(tag = "div") {
    const listeners = new Map(), attrs = new Map();
    const element = { tag, children: [], dataset: {}, style: {}, value: "", textContent: "", hidden: false, checked: false, disabled: false, clientWidth: 1280,
      addEventListener(e, f) { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e).add(f); }, removeEventListener(e, f) { listeners.get(e)?.delete(f); }, listeners,
      setAttribute(k, v) { attrs.set(k, v); }, getAttribute(k) { return attrs.get(k); },
      append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
      querySelector(selector) { const key = /\[data-role="([^"]+)"\]/.exec(selector)?.[1]; return all(this).find((n) => key && n.dataset.role === key); },
      async emit(e) { for (const f of [...(listeners.get(e) || [])]) await f({ preventDefault() {} }); },
    };
    if (tag === "textarea") Object.defineProperty(element, "type", { get: () => "textarea" });
    return element;
  }
  function all(root) { return [root, ...root.children.flatMap(all)]; }
  function text(root) { return all(root).map((n) => n.textContent).join("\n"); }
  function button(root, label) { const n = all(root).find((n) => n.tag === "button" && n.textContent === label); assert(n, `missing button ${label}`); return n; }
  function field(root, label) { const n = all(root).find((n) => n.getAttribute("aria-label") === label); assert(n, `missing field ${label}`); return n; }
  async function settle() { for (let i = 0; i < 8; i++) await Promise.resolve(); }
  const types = registry.createWidgetRegistry().catalogue().map((t) => ({ ...t, name: t.kind, recommended: { width: 4, height: 4 } }));
  const actions = [{ profile_id: "default", button_id: "gear", label: "Gear", page: "Flight", disabled: false },
    { profile_id: "default", button_id: "macro", label: "Map macro", page: "Flight", disabled: false },
    { profile_id: "default", button_id: "obs", label: "REC", page: "OBS", disabled: false },
    { profile_id: "default", button_id: "bad", label: "Disabled", page: "Combat", disabled: true, error: "Deshabilitado" }];
  function fixture(id = "default") {
    const w = [{ id: "controls", kind: "action-group", version: 1, config: { title: "Controls", actions: actions.slice(0, 3).map((a) => ({ profile_id: id, button_id: a.button_id })) } },
      { id: "checks", kind: "operations-checklist", version: 1, config: { title: "Check", steps: [{ id: "crew", label: "Confirm crew" }] } },
      { id: "notes", kind: "manual-data-display", version: 2, config: { label: "Observaciones", description: "Manual", unit: "", minimum: null, maximum: null, precision: 2, valueType: "text", maxLength: 1000 } }];
    const layouts = Object.fromEntries(draftModule.designerVariants.map((v) => [v, { columns: 4, rows: 20, items: w.map((widget, i) => ({ widgetId: widget.id, x: 0, y: i * 6, width: 4, height: 6 })) }]));
    const screens = ["bridge", "salvage", "cargo"].map((sid) => ({ id: sid, name: sid, description: "Manual", widgets: clone(w), layouts: clone(layouts), visual: { accent: "theme", grid: true, density: "comfortable" } }));
    return { profileId: id, profile: { id, screens, initialScreenId: "bridge" }, actions: actions.map((a) => ({ ...a, profile_id: id })), types: clone(types), records: [], revision: "base", documentRevision: 1 };
  }
  const catalogue = { revision: "base", templates: [
    { id: "reclaimer", version: 1, name: "Reclaimer // Ship Operations" },
    { id: "reclaimer-cockpit", version: 1, name: "Reclaimer // Cabina", controlsScreen: "Salvage" }], canCreateReclaimer: true,
    profiles: [{ id: "default", name: "Default", actions }, { id: "vulture", name: "Vulture", actions: actions.map((a) => ({ ...a, profile_id: "vulture" })) }] };
  function setup({ confirm = () => true, failInstall = false, createAllowed = true, hold } = {}) {
    const calls = [], root = node(), document = { createElement: node }; let installed = null, back = 0;
    const client = { load: async () => { calls.push(["load"]); return { ...clone(catalogue), canCreateReclaimer: createAllowed }; },
      preview: async (body, revision, templateId) => { calls.push(["preview", clone(body), revision, templateId]); return { revision, templateId, preview: fixture(body.targetProfileId), screenIds: ["bridge", "salvage", "cargo"], warning: "Append only" }; },
      install: async (body, revision, templateId) => { calls.push(["install", clone(body), revision, templateId]); if (hold) return hold(); if (failInstall) throw Error("conflicto de revisión"); return { templateId, profileId: body.targetProfileId, design: fixture(body.targetProfileId), screenIds: ["bridge", "salvage", "cargo"], local_backup: "safe.json" }; } };
    const picker = templatePicker.createTemplatePicker({ root, document, client, confirm, onBack: () => { back++; picker.close(); }, onInstalled: (r) => { installed = r; picker.close(); } });
    return { picker, root, document, client, calls, get installed() { return installed; }, get back() { return back; } };
  }
  await test("template factory is inert until explicit open", () => { const f = setup(); equal(f.calls, []); });
  await test("template transport carries captured revisions and no commands", async () => {
    const calls = [], c = templateClient.createTemplateClient({ requestJson: async (...a) => { calls.push(a); return {}; } });
    await c.load(); await c.preview({ confirmed: false }, "base"); await c.install({ confirmed: true }, "base");
    equal(calls.map(([u, o]) => [u, o?.method]), [["/api/mfd/templates", undefined], ["/api/mfd/templates/reclaimer/preview", "POST"], ["/api/mfd/templates/reclaimer", "PUT"]]);
    assert(calls.slice(1).every(([, o]) => o.revision === "base" && o.headers["If-Match"] === "base"));
  });
  await test("missing template revision never dispatches", async () => {
    let calls = 0; const c = templateClient.createTemplateClient({ requestJson: () => calls++ });
    await rejects(() => c.preview({}, null), "revisión"); await rejects(() => c.install({}, ""), "revisión"); assert(calls === 0);
  });
  async function selectTemplate(f, id = "reclaimer-cockpit") {
    const select = field(f.root, "Plantilla de nave"); select.value = id; await select.emit("change");
  }
  await test("cockpit transport never accepts a path as a template id", async () => {
    const calls = [], c = templateClient.createTemplateClient({ requestJson: (url, options) => calls.push([url, options.method, options.revision]) });
    await c.preview({}, "base", "reclaimer-cockpit"); await c.install({}, "base", "reclaimer-cockpit");
    await rejects(() => c.install({}, "base", "../profiles"), "inválido");
    equal(calls, [["/api/mfd/templates/reclaimer-cockpit/preview", "POST", "base"], ["/api/mfd/templates/reclaimer-cockpit", "PUT", "base"]]);
  });
  await test("cockpit resets clone choice, preselection and old preview", async () => {
    const f = setup(); await f.picker.open("vulture");
    const target = field(f.root, "Perfil destino de plantilla"); target.value = "new"; await target.emit("change");
    await f.picker.preview(); await selectTemplate(f); await f.picker.install();
    assert(button(f.root, "INCORPORAR PLANTILLA").disabled && f.calls.length === 2);
    assert(!field(f.root, "Perfil destino de plantilla").children.some(n => n.value === "new"));
    assert(!all(f.root).some(n => n.checked) && text(f.root).includes("Salvage"));
    await f.picker.preview();
    equal(f.calls[2][1], { targetProfileId: "vulture", sourceProfileId: "vulture", createProfile: false, templateVersion: 1, actionIds: [], confirmed: false });
    await selectTemplate(f, "reclaimer"); await f.picker.install();
    assert(f.calls.length === 3 && field(f.root, "Control Gear").checked);
  });
  await test("cockpit installs only previewed controls on the previewed route", async () => {
    let warning = ""; const f = setup({ confirm: w => { warning = w; return true; } });
    await f.picker.open("default"); await selectTemplate(f); await f.picker.preview();
    const option = field(f.root, "Control Gear"); option.checked = true; await option.emit("change"); await f.picker.install();
    assert(f.calls.length === 2); await f.picker.preview(); await f.picker.install();
    equal(f.calls[3].slice(2), ["base", "reclaimer-cockpit"]);
    equal(f.calls[3][1], { ...f.calls[2][1], confirmed: true }); equal(f.calls[3][1].actionIds, ["gear"]);
    assert(warning.includes("Default") && warning.includes("Controles vinculados: 1") && f.installed);
  });
  await test("wrong template preview invalidates a previous valid preview", async () => {
    const f = setup(); await f.picker.open("default"); await selectTemplate(f); await f.picker.preview();
    const preview = f.client.preview; f.client.preview = (payload, revision) => preview(payload, revision, "reclaimer");
    await rejects(() => f.picker.preview(), "ámbito"); await f.picker.install();
    assert(!f.installed && button(f.root, "INCORPORAR PLANTILLA").disabled);
  });
  await test("text version 2 is explicit and numeric version 1 unchanged", async () => {
    const r = registry.createWidgetRegistry(), w = fixture().profile.screens[0].widgets[2];
    assert(r.resolve({ ...w, valid: true })); await rejects(() => r.resolve({ ...w, version: 1, valid: true }), "numérica");
    await rejects(() => r.resolve({ ...w, version: 99, valid: true }), "versión"); equal(manual.parseManualValue("12,5", { precision: 2, minimum: 0 }), 12.5);
  });
  await test("manual text remains literal and preserves newlines", () => { const c = fixture().profile.screens[0].widgets[2].config; equal(manual.parseManualValue("<script>alert(1)</script>\nRMC", c), "<script>alert(1)</script>\nRMC"); });
  for (const value of ["x".repeat(1001), "\x00", true, 3]) await test(`invalid text rejected (${typeof value}/${String(value).length})`, async () => { await rejects(() => manual.parseManualValue(value, fixture().profile.screens[0].widgets[2].config), "Texto"); });
  await test("text widgets reject numeric units instead of misleading SCU", async () => { const w = fixture().profile.screens[0].widgets[2]; w.config.unit = "SCU"; await rejects(() => registry.createWidgetRegistry().resolve({ ...w, valid: true }), "unidades"); });
  await test("manual format change keeps IDs layouts and records without conversion", () => {
    const s = fixture(), d = draftModule.createDesignerDraft(s), before = clone(d.profile.screens[0].layouts);
    d.manualFormat("bridge", "notes", "number"); equal(d.profile.screens[0].layouts, before); equal(d.records("bridge", "notes"), []);
    assert(d.widget("bridge", "notes").id === "notes" && d.widget("bridge", "notes").version === 2);
  });
  await test("version 1 upgrades only after explicit manual format selection", () => {
    const s = fixture(), w = s.profile.screens[0].widgets[2]; w.version = 1; delete w.config.valueType; delete w.config.maxLength;
    const d = draftModule.createDesignerDraft(s); assert(d.widget("bridge", "notes").version === 1); d.manualFormat("bridge", "notes", "text"); assert(d.widget("bridge", "notes").version === 2 && !d.errors().length);
  });
  await test("open and cancel are reads only with no incorporation", async () => { const f = setup(); await f.picker.open("default"); await button(f.root, "VOLVER AL DISEÑADOR").emit("click"); equal(f.calls, [["load"]]); assert(f.back === 1 && f.root.hidden); });
  await test("three screen preview uses existing host without execution transport", async () => {
    const f = setup(); await f.picker.open("default"); await f.picker.preview(); await settle();
    await button(f.root, "Gear").emit("click"); await button(f.root, "Map macro").emit("click"); await button(f.root, "REC").emit("click");
    assert(text(f.root).includes("SIMULADO // obs")); equal(f.calls.map((c) => c[0]), ["load", "preview"]);
  });
  await test("preview observations write only transient simulated data", async () => {
    const f = setup(); await f.picker.open("default"); await f.picker.preview(); await settle();
    const input = field(f.root, "Observaciones"); input.value = "Registro de prueba"; await input.emit("input");
    const article = all(f.root).find((n) => n.tag === "article" && all(n).includes(input)); await button(article, "GUARDAR").emit("click");
    assert(text(article).includes("SIMULADO")); equal(f.calls.map((c) => c[0]), ["load", "preview"]);
  });
  await test("screen and variant navigation are local and do not install", async () => {
    const f = setup(); await f.picker.open("default"); await f.picker.preview();
    for (const v of draftModule.designerVariants) { const n = field(f.root, "Variante de plantilla"); n.value = v; await n.emit("change"); }
    const n = field(f.root, "Pantalla de plantilla"); n.value = "cargo"; await n.emit("change"); equal(f.calls.map((c) => c[0]), ["load", "preview"]);
  });
  await test("unconfirmed installation makes no write", async () => { const f = setup({ confirm: () => false }); await f.picker.open("default"); await f.picker.preview(); await f.picker.install(); equal(f.calls.map((c) => c[0]), ["load", "preview"]); });
  await test("confirmed installation sends exactly the previewed payload and revision", async () => {
    const f = setup(); await f.picker.open("default"); await f.picker.preview(); await f.picker.install();
    equal(f.calls[2][1], { ...f.calls[1][1], confirmed: true }); equal(f.calls[2][2], "base"); assert(f.installed.local_backup === "safe.json" && f.root.hidden);
  });
  await test("selecting another destination invalidates old preview", async () => {
    const f = setup(); await f.picker.open("default"); await f.picker.preview(); const n = field(f.root, "Perfil destino de plantilla"); n.value = "vulture"; await n.emit("change"); await f.picker.install(); assert(f.calls.length === 2);
    await f.picker.preview(); equal(f.calls[2][1].sourceProfileId, "vulture");
  });
  await test("new Reclaimer explicitly copies selected source and never defaults foreign refs", async () => {
    const f = setup(); await f.picker.open("default"); const n = field(f.root, "Perfil destino de plantilla"); n.value = "new"; await n.emit("change");
    const source = field(f.root, "Copiar controles desde"); source.value = "vulture"; await source.emit("change"); await f.picker.preview();
    assert(f.calls[1][1].createProfile && f.calls[1][1].targetProfileId === "reclaimer" && f.calls[1][1].sourceProfileId === "vulture");
  });
  await test("existing Reclaimer hides creation option", async () => { const f = setup({ createAllowed: false }); await f.picker.open("default"); assert(!field(f.root, "Perfil destino de plantilla").children.some((n) => n.value === "new")); });
  await test("stale install preserves choice and never retries or reloads implicitly", async () => {
    const f = setup({ failInstall: true }); await f.picker.open("default"); await f.picker.preview(); await button(f.root, "INCORPORAR PLANTILLA").emit("click");
    assert(text(f.root).includes("conflicto") && text(f.root).includes("No se reintenta")); equal(f.calls.map((c) => c[0]), ["load", "preview", "install"]);
  });
  await test("pending incorporation blocks duplicates and stays hidden after navigation", async () => {
    let resolve; const f = setup({ hold: () => new Promise((r) => { resolve = r; }) }); await f.picker.open("default"); await f.picker.preview(); const job = f.picker.install();
    assert(f.picker.pending); await f.picker.install(); assert(f.calls.filter((c) => c[0] === "install").length === 1); f.picker.suspend();
    resolve({ profileId: "default", design: fixture(), screenIds: ["bridge"], local_backup: "safe.json" }); await job; assert(f.root.hidden);
  });
  await test("100 template resumes release listeners and hosts without reloading", async () => {
    const f = setup(); await f.picker.open("default"); await f.picker.preview();
    for (let i = 0; i < 100; i++) { const before = all(f.root); f.picker.suspend(); assert(before.every((n) => [...n.listeners.values()].every((s) => s.size === 0))); f.picker.resume(); }
    equal(f.calls.map((c) => c[0]), ["load", "preview"]); f.picker.close();
  });
  await test("designer requires explicit discard before templates and adopts install ACK", async () => {
    const s = fixture(), root = node(), document = { createElement: node }; let allow = false, opens = 0, closed = 0;
    const templates = { open() { opens++; }, resume() {}, suspend() {}, close() { closed++; } };
    const d = designer.createMfdDesigner({ root, document, client: { load: async () => s }, getProfiles: () => catalogue.profiles, confirm: () => allow, templates });
    await d.open("default"); d.draft.renameScreen("bridge", "Edited"); await button(root, "SHIP TEMPLATES").emit("click"); assert(opens === 0 && d.draft.dirty);
    allow = true; await button(root, "SHIP TEMPLATES").emit("click"); assert(opens === 1 && !d.draft.dirty);
    d.returnFromTemplates({ design: fixture("reclaimer"), screenIds: ["bridge"], local_backup: "safe.json" }); assert(closed === 1 && d.draft.profile.id === "reclaimer" && text(root).includes("INCORPORADA"));
  });
  await test("closing designer refreshes new profiles without adopting its navigation", async () => {
    let profiles = [{ id: "default", name: "Default" }]; const calls = [];
    const nav = navigation.createNavigation(), nodes = Object.fromEntries(["root", "profileSelect", "screenSelect", "heading", "profileName"].map(k => [k, node()]));
    const view = mfd.createMfdView({ ...nodes, navigation: nav, getProfiles: () => profiles, getDefaultProfile: () => "default", document: { createElement: node },
      loadScreens: async id => { calls.push(id); return { profileId: id, status: "ready", screens: [{ id: "original", name: "Original" }] }; } });
    await view.mount(); const before = nav.snapshot(); profiles = [...profiles, { id: "reclaimer", name: "Reclaimer" }];
    await view.resumeRuntime(); equal(nodes.profileSelect.children.map(n => n.value), ["default", "reclaimer"]);
    equal(nodes.profileSelect.value, "default"); equal(nav.snapshot(), before); equal(calls, ["default", "default"]);
    view.unmount(); await view.resumeRuntime(); equal(calls, ["default", "default"]);
  });
  return { passed: cases.length, cases };
}
