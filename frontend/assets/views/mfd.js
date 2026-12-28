// Navigation view. Catalogue and widget host injected; no execution or timers.
import { createCockpitFollow } from "./cockpit-follow.js";

function expandShips(result) {
  const registry = result.shipRegistry;
  if (!registry) return result;
  const factoryScreens = [...result.factoryScreens], cockpits = [...result.cockpits];
  const occupied = new Set([...result.screens, ...factoryScreens].map(s => s.id));
  for (const { id, name, role } of registry.models) {
    const screenIds = [];
    for (const base of registry.layouts[role]) {
      let key = base.id.replace(/^base-/, "factory-" + id + "-");
      while (occupied.has(key)) key = "f-" + key;
      occupied.add(key); screenIds.push(key);
      factoryScreens.push({ ...base, id: key, name: name + base.name.slice(4) });
    }
    cockpits.push({ shipId: id, name, factory: true, profileId: result.profileId,
      bridgeId: screenIds[0], screenIds });
  }
  return { ...result, shipRegistry: null, factoryScreens, cockpits };
}

// A runtime station belongs to its own bridge so AUTO can keep following the
// ship. It never enters a template, the designer, or the stored screen list.
export function expandRegistry(payload) {
  const result = expandShips(payload);
  if (!result.telemetryAvailable) return result;
  const factoryScreens = [...(result.factoryScreens || [])];
  const screens = new Map([...result.screens, ...factoryScreens].map(s => [s.id, s]));
  const widget = { id: "telemetry-mission", kind: "telemetry-mission", version: 1,
    config: { title: "Mission Computer" } };
  const grid = { columns: 4, rows: 7, items: [{ widgetId: widget.id, x: 0, y: 0, width: 4, height: 7 }] };
  const layouts = Object.fromEntries(["phone-portrait", "phone-landscape", "tablet-portrait", "tablet-landscape", "desktop"]
    .map(variant => [variant, grid]));
  function station(ids, bridge, label) {
    if (ids.some(id => screens.get(id)?.widgets?.some(w => w.kind === widget.kind))) return null;
    let id = "mission-" + bridge;
    while (screens.has(id)) id = "f-" + id;
    const entry = { id, name: label ? label + " // Mission Control" : "Mission Control",
      description: "Contratos, objetivos y ruta de misiones en Stanton · Solo lectura.",
      universalMission: true, widgets: [widget], layouts };
    screens.set(id, entry);
    factoryScreens.push(entry);
    return id;
  }
  const members = new Set();
  const cockpits = (result.cockpits || []).map(cabin => {
    if (cabin.profileId !== result.profileId) return cabin;
    for (const id of cabin.screenIds) members.add(id);
    const label = cabin.name || screens.get(cabin.bridgeId)?.name.split(" //")[0] || cabin.shipId;
    const id = station(cabin.screenIds, cabin.bridgeId, label);
    return id ? { ...cabin, screenIds: [...cabin.screenIds, id] } : cabin;
  });
  const personal = result.screens.filter(s => !members.has(s.id));
  if (personal.length || !screens.size) station(personal.map(s => s.id), "standalone", "");
  return { ...result, factoryScreens, cockpits };
}

