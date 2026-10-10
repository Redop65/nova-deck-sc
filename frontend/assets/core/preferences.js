// Existing keys retained. Each browser/origin owns its storage; no server
// preference or storage-event synchronization is introduced here.
export const preferenceKeys = Object.freeze({
  profile: "nova-deck-profile",
  test: "nova-deck-test",
  cockpit: "nova-deck-cockpit",
  theme: "nova-deck-theme",
});

export function createPreferences(storage) {
  function key(name) {
    if (!Object.prototype.hasOwnProperty.call(preferenceKeys, name)) throw new Error(`Preferencia desconocida: ${name}`);
    return preferenceKeys[name];
  }
  return {
    get: (name) => storage.getItem(key(name)),
    getBoolean: (name) => storage.getItem(key(name)) === "true",
    set: (name, value) => storage.setItem(key(name), String(value)),
  };
}
