import { createApiClient } from "./core/api.js";
import { createActionClient } from "./core/actions.js";
import { createPreferences } from "./core/preferences.js";
import { createCommandFeedback } from "./core/feedback.js";
import { colors, themes, customIconPattern, slugify, actionType, intervalRangeLabel, parseAfkRange } from "./core/utils.js";
import { browserNavigation } from "./core/navigation.js";
import { createDeckView } from "./views/deck.js";
import { createModeShell } from "./shell/controller.js";
import { chooseMfdLayout } from "./core/mfd-layout.js";
import { createMfdClient } from "./core/mfd-client.js";
import { createDesignerClient } from "./core/designer-client.js";
import { createTemplateClient } from "./core/template-client.js";

const state = {
  profiles: [], activeProfile: "default", pages: [], activePage: null,
  forceTestMode: false, editingId: null, editingProfile: null,
  editingPage: null, editingPosition: null, editingItem: null,
  deckEditMode: false, cockpitMode: false, configWarnings: [],
  configRevision: null, editingRevision: null,
};
const preferences = createPreferences(localStorage);
const navigation = browserNavigation(window);
const { requestJson, requestDownload } = createApiClient({
  getRevision: () => state.configRevision,
  onRevision: (revision) => { state.configRevision = revision; },
});
const actionClient = createActionClient({ requestJson });
const mfdClient = createMfdClient({ requestJson });
let widgetHost = null;

const grid = document.querySelector("#button-grid");
const nav = document.querySelector("#page-nav");
const title = document.querySelector("#page-title");
const pageSubtitle = document.querySelector("#page-subtitle");
const moduleId = document.querySelector("#module-id");
const testToggle = document.querySelector("#test-mode");
const profileSelect = document.querySelector("#profile-select");
const log = document.querySelector("#command-log");
const logText = document.querySelector("#log-text");
const toast = document.querySelector("#toast");
const deckView = document.querySelector("#deck-view");
const editorView = document.querySelector("#editor-view");
const editorList = document.querySelector("#editor-list");
const buttonForm = document.querySelector("#button-form");
const formMessage = document.querySelector("#form-message");
const deleteButton = document.querySelector("#delete-button");
const deleteConfirm = document.querySelector("#delete-confirm");
const backupFile = document.querySelector("#backup-file");
const reminderWidget = document.querySelector("#activity-reminder");
const reminderToggle = document.querySelector("#reminder-toggle");
const reminderCountdown = document.querySelector("#reminder-countdown");
const reminderInterval = document.querySelector("#reminder-interval");
const reminderState = { armed: false, minIntervalSeconds: 210, maxIntervalSeconds: 270, poll: null, unsavedRange: false, warnedLiveInTest: false };
const fullscreenToggle = document.querySelector("#fullscreen-toggle");
const cockpitToggle = document.querySelector("#cockpit-toggle");
const themeSelect = document.querySelector("#theme-select");
const telemetryProfile = document.querySelector("#telemetry-profile");
const telemetryModule = document.querySelector("#telemetry-module");
const telemetryButtons = document.querySelector("#telemetry-buttons");
const telemetryMode = document.querySelector("#telemetry-mode");
const commandFeedback = createCommandFeedback({ log, logText, toast });
const { writeLog, showToast } = commandFeedback;
const deck = createDeckView({ root: deckView, editor: editorView, nav, body: document.body });
const shell = createModeShell({
  deck, navigation, body: document.body,
  buttons: { deck: document.querySelector("#mode-deck"), mfd: document.querySelector("#mode-mfd") },
  editControl: document.querySelector("#open-editor"), message: document.querySelector("#mode-message"),
  mfdRoot: document.querySelector("#mfd-view"),
  scroller: document.querySelector("main"),
  notifyError: showToast,
  loadMfd: async (onError) => {
    const { createMfdView } = await import("./views/mfd.js");
    const { createWidgetHost } = await import("./mfd/host.js");
    const { createMfdDesigner } = await import("./mfd/designer.js");
    const { createTemplatePicker } = await import("./mfd/template-picker.js");
    const telemetry = await import("./mfd/telemetry.js").then(({ createTelemetryStrip }) =>
      createTelemetryStrip({ root: document.querySelector("#mfd-telemetry"), notice: document.querySelector("#mfd-no-feed"),
        document, read: mfdClient.readTelemetry })).catch(() => null);
    let mfdView;
    let designer;
    const templates = createTemplatePicker({ root: document.querySelector("#mfd-template-picker"), document,
      client: createTemplateClient({ requestJson }), confirm: (message) => window.confirm(message),
      onBack: () => designer.returnFromTemplates(), onInstalled: (result) => {
        if (result.templateId?.endsWith("-cockpit")) navigation.setMfd(result.profileId, result.screenIds[0]);
        state.profiles = result.profiles; renderProfileOptions(); designer.returnFromTemplates(result);
      } });
    designer = createMfdDesigner({ root: document.querySelector("#mfd-designer"), document, templates,
      client: createDesignerClient({ requestJson }), getProfiles: () => state.profiles,
      confirm: (message) => window.confirm(message), onClose: () => { void mfdView?.resumeRuntime(); } });
    widgetHost = createWidgetHost({
      root: document.querySelector("#mfd-widget-grid"), empty: document.querySelector("#mfd-empty"),
      summary: document.querySelector("#mfd-widget-summary"), document, ...mfdClient,
      subscribeTelemetry: telemetry?.subscribe,
      execute: (reference, options) => actionClient.execute(reference, options),
      executionContext: () => ({ testMode: state.forceTestMode || testToggle.checked,
        editing: state.deckEditMode || deck.editing, preview: state.forceTestMode }),
      confirm: (message) => window.confirm(message),
      getWidth: () => document.querySelector("#mfd-widget-grid").clientWidth || 1,
    });
    mfdView = createMfdView({
      root: document.querySelector("#mfd-view"), profileSelect: document.querySelector("#mfd-profile-select"),
      cabinSelect: document.querySelector("#mfd-cabin-select"), factoryNotice: document.querySelector("#mfd-factory"),
      customize: document.querySelector("#mfd-customize"),
      followSelect: document.querySelector("#mfd-follow"), shipStatus: document.querySelector("#mfd-detected-ship"),
      screenSelect: document.querySelector("#mfd-screen-select"), heading: document.querySelector("#mfd-screen-title"),
      profileName: document.querySelector("#mfd-profile-name"), navigation, getProfiles: () => state.profiles,
      getDefaultProfile: () => state.activeProfile, onError, document,
      loadScreens: (profile) => requestJson(`/api/mfd/profiles/${encodeURIComponent(profile)}/screens?fleet=true&registry=true`),
      layoutSelect: document.querySelector("#mfd-layout-select"), layoutStatus: document.querySelector("#mfd-layout-status"),
      status: document.querySelector("#mfd-status"), description: document.querySelector("#mfd-description"),
      workspace: document.querySelector("#mfd-workspace"), retry: document.querySelector("#mfd-retry"), chooseLayout: chooseMfdLayout,
      getViewport: () => ({ width: window.visualViewport?.width || window.innerWidth, height: window.visualViewport?.height || window.innerHeight }),
      subscribeResize: (callback) => { window.addEventListener("resize", callback); window.visualViewport?.addEventListener("resize", callback); },
      widgetHost, telemetry,
      designer, designOpen: document.querySelector("#mfd-design-open"), runtimeRoot: document.querySelector("#mfd-runtime-view"),
    });
    return mfdView;
  },
});

