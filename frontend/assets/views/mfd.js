// Navigation view. Catalogue and widget host injected; no execution or timers.
import { createCockpitFollow } from "./cockpit-follow.js";

export function createMfdView({ root, profileSelect, screenSelect, heading, profileName, navigation, getProfiles, getDefaultProfile,
  loadScreens, layoutSelect, layoutStatus, status, description, workspace, retry, chooseLayout,
  getViewport = () => ({ width: 1, height: 1 }), subscribeResize = () => {}, onError, document, widgetHost,
  designer, designOpen, runtimeRoot, telemetry, followSelect, shipStatus }) {
  let mounted = false, generation = 0, screens = [], selectedProfile = null;
  let displayedScreen = null;
  const follow = createCockpitFollow({
    navigation, followSelect, shipStatus, telemetry, loadScreens,
    current: () => ({ profileId: selectedProfile, screenId: displayedScreen }),
    blocked: () => !mounted || designer?.editing || document.hidden || widgetHost?.busyForNavigation,
    activate(target, result) {
      const profile = getProfiles().find(p => p.id === target.profileId);
      const next = result ? result.screens : screens;
      if (!profile || !next?.some(s => s.id === target.bridgeId)) return false;
      if (result) {
        selectedProfile = profile.id; profileSelect.value = profile.id; profileName.textContent = profile.name;
        screens = next; options(screenSelect, screens); screenSelect.disabled = false;
        message("Configuración MFD cargada // Datos manuales y comandos.");
      }
      screenSelect.value = target.bridgeId;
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
    heading.textContent = "Cargando MFD"; message("Cargando configuración local…");
    if (description) description.textContent = "";
    layout();
    try {
      const result = await loadScreens(profile);
      if (!mounted || current !== generation) return;
      if (result.profileId !== profile || !Array.isArray(result.screens)) throw new Error("Catálogo MFD incompatible.");
      screens = result.screens;
      options(screenSelect, screens);
      const selection = navigation.snapshot();
      const saved = resetSelection || (result.initialScreenId && selection.mfdProfile !== profile) ? null : selection.mfdScreen;
      screenSelect.value = screens.some((screen) => screen.id === saved) ? saved
        : screens.some((screen) => screen.id === result.initialScreenId) ? result.initialScreenId : (screens[0]?.id || "");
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
  screenSelect.addEventListener("change", () => {
    if (!mounted || designer?.editing) return;
    try {
      follow.manualSelection({ profileId: selectedProfile, screenId: screenSelect.value });
      selectScreen();
    } catch (error) { onError(error); }
  });
  layoutSelect?.addEventListener("change", () => { navigation.setMfdLayout(layoutSelect.value); layout(); });
  retry?.addEventListener("click", () => { if (mounted) void load(); });
  designOpen?.addEventListener("click", async () => {
    if (!mounted || !designer || designer.editing) return;
    ++generation; follow.stop(); telemetry?.stop(); widgetHost?.unmount();
    if (runtimeRoot) runtimeRoot.hidden = true;
    try { await designer.open(selectedProfile); if (designOpen) designOpen.disabled = true; } catch (error) { onError(error); }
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
