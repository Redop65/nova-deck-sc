// Inert MFD persistence/view contracts. All catalogues and DOM nodes are doubles.
export async function runMfdContracts({ navigation, mfd, layout }) {
  const cases = [];
  function assert(value, message = "assertion failed") { if (!value) throw Error(message); }
  function equal(a, b) { assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`); }
  async function test(name, callback) { await callback(); cases.push(name); }
  function node() {
    const listeners = {};
    return { hidden: true, textContent: "", value: "", dataset: {}, children: [], listeners,
      addEventListener(event, callback) { (listeners[event] ||= []).push(callback); },
      replaceChildren(...children) { this.children = children; },
      emit(event) { for (const callback of listeners[event] || []) callback(); } };
  }
  function storage() { const map = new Map(); return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) }; }
  function screen(id = "overview") { return { id, name: id, description: "Manual configuration, not telemetry", layouts: { "phone-portrait": { columns: 4, rows: 12, items: [] } }, visual: { accent: "amber", grid: false, density: "compact" } }; }
  function fixture(loadScreens = async (profileId) => ({ profileId, status: "ready", screens: profileId === "default" ? [screen(), screen("operations")] : [] })) {
    const nodes = Object.fromEntries(["root", "profileSelect", "screenSelect", "heading", "profileName", "layoutSelect", "layoutStatus", "status", "description", "workspace", "retry"].map((key) => [key, node()]));
    const nav = navigation.createNavigation({ deviceStorage: storage(), tabStorage: storage() });
    const errors = [], resizes = [], calls = []; let viewport = { width: 390, height: 844 };
    const view = mfd.createMfdView({ ...nodes, navigation: nav, loadScreens: (profile) => { calls.push(profile); return loadScreens(profile); },
      getProfiles: () => [{ id: "default", name: "Default" }, { id: "vulture", name: "Vulture" }], getDefaultProfile: () => "default",
      document: { createElement: node }, onError: (error) => errors.push(error), chooseLayout: layout.chooseMfdLayout,
      getViewport: () => viewport, subscribeResize: (callback) => resizes.push(callback) });
    return { ...nodes, nav, view, errors, resizes, calls, resize(size) { viewport = size; for (const callback of resizes) callback(); } };
  }
  for (const [size, expected] of [[{ width: 390, height: 844 }, "phone-portrait"], [{ width: 844, height: 390 }, "phone-landscape"],
    [{ width: 768, height: 1024 }, "tablet-portrait"], [{ width: 1024, height: 768 }, "tablet-landscape"], [{ width: 1440, height: 900 }, "desktop"]]) {
    await test(`auto selects ${expected} by available viewport`, () => equal(layout.chooseMfdLayout(size), expected));
  }
  await test("manual layout overrides automatic size without server writes", () => {
    for (const variant of layout.layoutVariants) equal(layout.chooseMfdLayout({ width: 1, height: 1 }, variant), variant);
  });
  await test("invalid viewport or preference falls back safely", () => equal(layout.chooseMfdLayout({ width: NaN, height: -20 }, "watch"), "phone-portrait"));
  await test("manual preference persists independently by device and tab", () => {
    const device = storage(), tab = storage(), first = navigation.createNavigation({ deviceStorage: device, tabStorage: tab });
    first.setMfdLayout("tablet-landscape");
    equal(navigation.createNavigation({ deviceStorage: device, tabStorage: tab }).snapshot().mfdLayout, "tablet-landscape");
    equal(navigation.createNavigation({ deviceStorage: storage() }).snapshot().mfdLayout, "auto");
    const second = navigation.createNavigation({ deviceStorage: device, tabStorage: storage() }); second.setMfdLayout("desktop");
    equal(navigation.createNavigation({ deviceStorage: device, tabStorage: tab }).snapshot().mfdLayout, "tablet-landscape");
  });
  await test("invalid manual preference does not destroy saved navigation", () => {
    const nav = navigation.createNavigation(); const before = nav.snapshot();
    try { nav.setMfdLayout("watch"); } catch { /* expected */ }
    equal(nav.snapshot(), before);
  });
  await test("API catalogue drives screens and visual metadata only", async () => {
    const f = fixture(); await f.view.mount(); equal(f.calls, ["default"]); equal(f.heading.textContent, "overview");
    equal(f.workspace.dataset, { layout: "phone-portrait", accent: "amber", grid: "false", density: "compact" });
    assert(f.layoutStatus.textContent.includes("4 × 12")); equal(f.errors.length, 0);
  });
  await test("empty profile never falls back to screens of another ship", async () => {
    const f = fixture(); f.nav.setMfd("vulture", "overview"); await f.view.mount();
    equal(f.calls, ["vulture"]); equal(f.screenSelect.children, []); assert(f.screenSelect.disabled);
    equal(f.heading.textContent, "Sin pantallas"); assert(f.status.textContent.includes("otra nave"));
  });
  await test("missing config shows safe empty state without creating data", async () => {
    const f = fixture(async (profileId) => ({ profileId, screens: [], status: "missing" })); await f.view.mount();
    assert(f.status.textContent.includes("no existe")); equal(f.errors.length, 0);
  });
  await test("damaged config or network failure stays isolated inside MFD", async () => {
    const f = fixture(async () => { throw Error("mfd.json inválido"); }); await f.view.mount();
    equal(f.heading.textContent, "MFD no disponible"); equal(f.status.dataset.state, "error");
    equal(f.errors.length, 0); assert(!f.root.hidden); f.view.unmount(); assert(f.root.hidden);
  });
  await test("retry fetches configuration but never duplicates listeners", async () => {
    let fail = true;
    const f = fixture(async (profileId) => { if (fail) throw Error("offline"); return { profileId, screens: [screen()], status: "ready" }; });
    await f.view.mount(); fail = false; f.retry.emit("click"); await Promise.resolve();
    equal(f.heading.textContent, "overview"); equal(f.calls.length, 2); equal(f.retry.listeners.click.length, 1);
  });
  await test("wrong-profile response rejected without leaking ship screens", async () => {
    const f = fixture(async () => ({ profileId: "vulture", screens: [screen()], status: "ready" })); await f.view.mount();
    equal(f.heading.textContent, "MFD no disponible"); equal(f.screenSelect.children, []);
  });
  await test("late request cannot mutate hidden view or its navigation", async () => {
    let release; const f = fixture((profileId) => new Promise((resolve) => { release = () => resolve({ profileId, screens: [screen()], status: "ready" }); }));
    const pending = f.view.mount(); f.view.unmount(); const before = f.nav.snapshot(); release(); await pending;
    equal(f.nav.snapshot(), before); assert(f.root.hidden); equal(f.heading.textContent, "Cargando MFD");
  });
  await test("new profile wins over older response", async () => {
    const pending = new Map(); const f = fixture((profileId) => new Promise((resolve) => pending.set(profileId, resolve)));
    const first = f.view.mount(); f.profileSelect.value = "vulture"; f.profileSelect.emit("change");
    pending.get("vulture")({ profileId: "vulture", screens: [], status: "ready" }); await Promise.resolve();
    pending.get("default")({ profileId: "default", screens: [screen()], status: "ready" }); await first;
    equal(f.profileName.textContent, "Vulture"); equal(f.heading.textContent, "Sin pantallas"); equal(f.screenSelect.children, []);
  });
  await test("resize and manual choice never refetch or mutate layouts", async () => {
    const f = fixture(); await f.view.mount(); const calls = f.calls.length;
    f.resize({ width: 844, height: 390 }); equal(f.workspace.dataset.layout, "phone-landscape");
    assert(f.layoutStatus.textContent.includes("sin definir")); f.layoutSelect.value = "desktop"; f.layoutSelect.emit("change");
    equal(f.workspace.dataset.layout, "desktop"); equal(f.calls.length, calls); equal(f.nav.snapshot().mfdLayout, "desktop");
  });
  await test("100 mounts retain exactly one resize/profile/screen listener", async () => {
    const f = fixture(); for (let i = 0; i < 100; i++) { await f.view.mount(); f.view.unmount(); }
    equal(f.resizes.length, 1); equal(f.profileSelect.listeners.change.length, 1); equal(f.screenSelect.listeners.change.length, 1);
    equal(f.layoutSelect.listeners.change.length, 1); equal(f.retry.listeners.click.length, 1);
  });
  await test("stored screen selection restores only within its own catalogue", async () => {
    const f = fixture(); f.nav.setMfd("default", "operations"); await f.view.mount(); equal(f.heading.textContent, "operations");
    f.screenSelect.value = "overview"; f.screenSelect.emit("change"); f.view.unmount(); await f.view.mount();
    equal(f.nav.snapshot().mfdScreen, "overview");
  });
  return { passed: cases.length, failed: 0, cases };
}
