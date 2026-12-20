export const operationsChecklist = Object.freeze({
  kind: "operations-checklist", version: 1, minimum: { columns: 3, rows: 4, width: 240, height: 240 },
  capabilities: ["read-data", "write-manual", "reset-confirmed"], dataSource: "manual",
  validate(config) { if (!config?.title || !Array.isArray(config.steps) || !config.steps.length || new Set(config.steps.map((s) => s.id)).size !== config.steps.length) throw new Error("Checklist inválido."); },
  mount({ root, widget, ui, alive, session, confirm }) {
    ui.header(widget.config.title, widget.config.description);
    const progress = ui.node("p", "mfd-checklist-progress"), provenance = ui.node("p", "mfd-widget-provenance");
    const list = ui.node("ol", "mfd-checklist"); root.append(progress, list, provenance);
    const checks = new Map(); let dirty = false;
    function count() {
      const marked = [...checks.values()].filter((input) => input.checked).length;
      progress.textContent = `${marked} / ${checks.size} // CONFIRMACIONES MANUALES${dirty ? " · SIN GUARDAR" : ""}`;
    }
    for (const step of widget.config.steps) {
      const row = ui.node("li"), label = ui.node("label"), input = ui.node("input");
      input.type = "checkbox"; input.setAttribute("aria-label", step.label); checks.set(step.id, input);
      label.append(input, ui.node("span", "", step.label)); row.append(label); list.append(row);
      ui.listen(input, "change", () => { dirty = true; count(); });
    }
    const controls = ui.node("div", "mfd-widget-footer"); root.append(controls);
    const status = ui.status();
    function value() { return Object.fromEntries([...checks].map(([id, input]) => [id, Boolean(input.checked)])); }
    function render(record) {
      for (const [id, input] of checks) input.checked = record?.source !== "unavailable" && record?.value?.[id] === true;
      dirty = false; count(); provenance.textContent = ui.provenance(record);
    }
    function busy(enabled) { for (const input of checks.values()) input.disabled = enabled; for (const control of controls.children) control.disabled = enabled; }
    async function save(reset = false) {
      if (session.pending) return;
      if (reset && !confirm("¿Reiniciar todas las confirmaciones de este checklist?")) return;
      const proposed = reset ? Object.fromEntries([...checks.keys()].map((id) => [id, false])) : value();
      busy(true); status.set("Guardando…");
      try {
        const result = await session.save(proposed, { reset, confirmed: reset });
        if (!alive()) return;
        render(result.datum); status.set("Confirmaciones manuales guardadas.", "success");
      } catch (error) { status.set(`${error.message} El borrador se conserva. Recarga explícitamente para revisar cambios de otros dispositivos.`, "error"); }
      finally { if (alive()) busy(false); }
    }
    const saveButton = ui.button("GUARDAR", () => save());
    const resetButton = ui.button("REINICIAR", () => save(true));
    const reloadButton = ui.button("RECARGAR DATOS", async () => {
      if (session.pending || (dirty && !confirm("¿Descartar el borrador y cargar los datos guardados?"))) return;
      busy(true);
      try { const result = await session.reload(); if (alive()) { render(result.datum); status.set("Datos recargados."); } }
      catch (error) { status.set(error.message, "error"); }
      finally { if (alive()) busy(false); }
    });
    controls.append(saveButton, resetButton, reloadButton);
    render(session.snapshot().datum);
    return { get dirty() { return dirty; } };
  },
});