document.querySelector("#open-editor").addEventListener("click", toggleDeckEditMode);
document.querySelector("#close-editor").addEventListener("click", () => setEditorMode(false));
document.querySelector("#new-button").addEventListener("click", startNewButton);
document.querySelector("#edit-new-button").addEventListener("click", openNewButtonEditor);
document.querySelector("#exit-edit-mode").addEventListener("click", toggleDeckEditMode);
document.querySelector("#duplicate-button").addEventListener("click", duplicateCurrentButton);
document.querySelector("#move-up-button").addEventListener("click", () => moveCurrentButton(-1));
document.querySelector("#move-down-button").addEventListener("click", () => moveCurrentButton(1));
deleteButton.addEventListener("click", () => { deleteConfirm.hidden = false; });
document.querySelector("#cancel-delete").addEventListener("click", () => { deleteConfirm.hidden = true; });
document.querySelector("#confirm-delete").addEventListener("click", deleteCurrentButton);
buttonForm.addEventListener("submit", saveButton);
document.querySelector("#field-type").addEventListener("change", updateActionFields);
document.querySelector("#field-profile").addEventListener("change", async (event) => {
  await populatePagesForProfile(event.target.value);
});
document.querySelector("#export-backup").addEventListener("click", exportBackup);
document.querySelector("#import-backup").addEventListener("click", () => backupFile.click());
backupFile.addEventListener("change", importBackup);
reminderToggle.addEventListener("click", toggleActivityReminder);
reminderInterval.addEventListener("change", saveActivityInterval);
fullscreenToggle.addEventListener("click", toggleFullscreen);
cockpitToggle.addEventListener("click", () => applyCockpitMode(!state.cockpitMode));
themeSelect.addEventListener("change", () => applyTheme(themeSelect.value));
document.addEventListener("fullscreenchange", updateFullscreenControl);
document.querySelector("#field-name").addEventListener("input", (event) => {
  const idField = document.querySelector("#field-id");
  if (state.editingId === null && !idField.dataset.manual) idField.value = slugify(event.target.value);
});
document.querySelector("#field-id").addEventListener("input", (event) => {
  event.target.dataset.manual = event.target.value ? "true" : "";
});
profileSelect.addEventListener("change", async () => {
  const previous = state.activeProfile;
  profileSelect.disabled = true;
  try {
    await loadProfile(profileSelect.value);
    writeLog(`PROFILE LOADED // ${profileSelect.options[profileSelect.selectedIndex].text.toUpperCase()}`);
  } catch (error) {
    profileSelect.value = previous;
    showToast(error.message);
  } finally {
    profileSelect.disabled = false;
  }
});

