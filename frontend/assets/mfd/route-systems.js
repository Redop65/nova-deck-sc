export const systems = Object.freeze(["Stanton", "Pyro", "Nyx"]);

// Do not infer a system from a destination, a gateway or a partial match.
export function detectedSystem(location = []) {
  const matches = systems.filter(system => location.some(name =>
    [system, system + " System", "Sistema " + system].some(label =>
      label.toLowerCase() === name.trim().toLowerCase())));
  return matches.length === 1 ? matches[0] : null;
}

// Small, closed examples for DEMO only. No simulated leg is a LIVE fallback.
const fixtures = {
  Stanton: [
    ["microTech", "Port Tressler"], ["ArcCorp", "Area18"], ["Hurston", "Lorville"], ["Crusader", "Orison"],
  ],
  Pyro: [
    ["Monox Lagrange Point 4", "Checkmate Station", "orbit"], ["Bloom", "Orbituary"],
    ["Terminus", "Ruin Station"], ["Stanton Gateway (Pyro system)", null, "gateway"],
  ],
  Nyx: [
    ["People's Service Station Delta", null, "station"], ["People's Service Station Alpha", null, "station"],
    ["People's Service Station Theta", null, "station"], ["Pyro Gateway (Nyx system)", null, "gateway"],
  ],
};

export function demoMap(system = "Stanton") {
  const places = fixtures[system].flatMap(([orbit, name, kind = "planet"], i) => {
    const base = {system, orbit, orbitId: i + 1};
    const station = ["Port Tressler","Ruin Station","Orbituary","Checkmate Station"].includes(name);
    return [{...base, name:orbit, kind}, ...(name ? [{...base, name, kind:station?"station":"city"}] : [])];
  });
  // Extra map landmarks do not add fictional connections to the distance matrix.
  const landmarks = {
    Stanton:[["Wala","moon",2],["Daymar","moon",4],["Ita","moon",3],["Euterpe","moon",1]],
    Pyro:[["Pyro I","planet"],["Monox","planet"],["Pyro IV","planet"],["Pyro V","planet"],["Ignis","moon",8]],
    Nyx:[["Nyx I","planet"],["Stanton Gateway (Nyx system)","gateway"]],
  };
  for (const [name,kind,id] of landmarks[system]) {
    const orbitId=id || Math.max(...places.map(p=>p.orbitId))+1;
    const orbit=places.find(p=>p.orbitId===orbitId)?.orbit || name;
    places.push({system,orbitId,orbit,name,kind});
  }
  const edges = [[1,2,60], [1,3,35], [1,4,55], [2,3,25], [2,4,40], [3,4,30]]
    .flatMap(([a,b,d]) => [[a,b,d], [b,a,d]]);
  return {system, places, edges};
}

export function demoContract(system) {
  const steps = fixtures[system].slice(0,3).map(([orbit, name],i) => ({
    id: i+1, action:["pickup","visit","delivery"][i], destination:name || orbit,
    candidates:[{system}],
  }));
  return {id:1, title:"Simulación · " + system, steps};
}
