// The shell knows views and local navigation only, never ActionService/API/AFK.
export function createModeShell({ deck, loadMfd, navigation, buttons, body, editControl, message, mfdRoot, scroller, notifyError }) {
  let mode = "deck";
  let ticket = 0;
  let mfdPromise = null;
  let mfd = null;
  let started = null;
  const scrollPositions = { deck: 0, mfd: 0 };
  const controls = Object.entries(buttons).filter(([, button]) => button);
  function render() {
    body.dataset.appMode = mode;
    editControl.hidden = mode !== "deck";
    for (const [name, button] of controls) {
      button.setAttribute("aria-pressed", String(name === mode));
    }
  }
  function recover(error) {
    const previousScroll = scroller?.scrollTop || 0;
    ++ticket;
    try { mfd?.unmount(); } catch { /* DECK recovery must remain available. */ }
    if (mfdRoot) mfdRoot.hidden = true;
    deck.mount(); activate("deck", previousScroll); navigation.setMode(mode);
    const detail = "MFD no disponible. DECK sigue operativo. " + (error?.message || "Error de vista.");
    if (message) { message.textContent = detail; message.hidden = false; }
    notifyError?.(detail);
  }
  function activate(next, previousScroll) {
    const changed = mode !== next;
    if (changed) scrollPositions[mode] = previousScroll;
    mode = next; render();
    if (changed && scroller) scroller.scrollTop = scrollPositions[next];
  }
  async function switchMode(next) {
    if (!["deck", "mfd"].includes(next)) return;
    const current = ++ticket;
    if (message) message.hidden = true;
    if (next === "deck") {
      const previousScroll = scroller?.scrollTop || 0;
      try { mfd?.unmount(); } catch { /* Isolate a broken MFD lifecycle. */ }
      if (mfdRoot) mfdRoot.hidden = true;
      deck.mount(); activate("deck", previousScroll); navigation.setMode(mode);
      return;
    }
    try {
      if (!mfdRoot) throw new Error("Falta el contenedor MFD; recarga la interfaz.");
      // Once per successful factory load, not once per navigation.
      if (!mfdPromise) {
        mfdPromise = Promise.resolve().then(() => loadMfd(recover)).catch((error) => {
          mfdPromise = null; // Retry a failed import, not a successfully bound view.
          throw error;
        });
      }
      const view = await mfdPromise;
      if (current !== ticket) return;
      const previousScroll = scroller?.scrollTop || 0;
      mfd = view;
      mfd.mount();
      mfdRoot.hidden = false;
      deck.unmount(); activate("mfd", previousScroll); navigation.setMode(mode);
    } catch (error) {
      if (current === ticket) recover(error);
    }
  }
  for (const [name, button] of controls) {
    button.addEventListener("click", () => { void switchMode(name); });
  }
  deck.mount(); render();
  return {
    switchMode, recover,
    get mode() { return mode; },
    start() {
      if (!started) started = switchMode(navigation.snapshot().mode);
      return started;
    },
  };
}
