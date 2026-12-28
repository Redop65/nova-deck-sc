import { createHologram } from "./holo-renderer.js";
import { systems } from "./route-systems.js";
import { systemAtlas, paintSystem } from "./system-map.js";
import { localBody, planetFrame, planetReading, paintPlanet } from "./planet-map.js";
import { mapGestures, mapViewport, nextLeg, pickTargets } from "./map-navigation.js";

const tau = Math.PI * 2;
const types = {planet:"Planeta", moon:"Luna", station:"Estación", gateway:"Punto de salto",
  city:"Ciudad", outpost:"Puesto", star:"Estrella", orbit:"Órbita", location:"Ubicación"};
const cyan="#68e1f6", amber="#ffd087", green="#75edbe";
const core = Array.from({length:8}, (_,i) => {
  const point = n => [.046*Math.cos(n*tau/8),0,.046*Math.sin(n*tau/8)];
  return {points:[point(i),[0,.08,0],point(i+1)],shade:.4+i%2*.4};
});

export function missionMap(ui, root, choose, setOrigin, loadPositions) {
  const {node} = ui;
  const box = node("section","mr-map"), toolbar = node("div","mr-tools");
  const canvas = node("canvas"), legend = node("small","mw-source");
  const mode = node("span");
  let turn = 0, tilt = .56, zoom = 1, eco = false, scene, engine, centered;
  let galaxy=false, focus, hits=[];
  let options=[], labels, frame, savedCamera;
  const charts=new Map(), warnings=new Map(), refreshing=new Set();
  const xyz = () => !galaxy ? charts.get(scene?.system) : null;
  const source = node("small","mw-source");
  const refresh = ui.button("Actualizar XYZ · CitizenHQ",()=>loadPositions(scene.system,!!xyz()));
  source.hidden=refresh.hidden=true;
  function center() { turn = 0; tilt = .56; zoom = 1; centered=null; resetInput(); engine?.invalidate(); }
  function transition() {
    resetInput();
    if (!canvas.ownerDocument.defaultView.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      canvas.animate?.([{opacity:.45},{opacity:1}],{duration:175,easing:"ease-out"});
    }
  }
  const reset = ui.button("Centrar",()=>{ center(); guidance(); });
  const views = node("div","mr-tools mr-systems");
  const overview = ui.button("Galaxia",()=>view(true));
  const local = ui.button("Sistema",()=>frame ? exitPlanet() : view(false));
  views.append(overview,local);
  const bodyPicker=node("select");
  bodyPicker.setAttribute("aria-label","Zoom planetario");
  bodyPicker.hidden=true;
  views.append(bodyPicker);
  const detail=node("section","mr-planet");
  detail.hidden=true;
  const bodyTitle=node("strong"), reading=node("small","mw-source");
  const scales=node("div","mr-tools mr-systems");
  const orbits=ui.button("Órbitas",()=>openPlanet(frame.center));
  const near=ui.button("Proximidad",()=>openPlanet(frame.center,true));
  const parent=ui.button("Volver al planeta",()=>openPlanet(xyz().parentOf(frame.center)));
  scales.append(parent,orbits,near);
  detail.append(bodyTitle,scales,reading);
  const missions=node("div","mr-tools mr-local-stops");
  missions.hidden=true;
  ui.listen(missions,"click",e=>{
    const place=options.find(p=>p.name===e.target.dataset.destination);
    if (place) explore(xyz().resolve(place));
  });
  ui.listen(bodyPicker,"change",()=>{
    const planet=xyz()?.planets.find(p=>p.name===bodyPicker.value);
    if (planet) openPlanet(planet);
    else if (frame) exitPlanet();
  });
  const inspect = node("div","mr-tools mr-inspect");
  const target = node("select");
  target.setAttribute("aria-label","Explorar el mapa");
  const use = ui.button("Usar como origen",()=>{ if (focus && !focus.referenceOnly) setOrigin(focus); });
  const expand=ui.button("Acercar",()=>explore(xyz()?.resolve(focus)));
  inspect.append(target,expand,use);
  ui.listen(target,"change",()=>{
    const place=options.find(p=>p.name===target.value);
    if (place && frame) explore(xyz().resolve(place));
    else select(place);
  });
  function explore(point) {
    if (!point) return;
    const host=localBody(xyz(),point);
    if (frame?.relative.has(point) && host===frame.center) {
      if (zoom>1 && point!==frame.center) center();
      select(labels.get(point));
      viewport.collapse();
      return;
    }
    if (host) openPlanet(host,host!==point,point);
    else select(labels.get(point));
  }
  function openPlanet(centerPoint,close=false,point=centerPoint) {
    const chart=xyz();
    if (!chart || !centerPoint) return;
    const next=planetFrame(chart,centerPoint,close);
    if (!next) return;
    if (!frame) savedCamera={turn,tilt,zoom,centered};
    if (frame?.center!==centerPoint || next.orbital!==frame.orbital || zoom>1) center();
    frame=next;
    hits=[];
    fillPicker();
    select(labels.get(point));
    viewport.collapse();
    transition();
  }
  function exitPlanet() {
    const place=labels.get(frame.center);
    frame=null;
    ({turn,tilt,zoom,centered}=savedCamera);
    savedCamera=null;
    hits=[];
    fillPicker();
    select(place);
    viewport.collapse();
    transition();
  }
  function select(place) {
    dismiss();
    focus=place;
    target.value=place?.name || "";
    use.disabled=!place || !!place.referenceOnly;
    describe();
    engine?.invalidate();
  }
  function fillPicker() {
    const chart=charts.get(scene.system);
    const placeholder=node("option","","Explorar ubicaciones");
    placeholder.value="";
    const visible=frame ? options.filter(p=>inRegion(chart,chart.resolve(p))) : options;
    target.replaceChildren(placeholder,...visible.map(p=>{
      const option=node("option","",(types[p.kind] || "Ubicación")+" · "+p.name+(p.referenceOnly?" · Solo consulta":""));
      option.value=p.name;
      return option;
    }));
  }
  function inRegion(chart,p) {
    while (p && p.kind!=="star") {
      if (p===frame.center) return true;
      p=chart.parentOf(p);
    }
    return false;
  }
  function view(wide) {
    if (frame) {
      frame=savedCamera=null;
      fillPicker();
    }
    galaxy=wide;
    focus=null;
    hits=[];
    target.value="";
    use.disabled=true;
    center(); describe(); transition();
    if (wide) viewport.collapse();
  }
  function describePlanet(chart,point) {
    const {center,orbital,satellites,sites}=frame;
    bodyPicker.value=center.kind==="planet"?center.name:center.parent;
    bodyTitle.textContent=[center.parent,center.name,frame.extent?(orbital?"Órbitas":"Proximidad"):""].filter(Boolean).join("  /  ");
    const host=chart.parentOf(center);
    parent.hidden=host.kind!=="planet";
    parent.textContent="← "+host.name;
    orbits.hidden=near.hidden=!satellites.length || !sites.length;
    orbits.setAttribute("aria-pressed",String(orbital));
    near.setAttribute("aria-pressed",String(!orbital));
    reading.textContent=planetReading(frame,point);
    const buttons=[];
    const placed=new Set();
    function destination(place,title,next=false) {
      const p=chart.resolve(place);
      if (!inRegion(chart,p)) return;
      placed.add(p);
      const button=node("button","mfd-widget-control",title+" · "+place.name);
      button.type="button";
      button.dataset.destination=place.name;
      if (next) button.dataset.next="true";
      buttons.push(button);
    }
    scene.stops.forEach(({place},i)=>destination(place,"Parada "+(i+1),i===0));
    for (const place of scene.confirmed || []) {
      if (!placed.has(chart.resolve(place))) destination(place,"✓ Confirmada");
    }
    for (const place of scene.objectives || []) {
      if (!placed.has(chart.resolve(place))) destination(place,"Objetivo");
    }
    missions.replaceChildren(...buttons);
    missions.hidden=!buttons.length;
  }
  function describe() {
    if (!scene) return;
    const {system,detected,start,stops,actual}=scene;
    overview.setAttribute("aria-pressed",String(galaxy));
    local.setAttribute("aria-pressed",String(!galaxy && !frame));
    local.textContent=frame?"← Volver a "+system:system+" · Sistema";
    inspect.hidden=galaxy || !options.length;
    const route=[start,...stops.map(s=>s.place)].filter(Boolean).map(p=>p.name).join(" → ");
    const heading=galaxy?"Galaxia · "+systems.join(" / "):system;
    const chart=xyz();
    guidance();
    bodyPicker.hidden=!chart;
    detail.hidden=!frame;
    if (!frame) { bodyPicker.value=""; missions.hidden=true; missions.replaceChildren(); }
    expand.hidden=!chart || !!frame || !localBody(chart,chart.resolve(focus));
    const failed=!galaxy && !chart && warnings.has(system);
    source.hidden=!chart && !failed;
    refresh.hidden=(!chart?.report.canRefresh && !failed) || !loadPositions;
    refresh.textContent=failed?"Reintentar atlas local":"Actualizar XYZ · CitizenHQ";
    refresh.disabled=refreshing.has(system);
    if (failed) source.textContent=refresh.disabled?"Consultando atlas local…":warnings.get(system);
    canvas.setAttribute("aria-label",heading+(chart?" · Atlas XYZ":" · Esquema sin escala")+
      (frame?" · Zoom planetario · "+frame.center.name:"")+(route?" · "+route:""));
    if (chart) {
      const {report}=chart;
      const stamp=report.fetchedAt ? new Date(report.fetchedAt*1000).toLocaleString("es-CL") : "";
      const origin=report.source==="local"?"Base local":(report.memoryOnly?"En memoria":"Caché")+" · "+stamp;
      source.textContent=[refresh.disabled?"Consultando CitizenHQ…":warnings.get(system),origin+(report.stale?" · Antigua":"")+" · "+report.points.length+
        " referencias · Versión del juego no declarada",
        "XYZ: CitizenHQ · Daten via UEX Corp, SC Trade Tools, scunpacked & Star Citizen Wiki"].filter(Boolean).join("\n");
      const point=chart.resolve(focus);
      if (frame) describePlanet(chart,point);
      const selection=focus ? focus.name+" · "+(point ?
        [point.parent,"XYZ (km): "+point.xyz.map(n=>Math.round(n).toLocaleString("es-CL")).join(" / ")].filter(Boolean).join(" · ")
        : "Sin coordenadas verificadas")+(focus.referenceOnly?" · Solo consulta":"") : "";
      const missing=[start,...stops.map(s=>s.place),actual].filter(p=>p && !chart.resolve(p));
      const mapKey=frame?"Globo simbólico · ◇ estación · ⬡ ciudad · △ puesto · ◎ objetivo":
        system+" · XYZ de referencia · Toca un planeta para ampliar · ◇ estación · ⬡ salto";
      legend.textContent=[selection,mapKey,
        (start?"O origen · N.º parada · Ámbar: siguiente · ":"")+
        (actual?((frame?frame.marker(chart.resolve(actual)):chart.resolve(actual))?"Verde: ":"Detectado: ")+actual.name:"Sin posición detectada"),
        stops.some(s=>s.historical)?"Línea discontinua: histórica 4.x":"",
        missing.length?"Sin XYZ: "+[...new Set(missing.map(p=>p.name))].join(", "):""].filter(Boolean).join("\n");
      return;
    }
    legend.textContent=galaxy
      ? "Sin escala · Toca un sistema para explorarlo. Ámbar: planificador · "+(detected?"Verde: "+detected:"Sin posición detectada")+". Sin rutas interestelares."
      : (focus ? (types[focus.kind] || "Ubicación")+" · "+focus.name+" / "+focus.orbit+"\n" : "")+
        "Sin escala · ◇ estación o ciudad · ⬡ salto · • luna"+
        (start?" · O origen · ↑ recogida · ↓ entrega · ◇ visita · Ámbar: próxima parada":"")+
        (stops.some(s=>s.historical)?" · Línea discontinua: histórica 4.x":"")+
        (actual ? " · Verde: "+actual.name : " · Sin posición detectada");
  }
  const change = ui.button("2D Eco", () => {
    eco = !eco; change.textContent = eco ? "Ver 3D" : "2D Eco";
    engine?.configure(eco ? "eco" : "balanced",false);
  });
  function scale(by) { zoom = Math.min(2,Math.max(.65,zoom*by)); engine?.invalidate(); }
  toolbar.append(mode,change,ui.button("−",()=>scale(.8)),ui.button("+",()=>scale(1.25)),reset);
  canvas.setAttribute("role","img");
  toolbar.classList.add("mr-camera");
  const stage=node("div","mr-stage"), info=node("div","mr-info");
  const nearby=node("div","mr-tools mr-nearby");
  nearby.setAttribute("role","group");
  nearby.setAttribute("aria-label","Lugares cercanos");
  let candidates=[];
  function dismiss() {
    candidates=[];
    nearby.hidden=true;
    nearby.replaceChildren();
  }
  dismiss();
  function visit(value) {
    dismiss();
    if (galaxy) {
      view(false);
      // A change may require confirmation in the planner outside the map.
      if (value!==scene.system) viewport.close();
      choose(value);
    } else if (xyz() && localBody(xyz(),xyz().resolve(value))) explore(xyz().resolve(value));
    else select(value);
  }
  ui.listen(nearby,"click",e=>{
    const value=candidates[Number(e.target.dataset.pick)];
    if (value) visit(value);
    else if (e.target.tagName==="BUTTON") dismiss();
  });
  const resetInput=mapGestures(ui,canvas,{
    scale,dismiss,
    rotate(dx,dy) {
      turn+=dx*.01;
      tilt=Math.max(.05,Math.min(1,tilt+dy*.008));
      engine?.invalidate();
    },
    pick(e,rect) {
      candidates=pickTargets(hits,rect,e);
      if (!candidates.length) return;
      if (candidates.length===1) return visit(candidates[0]);
      const cancel=node("button","mfd-widget-control","Cancelar");
      cancel.type="button";
      nearby.append(node("strong","","Elige un destino"),cancel);
      candidates.forEach((p,i)=>{
        const button=node("button","mfd-widget-control",p.name || p);
        button.type="button";
        button.dataset.pick=i;
        nearby.append(button);
      });
      nearby.hidden=false;
      nearby.scrollTop=0;
    }
  });
  const viewport=mapViewport(ui,root,box,info,resetInput);
  const head=node("div","mr-tools mr-head"), summary=node("div","mr-guidance");
  const destination=node("strong"), distance=node("small"), trail=node("small","mr-trail");
  const shortcuts=node("div","mr-tools mr-shortcuts");
  const breadcrumb=ui.button("Volver",()=>{
    const host=frame && xyz()?.parentOf(frame.center);
    if (host?.kind==="planet") openPlanet(host);
    else if (frame) exitPlanet();
    else view(false);
  });
  const here=ui.button("Mi ubicación",()=>locate(scene.actual));
  const nextStop=ui.button("Sin destino",()=>locate(scene.stops[0]?.place));
  summary.append(destination,distance);
  head.append(summary,viewport.panel,viewport.toggle);
  shortcuts.append(breadcrumb,here,nextStop);
  stage.append(canvas,nearby);
  info.append(views,detail,inspect,missions,trail,legend,source,refresh);
  box.append(head,info,stage,toolbar,shortcuts);
  root.append(box);
  function guidance() {
    const chart=charts.get(scene.system);
    const host=frame && chart?.parentOf(frame.center);
    breadcrumb.hidden=!frame && !galaxy;
    breadcrumb.textContent="Volver a "+(host?.kind==="planet" ? host.name : scene.system);
    const [title,leg]=nextLeg(scene);
    destination.textContent=title;
    distance.textContent=leg;
    summary.dataset.active=String(!!scene.stops.length);
    nextStop.textContent=scene.stops.length?"Siguiente parada":"Sin destino";
    here.disabled=!chart?.resolve(scene.actual);
    nextStop.disabled=!chart?.resolve(scene.stops[0]?.place);
    here.title=here.disabled?"Sin ubicación detectada con XYZ en este sistema":scene.actual.name;
    nextStop.title=nextStop.disabled?"Sin parada con XYZ":scene.stops[0].place.name;
    trail.textContent=[
      scene.confirmed?.length?"✓ Confirmadas en esta sesión: "+scene.confirmed.map(p=>p.name).join(" · "):"",
      scene.start ? "Ruta prevista: "+[scene.start,...scene.stops.map(s=>s.place)]
        .filter((p,i,list)=>p.name!==list[i-1]?.name).map(p=>p.name).join(" → "):"",
      scene.stops.length && nextStop.disabled?"Siguiente parada sin XYZ verificados.":"",
      centered && !frame ? "Centro: "+centered.name+" · Referencia, no GPS":""
    ].filter(Boolean).join("\n");
    trail.hidden=!trail.textContent;
  }
  function locate(place) {
    const chart=charts.get(scene.system);
    if (!chart?.resolve(place)) return;
    view(false);
    centered=place;
    select(place);
    viewport.collapse();
  }

  function paint(ctx, camera) {
    if (!scene) return;
    const {start,stops,actual,system,detected,places} = scene;
    hits=[];
    const size = ctx.canvas.width;
    ctx.save();
    ctx.scale(size/460,size/460);
    const polar = (angle,r,height=0) => {
      const [x,y] = camera.project(r*Math.cos(angle)*zoom,height*zoom,r*Math.sin(angle)*zoom);
      return [230+x*230,230+y*230];
    };
    function line(points,color,width=1) {
      ctx.beginPath();
      for (const p of points) ctx.lineTo(...p);
      ctx.strokeStyle=color; ctx.lineWidth=width; ctx.stroke();
    }
    function circle([x,y],radius,fill,border) {
      ctx.beginPath();ctx.arc(x,y,radius,0,tau);
      ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=border;ctx.stroke();
    }
    function label(text,x,y,color) {
      ctx.fillStyle=color;ctx.textAlign="center";ctx.font="bold 16px system-ui";
      ctx.lineWidth=4;ctx.strokeStyle="#07121c";ctx.strokeText(text,x,y);ctx.fillText(text,x,y);
      ctx.lineWidth=1;
    }
    function ring(x,y,r,sides,color) {
      line(Array.from({length:sides+1},(_,i)=>[x+r*Math.sin(tau*i/sides),y-r*Math.cos(tau*i/sides)]),color,1.6);
    }
    function glow(x,y,r,color) {
      const g=ctx.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color+"66");g.addColorStop(1,color+"00");
      ctx.fillStyle=g; ctx.fillRect(x-r,y-r,2*r,2*r);
    }
    for(let i=1;i<=130;i++) {
      ctx.fillStyle=i%4?"#8bd7e633":"#a6e5fa77";
      ctx.fillRect((i*109.3)%460,(i*i*97.1)%460,1.4,1.4);
    }
    if (xyz()) {
      const draw={line,circle,ring,glow,hits,centered,compact:canvas.clientWidth<345};
      if (frame) paintPlanet(ctx,camera,zoom,xyz(),frame,scene,focus,labels,draw);
      else paintSystem(ctx,camera,zoom,xyz(),scene,focus,labels,draw);
      ctx.restore();
      return;
    }
    for (const r of [.19,.46,.78,.95]) line(Array.from({length:81},(_,i)=>polar(tau*i/80,r)),"#204455");
    if (galaxy) {
      systems.forEach((name,i)=>{
        const [x,y]=polar(i*tau/3+Math.PI*5/6,.65,[.06,-.08,.15][i]);
        const color=name===system?amber:cyan;
        hits.push({x,y,r:29,value:name},{x,y:y+49,w:ctx.measureText(name).width/2+22,value:name});
        glow(x,y,62,color);
        ring(x,y,29,6,color);
        circle([x,y],12,color,"#fff");
        circle([x,y],5,"#fff","#fff");
        if (name===detected) ring(x,y,36,48,green);
        label(name.toUpperCase(),x,y+55,color);
      });
      ctx.restore();
      return;
    }
    const nodes = [...new Set([start,...stops.map(s=>s.place),actual].filter(Boolean))];
    const coords = new Map();
    const planets=places.filter(p=>p.kind==="planet");
    const satellites=places.filter(p=>p.kind==="station" || p.kind==="gateway" || p.kind==="city");
    planets.forEach((p,i)=>{
      const angle = (i+.5)*tau/planets.length;
      const [x,y] = polar(angle,.46);
      coords.set(p,[x,y]);
      const moons=places.filter(m=>m.kind==="moon" && m.orbitId===p.orbitId);
      moons.forEach((m,k)=>coords.set(m,[x+23*Math.cos(k*tau/moons.length),y+23*Math.sin(k*tau/moons.length)]));
    });
    satellites.forEach((p,i)=>coords.set(p,polar(i*tau/satellites.length,start ? .92 : .78,.04)));
    const other = [...new Set([...nodes,focus])].filter(p=>p && !coords.has(p));
    other.forEach((p,j)=>coords.set(p,polar((j+.5)*tau/other.length,.60,.02)));
    // With a route, separate close stops (including moons on one orbit).
    nodes.forEach((p,i)=>coords.set(p,polar((i+.5)*tau/nodes.length,.80,.04)));
    const occupied = [...coords].map(([p,[x,y]])=>({x,y,r:nodes.includes(p)?23:p.kind==="planet"?17:8}));
    const segments=[];
    let tail = coords.get(start);
    stops.forEach(({place,historical},i)=>{
      const end = coords.get(place);
      if (tail && tail!==end) {
        const color = i ? cyan : amber;
        if (historical) ctx.setLineDash([6,5]);
        line([tail,end],color,2);
        ctx.setLineDash([]);
        segments.push([tail,end]);
        const angle=Math.atan2(end[1]-tail[1],end[0]-tail[0]);
        const mid=tail.map((v,k)=>v*.45+end[k]*.55);
        const wing=a=>[mid[0]-10*Math.cos(a),mid[1]-10*Math.sin(a)];
        line([wing(angle-.55),mid,wing(angle+.55)],color,2);
      }
      tail=end;
    });
    function caption(text,x,y,color,offset) {
      ctx.font="bold 16px system-ui";
      const r=ctx.measureText(text).width/2+3;
      const left=Math.max(r+4,Math.min(456-r,x));
      for (const dy of [offset, -offset]) {
        const top=y+dy;
        if (top<12 || top>448 || occupied.some(b=>Math.abs(b.x-left)<b.r+r && Math.abs(b.y-top)<(b.h||b.r)+10)) continue;
        if (segments.some(([a,b])=>{
          const dx=b[0]-a[0],dy=b[1]-a[1];
          return Math.abs((left-a[0])*dy-(top-a[1])*dx)<r*Math.abs(dy)+12*Math.abs(dx);
        })) continue;
        occupied.push({x:left,y:top,r,h:10});
        label(text,left,top+5,color);
        break;
      }
    }
    for (const [p,[x,y]] of coords) {
      hits.push({x,y,value:p});
      if (nodes.includes(p)) continue;
      if (p.kind==="planet") {
        glow(x,y,30,cyan);
        circle([x,y],12,"#103a51","#67b7cb");
        line(Array.from({length:33},(_,j)=>[x+Math.cos(j*tau/32)*16,y+Math.sin(j*tau/32)*4]),cyan);
        caption(p.name,x,y,"#b1d5de",40);
      } else if (p.kind==="gateway") {
        ring(x,y,10,6,"#cfb2ff");
        if (!start) caption(p.name.split(" Gateway")[0],x,y,"#cfb2ff",23);
      } else if (p.kind==="station" || p.kind==="city") {
        ring(x,y,6,4,cyan);
        if (!start && satellites.length<=10) caption(p.name.replace(/^People's Service Station /,"").replace(/ Station$/,""),x,y,cyan,21);
      } else circle([x,y],3,cyan,cyan);
    }
    for (const place of nodes) {
      const [x,y]=coords.get(place);
      const visits=stops.flatMap((s,i)=>s.place===place?[i+1]:[]);
      const color=visits.includes(1)?amber:cyan;
      if (place===actual) circle([x,y],21,"#113337","#72f0b8");
      circle([x,y],14,"#071623",color);
      label(visits.join("/")|| (place===start?"O":"●"),x,y+5,color);
      const icons = [...new Set(stops.filter(s=>s.place===place).flatMap(s=>s.tasks.map(t=>
        ({pickup:"↑",delivery:"↓",visit:"◇"})[t.action])))].join("");
      if (icons) label((place===start?"O · ":"")+icons,x,y-20,color);
      if (nodes.length<=5) caption(place.name.replace(/^People's Service Station /,"").replace(/ Station$/,""),x,y,color,33);
    }
    if (focus) {
      const [x,y]=coords.get(focus);
      ring(x,y,25,8,amber);
    }
    ctx.restore();
  }
  function clear() {
    viewport.close(false); resetInput();
    scene = focus = centered = null; hits=[]; engine?.dispose(); engine = null;
    destination.textContent=distance.textContent=trail.textContent="";
    here.title=nextStop.title=""; nextStop.textContent="Sin destino";
    charts.clear(); warnings.clear(); refreshing.clear();
    labels=null; options=[]; source.textContent="";
    frame=savedCamera=null;
    bodyPicker.replaceChildren(); missions.replaceChildren();
    bodyPicker.hidden=detail.hidden=missions.hidden=expand.hidden=true;
    bodyTitle.textContent=reading.textContent="";
    source.hidden=refresh.hidden=true; refresh.disabled=false;
    target.replaceChildren(); mode.textContent=""; galaxy=false;
    canvas.width = canvas.height = 1;
    canvas.removeAttribute("aria-label"); legend.textContent = "";
  }
  function render(next,changed=false) {
    const previous=scene;
    const chart=charts.get(next.system);
    scene=next;
    // No catalogue is required for a local reference. Use only names in a
    // uniquely identified system, never the selected origin or a destination.
    if (!next.actual && chart && next.detected===next.system && next.location?.length) {
      for (const name of [...next.location].reverse()) {
        const point=chart.resolve({name,system:next.system});
        if (point && point.kind!=="star") {
          scene={...next,actual:{name:point.name,system:next.system,referenceOnly:true}};
          break;
        }
      }
    }
    if (previous?.system!==next.system) view(false);
    if (changed || previous?.places!==next.places || previous?.system!==next.system) {
      const atlas=charts.get(next.system);
      options=atlas ? atlas.options(next.places) : next.places;
      labels=atlas ? new Map(options.map(p=>[atlas.resolve(p),p])) : null;
      const placeholder=node("option","","Zoom planetario");
      placeholder.value="";
      bodyPicker.replaceChildren(placeholder,...(atlas?.planets || []).map(p=>{
        const option=node("option","",p.name);
        option.value=p.name;
        return option;
      }));
      if (frame) {
        const centerPoint=atlas?.report.points.find(p=>p.name===frame.center.name && p.kind===frame.center.kind);
        if (centerPoint) frame=planetFrame(atlas,centerPoint,frame.extent && !frame.orbital);
        else { frame=savedCamera=null; center(); }
      }
      fillPicker();
      const retained=focus && options.find(p=>p.name===focus.name);
      if (centered && !atlas?.resolve(centered)) center();
      select(frame ? (retained && inRegion(atlas,atlas.resolve(retained)) ? retained : labels.get(frame.center))
        : retained);
    }
    hits=[];
    describe();
    if (!engine) {
      canvas.width = canvas.height = 1;
      engine = createHologram(canvas,core,m=>{mode.textContent=(galaxy?"GALAXIA":frame?frame.center.name.toUpperCase():scene.system.toUpperCase())+" // "+m;},paint,
        ()=>({bearing:turn,turn:0,tilt,scale:frame || centered?0:zoom}));
      engine.configure(eco?"eco":"balanced",false);
    }
    engine.invalidate();
  }
  function positions(report,manual,system=report?.system || scene?.system) {
    refreshing.delete(system);
    const next=systemAtlas(report,system);
    if (next) charts.set(system,next);
    warnings.set(system,!charts.has(system)?"Atlas local no disponible. Esquema sin escala.":
      !next || (manual && (report.stale || report.source==="local"))
      ?"No se pudo actualizar XYZ. Se conserva la referencia anterior."
      :manual?"Atlas vigente · Se reutiliza durante 24 h.":"");
    if (scene?.system===system) render(scene,true);
  }
  return {clear,render,positions,loading(system) {
    refreshing.add(system);
    if (scene?.system===system) describe();
  },locate(actual,detected,location) {
    if (scene) render({...scene,actual,detected,location});
  }};
}