testToggle.checked = preferences.getBoolean("test");
testToggle.addEventListener("change", async () => {
  if (testToggle.checked) {
    testToggle.disabled = true;
    try {
      if (window.confirm("TEST MODE bloqueará las nuevas acciones de este dispositivo. ¿Detener también AFK y cancelar las acciones pendientes del PC? Afectará a todos los dispositivos y no se reanudarán automáticamente.")) {
        await actionClient.cancelPending();
        await syncAfkStatus();
        writeLog("TEST MODE // SHARED ACTIONS STOPPED", "success");
      } else {
        showToast("Prueba local activada. AFK y acciones de otros dispositivos pueden seguir activos.");
        writeLog("LOCAL TEST MODE // SHARED ACTIONS MAY STILL BE ACTIVE", "warning");
      }
    } catch (error) {
      showToast(`No se confirmó la parada compartida: ${error.message}`);
      writeLog(`STOP ERROR // ${error.message}`, "error");
    } finally {
      testToggle.disabled = state.forceTestMode;
    }
  }
  preferences.set("test", testToggle.checked);
  widgetHost?.updateContext();
  if (!testToggle.checked) writeLog("LIVE MODE SELECTED // EXPLICIT NEW ACTIONS ONLY; NO AUTOMATIC RESUME");
  const activePage = state.pages.find((page) => page.id === state.activePage);
  renderTelemetry(activePage);
});
applyCockpitMode(preferences.getBoolean("cockpit"), false);
updateFullscreenControl();

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    } else {
      showToast("Pantalla completa no disponible. Usa Añadir a pantalla de inicio en el menú del navegador.");
    }
  } catch (error) {
    showToast(`No se pudo activar pantalla completa: ${error.message}`);
  }
}

function updateFullscreenControl() {
  const active = Boolean(document.fullscreenElement);
  fullscreenToggle.textContent = active ? "EXIT FULL" : "FULL";
  fullscreenToggle.classList.toggle("active", active);
  fullscreenToggle.setAttribute("aria-pressed", String(active));
}

function applyCockpitMode(enabled, persist = true) {
  state.cockpitMode = enabled;
  if (enabled && state.deckEditMode) toggleDeckEditMode();
  if (enabled) setEditorMode(false);
  document.body.classList.toggle("cockpit-mode", enabled);
  cockpitToggle.textContent = enabled ? "EXIT CABIN" : "CABIN";
  cockpitToggle.classList.toggle("active", enabled);
  cockpitToggle.setAttribute("aria-pressed", String(enabled));
  if (persist) preferences.set("cockpit", enabled);
}

function applyTheme(theme, persist = true) {
  const selected = themes.has(theme) ? theme : "dark-default";
  document.body.dataset.theme = selected;
  themeSelect.value = selected;
  if (persist) preferences.set("theme", selected);
}

async function toggleActivityReminder() {
  reminderToggle.disabled = true;
  try {
    const result = await actionClient.setAfk({ enabled: !reminderState.armed, testMode: testToggle.checked });
    renderAfkStatus(result);
    writeLog(
      result.enabled
        ? `AFK MODE ENABLED ON PC // ${result.test_mode ? "SIMULATION" : "AUTOMATIC F2"}`
        : "AFK MODE DISABLED // AUTOMATIC CYCLE STOPPED",
      result.enabled ? "success" : "",
    );
  } catch (error) {
    writeLog(`AFK MODE ERROR // ${error.message}`, "error");
    showToast(error.message);
  } finally {
    reminderToggle.disabled = false;
  }
}

async function saveActivityInterval() {
  reminderState.unsavedRange = true;
  const range = parseAfkRange(reminderInterval.value);
  if (!range) {
    reminderInterval.value = intervalRangeLabel(
      reminderState.minIntervalSeconds, reminderState.maxIntervalSeconds,
    );
    showToast("Usa un rango entre 1 y 30 minutos, por ejemplo 1-3");
    return;
  }
  reminderInterval.disabled = true;
  try {
    const result = await requestJson("/api/afk/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        min_interval_seconds: range.minIntervalSeconds,
        max_interval_seconds: range.maxIntervalSeconds,
      }),
    });
    reminderState.unsavedRange = false;
    renderAfkStatus(result);
    const label = intervalRangeLabel(result.min_delay_seconds, result.max_delay_seconds);
    writeLog(`AFK RANGE SET // ${label} MIN`, "success");
    showToast("Rango AFK guardado");
  } catch (error) {
    writeLog(`AFK RANGE ERROR // ${error.message}`, "error");
    showToast(error.message);
  } finally {
    reminderInterval.disabled = false;
  }
}

