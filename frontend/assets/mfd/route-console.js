import { ranges, estimate, restore, snapshot } from "./route-planning.js";

const fmt = new Intl.NumberFormat("es-CL",{maximumFractionDigits:2});
const duration = seconds => seconds == null ? "—" : fmt.format(Math.ceil(seconds/60))+" min";

export function routeConsole(ui, panel, change, context, apply, getStorage) {
  const {node} = ui;
  const box = node("details","mr-options"), inputs = {}, earnings = new Map();
  const mode = node("select");
  mode.setAttribute("aria-label","Prioridad de ruta");
  for (const [value,label] of [["distance","Menor distancia"],["deadline","Vencimiento primero"],["profit","Mayor aUEC/h"]]) {
    const option = node("option","",label);
    option.value = value; mode.append(option);
  }
  const fields = node("div","mr-fields"), payments = node("div","mr-fields");
  function field(container,label,lo,hi,initial,callback) {
    const row = node("label","",label), input = node("input");
    input.type="number"; input.step="any"; input.min=lo; input.max=hi;
    input.value = initial ?? "";
    input.onchange=()=>{callback?.(input);change();};
    row.append(input); container.append(row);
    return input;
  }
  for (const [name,label] of [["speed","Velocidad QT · km/s"],["burn","Tanque · % por Gm"],["minutes","Min por parada"]]) {
    inputs[name]=field(fields,label,...ranges[name],name==="minutes"?0:null);
  }
  const info = node("small","mw-source"), savedNote = node("small","mc-note");
  const actions = node("div","mr-tools");
  function settings() {
    const rates = {};
    for (const [name,input] of Object.entries(inputs)) {
      if (!input.checkValidity() || (!input.value && name==="minutes")) throw Error("Revisa los parámetros Quantum.");
      rates[name] = input.value ? input.valueAsNumber : null;
    }
    if (payments.querySelector(":invalid")) throw Error("Revisa los ingresos netos.");
    return {rates,mode:mode.value,earnings};
  }
  let source, quantum, plan, params, stamp, pending;
  // Native dialogs block the telemetry loop and can expire the current view.
  const decision = node("div","mr-tools");
  const accept = ui.button("Confirmar", () => {
    if (pending) storage(pending.action,pending);
  });
  function cancel() {
    pending=null;
    decision.hidden=true;
    savedNote.textContent="";
  }
  decision.append(accept,ui.button("Cancelar",cancel));
  savedNote.setAttribute("role","status");
  cancel();
  function storage(action, prior) {
    cancel();
    try {
      const store = getStorage();
      const state = context();
      const key = "nova-"+state.system.toLowerCase()+"-route-v1-"+source;
      const raw = store.getItem(key);
      if (prior && (key!==prior.key || raw!==prior.raw)) throw Error("La copia cambió. Revisa y vuelve a intentarlo.");
      function ask(label,message) {
        pending={key,raw,action};
        accept.textContent=label;
        savedNote.textContent=message;
        decision.hidden=false;
      }
      if (action==="remove") {
        if (!raw) throw Error("No hay una ruta guardada.");
        if (!prior) return ask("Confirmar borrado","¿Borrar la ruta guardada en este navegador?");
        store.removeItem(key); savedNote.textContent="Ruta borrada.";
        return;
      }
      if (!state.map) throw Error("Actualiza el catálogo de "+state.system+".");
      if (action==="save") {
        if (!plan || !state.tasks.length) throw Error("Optimiza una ruta antes de guardarla.");
        if (raw && !prior) return ask("Reemplazar copia","¿Reemplazar la ruta guardada en este navegador?");
        const {rates,mode,earnings} = settings();
        store.setItem(key,JSON.stringify(snapshot(state.tasks,state.cargo,state.origin,rates,mode,earnings,state.completed)));
        savedNote.textContent="Ruta guardada · "+new Date().toLocaleString("es-CL");
      } else {
        const result = restore(raw,state.map);
        if (!prior) return ask("Abrir copia","¿Abrir la ruta de "+new Date(result.saved.saved).toLocaleString("es-CL")+
          "? Sustituye la selección de esta vista. Revisa carga y plazos: no está vinculada a contratos actuales.");
        mode.value = result.saved.mode;
        for (const [k,input] of Object.entries(inputs)) input.value=result.saved.rates[k] ?? "";
        earnings.clear();
        for (const [id,value] of result.earnings) earnings.set(id,value);
        apply(result);
        savedNote.textContent="Recuperada · Comprueba las operaciones antes de seguir.";
      }
    } catch (error) { savedNote.textContent=error.name==="Error"?error.message:"Almacenamiento local no disponible."; }
  }
  actions.append(ui.button("Guardar ruta",()=>storage("save")),ui.button("Recuperar",()=>storage("load")),
    ui.button("Borrar copia",()=>storage("remove")));
  box.append(node("summary","","Quantum · Prioridad · Guardar ruta"),mode,
    node("small","mw-source","Parámetros manuales · Usa medias de tu nave. El ingreso neto es por contrato seleccionado."),
    fields,payments,info,node("small","mw-source","Una copia por sistema y modo en este navegador. Incluye destinos, plazos e ingresos. No guarda contratos ni activa seguimiento."),
    actions,savedNote,decision);
  ui.listen(mode,"change",change);
  panel.append(box);
  const metrics=node("div","mr-metrics");
  function readings() {
    if (!plan) return;
    const now=Date.now(), {seconds,fuel}=estimate(plan,params.rates);
    const rows = ["Estimación · "+duration(seconds)+" · Consumo QT "+(fuel==null?"—":fmt.format(fuel)+" %")];
    if (quantum?.qt!=null) rows.push("Tanque "+(source==="DEMO"?"simulado":"observado")+" · "+fmt.format(quantum.qt)+" %"+
      (fuel!=null && fuel>quantum.qt?" · Reserva insuficiente":""));
    if (quantum?.traveling && quantum.eta!=null) rows.push("Salto en curso · ETA "+duration(quantum.eta)+" (no es el total)");
    const contracts=new Map();
    let elapsed=0;
    for (const stop of plan.stops) {
      elapsed+=estimate({gm:stop.leg,stops:[stop]},params.rates).seconds ?? 0;
      for (const task of stop.tasks) contracts.set(task.record,{elapsed,end:task.endsAt});
    }
    let total=0;
    for (const [id,{elapsed,end}] of contracts) {
      total+=earnings.get(id);
      if (end) rows.push("#"+id+" · "+(end<=now?"Plazo vencido":duration((end-now)/1000)+" de plazo"+
        (seconds!=null && now+elapsed*1000>end?" · Riesgo de retraso":"")));
    }
    if (Number.isFinite(total)) rows.push("Neto manual · "+fmt.format(total)+" aUEC"+(seconds>0?" · "+fmt.format(total*3600/seconds)+" aUEC/h":""));
    const text = rows.join("\n");
    if (metrics.textContent!==text) metrics.textContent=text;
  }
  return {box,metrics,settings,
    update(reading,mode) {
      source=mode; quantum=reading.quantum;
      if (stamp!==Math.floor(Date.now()/1000)) {stamp=Math.floor(Date.now()/1000);readings();}
    },
    fields(tasks) {
      payments.replaceChildren();
      for (const id of new Set(tasks.map(t=>t.record))) {
        field(payments,"#"+id+" · Neto aUEC",-1e12,1e12,earnings.get(id),input=>{
          if (input.value && input.checkValidity()) earnings.set(id,input.valueAsNumber);
          else earnings.delete(id);
        });
      }
      info.textContent="Vencimiento: plazos futuros primero. Rentabilidad: aUEC/h por contrato desde el origen. Ambos pueden aumentar la distancia.";
    },
    show(route,settings) {plan=route;params=settings;readings();},
    clear() {plan=null;metrics.textContent="";},
    reset() {
      cancel(); earnings.clear(); payments.replaceChildren();
      mode.value="distance"; inputs.speed.value=inputs.burn.value="";inputs.minutes.value=0;
      quantum=null;
    },
  };
}
