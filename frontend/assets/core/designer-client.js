// Transport only. Draft revisions are captured at load, never silently refreshed.
export function createDesignerClient({ requestJson }) {
  const path = (id) => `/api/mfd/designer/profiles/${encodeURIComponent(id)}`;
  function write(id, payload, revision, validate) {
    if (typeof revision !== "string" || !revision.trim()) throw new Error("Falta revisión. Recupera el diseño guardado antes de guardar.");
    return requestJson(`${path(id)}${validate ? "/validate" : ""}`, {
      method: validate ? "POST" : "PUT", revision,
      headers: { "Content-Type": "application/json", "If-Match": revision }, body: JSON.stringify(payload),
    });
  }
  return { load: (id) => requestJson(path(id)),
    validate: (id, payload, revision) => write(id, payload, revision, true),
    save: (id, payload, revision) => write(id, payload, revision, false) };
}
