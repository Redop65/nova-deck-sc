import { createDesignerDraft, designerVariants } from "./designer-draft.js";
import { createLayoutRenderer } from "./layout-renderer.js";
import { createWidgetHost } from "./host.js";
import { thresholds, priorities } from "./warning-engine.js";
import { createLocalPreview } from "./local-preview.js";

const variantLabels = Object.freeze({ "phone-portrait": "Phone Portrait", "phone-landscape": "Phone Landscape", "tablet-portrait": "Tablet Portrait", "tablet-landscape": "Tablet Landscape", desktop: "Desktop" });
const previewWidths = Object.freeze({ "phone-portrait": 390, "phone-landscape": 844, "tablet-portrait": 768, "tablet-landscape": 1024, desktop: 1280 });
const designColumnWidth = 72; // Three columns + gaps keep the 240px widget minimum.

export function createMfdDesigner({ root, document, client, getProfiles, confirm = () => false, onClose = () => {}, makeId, templates }) {
  let draft = null, active = false, opened = false, busy = false, screenId = null, widgetId = null, variant = "desktop", preview = false;
  let previewHost = null, generation = 0, message = "", error = false, comparison = null;
  let templating = false;
  const disposers = [];
  function clear() { previewHost?.unmount(); previewHost = null; for (const dispose of disposers.splice(0)) dispose(); root.replaceChildren(); }
  function node(tag, text = "", className = "") { const n = document.createElement(tag); n.textContent = text; n.className = className; return n; }
  function listen(element, event, callback) {
    const guarded = async (e) => {
      if (!active || busy) return;
      try { return await callback(e); }
      catch (exc) { show(exc.message, true); }
    };
    element.addEventListener(event, guarded); disposers.push(() => element.removeEventListener(event, guarded));
  }
  function button(label, action, parent, title = "") {
    const b = node("button", label, "mfd-design-control"); b.type = "button"; b.disabled = busy; b.title = title;
    listen(b, "click", action); parent?.append(b); return b;
  }
  function field(parent, label, value, change, { type = "text", options, maxLength = 120 } = {}) {
    const wrap = node("label", "", "mfd-design-field"); wrap.append(node("span", label));
    const input = node(options ? "select" : "input");
    if (options) for (const item of options) { const o = node("option", item.name); o.value = item.id; input.append(o); }
    else { input.type = type; input.maxLength = maxLength; if (type === "number") input.step = "any"; }
    input.value = value == null ? "" : String(value); input.disabled = busy; input.setAttribute("aria-label", label);
    listen(input, options ? "change" : "input", async () => { await change(input.value); updateState(); });
    wrap.append(input); parent.append(wrap); return input;
  }
  function show(text, bad = false) {
    message = text; error = bad; const target = root.querySelector?.('[data-role="status"]');
    if (target) { target.textContent = message; target.dataset.state = bad ? "error" : "idle"; }
  }
  function updateState() {
    const target = root.querySelector?.('[data-role="dirty"]');
    if (target) target.textContent = draft?.dirty ? "BORRADOR LOCAL · SIN GUARDAR" : "DISEÑO GUARDADO";
    const invalid = root.querySelector?.('[data-role="validation"]');
    if (invalid) invalid.textContent = draft?.errors().join("\n") || "Cinco variantes completas // validación final al guardar";
  }
  function selectedScreen() { return draft?.profile.screens.find((s) => s.id === screenId); }
  function selectedWidget() { return selectedScreen()?.widgets.find((w) => w.id === widgetId); }
  function recordWarning(sid, wid) {
    const count = draft.records(sid, wid).length;
    return count ? `\nContiene ${count} registro(s) operativo(s). Al guardar se pedirá confirmación y se conservarán archivados, con un backup previo. No se borra nada ahora.` : "\nSolo se modifica el borrador. El guardado crea un backup previo.";
  }
  function mutate(operation) { operation(); comparison = null; render(); }
  async function load(profileId) {
    const ticket = ++generation;
    busy = true; show("Cargando diseño…"); render();
    try {
      const result = await client.load(profileId);
      if (ticket !== generation) return;
      if (result.profileId !== profileId || result.profile?.id !== profileId || !result.revision) throw new Error("Diseño fuera del perfil solicitado.");
      draft = createDesignerDraft(result, { makeId }); screenId = draft.profile.initialScreenId || draft.profile.screens[0]?.id || null;
      widgetId = null; preview = false; comparison = null; message = "Borrador local // sin ejecución de acciones"; error = false;
    } catch (exc) { if (ticket === generation) show(exc.message, true); }
    finally { if (ticket === generation) { busy = false; render(); } }
  }
  async function reload() {
    if (draft?.dirty && !confirm("¿Descartar todo el borrador local y recuperar el diseño actual del servidor? No hay fusión automática.")) return;
    await load(draft?.profile.id || getProfiles()[0]?.id);
  }
  async function review() {
    if (!draft) return;
    const result = await client.load(draft.profile.id);
    if (result.profileId !== draft.profile.id) throw new Error("Respuesta de otro perfil.");
    comparison = { profile: result.profile, revision: result.revision };
    message = "Comparación de solo lectura. El borrador y su revisión original se conservan. RECUPERAR GUARDADO descarta el borrador explícitamente.";
    render();
  }
  async function save() {
    if (!draft || busy) return;
    const errors = draft.errors();
    if (errors.length) { show(errors.join("\n"), true); return; }
    const profileId = draft.profile.id, payload = draft.payload(), revision = draft.revision;
    busy = true; message = "Validando diseño y datos operacionales…"; error = false; render();
    try {
      const result = await client.validate(profileId, payload, revision);
      const effects = result.effects || [], warnings = result.warnings || [];
      if (effects.length || warnings.length) {
        const detail = effects.map((e) => `${e.screenId}/${e.widgetId || "pantalla"}: ${e.reason}`).concat(warnings).join("\n");
        if (!confirm(`Revisar antes de guardar:\n${detail}\n\nLos datos afectados se archivarán, no se convertirán ni copiarán. Se creará un backup privado previo. ¿Guardar?`)) { message = "Guardado cancelado. El borrador local se conserva."; return; }
      }
      const saved = await client.save(profileId, { ...payload, confirmations: effects.map((e) => e.key) }, revision);
      if (saved.profileId !== profileId || !saved.revision) throw new Error("Respuesta de guardado fuera del perfil.");
      draft = createDesignerDraft(saved, { makeId }); comparison = null;
      message = `DISEÑO GUARDADO // Backup: ${saved.local_backup || "creado"} · ${saved.archived || 0} dato(s) archivado(s)`;
      error = false;
    } catch (exc) { message = `${exc.message}\nEl borrador se conserva. Usa REVISAR ACTUAL para comparar; no se sobrescribirá ni reintentará automáticamente.`; error = true; }
    finally { busy = false; render(); }
  }
  function close() { if (busy) return; active = false; opened = false; ++generation; clear(); root.hidden = true; onClose(); }
  function library(parent) {
    parent.append(node("h2", "WIDGET LIBRARY"));
    for (const type of draft.types) {
      if (type.kind === "mining-computer") parent.append(node("h2", "MINERÍA"));
      if (type.kind === "salvage-computer") parent.append(node("h2", "SALVAGE Y LOGÍSTICA"));
      if (type.kind === "telemetry-flight") parent.append(node("h2", "TELEMETRÍA // 7B"));
      if (type.kind === "telemetry-pfd") parent.append(node("h2", "INSTRUMENTOS DE VUELO"));
      if (type.kind === "telemetry-mission") parent.append(node("h2", "MISSION CONTROL"));
      if (type.kind === "master-warning") parent.append(node("h2", "ALERTAS"));
      const tile = node("section", "", "mfd-design-library-item");
      tile.append(node("strong", `${type.icon} ${type.name}`), node("p", type.description), node("small", `${type.recommended.width} × ${type.recommended.height} · mínimo ${type.minimum.columns} × ${type.minimum.rows}`));
      const add = button("+ AGREGAR", () => mutate(() => { widgetId = draft.addWidget(screenId, type.kind); }), tile);
      add.disabled ||= !selectedScreen(); parent.append(tile);
    }
    parent.append(node("small", "Tipos registrados en código. El JSON no puede ejecutar plugins ni JavaScript."));
  }
  function screenTools(parent) {
    const s = selectedScreen(), toolbar = node("div", "", "mfd-design-row");
    button("+ PANTALLA", () => mutate(() => { screenId = draft.createScreen(); widgetId = null; }), toolbar);
    if (s) {
      button("DUPLICAR PANTALLA", () => mutate(() => { screenId = draft.duplicateScreen(s.id); widgetId = null; message = "Copia de definiciones con IDs nuevos; no copia progreso ni valores."; }), toolbar);
      button("ELIMINAR PANTALLA", () => {
        if (confirm(`¿Eliminar «${s.name}» del borrador?${recordWarning(s.id)}`)) mutate(() => { draft.deleteScreen(s.id); screenId = draft.profile.screens[0]?.id || null; widgetId = null; });
      }, toolbar);
      button("PANTALLA ↑", () => mutate(() => draft.reorderScreen(s.id, -1)), toolbar);
      button("PANTALLA ↓", () => mutate(() => draft.reorderScreen(s.id, 1)), toolbar);
    }
    parent.append(toolbar);
    if (!s) return;
    const fields = node("div", "", "mfd-design-fields");
    field(fields, "Nombre de pantalla", s.name, (value) => { s.name = value; });
    field(fields, "Descripción de pantalla", s.description, (value) => { s.description = value; }, { maxLength: 500 });
    field(fields, "Pantalla inicial del perfil", draft.profile.initialScreenId || "", (value) => draft.setInitial(value), { options: [{ id: "", name: "Primera disponible" }, ...draft.profile.screens] });
    field(fields, "Acento de pantalla", s.visual?.accent || "theme", (value) => { s.visual ||= {}; s.visual.accent = value; }, { options: ["theme", "cyan", "amber"].map((id) => ({ id, name: id })) });
    parent.append(fields);
    const grid = s.layouts[variant], controls = node("div", "", "mfd-design-row"); let columns = grid?.columns || 12, rows = grid?.rows || 12;
    field(controls, "Columnas", columns, (value) => { columns = Number(value); }, { type: "number" });
    field(controls, "Filas", rows, (value) => { rows = Number(value); }, { type: "number" });
    button("APLICAR GRILLA", () => mutate(() => draft.grid(s.id, variant, columns, rows)), controls);
    button("UBICACIÓN SEGURA", () => mutate(() => { draft.repair(s.id, variant); message = `Reparado ${variant}. Las otras variantes no cambian.`; }), controls);
    parent.append(controls);
  }
  function properties(parent) {
    const w = selectedWidget(); parent.append(node("h2", "PROPERTIES"));
    if (!w) { parent.append(node("p", "Selecciona una tarjeta para editar. En celular, utiliza las flechas y los controles de tamaño.")); return; }
    parent.append(node("small", `${w.kind} // ${w.id}`));
    field(parent, "Tipo del widget", w.kind, (kind) => {
      if (kind === w.kind) return;
      if (confirm(`¿Cambiar el tipo? Se reinicia su definición específica, pero se conserva el ID. Revisa las cinco variantes y los datos afectados antes de guardar.${recordWarning(screenId, w.id)}`)) mutate(() => draft.changeKind(screenId, w.id, kind));
      else render();
    }, { options: draft.types.map((type) => ({ id: type.kind, name: type.name })) });
    const c = w.config;
    if (!c || typeof c !== "object" || Array.isArray(c)) { parent.append(node("p", "Configuración de widget inválida. Elimina esta definición y agrega un tipo registrado.")); }
    else {
      const key = w.kind === "manual-data-display" ? "label" : "title";
      field(parent, "Nombre del widget", c[key] || "", (value) => { c[key] = value; });
      field(parent, "Descripción del widget", c.description || "", (value) => { c.description = value; }, { maxLength: 500 });
      w.visual ||= { accent: "theme", presentation: "standard" };
      field(parent, "Acento", w.visual.accent, (value) => { w.visual.accent = value; }, { options: ["theme", "cyan", "amber"].map((id) => ({ id, name: id })) });
      field(parent, "Presentación", w.visual.presentation, (value) => { w.visual.presentation = value; }, { options: ["standard", "compact", "large"].map((id) => ({ id, name: id })) });
      if (w.kind === "action-group") {
        if (c.actions == null || (Array.isArray(c.actions) && c.actions.every((a) => a && typeof a.button_id === "string" && typeof a.profile_id === "string"))) actionProperties(parent, w);
        else parent.append(node("p", "Referencias mal formadas. Elimina y recrea este widget; los vecinos siguen editables."));
      }
      if (w.kind === "operations-checklist") {
        if (Array.isArray(c.steps) && c.steps.every((s) => s && typeof s.id === "string" && typeof s.label === "string")) checklistProperties(parent, w);
        else parent.append(node("p", "Pasos mal formados. Elimina y recrea este widget; se protegerán los datos originales al guardar."));
      }
      if (w.kind === "master-warning") {
        field(parent, "Prioridad por nave", c.priority ?? "auto", value => { c.priority = value; },
          { options: priorities.map(id => ({ id, name: id === "auto" ? "AUTO · Nave detectada" : id === "standard" ? "Estándar" : id.toUpperCase() })) });
        parent.append(node("p", "A igual gravedad se priorizan los sistemas de la nave. Avisar por debajo de:", "mfd-design-hint"));
        for (const [id, [label, limit]] of Object.entries(thresholds)) {
          const input = field(parent, label + " (%)", c[id] ?? limit, value => { c[id] = value === "" ? null : Number(value); }, { type: "number" });
          input.min = "1"; input.max = "100"; input.step = "1";
        }
      }
      if (w.kind === "manual-data-display") {
        if (draft.types.find((t) => t.kind === w.kind)?.supportedVersions?.includes(2)) field(parent, "Formato manual", c.valueType || "number", (value) => {
          if (value === (c.valueType || "number")) return;
          if (confirm(`¿Cambiar el formato manual? Se usa la versión explícita 2 del widget. No se convierten datos ni se modifican layouts.${recordWarning(screenId, w.id)}`)) mutate(() => draft.manualFormat(screenId, w.id, value)); else render();
        }, { options: [{ id: "number", name: "Número" }, { id: "text", name: "Texto / observaciones" }] });
        if (c.valueType === "text") field(parent, "Máximo de caracteres (1–2000)", c.maxLength, (value) => { c.maxLength = Number(value); }, { type: "number" });
        else {
        field(parent, "Unidad", c.unit || "", (value) => { c.unit = value; }, { maxLength: 80 });
        field(parent, "Precisión (0–6)", c.precision, (value) => { c.precision = value === "" ? null : Number(value); }, { type: "number" });
        for (const [key, label] of [["minimum", "Valor mínimo (vacío = sin límite)"], ["maximum", "Valor máximo (vacío = sin límite)"]]) field(parent, label, c[key], (value) => { c[key] = value.trim() ? Number(value) : null; }, { type: "number" });
        }
      }
    }
    const grid = selectedScreen().layouts[variant], p = grid?.items.find((item) => item.widgetId === w.id);
    const geometry = node("div", "", "mfd-design-fields");
    if (p) {
      const next = { x: p.x, y: p.y, width: p.width, height: p.height };
      for (const [key, label] of [["x", "X"], ["y", "Y"], ["width", "Ancho"], ["height", "Alto"]]) field(geometry, label, p[key], (value) => { next[key] = Number(value); }, { type: "number" });
      button("APLICAR POSICIÓN", () => mutate(() => draft.geometry(screenId, w.id, variant, next)), geometry);
      const touch = node("div", "", "mfd-design-touch");
      for (const [label, key, delta] of [["←", "x", -1], ["↑", "y", -1], ["↓", "y", 1], ["→", "x", 1], ["ANCHO −", "width", -1], ["ANCHO +", "width", 1], ["ALTO −", "height", -1], ["ALTO +", "height", 1]]) button(label, () => mutate(() => draft.geometry(screenId, w.id, variant, { x: p.x, y: p.y, width: p.width, height: p.height, [key]: p[key] + delta })), touch, `Cambiar ${key} ${delta}`);
      parent.append(geometry, touch);
    } else parent.append(node("p", "Sin posición válida: utiliza UBICACIÓN SEGURA."));
    const instrument = draft.types.find(t => t.kind === w.kind)?.dataSource === "telemetry";
    parent.append(node("p", instrument
      ? "Solo lectura. La vista previa usa datos ficticios. Se guarda el diseño, nunca las lecturas."
      : "Los datos manuales y el progreso no son parte de la definición. Duplicar crea un widget vacío; cambiar textos conserva IDs.", "mfd-design-hint"));
    button("DUPLICAR WIDGET", () => mutate(() => { widgetId = draft.duplicateWidget(screenId, w.id); message = "Widget duplicado sin datos operacionales."; }), parent);
    button("ELIMINAR WIDGET", () => { if (confirm(`¿Eliminar este widget del borrador?${recordWarning(screenId, w.id)}`)) mutate(() => { draft.deleteWidget(screenId, w.id); widgetId = null; }); }, parent);
  }
  function actionProperties(parent, w) {
    w.config.actions ||= [];
    parent.append(node("h3", "REFERENCIAS DECK"));
    const selected = node("div", "", "mfd-design-actions"); parent.append(selected);
    for (const ref of w.config.actions) {
      const action = draft.actions.find((a) => a.profile_id === ref.profile_id && a.button_id === ref.button_id);
      const row = node("div", "", "mfd-design-row");
      row.append(node("span", `${action?.label || ref.button_id}${action?.error || !action ? ` · ⚠ ${action?.error || "Inexistente / otro perfil"}` : ""}`));
      button("QUITAR", () => mutate(() => { w.config.actions = w.config.actions.filter((a) => a !== ref); }), row); selected.append(row);
    }
    const results = node("div", "", "mfd-design-action-results");
    function search(text) {
      // Remove previous search listeners as well as DOM nodes; never accumulate.
      for (const dispose of searchDisposers.splice(0)) dispose(); results.replaceChildren();
      for (const action of draft.actions.filter((a) => `${a.label} ${a.page}`.toLowerCase().includes(text.toLowerCase()))) {
        const selected = w.config.actions.some((ref) => ref.profile_id === action.profile_id && ref.button_id === action.button_id);
        const b = node("button", `${selected ? "✓" : "+"} ${action.label} · ${action.page}${action.error ? ` · ⚠ ${action.error}` : ""}`, "mfd-design-control");
        b.type = "button"; b.disabled = busy || selected || w.config.actions.length >= 40;
        const click = () => { if (!active || busy || b.disabled) return; mutate(() => { w.config.actions.push({ profile_id: action.profile_id, button_id: action.button_id }); }); };
        b.addEventListener("click", click); searchDisposers.push(() => b.removeEventListener("click", click)); results.append(b);
      }
    }
    const searchDisposers = []; disposers.push(() => { for (const dispose of searchDisposers.splice(0)) dispose(); });
    field(parent, "Buscar acción por nombre", "", search); parent.append(results); search("");
  }
  function checklistProperties(parent, w) {
    parent.append(node("h3", "PASOS // IDs ESTABLES"));
    for (const step of w.config.steps || []) {
      const row = node("div", "", "mfd-design-step"); field(row, `Paso ${step.id}`, step.label, (value) => { step.label = value; });
      const controls = node("div", "", "mfd-design-row");
      button("PASO ↑", () => mutate(() => draft.reorderStep(screenId, w.id, step.id, -1)), controls);
      button("PASO ↓", () => mutate(() => draft.reorderStep(screenId, w.id, step.id, 1)), controls);
      button("BORRAR PASO", () => { if (confirm(`¿Quitar «${step.label}»? Si tiene progreso guardado, se archivará el original al confirmar el guardado.`)) mutate(() => draft.deleteStep(screenId, w.id, step.id)); }, controls);
      row.append(controls); parent.append(row);
    }
    button("+ PASO", () => mutate(() => draft.addStep(screenId, w.id)), parent);
  }
  function pointer(handle, card, canvas, grid, item, resize, guides) {
    // Mouse only. Touch always retains native scrolling and explicit controls.
    let start = null;
    listen(handle, "pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || !handle.setPointerCapture) return;
      e.preventDefault(); handle.setPointerCapture(e.pointerId);
      start = { x: e.clientX, y: e.clientY, pointerId: e.pointerId, values: null };
      card.dataset.dragging = "true";
    });
    listen(handle, "pointermove", (e) => {
      if (!start || e.pointerId !== start.pointerId) return;
      const cell = (canvas.clientWidth + 12) / grid.columns;
      const dx = Math.round((e.clientX - start.x) / cell), dy = Math.round((e.clientY - start.y) / 76);
      const values = { x: item.x, y: item.y, width: item.width, height: item.height };
      if (resize) { values.width += dx; values.height += dy; } else { values.x += dx; values.y += dy; }
      start.values = values; card.style.transform = resize ? "" : `translate(${dx * cell}px, ${dy * 76}px)`;
      const valid = draft.canPlace(screenId, item.widgetId, variant, values); card.dataset.invalid = String(!valid);
      if (resize && valid) { card.style.width = `${values.width * cell - 12}px`; card.style.height = `${values.height * 76 - 12}px`; }
      guides[0].hidden = false; guides[1].hidden = false;
      guides[0].style.left = `${(resize ? values.x + values.width : values.x) * cell}px`;
      guides[1].style.top = `${(resize ? values.y + values.height : values.y) * 76}px`;
      card.title = `X ${values.x} / Y ${values.y} · ${values.width} × ${values.height} · se valida al soltar`;
    });
    function cancel() { start = null; card.style.transform = ""; card.style.width = ""; card.style.height = ""; card.dataset.dragging = "false"; card.dataset.invalid = "false"; guides.forEach((guide) => { guide.hidden = true; }); }
    listen(handle, "pointercancel", cancel); listen(handle, "lostpointercapture", cancel);
    listen(handle, "pointerup", (e) => {
      if (!start || e.pointerId !== start.pointerId) return;
      const values = start.values; cancel();
      if (values) mutate(() => { draft.geometry(screenId, item.widgetId, variant, values); widgetId = item.widgetId; });
    });
  }
  function canvas(parent) {
    const s = selectedScreen(); if (!s) { parent.append(node("p", "Crea una pantalla para comenzar tu computadora auxiliar.")); return; }
    const frame = node("div", "", "mfd-design-canvas-scroll"), gridRoot = node("div", "", "mfd-design-canvas");
    const grid = s.layouts[variant], columns = grid?.columns || 1;
    const canvasWidth = Math.max(300, columns * designColumnWidth + (columns - 1) * 12);
    gridRoot.style.minWidth = `${canvasWidth}px`;
    gridRoot.style.minHeight = `${Math.min(120, grid?.rows || 12) * 76 - 12}px`;
    gridRoot.style.backgroundSize = `calc((100% + 12px) / ${columns}) 76px`;
    const cards = new Map(), widgets = s.widgets.map((w) => ({ ...w, minimum: draft.types.find((t) => t.kind === w.kind)?.minimum || { columns: 3, rows: 3, width: 240, height: 180 } }));
    const guides = [node("i", "", "mfd-design-guide-x"), node("i", "", "mfd-design-guide-y")]; guides.forEach((g) => { g.hidden = true; });
    for (const w of widgets) {
      const card = node("article", "", "mfd-design-card"); card.dataset.selected = String(w.id === widgetId); card.dataset.accent = w.visual?.accent || "theme";
      const p = grid?.items.find((item) => item.widgetId === w.id), select = button(w.config?.title || w.config?.label || w.id, () => mutate(() => { widgetId = w.id; }), card);
      select.className = "mfd-design-card-select";
      card.append(node("small", `${w.kind}\n${p ? `X ${p.x} / Y ${p.y} · ${p.width} × ${p.height}` : "⚠ Sin posición"}`), node("p", w.config?.description || "Definición local // sin ejecución"));
      if (p) {
        const tools = node("div", "", "mfd-design-row"), move = button("↔ MOVER", () => mutate(() => { widgetId = w.id; }), tools), size = button("↘ TAMAÑO", () => mutate(() => { widgetId = w.id; }), tools);
        move.title = "Mouse: arrastrar. Táctil: seleccionar y usar flechas."; size.title = "Mouse: arrastrar. Táctil: usar ANCHO / ALTO.";
        pointer(move, card, gridRoot, grid, p, false, guides); pointer(size, card, gridRoot, grid, p, true, guides); card.append(tools);
      }
      gridRoot.append(card); cards.set(w.id, card);
    }
    const plan = createLayoutRenderer({ root: gridRoot, getWidth: () => canvasWidth }).render(widgets, grid, cards);
    if (plan.fallback) parent.append(node("p", `⚠ ${plan.reason}. Se muestra un stack seguro; usa UBICACIÓN SEGURA antes de guardar.`, "mfd-design-warning"));
    gridRoot.append(...guides); frame.append(gridRoot); parent.append(frame);
  }
  function previewPanel(parent) {
    const s = selectedScreen(); if (!s) return;
    const scroll = node("div", "", "mfd-design-preview-scroll"), frame = node("div", "", "mfd-design-preview-frame mfd-workspace");
    frame.style.width = `${previewWidths[variant]}px`; frame.dataset.accent = s.visual?.accent || "theme";
    const status = node("p", "", "mfd-widget-summary"), root = node("div", "", "mfd-widget-grid");
    frame.append(status, root); scroll.append(frame); parent.append(scroll);
    previewHost = createWidgetHost({ root, summary: status, document, ...createLocalPreview(draft, s.id), confirm,
      getWidth: () => previewWidths[variant] - 24 });
    void previewHost.mount({ profileId: draft.profile.id, screenId: s.id, layoutVariant: variant });
  }
  function render() {
    clear(); if (!active) return;
    root.hidden = false;
    const header = node("header", "", "mfd-design-header"), actions = node("div", "", "mfd-design-row");
    header.append(node("small", "MFD // VISUAL DESIGNER"), node("h1", "Design your workspace"));
    const dirty = node("p", ""); dirty.dataset.role = "dirty"; header.append(dirty);
    button("GUARDAR DISEÑO", save, actions); button("DESCARTAR", () => { if (draft && (!draft.dirty || confirm("¿Descartar todos los cambios locales del perfil?"))) mutate(() => { draft.discard(); screenId = draft.profile.screens[0]?.id || null; widgetId = null; }); }, actions);
    button("RECUPERAR GUARDADO", reload, actions); button("REVISAR ACTUAL", review, actions);
    button(preview ? "VOLVER A EDITAR" : "VISTA PREVIA", () => mutate(() => { preview = !preview; }), actions);
    button("CERRAR EDITOR", close, actions); header.append(actions); root.append(header);
    if (templates) button("SHIP TEMPLATES", () => {
      if (draft?.dirty && !confirm("¿Descartar el borrador antes de abrir plantillas? La incorporación trabaja con el diseño guardado del servidor.")) return;
      draft?.discard(); templating = true; clear(); root.hidden = true; void templates.open(draft?.profile.id);
    }, actions);
    root.append(node("p", "EDIT / LOCAL PREVIEW // SIN TECLAS, MACROS NI OBS. Los valores de prueba son locales. AFK existente no se inicia ni detiene al navegar.", "mfd-design-safety"));
    const status = node("p", message, "mfd-design-status"); status.dataset.role = "status"; status.dataset.state = error ? "error" : "idle"; status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite"); root.append(status);
    if (!draft) return;
    const selectors = node("div", "", "mfd-design-fields");
    field(selectors, "Perfil de diseño", draft.profile.id, async (id) => {
      if (draft.dirty && !confirm("¿Descartar el borrador de este perfil antes de editar otra nave?")) { render(); return; }
      await load(id);
    }, { options: getProfiles() });
    field(selectors, "Pantalla de diseño", screenId || "", (id) => mutate(() => { screenId = id; widgetId = null; }), { options: draft.profile.screens.length ? draft.profile.screens : [{ id: "", name: "Sin pantallas" }] });
    field(selectors, "Variante independiente", variant, (value) => mutate(() => { variant = value; }), { options: designerVariants.map((id) => ({ id, name: variantLabels[id] })) });
    root.append(selectors);
    const screens = node("section", "", "mfd-design-screens"); screenTools(screens); root.append(screens);
    if (comparison) {
      const details = node("details", "", "mfd-design-comparison"); details.open = true;
      details.append(node("summary", "DISEÑO ACTUAL DEL SERVIDOR // solo lectura; no aplicado al borrador"), node("pre", JSON.stringify(comparison.profile, null, 2))); root.append(details);
    }
    const validation = node("p", "", "mfd-design-validation"); validation.dataset.role = "validation"; root.append(validation);
    const body = node("div", "", "mfd-design-body"), catalog = node("aside", "", "mfd-design-panel"), center = node("section", "", "mfd-design-stage"), props = node("aside", "", "mfd-design-panel");
    if (preview) { center.append(node("h2", `LOCAL PREVIEW // ${variantLabels[variant]}`), node("p", "Tamaño de referencia. Desplaza horizontalmente para inspeccionar; no se reducen los controles.")); previewPanel(center); body.append(center); body.dataset.preview = "true"; }
    else { library(catalog); center.append(node("h2", `GRID // ${variantLabels[variant]}`), node("p", "Snap lógico · Mouse: arrastra las asas · Táctil: selecciona y usa flechas / tamaño")); canvas(center); properties(props); body.append(catalog, center, props); }
    root.append(body); updateState();
  }
  return {
    get editing() { return opened; }, get draft() { return draft; }, get pending() { return busy; },
    async open(profileId, templateId) {
      active = true; opened = true;
      if (templateId && draft?.dirty) {
        render(); show("Hay un borrador pendiente. Guárdalo o descártalo antes de personalizar una cabina.", true); return;
      }
      if (!draft || templateId) await load(profileId); else render();
      if (active && templateId && !error && templates) {
        templating = true; clear(); root.hidden = true; await templates.open(profileId, templateId);
      }
    },
    resume() { active = true; if (templating) templates.resume(); else render(); },
    suspend() { active = false; clear(); templates?.suspend(); root.hidden = true; },
    returnFromTemplates(result) {
      templating = false; templates?.close();
      if (result) { draft = createDesignerDraft(result.design, { makeId }); screenId = result.screenIds[0]; widgetId = null; preview = false; comparison = null; message = `PLANTILLA INCORPORADA // Backup: ${result.local_backup}`; error = false; }
      render();
    },
    close, save, reload, review,
    selectScreen(id) { if (busy) return; draft.screen(id); screenId = id; widgetId = null; render(); },
    selectWidget(id) { if (busy) return; draft.widget(screenId, id); widgetId = id; render(); },
    selectVariant(id) { if (busy || !designerVariants.includes(id)) return; variant = id; render(); },
    togglePreview() { if (busy) return; preview = !preview; render(); },
  };
}
