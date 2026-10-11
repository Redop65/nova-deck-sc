// Each widget retains the revision captured with its draft. No retries or silent
// refresh after conflict. Another widget's save cannot bless this stale draft.
export function createDataSession({ scope, definition, datum, revision, readData, writeData, alive }) {
  let current = { datum, revision }, pending = false;
  function check(result) {
    if (result.profileId !== scope.profileId || result.screenId !== scope.screenId || result.widgetId !== scope.widgetId || !result.revision) throw new Error("Respuesta de datos fuera del widget solicitado.");
    if (JSON.stringify(result.definition) !== JSON.stringify(definition)) throw new Error("La definición del widget cambió. Usa RELOAD MFD para revisar la nueva configuración; el borrador no se reintentará.");
  }
  return {
    snapshot: () => ({ ...current }),
    get pending() { return pending; },
    async save(value, extra = {}) {
      if (!alive()) throw new Error("El widget ya no está activo.");
      if (pending) throw new Error("Hay un guardado pendiente.");
      pending = true;
      const captured = current.revision;
      try {
        const result = await writeData(scope, { value, ...extra }, captured);
        check(result);
        if (alive()) current = { datum: result.datum, revision: result.revision };
        return result;
      } finally { pending = false; }
    },
    async reload() {
      if (!alive() || pending) throw new Error("No se puede recargar durante una operación pendiente.");
      pending = true;
      try {
        const result = await readData(scope); check(result);
        if (alive()) current = { datum: result.datum, revision: result.revision };
        return result;
      } finally { pending = false; }
    },
  };
}
