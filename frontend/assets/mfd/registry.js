import { actionGroup } from "./action-group.js";
import { operationsChecklist } from "./operations-checklist.js";
import { manualDataDisplay } from "./manual-data-display.js";
import { instruments } from "./instruments.js";
import { masterWarning } from "./master-warning.js";
import { miningComputer } from "./mining-computer.js";
import { logistics } from "./logistics.js";

// Explicit registrations only: JSON cannot choose an import, factory or HTML.
export function createWidgetRegistry(types = [actionGroup, operationsChecklist, manualDataDisplay, miningComputer, ...logistics, ...instruments, masterWarning]) {
  const registered = new Map();
  for (const type of types) {
    if (registered.has(type.kind)) throw new Error(`Widget duplicado: ${type.kind}`);
    registered.set(type.kind, Object.freeze(type));
  }
  return {
    catalogue: () => [...registered.values()].map(({ kind, version, minimum, capabilities, dataSource, supportedVersions }) => ({ kind, version, minimum, capabilities, dataSource, supportedVersions: supportedVersions || [version] })),
    resolve(widget) {
      const type = registered.get(widget.kind);
      if (!type || !(type.supportedVersions || [type.version]).includes(widget.version)) throw new Error("Tipo o versión de widget no soportados.");
      if (!widget.valid) throw new Error(widget.error || "Widget inválido.");
      type.validate(widget.config, widget.version);
      return type;
    },
  };
}