export function createMfdView({ root, profileSelect, screenSelect, heading, profileName, navigation, getProfiles, getDefaultProfile,
  loadScreens, layoutSelect, layoutStatus, status, description, workspace, retry, chooseLayout,
  getViewport = () => ({ width: 1, height: 1 }), subscribeResize = () => {}, onError, document, widgetHost,
  designer, designOpen, runtimeRoot, telemetry, followSelect, shipStatus, cabinSelect, factoryNotice, customize }) {
  let cabins = [], factory = new Map();
  const currentCabin = id => cabins.find(c => c.screenIds.includes(id));
  function catalogue(result) {
    factory = new Map((result.factoryScreens || []).map(s => [s.id, s]));
    screens = [...result.screens, ...factory.values()];
    cabins = (result.cockpits || []).filter(c => c.profileId === selectedProfile);
    if (cabinSelect) {
      cabinSelect.parentElement.hidden = !cabins.length;
      const entries = cabins.map(c => ({ id: c.bridgeId, name: c.factory ? c.name + " · Fábrica"
        : screens.find(s => s.id === c.bridgeId)?.name.split(" //")[0] || c.shipId }));
      if (result.screens.some(s => !currentCabin(s.id))) entries.unshift({ id: "", name: "MIS PANTALLAS" });
      options(cabinSelect, entries);
    }
  }
  function stations(id) {
    const cabin = currentCabin(id);
    if (factoryNotice) factoryNotice.hidden = !factory.has(id) || !!factory.get(id).universalMission;
    if (cabinSelect) cabinSelect.value = cabin?.bridgeId || "";
    options(screenSelect, !cabinSelect ? screens : screens.filter(s =>
      cabin ? cabin.screenIds.includes(s.id) : (!factory.has(s.id) || s.universalMission) && !currentCabin(s.id)));
    screenSelect.value = id;
  }
  let mounted = false, generation = 0, screens = [], selectedProfile = null;
  let displayedScreen = null;
  const follow = createCockpitFollow({
    navigation, followSelect, shipStatus, telemetry, loadScreens: async id => expandRegistry(await loadScreens(id)),
    current: () => ({ profileId: selectedProfile, screenId: displayedScreen }),
    blocked: () => !mounted || designer?.editing || document.hidden || widgetHost?.busyForNavigation,
    activate(target, result) {
      const profile = getProfiles().find(p => p.id === target.profileId);
      const next = result ? result.screens : screens;
      if (!profile || !next?.some(s => s.id === target.bridgeId)) return false;
      if (result) {
        selectedProfile = profile.id; profileSelect.value = profile.id; profileName.textContent = profile.name;
        catalogue(result); screenSelect.disabled = false;
        message("Configuración MFD cargada // Datos manuales y comandos.");
      }
      stations(target.bridgeId);
      selectScreen(false);
      return true;
    },
  });
  function options(select, entries) {
    select.replaceChildren(...entries.map((item) => {
      const option = document.createElement("option");
      option.value = item.id; option.textContent = item.name; return option;
    }));
  }
  function message(text, error = false) {
    if (status) { status.textContent = text; status.dataset.state = error ? "error" : "idle"; }
  }
  function layout() {
    if (!mounted || designer?.editing) return;
    const selected = screens.find((item) => item.id === screenSelect.value);
    const preference = navigation.snapshot().mfdLayout;
    if (layoutSelect) layoutSelect.value = preference;
    const variant = chooseLayout?.(getViewport(), preference) || "desktop";
    const grid = selected?.layouts?.[variant];
    if (workspace) {
      workspace.dataset.layout = variant;
      workspace.dataset.accent = selected?.visual?.accent || "theme";
      workspace.dataset.grid = String(selected?.visual?.grid !== false);
      workspace.dataset.density = selected?.visual?.density || "comfortable";
    }
    if (layoutStatus) layoutStatus.textContent = `${preference === "auto" ? "AUTO // " : "MANUAL // "}${variant} · ${grid ? `${grid.columns} × ${grid.rows}` : "layout sin definir"}`;
    widgetHost?.renderLayout(variant);
  }
  function selectScreen(remember = true) {
    if (!mounted || designer?.editing) return;
    const selected = screens.find((item) => item.id === screenSelect.value) || screens[0];
    heading.textContent = selected?.name || "Sin pantallas";
    if (description) description.textContent = selected?.description || "Este perfil todavía no tiene pantallas MFD configuradas.";
    displayedScreen = selected?.id || null;
    if (selected) {
      screenSelect.value = selected.id;
      if (remember) navigation.setMfd(selectedProfile, selected.id);
    }
    layout();
    if (selected) void widgetHost?.mount({ profileId: selectedProfile, screenId: selected.id,
      factoryScreen: factory.get(selected.id),
      layoutVariant: chooseLayout?.(getViewport(), navigation.snapshot().mfdLayout) || "desktop" });
    else widgetHost?.unmount();
  }
  function renderProfiles() {
    const profiles = getProfiles();
    if (!profiles.length) throw new Error("No hay perfiles disponibles para MFD.");
    const saved = navigation.snapshot();
    const profile = profiles.find((item) => item.id === saved.mfdProfile)
      || profiles.find((item) => item.id === getDefaultProfile()) || profiles[0];
    options(profileSelect, profiles); profileSelect.value = profile.id;
    selectedProfile = profile.id; profileName.textContent = profile.name;
  }
  async function load(resetSelection = false) {
    const current = ++generation, profile = selectedProfile;
    follow.stop();
    telemetry?.stop();
    widgetHost?.unmount();
    screens = []; displayedScreen = null; screenSelect.disabled = true; options(screenSelect, []);
    if (cabinSelect) cabinSelect.parentElement.hidden = true;
    if (factoryNotice) factoryNotice.hidden = true;
    heading.textContent = "Cargando MFD"; message("Cargando configuración local…");
    if (description) description.textContent = "";
    layout();
    try {
      const result = expandRegistry(await loadScreens(profile));
      if (!mounted || current !== generation) return;
      if (result.profileId !== profile || !Array.isArray(result.screens)) throw new Error("Catálogo MFD incompatible.");
      catalogue(result);
      const selection = navigation.snapshot();
      const saved = resetSelection || (result.initialScreenId && selection.mfdProfile !== profile) ? null : selection.mfdScreen;
      stations(screens.some((screen) => screen.id === saved) ? saved
        : screens.some((screen) => screen.id === result.initialScreenId) ? result.initialScreenId : (screens[0]?.id || ""));
      screenSelect.disabled = !screens.length; selectScreen();
      message(result.status === "missing" ? "mfd.json no existe. DECK sigue disponible; no se creó ni sobrescribió ningún archivo."
        : screens.length ? "Configuración MFD cargada // Datos manuales y comandos." : "Este perfil no tiene pantallas. No se cargarán pantallas de otra nave.");
      if (result.telemetryAvailable === true) { follow.start(result); telemetry?.start(); }
    } catch (error) {
      if (!mounted || current !== generation) return;
      screens = []; heading.textContent = "MFD no disponible";
      if (description) description.textContent = "Puedes regresar a DECK o reintentar después de corregir el archivo.";
      message(error.message, true); layout();
    }
  }
  profileSelect.addEventListener("change", () => {
    if (!mounted || designer?.editing) return;
    try {
      if (!getProfiles().some((profile) => profile.id === profileSelect.value)) throw new Error("Perfil MFD inválido.");
      follow.manualSelection({ profileId: profileSelect.value });
      selectedProfile = profileSelect.value;
      profileName.textContent = getProfiles().find((profile) => profile.id === selectedProfile).name;
      void load(true);
    } catch (error) { onError(error); }
  });
  cabinSelect?.addEventListener("change", () => {
    if (!mounted || designer?.editing) return;
    if (widgetHost?.busyForNavigation) {
      cabinSelect.value = currentCabin(displayedScreen)?.bridgeId || "";
      message("Guarda o recarga el registro pendiente antes de cambiar de cabina.", true); return;
    }
    const id = cabinSelect.value || screens.find(s => !factory.has(s.id) && !currentCabin(s.id))?.id || screens[0]?.id;
    follow.manualSelection({ profileId: selectedProfile, screenId: id });
    stations(id); selectScreen();
  });
  screenSelect.addEventListener("change", () => {
    if (!mounted || designer?.editing) return;
    try {
      follow.manualSelection({ profileId: selectedProfile, screenId: screenSelect.value });
      selectScreen();
    } catch (error) { onError(error); }
  });
  layoutSelect?.addEventListener("change", () => { navigation.setMfdLayout(layoutSelect.value); layout(); });
  retry?.addEventListener("click", () => { if (mounted) void load(); });
  async function openDesigner(templateId) {
    if (!mounted || !designer || designer.editing) return;
    ++generation; follow.stop(); telemetry?.stop(); widgetHost?.unmount();
    if (runtimeRoot) runtimeRoot.hidden = true;
    try { await designer.open(selectedProfile, templateId); if (designOpen) designOpen.disabled = true; } catch (error) { onError(error); }
  }
  designOpen?.addEventListener("click", () => openDesigner());
  customize?.addEventListener("click", () => {
    const cabin = currentCabin(displayedScreen);
    if (cabin?.factory) return openDesigner(cabin.shipId + "-cockpit");
  });
  subscribeResize(layout); // One listener per view factory, no polling.
  return {
    mount() {
      renderProfiles(); mounted = true; root.hidden = false;
      if (designOpen) designOpen.disabled = Boolean(designer?.editing);
      if (runtimeRoot) runtimeRoot.hidden = Boolean(designer?.editing);
      if (designer?.editing) { designer.resume(); return; }
      return load();
    },
    resumeRuntime() {
      if (!mounted) return;
      // A confirmed template can add a profile. Refresh choices without adopting
      // the designer's profile or changing another device's navigation.
      renderProfiles();
      if (runtimeRoot) runtimeRoot.hidden = false;
      if (designOpen) designOpen.disabled = false;
      return load();
    },
    unmount() { mounted = false; ++generation; follow.stop(); telemetry?.stop(); widgetHost?.unmount(); designer?.suspend(); root.hidden = true; },
  };
}