function renderAfkStatus(status) {
  reminderState.armed = Boolean(status.enabled);
  const liveAfkInTest = reminderState.armed && !status.test_mode && testToggle.checked;
  if (liveAfkInTest && !reminderState.warnedLiveInTest) {
    writeLog("LOCAL TEST MODE // SHARED AFK IS STILL LIVE; STOP EXPLICITLY", "warning");
    showToast("AFK compartido sigue en modo real. Detén el ciclo o confirma la cancelación desde TEST MODE.");
  }
  reminderState.warnedLiveInTest = liveAfkInTest;
  reminderState.minIntervalSeconds = Number(status.min_delay_seconds)
    || reminderState.minIntervalSeconds;
  reminderState.maxIntervalSeconds = Number(status.max_delay_seconds)
    || reminderState.maxIntervalSeconds;
  if (!reminderState.unsavedRange && document.activeElement !== reminderInterval) {
    reminderInterval.value = intervalRangeLabel(
      reminderState.minIntervalSeconds, reminderState.maxIntervalSeconds,
    );
  }
  reminderWidget.classList.toggle("armed", reminderState.armed);
  reminderToggle.setAttribute("aria-pressed", String(reminderState.armed));
  if (!reminderState.armed) {
    reminderCountdown.textContent = "OFF";
    return;
  }
  const totalSeconds = Math.max(0, Number(status.next_in_seconds) || 0);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  reminderCountdown.textContent = `${minutes}:${seconds}`;
  if (status.last_error) writeLog(`AFK MODE ERROR // ${status.last_error}`, "error");
}

async function syncAfkStatus() {
  try {
    renderAfkStatus(await actionClient.getAfk());
  } catch (error) {
    if (reminderState.armed) writeLog(`AFK STATUS ERROR // ${error.message}`, "error");
  }
}

function setConnection(kind, text) {
  const wrapper = document.querySelector(".system-state");
  wrapper.className = `system-state ${kind}`;
  document.querySelector("#status-text").textContent = text;
  const telemetryState = document.querySelector("#telemetry-state");
  if (telemetryState) telemetryState.textContent = kind === "online" ? "ONLINE" : text;
}

function moduleDetails(page) {
  const descriptions = {
    flight: "VEHICLE CONTROL / FLIGHT SYSTEMS",
    combat: "TACTICAL CONTROL / WEAPON SYSTEMS",
    mining: "RESOURCE CONTROL / EXTRACTION SYSTEMS",
    salvage: "RESOURCE CONTROL / SALVAGE SYSTEMS",
    fps: "PERSONAL CONTROL / FIELD SYSTEMS",
    mobiglas: "PERSONAL INTERFACE / NAVIGATION",
    camera: "CAPTURE CONTROL / OBS SYSTEMS",
  };
  const sequence = Math.max(1, state.pages.findIndex((item) => item.id === page.id) + 1);
  return {
    code: `MOD-${String(sequence).padStart(2, "0")}`,
    subtitle: descriptions[page.id] || "TACTICAL CONTROL MATRIX",
  };
}

function renderTelemetry(page) {
  // Keep the deck usable if the browser has cached an older index.html while
  // it already received a newer app.js. The telemetry panel is desktop-only.
  if (!page || !telemetryProfile || !telemetryModule || !telemetryButtons || !telemetryMode) return;
  const profile = state.profiles.find((item) => item.id === state.activeProfile);
  telemetryProfile.textContent = (profile?.name || state.activeProfile || "—").toUpperCase();
  telemetryModule.textContent = page.name.toUpperCase();
  telemetryButtons.textContent = String(page.buttons.length).padStart(2, "0");
  telemetryMode.textContent = testToggle.checked || state.forceTestMode ? "TEST" : "LIVE";
}

function renderNav() {
  nav.replaceChildren(...state.pages.map((page) => {
    const button = document.createElement("button");
    button.className = `nav-button ${page.id === state.activePage ? "active" : ""}`;
    button.type = "button";
    const icon = document.createElement("span");
    icon.textContent = page.icon || "·";
    button.append(icon, document.createTextNode(page.name));
    button.addEventListener("click", () => selectPage(page.id));
    return button;
  }));
}

function renderProfileOptions() {
  profileSelect.replaceChildren(...state.profiles.map((profile) => {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = profile.name;
    option.selected = profile.id === state.activeProfile;
    return option;
  }));
}

async function loadProfile(profileId) {
  const result = await requestJson(`/api/profiles/${encodeURIComponent(profileId)}`);
  state.configRevision = result.revision;
  state.activeProfile = result.profile.id;
  state.pages = result.profile.pages;
  const savedPage = navigation.deckPage(state.activeProfile);
  state.activePage = state.pages.find((page) => page.id === savedPage)?.id || state.pages[0]?.id || null;
  state.editingId = null;
  state.configWarnings = result.warnings || [];
  preferences.set("profile", state.activeProfile);
  renderProfileOptions();
  if (state.activePage) selectPage(state.activePage);
  showConfigurationWarnings();
}

