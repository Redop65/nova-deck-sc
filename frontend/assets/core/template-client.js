// Declarative template reads/writes only. Never imports an action executor.
export function createTemplateClient({ requestJson }) {
  function request(payload, revision, preview) {
    if (typeof revision !== "string" || !revision.trim()) throw new Error("Falta revisión. Recarga el catálogo y vuelve a previsualizar.");
    return requestJson(`/api/mfd/templates/reclaimer${preview ? "/preview" : ""}`, {
      method: preview ? "POST" : "PUT", revision,
      headers: { "Content-Type": "application/json", "If-Match": revision }, body: JSON.stringify(payload),
    });
  }
  return { load: () => requestJson("/api/mfd/templates"),
    preview: (payload, revision) => request(payload, revision, true),
    install: (payload, revision) => request(payload, revision, false) };
}
