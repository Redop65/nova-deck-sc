import { limit, objectives, optimize, systemMap } from "./route-optimizer.js";
import { systems, detectedSystem, demoMap, demoContract } from "./route-systems.js";
import { priorities } from "./route-planning.js";
import { missionMap } from "./mission-map.js";
import { routeConsole } from "./route-console.js";

const fmt = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 });
const gm = value => fmt.format(value) + " Gm";
const verbs = { pickup: "Recogida", delivery: "Entrega", visit: "Visita" };

export function createMissionRoute(ui, root, announce = () => {}, confirmStop = text => globalThis.confirm(text),
    getStorage = () => root.ownerDocument.defaultView.localStorage, loadAtlas = () => {}, loadPositions) {
  const { node } = ui;
  const panel = node("details", "mc-panel mr-panel");
  const title = node("summary", "", "Ruta de misiones · Stanton");
  const intro = node("small", "mw-source");
  const nav = node("div","mr-tools mr-systems");
  const detection = node("small","mw-source");
  const switchNote = node("small","mc-note");
  const switchTools = node("div","mr-tools");
  const history = node("input");
  history.type = "checkbox";
  const consent = node("label","mr-check");
  consent.append(history,node("span","","Permitir distancias históricas 4.x · Pueden haber cambiado"));
  const mapRoot = node("div");
  const refresh = ui.button("Actualizar catálogo", () => loadAtlas(system));
  const origin = node("select");
  origin.setAttribute("aria-label", "Origen en Stanton");
  const choices = node("div", "mc-list"), note = node("small", "mc-note");
  const itinerary = node("ol", "mr-itinerary");
  const next = node("strong", "mr-next");
  next.setAttribute("role", "status");
  const result = node("div", "mr-result");
  const compare = node("small", "mw-source");
  result.append(next, compare);
  const graph = missionMap(ui,mapRoot,choose,place=>{
    origin.value=place.name;
    if (tracking) compute();
    else clearResult();
  },loadPositions);
  // Only explicitly confirmed destinations from this session; older saves
  // contain a count, not names. Never guess which stations were visited.
  const confirmed=new Map();
  const reset = ui.button("Limpiar", () => { stop(); completed=0; confirmed.clear(); selected.clear(); cargo.clear(); draw(); });
  const run = ui.button("Optimizar ruta", compute);
  const follow = ui.button("Seguir ruta", () => {
    if (tracking) { stop(); clearResult(); }
    else if (current) {
      tracking = true;
      follow.textContent = "Detener seguimiento";
      compute();
    }
  });
  const advance = ui.button("Confirmar parada", complete);
  const notice = node("small", "mc-note");
  notice.setAttribute("role", "status");
  const tracker = node("div", "mr-tracker");
  tracker.append(notice, advance, follow);
  advance.hidden = follow.hidden = true;
  const controls = node("div", "mc-row");
  controls.append(run, reset);
  panel.append(title, nav, detection, switchNote, switchTools, intro, consent, refresh, mapRoot, origin, node("small", "mw-source",
    "Marca solo lo pendiente. Se conserva el orden de cada seguimiento. Revisa plazos y posibles duplicados."),
    choices, controls, note, tracker, result);
  root.append(panel);
  const selected = new Set(), cargo = new Set();
  let system = "Stanton", preference = "AUTO", detected, atlas, requested;
  const selectors = ["AUTO", ...systems].map(name => ui.button(name, () => choose(name)));
  nav.append(...selectors);
  switchTools.append(ui.button("Cambiar sistema", () => activate(requested)),
    ui.button("Cancelar cambio", cancelSwitch));
  switchTools.hidden = consent.hidden = true;
  ui.listen(history,"change",()=>{
    if (!atlas || Date.now() >= expiresAt) return unavailable();
    stop("Revisa las referencias y vuelve a optimizar.");
    setMap(atlas);
  });
  let map, data, tasks = [], source, location = [], expiration, expiresAt, pausedOrigin;
  let tracking = false, current, lastAlert = "";
  let live, detached=false, completed=0;
  const pending = () => tasks.filter(t=>selected.has(t.id));
  const planner = routeConsole(ui,panel,()=>tracking?compute():clearResult(),
    ()=>({system,map: data && map,tasks:pending(),cargo,origin:origin.value,completed}),resume,getStorage);
  const back = ui.button("Volver a contratos actuales",()=>{
    if (!live) return;
    stop(); detached=false; back.hidden=true; completed=0; confirmed.clear();
    planner.reset(); selected.clear(); cargo.clear(); tasks=[]; data=live;
    origin.value=""; draw();
  });
  back.hidden=true;
  const progress=node("small","mw-source");
  result.append(progress,planner.metrics,itinerary);
  controls.before(planner.box,back);
  function resume({records,saved,cargo:loaded}) {
    stop("Copia independiente · Sin sincronizar con el juego.");
    detached=true; back.hidden=false;
    data={records};tasks=[];completed=saved.completed;confirmed.clear();
    selected.clear();cargo.clear();
    origin.value=saved.origin ? map.lookup(saved.origin).name : "";
    draw();
    for (const t of tasks) selected.add(t.id);
    for (const id of loaded) cargo.add(id);
    draw();compute();
  }
  panel.hidden = result.hidden = true;

  function cancelSwitch() {
    requested=null;
    switchNote.textContent="";
    switchTools.hidden=true;
  }
  function choose(name) {
    const target = name === "AUTO" ? detected || system : name;
    if (target !== system && (selected.size || detached || completed)) {
      requested=name;
      switchNote.textContent="Cambiar a "+target+" descarta la selección de "+system+". Guarda antes de cambiar.";
      switchTools.hidden=false;
      return;
    }
    activate(name);
  }
  function highlight() {
    for (const button of selectors) {
      button.setAttribute("aria-pressed",String(button.textContent===preference));
      button.dataset.systemActive=String(button.textContent===system);
    }
    detection.textContent = (detected ? "Detectado: "+detected : "Sin sistema detectado") +
      " · Planificando en "+system+" · Solo rutas internas";
  }
  function activate(name, force=false) {
    cancelSwitch();
    preference = name;
    const target = name === "AUTO" ? detected || system : name;
    const changed = target !== system;
    system=target;
    highlight();
    if (!changed && !force) return;
    clearTimeout(expiration);
    stop();
    map=atlas=pausedOrigin=null;
    history.checked=false;
    consent.hidden=true;
    selected.clear(); cargo.clear(); tasks=[]; completed=0; confirmed.clear();
    detached=false; back.hidden=true; data=live;
    planner.reset();
    choices.replaceChildren(); origin.replaceChildren();
    origin.setAttribute("aria-label","Origen en "+system);
    intro.textContent="Consultando "+system+"…";
    refresh.hidden=source==="DEMO";
    panel.hidden=false;
    clearResult();
    if (source==="DEMO") setMap(demoMap(system));
    loadAtlas(system);
  }
  function displayMap(start=null,stops=[]) {
    try {
      graph.render({system, detected, places:map?.places || [], start, stops, actual:map && automatic(),
        demo:source==="DEMO", location, confirmed:[...confirmed.values()],
        objectives:data && map ? tasks.map(t=>t.place).filter(Boolean) : []});
    } catch { graph.clear(); }
  }

  function stop(message = "") {
    tracking = false;
    lastAlert = "";
    follow.textContent = "Seguir ruta";
    notice.textContent = message;
    follow.hidden = advance.hidden = true;
  }
  function notify(id, text, phrase) {
    if (lastAlert === id) return;
    lastAlert = id;
    notice.textContent = text;
    announce((source === "DEMO" ? "Simulación. " : "") + phrase);
  }
  function complete() {
    if (!tracking || !current || !data || !map) return;
    if (source === "SC" && Date.now() >= expiresAt) return unavailable();
    const {place, tasks: here} = current;
    const summary = here.map(t => verbs[t.action] + " · #" + t.record).join("\n");
    if (!confirmStop("¿Confirmas todas las operaciones en " + place.name + "?\n" + summary +
        "\nSolo avanzará tu ruta local. No cambia el juego.")) return;
    for (const task of here) {
      selected.delete(task.id);
      cargo.delete(task.id);
      if (task.action === "pickup") {
        for (const t of tasks) {
          if (selected.has(t.id) && t.record === task.record && t.id > task.id && t.action === "delivery") cargo.add(t.id);
        }
      }
    }
    completed+=here.length;
    confirmed.set(place.name,place);
    if (origin.value) origin.value = place.name;
    if (!selected.size) {
      notify("done", "Ruta finalizada", "Ruta finalizada.");
      stop("Ruta finalizada · Paradas confirmadas en este dispositivo.");
    }
    draw();
  }
  function clearResult() {
    if (source) displayMap();
    planner.clear(); progress.textContent="";
    current = null;
    advance.hidden = true;
    follow.hidden = !tracking;
    result.hidden = true;
    itinerary.replaceChildren();
    next.textContent = compare.textContent = "";
    title.textContent = "Ruta de misiones · "+system;
    note.textContent = selected.size + " / " + limit + " objetivos seleccionados";
    run.disabled = !data || !map || !selected.size || selected.size > limit;
  }
  function checkbox(task, label, type, checked) {
    const field = node("input");
    field.type = "checkbox";
    field.checked = checked;
    field.dataset[type] = String(task.id);
    const line = node("label", "mr-check");
    line.append(field, node("span", "", label));
    return line;
  }
  function draw() {
    if (!map || !data) return clearResult();
    choices.hidden = false;
    panel.hidden = false;
    const previous = new Map(tasks.map(t => [t.id, t]));
    const records = source === "DEMO" && system !== "Stanton" && !detached
      ? [demoContract(system)] : data.records;
    tasks = objectives(records, map);
    // A correction on another device must never silently redirect a selected task.
    for (const id of selected) {
      const old = previous.get(id), task = tasks.find(t => t.id === id);
      if (!task?.place || old?.action !== task.action || old?.destination !== task.destination ||
          old?.place?.orbitId !== task.place.orbitId) {
        selected.delete(id);
        cargo.delete(id);
        stop("Objetivo modificado o retirado. Revisa la selección y vuelve a optimizar.");
      }
    }
    const position = choices.scrollTop;
    choices.replaceChildren();
    for (const record of records) {
      const group = node("div", "mr-contract");
      group.append(node("strong", "", (record.title || "Contrato") + " · #" + record.id));
      for (const task of tasks.filter(t => t.record === record.id)) {
        const label = [verbs[task.action], task.destination || "Sin destino"].filter(Boolean).join(" · ");
        if (!task.place) {
          const step = record.steps.find(s=>s.id===task.id);
          const local = step.candidates.length === 1 && step.candidates[0].system === system;
          group.append(node("small", "mw-source", label + (local && !map.lookup(step.destination)
            ? " · Sin referencia orbital" : " · Revisar en el registro o fuera de "+system)));
          continue;
        }
        group.append(checkbox(task, label, "task", selected.has(task.id)));
        if (task.action === "delivery" && selected.has(task.id) &&
            !tasks.some(t => t.record === task.record && t.id < task.id && t.action === "pickup" && selected.has(t.id))) {
          group.append(checkbox(task, "Ya llevo esta carga", "cargo", cargo.has(task.id)));
        } else cargo.delete(task.id);
      }
      choices.append(group);
    }
    choices.scrollTop = position;
    planner.fields(pending());
    clearResult();
    if (tracking && selected.size) compute();
    if (!tasks.length) note.textContent = "Sigue un contrato para comenzar.";
    else if (!tasks.some(t => t.place)) note.textContent = "Sin destinos válidos. Revisa el registro y el catálogo de "+system+".";
  }
  ui.listen(choices, "change", ({target}) => {
    if (!tracking) stop();
    const set = target.dataset.task ? selected : cargo;
    const id = Number(target.dataset.task || target.dataset.cargo);
    if (target.checked) set.add(id);
    else set.delete(id);
    if (!selected.size) stop();
    draw();
  });
  ui.listen(origin, "change", () => tracking ? compute() : clearResult());
  function compute() {
    if (!map || !data) return;
    if (source === "SC" && Date.now() >= expiresAt) return unavailable();
    clearResult();
    const start = origin.value ? map.lookup(origin.value) : automatic();
    try {
      const chosen=pending(), settings=planner.settings();
      const ranks=priorities(settings.mode,map,start,chosen,cargo,settings.rates,settings.earnings,Date.now());
      const plan = optimize(map, start, chosen, cargo, ranks);
      planner.show(plan,settings);
      progress.textContent = completed+" / "+(completed+chosen.length)+" objetivos confirmados · "+plan.stops.length+" paradas pendientes";
      title.textContent = "Ruta · " + plan.stops.length + " paradas · " + gm(plan.gm);
      next.textContent = "Siguiente · " + plan.stops[0].place.name;
      compare.textContent = (plan.baseline == null ? "Orden original sin distancia completa" :
        "Orden del registro: " + gm(plan.baseline) + (plan.gm>plan.baseline?" · Extra: ":" · Ahorro: ") + gm(Math.abs(plan.baseline - plan.gm))) +
        ". Solo entre órbitas; no incluye tramos locales ni regreso.";
      const legacy = plan.stops.some(s=>s.historical);
      note.textContent = (detached?"COPIA LOCAL · ":"")+"Desde " + start.name + " · " + (source === "DEMO" ? "SIMULADO" :
        legacy ? "Estimación con distancias históricas 4.x" : "Referencia orbital UEX");
      for (const stop of plan.stops) {
        const item = node("li");
        item.append(node("strong", "", stop.place.name + " · " + (stop.leg ? gm(stop.leg) : "Misma órbita")));
        if (stop.leg && source === "SC") item.append(node("span",stop.historical?"mc-note":"mw-source",
          stop.historical ? "Histórica · "+stop.historical : "Referencia · 5.x"));
        for (const task of stop.tasks) {
          item.append(node("span", "", verbs[task.action] + " · " + (task.title || "Contrato") + " #" + task.record));
        }
        itinerary.append(item);
      }
      result.hidden = false;
      displayMap(start,plan.stops);
      current = plan.stops[0];
      follow.hidden = false;
      if (tracking) {
        const arrived = !origin.value && start === current.place;
        const name = current.place.name;
        title.textContent = (arrived ? "En destino · " : "Siguiente · ") + name + " · " + gm(plan.gm);
        advance.hidden = false;
        advance.textContent = "Confirmar parada · " + name;
        const text = arrived ? "Ubicación coincidente · " + name + ". Confirma al terminar." :
          "Seguimiento activo · Siguiente parada: " + name;
        notify((arrived ? "here:" : "next:") + name, text,
          arrived ? "Ubicación de destino detectada. Confirma las operaciones." : "Siguiente parada disponible. Revisa la ruta.");
        notice.textContent = text;
      }
    } catch (error) {
      note.textContent = error.message;
      if (tracking) notice.textContent = "Seguimiento en espera";
    }
  }
  function automatic() {
    if (detected !== system) return null;
    return [...location].reverse().map(name => map.lookup(name)).find(Boolean);
  }
  function updateStart(recalculate = true) {
    const start = automatic();
    origin.options[0].textContent = start ? "AUTO · " + start.name : "Selecciona origen en "+system;
    if (recalculate && !origin.value) {
      if (tracking && data) compute();
      else clearResult();
    } else if (recalculate) graph.locate(start,detected,location);
  }
  function setMap(input) {
    const old = pausedOrigin || (origin.value && map?.lookup(origin.value));
    pausedOrigin=null;
    map = systemMap(input,history.checked);
    origin.replaceChildren(...[null, ...map.places].map(place => {
      const option = node("option", "", place?.name || "");
      option.value = place?.name || "";
      return option;
    }));
    if (old) {
      const restored=map.lookup(old.name);
      if (restored && restored.orbitId===old.orbitId && restored.system===old.system) origin.value=restored.name;
      else stop("El origen cambió en el catálogo. Revisa el punto de partida.");
    }
    updateStart(false);
    if (source==="DEMO" && system!=="Stanton" && !old && !automatic()) {
      origin.value=map.lookup(demoContract(system).steps[0].destination).name;
    }
    const count=input.historical?.length || 0;
    consent.hidden = !count;
    intro.textContent = source === "DEMO" ? "DEMO · Distancias simuladas. Sin datos LIVE." :
      "UEX · "+input.edges.length+" tramos 5.x · "+count+" históricos 4.x"+
      (history.checked?" · Históricos habilitados":!input.edges.length?" · Sin distancias 5.x":"");
    if (data) draw();
    else displayMap();
  }
  function unavailable(message) {
    stop("Seguimiento detenido · Actualiza el catálogo de "+system+".");
    clearTimeout(expiration);
    if (origin.value && map) pausedOrigin=map.lookup(origin.value);
    map = atlas = null;
    consent.hidden=true;
    history.checked=false;
    panel.hidden = false;
    choices.replaceChildren();
    origin.replaceChildren();
    intro.textContent = message || "Sin distancias vigentes. Actualiza el catálogo de "+system+".";
    clearResult();
    run.disabled = true;
  }
  return {
    update(reading, mode) {
      const names = reading.location || [];
      const first = mode!==source;
      if (first || names.join("/") !== location.join("/")) {
        source=mode;
        location = names;
        const previous=detected;
        detected=detectedSystem(names);
        if (first) activate("AUTO",true);
        else {
          highlight();
          if (requested==="AUTO" && previous!==detected) cancelSwitch();
          if (map) updateStart();
          else displayMap();
          if (preference==="AUTO" && detected && detected!==previous && detected!==system) choose("AUTO");
        }
      }
      planner.update(reading,mode);
    },
    active(name) { return name===system; },
    positions: graph.positions,
    loadingPositions: graph.loading,
    failed(name,message) {
      if (source!=="SC" || name!==system) return;
      if (!map || Date.now()>=expiresAt) unavailable(message);
      else intro.textContent="No se pudo actualizar UEX. Se mantiene el catálogo vigente de "+system+".";
    },
    catalog(report) {
      if (source !== "SC" || report.system !== system) return;
      clearTimeout(expiration);
      if (!report.route?.places?.length || !Number.isFinite(report.route.validSeconds) ||
          report.route.validSeconds<=0 || !Array.isArray(report.route.edges) ||
          (report.route.system && report.route.system!==system)) return unavailable();
      atlas={...report.route,system};
      expiresAt = Date.now() + report.route.validSeconds * 1000;
      setMap(atlas);
      expiration = setTimeout(unavailable, report.route.validSeconds * 1000);
    },
    render(snapshot) {
      live=snapshot;
      if (!detached) {
        const example = data && source==="DEMO" && system!=="Stanton";
        data=snapshot;
        if (!example) draw();
      }
    },
    invalidate() {
      live=null;
      if (detached || (source==="DEMO" && system!=="Stanton")) return;
      data = null;
      if (tracking) notice.textContent = "Seguimiento en espera";
      choices.hidden = true;
      clearResult();
      note.textContent = "Actualizando objetivos. Si hay un borrador, recarga el registro.";
    },
    dispose() {
      live=null; detached=false; back.hidden=true;completed=0;confirmed.clear();planner.reset();
      stop();
      clearTimeout(expiration);
      selected.clear(); cargo.clear();
      source=null;
      cancelSwitch();
      system="Stanton"; detected=atlas=null;
      intro.textContent=detection.textContent="";
      clearResult(); graph.clear();
      choices.replaceChildren(); origin.replaceChildren();
      panel.hidden = true;
      map = data = source = pausedOrigin = null;
      location = []; tasks = [];
    },
  };
}
