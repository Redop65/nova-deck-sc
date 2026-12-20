// Navigation only: no catalogue writes, execution clients or cross-tab listeners.
export const navigationKey = "nova-deck-navigation-v1";

export function createNavigation({ deviceStorage, tabStorage } = {}) {
  function read(storage) {
    try { return JSON.parse(storage?.getItem(navigationKey) || "null"); } catch { return null; }
  }
  function identifier(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 200;
  }
  function normalize(raw) {
    const pages = Object.create(null);
    if (raw?.version === 1 && raw.deckPages && typeof raw.deckPages === "object") {
      for (const [profile, page] of Object.entries(raw.deckPages)) {
        if (identifier(profile) && identifier(page)) pages[profile] = page;
      }
    }
    return {
      version: 1, mode: raw?.version === 1 && raw.mode === "mfd" ? "mfd" : "deck",
      deckProfile: raw?.version === 1 && identifier(raw.deckProfile) ? raw.deckProfile : null,
      deckPages: pages,
      mfdProfile: raw?.version === 1 && identifier(raw.mfdProfile) ? raw.mfdProfile : null,
      mfdScreen: raw?.version === 1 && identifier(raw.mfdScreen) ? raw.mfdScreen : "overview",
      mfdFollow: raw?.version === 1 && raw.mfdFollow === true,
      mfdLayout: raw?.version === 1 && ["auto", "phone-portrait", "phone-landscape", "tablet-portrait", "tablet-landscape", "desktop"].includes(raw.mfdLayout) ? raw.mfdLayout : "auto",
    };
  }
  const tab = read(tabStorage);
  const state = normalize(tab?.version === 1 ? tab : read(deviceStorage));
  function save() {
    const encoded = JSON.stringify(state);
    // Tabs retain their own choices across reload. New tabs inherit the last
    // device choice once; active tabs never subscribe to storage events.
    for (const storage of [tabStorage, deviceStorage]) {
      try { storage?.setItem(navigationKey, encoded); } catch { /* In-memory fallback. */ }
    }
  }
  return {
    snapshot: () => ({ ...state, deckPages: { ...state.deckPages } }),
    setMode(mode) {
      if (!["deck", "mfd"].includes(mode)) throw new Error("Modo desconocido.");
      state.mode = mode; save();
    },
    deckPage: (profile) => state.deckPages[profile],
    setDeckPage(profile, page) {
      if (!identifier(profile) || !identifier(page)) return;
      state.deckProfile = profile;
      state.deckPages[profile] = page; save();
    },
    setMfd(profile, screen) {
      if (!identifier(profile) || !identifier(screen)) throw new Error("Navegación MFD inválida.");
      state.mfdProfile = profile; state.mfdScreen = screen; save();
    },
    setMfdLayout(layout) {
      if (!["auto", "phone-portrait", "phone-landscape", "tablet-portrait", "tablet-landscape", "desktop"].includes(layout)) throw new Error("Layout MFD desconocido.");
      state.mfdLayout = layout; save();
    },
    setMfdFollow(enabled) { state.mfdFollow = enabled === true; save(); },
  };
}

export function browserNavigation(browser) {
  function storage(name) {
    try { return browser[name]; } catch { return undefined; }
  }
  return createNavigation({ deviceStorage: storage("localStorage"), tabStorage: storage("sessionStorage") });
}
