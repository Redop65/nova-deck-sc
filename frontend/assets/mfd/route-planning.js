import { limit, optimize } from "./route-optimizer.js";

export function estimate(plan, rates) {
  const { speed, burn, minutes } = rates;
  return {
    seconds: speed > 0 ? plan.gm * 1e6 / speed + plan.stops.length * minutes * 60 : null,
    fuel: burn > 0 ? plan.gm * burn : null,
  };
}

export function priorities(mode, map, start, tasks, cargo, rates, earnings, now) {
  if (mode === "distance" || !start || !tasks.length || tasks.length > limit) return null;
  const ranks = new Map();
  for (const task of tasks) {
    if (ranks.has(task.record)) continue;
    if (mode === "deadline") {
      ranks.set(task.record, task.endsAt > now ? task.endsAt : Infinity);
    } else {
      const income = earnings.get(task.record);
      if (!Number.isFinite(income)) throw Error("Indica el ingreso neto de cada contrato seleccionado.");
      const solo = optimize(map, start, tasks.filter(t => t.record === task.record), cargo);
      const {seconds} = estimate(solo, rates);
      if (!seconds) throw Error("Indica velocidad y tiempo por parada para estimar aUEC/h.");
      ranks.set(task.record, -income * 3600 / seconds);
    }
  }
  return ranks;
}

// Session IDs are not stable across restarts. Store a detached itinerary,
// never raw mission text, game IDs, player location or an active tracking flag.
export function snapshot(tasks, cargo, origin, rates, mode, earnings, completed) {
  const groups = [...new Set(tasks.map(t => t.record))];
  return { version: 1, system:tasks[0].place.system, saved: Date.now(), origin, rates, mode, completed,
    steps: tasks.map(t => ({
      group: groups.indexOf(t.record), destination: t.place.name, action: t.action,
      onboard: cargo.has(t.id), endsAt: t.endsAt ?? null, income: earnings.get(t.record) ?? null,
    })) };
}

export const ranges = {speed:[1,1e9], burn:[0.000001,100], minutes:[0,1440]};
export function restore(raw, map) {
  if (!raw || raw.length > 24000) throw Error("No hay una ruta guardada válida.");
  let saved;
  try { saved = JSON.parse(raw); } catch { throw Error("Ruta guardada dañada."); }
  const invalid = () => { throw Error("Ruta incompatible o destino no disponible en " + map.system + "."); };
  // Original version-1 snapshots predate the system field and are always Stanton.
  if (saved?.version !== 1 || (saved.system ?? "Stanton") !== map.system || !Number.isSafeInteger(saved.saved) ||
      !Number.isSafeInteger(saved.completed) || saved.completed < 0 ||
      typeof saved.origin !== "string" || (saved.origin && !map.lookup(saved.origin)) ||
      !["distance","deadline","profit"].includes(saved.mode) ||
      !Array.isArray(saved.steps) || !saved.steps.length || saved.steps.length > limit) invalid();
  for (const [k,[lo,hi]] of Object.entries(ranges)) {
    const v = saved.rates?.[k];
    if (!(v === null && k !== "minutes") && !(Number.isFinite(v) && v >= lo && v <= hi)) invalid();
  }
  const groups = new Map(), cargo = new Set(), earnings = new Map();
  saved.steps.forEach((s,i) => {
    if (!Number.isInteger(s?.group) || s.group < 0 || s.group >= limit ||
        typeof s.destination !== "string" || !map.lookup(s.destination) ||
        !["visit","pickup","delivery"].includes(s.action) || typeof s.onboard !== "boolean" ||
        (s.endsAt !== null && (!Number.isSafeInteger(s.endsAt) || s.endsAt <= 0 || s.endsAt >= 253402300800000)) ||
        (s.income !== null && (!Number.isFinite(s.income) || Math.abs(s.income) > 1e12))) invalid();
    const id = s.group+1;
    if (!groups.has(id)) groups.set(id,{id, title:"Ruta guardada", endsAt:s.endsAt, steps:[]});
    if (s.income !== null) earnings.set(id,s.income);
    if (s.onboard && s.action === "delivery") cargo.add(i+1);
    groups.get(id).steps.push({id:i+1, action:s.action, destination:s.destination, candidates:[{system:map.system}]});
  });
  return {saved, records:[...groups.values()].reverse(), cargo, earnings};
}
