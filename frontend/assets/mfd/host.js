import { createWidgetRegistry } from "./registry.js";
import { createWidgetUi } from "./ui.js";
import { createDataSession } from "./data-session.js";
import { createLayoutRenderer } from "./layout-renderer.js";

export function createWidgetHost({ root, empty, summary, document, loadRuntime, readData, writeData, execute, executionContext,
  confirm = () => false, getWidth, registry = createWidgetRegistry(), subscribeTelemetry, readMarket, missions }) {
  let generation = 0, active = false, widgets = [], screen = null, variant = "desktop", resources = [];
  const cards = new Map(), layout = createLayoutRenderer({ root, getWidth });
  const sessions = new Map();
  // Factory stations never address the persistent widget API or execute controls.
  const temporary = new Map();
  function factorySession({ profileId, screenId, widgetId }) {
    const key = JSON.stringify([profileId, screenId, widgetId]);
    const snapshot = () => ({ datum: temporary.get(key) || null });
    return { snapshot, pending: false, reload: async () => snapshot(), async save(value) {
      temporary.set(key, { value, source: "manual", updatedAt: new Date().toISOString(),
        provenance: "Temporal en esta pestaña · no se guarda en el perfil" });
      return snapshot();
    } };
  }
  function sessionFor(scope, config, create) {
    const key = JSON.stringify([scope.profileId, scope.screenId, scope.widgetId, config]);
    if (!sessions.has(key)) {
      if (sessions.size >= 100) sessions.delete(sessions.keys().next().value);
      sessions.set(key, create());
    }
    return sessions.get(key);
  }
  function clear() {
    ++generation; active = false;
    layout.clear();
    for (const resource of resources.splice(0)) { try { resource.dispose?.(); } catch { /* Dispose neighbours even after failure. */ } }
    root.replaceChildren(); root.hidden = true; cards.clear(); widgets = []; screen = null;
    if (empty) empty.hidden = false;
  }
  function renderLayout(next) {
    variant = next;
    if (!active || !screen) return;
    const plan = layout.render(widgets, screen.layouts?.[variant], cards);
    if (summary) summary.textContent = plan.fallback ? `${variant} // STACK SEGURO · ${plan.reason}` : `${variant} // GRILLA LÓGICA`;
  }
  async function mount({ profileId, screenId, layoutVariant, factoryScreen }) {
    clear(); active = true; const ticket = generation; variant = layoutVariant;
    const alive = () => active && ticket === generation;
    if (summary) summary.textContent = "Cargando widgets locales…";
    try {
      const result = factoryScreen ? { profileId, screenId, screen: factoryScreen, revision: "factory",
        widgets: factoryScreen.widgets.map(w => ({ ...w, valid: true })) } : await loadRuntime({ profileId, screenId });
      if (!alive()) return;
      if (result.profileId !== profileId || result.screenId !== screenId || result.screen?.id !== screenId || !Array.isArray(result.widgets) || !result.revision) throw new Error("Respuesta de widgets fuera de la pantalla solicitada.");
      widgets = result.widgets; screen = result.screen;
      root.hidden = !widgets.length; if (empty) empty.hidden = Boolean(widgets.length);
      for (const widget of widgets) {
        const card = document.createElement("article"); card.className = "mfd-widget";
        card.dataset.widgetId = widget.id;
        card.dataset.accent = widget.visual?.accent || "theme";
        card.dataset.presentation = widget.visual?.presentation || "standard";
        root.append(card); cards.set(widget.id, card);
        const ui = createWidgetUi({ document, root: card, alive });
        resources.push({ dispose: () => ui.dispose() });
        try {
          const type = registry.resolve(widget);
          if (widget.dataError) throw new Error(widget.dataError);
          const scope = Object.freeze({ profileId, screenId, widgetId: widget.id });
          const definition = screen.widgets.find((entry) => entry.id === widget.id);
          if (factoryScreen && !["operations-checklist", "manual-data-display"].includes(widget.kind)
              && !type.capabilities.includes("read-telemetry") && !type.capabilities.includes("read-market")) throw Error("Control no disponible en cabina de fábrica.");
          const session = !type.capabilities.includes("read-data") ? null : factoryScreen ? factorySession(scope)
            : createDataSession({ scope, definition, datum: widget.datum, revision: result.revision, readData, writeData, alive });
          const instance = type.capabilities.includes("read-telemetry") || type.capabilities.includes("read-market")
            ? type.mount({ root: card, widget, ui, alive, subscribeTelemetry, session, confirm,
                missions: widget.kind === "telemetry-mission" && result.revision !== "local-preview" ? missions : undefined,
                readMarket: (widget.kind === "mining-computer" || type.capabilities.includes("read-market")) && result.revision !== "local-preview" ? readMarket : undefined,
                temporary: Boolean(factoryScreen) || result.revision === "local-preview",
                preview: result.revision === "local-preview",
                sessionFor: create => sessionFor(scope, widget.config, create) })
            : type.mount({ root: card, widget, ui, alive, session, execute, executionContext, confirm });
          resources.push({ blocked: () => session?.pending || instance?.dirty, dispose: () => instance?.dispose?.(), updateContext: () => {
            try { instance?.updateContext?.(); }
            catch (error) { card.dataset.state = "error"; ui.status().set(error.message, "error"); }
          } });
        } catch (error) {
          ui.dispose(); card.replaceChildren(); card.dataset.state = "error";
          ui.header(`WIDGET // ${widget.id}`); ui.status().set(error.message, "error");
        }
      }
      renderLayout(variant);
    } catch (error) {
      if (!alive()) return;
      if (summary) summary.textContent = `Widgets no disponibles: ${error.message}. DECK sigue operativo.`;
    }
  }
  return { mount, unmount: clear, renderLayout,
    get busyForNavigation() { return resources.some(resource => resource.blocked?.()); },
    updateContext() { if (active) for (const resource of resources) resource.updateContext?.(); },
  };
}