function showConfigurationWarnings() {
  if (!state.configWarnings.length) return;
  const first = state.configWarnings[0];
  writeLog(`CONFIG WARNING // ${first.path} // ${first.message}`, "warning");
  showToast(`${state.configWarnings.length} botón(es) con error; fueron deshabilitados.`);
}

function selectPage(pageId) {
  state.activePage = pageId;
  const page = state.pages.find((item) => item.id === pageId);
  if (!page) return;
  navigation.setDeckPage(state.activeProfile, pageId);
  title.textContent = page.name;
  const details = moduleDetails(page);
  // These fields were introduced after the original module header. Guarding
  // them avoids blocking button rendering during a mixed cached deployment.
  if (moduleId) moduleId.textContent = details.code;
  if (pageSubtitle) pageSubtitle.textContent = details.subtitle;
  grid.classList.toggle("flight-compact", page.id === "flight");
  grid.replaceChildren(...page.buttons.map(createDeckButton));
  grid.classList.remove("page-enter");
  void grid.offsetWidth;
  grid.classList.add("page-enter");
  renderTelemetry(page);
  renderNav();
}

function toggleDeckEditMode() {
  state.deckEditMode = !state.deckEditMode;
  document.body.classList.toggle("deck-editing", state.deckEditMode);
  document.querySelector("#edit-toolbar").hidden = !state.deckEditMode;
  const control = document.querySelector("#open-editor");
  control.classList.toggle("active", state.deckEditMode);
  control.textContent = state.deckEditMode ? "DONE" : "EDIT";
  control.setAttribute("aria-label", state.deckEditMode ? "Desactivar modo Edit" : "Activar modo Edit");
  if (!state.deckEditMode) setEditorMode(false);
  if (state.activePage) selectPage(state.activePage);
}

function openNewButtonEditor() {
  startNewButton();
  setEditorMode(true);
}

function setEditorMode(enabled) {
  deck.setEditing(enabled);
  if (enabled) {
    renderEditorList();
    if (state.editingId === null) startNewButton();
  }
}

function updateActionFields() {
  const type = document.querySelector("#field-type").value;
  document.querySelector(".hotkey-option").hidden = type !== "hotkey";
  document.querySelector('[data-action="macro"]').hidden = type !== "macro";
  document.querySelector('[data-action="obs"]').hidden = type !== "obs";
}

function populatePageSelect(selectedPage) {
  const select = document.querySelector("#field-page");
  select.replaceChildren(...state.pages.map((page) => {
    const option = document.createElement("option");
    option.value = page.id;
    option.textContent = page.name;
    option.selected = page.id === selectedPage;
    return option;
  }));
}

function populateProfileSelect(selectedProfile) {
  const select = document.querySelector("#field-profile");
  select.replaceChildren(...state.profiles.map((profile) => {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = profile.name;
    option.selected = profile.id === selectedProfile;
    return option;
  }));
}

async function populatePagesForProfile(profileId, selectedPage = null) {
  if (profileId === state.activeProfile) {
    populatePageSelect(selectedPage || state.pages[0]?.id);
    return;
  }
  const result = await requestJson(`/api/profiles/${encodeURIComponent(profileId)}`);
  const select = document.querySelector("#field-page");
  select.replaceChildren(...result.profile.pages.map((page) => {
    const option = document.createElement("option");
    option.value = page.id;
    option.textContent = page.name;
    option.selected = page.id === selectedPage;
    return option;
  }));
}

function renderEditorList() {
  editorList.replaceChildren(...state.pages.map((page) => {
    const group = document.createElement("section");
    group.className = "catalogue-group";
    const heading = document.createElement("h3");
    heading.textContent = `${page.icon || "·"} ${page.name}`;
    group.append(heading);
    page.buttons.forEach((item, index) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `catalogue-item ${item.id === state.editingId ? "active" : ""}`;
      row.setAttribute("aria-label", `Editar ${item.name}`);
      const name = document.createElement("span");
      name.textContent = item.name;
      const keys = document.createElement("code");
      keys.textContent = item._config_error ? "CONFIG ERROR" : (actionType(item) === "obs" ? `OBS · ${item.obsAction}` : (item.macro ? `MACRO ×${item.macro.length}` : item.keys));
      row.append(name, keys);
      row.addEventListener("click", () => editButton(page.id, item, index));
      group.append(row);
    });
    return group;
  }));
}

function startNewButton() {
  state.editingRevision = state.configRevision;
  state.editingId = null;
  state.editingProfile = null;
  state.editingPage = null;
  state.editingPosition = null;
  state.editingItem = null;
  buttonForm.reset();
  document.querySelector("#field-type").value = "hotkey";
  updateActionFields();
  document.querySelector("#field-id").dataset.manual = "";
  populateProfileSelect(state.activeProfile);
  populatePageSelect(state.activePage || state.pages[0]?.id);
  document.querySelector("#form-title").textContent = "New Button";
  document.querySelector("#form-state").textContent = "NEW";
  deleteButton.hidden = true;
  document.querySelector("#duplicate-button").hidden = true;
  document.querySelector("#move-up-button").hidden = true;
  document.querySelector("#move-down-button").hidden = true;
  deleteConfirm.hidden = true;
  setFormMessage("");
  renderEditorList();
  document.querySelector("#field-name").focus();
}

