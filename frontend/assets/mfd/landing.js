// One interpretation for Landing Assist and MASTER WARNING. No timers or actions.
export function landingState(report) {
  const m = report?.measured, eta = report?.estimated?.terrainSeconds;
  const radar = m?.radarM, vertical = m?.verticalMps;
  const unknown = { label: "Sin referencia", valid: false };
  if (m?.drive === "TRAVELING") return { label: "En tránsito Quantum", valid: false };
  if (m?.landed === true) return { label: "En tierra", valid: true };
  if (m?.landed !== false || !Number.isFinite(radar) || radar <= 0 || radar > 1e7 ||
      !Number.isFinite(vertical) || Math.abs(vertical) > 1e9) return unknown;
  if (vertical >= 0) return { label: vertical > 0 ? "Ascenso" : "Vertical estable", valid: true };
  // 7C.8A already checks sustained closure and agreement with vertical motion.
  if (!Number.isFinite(eta) || eta < 0 || eta > 60 || vertical >= -.5)
    return { label: "Descenso · sin proyección", valid: false };
  if (vertical > -3 || eta > 10) return { label: "Descenso", valid: true, eta };
  const level = eta <= 5 ? 0 : 1;
  return { label: level ? "Aviso · descenso rápido" : "Crítico · descenso rápido",
    valid: true, level, eta };
}
