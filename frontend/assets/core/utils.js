export const colors = new Set(["cyan", "blue", "violet", "amber", "orange", "green", "red"]);
export const themes = new Set(["dark-default", "space-blue", "amber-cockpit", "red-alert", "industrial-mining"]);
export const customIconPattern = /^assets\/icons\/[A-Za-z0-9][A-Za-z0-9._-]*\.(svg|png|webp|jpe?g)$/i;

export function slugify(value) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function actionType(item = {}) {
  return item.type || (item.macro ? "macro" : "hotkey");
}

export function intervalMinutesLabel(intervalSeconds) {
  const minutes = Math.max(1, Number(intervalSeconds) || 240) / 60;
  return Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1);
}

export function intervalRangeLabel(minIntervalSeconds, maxIntervalSeconds) {
  const minimum = intervalMinutesLabel(minIntervalSeconds);
  const maximum = intervalMinutesLabel(maxIntervalSeconds);
  return minimum === maximum ? minimum : `${minimum}-${maximum}`;
}

export function parseAfkRange(value) {
  const match = String(value).trim().replace(",", ".")
    .match(/^(\d+(?:\.\d+)?)(?:\s*[-\u2013]\s*(\d+(?:\.\d+)?))?$/);
  if (!match) return null;
  const minimum = Number(match[1]);
  const maximum = Number(match[2] || match[1]);
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum < 1 || maximum > 30 || minimum > maximum) return null;
  return {
    minIntervalSeconds: Math.round(minimum * 60),
    maxIntervalSeconds: Math.round(maximum * 60),
  };
}
