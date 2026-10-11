export const actionGroup = Object.freeze({
  kind: "action-group", version: 1, minimum: { columns: 3, rows: 3, width: 240, height: 180 },
  capabilities: ["execute-reference"], dataSource: "command-feedback",
  validate(config) { if (!config?.title || !Array.isArray(config.actions) || !config.actions.length) throw new Error("Grupo de acciones inválido."); },
  mount({ root, widget, ui, alive, execute, executionContext }) {
    ui.header(widget.config.title, widget.config.description);
    const mode = ui.node("p", "mfd-widget-provenance");
    const controls = ui.node("div", "mfd-action-controls"); root.append(mode, controls);
    const status = ui.status();
    function safety() {
      // Missing context is fail-closed. Never infer live mode from navigation.
      let context;
      try { context = executionContext?.(); } catch { return true; }
      return !context || context.testMode !== false || Boolean(context.editing) || Boolean(context.preview);
    }
    function updateContext() { mode.textContent = safety() ? "TEST / PREVIEW // SOLO SIMULACIÓN" : "LIVE // ENVÍO DE COMANDOS; NO TELEMETRÍA"; }
    for (const reference of widget.actions || []) {
      let pending = false;
      const control = ui.button(reference.label, async () => {
        if (!alive() || reference.disabled || pending) return;
        pending = true; control.disabled = true; control.dataset.state = "pending";
        const ref = { profileId: reference.profile_id, buttonId: reference.button_id };
        const testMode = safety(); updateContext(); status.set("Enviando…");
        try {
          const result = await execute(ref, { testMode });
          if (!alive()) return;
          control.dataset.state = "success";
          status.set(`${result.test_mode ? "SIMULADO" : "COMANDO ENVIADO"} // ${result.button}. No confirma el estado de la nave.`, "success");
        } catch (error) {
          if (!alive()) return;
          control.dataset.state = "error"; status.set(error.message, "error");
        } finally {
          pending = false;
          if (alive()) control.disabled = Boolean(reference.disabled);
        }
      });
      control.disabled = Boolean(reference.disabled);
      control.setAttribute("aria-label", `${reference.label}${reference.error ? `: ${reference.error}` : ""}`);
      controls.append(control);
      if (reference.error) controls.append(ui.node("small", "mfd-widget-warning", `${reference.label}: ${reference.error}`));
    }
    updateContext();
    return { updateContext };
  },
});