function editButton(pageId, item, position = null) {
  state.editingRevision = state.configRevision;
  state.editingId = item.id;
  state.editingProfile = state.activeProfile;
  state.editingPage = pageId;
  state.editingPosition = position ?? state.pages.find((page) => page.id === pageId)?.buttons.indexOf(item) ?? 0;
  state.editingItem = structuredClone(item);
  document.querySelector("#field-name").value = item.name;
  document.querySelector("#field-id").value = item.id;
  document.querySelector("#field-id").dataset.manual = "true";
  document.querySelector("#field-keys").value = item.keys || "";
  document.querySelector("#field-type").value = actionType(item);
  document.querySelector("#field-hold").value = Number(item.hold_ms) || 0;
  document.querySelector("#field-macro").value = item.macro
    ? JSON.stringify(item.macro, null, 2)
    : "";
  document.querySelector("#field-icon").value = item.icon || "";
  document.querySelector("#field-color").value = colors.has(item.color) ? item.color : "cyan";
  document.querySelector("#field-disabled").checked = Boolean(item.disabled);
  document.querySelector("#field-obs-action").value = item.obsAction || "toggle_recording";
  document.querySelector("#field-scene-name").value = item.sceneName || "";
  document.querySelector("#field-input-name").value = item.inputName || "";
  document.querySelector("#field-source-name").value = item.sourceName || "";
  document.querySelector("#field-visible").value = String(item.visible ?? true);
  updateActionFields();
  populateProfileSelect(state.activeProfile);
  populatePageSelect(pageId);
  document.querySelector("#form-title").textContent = item.name;
  document.querySelector("#form-state").textContent = "EDITING";
  deleteButton.hidden = false;
  document.querySelector("#duplicate-button").hidden = false;
  document.querySelector("#move-up-button").hidden = false;
  document.querySelector("#move-down-button").hidden = false;
  deleteConfirm.hidden = true;
  setFormMessage("");
  renderEditorList();
}

function formPayload() {
  const type = document.querySelector("#field-type").value;
  const targetProfile = document.querySelector("#field-profile").value;
  const icon = document.querySelector("#field-icon").value.trim();
  const macroText = document.querySelector("#field-macro").value.trim();
  let macro = null;
  if (type === "macro" && macroText) {
    macro = JSON.parse(macroText);
    if (!Array.isArray(macro)) throw new Error("Macro JSON must be an array of steps.");
  }
  return {
    profile_id: state.editingId === null ? targetProfile : (state.editingProfile || state.activeProfile),
    target_profile_id: state.editingId === null ? null : targetProfile,
    page_id: document.querySelector("#field-page").value,
    button: {
      id: document.querySelector("#field-id").value.trim(),
      name: document.querySelector("#field-name").value.trim(),
      type,
      keys: type === "hotkey" ? document.querySelector("#field-keys").value.trim() : null,
      macro: type === "macro" ? macro : null,
      obsAction: type === "obs" ? document.querySelector("#field-obs-action").value : null,
      sceneName: type === "obs" ? document.querySelector("#field-scene-name").value.trim() || null : null,
      inputName: type === "obs" ? document.querySelector("#field-input-name").value.trim() || null : null,
      sourceName: type === "obs" ? document.querySelector("#field-source-name").value.trim() || null : null,
      visible: type === "obs" ? document.querySelector("#field-visible").value === "true" : null,
      hold_ms: Number.parseInt(document.querySelector("#field-hold").value, 10) || 0,
      icon: icon || null,
      color: document.querySelector("#field-color").value,
      disabled: document.querySelector("#field-disabled").checked,
    },
  };
}

async function exportBackup() {
  try {
    const { blob, filename } = await requestDownload("/api/backup/export");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    writeLog(`BACKUP EXPORTED // ${filename} // OBS PASSWORD EXCLUDED`, "success");
    showToast("Backup exportado correctamente");
  } catch (error) {
    writeLog(`BACKUP ERROR // ${error.message}`, "error");
    showToast(error.message);
  }
}

