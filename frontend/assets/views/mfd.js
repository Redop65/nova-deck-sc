// Placeholder workspace: no widgets, telemetry, execution or server persistence.
export const mfdScreens = Object.freeze([
  { id: "overview", name: "Overview" },
  { id: "operations", name: "Operations" },
]);

export function createMfdView({ root, profileSelect, screenSelect, heading, profileName, navigation, getProfiles, getDefaultProfile, onError, document }) {
  function render() {
    const profiles = getProfiles();
    if (!profiles.length) throw new Error("No hay perfiles disponibles para MFD.");
    const saved = navigation.snapshot();
    const profile = profiles.find((item) => item.id === saved.mfdProfile)
      || profiles.find((item) => item.id === getDefaultProfile()) || profiles[0];
    const screen = mfdScreens.find((item) => item.id === saved.mfdScreen) || mfdScreens[0];
    profileSelect.replaceChildren(...profiles.map((item) => {
      const option = document.createElement("option");
      option.value = item.id; option.textContent = item.name; return option;
    }));
    screenSelect.replaceChildren(...mfdScreens.map((item) => {
      const option = document.createElement("option");
      option.value = item.id; option.textContent = item.name; return option;
    }));
    profileSelect.value = profile.id; screenSelect.value = screen.id;
    profileName.textContent = profile.name; heading.textContent = screen.name;
    navigation.setMfd(profile.id, screen.id);
  }
  function change() {
    try { navigation.setMfd(profileSelect.value, screenSelect.value); render(); }
    catch (error) { onError(error); }
  }
  profileSelect.addEventListener("change", change);
  screenSelect.addEventListener("change", change);
  return {
    mount() { render(); root.hidden = false; },
    unmount() { root.hidden = true; },
  };
}
