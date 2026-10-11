// Shared transport. No retries, navigation state or output during import.
export function createApiClient({
  getRevision = () => null, onRevision = () => {},
  fetchImpl = (...args) => fetch(...args),
  makeHeaders = (init) => new Headers(init),
} = {}) {
  async function requestJson(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const changesConfig = ["POST", "PUT", "DELETE"].includes(method) &&
      (url === "/api/buttons" || url.startsWith("/api/buttons/") ||
        url === "/api/backup/import" || url === "/api/afk/settings" ||
        (method === "PUT" && url.startsWith("/api/mfd/")));
    const { revision, ...requestOptions } = options;
    if (changesConfig) {
      const headers = makeHeaders(options.headers || {});
      headers.set("If-Match", revision || getRevision() || "");
      requestOptions.headers = headers;
    }
    let response;
    try {
      response = await fetchImpl(url, requestOptions);
    } catch (error) {
      throw new Error(`No se pudo conectar con el servidor: ${error.message}`);
    }
    const raw = await response.text();
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error(`El servidor respondió con un formato inesperado (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      const detail = Array.isArray(body.detail) ? body.detail.map((item) => item.msg).join("; ") : body.detail;
      throw new Error(detail || `HTTP ${response.status}`);
    }
    if (changesConfig && body.revision) onRevision(body.revision);
    return body;
  }

  async function requestDownload(url) {
    const response = await fetchImpl(url);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || `HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || "nova-deck-backup.json";
    return { blob, filename };
  }

  return { requestJson, requestDownload };
}