async function importBackup(event) {
  const revision = state.configRevision;
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    showToast("El backup supera el límite de 2 MB.");
    return;
  }
  let text;
  let parsed;
  try {
    text = await file.text();
    parsed = JSON.parse(text);
  } catch (error) {
    writeLog(`IMPORT REJECTED // JSON mal formado: ${error.message}`, "error");
    showToast("El archivo no contiene JSON válido");
    return;
  }
  const containsPassword = Boolean(parsed?.secrets?.obs_password_included);
  const warning = containsPassword
    ? "Este backup declara que contiene una contraseña OBS y reemplazará la configuración actual."
    : "La configuración actual será reemplazada; la contraseña OBS local se conservará.";
  if (!window.confirm(`${warning}\n\nSe creará primero un backup local automático. ¿Continuar?`)) return;
  try {
    const result = await requestJson("/api/backup/import", {
      revision,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: text,
    });
    const config = await requestJson("/api/profiles");
    state.profiles = config.profiles;
    const nextProfile = state.profiles.some((profile) => profile.id === state.activeProfile)
      ? state.activeProfile
      : (state.profiles.find((profile) => profile.id === "default")?.id || state.profiles[0]?.id);
    await loadProfile(nextProfile);
    renderEditorList();
    startNewButton();
    writeLog(`BACKUP IMPORTED // LOCAL SAFETY COPY: ${result.local_backup}`, "success");
    showToast("Configuración importada correctamente");
  } catch (error) {
    writeLog(`IMPORT REJECTED // ${error.message}`, "error");
    showToast(error.message);
  }
}

async function reloadConfiguration() {
  const config = await requestJson(`/api/profiles/${encodeURIComponent(state.activeProfile)}`);
  state.configRevision = config.revision;
  state.pages = config.profile.pages;
  state.configWarnings = config.warnings || [];
  if (!state.pages.some((page) => page.id === state.activePage)) state.activePage = state.pages[0].id;
  selectPage(state.activePage);
  renderEditorList();
  showConfigurationWarnings();
}

async function saveButton(event) {
  event.preventDefault();
  const originalId = state.editingId;
  const url = originalId === null ? "/api/buttons" : `/api/buttons/${encodeURIComponent(originalId)}`;
  const method = originalId === null ? "POST" : "PUT";
  setFormMessage("SAVING // WRITING CONFIG...", "");
  try {
    const payload = formPayload();
    const result = await requestJson(url, {
      revision: state.editingRevision,
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    state.editingId = result.button.id;
    const targetProfile = payload.target_profile_id || payload.profile_id;
    if (targetProfile !== state.activeProfile) await loadProfile(targetProfile);
    else await reloadConfiguration();
    const page = state.pages.find((candidate) => candidate.id === payload.page_id);
    const saved = page?.buttons.find((candidate) => candidate.id === result.button.id);
    if (saved) editButton(page.id, saved, page.buttons.indexOf(saved));
    setFormMessage(`SAVED // ${result.button.id} // BACKUP ${result.local_backup}`);
    showToast("Button saved to config/buttons.json");
  } catch (error) {
    setFormMessage(`ERROR // ${error.message}`, "error");
  }
}

async function duplicateCurrentButton() {
  if (!state.editingItem || !state.editingProfile || !state.editingPage) return;
  const existingIds = new Set(state.pages.flatMap((page) => page.buttons.map((button) => button.id)));
  let copyId = `${state.editingItem.id}-copy`;
  let suffix = 2;
  while (existingIds.has(copyId)) copyId = `${state.editingItem.id}-copy-${suffix++}`;
  const copy = structuredClone(state.editingItem);
  delete copy._config_error;
  copy.id = copyId;
  copy.name = `${copy.name} Copy`;
  try {
    const result = await requestJson("/api/buttons", {
      revision: state.editingRevision,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profile_id: state.editingProfile,
        page_id: state.editingPage,
        button: copy,
      }),
    });
    await reloadConfiguration();
    const page = state.pages.find((candidate) => candidate.id === state.editingPage);
    const duplicate = page?.buttons.find((candidate) => candidate.id === copyId);
    if (duplicate) editButton(page.id, duplicate, page.buttons.indexOf(duplicate));
    setFormMessage(`DUPLICATED // ${copyId} // BACKUP ${result.local_backup}`);
  } catch (error) {
    setFormMessage(`ERROR // ${error.message}`, "error");
  }
}

