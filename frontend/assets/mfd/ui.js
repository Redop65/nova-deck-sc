export const sourceLabels = Object.freeze({ manual: "MANUAL", observed: "OBSERVADO", calculated: "CALCULADO", simulated: "SIMULADO", unavailable: "NO DISPONIBLE" });

export function createWidgetUi({ document, root, alive }) {
  const disposers = [];
  function node(tag, className = "", text = "") {
    const element = document.createElement(tag);
    element.className = className; element.textContent = text;
    return element;
  }
  function listen(element, event, callback) {
    const guarded = async (...args) => {
      if (!alive()) return;
      try { return await callback(...args); }
      catch (error) {
        if (!alive()) return;
        const detail = node("p", "mfd-widget-status", error.message);
        detail.dataset.state = "error"; detail.setAttribute("role", "status"); root.append(detail);
      }
    };
    element.addEventListener(event, guarded);
    disposers.push(() => element.removeEventListener(event, guarded));
  }
  function button(text, callback) {
    const element = node("button", "mfd-widget-control", text); element.type = "button";
    listen(element, "click", callback); return element;
  }
  function header(title, description = "") {
    const container = node("header", "mfd-widget-header");
    container.append(node("h2", "", title));
    if (description) container.append(node("p", "", description));
    root.append(container);
  }
  function status() {
    const element = node("p", "mfd-widget-status");
    element.setAttribute("role", "status"); element.setAttribute("aria-live", "polite");
    root.append(element);
    return { element, set(text, state = "idle") { if (alive()) { element.textContent = text; element.dataset.state = state; } } };
  }
  function provenance(record) {
    const source = sourceLabels[record?.source] || sourceLabels.unavailable;
    return `${source} // ${record?.updatedAt || "Sin dato guardado"}${record?.provenance ? ` · ${record.provenance}` : ""}`;
  }
  return { node, listen, button, header, status, provenance, dispose() { for (const cleanup of disposers.splice(0)) cleanup(); } };
}
