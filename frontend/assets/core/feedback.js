import { actionType } from "./utils.js";

// Presentation only: no API/controller dependency. The caller owns dispatch.
export function createCommandFeedback({ log, logText, toast }, {
  schedule = (callback, delay) => setTimeout(callback, delay),
  vibrate = (duration) => globalThis.navigator?.vibrate?.(duration),
} = {}) {
  function writeLog(message, type = "") {
    log.className = `command-log ${type}`;
    logText.textContent = message;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    schedule(() => toast.classList.remove("show"), 2800);
  }

  return {
    writeLog, showToast,
    begin(item, element) {
      element.classList.remove("success", "error");
      element.classList.add("firing", "active");
      vibrate(25);
      const outgoing = actionType(item) === "obs" ? `OBS · ${item.obsAction}` : (item.macro ? `MACRO ×${item.macro.length}` : item.keys);
      writeLog(`TX // ${item.name.toUpperCase()} [${outgoing}]`);
    },
    success(body, element) {
      element.classList.add("success");
      const mode = body.test_mode ? "SIMULATED" : "SENT";
      if (body.action_type === "macro") {
        writeLog(`ACK // ${body.button.toUpperCase()} // MACRO ${body.steps} STEPS // ${mode}`, "success");
      } else if (body.action_type === "obs") {
        writeLog(`ACK // ${body.button.toUpperCase()} // OBS ${body.obs_action} // ${mode}`, "success");
        showToast(`OBS: ${body.button} // ${mode}`);
      } else {
        const hold = body.hold_ms > 0 ? ` // HOLD ${body.hold_ms}MS` : "";
        writeLog(`ACK // ${body.button.toUpperCase()} // ${body.keys}${hold} // ${mode}`, "success");
      }
    },
    error(error, element) {
      element.classList.add("error");
      writeLog(`ERROR // ${error.message}`, "error");
      showToast(error.message);
    },
    finish(element) {
      schedule(() => element.classList.remove("firing", "active", "success", "error"), 230);
    },
  };
}
