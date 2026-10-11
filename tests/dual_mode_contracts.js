// Deterministic, inert lifecycle tests: no network, keyboard, OBS or real DOM.
export async function runDualModeContracts({ navigation: navModule, shell, deck: deckModule, mfd: mfdModule }) {
  const results = [];
  function assert(value, message = "assertion failed") { if (!value) throw new Error(message); }
  function equal(a, b) { assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`); }
  async function test(name, callback) { await callback(); results.push(name); }
  function storage() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  }
  function node() {
    const listeners = {}, attributes = {}, classes = new Set();
    return { hidden: true, textContent: "", value: "", dataset: {}, children: [], listeners, attributes,
      classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), contains: (name) => classes.has(name) },
      addEventListener: (name, callback) => { (listeners[name] ||= []).push(callback); },
      setAttribute: (name, value) => { attributes[name] = value; },
      replaceChildren(...children) { this.children = children; },
      emit: (name) => { for (const callback of listeners[name] || []) callback(); },
    };
  }
  function fixture(loadMfd) {
    const body = node(), root = node(), editor = node(), nav = node();
    const deck = deckModule.createDeckView({ root, editor, nav, body });
    const navigation = navModule.createNavigation({ deviceStorage: storage(), tabStorage: storage() });
    const buttons = { deck: node(), mfd: node() }, message = node(), editControl = node(), scroller = { scrollTop: 0 };
    const mfdRoot = node();
    let loads = 0, mounts = 0, unmounts = 0;
    const view = { mount() { mounts++; mfdRoot.hidden = false; }, unmount() { unmounts++; mfdRoot.hidden = true; } };
    const controller = shell.createModeShell({ deck, navigation, buttons, body, message, editControl, mfdRoot, scroller,
      loadMfd: async (onError) => { loads++; return loadMfd ? loadMfd(onError, view) : view; },
    });
    return { controller, deck, navigation, body, root, editor, nav, mfdRoot, buttons, message, editControl, scroller,
      counts: () => ({ loads, mounts, unmounts }), view };
  }
  await test("new navigation defaults to DECK without mutating storage", () => {
    const device = storage(); const navigation = navModule.createNavigation({ deviceStorage: device });
    equal(navigation.snapshot().mode, "deck"); equal(device.getItem(navModule.navigationKey), null);
  });
  await test("mode, profile and both pages restore locally without server state", () => {
    const device = storage(), tab = storage();
    const navigation = navModule.createNavigation({ deviceStorage: device, tabStorage: tab });
    navigation.setDeckPage("default", "combat"); navigation.setMfd("vulture", "operations"); navigation.setMode("mfd");
    const restored = navModule.createNavigation({ deviceStorage: device, tabStorage: tab });
    equal(restored.snapshot(), navigation.snapshot()); equal(restored.deckPage("default"), "combat");
  });
  await test("two devices never change one another's navigation", () => {
    const phone = navModule.createNavigation({ deviceStorage: storage(), tabStorage: storage() });
    const tablet = navModule.createNavigation({ deviceStorage: storage(), tabStorage: storage() });
    phone.setDeckPage("default", "combat"); tablet.setMfd("vulture", "operations"); tablet.setMode("mfd");
    equal(phone.snapshot().mode, "deck"); equal(phone.snapshot().deckProfile, "default"); equal(phone.snapshot().mfdProfile, null);
    equal(tablet.snapshot().mode, "mfd"); equal(tablet.deckPage("default"), undefined);
  });
  await test("same-origin tabs keep mode, screen and DECK profile after reload", () => {
    const device = storage(), tabA = storage(), tabB = storage();
    const a = navModule.createNavigation({ deviceStorage: device, tabStorage: tabA });
    a.setDeckPage("default", "mining"); a.setMode("deck");
    const b = navModule.createNavigation({ deviceStorage: device, tabStorage: tabB });
    b.setDeckPage("prospector", "flight"); b.setMfd("vulture", "operations"); b.setMode("mfd");
    const restoredA = navModule.createNavigation({ deviceStorage: device, tabStorage: tabA });
    equal(restoredA.snapshot().mode, "deck"); equal(restoredA.snapshot().deckProfile, "default");
    equal(navModule.createNavigation({ deviceStorage: device, tabStorage: tabB }).snapshot().mode, "mfd");
  });
  await test("corrupt, future or partial preferences have safe defaults", () => {
    for (const value of ["{", "null", '[]', '{"version":2,"mode":"mfd"}', '{"version":1,"mode":"unknown","mfdProfile":42}']) {
      const device = storage(); device.setItem(navModule.navigationKey, value);
      const navigation = navModule.createNavigation({ deviceStorage: device });
      equal(navigation.snapshot().mode, "deck"); equal(navigation.snapshot().mfdProfile, null);
    }
  });
  await test("blocked storage including browser getters falls back to memory", () => {
    const blocked = { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } };
    const navigation = navModule.createNavigation({ deviceStorage: blocked, tabStorage: blocked });
    navigation.setMode("mfd"); equal(navigation.snapshot().mode, "mfd");
    const browser = {}; Object.defineProperty(browser, "localStorage", { get() { throw Error("blocked"); } });
    equal(navModule.browserNavigation(browser).snapshot().mode, "deck");
  });
  await test("legacy/non-slug catalogue IDs survive without prototype pollution", () => {
    const navigation = navModule.createNavigation();
    navigation.setDeckPage("__proto__", "Flight / Español");
    equal(navigation.deckPage("__proto__"), "Flight / Español");
    const snapshot = navigation.snapshot(); snapshot.deckPages.changed = "fake";
    equal(navigation.deckPage("changed"), undefined); assert(!({}).polluted);
  });
  await test("200 DECK/MFD cycles reuse one factory and exactly one listener", async () => {
    const f = fixture();
    for (let i = 0; i < 200; i++) {
      await f.controller.switchMode("mfd"); assert(f.root.hidden && !f.mfdRoot.hidden); assert(f.editControl.hidden);
      await f.controller.switchMode("deck"); assert(!f.root.hidden && f.mfdRoot.hidden); assert(!f.editControl.hidden);
    }
    equal(f.counts().loads, 1); equal(f.buttons.deck.listeners.click.length, 1); equal(f.buttons.mfd.listeners.click.length, 1);
    equal(f.buttons.deck.attributes["aria-pressed"], "true"); equal(f.buttons.mfd.attributes["aria-pressed"], "false");
  });
  await test("start is idempotent and restores MFD without second initialization", async () => {
    const f = fixture(); f.navigation.setMode("mfd");
    await Promise.all([f.controller.start(), f.controller.start(), f.controller.start()]);
    equal(f.controller.mode, "mfd"); equal(f.counts().loads, 1);
  });
  await test("landscape scroll positions stay independent in memory", async () => {
    const f = fixture(); f.scroller.scrollTop = 100;
    await f.controller.switchMode("mfd"); equal(f.scroller.scrollTop, 0);
    f.scroller.scrollTop = 50;
    await f.controller.switchMode("deck"); equal(f.scroller.scrollTop, 100);
    await f.controller.switchMode("mfd"); equal(f.scroller.scrollTop, 50);
  });
  await test("editor draft visibility returns unchanged and cabin can close it in MFD", async () => {
    const f = fixture(); f.deck.setEditing(true); assert(!f.editor.hidden && f.root.hidden);
    await f.controller.switchMode("mfd"); assert(f.editor.hidden && !f.body.classList.contains("editing"));
    await f.controller.switchMode("deck"); assert(!f.editor.hidden && f.body.classList.contains("editing"));
    await f.controller.switchMode("mfd"); f.deck.setEditing(false); assert(f.root.hidden);
    await f.controller.switchMode("deck"); assert(!f.root.hidden && f.editor.hidden);
  });
  await test("DECK wins over a late MFD import", async () => {
    let release;
    const f = fixture((onError, view) => new Promise((resolve) => { release = () => resolve(view); }));
    const pending = f.controller.switchMode("mfd"); await Promise.resolve(); await Promise.resolve();
    await f.controller.switchMode("deck"); release(); await pending;
    equal(f.controller.mode, "deck"); equal(f.counts().mounts, 0); assert(!f.root.hidden);
  });
  await test("rapid MFD requests mount only the latest view, with one load", async () => {
    const f = fixture(); await Promise.all([f.controller.switchMode("mfd"), f.controller.switchMode("mfd"), f.controller.switchMode("mfd")]);
    equal(f.counts().loads, 1); equal(f.counts().mounts, 1); equal(f.controller.mode, "mfd");
  });
  await test("failed dynamic import recovers DECK and allows an explicit retry", async () => {
    let fail = true;
    const f = fixture((onError, view) => { if (fail) throw Error("inert missing module"); return view; });
    await f.controller.switchMode("mfd"); equal(f.controller.mode, "deck"); assert(!f.root.hidden && !f.message.hidden);
    assert(f.message.textContent.includes("DECK sigue operativo")); equal(f.navigation.snapshot().mode, "deck");
    fail = false; await f.controller.switchMode("mfd"); equal(f.controller.mode, "mfd"); equal(f.counts().loads, 2);
  });
  await test("MFD render failure and broken unmount cannot block DECK", async () => {
    const f = fixture(); f.view.mount = () => { throw Error("bad render"); }; f.view.unmount = () => { throw Error("bad cleanup"); };
    await f.controller.switchMode("mfd"); equal(f.controller.mode, "deck"); assert(!f.root.hidden);
    await f.controller.switchMode("deck"); assert(!f.root.hidden);
  });
  await test("shell hides a mounted MFD even if its cleanup throws", async () => {
    const f = fixture(); await f.controller.switchMode("mfd");
    f.view.unmount = () => { throw Error("broken MFD cleanup"); };
    await f.controller.switchMode("deck"); assert(f.mfdRoot.hidden && !f.root.hidden);
  });
  await test("retry after render failure reuses the bound MFD without duplicate listeners", async () => {
    const f = fixture(); const mount = f.view.mount;
    f.view.mount = () => { throw Error("temporary render failure"); };
    await f.controller.switchMode("mfd"); assert(!f.root.hidden);
    f.view.mount = mount; await f.controller.switchMode("mfd");
    equal(f.controller.mode, "mfd"); equal(f.counts().loads, 1); equal(f.counts().mounts, 1);
  });
  function mfdFixture(profiles = [{ id: "default", name: "Default" }, { id: "vulture", name: "Vulture" }]) {
    const navigation = navModule.createNavigation(), root = node(), profileSelect = node(), screenSelect = node(), heading = node(), profileName = node();
    const errors = [];
    const view = mfdModule.createMfdView({ root, profileSelect, screenSelect, heading, profileName, navigation,
      getProfiles: () => profiles, getDefaultProfile: () => "default", onError: (error) => errors.push(error), document: { createElement: node },
      loadScreens: async (profileId) => ({ profileId, screens: [{ id: "overview", name: "Overview" }, { id: "operations", name: "Operations" }], status: "ready" }) });
    return { view, navigation, root, profileSelect, screenSelect, heading, profileName, errors };
  }
  await test("MFD profiles and two empty screens remember choices with one listener", async () => {
    const f = mfdFixture(); await f.view.mount(); f.profileSelect.value = "vulture"; f.profileSelect.emit("change"); await Promise.resolve();
    f.screenSelect.value = "operations"; f.screenSelect.emit("change");
    for (let i = 0; i < 100; i++) { f.view.unmount(); await f.view.mount(); }
    equal(f.profileName.textContent, "Vulture"); equal(f.heading.textContent, "Operations");
    equal(f.profileSelect.listeners.change.length, 1); equal(f.screenSelect.listeners.change.length, 1);
  });
  await test("missing saved MFD profile/screen safely resolve to catalogue defaults", async () => {
    const f = mfdFixture(); f.navigation.setMfd("removed", "removed-screen"); await f.view.mount();
    equal(f.profileSelect.value, "default"); equal(f.screenSelect.value, "overview");
  });
  await test("MFD labels remain text, never interpolated HTML", async () => {
    const f = mfdFixture([{ id: "default", name: "<img src=x onerror=alert(1)>" }]); await f.view.mount();
    equal(f.profileName.textContent, "<img src=x onerror=alert(1)>"); assert(!("innerHTML" in f.profileName));
  });
  await test("MFD change errors invoke recovery without executing anything", async () => {
    const f = mfdFixture(); await f.view.mount(); f.profileSelect.value = null; f.profileSelect.emit("change");
    equal(f.errors.length, 1); equal(f.navigation.snapshot().mfdProfile, "default");
  });
  await test("missing new MFD markup in a mixed deployment never crashes legacy DECK", async () => {
    const body = node(), root = node(), editor = node(), nav = node(), notice = [];
    const deck = deckModule.createDeckView({ body, root, editor, nav });
    const navigation = navModule.createNavigation(); navigation.setMode("mfd");
    const controller = shell.createModeShell({ deck, navigation, body, editControl: node(),
      buttons: { deck: node(), mfd: null }, mfdRoot: null, message: null,
      notifyError: (detail) => notice.push(detail), loadMfd: () => { throw Error("must not load"); },
    });
    await controller.start(); equal(controller.mode, "deck"); assert(!root.hidden);
    equal(notice.length, 1); assert(notice[0].includes("DECK sigue operativo"));
  });
  return { passed: results.length, failed: 0, cases: results };
}
