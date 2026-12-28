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
      read: (signal, kinds, flight, mining) => new Promise((resolve, reject) => requests.push({ signal, kinds, flight, mining, resolve, reject })),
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
  await test("mining subscribes once, shares legacy readings and clears stale operator mode", async () => {
    const f = feed(), received = [], urls = [];
    const remove = f.strip.subscribe("mining-computer", value => received.push(value.data));
    f.strip.subscribe("telemetry-flight", () => {});
    f.strip.start();
    const req = f.requests[0];
    equal(req.kinds, ["telemetry-flight"]); assert(req.mining && !req.flight);
    await client.createMfdClient({ requestJson: url => urls.push(url) }).readTelemetry(null, req.kinds, req.flight, req.mining);
    equal(urls, ["/api/mfd/telemetry?instrument=telemetry-flight&mining=1"]);
    req.resolve({ ...live, mining: { operatorMode: "MINING" } }); await Promise.resolve();
    equal(received.at(-1), { operatorMode: "MINING" });
    f.fire(2990); assert(!received.at(-1)); remove();
    f.fire(500); assert(!f.requests[1].mining); f.strip.stop();
  });
  function instrumentCard(kind, check) {
    const root = document.createElement("section");
    root.style.width = "240px";
    const ui = { header() {}, node: (tag, className = "", textContent = "") =>
      Object.assign(document.createElement(tag), { className, textContent }) };
    const handlers = new Map();
    let instance;
    document.body.append(root);
    try {
      instance = instruments.find(i => i.kind === kind).mount({ root, widget: { kind, config: { title: kind } },
        ui, preview: true, alive: () => true, subscribeTelemetry: (key, cb) => {
          handlers.set(key, cb); return () => handlers.delete(key);
        } });
      check(root, (data, key = kind, context = {}) =>
        handlers.get(key)({ source: "SC", label: "Conectado", data, ...context }), handlers);
    } finally { instance?.dispose(); root.remove(); }
    equal(handlers.size, 0);
  }
  await test("Mission: sparse states, safe text, progress, restricted LAN and silent preview", () => {
    instrumentCard("telemetry-mission", (root, render) => {
      const sample = {state:"active", title:"<img>", objective:"Sector 12", completed:1, total:2, seconds:60,
        history:[{at:"2026-03-01T01:00:00Z", event:"tracked", title:"<img>", sequence:1}]};
      render(sample);
      assert(root.textContent.includes("00:01:00") && root.textContent.includes("1 / 2"));
      assert(!root.querySelector("img,button") && root.textContent.includes("<img>"));
      equal(root.querySelector("progress").value, 1);
      render({state:"active",restricted:true});
      assert(!root.textContent.includes("Sector") && root.textContent.includes("privado"));
      render({state:"pending"});
      assert(root.textContent.includes("Recibiendo") && root.querySelector("progress").hidden);
      render(undefined);
      assert(!root.textContent.includes("<img>") && root.querySelector("ol").children.length === 0);
    });
  });
  await test("Mission: deadlines, repeated frames, change and loss of signal", async () => {
    const { missionAlerts, countdown } = await import("/assets/mfd/mission.js");
    const alert = missionAlerts();
    const tick = (seconds, sequence = 1, event = "tracked") =>
      alert({state:"active", endsAt:500000, seconds, history:[{sequence,event}]});
    equal(tick(301), undefined);
    equal(tick(299), "Quedan cinco minutos");
    equal(tick(299), undefined);
    equal(tick(100,2,"updated"), "Misión actualizada");
    equal(tick(60,2,"updated"), "Queda un minuto");
    equal(tick(0,2,"updated"), "Plazo alcanzado");
    equal(tick(0,2,"updated"), undefined);
    equal(tick(400,3), "Nuevo contrato en seguimiento");
    alert({});
    equal(tick(20,4), undefined);
    alert({state:"idle",history:[]});
    equal(tick(90), "Nuevo contrato en seguimiento");
    equal(countdown(3601), "01:00:01");
    equal(countdown(undefined), "Sin plazo informado");
  });
  await test("Mission: opt-in local speech, one owner, mute and disposal without real audio", async () => {
    const { voiceControl } = await import("/assets/mfd/mission.js");
    const root = document.createElement("section");
    const ui = {
      node: tag => document.createElement(tag),
      button(label, action) { const btn = document.createElement("button"); btn.onclick = action; return btn; },
    };
    const spoken = [], voices = [{lang:"es-CL",localService:false}];
    let cancelled = 0;
    const synth = {getVoices:()=>voices, speak:line=>spoken.push(line.text), cancel:()=>cancelled++};
    class TestLine { constructor(text) { this.text=text; } }
    const a = voiceControl(ui, root, synth, TestLine);
    const b = voiceControl(ui, root, synth, TestLine);
    const [first, second] = root.querySelectorAll("button");
    a.say("No"); first.click();
    equal(spoken, []);
    voices.push({lang:"es-ES", localService:true});
    first.click(); second.click();
    equal(first.textContent, "VOZ OFF");
    equal(second.textContent, "VOZ ON");
    a.say("No"); b.say("Aviso");
    second.click(); b.say("No"); b.stop();
    equal(spoken, ["Avisos de misión activados", "Avisos de misión activados", "Aviso"]);
    equal(cancelled, 3);
  });
  await test("Quantum: shared readings, measured ETA, privacy, cancellation and expiry", () => {
    instrumentCard("telemetry-quantum", (root, render, handlers) => {
      equal([...handlers.keys()], ["telemetry-quantum"]);
      const text = selector => root.querySelector(selector).textContent;
      const travel = () => [...root.querySelectorAll(".qn-travel dd")].map(el => el.textContent);
      const frame = {drive:"TRAVELING", distance:56644072600, eta:207, progress:3.7,
        destination:"Area18", place:["Stanton","microTech"], qt:79.4, spool:100, calibration:100};
      render(frame);
      equal(travel(), ["En tránsito","00:03:27","56.644.072,6 km","79,4%"]);
      equal(text(".qn-progress dd"), "3,7%");
      equal(text(".qn-location dd"), "Stanton › microTech");
      render({...frame,drive:"ALIGNING",qdrv:"MINOR_ON",spool:0,calibration:35});
      equal(travel(), ["Alineando","—","—","79,4%"]);
      equal(text(".qn-destination dd"), "Area18");
      equal(text(".qn-progress dd"), "—");
      equal(root.querySelector(".qn-warning").dataset.level, "Aviso");
      render({...frame,drive:"COOLDOWN",qdrv:"MAJOR_FLASHING"});
      equal(text(".qn-destination dd"), "—");
      equal(root.querySelector(".qn-warning").dataset.level, "Grave");
      render({drive:"TRAVELING",eta:0,qt:0,progress:0,distance:0});
      equal(travel(), ["En tránsito","00:00:00","0 m","0%"]);
      equal(text(".qn-progress dd"), "0%");
      equal(text(".qn-location dd"), "—");
      assert(root.querySelector(".qn-warning").hidden);
      equal(root.querySelector(".instrument-body").dataset.namesLocal, "true");
      render({...frame,distance:Infinity,eta:NaN,qt:-1,calibration:101,spool:false});
      equal(travel(), ["En tránsito","—","—","—"]);
      equal(text(".qn-progress dd"), "—");
      assert(text(".qn-hint").includes("Sin referencia"));
      render(undefined);
      assert([...root.querySelectorAll("dd")].every(el => el.textContent === "—"));
      assert(!root.textContent.includes("Area18"));
    });
  });
  await test("Quantum: view changes preserve data, long names are inert and fit narrow MFDs", () => {
    instrumentCard("telemetry-quantum", (root, render) => {
      const button = root.querySelector(".fd-view"), select = root.querySelector(".fd-quality");
      const change = value => { select.value = value; select.dispatchEvent(new Event("change")); };
      render({drive:"TRAVELING",distance:1e15,eta:1e9,progress:97.8,qt:100,place:["x".repeat(88)],
        destination:"<img>" + "A".repeat(83)});
      for (const width of [206,240,320,480,650]) {
        root.style.width = width + "px";
        assert(root.scrollWidth <= root.clientWidth, "Quantum overflow " + width);
      }
      assert(!root.querySelector("img"));
      button.click(); equal(button.textContent, "Perspectiva");
      change("eco"); assert(button.hidden);
      change("classic"); assert(root.querySelector(".qn-hud").hidden);
      render({drive:"TRAVELING",distance:820,progress:99.9});
      change("ultra");
      equal(root.querySelector(".qn-progress dd").textContent,"99,9%");
      assert(root.querySelector(".qn-travel").textContent.includes("820 m"));
      equal(root.querySelectorAll("canvas").length,1);
    });
  });
  await test("Quantum: Eco redraws the same measured corridor on rotation, then clears it on signal loss", async () => {
    const { createHologram } = await import("/assets/mfd/holo-renderer.js");
    const { quantumPose, drawQuantum } = await import("/assets/mfd/quantum-scene.js");
    let callback, visible, resize, width = 220, frame = 0, view, sample = {progress:0};
    const win = {
      requestAnimationFrame(fn) { callback = fn; return ++frame; }, cancelAnimationFrame() {},
      removeEventListener() {},
      ResizeObserver: class { constructor(fn) { resize = fn; } observe() {} disconnect() {} },
      IntersectionObserver: class { constructor(fn) { visible = fn; } observe() {} disconnect() {} },
    };
    const doc = { defaultView:win, addEventListener() {}, removeEventListener() {},
      createElement() { throw Error("No WebGL needed for Eco"); } };
    const buffer = document.createElement("canvas");
    const canvas = {ownerDocument:doc, get clientWidth() {return width;},
      get width() {return buffer.width;}, set width(n) {buffer.width=n;}, set height(n) {buffer.height=n;},
      getContext: () => buffer.getContext("2d")};
    const positions = [];
    const renderer = createHologram(canvas,[],m => {view=m;},(ctx,camera) => {
      positions.push(camera.project(0,0,quantumPose(sample).offset)[0]);
      drawQuantum(ctx,camera,sample);
    }, () => quantumPose(sample));
    try {
      renderer.configure("eco",false);
      visible([{isIntersecting:true}]); callback(1000);
      equal([view,buffer.width],["2D",330]);
      visible([{isIntersecting:false}]); width=400; resize(); equal(frame,1);
      sample={progress:50}; visible([{isIntersecting:true}]); callback(1500);
      equal(buffer.width,600);
      sample={progress:100}; renderer.invalidate(); callback(2000);
      assert(positions[0]<0 && positions[1]===0 && positions[2]>0, "direction of observed travel");
      const pixel = () => buffer.getContext("2d").getImageData(557,300,1,1).data;
      assert(pixel()[0]>pixel()[2],"amber endpoint");
      sample={progress:null, spool:null, calibration:null}; renderer.invalidate(); callback(2500);
      equal(pixel()[3],0);
      equal(frame,4);
    } finally { renderer.dispose(); }
  });
  await test("Ship display: one subscription, SDK sector order, zero, unknown and global-only", () => {
    instrumentCard("telemetry-ship", (root, render, handlers) => {
      equal([...handlers.keys()], ["telemetry-ship"]);
      const values = () => [...root.querySelectorAll(".sh-face:not([hidden])")].map(box => box.textContent);
      render({faces:[100,0,null,28.5], shields:80});
      equal(values(), ["Proa100%", "Popa0%", "Babor—", "Estribor28,5%"]);
      equal([...root.querySelectorAll(".sh-face")].map(box => box.dataset.tone), ["normal","critical","unknown","low"]);
      equal(root.querySelector(".sh-totals > :last-child dd").textContent,"80%");
      render({faces:[24,95]}); equal(values(), ["Proa24%", "Popa95%"]);
      render({faces:[0]}); equal(values(), ["Burbuja0%"]);
      render({faces:[1,2,3], shields:42}); equal(values(), ["Global42%"]);
      render({faces:[Infinity, -1], health:NaN}); equal(values(), ["Proa—","Popa—"]);
      render(undefined); equal(values(), []);
      assert(root.querySelector(".sh-status").dataset.tone === "unknown");
    });
  });
  await test("Ship display: explicit impact vs shield drain, hull loss and no inferred damage after reset", () => {
    instrumentCard("telemetry-ship", (root, render) => {
      const stage = root.querySelector(".sh-stage"), status = root.querySelector(".sh-status");
      const update = (health, context = {}, hit, faces = [0,0]) =>
        render({ health, faces, hit }, "telemetry-ship", { shipId: "polaris", ...context });
      update(100, {}, "OFF", [100,100]); update(100);
      equal(stage.dataset.pulse, ""); assert(!status.textContent.includes("Impacto"));
      update(89, {}, "MINOR_FLASHING"); equal(stage.dataset.pulse, "low");
      assert(status.textContent.includes("Impacto"));
      update(89, {}, "MINOR_ON"); equal(stage.dataset.pulse, "");
      update(40); equal(stage.dataset.pulse, "critical"); assert(status.textContent.includes("Baja"));
      update(99); equal(stage.dataset.pulse, "");
      update(80, {shipId:"corsair"}); equal(stage.dataset.pulse, "");
      update(70, {shipId:"corsair",source:"DEMO"}); equal(stage.dataset.pulse, "");
      update(60, {shipId:"corsair",source:"DEMO"}, null, [88]); equal(stage.dataset.pulse, "");
      update(0, {}, "MAJOR_ON"); equal(root.querySelector(".instrument-body").dataset.hull,"critical");
      assert(status.textContent.includes("Impacto grave"));
      render(undefined); equal(stage.dataset.pulse, ""); assert(!status.textContent.includes("Impacto"));
      update(0); equal(stage.dataset.pulse, "");
    });
  });
  await test("Ship display: changes of camera, quality, layout and preview keep existing instruments", () => {
    instrumentCard("telemetry-ship", (root, render) => {
      const button = root.querySelector(".fd-view"), select = root.querySelector(".fd-quality");
      const change = value => { select.value = value; select.dispatchEvent(new Event("change")); };
      render({health:32, shields:27, faces:[82,18,57,84], hit:"MAJOR_FLASHING"});
      button.click(); equal(button.textContent, "Perspectiva");
      for (const width of [206,240,320,480,650]) {
        root.style.width = width + "px";
        assert(root.scrollWidth <= root.clientWidth, "Ship Display overflow " + width);
      }
      change("eco"); assert(button.hidden);
      change("classic"); assert(root.querySelector(".sh-hud").hidden);
      render({health:83, shields:51, faces:[51], h2:46, qt:83, master:"SCM", doors:"CLOSED"});
      assert(root.querySelector(".fd-classic").textContent.includes("51%"));
      change("ultra"); assert(!root.querySelector(".sh-hud").hidden);
      equal(root.querySelector(".sh-face").textContent,"Burbuja51%");
      assert(root.querySelector(".instrument-body").textContent.includes("SCM"), "SCM preserved during view change");
      render({health:83, shields:51});
      equal(root.querySelector(".sh-face").textContent,"Global51%");
      assert(!root.querySelector(".instrument-body").textContent.includes("SCM"), "missing mode must clear");
      equal(root.querySelectorAll("canvas").length, 1);
    });
  });
  await test("Ship shell: zero, unknown, damaged and healthy sectors project into the correct quadrants", async () => {
    const { drawShields } = await import("/assets/mfd/shield-shell.js");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 320;
    const ctx = canvas.getContext("2d");
    const camera = {eye:[0,1,0], perspective:0, project:(x,y,z)=>[x,z]};
    ctx.fillStyle = "#204080"; ctx.fillRect(150,150,20,20);
    drawShields(ctx, camera, {health:10,sectors:[75,0,null,40]});
    const pixels = ctx.getImageData(0,0,320,320).data;
    function sample(x,y,r=6) {
      let color = [0,0,0,0];
      for(let i=x-r;i<=x+r;i++) for(let j=y-r;j<=y+r;j++) {
        const pos = (j*320+i)*4;
        if (pixels[pos+3]>color[3]) color = [...pixels.slice(pos,pos+4)];
      }
      return color;
    }
    const [front, back, left, right, hull] = [sample(160,3,2),sample(160,316,3),
      sample(43,160),sample(277,160),sample(160,160,1)];
    assert(front[2]>front[0] && front[3]>200, "front shield");
    assert(back[0]>back[2] && back[3]>0, "depleted rear");
    assert(left[3]>0 && left[3]<160 && left[2]>left[0], "unknown port");
    assert(right[0]>right[2] && right[1]>right[2] && right[3]>200, "low starboard");
    assert(hull[0]>hull[2], "global damage tint");
  });
  await test("Flight Display: tapes, zero, units, signed readings and invalid fields", () => {
    instrumentCard("telemetry-flight", (root, render) => {
      const text = selector => root.querySelector(selector).textContent;
      render({speed:0, alt:-20, heading:359, radar:0, vs:0, g:0});
      equal([text(".fd-speed strong"),text(".fd-alt strong"),text(".fd-g")], ["0","-20","0 G"]);
      assert(text(".fd-readouts").includes("0 m/s"));
      render({speed:12300, alt:12000, heading:1, radar:10000000, vs:-4.5, g:1.4});
      equal([text(".fd-speed strong"),text(".fd-speed small"),text(".fd-alt small")], ["12,3","km/s","km"]);
      assert(text(".fd-readouts").includes("↓ -4,5 m/s") && text(".fd-readouts").includes("10000 km"));
      assert(text(".pfd-strip").includes("N"));
      for (const width of [206, 240, 360, 620]) {
        root.style.width = width + "px";
        render({speed:1e9, alt:-1e15, radar:1e7, vs:-1e9, heading:360, g:1e6});
        assert(root.scrollWidth <= root.clientWidth, "Flight Display overflow " + width);
      }
      render({speed:Infinity, alt:3.4e38, radar:3.4e38, vs:NaN, heading:999, g:-Infinity});
      assert(!/Infinity|NaN/.test(text(".fd-hud")));
      assert([...root.querySelectorAll(".fd-ticks,.pfd-strip")].every(t => t.hidden));
      equal(text(".fd-speed strong"),"—");
      render(undefined);
      equal(text(".fd-g"),"— G");
    });
  });
  await test("Flight Display: approach expiry and proximity do not retain old alerts", () => {
    instrumentCard("telemetry-flight", (root, render) => {
      const banner = root.querySelector(".fd-approach");
      const measured = { radarM:18, verticalMps:-5, landed:false };
      render({speed:42});
      render({measured, estimated:{terrainSeconds:4}}, "telemetry-landing");
      equal(banner.dataset.level,"0"); assert(banner.textContent.includes("Est. 4 s"));
      render({measured:{...measured, proximity:"MINOR_ON"}}, "telemetry-landing");
      equal(banner.dataset.level,"1");
      render(undefined, "telemetry-landing");
      equal(banner.textContent,"Sin referencia");
      equal(root.querySelector(".fd-speed strong").textContent,"42");
    });
  });
  await test("Flight Display: cameras and view selection do not drop readings", () => {
    instrumentCard("telemetry-flight", (root, render) => {
      const select = root.querySelector(".fd-quality"), button = root.querySelector(".fd-view");
      const change = value => { select.value = value; select.dispatchEvent(new Event("change")); };
      render({speed:81, alt:400, gear:"RETRACTED"});
      button.click(); equal(button.textContent,"Perspectiva");
      change("eco"); assert(button.hidden);
      change("classic"); assert(root.querySelector(".fd-hud").hidden);
      equal(root.querySelector(".reading").textContent, "81");
      render({speed:92, alt:450});
      change("ultra"); equal(root.querySelector(".fd-speed strong").textContent,"92");
      assert(!root.querySelector(".fd-hud").hidden);
    });
  });
  await test("WebGL unavailable: 2D fallback draws once, releases observers and cancels pending work", async () => {
    const { createHologram } = await import("/assets/mfd/holo-renderer.js");
    let callback, visible, removed = 0, cancelled, fill = 0, queued = 0, mode;
    const win = {
      requestAnimationFrame(fn) { callback = fn; return ++queued; },
      cancelAnimationFrame(id) { cancelled = id; },
      removeEventListener() {},
      ResizeObserver: class { observe() {} disconnect() { removed++; } },
      IntersectionObserver: class { constructor(fn) { visible = fn; } observe() {} disconnect() { removed++; } },
    };
    const doc = { defaultView: win, addEventListener() {}, removeEventListener() { removed++; },
      createElement() { return { getContext: () => null }; } };
    const canvas = { ownerDocument: doc, clientWidth: 190, getContext: () => ({
      canvas, clearRect() {}, save() {}, translate() {}, scale() {}, beginPath() {}, lineTo() {},
      closePath() {}, fill() { fill++; }, stroke() {}, restore() {},
    }) };
    const scene = createHologram(canvas, [{points:[[0,0,0],[1,0,1],[-1,0,1]],shade:.5}], m => { mode = m; });
    scene.configure("balanced", false); equal(queued, 0);
    visible([{isIntersecting:true}]); callback(1000);
    equal([mode,fill,queued],["2D",1,1]);
    scene.configure("eco",false); scene.dispose();
    equal([cancelled,removed],[2,3]);
    callback(1500); equal(fill,1);
  });
  await test("Hull B: radar never covers speed and recovers on the next valid sample", () => {
    instrumentCard("telemetry-flight", (root, render) => {
      const quality = root.querySelector(".fd-quality");
      quality.value = "classic"; quality.dispatchEvent(new Event("change"));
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
  await test("all ten instruments isolate bad data without false low shields or an invalid chart", () => {
    equal(instruments.length, 10);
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
  await test("PFD separates measured and calculated fields and clears stale readings", () => {
    instrumentCard("telemetry-pfd", (root, render) => {
      const measured = { speedMps: 0, radarM: 12345, altitudeM: -10, headingDeg: 359, gForce: 0, verticalMps: -2 };
      render({ measured, calculated: { speedChangeMps2: -4, headingRateDegS: 2 } });
      equal([...root.querySelectorAll("dd")].map(el => el.textContent),
        ["0 m/s", "-10 m", "-2 m/s", "12,3 km", "0 G", "—", "-4 m/s²", "+2 °/s"]);
      const strip = root.querySelector(".pfd-strip");
      assert(strip.textContent.includes("N") && !strip.hidden);
      render({ measured: { ...measured, headingDeg: 1, radarM: 3.4e38 } });
      assert(strip === root.querySelector(".pfd-strip") && strip.style.transform.includes("-1.4%"));
      equal(root.querySelectorAll(".pfd-readings dd")[1].textContent, "—");
      for (const width of [206, 240, 340, 660]) {
        root.style.width = width + "px";
        render({ measured: { ...measured, speedMps: 1e9, altitudeM: 1e15, radarM: 1e7, verticalMps: -1e9 } });
        assert(root.scrollWidth <= root.clientWidth, "PFD overflow " + width);
        assert([...strip.children].every(tick => tick.offsetHeight <= strip.clientHeight), "wrapped tick " + width);
      }
      render(undefined);
      assert(strip.hidden && [...root.querySelectorAll("dd")].every(e => e.textContent === "—"));
    });
  });
  await test("Flight Systems distinguishes active from enabled and absent from OFF", () => {
    instrumentCard("telemetry-flight-systems", (root, render) => {
      render({ measured: { settings: { ifcs_coupled: { enabled: true, active: false },
        ifcs_cruise_mode: { enabled: false, active: true }, ifcs_esp: { enabled: true } },
        gear: "DEPLOYED", vtol: "RETRACTING", boostEngaged: false, boostOutput: 0, boostReserves: .83 } });
      const values = [...root.querySelectorAll("dd")].map(el => el.textContent);
      equal(values.slice(0, 6), ["Decoupled", "OFF", "ON", "—", "—", "—"]);
      equal(values.slice(-4), ["0%", "83%", "Extendido", "Replegando"]);
      assert(!root.querySelector("button,input") && root.scrollWidth <= root.clientWidth);
      render({ measured: { boostCritical: true, boostReserves: -1, boostOutput: 2 } });
      assert(root.textContent.includes("Crítico") && [...root.querySelectorAll("progress")].every(el => el.hidden));
      render(undefined);
      assert([...root.querySelectorAll("dd")].every(el => el.textContent === "—"));
    });
  });
  await test("flight panels share one opt-in report and expire before legacy instruments", async () => {
    const f = feed(), a = [], b = [], c = [];
    f.strip.subscribe("telemetry-pfd", v => a.push(v.data));
    f.strip.subscribe("telemetry-flight-systems", v => b.push(v.data));
    f.strip.subscribe("telemetry-flight", v => c.push(v.data));
    f.strip.start();
    equal(f.requests.length, 1);
    equal(f.requests[0].kinds, ["telemetry-flight"]);
    assert(f.requests[0].flight);
    const response = { ...live, flight: { measured: { speedMps: 0 } }, instruments: { "telemetry-flight": { speed: 0 } } };
    f.advance(90); f.requests[0].resolve(response); await Promise.resolve();
    equal(a.at(-1), response.flight); equal(a, b);
    f.fire(500); f.fire(900);
    assert(!a.at(-1) && !b.at(-1) && c.at(-1).speed === 0);
    f.advance(1200); f.requests[1].resolve(response); await Promise.resolve();
    assert(!a.at(-1) && !b.at(-1) && c.at(-1).speed === 0);
    f.strip.stop(); equal(f.timers.size, 0);
    const urls = [], api = client.createMfdClient({ requestJson: url => urls.push(url) });
    await api.readTelemetry(null, [], true);
    await api.readTelemetry(null, ["telemetry-flight"], true);
    equal(urls, ["/api/mfd/telemetry?flight=1", "/api/mfd/telemetry?instrument=telemetry-flight&flight=1"]);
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
  function following(cockpits, delayed, withSelector = false) {
    const deviceStorage = storage(), tabStorage = storage(), nav = navigation.createNavigation({ deviceStorage, tabStorage });
    nav.setDeckPage("default", "combat");
    const nodes = Object.fromEntries(["root", "profileSelect", "screenSelect", "heading", "profileName", "followSelect", "shipStatus", "designOpen"].map(key => [key, node()]));
    const observers = new Set(), mounts = [], calls = [];
    if (withSelector) nodes.cabinSelect = {...node(), parentElement: node()};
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
  await test("Registry expands by role without overwriting saved screens", () => {
    const key = "factory-uex103-cockpit-bridge";
    const data = {profileId: "default", screens: [screen(key)], factoryScreens: [], cockpits: [],
      shipRegistry: {models: [{id:"uex103",name:"MISC Hull B",role:"cargo"}],
        layouts: {cargo: [{...screen("base-cockpit-bridge"), name:"Base // Puente"}]}}};
    const result = mfd.expandRegistry(data);
    equal(result.factoryScreens[0].name, "MISC Hull B // Puente");
    equal(result.cockpits[0].bridgeId, "f-" + key);
    equal(data.factoryScreens, []);
  });
  await test("Mission Control: generated ships, ID collisions, profiles and DEMO duplicates", () => {
    const model = { id: "uex103", name: "Hull B", role: "cargo" };
    const other = cabin("reclaimer", "extra");
    const saved = {...screen("mission-factory-uex103-cockpit-bridge"),widgets:[{kind:"telemetry-mission"}]};
    const payload = {profileId:"default", screens:[saved], cockpits:[other], factoryScreens:[],
      shipRegistry:{models:[model],layouts:{cargo:[{...screen("base-cockpit-bridge"),name:"Base // Puente"}]}}};
    equal(mfd.expandRegistry(payload).factoryScreens.length, 1);
    const result = mfd.expandRegistry({...payload, telemetryAvailable:true});
    equal(result.factoryScreens.length, 2);
    const mission = result.factoryScreens[1];
    equal(mission.name,"Hull B // Mission Control");
    assert(mission.id !== saved.id && result.cockpits[1].screenIds.includes(mission.id));
    equal(Object.keys(mission.layouts).length,5);
    equal(result.cockpits[0].screenIds.length,2);
    equal(result.screens,[saved]); equal(payload.factoryScreens,[]);
  });
  await test("Mission Control: stays in AUTO for saved and stock cockpits, independent from DECK", async () => {
    for (const factory of [true,false]) {
      const ship = {...cabin("reclaimer"), factory, name:"Reclaimer"};
      const f = following([ship,cabin("polaris")], null, true);
      await f.view.mount();
      assert(f.screenSelect.children.some(o => o.textContent === "Mission Control"));
      f.set("followSelect","auto");
      await f.detect("reclaimer");
      const mission = f.screenSelect.children.find(o => o.textContent === "Reclaimer // Mission Control");
      assert(mission);
      f.set("screenSelect",mission.value);
      await f.detect("reclaimer");
      equal(f.screenSelect.value,mission.value);
      assert(f.nav.snapshot().mfdFollow);
      equal(f.mounts[f.mounts.length-1].factoryScreen.widgets.map(w => w.kind),["telemetry-mission"]);
      equal(ship.screenIds.length,2);
      await f.detect("polaris");
      equal(f.screenSelect.value,"polaris-cockpit-bridge");
      equal(f.nav.deckPage("default"),"combat");
    }
  });
  await test("AUTO follows registry IDs and prefers edited cabins", async () => {
    const factory = {...cabin("uex103","default","-factory"),factory:true,name:"MISC Hull B"};
    const f = following([factory, cabin("uex103")]);
    await f.view.mount(); f.set("followSelect","auto"); await f.detect("uex103");
    equal(f.screenSelect.value,"uex103-cockpit-bridge");
    assert(f.shipStatus.textContent.includes("HULL B"));
  });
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
  const approach = (eta, changes = {}) => ({
    measured: { landed: false, drive: "IDLE", radarM: 42, verticalMps: -6, gear: "DEPLOYED", vtol: "RETRACTED", ...changes },
    estimated: { terrainSeconds: eta, stopDistanceM: 64 },
  });
  await test("Landing Assist: signed gauge, estimates, invalid and expired data", () => {
    instrumentCard("telemetry-landing", (root, render) => {
      render(approach(7));
      equal([...root.querySelectorAll("dd")].map(e => e.textContent), ["42 m", "-6 m/s", "7 s", "64 m", "Extendido", "Replegado"]);
      const bar = root.querySelector(".landing-track span");
      equal([bar.style.left, bar.style.width], ["20%", "30%"]);
      assert(root.textContent.includes("Aviso") && !root.querySelector("button,input"));
      render(approach(3, { verticalMps: -24 }));
      assert(root.textContent.includes("Crítico") && bar.style.width === "50%");
      render(approach(3, { radarM: 3.4e38, verticalMps: 2 }));
      assert(bar.style.left === "50%" && !root.textContent.includes("Crítico"));
      render(undefined);
      assert(root.querySelector(".landing-gauge").hidden && [...root.querySelectorAll("dd")].every(e => e.textContent === "—"));
    });
  });
  await test("descent thresholds, ACK, escalation and no warning on uncertain or inactive flight", () => {
    const session = warnings.createWarningSession();
    const update = (eta, changes) => session.update({}, { source: "SC", data: { "telemetry-landing": approach(eta, changes) } });
    for (const eta of [null, undefined, NaN, -1, 10.1, Infinity]) equal(update(eta).rows, []);
    for (const measured of [{ landed: true }, { landed: null }, { drive: "TRAVELING" }, { radarM: 0 },
      { radarM: Infinity }, { verticalMps: -2.9 }, { verticalMps: 1 }]) equal(update(4, measured).rows, []);
    equal(update(10, { verticalMps: -3 }).rows[0].level, 1);
    session.acknowledge();
    assert(update(6).rows[0].ack);
    const critical = update(5);
    assert(critical.tone && !critical.rows[0].ack && critical.rows[0].level === 0);
    equal(update(0).rows[0].id, "descent");
    update(null); equal(session.history[0].event, "Sin lectura");
    update(7); update(null, { landed: true }); equal(session.history[0].event, "Fin");
  });
  await test("MASTER WARNING alone requests flight; expiry preserves other alerts and ACK", async () => {
    const f = feed(), session = warnings.createWarningSession();
    let result;
    f.strip.subscribe("master-warning", sample => { result = session.update({}, sample); });
    f.strip.start();
    assert(f.requests.length === 1 && f.requests[0].flight);
    f.requests[0].resolve({ ...live, instruments: warningSample({ shields: 10 }).data, flight: approach(6) });
    await Promise.resolve();
    equal(result.rows.map(r => r.id), ["shields", "descent"]);
    session.acknowledge(); f.fire(990);
    equal(result.rows.map(r => [r.id, r.ack]), [["shields", true]]);
    equal(session.history[0].event, "Sin lectura");
    f.strip.stop();
  });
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
