import { createDesignerDraft } from "./designer-draft.js";
import { createLocalPreview } from "./local-preview.js";
import { createWidgetHost } from "./host.js";

const variants = ["phone-portrait", "phone-landscape", "tablet-portrait", "tablet-landscape", "desktop"];
const widths = [390, 844, 768, 1024, 1280];
const clone = (v) => JSON.parse(JSON.stringify(v));

export function createTemplatePicker({ root, document, client, confirm = () => false, onBack = () => {}, onInstalled = () => {} }) {
  let active = false, busy = false, catalogue = null, selected = null, source = null, actionIds = [], prepared = null;
  let template = null, newProfileOption = "new";
  let screenId = null, variant = "desktop", host = null, message = "", generation = 0;
  const disposers = [];
  function clear() { host?.unmount(); host = null; disposers.splice(0).forEach((f) => f()); root.replaceChildren(); }
  function node(tag, text = "", css = "") { const n = document.createElement(tag); n.textContent = text; n.className = css; return n; }
  function listen(n, event, fn) {
    const handler = async (e) => { if (!active || busy) return; try { await fn(e); } catch (error) { message = `${error.message}\nNo se reintenta ni sobrescribe. Recarga el catálogo, revisa y previsualiza otra vez.`; render(); } };
    n.addEventListener(event, handler); disposers.push(() => n.removeEventListener(event, handler));
  }
  function button(parent, text, fn, disabled = false) { const n = node("button", text, "mfd-design-control"); n.type = "button"; n.disabled = busy || disabled; listen(n, "click", fn); parent.append(n); return n; }
  function select(parent, label, value, options, fn) {
    const wrap = node("label", "", "mfd-design-field"), n = node("select"); n.setAttribute("aria-label", label); n.disabled = busy;
    for (const o of options) { const item = node("option", o.name); item.value = o.id; n.append(item); } n.value = value;
    listen(n, "change", () => fn(n.value)); wrap.append(node("span", label), n); parent.append(wrap);
  }
  function invalidate() { prepared = null; screenId = null; message = "Selección local modificada; previsualiza antes de incorporar."; }
  function chooseActions() {
    actionIds = template.id === "reclaimer" ? (catalogue.profiles.find((p) => p.id === source)?.actions || [])
      .filter((a) => !a.disabled && !a.error).slice(0, 4).map((a) => a.button_id) : [];
  }
  function payload() {
    const createProfile = selected === newProfileOption && template.id === "reclaimer";
    return { targetProfileId: createProfile ? "reclaimer" : selected, sourceProfileId: source, createProfile,
      templateVersion: template.version, actionIds: [...actionIds], confirmed: false };
  }
  async function load(profileId, templateId = "reclaimer") {
    const ticket = ++generation; busy = true; prepared = null; catalogue = null; template = null; message = "Cargando catálogo de plantillas…"; render();
    try {
      const result = await client.load(); if (ticket !== generation) return;
      const choice = result.templates?.find((t) => t.id === templateId);
      if (!result.revision || !result.profiles?.length || !choice) throw new Error("Catálogo de plantillas inválido.");
      template = choice;
      newProfileOption = result.profiles.some((p) => p.id === "new") ? "" : "new";
      catalogue = result; selected = result.profiles.some((p) => p.id === profileId) ? profileId : result.profiles[0].id; source = selected; chooseActions();
      message = "Plantilla opcional // ninguna escritura hasta confirmar INCORPORAR.";
    } finally { if (ticket === generation) { busy = false; render(); } }
  }
  async function preview() {
    if (busy || !catalogue) return;
    const captured = payload(), revision = catalogue.revision, templateId = template.id;
    busy = true; prepared = null; message = "Preparando preview sin ejecución…"; render();
    try {
      const result = await client.preview(captured, revision, templateId);
      if ((result.templateId ?? "reclaimer") !== templateId || result.preview?.profileId !== captured.targetProfileId ||
          result.revision !== revision || !result.screenIds?.length) throw new Error("Respuesta de preview fuera de ámbito o revisión.");
      prepared = { result, payload: clone(captured), revision, templateId }; screenId = result.screenIds[0]; message = `${result.warning}\nPREVIEW LOCAL // sin datos reales, teclas, macros ni OBS.`;
    } finally { busy = false; render(); }
  }
  async function install() {
    if (!prepared || busy) return;
    const captured = prepared;
    const screens = captured.result.preview.profile.screens;
    const target = catalogue.profiles.find((p) => p.id === captured.payload.targetProfileId);
    const warning = captured.payload.createProfile ? `Crear Reclaimer y copiar páginas/botones de ${captured.payload.sourceProfileId}.` :
      `Agregar ${screens.length} pantallas MFD a ${target.name} (${target.id}). DECK no cambia.`;
    if (!confirm(`${warning}\n${screens.map((s) => s.name).join("\n")}\nControles vinculados: ${captured.payload.actionIds.length}.\nNo reemplaza pantallas ni datos existentes. Se crea un backup previo. ¿Incorporar la plantilla previsualizada?`)) return;
    busy = true; message = "Incorporando plantilla con revisión capturada…"; render();
    try {
      const result = await client.install({ ...captured.payload, confirmed: true }, captured.revision, captured.templateId);
      prepared = null;
      if ((result.templateId ?? "reclaimer") !== captured.templateId || result.profileId !== captured.payload.targetProfileId || result.design?.profileId !== result.profileId) throw new Error("El servidor confirmó un ámbito inesperado; revisa el guardado antes de repetir.");
      await onInstalled(result);
    } finally { busy = false; render(); }
  }
  function render() {
    clear(); if (!active) return; root.hidden = false;
    root.append(node("small", "SHIP OPERATIONS // OPT-IN"), node("h1", template?.name || "Ship Templates"));
    if (template) root.append(node("p", template.description, "mfd-design-safety"));
    const toolbar = node("div", "", "mfd-design-row");
    button(toolbar, "VOLVER AL DISEÑADOR", onBack); button(toolbar, "RECARGAR CATÁLOGO", () => load(source, template?.id));
    button(toolbar, "PREVISUALIZAR PLANTILLA", preview, !catalogue); button(toolbar, "INCORPORAR PLANTILLA", install, !prepared);
    root.append(toolbar); const status = node("p", message, "mfd-design-status"); status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite"); root.append(status);
    if (!catalogue) return;
    const fields = node("div", "", "mfd-design-fields"), profiles = catalogue.profiles;
    select(fields, "Plantilla de nave", template.id, catalogue.templates, (id) => {
      template = catalogue.templates.find((t) => t.id === id);
      selected = source; chooseActions(); invalidate(); render();
    });
    const allowCreate = template.id === "reclaimer" && catalogue.canCreateReclaimer;
    select(fields, "Perfil destino de plantilla", selected, [...profiles, ...(allowCreate ? [{ id: newProfileOption, name: "+ Crear perfil Reclaimer" }] : [])], (id) => { selected = id; if (id !== newProfileOption) source = id; chooseActions(); invalidate(); render(); });
    if (selected === newProfileOption) select(fields, "Copiar controles desde", source, profiles, (id) => { source = id; chooseActions(); invalidate(); render(); });
    root.append(fields);
    root.append(node("p", selected === newProfileOption ? "Crear Reclaimer copiará todas las páginas y botones del perfil origen elegido, con sus atajos actuales. Revisa sus asignaciones en el juego. No se modifican los otros perfiles." :
      `Controles opcionales para ${template.controlsScreen || "Bridge"} · hasta 12 referencias de este perfil. Tras incorporar, pulsarlos fuera de TEST MODE ejecutará las acciones DECK.`));
    const actions = node("div", "", "mfd-template-actions");
    for (const action of profiles.find((p) => p.id === source)?.actions || []) {
      const label = node("label"), input = node("input"); input.type = "checkbox"; input.checked = actionIds.includes(action.button_id); input.disabled = busy || action.disabled || Boolean(action.error); input.setAttribute("aria-label", `Control ${action.label}`);
      listen(input, "change", () => { if (input.checked && actionIds.length >= 12) { input.checked = false; throw new Error("Máximo 12 controles por plantilla."); } actionIds = input.checked ? [...actionIds, action.button_id] : actionIds.filter((id) => id !== action.button_id); invalidate(); render(); });
      label.append(input, node("span", `${action.label} · ${action.page}${action.error ? ` · ${action.error}` : ""}`)); actions.append(label);
    }
    root.append(actions); if (!actionIds.length) root.append(node("p", "Sin controles seleccionados: se omite Action Group, no se inventan referencias. Puedes agregarlo después en el diseñador."));
    if (!prepared) { root.append(node("p", "Cada pantalla incluye cinco variantes. Cancelar no guarda archivos. Si ya hay pantallas con sus IDs, las nuevas reciben sufijos; nada se reemplaza.")); return; }
    const previewSnapshot = prepared.result.preview, controls = node("div", "", "mfd-design-fields");
    select(controls, "Pantalla de plantilla", screenId, previewSnapshot.profile.screens, (id) => { screenId = id; render(); });
    select(controls, "Variante de plantilla", variant, variants.map((id) => ({ id, name: id })), (id) => { variant = id; render(); }); root.append(controls);
    const scroll = node("div", "", "mfd-design-preview-scroll"), frame = node("div", "", "mfd-design-preview-frame mfd-workspace"); frame.style.width = `${widths[variants.indexOf(variant)]}px`;
    const summary = node("p", "", "mfd-widget-summary"), grid = node("div", "", "mfd-widget-grid"); frame.append(summary, grid); scroll.append(frame); root.append(scroll);
    const draft = createDesignerDraft(previewSnapshot); host = createWidgetHost({ root: grid, summary, document, ...createLocalPreview(draft, screenId), confirm, getWidth: () => widths[variants.indexOf(variant)] - 24 });
    void host.mount({ profileId: previewSnapshot.profileId, screenId, layoutVariant: variant });
  }
  return {
    open: async (id, templateId) => { active = true; root.hidden = false; try { await load(id, templateId); } catch (error) { message = error.message; busy = false; render(); } },
    resume() { active = true; render(); }, suspend() { active = false; clear(); root.hidden = true; },
    close() { active = false; clear(); root.hidden = true; }, preview, install,
    get pending() { return busy; },
  };
}
