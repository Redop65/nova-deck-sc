import { systems } from "./route-systems.js";
export { demoMap } from "./route-systems.js";

// Local, open-ended itinerary. Distances are directional and only between orbits.
export const limit = 11;
export const key = name => name.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "")
  .replace(/[\s-]+/g, " ").replace(/\barea ?18\b/g, "area18").replace(/\bmicro tech\b/g, "microtech").trim();

export function systemMap({system, places, edges, historical = []}, allowHistory = false) {
  if (!systems.includes(system)) throw Error("Sistema no disponible.");
  const names = new Map(), distances = new Map(), versions = new Map();
  for (const p of places) {
    if (p.system !== system || !p.orbitId) continue;
    const label = key(p.name);
    if (names.has(label) && names.get(label)?.orbitId !== p.orbitId) names.set(label, null);
    else names.set(label, p);
  }
  for (const [a,b,d] of edges) {
    if (Number.isFinite(d) && d > 0) distances.set(a + ":" + b, d);
  }
  if (allowHistory) for (const [a,b,d,version] of historical) {
    const id = a + ":" + b;
    if (!distances.has(id) && Number.isFinite(d) && d > 0 && /^4\.\d+(\.\d+){0,2}$/.test(version)) {
      distances.set(id,d);
      versions.set(id,version);
    }
  }
  return {
    system,
    places: [...names.values()].filter(Boolean).sort((a,b) => a.name.localeCompare(b.name)),
    lookup(name) {
      const label = key(name || "");
      return system === "Pyro" && label === "checkmate" && !names.has(label)
        ? names.get("checkmate station") : names.get(label);
    },
    historicalVersion: (a,b) => versions.get(a.orbitId + ":" + b.orbitId),
    distance: (a,b) => a.system !== system || b.system !== system ? undefined :
      a.orbitId === b.orbitId ? 0 : distances.get(a.orbitId + ":" + b.orbitId),
  };
}

export function stantonMap(input) {
  return systemMap({...input, system:"Stanton"});
}

export function objectives(records, map) {
  return [...records].reverse().flatMap(record => record.steps.map(step => {
    const candidate = step.candidates.length === 1 ? step.candidates[0] : null;
    const place = map.lookup(step.destination);
    const known = place && candidate?.system === map.system &&
      (!candidate.orbitId || place.orbitId === candidate.orbitId) &&
      ["pickup", "delivery", "visit"].includes(step.action);
    return { id: step.id, record: record.id, title: record.title, endsAt: record.endsAt, action: step.action,
      destination: step.destination || step.text, place: known ? place : null };
  }));
}

// Selected steps stay in observed order within a contract. Never infer that
// unselected pickups happened: a delivery needs a pickup or explicit confirmation.
export function prerequisites(tasks, onboard) {
  const last = new Map(), collected = new Set();
  return tasks.map((task, i) => {
    if (task.action === "pickup") collected.add(task.record);
    if (task.action === "delivery" && !collected.has(task.record) && !onboard.has(task.id)) {
      throw Error("Entrega en " + task.destination + ": incluye la recogida previa o confirma la carga a bordo.");
    }
    const mask = last.get(task.record) || 0;
    last.set(task.record, 1 << i);
    return mask;
  });
}

export function optimize(map, origin, tasks, onboard = new Set(), ranks = null) {
  if (!origin) throw Error("Selecciona el punto de partida en " + map.system + ".");
  if (!tasks.length || tasks.length > limit) throw Error("Elige de 1 a " + limit + " objetivos pendientes.");
  if (tasks.some(t => !t.place)) throw Error("Revisa los destinos en el registro.");
  if (origin.system !== map.system || tasks.some(t => t.place.system !== map.system)) {
    throw Error("Las paradas deben pertenecer al mismo sistema.");
  }
  const requires = prerequisites(tasks, onboard);
  // A higher-priority contract finishes before a lower one starts. Ties stay
  // free for the distance solver, without relaxing pickup/delivery order.
  if (ranks) tasks.forEach((task, i) => {
    tasks.forEach((other, j) => {
      if (ranks.get(other.record) < ranks.get(task.record)) requires[i] |= 1 << j;
    });
  });
  const n = tasks.length, all = (1 << n) - 1, memo = new Map();
  const locations = [...tasks.map(t => t.place), origin];
  const costs = locations.map(a => locations.map(b => map.distance(a,b)));
  // Held–Karp with precedence constraints. At most 11 * 2^10 + 1 states.
  function best(mask, last) {
    if (mask === all) return { gm: 0, stops: 0 };
    const state = mask * (n + 1) + last;
    if (memo.has(state)) return memo.get(state);
    let result = null;
    for (let i = 0; i < n; i++) {
      if ((mask & (1 << i)) || (mask & requires[i]) !== requires[i]) continue;
      const leg = costs[last][i];
      if (leg == null) continue;
      const tail = best(mask | (1 << i), i);
      if (!tail) continue;
      const gm = leg + tail.gm;
      const stops = tail.stops + Number(last === n || locations[last] !== locations[i]);
      if (!result || gm < result.gm || (gm === result.gm && stops < result.stops)) {
        result = { gm, stops, i, tail };
      }
    }
    memo.set(state, result);
    return result;
  }
  const route = best(0, n);
  if (!route) throw Error("Faltan distancias vigentes para conectar todos los destinos. Revisa el catálogo o reduce la selección.");
  const stops = [];
  let previous = n;
  for (let r = route; r.tail; r = r.tail) {
    const task = tasks[r.i];
    if (!stops.length || stops[stops.length - 1].place !== task.place) {
      stops.push({ place: task.place, leg: costs[previous][r.i],
        historical: map.historicalVersion(locations[previous], task.place), tasks: [] });
    }
    stops[stops.length - 1].tasks.push(task);
    previous = r.i;
  }
  const baseline = tasks.reduce((sum, _, i) => sum + costs[i ? i - 1 : n][i], 0);
  return { stops, gm: route.gm, baseline: Number.isFinite(baseline) ? baseline : null };
}
