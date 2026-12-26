// Shared transport, explicit draft revisions; all execution remains ActionClient.
export function createMfdClient({ requestJson }) {
  function screenPath({ profileId, screenId }) {
    return `/api/mfd/profiles/${encodeURIComponent(profileId)}/screens/${encodeURIComponent(screenId)}`;
  }
  function dataPath(scope) { return `${screenPath(scope)}/widgets/${encodeURIComponent(scope.widgetId)}/data`; }
  return {
    readMarket(signal, resource = "minerals") {
      return requestJson("/api/mfd/market/" + encodeURIComponent(resource), {
        signal, cache: "no-store", mode: "same-origin", headers: { "X-Nova-Market": "catalog" },
      });
    },
    readTelemetry(signal, kinds = [], flight = false, mining = false) {
      const params = kinds.map(kind => "instrument=" + encodeURIComponent(kind));
      if (flight) params.push("flight=1");
      if (mining) params.push("mining=1");
      const query = params.join("&");
      return requestJson("/api/mfd/telemetry" + (query ? "?" + query : ""), { signal, cache: "no-store", mode: "same-origin" });
    },
    loadRuntime: (scope) => requestJson(`${screenPath(scope)}/runtime`),
    readData: (scope) => requestJson(dataPath(scope)),
    writeData(scope, payload, revision) {
      if (typeof revision !== "string" || !revision.trim()) throw new Error("Falta la revisión del borrador MFD. Recarga sus datos antes de guardar.");
      return requestJson(dataPath(scope), {
        method: "PUT", revision, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
    },
  };
}
