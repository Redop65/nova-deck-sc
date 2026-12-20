import { planLayout } from "./layout-renderer.js";
import { createWidgetRegistry } from "./registry.js";
import { defaults, validateWarning } from "./warning-engine.js";

const registered = new Set(createWidgetRegistry().catalogue().map(type => type.kind));

export const designerVariants = Object.freeze(["phone-portrait", "phone-landscape", "tablet-portrait", "tablet-landscape", "desktop"]);
const clone = (value) => JSON.parse(JSON.stringify(value));
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
let counter = 0;
function identifier(prefix) { return `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${++counter}-${Math.random().toString(36).slice(2, 8)}`}`; }

export function createDesignerDraft(snapshot, { makeId = identifier } = {}) {
  let base = clone(snapshot.profile), profile = clone(base);
  const types = new Map(snapshot.types.map((type) => [type.kind, type]));
  function screen(id) { const item = profile.screens.find((s) => s.id === id); if (!item) throw new Error("Selecciona una pantalla."); return item; }
  function widget(sid, wid) { const item = screen(sid).widgets.find((w) => w.id === wid); if (!item) throw new Error("Selecciona un widget."); return item; }
  function metadata(widgets) { return widgets.map((w) => ({ ...w, minimum: types.get(w.kind)?.minimum || { columns: 3, rows: 3, width: 240, height: 180 } })); }
  function placementValid(item, grid, others, minimum) {
    return [item.x, item.y, item.width, item.height].every(Number.isInteger) && item.x >= 0 && item.y >= 0
      && item.width >= minimum.columns && item.height >= minimum.rows && item.x + item.width <= grid.columns
      && item.y + item.height <= grid.rows && !others.some((other) => overlaps(item, other));
  }
  function safePlace(w, grid, occupied, suggested) {
    const type = types.get(w.kind), min = type?.minimum || { columns: 3, rows: 3 };
    const width = Math.min(grid.columns, Math.max(min.columns, suggested?.width || type?.recommended?.width || 4));
    const height = Math.max(min.rows, suggested?.height || type?.recommended?.height || 4);
    if (grid.columns < min.columns || width > 120 || height > 120) throw new Error("La grilla no permite el tamaño mínimo. Aumenta sus columnas.");
    for (let y = 0; y + height <= 120; y++) for (let x = 0; x + width <= grid.columns; x++) {
      const item = { widgetId: w.id, x, y, width, height };
      if (!occupied.some((other) => overlaps(item, other))) { grid.rows = Math.max(grid.rows, y + height); return item; }
    }
    throw new Error("No hay espacio seguro en 120 filas. Amplía la grilla o elimina otro widget.");
  }
  function newLayouts() {
    return Object.fromEntries(designerVariants.map((variant) => [variant, { columns: variant === "phone-portrait" ? 4 : variant === "tablet-portrait" ? 8 : 12, rows: 12, items: [] }]));
  }
  function newConfig(kind) {
    if (kind === "master-warning") return { title: "MASTER WARNING", description: "", priority: "auto", ...defaults };
    if (kind === "action-group") return { title: "Controles", description: "", actions: [] };
    if (kind === "operations-checklist") return { title: "Operaciones", description: "", steps: [{ id: makeId("step"), label: "Primer paso" }] };
    if (kind === "manual-data-display") return { label: "Dato manual", description: "", unit: "", precision: 2, minimum: null, maximum: null };
    return { title: types.get(kind).name, description: "" };
  }
  function addToLayouts(s, w) {
    // Work on a copy: a failure in the fifth variant cannot leave a partial draft.
    const layouts = clone(s.layouts);
    for (const variant of designerVariants) {
      layouts[variant] ||= newLayouts()[variant];
      const grid = layouts[variant]; grid.items.push(safePlace(w, grid, grid.items));
    }
    s.layouts = layouts; s.widgets.push(w); return w.id;
  }
  function moveIn(list, id, delta) {
    const index = list.findIndex((item) => item.id === id), next = index + delta;
    if (index < 0 || next < 0 || next >= list.length) return;
    const [item] = list.splice(index, 1); list.splice(next, 0, item);
  }
  function errors() {
    const result = [], ids = new Set();
    for (const s of profile.screens) {
      if (!s.name?.trim() || s.name.length > 120) result.push(`${s.id}: nombre de pantalla inválido`);
      if (ids.has(s.id)) result.push("IDs de pantalla duplicados"); ids.add(s.id);
      for (const w of s.widgets) {
        const c = w.config, type = types.get(w.kind);
        if (!type || !(type.supportedVersions || [type.version]).includes(w.version)) { result.push(`${w.id}: tipo o versión no soportado`); continue; }
        if (!c || typeof c !== "object" || Array.isArray(c)) { result.push(`${w.id}: configuración inválida; elimina y recrea este widget`); continue; }
        const title = c.title || c.label;
        if (w.kind === "master-warning") {
          try { validateWarning(c); } catch (error) { result.push(w.id + ": " + error.message); }
        }
        if (typeof title !== "string" || !title.trim()) result.push(`${w.id}: nombre vacío o inválido`);
        if (w.kind === "action-group" && (!Array.isArray(c.actions) || !c.actions.length)) result.push(`${w.id}: selecciona al menos una acción DECK`);
        if (w.kind === "operations-checklist" && (!Array.isArray(c.steps) || !c.steps.length || c.steps.some((step) => typeof step?.label !== "string" || !step.label.trim()) || new Set(c.steps.map((step) => step?.id)).size !== c.steps.length)) result.push(`${w.id}: pasos vacíos o duplicados`);
        if (w.kind === "manual-data-display" && (!Number.isInteger(c.precision) || c.precision < 0 || c.precision > 6 || [c.minimum, c.maximum].some((v) => v != null && !Number.isFinite(v)) || (c.minimum != null && c.maximum != null && c.minimum > c.maximum))) result.push(`${w.id}: límites o precisión inválidos`);
        if (w.kind === "manual-data-display" && w.version === 2 && (!["number", "text"].includes(c.valueType) || !Number.isInteger(c.maxLength) || c.maxLength < 1 || c.maxLength > 2000 || (c.valueType === "text" && (c.unit || c.minimum != null || c.maximum != null)))) result.push(`${w.id}: formato manual v2 inválido`);
      }
      for (const variant of designerVariants) {
        const grid = s.layouts[variant];
        // Geometry is logical; pixel legibility is checked by the same renderer in preview.
        const plan = planLayout(metadata(s.widgets), grid, 100000);
        if (plan.fallback) result.push(`${s.name} / ${variant}: ${plan.reason}. Usa UBICACIÓN SEGURA.`);
      }
    }
    if (profile.initialScreenId && !ids.has(profile.initialScreenId)) result.push("La pantalla inicial ya no existe");
    return result;
  }
  return {
    get profile() { return profile; }, get dirty() { return JSON.stringify(profile) !== JSON.stringify(base); },
    get revision() { return snapshot.revision; }, get actions() { return snapshot.actions; }, get types() { return snapshot.types; },
    screen, widget, errors,
    records(sid, wid) { return snapshot.records.filter((r) => r.screenId === sid && (!wid || r.widgetId === wid)); },
    payload(confirmations = []) { return { profile: clone(profile), documentRevision: snapshot.documentRevision, confirmations }; },
    discard() { profile = clone(base); },
    createScreen(name = "Nueva pantalla") {
      if (profile.screens.length >= 100) throw new Error("Máximo 100 pantallas por perfil.");
      const first = !profile.screens.length;
      const id = makeId("screen"); profile.screens.push({ id, name, description: "", widgets: [], layouts: newLayouts(), visual: { accent: "theme", grid: true, density: "comfortable" } });
      if (first) profile.initialScreenId ||= id; return id;
    },
    renameScreen(id, name, description = screen(id).description) { Object.assign(screen(id), { name, description }); },
    duplicateScreen(id) {
      if (profile.screens.length >= 100) throw new Error("Máximo 100 pantallas.");
      const copy = clone(screen(id)), mapping = new Map(copy.widgets.map((w) => [w.id, makeId("widget")]));
      copy.id = makeId("screen"); copy.name = `${copy.name.slice(0, 110)} · copia`;
      copy.widgets.forEach((w) => { w.id = mapping.get(w.id); });
      Object.values(copy.layouts).forEach((g) => g.items.forEach((p) => { p.widgetId = mapping.get(p.widgetId); }));
      profile.screens.push(copy); return copy.id; // Definitions only: no progress/values copied.
    },
    deleteScreen(id) { screen(id); profile.screens = profile.screens.filter((s) => s.id !== id); if (profile.initialScreenId === id) profile.initialScreenId = profile.screens[0]?.id || null; },
    reorderScreen(id, delta) { moveIn(profile.screens, id, delta); },
    setInitial(id) { if (id) screen(id); profile.initialScreenId = id || null; },
    addWidget(sid, kind) {
      const s = screen(sid), type = types.get(kind);
      if (!type || !registered.has(kind)) throw new Error("Tipo no registrado en código.");
      if (s.widgets.length >= 100) throw new Error("Máximo 100 widgets por pantalla.");
      return addToLayouts(s, { id: makeId("widget"), kind, version: type.version, config: newConfig(kind), visual: { accent: "theme", presentation: "standard" } });
    },
    duplicateWidget(sid, wid) {
      const s = screen(sid); if (s.widgets.length >= 100) throw new Error("Máximo 100 widgets.");
      const copy = clone(widget(sid, wid)); copy.id = makeId("widget");
      const key = copy.kind === "manual-data-display" ? "label" : "title";
      copy.config[key] = `${String(copy.config[key]).slice(0, 110)} · copia`; return addToLayouts(s, copy);
    },
    deleteWidget(sid, wid) { const s = screen(sid); widget(sid, wid); s.widgets = s.widgets.filter((w) => w.id !== wid); Object.values(s.layouts).forEach((g) => { g.items = g.items.filter((p) => p.widgetId !== wid); }); },
    updateWidget(sid, wid, config, visual) { const w = widget(sid, wid); w.config = clone(config); if (visual) w.visual = clone(visual); },
    changeKind(sid, wid, kind) {
      const w = widget(sid, wid), type = types.get(kind);
      if (!type || !registered.has(kind)) throw new Error("Tipo no registrado en código.");
      if (w.kind === kind) return;
      const name = w.config?.title || w.config?.label, description = w.config?.description;
      w.kind = kind; w.version = type.version; w.config = newConfig(kind);
      if (typeof name === "string") w.config[kind === "manual-data-display" ? "label" : "title"] = name;
      if (typeof description === "string") w.config.description = description;
      // Do not touch any variant implicitly. Repair undersized placements explicitly.
    },
    manualFormat(sid, wid, valueType) {
      const w = widget(sid, wid);
      if (w.kind !== "manual-data-display" || !["number", "text"].includes(valueType)) throw new Error("Formato manual no válido.");
      if (valueType === "number" && w.version === 1) return;
      if (!(types.get(w.kind)?.supportedVersions || []).includes(2)) throw new Error("Versión 2 no disponible en este servidor.");
      w.version = 2; w.config.valueType = valueType; w.config.maxLength ||= 1000;
      if (valueType === "text") { w.config.unit = ""; w.config.minimum = null; w.config.maximum = null; }
    },
    addStep(sid, wid) { const steps = widget(sid, wid).config.steps; if (steps.length >= 100) throw new Error("Máximo 100 pasos."); const step = { id: makeId("step"), label: "Nuevo paso" }; steps.push(step); return step.id; },
    reorderStep(sid, wid, id, delta) { moveIn(widget(sid, wid).config.steps, id, delta); },
    deleteStep(sid, wid, id) { const c = widget(sid, wid).config; c.steps = c.steps.filter((step) => step.id !== id); },
    canPlace(sid, wid, variant, values) {
      const s = screen(sid), w = widget(sid, wid), grid = s.layouts[variant];
      return Boolean(grid && placementValid({ widgetId: wid, ...values }, grid, grid.items.filter((p) => p.widgetId !== wid), types.get(w.kind)?.minimum || { columns: 3, rows: 3 }));
    },
    geometry(sid, wid, variant, values) {
      const s = screen(sid), w = widget(sid, wid), grid = s.layouts[variant];
      if (!grid) throw new Error("Layout ausente. Usa UBICACIÓN SEGURA.");
      const item = { widgetId: wid, ...values }, others = grid.items.filter((p) => p.widgetId !== wid);
      if (!placementValid(item, grid, others, types.get(w.kind)?.minimum || { columns: 3, rows: 3 })) throw new Error("Posición rechazada: solapamiento, tamaño mínimo o fuera de la grilla.");
      grid.items = [...others, item];
    },
    grid(sid, variant, columns, rows) {
      if (![columns, rows].every((v) => Number.isInteger(v) && v >= 1 && v <= 120)) throw new Error("Columnas y filas: enteros entre 1 y 120.");
      const s = screen(sid), next = { columns, rows, items: clone(s.layouts[variant]?.items || []) };
      if (planLayout(metadata(s.widgets), next, 100000).fallback) throw new Error("La nueva grilla dejaría widgets inválidos. Reubícalos primero.");
      s.layouts[variant] = next;
    },
    repair(sid, variant) {
      const s = screen(sid), grid = clone(s.layouts[variant] || newLayouts()[variant]), occupied = [], missing = [];
      for (const w of s.widgets) {
        const item = grid.items.find((p) => p.widgetId === w.id), min = types.get(w.kind)?.minimum || { columns: 3, rows: 3 };
        if (item && placementValid(item, grid, occupied, min)) occupied.push(item); else missing.push({ w, item });
      }
      for (const { w, item } of missing) occupied.push(safePlace(w, grid, occupied, item));
      grid.items = occupied; s.layouts[variant] = grid;
    },
    runtime(sid) {
      const s = clone(screen(sid));
      const widgets = metadata(s.widgets).map((w) => ({ ...w, valid: types.has(w.kind), capabilities: types.get(w.kind)?.capabilities || [],
        actions: (Array.isArray(w.config?.actions) ? w.config.actions : []).map((ref) => snapshot.actions.find((a) => a.profile_id === ref?.profile_id && a.button_id === ref?.button_id) || { ...ref, label: ref?.button_id || "Inválida", disabled: true, error: "Referencia DECK inexistente" }),
        datum: null }));
      return { profileId: profile.id, screenId: sid, screen: s, widgets, revision: "local-preview" };
    },
  };
}
