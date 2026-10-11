// Deliberately accepts NO transport/executor. Every preview operation is in memory.
export function createLocalPreview(draft, screenId) {
  const runtime = draft.runtime(screenId), records = new Map();
  function response(scope) {
    const definition = runtime.screen.widgets.find((w) => w.id === scope.widgetId);
    if (scope.profileId !== runtime.profileId || scope.screenId !== screenId || !definition) throw new Error("Vista previa fuera de ámbito.");
    return { ...scope, definition, datum: records.get(scope.widgetId) || null, revision: "local-preview" };
  }
  return {
    loadRuntime: async () => runtime,
    executionContext: () => ({ testMode: true, editing: true, preview: true }),
    execute: async (ref) => ({ button: ref.buttonId, test_mode: true, message: "Simulación local; no enviada al servidor" }),
    readData: async (scope) => response(scope),
    writeData: async (scope, payload) => {
      response(scope);
      records.set(scope.widgetId, { source: "simulated", value: payload.value, updatedAt: new Date().toISOString(), provenance: "Vista previa local; no guardada en configuración ni datos operacionales" });
      return response(scope);
    },
  };
}
