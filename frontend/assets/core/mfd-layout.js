// Logical viewport classification, not user-agent detection or telemetry.
export const layoutVariants = Object.freeze(["phone-portrait", "phone-landscape", "tablet-portrait", "tablet-landscape", "desktop"]);

export function chooseMfdLayout({ width, height }, preference = "auto") {
  if (layoutVariants.includes(preference)) return preference;
  const w = Math.max(1, Number(width) || 1), h = Math.max(1, Number(height) || 1);
  if (w >= 1200 && h >= 650) return "desktop";
  return `${Math.min(w, h) < 600 ? "phone" : "tablet"}-${w > h ? "landscape" : "portrait"}`;
}