async function moveCurrentButton(direction) {
  if (state.editingId === null || state.editingPosition === null) return;
  const payload = formPayload();
  payload.position = Math.max(0, state.editingPosition + direction);
  try {
    const result = await requestJson(`/api/buttons/${encodeURIComponent(state.editingId)}`, {
      revision: state.editingRevision,
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const targetProfile = payload.target_profile_id || payload.profile_id;
    if (targetProfile !== state.activeProfile) await loadProfile(targetProfile);
    else await reloadConfiguration();
    const page = state.pages.find((candidate) => candidate.id === payload.page_id);
    const moved = page?.buttons.find((candidate) => candidate.id === result.button.id);
    if (moved) editButton(page.id, moved, page.buttons.indexOf(moved));
    setFormMessage(`MOVED // POSITION ${(page?.buttons.indexOf(moved) ?? 0) + 1} // BACKUP ${result.local_backup}`);
  } catch (error) {
    setFormMessage(`ERROR // ${error.message}`, "error");
  }
}

async function deleteCurrentButton() {
  if (state.editingId === null) return;
  const id = state.editingId;
  try {
    const result = await requestJson(
      `/api/buttons/${encodeURIComponent(id)}?profile_id=${encodeURIComponent(state.editingProfile || state.activeProfile)}`,
      { method: "DELETE", revision: state.editingRevision },
    );
    state.editingId = null;
    await reloadConfiguration();
    startNewButton();
    setFormMessage(`DELETED // ${id} // BACKUP ${result.local_backup}`);
    showToast("Button deleted from config/buttons.json");
  } catch (error) {
    deleteConfirm.hidden = true;
    setFormMessage(`ERROR // ${error.message}`, "error");
  }
}

function setFormMessage(message, type = "") {
  formMessage.textContent = message;
  formMessage.className = `form-message ${type}`;
}

function createDeckButton(item, index) {
  const button = document.createElement("button");
  const color = colors.has(item.color) ? item.color : "cyan";
  const type = actionType(item);
  button.className = `deck-button ${color} action-${type}`;
  button.type = "button";
  button.disabled = Boolean(item.disabled) && !state.deckEditMode;
  button.dataset.index = String(index + 1).padStart(2, "0");
  button.style.setProperty("--card-index", String(Math.min(index, 7)));
  button.title = item._config_error || (item.disabled ? "Configura una acción válida para habilitar este botón" : item.name);

  let icon = null;
  if (customIconPattern.test(item.icon || "")) {
    icon = document.createElement("span");
    icon.className = "key-icon custom-icon";
    const image = document.createElement("img");
    image.src = `/${item.icon}`;
    image.alt = "";
    image.setAttribute("aria-hidden", "true");
    image.addEventListener("error", () => {
      icon?.remove();
      button.classList.remove("has-image");
      button.classList.add("no-icon");
    }, { once: true });
    icon.append(image);
    button.classList.add("has-image");
  } else if (item.icon) {
    icon = document.createElement("span");
    icon.className = "key-icon";
    icon.textContent = item.icon;
    button.classList.add("has-symbol");
  } else {
    button.classList.add("no-icon");
  }
  const name = document.createElement("span");
  name.className = "key-name";
  name.textContent = item.name;
  const binding = document.createElement("span");
  binding.className = "key-binding";
  const holdMs = Number(item.hold_ms) || 0;
  const holdLabel = holdMs > 0 ? ` · HOLD ${(holdMs / 1000).toFixed(1)}S` : "";
  const actionLabel = item._config_error ? "CONFIG ERROR" : (actionType(item) === "obs" ? `OBS · ${item.obsAction}` : (item.macro ? `MACRO · ${item.macro.length} STEPS` : `${item.keys}${holdLabel}`));
  binding.textContent = item.disabled ? `${actionLabel} // DISABLED` : actionLabel;
  if (icon) button.append(icon);
  button.append(name, binding);
  button.addEventListener("click", () => {
    if (state.deckEditMode) {
      editButton(state.activePage, item, index);
      setEditorMode(true);
    } else {
      sendCommand(item, button);
    }
  });
  return button;
}

async function sendCommand(item, element) {
  const profileId = state.activeProfile;
  const testMode = testToggle.checked || state.forceTestMode;
  commandFeedback.begin(item, element);
  try {
    const body = await actionClient.execute({ profileId, buttonId: item.id }, { testMode });
    commandFeedback.success(body, element);
  } catch (error) {
    commandFeedback.error(error, element);
  } finally {
    commandFeedback.finish(element);
  }
}

async function boot() {
  try {
    const [config, status] = await Promise.all([requestJson("/api/profiles"), requestJson("/api/status")]);
    state.profiles = config.profiles;
    state.forceTestMode = status.force_test_mode;
    const savedTheme = preferences.get("theme");
    applyTheme(themes.has(savedTheme) ? savedTheme : status.default_theme, false);
    document.querySelector("#deck-title").textContent = config.title || "NOVA DECK // SC";
    if (state.forceTestMode) {
      testToggle.checked = true;
      testToggle.disabled = true;
      writeLog("SERVER TEST MODE // KEY OUTPUT HARD-LOCKED");
    }
    setConnection("online", state.forceTestMode ? "TEST LOCK" : "SYSTEM ONLINE");
    if (!status.configuration?.ok) throw new Error(`Configuración inválida: ${status.configuration?.error || "error desconocido"}`);
    const savedProfile = navigation.snapshot().deckProfile || preferences.get("profile");
    const initialProfile = state.profiles.some((profile) => profile.id === savedProfile)
      ? savedProfile
      : (state.profiles.find((profile) => profile.id === "default")?.id || state.profiles[0]?.id);
    if (!initialProfile) throw new Error("No hay perfiles configurados.");
    await loadProfile(initialProfile);
    await syncAfkStatus();
    clearInterval(reminderState.poll);
    reminderState.poll = setInterval(syncAfkStatus, 1000);
    await shell.start();
  } catch (error) {
    setConnection("error", "OFFLINE");
    writeLog(`BOOT ERROR // ${error.message}`, "error");
    showToast(error.message);
  }
}

boot();
