// Declarative template reads/writes only. Never imports an action executor.
export function createTemplateClient({ requestJson }) {
  function request(payload, revision, preview, templateId = "reclaimer") {
    if (typeof revision !== "string" || !revision.trim()) throw new Error("Falta revisión. Recarga el catálogo y vuelve a previsualizar.");
    if (typeof templateId !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(templateId)) throw new Error("Identificador de plantilla inválido.");
    return requestJson(`/api/mfd/templates/${templateId}${preview ? "/preview" : ""}`, {
      method: preview ? "POST" : "PUT", revision,
      headers: { "Content-Type": "application/json", "If-Match": revision }, body: JSON.stringify(payload),
    });
  }
  return { load: () => requestJson("/api/mfd/templates"),
    preview: (payload, revision, templateId) => request(payload, revision, true, templateId),
    install: (payload, revision, templateId) => request(payload, revision, false, templateId) };
}
