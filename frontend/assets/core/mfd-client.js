// Shared transport, explicit draft revisions; all execution remains ActionClient.
export function createMfdClient({ requestJson }) {
  function screenPath({ profileId, screenId }) {
    return `/api/mfd/profiles/${encodeURIComponent(profileId)}/screens/${encodeURIComponent(screenId)}`;
  }
  function dataPath(scope) { return `${screenPath(scope)}/widgets/${encodeURIComponent(scope.widgetId)}/data`; }
  return {
    missions: {
      positions: (system, refresh, signal) => requestJson("/api/mfd/atlas/" + encodeURIComponent(system) + (refresh ? "?refresh=true" : ""), {
        signal, cache: "no-store", mode: "same-origin", headers: { "X-Nova-Mission": "collector" },
      }),
      read: signal => requestJson("/api/mfd/missions", {
        signal, cache: "no-store", mode: "same-origin", headers: { "X-Nova-Mission": "collector" },
      }),
      geography: (system, signal) => requestJson("/api/mfd/geography/" + encodeURIComponent(system), {
        signal, cache: "no-store", mode: "same-origin", headers: { "X-Nova-Mission": "collector" },
      }),
      edit: (change, signal) => requestJson("/api/mfd/missions", {
        method: "POST", signal, mode: "same-origin", body: JSON.stringify(change),
        headers: { "Content-Type": "application/json", "X-Nova-Mission": "collector" },
      }),
    },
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
