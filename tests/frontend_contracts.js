// Inert behavioural contracts for core ES modules. Not imported by the app.
// runFrontendContracts receives linked module exports, not URLs or real fetch.
export async function runFrontendContracts(modules) {
  const { createApiClient } = modules.api;
  const { createActionClient } = modules.actions;
  const { createPreferences, preferenceKeys } = modules.preferences;
  const { createCommandFeedback } = modules.feedback;
  const utils = modules.utils;
  const results = [];
  function assert(condition, message = "assertion failed") {
    if (!condition) throw new Error(message);
  }
  function equal(actual, expected) {
    assert(JSON.stringify(actual) === JSON.stringify(expected), `${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  }
  async function rejects(callback, message) {
    let error;
    try { await callback(); } catch (caught) { error = caught; }
    assert(error && error.message.includes(message), `expected failure: ${message}`);
  }
  async function test(name, callback) {
    await callback();
    results.push(name);
  }
  class FakeHeaders {
    constructor(initial = {}) { this.values = new Map(Object.entries(initial).map(([key, value]) => [key.toLowerCase(), value])); }
    set(key, value) { this.values.set(key.toLowerCase(), value); }
    get(key) { return this.values.get(key.toLowerCase()) ?? null; }
  }
  const response = (body = {}, status = 200) => ({
    ok: status >= 200 && status < 300, status,
    text: async () => JSON.stringify(body), json: async () => body,
  });
  const api = (fetchImpl, callbacks = {}) => createApiClient({ ...callbacks, fetchImpl, makeHeaders: (init) => new FakeHeaders(init) });
  function memoryStorage() {
    const map = new Map();
    return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  }
  function element() {
    const classes = new Set();
    return { textContent: "", className: "", classes, classList: {
      add: (...items) => items.forEach((item) => classes.add(item)),
      remove: (...items) => items.forEach((item) => classes.delete(item)),
    } };
  }
  function feedbackFixture() {
    const log = element(), logText = element(), toast = element(), button = element();
    const timers = [], vibrations = [];
    const feedback = createCommandFeedback({ log, logText, toast }, {
      schedule: (callback, delay) => timers.push({ callback, delay }), vibrate: (duration) => vibrations.push(duration),
    });
    return { feedback, log, logText, toast, button, timers, vibrations };
  }

  await test("factories are inert until explicit invocation", () => {
    let calls = 0;
    const transport = api(() => { calls++; throw new Error("forbidden implicit request"); });
    createActionClient(transport);
    createPreferences(memoryStorage());
    const fixture = feedbackFixture();
    equal([calls, fixture.timers.length, fixture.vibrations.length], [0, 0, 0]);
  });
  await test("command captures profile/id/test synchronously and posts exactly once", async () => {
    const calls = [];
    const reference = { profileId: "vulture", buttonId: "salvage-mode" };
    const client = createActionClient(api(async (url, options) => { calls.push({ url, options }); return response(); }));
    const pending = client.execute(reference, { testMode: true });
    reference.profileId = "prospector";
    await pending;
    assert(calls.length === 1);
    equal(calls[0].url, "/api/commands");
    equal(JSON.parse(calls[0].options.body), { profile_id: "vulture", button_id: "salvage-mode", test_mode: true });
  });
  await test("network failure never retries an action", async () => {
    let calls = 0;
    const client = createActionClient(api(async () => { calls++; throw new Error("inert network failure"); }));
    await rejects(() => client.execute({ profileId: "default", buttonId: "landing-gear" }), "No se pudo conectar");
    equal(calls, 1);
  });
  await test("AFK and stop use the existing wire contract", async () => {
    const calls = [];
    const client = createActionClient(api(async (url, options = {}) => { calls.push({ url, options }); return response(); }));
    await client.setAfk({ enabled: true, testMode: true });
    await client.getAfk();
    await client.cancelPending();
    equal(calls.map((item) => [item.url, item.options.method || "GET"]), [["/api/afk", "PUT"], ["/api/afk", "GET"], ["/api/actions/cancel", "POST"]]);
    equal(JSON.parse(calls[0].options.body), { enabled: true, test_mode: true });
  });
  await test("draft revision wins over a newer global revision", async () => {
    let sent;
    const transport = api(async (url, options) => { sent = options; return response({ revision: "after" }); }, { getRevision: () => "new-global" });
    await transport.requestJson("/api/buttons/landing-gear", { method: "PUT", revision: "old-draft", headers: { "Content-Type": "application/json" } });
    equal(sent.headers.get("If-Match"), "old-draft");
    equal(sent.headers.get("Content-Type"), "application/json");
    assert(!("revision" in sent));
  });
  await test("all config writers carry preconditions, not action requests", async () => {
    const calls = [];
    const transport = api(async (url, options) => { calls.push(options); return response(); }, { getRevision: () => "base" });
    for (const [url, method] of [["/api/buttons", "POST"], ["/api/buttons/id", "PUT"], ["/api/buttons/id?profile_id=default", "DELETE"], ["/api/backup/import", "POST"], ["/api/afk/settings", "PUT"]]) {
      await transport.requestJson(url, { method });
    }
    assert(calls.every((item) => item.headers.get("If-Match") === "base"));
    await transport.requestJson("/api/commands", { method: "POST" });
    await transport.requestJson("/api/afk", { method: "PUT" });
    await transport.requestJson("/api/actions/cancel", { method: "POST" });
    assert(calls.slice(5).every((item) => item.headers === undefined));
  });
  await test("stale write keeps revision and never retries", async () => {
    let calls = 0;
    const revisions = [];
    const transport = api(async () => { calls++; return response({ detail: "La configuración cambió" }, 412); }, { onRevision: (revision) => revisions.push(revision) });
    await rejects(() => transport.requestJson("/api/buttons", { method: "POST", revision: "old" }), "configuración cambió");
    equal([calls, revisions.length], [1, 0]);
  });
  await test("revision updates only after successful config mutation", async () => {
    const revisions = [];
    const transport = api(async () => response({ revision: "new" }), { onRevision: (revision) => revisions.push(revision) });
    await transport.requestJson("/api/profiles");
    await transport.requestJson("/api/commands", { method: "POST" });
    equal(revisions, []);
    await transport.requestJson("/api/buttons", { method: "POST" });
    equal(revisions, ["new"]);
  });
  await test("missing revision is sent empty, not fetched implicitly", async () => {
    const calls = [];
    const transport = api(async (url, options) => { calls.push({ url, options }); return response({ detail: "Falta la revisión" }, 428); });
    await rejects(() => transport.requestJson("/api/buttons", { method: "POST" }), "Falta la revisión");
    assert(calls.length === 1);
    equal(calls[0].options.headers.get("If-Match"), "");
    assert(calls[0].options.headers.values.has("if-match"));
  });
  await test("validation arrays and non-JSON errors remain clear", async () => {
    await rejects(() => api(async () => response({ detail: [{ msg: "bad id" }, { msg: "bad key" }] }, 422)).requestJson("/api/commands"), "bad id; bad key");
    await rejects(() => api(async () => ({ ok: false, status: 503, text: async () => "<html>error</html>" })).requestJson("/api/commands"), "formato inesperado (HTTP 503)");
  });
  await test("backup download preserves blob and server filename", async () => {
    const blob = { synthetic: true };
    const transport = api(async () => ({ ok: true, blob: async () => blob, headers: { get: () => 'attachment; filename="backup.json"' } }));
    const result = await transport.requestDownload("/api/backup/export");
    assert(result.blob === blob);
    equal(result.filename, "backup.json");
  });
  await test("device preferences stay independent", () => {
    const phone = createPreferences(memoryStorage());
    const tablet = createPreferences(memoryStorage());
    phone.set("profile", "vulture"); phone.set("theme", "amber-cockpit");
    tablet.set("profile", "prospector"); tablet.set("theme", "space-blue");
    equal([phone.get("profile"), tablet.get("profile"), phone.get("theme"), tablet.get("theme")], ["vulture", "prospector", "amber-cockpit", "space-blue"]);
  });
  await test("legacy localStorage keys survive reload with exact boolean semantics", () => {
    const storage = memoryStorage();
    const first = createPreferences(storage);
    first.set("test", true); first.set("cockpit", false);
    const reloaded = createPreferences(storage);
    equal([reloaded.getBoolean("test"), reloaded.getBoolean("cockpit"), reloaded.get("profile")], [true, false, null]);
    equal(Object.values(preferenceKeys), ["nova-deck-profile", "nova-deck-test", "nova-deck-cockpit", "nova-deck-theme"]);
  });
  await test("unknown preference keys rejected without changing storage", async () => {
    const storage = memoryStorage();
    await rejects(() => createPreferences(storage).set("__proto__", "bad"), "Preferencia desconocida");
    equal(storage.map.size, 0);
  });
  await test("utility semantics and local icon paths preserved", () => {
    equal(utils.slugify("Abrir Ñ / puertas"), "abrir-n-puertas");
    equal([utils.actionType({ keys: "N" }), utils.actionType({ macro: [] }), utils.actionType({ type: "obs" })], ["hotkey", "macro", "obs"]);
    assert(utils.customIconPattern.test("assets/icons/landing-gear.svg"));
    assert(!utils.customIconPattern.test("https://example.invalid/icon.svg"));
    assert(!utils.customIconPattern.test("assets/icons/../settings.json"));
  });
  await test("AFK range parsing and labels unchanged", () => {
    equal(utils.parseAfkRange("1-3"), { minIntervalSeconds: 60, maxIntervalSeconds: 180 });
    equal(utils.parseAfkRange("1,5"), { minIntervalSeconds: 90, maxIntervalSeconds: 90 });
    equal(utils.intervalRangeLabel(210, 270), "3.5-4.5");
    equal([utils.parseAfkRange("0-3"), utils.parseAfkRange("3-1"), utils.parseAfkRange("1-31"), utils.parseAfkRange("bad")], [null, null, null, null]);
  });
  await test("button press and cleanup keep classes, haptics and timing", () => {
    const fixture = feedbackFixture();
    fixture.feedback.begin({ name: "Quantum", keys: "B" }, fixture.button);
    equal([...fixture.button.classes], ["firing", "active"]);
    equal(fixture.vibrations, [25]);
    equal(fixture.logText.textContent, "TX // QUANTUM [B]");
    fixture.feedback.finish(fixture.button);
    equal(fixture.timers[0].delay, 230);
    fixture.timers[0].callback();
    equal([...fixture.button.classes], []);
  });
  await test("hotkey and macro feedback preserve ACK strings", () => {
    const fixture = feedbackFixture();
    fixture.feedback.success({ button: "Quantum", action_type: "hotkey", keys: "B", hold_ms: 1000, test_mode: true }, fixture.button);
    equal(fixture.logText.textContent, "ACK // QUANTUM // B // HOLD 1000MS // SIMULATED");
    fixture.feedback.success({ button: "Map", action_type: "macro", steps: 2, test_mode: false }, fixture.button);
    equal(fixture.logText.textContent, "ACK // MAP // MACRO 2 STEPS // SENT");
    equal(fixture.log.className, "command-log success");
  });
  await test("OBS success and failure use text-only messages and existing toast timing", () => {
    const fixture = feedbackFixture();
    fixture.feedback.success({ button: "REC", action_type: "obs", obs_action: "toggle_recording", test_mode: true }, fixture.button);
    equal(fixture.toast.textContent, "OBS: REC // SIMULATED");
    equal(fixture.timers[0].delay, 2800);
    fixture.feedback.error(new Error("<bad configuration>"), fixture.button);
    equal(fixture.toast.textContent, "<bad configuration>");
    equal(fixture.logText.textContent, "ERROR // <bad configuration>");
    assert(fixture.button.classes.has("error"));
    fixture.timers[0].callback();
    assert(!fixture.toast.classes.has("show"));
  });
  await test("transport/action/feedback compose with a single inert request", async () => {
    let count = 0;
    const fixture = feedbackFixture();
    const client = createActionClient(api(async () => { count++; return response({ ok: true, button: "Gear", action_type: "hotkey", keys: "N", hold_ms: 0, test_mode: true }); }));
    const result = await client.execute({ profileId: "default", buttonId: "landing-gear" }, { testMode: true });
    fixture.feedback.success(result, fixture.button);
    equal(count, 1);
    equal(fixture.logText.textContent, "ACK // GEAR // N // SIMULATED");
  });
  return { passed: results.length, failed: 0, cases: results };
}
