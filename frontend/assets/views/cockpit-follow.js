// One observer per visible MFD. Never changes DECK, installs templates or saves a profile.
export function createCockpitFollow({ navigation, followSelect, shipStatus, telemetry,
  current, blocked, loadScreens, activate }) {
  let unsubscribe, catalogue = [], previous = "", generation = 0, pending = false, failed = false;
  const enabled = () => navigation.snapshot().mfdFollow;
  function status(text) {
    if (shipStatus && shipStatus.textContent !== text) shipStatus.textContent = text;
  }
  function reset() {
    ++generation; previous = ""; pending = false; failed = false;
  }
  function mode(auto) {
    reset();
    navigation.setMfdFollow(auto);
    if (followSelect) followSelect.value = auto ? "auto" : "manual";
  }
  if (followSelect) {
    followSelect.value = enabled() ? "auto" : "manual";
    followSelect.addEventListener("change", () => {
      mode(followSelect.value === "auto");
      const { profileId, screenId } = current();
      if (!enabled() && profileId && screenId) navigation.setMfd(profileId, screenId);
    });
  }
  function contains(cabin, { profileId, screenId }) {
    return cabin.profileId === profileId && cabin.screenIds.includes(screenId);
  }
  function destination(shipId) {
    const here = current();
    const available = catalogue.filter(item => item.shipId === shipId);
    const saved = available.filter(item => !item.factory);
    const matches = saved.length ? saved : available;
    const local = matches.filter(item => item.profileId === here.profileId);
    const candidates = local.length ? local : matches;
    if (candidates.some(item => contains(item, here))) return { note: "Cabina activa" };
    if (!candidates.length) return { note: "Sin cabina instalada" };
    if (candidates.length !== 1) return { note: "Varias cabinas · elige una manualmente" };
    return { target: candidates[0] };
  }
  async function switchTo(target, label) {
    const ticket = generation;
    pending = true;
    try {
      // Stage a different profile without clearing the current widgets or stopping the feed.
      const result = target.profileId === current().profileId ? null : await loadScreens(target.profileId);
      if (ticket !== generation || !enabled()) return;
      if (blocked()) { status(label + " · Cambio en espera"); return; }
      if (result && (result.profileId !== target.profileId || !result.telemetryAvailable ||
          !result.cockpits?.some(c => c.shipId === target.shipId && c.profileId === target.profileId && c.bridgeId === target.bridgeId))) {
        throw Error("Cabina no disponible");
      }
      if (!activate(target, result)) throw Error("Pantalla no disponible");
      if (result) catalogue = result.cockpits;
      status(label + " · Cabina activa");
    } catch {
      if (ticket === generation) {
        failed = true;
        status(label + " · No se pudo cambiar · RELOAD MFD");
      }
    } finally {
      if (ticket === generation) pending = false;
    }
  }
  function observe(source, shipId) {
    if (!shipId || !/^(?:[a-z]{1,32}|uex[1-9]\d{0,9})$/.test(shipId) || !["SC", "DEMO"].includes(source)) {
      reset(); status("Nave sin identificar"); return;
    }
    const key = source + ":" + shipId;
    const name = catalogue.find(c => c.factory && c.shipId === shipId)?.name;
    const label = "NAVE // " + (name || (shipId === "hullc" ? "Hull C" : shipId)).toUpperCase();
    if (!enabled()) { status(label); return; }
    if (key !== previous) {
      reset(); previous = key;
      status(label + " · Verificando…"); return;
    }
    if (pending || failed) return;
    const { target, note } = destination(shipId);
    if (!target) { status(label + " · " + note); return; }
    if (blocked()) { status(label + " · Cambio en espera · revisa el borrador"); return; }
    status(label + " · Cambiando…");
    void switchTo(target, label);
  }
  function stop() {
    reset(); unsubscribe?.(); unsubscribe = null; catalogue = []; status("");
  }
  return {
    start(result) {
      stop();
      catalogue = result.cockpits || [];
      unsubscribe = telemetry?.observeShip?.(observe);
    },
    stop,
    manualSelection(next) {
      reset();
      if (enabled() && !catalogue.some(c => contains(c, current()) && contains(c, next))) mode(false);
    },
  };
}
