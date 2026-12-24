// Inert MFD contracts. The instrument tests use temporary SVG/DOM nodes.
export async function runMfdContracts({ navigation, mfd, layout, telemetry, client, warnings, instruments }) {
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
  function feed() {
    const root = node(), notice = node(), status = node(), requests = [], timers = new Map(), listeners = new Set();
    const fields = ["speed", "shields", "engines", "drive", "pulse", "fps"].map(reading => ({ dataset: { reading } }));
    root.querySelector = () => status; root.querySelectorAll = () => fields;
    const doc = { hidden: false, addEventListener: (_, cb) => listeners.add(cb), removeEventListener: (_, cb) => listeners.delete(cb) };
    let timestamp = 0;
    const strip = telemetry.createTelemetryStrip({ root, notice, document: doc,
      read: (signal, kinds) => new Promise((resolve, reject) => requests.push({ signal, kinds, resolve, reject })),
      now: () => timestamp, schedule: (cb, delay) => { timers.set(cb, delay); return cb; },
      cancel: cb => timers.delete(cb) });
    return { strip, root, notice, status, requests, timers, listeners,
      values: () => fields.map(field => field.textContent),
      visible(show) { doc.hidden = !show; for (const cb of listeners) cb(); },
      advance(ms) { timestamp += ms; },
      fire(ms) {
        const timer = [...timers.keys()].find(cb => timers.get(cb) === ms);
        assert(timer, "missing timer " + ms); timers.delete(timer); timer();
      } };
  }
  const live = { source: "DEMO", status: "LIVE", age: 10,
    data: { speed: 0, shields: 0, engines: false, drive: "TRAVELING", pulse: 76, fps: 60 } };
  function instrumentCard(kind, check) {
    const root = document.createElement("section");
    root.style.width = "240px";
    const ui = { header() {}, node: (tag, className = "", textContent = "") =>
      Object.assign(document.createElement(tag), { className, textContent }) };
    let receive;
    document.body.append(root);
    try {
      instruments.find(i => i.kind === kind).mount({ root, widget: { kind, config: { title: kind } },
        ui, alive: () => true, subscribeTelemetry: (_, cb) => { receive = cb; } });
      check(root, data => receive({ source: "SC", label: "Conectado", data }));
    } finally { root.remove(); }
  }
  await test("Hull B: radar never covers speed and recovers on the next valid sample", () => {
    instrumentCard("telemetry-flight", (root, render) => {
      const radar = root.querySelector('text[x="-112"][y="5"]');
      const unit = root.querySelector('text[x="-112"][y="21"]');
      for (const invalid of [null, -1, 10000001, 3.4028234663852886e38, Infinity, NaN]) {
        render({ radar: invalid, speed: 0, heading: 254.1, vs: 0 });
        equal([radar.textContent, unit.textContent, root.querySelector(".reading").textContent], ["—", "", "0"]);
      }
      for (const width of [240, 416, 768]) {
        root.style.width = width + "px";
        for (const [height, text, units] of [[0,"0","m"], [9999.9,"9.999,9","m"], [12500,"12,5","km"], [1e7,"10.000","km"]]) {
          render({ radar: height, speed: 999999999, vs: -999999.9, heading: 254.1 });
          equal([radar.textContent, unit.textContent], [text, units]);
          for (const value of root.querySelectorAll('text[y="5"]')) {
            const length = value.getComputedTextLength();
            assert(length > 0 && length < (value.classList.contains("reading") ? 94 : 70), "reading outside dial slot: " + length);
          }
        }
      }
    });
  });
  await test("all six instruments isolate bad data without false low shields or an invalid chart", () => {
    equal(instruments.length, 6);
    for (const { kind } of instruments) instrumentCard(kind, (root, render) => {
      const bad = 3.4028234663852886e38;
      render({ hz: bad, eta: bad, distance: bad, boost: -1, qt: 101, shields: bad, faces: [null, 0],
        vitals: { oxygen: bad }, pulse: bad, power: { engines: false }, alerts: { cool: "invalid" } });
      assert(!/000\.000|Infinity|NaN/.test(root.textContent), kind);
      assert([...root.querySelectorAll("progress")].every(bar => bar.hidden), kind);
      if (kind === "telemetry-ship") {
        const arcs = root.querySelectorAll(".shield-arc");
        equal(arcs[0].getAttribute("stroke"), "var(--cyan)");
        equal(arcs[1].getAttribute("stroke"), "var(--state-error)");
      }
      if (kind === "telemetry-diagnostics") equal(root.querySelector("polyline").getAttribute("points"), "");
      if (kind === "telemetry-engineering") assert(root.textContent.includes("OFF"));
    });
  });
  await test("one request for repeated instruments, stale readings discarded on every card", async () => {
    const f = feed(), a = [], b = [];
    const remove = f.strip.subscribe("telemetry-flight", value => a.push(value.data));
    f.strip.subscribe("telemetry-flight", value => b.push(value.data));
    f.strip.subscribe("telemetry-pilot", () => {});
    f.strip.start(); equal(f.requests.length, 1);
    equal(f.requests[0].kinds, ["telemetry-flight", "telemetry-pilot"]);
    f.requests[0].resolve({ ...live, instruments: { "telemetry-flight": { speed: 0 } } });
    await Promise.resolve(); equal(a.at(-1), { speed: 0 }); equal(a, b);
    f.fire(2990); assert(!a.at(-1) && !b.at(-1));
    remove(); const length = a.length;
    f.strip.stop(); equal(a.length, length); assert(b.length > length);
  });
  await test("instrument request appends only encoded instrument types", async () => {
    const calls = [], c = client.createMfdClient({ requestJson: url => calls.push(url) });
    await c.readTelemetry(null, ["telemetry-flight", "telemetry-ship"]);
    equal(calls, ["/api/mfd/telemetry?instrument=telemetry-flight&instrument=telemetry-ship"]);
  });
  await test("MFD GET uses same origin, no cache and cancellation", async () => {
    const calls = [], signal = new AbortController().signal;
    const c = client.createMfdClient({ requestJson: (...args) => calls.push(args) });
    await c.readTelemetry(signal);
    equal(calls, [["/api/mfd/telemetry", { signal, cache: "no-store", mode: "same-origin" }]]);
    assert(calls[0][1].signal === signal);
  });
  await test("DEMO is always identified; zero and false are readings", async () => {
    const f = feed(); f.strip.start(); f.requests[0].resolve(live); await Promise.resolve();
    assert(f.status.textContent.includes("Simulado") && f.notice.hidden);
    equal(f.values(), ["0 m/s", "0 %", "OFF", "En tránsito", "76 lpm", "60"]);
    f.fire(500); f.requests[1].resolve({ ...live, source: "SC", data: { pulse: 75 } }); await Promise.resolve();
    assert(f.status.textContent.includes("JUEGO"));
    equal(f.values(), ["—", "—", "—", "—", "75 lpm", "—"]);
    f.strip.stop();
  });
  await test("a slow response cannot revive expired readings", async () => {
    const f = feed(); f.strip.start(); f.advance(100);
    f.requests[0].resolve({ ...live, age: 2940 }); await Promise.resolve();
    assert(f.status.textContent.includes("vencidas") && f.values().every(x => x === "—"));
    f.strip.stop();
  });
  await test("expiry clears readings even if the next request is stuck", async () => {
    const f = feed(); f.strip.start(); f.requests[0].resolve({ ...live, age: 2300 }); await Promise.resolve();
    f.fire(500); f.fire(700); assert(f.values().every(x => x === "—"));
    f.fire(2500); assert(f.requests[1].signal.aborted);
    f.requests[1].reject(Error("private")); await Promise.resolve();
    assert(!f.status.textContent.includes("private")); f.fire(2000); equal(f.requests.length, 3); f.strip.stop();
  });
  await test("a pending request cannot repaint after leaving MFD or reopening", async () => {
    const f = feed(); f.strip.start(); f.strip.stop();
    assert(f.requests[0].signal.aborted && f.root.hidden && !f.notice.hidden);
    f.strip.start(); f.requests[0].resolve(live); await Promise.resolve();
    assert(f.values().every(x => x === "—")); equal(f.timers.size, 1); f.strip.stop();
  });
  await test("hidden pages pause and discard samples until a fresh response", async () => {
    const f = feed(); f.strip.start(); f.requests[0].resolve(live); await Promise.resolve();
    f.visible(false); equal(f.timers.size, 0); assert(f.values().every(x => x === "—"));
    f.visible(true); equal(f.requests.length, 2); f.strip.stop();
  });
  await test("repeated starts never multiply timers or listeners", () => {
    const f = feed();
    for (let i = 0; i < 50; i++) {
      f.strip.start(); f.strip.start(); equal(f.listeners.size, 1); equal(f.timers.size, 1);
      f.strip.stop(); f.strip.stop(); equal(f.listeners.size, 0); equal(f.timers.size, 0);
    }
    equal(f.requests.length, 50);
  });
  await test("auth rejection stops polling and clears previous values", async () => {
    const f = feed(); f.strip.start(); f.requests[0].resolve(live); await Promise.resolve();
    f.fire(500); f.requests[1].resolve({ ...live, source: "SC", status: "AUTH" }); await Promise.resolve();
    assert(f.status.textContent.includes("rechazada") && f.values().every(x => x === "—"));
    equal(f.timers.size, 0); f.strip.stop();
  });
  await test("permission denied is not reported as a bad passphrase", async () => {
    const f = feed(); f.strip.start();
    f.requests[0].resolve({ ...live, source: "SC", status: "DENIED" }); await Promise.resolve();
    assert(f.status.textContent.includes("Permiso denegado") && f.values().every(x => x === "—"));
    equal(f.timers.size, 0); f.strip.stop();
  });
  function cabin(shipId, profileId = "default", suffix = "") {
    const screenIds = ["bridge", "systems"].map(key => shipId + "-cockpit-" + key + suffix);
    return { shipId, profileId, screenIds, bridgeId: screenIds[0] };
  }
  function following(cockpits, delayed) {
    const deviceStorage = storage(), tabStorage = storage(), nav = navigation.createNavigation({ deviceStorage, tabStorage });
    nav.setDeckPage("default", "combat");
    const nodes = Object.fromEntries(["root", "profileSelect", "screenSelect", "heading", "profileName", "followSelect", "shipStatus", "designOpen"].map(key => [key, node()]));
    const observers = new Set(), mounts = [], calls = [];
    const widgetHost = { unmount() {}, renderLayout() {}, mount(args) { mounts.push(args); } };
    function result(profileId) {
      return { profileId, cockpits, telemetryAvailable: true, screens: [screen(), ...cockpits.filter(c => c.profileId === profileId).flatMap(c => c.screenIds.map(screen))] };
    }
    const view = mfd.createMfdView({ ...nodes, navigation: nav, widgetHost, document: { createElement: node },
      designer: { editing: false, async open() { this.editing = true; }, suspend() {} },
      getProfiles: () => ["default", "extra"].map(id => ({ id, name: id })), getDefaultProfile: () => "default",
      loadScreens: async id => { calls.push(id); return id === "extra" && delayed ? delayed(result(id)) : result(id); },
      telemetry: { start() {}, stop() {}, observeShip(fn) { observers.add(fn); return () => observers.delete(fn); } } });
    return { ...nodes, view, nav, widgetHost, observers, mounts, calls,
      restored: () => navigation.createNavigation({ deviceStorage, tabStorage }).snapshot(),
      set(field, value) { nodes[field].value = value; nodes[field].emit("change"); },
      async detect(shipId, times = 2, source = "SC") {
        for (let n = 0; n < times; n++) for (const fn of observers) fn(source, shipId);
        for (let n = 0; n < 6; n++) await Promise.resolve();
      } };
  }
  await test("AUTO prioritizes a saved Hull C, otherwise follows its factory cockpit", async () => {
    const factory = { ...cabin("hullc", "default", "-factory"), factory: true };
    for (const saved of [false, true]) {
      const f = following(saved ? [factory, cabin("hullc")] : [factory]);
      await f.view.mount(); f.set("followSelect", "auto"); await f.detect("hullc");
      equal(f.screenSelect.value, saved ? "hullc-cockpit-bridge" : factory.bridgeId);
      assert(f.shipStatus.textContent.includes("HULL C"));
      equal(f.nav.deckPage("default"), "combat");
    }
  });
  await test("AUTO is local, persists, and never changes DECK or a manual peer", async () => {
    const a = following([cabin("polaris")]), b = following([cabin("polaris")]);
    await a.view.mount(); await b.view.mount(); a.set("followSelect", "auto");
    await a.detect("polaris"); await b.detect("polaris");
    equal(a.screenSelect.value, "polaris-cockpit-bridge"); equal(b.screenSelect.value, "overview");
    assert(a.restored().mfdFollow && !b.restored().mfdFollow && b.shipStatus.textContent.includes("POLARIS"));
    equal(a.nav.snapshot().deckProfile, "default"); equal(a.nav.deckPage("default"), "combat");
    equal(a.nav.snapshot().mfdScreen, "overview");
  });
  await test("transient, missing and mixed sources cannot switch, or displace a chosen station", async () => {
    const f = following([cabin("polaris"), cabin("corsair")]); await f.view.mount(); f.set("followSelect", "auto");
    await f.detect("polaris", 1); await f.detect(null); await f.detect("polaris", 1, "DEMO"); await f.detect("polaris", 1);
    equal(f.mounts.length, 1); await f.detect("polaris", 1); equal(f.mounts.length, 2);
    f.set("screenSelect", "polaris-cockpit-systems");
    await f.detect("polaris", 30); await f.detect("vulture"); await f.detect(null);
    equal(f.screenSelect.value, "polaris-cockpit-systems"); equal(f.mounts.length, 3);
    await f.detect("corsair"); equal(f.screenSelect.value, "corsair-cockpit-bridge");
    f.set("screenSelect", "overview"); await f.detect("polaris"); equal(f.followSelect.value, "manual");
    equal(f.screenSelect.value, "overview");
  });
  await test("a unique remote match changes MFD profile only; local copies take priority", async () => {
    const f = following([cabin("vulture", "extra"), cabin("corsair"), cabin("corsair", "extra")]);
    await f.view.mount(); f.set("followSelect", "auto"); await f.detect("corsair"); equal(f.calls, ["default"]);
    await f.detect("vulture"); equal(f.profileSelect.value, "extra"); equal(f.screenSelect.value, "vulture-cockpit-bridge");
    await f.detect("vulture", 20); equal(f.calls, ["default", "extra"]); equal(f.nav.snapshot().deckProfile, "default");
    f.set("followSelect", "manual"); equal(f.restored().mfdProfile, "extra");
    await f.detect("corsair"); equal(f.screenSelect.value, "vulture-cockpit-bridge");
  });
  await test("ambiguous copies and dirty forms do not get displaced", async () => {
    const f = following([cabin("polaris"), cabin("polaris", "default", "-2"), cabin("corsair")]);
    await f.view.mount(); f.set("followSelect", "auto"); await f.detect("polaris");
    assert(f.shipStatus.textContent.includes("Varias")); f.widgetHost.busyForNavigation = true;
    await f.detect("corsair"); equal(f.screenSelect.value, "overview"); f.widgetHost.busyForNavigation = false;
    await f.detect("corsair"); equal(f.screenSelect.value, "corsair-cockpit-bridge");
  });
  for (const interruption of ["manual", "exit", "designer", "offline", "draft"]) {
    await test("late profile ignored after " + interruption, async () => {
      let finish;
      const f = following([cabin("polaris", "extra")], result => new Promise(resolve => { finish = () => resolve(result); }));
      await f.view.mount(); f.set("followSelect", "auto"); await f.detect("polaris");
      if (interruption === "manual") f.set("followSelect", "manual");
      if (interruption === "exit") f.view.unmount();
      if (interruption === "designer") f.designOpen.emit("click");
      if (interruption === "offline") await f.detect(null);
      if (interruption === "draft") f.widgetHost.busyForNavigation = true;
      finish(); await f.detect(null, 0);
      equal(f.mounts.length, 1); equal(f.profileSelect.value, "default");
    });
  }
  await test("expired or hidden telemetry clears detection; observers never multiply", async () => {
    const f = feed(), ships = []; const remove = f.strip.observeShip((_, id) => ships.push(id));
    f.strip.start(); f.requests[0].resolve({ ...live, shipId: "polaris" }); await Promise.resolve();
    equal(ships.at(-1), "polaris"); f.fire(2990); equal(ships.at(-1), null); remove(); f.strip.stop();
    const v = following([]); for (let i = 0; i < 20; i++) {
      await v.view.mount(); equal(v.observers.size, 1); v.view.unmount(); equal(v.observers.size, 0);
    }
    equal(v.followSelect.listeners.change.length, 1);
  });
  const warningSample = (ship = {}, alerts = {}, gear, oxygen) => ({ source: "SC", shipId: "polaris", data: {
    "telemetry-ship": ship, "telemetry-flight": { gear }, "telemetry-engineering": { alerts },
    "telemetry-pilot": { vitals: { oxygen } },
  } });
  await test("warning and individual instruments share one deduplicated sample", async () => {
    const f = feed(), received = [];
    f.strip.subscribe("master-warning", value => received.push(value));
    f.strip.subscribe("master-warning", () => {});
    f.strip.subscribe("telemetry-flight", () => {});
    f.strip.start(); equal(f.requests.length, 1); equal(f.requests[0].kinds, warnings.warningInputs);
    f.requests[0].resolve({ ...live, shipId: "polaris", instruments: warningSample({ shields: 0 }).data });
    await Promise.resolve();
    equal(received.at(-1).shipId, "polaris");
    equal(received.at(-1).data["telemetry-ship"].shields, 0);
    f.fire(2990); equal(Object.keys(received.at(-1).data).length, 0); f.strip.stop();
  });
  await test("only valid percentages fire, strict boundaries and genuine zero", () => {
    const s = warnings.createWarningSession();
    equal(s.update({}, warningSample({ shields: 20, health: 50, qt: 20, h2: 25 }, {}, "RETRACTED", 30)).rows, []);
    equal(s.update({}, warningSample({ shields: null, health: false, qt: -1, h2: "12" }, { pwr: "OFF" }, "DEPLOYING", NaN)).rows, []);
    equal(s.update({}, warningSample({ shields: 0, health: 0, qt: 0, h2: 0 }, {}, "DEPLOYED", 0)).rows.map(r => r.id),
      ["shields", "hull", "hydrogen", "quantum", "oxygen", "gear"]);
    equal(s.update({ shields: 70 }, warningSample({ shields: 65 })).rows[0].id, "shields");
  });
  await test("severity outranks per-ship priority and power OFF is not a failure", () => {
    const sample = warningSample({ shields: 10, qt: 9 }, { pwr: "OFF", cool: "MAJOR_FLASHING" }, "DEPLOYED");
    const s = warnings.createWarningSession();
    equal(s.update({}, sample).rows.map(r => r.id), ["shields", "cooling", "quantum", "gear"]);
    equal(s.update({ priority: "reclaimer" }, sample).rows.map(r => r.id), ["cooling", "shields", "quantum", "gear"]);
    sample.shipId = "prospector"; sample.data["telemetry-engineering"].alerts.pwr = "MAJOR_ON";
    equal(s.update({}, sample).rows.map(r => r.id), ["power", "cooling", "shields", "quantum", "gear"]);
  });
  await test("ACK survives changing readings and flashing but escalation reopens an incident", () => {
    const s = warnings.createWarningSession();
    const minor = warningSample({ shields: 10 }, { pwr: "MINOR_ON" });
    assert(s.update({}, minor).tone); s.acknowledge(); s.acknowledge();
    const next = s.update({}, warningSample({ shields: 15 }, { pwr: "MINOR_FLASHING" }));
    assert(next.rows.every(r => r.ack) && !next.tone); equal(s.history.length, 4);
    const critical = s.update({}, warningSample({ shields: 15 }, { pwr: "MAJOR_ON" }));
    assert(critical.tone && !critical.rows.find(r => r.id === "power").ack);
    equal(s.history[0].event, "Escala");
  });
  await test("silence expires, gear is silent and threshold jitter cannot spam tones", () => {
    let now = 0; const s = warnings.createWarningSession(() => now);
    const low = warningSample({ qt: 10 }), ok = warningSample({ qt: 80 });
    assert(!s.update({}, warningSample({}, {}, "DEPLOYED")).tone);
    assert(s.update({}, low).tone); s.update({}, ok); now = 1000; assert(!s.update({}, low).tone);
    s.toggleMute(); now += 31000; s.update({}, ok); assert(!s.update({}, low).tone && s.muted);
    now += 90000; assert(!s.muted && !s.update({}, low).tone);
    s.update({}, ok); equal(s.history[0].event, "Fin"); assert(s.update({}, low).tone);
  });
  await test("loss is not resolution; history is capped, scoped and separate from ACK", () => {
    const s = warnings.createWarningSession(), low = warningSample({ health: 11 });
    s.update({}, low); s.acknowledge();
    const offline = s.update({}, { source: "SC" });
    equal(offline.rows, []); equal(offline.coverage, 0); equal(s.history[0].event, "Sin lectura");
    for (let i = 0; i < 30; i++) {
      s.update({}, low); s.acknowledge();
      assert(!s.update({}, { ...low, shipId: "corsair" }).rows[0].ack);
    }
    equal(s.history.length, 40); equal(warnings.createWarningSession().history, []);
    equal(s.update({}, { ...low, source: "unknown" }).rows, []);
  });
  return { passed: cases.length, failed: 0, cases };
}
