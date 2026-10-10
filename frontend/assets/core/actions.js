// Only catalogue references are sent; never send raw keys/macros from a view.
export function createActionClient({ requestJson }) {
  return {
    execute({ profileId, buttonId }, { testMode = false } = {}) {
      // Serialize synchronously before awaiting: later navigation cannot
      // redirect this press. Exactly one POST, with no automatic retry.
      return requestJson("/api/commands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile_id: profileId, button_id: buttonId, test_mode: testMode }),
      });
    },
    cancelPending() {
      return requestJson("/api/actions/cancel", { method: "POST" });
    },
    getAfk() {
      return requestJson("/api/afk");
    },
    setAfk({ enabled, testMode = false }) {
      return requestJson("/api/afk", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, test_mode: testMode }),
      });
    },
  };
}
