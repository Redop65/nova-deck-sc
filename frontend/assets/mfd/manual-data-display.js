export function parseManualValue(text, config) {
  const normalized = String(text).trim().replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) throw new Error("Ingresa un número válido; no se aceptan fórmulas.");
  const value = Number(normalized);
  if (!Number.isFinite(value)) throw new Error("El valor debe ser finito.");
  if (config.minimum != null && value < config.minimum) throw new Error(`Mínimo: ${config.minimum}`);
  if (config.maximum != null && value > config.maximum) throw new Error(`Máximo: ${config.maximum}`);
  const fraction = normalized.split(".")[1]?.replace(/0+$/, "") || "";
  if (fraction.length > config.precision) throw new Error(`Usa como máximo ${config.precision} decimales.`);
  return value;
}

export const manualDataDisplay = Object.freeze({
  kind: "manual-data-display", version: 1, minimum: { columns: 3, rows: 3, width: 240, height: 200 },
  capabilities: ["read-data", "write-manual"], dataSource: "manual",
  validate(config) { if (!config?.label || !Number.isInteger(config.precision) || config.precision < 0 || config.precision > 6) throw new Error("Valor manual inválido."); },
  mount({ root, widget, ui, alive, session, confirm }) {
    const config = widget.config;
    ui.header(config.label, `${config.description ? `${config.description} · ` : ""}Entrada manual // No es telemetría del juego`);
    const form = ui.node("form", "mfd-manual-form"), label = ui.node("label", "", config.unit ? `Valor (${config.unit})` : "Valor");
    const input = ui.node("input"); input.type = "text"; input.inputMode = "decimal";
    input.maxLength = 40; input.autocomplete = "off"; input.setAttribute("aria-label", config.label);
    label.append(input); form.append(label); root.append(form);
    const provenance = ui.node("p", "mfd-widget-provenance"); root.append(provenance);
    const status = ui.status(); let dirty = false;
    ui.listen(input, "input", () => { dirty = true; status.set("Valor manual sin guardar."); });
    function render(record) {
      input.value = record?.source === "unavailable" || record?.value == null ? "" : String(record.value);
      input.placeholder = "Sin dato disponible"; provenance.textContent = ui.provenance(record); dirty = false;
    }
    function busy(enabled) { input.disabled = enabled; saveButton.disabled = enabled; reloadButton.disabled = enabled; }
    async function save() {
      if (session.pending) return;
      let value;
      try { value = parseManualValue(input.value, config); } catch (error) { status.set(error.message, "error"); return; }
      busy(true); status.set("Guardando…");
      try { const result = await session.save(value); if (alive()) { render(result.datum); status.set("Valor MANUAL guardado.", "success"); } }
      catch (error) { status.set(`${error.message} Se conserva el borrador; recarga explícitamente antes de volver a guardar.`, "error"); }
      finally { if (alive()) busy(false); }
    }
    const saveButton = ui.button("GUARDAR", save);
    const reloadButton = ui.button("RECARGAR DATOS", async () => {
      if (session.pending || (dirty && !confirm("¿Descartar el borrador y cargar el valor guardado?"))) return;
      busy(true);
      try { const result = await session.reload(); if (alive()) { render(result.datum); status.set("Datos recargados."); } }
      catch (error) { status.set(error.message, "error"); }
      finally { if (alive()) busy(false); }
    });
    form.append(saveButton, reloadButton);
    ui.listen(form, "submit", (event) => { event.preventDefault(); void save(); });
    render(session.snapshot().datum);
    return {};
  },
});
