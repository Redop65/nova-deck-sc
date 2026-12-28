// Inert lifecycle/DOM/data doubles only; no fetch, keyboard, OBS or real JSON.
export async function runWidgetContracts({ registry, host, renderer, session, manual, ui, client, api, actions, mfd, deck, navigation, layout }) {
  const cases = [];
  function assert(value, message = "assertion failed") { if (!value) throw new Error(message); }
  function equal(a, b) { assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`); }
  async function rejects(callback, part = "") { try { await callback(); } catch (error) { assert(error.message.includes(part), error.message); return; } throw new Error("expected rejection"); }
  async function test(name, callback) {
    try { await callback(); cases.push(name); }
    catch (error) { throw new Error(name + ": " + error.message); }
  }
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const routing = await import("/assets/mfd/route-optimizer.js");
  const planning = await import("/assets/mfd/route-planning.js");
  const galaxy = await import("/assets/mfd/route-systems.js");
  const xyz = await import("/assets/mfd/system-map.js");
  const positions = {system:"Stanton",frame:"star",unit:"km",source:"local",canRefresh:true, points:[
    ["Stanton","star",null,0,0,0],
    ["Hurston","planet","Stanton",12850457,0,0],
    ["ArcCorp","planet","Stanton",18587665,-22151917,0],
    ["Crusader","planet","Stanton",-18962176,-2664960,0],
    ["microTech","planet","Stanton",22462085,37185745,0],
    ["Area18","city","ArcCorp",18586917,-22152034,-262],
    ["New Babbage","city","microTech",22461565,37185326,744],
    ["Port Tressler","station","microTech",22461524,37185199,809],
    ["Nyx Gateway","gateway","Stanton",-62284231,23467600,20198395],
  ].map(([name,kind,parent,...xyz])=>({name,kind,parent,xyz}))};
  const sampleAtlas=(system,rows)=>({...positions,system,points:[
    {name:system,kind:"star",parent:null,xyz:[0,0,0]},
    ...rows.map(([name,kind,xyz,parent=system])=>({name,kind,parent,xyz}))
  ]});
  const pyroXYZ=sampleAtlas("Pyro",[
    ["Pyro I","planet",[1720027,-8091981,0]], ["Monox","planet",[9198417,5310746,0]],
    ["Bloom","planet",[-8900812,-15417126,0]], ["Pyro IV","planet",[42614452,-7273027,0],"Pyro V"],
    ["Pyro V","planet",[42285288,-7454573,0]], ["Terminus","planet",[-52336520,-43918228,0]],
    ["Ignis","moon",[42296899,-7508634,0],"Pyro V"],
    ["Checkmate","station",[1833362,10434543,2571]],
    ["Orbituary","station",[-8900433,-15417845,226],"Bloom"],
    ["Ruin Station","station",[-52336835,-43917925,-100],"Terminus"],
    ["Stanton Gateway","gateway",[-37609223,37435744,7]],
  ]);
  const nyxXYZ=sampleAtlas("Nyx",[
    ["Nyx I","planet",[6495194,-3749995,0]], ["Nyx II","planet",[-3591211,9866771,0]],
    ["Nyx III","planet",[-29109694,-24425931,0]], ["Levski","station",[-9641673,-11490734,-94]],
    ["People's Service Station Alpha","station",[-45804304,-14351319,30]],
    ["People's Service Station Delta","station",[-6432457,-47567013,14]],
    ["People's Service Station Theta","station",[40472701,-25806232,41]],
    ["Stanton Gateway","gateway",[-13499932,-23382702,-37]],
  ]);
  const planet=await import("/assets/mfd/planet-map.js");
  const mapNav=await import("/assets/mfd/map-navigation.js");
  await test("14D: touch targets in CSS pixels, nearby choices, labels and scaled bounds",()=>{
    for (const width of [242,375,460,720]) {
      const rect={left:28,top:62,width,height:width};
      const pointer={clientX:28+width/2,clientY:62+width/2,pointerType:"touch"};
      const hit={x:230,y:230,value:"Pyro V"};
      const other={...hit,x:235,value:"Ignis"};
      const label={...hit,x:268,w:40};
      equal(mapNav.pickTargets([hit,label],rect,pointer),["Pyro V"]);
      equal(mapNav.pickTargets([hit,label,other],rect,pointer),["Pyro V","Ignis"]);
      equal(mapNav.pickTargets([hit],rect,{...pointer,clientX:pointer.clientX+19}),["Pyro V"]);
      equal(mapNav.pickTargets([hit],rect,{...pointer,clientX:pointer.clientX+19,pointerType:"mouse"}),[]);
      equal(mapNav.pickTargets([hit],rect,{...pointer,clientY:60}),[]);
    }
  });
  await test("14D: short tap, drag, pinch, cancellation and remount never cross gestures",()=>{
    const canvas=document.createElement("canvas");
    canvas.setPointerCapture=()=>{};
    const controls=ui.createWidgetUi({document,root:canvas,alive:()=>true});
    const events=[];
    const reset=mapNav.mapGestures(controls,canvas,{dismiss(){},rotate:()=>events.push("rotate"),
      scale:n=>events.push(n),pick:()=>events.push("pick")});
    const send=(type,id,x)=>canvas.dispatchEvent(new PointerEvent("pointer"+type,{pointerId:id,clientX:x}));
    send("down",1,0);send("move",1,4);send("up",1,5);
    send("down",2,0);send("move",2,12);send("up",2,1);
    send("down",1,0);send("down",2,20);send("move",2,30);send("up",2,30);send("up",1,0);
    send("down",3,0);send("cancel",3,0);send("up",3,0);
    send("down",4,0);send("up",4,100);
    send("down",5,0);reset();send("up",5,0);
    let top=0;
    canvas.getBoundingClientRect=()=>({left:0,top,width:390,height:390});
    send("down",6,0);top+=40;send("up",6,0);
    controls.dispose();send("down",6,0);send("up",6,0);
    equal(events,["pick","rotate",1.5]);
  });
  await test("14D: camera centers without changing coordinates or fabricating distance",()=>{
    const camera={project:(x,y,z)=>[x*1.13,z-y*.2]};
    for (const report of [positions,pyroXYZ,nyxXYZ]) {
      const atlas=xyz.systemAtlas(report,report.system);
      const point=atlas.planets[1], original=[...point.xyz];
      const view=xyz.centeredCamera(camera,point,1.6,atlas.extent);
      const center=xyz.projectXYZ(view,point.xyz,1.6,atlas.extent);
      assert(center.every(n=>Math.abs(n-230)<1e-9));
      equal(point.xyz,original);
      equal(mapNav.nextLeg({stops:[{place:point,historical:"4.7",leg:3.5}]})[1],"Histórico 4.7 · 3,5 Gm orbitales");
      equal(mapNav.nextLeg({stops:[{place:point,leg:0}],demo:true})[1],"DEMO · Misma órbita");
      assert(mapNav.nextLeg({stops:[{place:point}]})[1].includes("Sin distancia"));
    }
  });
  const localXYZ={...positions,points:[...positions.points,
    {name:"Euterpe",kind:"moon",parent:"microTech",xyz:[22488110,37081124,0]},
    {name:"Lunar site",kind:"outpost",parent:"Euterpe",xyz:[22488110,37081324,-2]}
  ]};
  await test("14D: conflicting taps offer an explicit choice without changing route origin",async()=>{
    const {missionMap}=await import("/assets/mfd/mission-map.js");
    const root=document.createElement("div");
    root.style.cssText="position:fixed;left:0;top:0;width:300px";
    document.body.append(root);
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const events=[];
    const graph=missionMap(controls,root,n=>events.push(n),p=>events.push(p));
    try {
      const atlas=clone(positions);
      atlas.points.push({name:"Test Station",kind:"station",parent:"Stanton",xyz:[12850458,0,0]});
      graph.render({system:"Stanton",stops:[],places:[]});
      graph.positions(atlas);
      const canvas=root.querySelector("canvas");
      canvas.setPointerCapture=()=>{};
      const button=text=>[...root.querySelectorAll("button")].find(b=>b.textContent===text);
      button("2D Eco").click();
      for (let i=0;i<12 && !root.querySelector(".mr-camera span").textContent;i++) {
        await new Promise(resolve=>requestAnimationFrame(resolve));
      }
      const rect=canvas.getBoundingClientRect();
      const tap=()=>{
        const args={pointerId:1,pointerType:"touch",clientX:rect.left+rect.width*(.5+.46*12850457/70000000),
          clientY:rect.top+rect.height/2};
        for (const type of ["pointerdown","pointerup"]) canvas.dispatchEvent(new PointerEvent(type,args));
      };
      tap();
      assert(button("Hurston") && button("Test Station"));
      button("Cancelar").click();assert(root.querySelector(".mr-nearby").hidden);
      tap();button("Hurston").click();
      assert(canvas.getAttribute("aria-label").includes("Zoom planetario · Hurston"));
      equal(events,[]);
    } finally { graph.clear();controls.dispose();root.remove(); }
  });
  await test("14D: single enlarged map, session retained, local recovery and cleanup",async()=>{
    const {missionMap}=await import("/assets/mfd/mission-map.js");
    const root=document.createElement("section");
    document.body.append(root);
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const changes=[];
    const graph=missionMap(controls,root,n=>changes.push(n),p=>changes.push(p),(...args)=>changes.push(args));
    const canvas=root.querySelector("canvas"), box=root.querySelector(".mr-map");
    const button=name=>[...box.querySelectorAll("button")].find(b=>b.textContent===name);
    const label=name=>box.querySelector('[aria-label="'+name+'"]');
    try {
      const map=routing.systemMap(routing.demoMap("Stanton"));
      const start=map.lookup("Port Tressler"), place=map.lookup("Area18");
      const scene={system:"Stanton",detected:"Stanton",location:["Stanton","New Babbage"],
        places:[],stops:[],actual:null};
      graph.render(scene);graph.positions(null,false);
      assert(button("Mi ubicación").disabled && box.textContent.includes("Atlas local no disponible"));
      button("Reintentar atlas local").click();
      equal(changes,[["Stanton",false]]);
      graph.positions(localXYZ);
      button("Mi ubicación").click();
      equal(label("Explorar el mapa").value,"New Babbage");
      assert(button("Usar como origen").disabled);
      graph.render({...scene,actual:start,places:map.places,start,stops:[{place,leg:60}],demo:true});
      for(let i=0;i<3;i++) {
        button("Ampliar mapa").click();
        const dialog=document.querySelector(".mr-overlay[open]");
        assert(dialog && dialog.querySelector("canvas")===canvas);
        button("Detalles").click();
        button("Siguiente parada").click();
        equal(label("Explorar el mapa").value,"Area18");
        button("Mi ubicación").click();
        equal(label("Explorar el mapa").value,"Port Tressler");
        if (i===1) dialog.dispatchEvent(new Event("cancel",{cancelable:true}));
        else button("Salir del mapa").click();
        assert(!document.querySelector(".mr-overlay") && root.querySelector("canvas")===canvas);
      }
      graph.render({...scene,detected:"Pyro",stops:[{place:map.lookup("Ita"),leg:0}]});
      assert(button("Mi ubicación").disabled && button("Siguiente parada").disabled);
      assert(box.textContent.includes("sin XYZ verificados"));
      equal(changes,[["Stanton",false]]);
      button("Ampliar mapa").click();
      graph.clear();
      assert(!document.querySelector(".mr-overlay") && !box.textContent.includes("New Babbage"));
    } finally { graph.clear();controls.dispose();root.remove(); }
  });
  await test("Planetary zoom: fixed relative km, two scales, lunar sites and no phantom legs",()=>{
    const atlas=xyz.systemAtlas(localXYZ);
    const point=name=>localXYZ.points.find(p=>p.name===name);
    const host=point("microTech"), moon=point("Euterpe"), site=point("Lunar site"), port=point("Port Tressler");
    const orbit=planet.planetFrame(atlas,host), near=planet.planetFrame(atlas,host,true);
    equal(orbit.relative.get(moon),[26025,-104621,0]);
    equal(near.relative.get(port),[-561,-546,809]);
    assert(near.extent<orbit.extent && !near.relative.has(moon) && !orbit.relative.has(port));
    equal(orbit.marker(site),moon);
    equal(near.marker(site),undefined);
    equal(planet.localBody(atlas,site),moon);
    equal(planet.planetFrame(atlas,moon).relative.get(site),[0,200,-2]);
    const place=name=>({system:"Stanton",name});
    const scene={start:place("Port Tressler"),stops:["Area18","New Babbage","Port Tressler"].map(name=>({place:place(name)}))};
    const route=planet.planetRoute(near,atlas,scene);
    equal(route.visits.get(point("New Babbage")),[2]);
    const goals=planet.planetRoute(orbit,atlas,{...scene,objectives:[place("Lunar site"),place("Area18")]});
    equal([...goals.objectives],[moon]);
    equal(route.visits.get(port),["O",3]);
    equal(route.legs.length,1);
    equal(route.legs[0].from.name,"New Babbage");
    equal(planet.planetRoute(orbit,atlas,scene).legs,[]);
    equal(near.relative.get(port),[-561,-546,809]);
  });
  await test("Planetary zoom: exploration, route, source isolation, refresh and exit",async()=>{
    const {missionMap}=await import("/assets/mfd/mission-map.js");
    const root=document.createElement("section");
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const origins=[],changes=[];
    const graph=missionMap(controls,root,name=>changes.push(name),p=>origins.push(p.name));
    const click=name=>[...root.querySelectorAll("button")].find(b=>b.textContent===name).click();
    const pick=(name,value)=>{
      const select=root.querySelector('[aria-label="'+name+'"]');
      select.value=value; equal(select.value,value); select.dispatchEvent(new Event("change"));
    };
    const label=()=>root.querySelector("canvas").getAttribute("aria-label");
    const map=routing.systemMap(routing.demoMap("Stanton"));
    const start=map.lookup("Port Tressler");
    const scene={system:"Stanton",places:map.places,start,stops:[{place:map.lookup("Area18")},{place:start}]};
    graph.render(scene); graph.positions(localXYZ);
    pick("Zoom planetario","microTech");
    assert(label().includes("Zoom planetario · microTech"));
    click("Parada 2 · Port Tressler");
    assert(root.textContent.includes("Desde el centro de microTech") && root.textContent.includes("ΔXYZ"));
    graph.positions(clone(localXYZ),true);
    equal(root.querySelector('[aria-label="Explorar el mapa"]').value,"Port Tressler");
    click("Órbitas");pick("Explorar el mapa","Lunar site");
    assert(label().includes("Zoom planetario · Euterpe"));
    click("Usar como origen");
    click("← microTech");click("← Volver a Stanton");
    equal(label(),"Stanton · Atlas XYZ · Port Tressler → Area18 → Port Tressler");
    equal(origins,[]);equal(changes,[]);
    pick("Zoom planetario","microTech");
    click("Proximidad");pick("Explorar el mapa","Port Tressler");
    click("Usar como origen"); equal(origins,["Port Tressler"]);
    graph.positions(pyroXYZ);
    graph.render({system:"Pyro",places:routing.demoMap("Pyro").places,stops:[]});
    equal(label(),"Pyro · Atlas XYZ");
    pick("Zoom planetario","Pyro V");pick("Explorar el mapa","Pyro IV");
    assert(label().includes("Zoom planetario · Pyro IV"));
    click("← Pyro V");click("Galaxia");click("Pyro · Sistema");
    equal(label(),"Pyro · Atlas XYZ");
    graph.positions(nyxXYZ);
    graph.render({system:"Nyx",places:routing.demoMap("Nyx").places,stops:[]});
    pick("Zoom planetario","Nyx I");
    assert(root.textContent.includes("Sin ubicaciones asociadas"));
    assert(!root.querySelector('[aria-label="Explorar el mapa"]').textContent.includes("Levski"));
    graph.clear();controls.dispose();
  });
  for (const report of [pyroXYZ,nyxXYZ]) {
    const {system}=report;
    await test("Atlas: "+system+" demo stops keep distinct XYZ, exact gateway and no cross-frame aliases",()=>{
      const atlas=xyz.systemAtlas(report,system), map=routing.systemMap(routing.demoMap(system));
      const stopNames=galaxy.demoContract(system).steps.map(step=>step.destination);
      const stops=stopNames.map(name=>({place:map.lookup(name)}));
      const geometry=xyz.routeGeometry(atlas,stops[0].place,stops);
      equal(geometry.legs.length,2);
      equal(geometry.points[0],geometry.points[1]);
      equal(atlas.anchor(geometry.points[0]).kind,"station");
      equal(atlas.resolve(map.lookup("Stanton Gateway ("+system+" system)")).parent,system);
      equal(atlas.resolve({system,name:"Stanton Gateway (Stanton system)"}),undefined);
      equal(xyz.systemAtlas(report,"Stanton"),null);
      if (system==="Pyro") {
        equal(geometry.points[0].name,"Checkmate");
        equal(atlas.anchor(geometry.points[2]).name,"Bloom");
        equal(atlas.anchor(geometry.points[3]).name,"Terminus");
        equal(atlas.anchor(atlas.resolve(map.lookup("Pyro IV"))).name,"Pyro V");
        equal(atlas.anchor(atlas.resolve(map.lookup("Ignis"))).name,"Pyro V");
        equal(atlas.resolve(map.lookup("Monox Lagrange Point 4")),undefined);
      } else {
        equal(atlas.resolve({system,name:"Delamar"}),undefined);
        equal(atlas.resolve({system,name:"Levski"}).xyz,[-9641673,-11490734,-94]);
      }
    });
  }
  await test("Atlas: reject wrong frame, system, malformed or ambiguous positions",()=>{
    for (const changes of [{system:"Nyx"},{frame:"local"},{unit:"m"},{points:[]},
      {points:[...positions.points,positions.points[0]]},
      {points:[...positions.points,{name:"bad",xyz:[NaN,0,0]}]}]) {
      equal(xyz.systemAtlas({...positions,...changes}),null);
    }
  });
  await test("Atlas: static positions, depth, aliases and no shortcuts through missing coordinates",()=>{
    const atlas=xyz.systemAtlas(positions), map=routing.systemMap(routing.demoMap());
    const start=map.lookup("Port Tressler"), area=map.lookup("Area18");
    const point=atlas.resolve({...area,name:"Área 18"});
    equal(atlas.anchor(point).name,"ArcCorp");
    equal(atlas.resolve({...area,orbit:"Hurston"}),undefined);
    equal(atlas.resolve({...area,system:"Pyro"}),undefined);
    const camera={project:(x,y,z)=>[x,z-y]};
    const before=xyz.projectXYZ(camera,point.xyz,1);
    assert(before[0]>230 && before[1]>230);
    const gate=xyz.projectXYZ(camera,atlas.gates[0].xyz,1);
    assert(gate[0]<230 && gate[1]<120);
    const valid=xyz.routeGeometry(atlas,start,[{place:area},{place:start,historical:"4.5"}]);
    equal(valid.legs.length,2);
    equal(valid.legs[1].historical,"4.5");
    equal(xyz.projectXYZ(camera,valid.legs[0].to.xyz,1),before);
    equal(xyz.routeGeometry(atlas,start,[{place:map.lookup("Ita")},{place:area}]).legs,[]);
    equal(map.distance(start,area),60);
  });
  await test("Systems: detection never infers a system from a gateway or conflicting hierarchy", () => {
    equal(galaxy.detectedSystem(["Nyx System","Pyro Gateway (Nyx)"]),"Nyx");
    equal(galaxy.detectedSystem(["PYRO","Pyro V"]),"Pyro");
    equal(galaxy.detectedSystem(["Pyro V"]),null);
    equal(galaxy.detectedSystem(["Stanton","Nyx"]),null);
  });
  await test("Systems: historical opt-in, directed legs and no cross-system shortcuts", async () => {
    const data={...routing.demoMap("Pyro"),edges:[[3,1,25]],historical:[[1,3,12,"4.7.1"],[3,1,1,"4.5"]]};
    const safe=routing.systemMap(data), review=routing.systemMap(data,true);
    const start=safe.lookup("Checkmate"), end=safe.lookup("Ruin Station");
    equal(start.name,"Checkmate Station");
    const steps=[{record:1,action:"visit",place:end}];
    await rejects(()=>routing.optimize(safe,start,steps),"distancias");
    equal(routing.optimize(review,start,steps).stops[0].historical,"4.7.1");
    equal(review.distance(end,start),25);
    const nyx=routing.systemMap(routing.demoMap("Nyx"));
    await rejects(()=>routing.optimize(review,nyx.places[0],steps),"mismo sistema");
    equal(routing.objectives([galaxy.demoContract("Nyx")],review).filter(t=>t.place),[]);
  });
  await test("Systems: old Stanton snapshots, independent copies, no historical consent saved", async () => {
    const map=routing.systemMap(routing.demoMap("Stanton"));
    const copy=planning.snapshot([{record:1,action:"visit",place:map.lookup("Area18")}],
      new Set(),"",{speed:null,burn:null,minutes:0},"distance",new Map(),0);
    delete copy.system;
    equal(planning.restore(JSON.stringify(copy),map).records[0].steps[0].candidates[0].system,"Stanton");
    copy.system="Nyx";
    await rejects(()=>planning.restore(JSON.stringify(copy),map),"incompatible");
  });
  await test("Route economics: units, missing data, deadline and net hourly order", async () => {
    const map=routing.stantonMap(routing.demoMap()), start=map.lookup("Port Tressler");
    const tasks=["Lorville","Area18"].map((name,i)=>({record:i+1,id:i+1,action:"visit",place:map.lookup(name),endsAt:i?1000:2000}));
    const rates={speed:100000,burn:.3,minutes:1}, pay=new Map([[1,10],[2,500]]);
    const plan=routing.optimize(map,start,tasks);
    equal(planning.estimate(plan,rates),{seconds:720,fuel:18});
    equal(planning.estimate(plan,{}),{seconds:null,fuel:null});
    for (const mode of ["deadline","profit"]) {
      const ranks=planning.priorities(mode,map,start,tasks,new Set(),rates,pay,100);
      equal(routing.optimize(map,start,tasks,new Set(),ranks).stops[0].place.name,"Area18");
    }
    await rejects(()=>planning.priorities("profit",map,start,tasks,new Set(),rates,new Map(),0),"ingreso");
  });
  await test("Local plan: detached recovery strips identifiers and rejects corrupt routes", async () => {
    const map=routing.stantonMap(routing.demoMap());
    const snap=planning.snapshot([{id:800,record:42,title:"Private",action:"delivery",place:map.lookup("Orison")}],
      new Set([800]),"",{speed:null,burn:null,minutes:0},"distance",new Map([[42,500]]),1);
    const raw=JSON.stringify(snap);
    assert(!raw.includes("Private"));
    const stored=planning.restore(raw,map);
    equal(stored.records[0].id,1);assert(stored.cargo.has(1));equal(stored.earnings.get(1),500);
    await rejects(()=>planning.restore("{",map),"dañada");
    await rejects(()=>planning.restore(raw.replace("Orison","Levski"),map),"incompatible");
    await rejects(()=>planning.restore(raw.replace("delivery","execute"),map),"incompatible");
  });
  await test("Stanton: restore after remount, live updates, storage conflicts and map", async () => {
    const {createMissionRoute} = await import("/assets/mfd/mission-route.js");
    const root=document.createElement("div");
    root.hidden=true; document.body.append(root);
    const store=new Map(), storage={
      getItem:k=>store.get(k), setItem:(k,v)=>store.set(k,v), removeItem:k=>store.delete(k)
    };
    const button=text=>[...root.querySelectorAll("button")].find(b=>b.textContent===text).click();
    const mount=()=>{
      const controls=ui.createWidgetUi({document,root,alive:()=>true});
      const panel=createMissionRoute(controls,root,()=>{},()=>true,()=>storage);
      panel.update({location:["Stanton","Port Tressler"]},"DEMO");
      return {panel, close(){panel.dispose();controls.dispose();root.replaceChildren();}};
    };
    const first=mount();
    first.panel.positions(positions);
    assert(root.querySelector("canvas").getAttribute("aria-label").includes("Atlas XYZ"));
    const picker=root.querySelector('[aria-label="Explorar el mapa"]');
    picker.value="New Babbage"; picker.dispatchEvent(new Event("change"));
    assert(root.textContent.includes("XYZ (km)") && root.textContent.includes("Solo consulta"));
    button("Usar como origen");
    equal(root.querySelector('[aria-label="Origen en Stanton"]').value,"");
    first.panel.render({records:[{id:30,steps:[{id:5,action:"visit",destination:"Area18",candidates:[{system:"Stanton"}]}]}]});
    root.querySelector("[data-task]").click();
    button("Optimizar ruta"); button("Guardar ruta");
    first.panel.positions(null,true);
    assert(root.textContent.includes("No se pudo actualizar XYZ") && root.textContent.includes("Siguiente · Area18"));
    first.panel.positions(positions,true);
    assert(root.querySelector("canvas").getAttribute("aria-label").includes("Port Tressler → Area18"));
    equal(store.size,1);
    first.close();
    const second=mount();
    second.panel.render({records:[]});
    button("Recuperar"); button("Abrir copia");
    second.panel.invalidate(); second.panel.render({records:[]});
    assert(root.textContent.includes("COPIA LOCAL") && root.textContent.includes("Siguiente · Area18"));
    assert(root.querySelector("canvas").getAttribute("aria-label").includes("Port Tressler → Area18"));
    button("2D Eco"); button("Centrar"); button("Ver 3D");
    assert(!root.textContent.includes("Detener seguimiento"));
    button("Volver a contratos actuales");
    assert(!root.querySelector("[data-task]"));
    button("Borrar copia");
    store.set("nova-stanton-route-v1-DEMO","changed");
    button("Confirmar borrado");
    assert(root.textContent.includes("La copia cambió") && store.size===1);
    button("Borrar copia"); button("Confirmar borrado");
    equal(store.size,0);
    second.close(); root.remove();
  });
  await test("Multi-system LIVE: AUTO, opt-in, stale replies, saved routes and switch guard", async () => {
    const {createMissionRoute}=await import("/assets/mfd/mission-route.js");
    const root=document.createElement("div");
    root.hidden=true; document.body.append(root);
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const store=new Map(), requests=[];
    const panel=createMissionRoute(controls,root,()=>{},()=>true,()=>({
      getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)
    }),name=>requests.push(name));
    const click=name=>[...root.querySelectorAll("button")].find(b=>b.textContent===name).click();
    const history=()=>root.querySelector(".mr-check input:not([data-task])");
    const pyro={system:"Pyro",route:{...routing.demoMap("Pyro"),validSeconds:120,edges:[],historical:[[1,2,8,"4.7.1"]]}};
    const nyx={system:"Nyx",route:{...routing.demoMap("Nyx"),validSeconds:120}};
    panel.update({location:["Pyro System","Checkmate"]},"SC");
    panel.render({records:[galaxy.demoContract("Pyro")]});
    equal(requests,["Pyro"]);
    panel.catalog(pyro); panel.catalog(nyx);
    assert(panel.active("Pyro") && !history().checked);
    root.querySelector("[data-task='2']").click();
    click("Optimizar ruta");
    assert(root.textContent.includes("Faltan distancias"));
    history().click(); click("Optimizar ruta");
    assert(root.textContent.includes("Histórica · 4.7.1") && root.textContent.includes("8 Gm"));
    click("Guardar ruta");
    assert(store.has("nova-pyro-route-v1-SC"));
    click("Nyx");click("Cancelar cambio");
    assert(panel.active("Pyro") && history().checked);
    click("Nyx");click("Cambiar sistema");panel.catalog(nyx);panel.catalog(pyro);
    assert(panel.active("Nyx") && !history().checked && !root.querySelector("[data-task]"));
    click("Recuperar"); assert(root.textContent.includes("No hay una ruta"));
    click("AUTO");panel.catalog(pyro);
    click("Recuperar");click("Abrir copia");
    assert(!history().checked && root.textContent.includes("Faltan distancias"));
    panel.update({location:["Nyx"]},"SC");
    assert(panel.active("Pyro") && root.textContent.includes("Cambiar a Nyx"));
    click("Cambiar sistema");panel.catalog(nyx);
    assert(panel.active("Nyx") && !root.querySelector("[data-task]"));
    panel.dispose();controls.dispose();root.remove();
  });
  await test("14D: expired UEX stops tracking but keeps the atlas, manual origin and pending tasks on recovery",async()=>{
    const {createMissionRoute}=await import("/assets/mfd/mission-route.js");
    const root=document.createElement("section");
    root.hidden=true;document.body.append(root);
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const panel=createMissionRoute(controls,root);
    const origin=()=>root.querySelector('[aria-label="Origen en Stanton"]');
    const button=name=>[...root.querySelectorAll("button")].find(b=>b.textContent===name);
    const report={system:"Stanton",route:{...routing.demoMap(),validSeconds:120}};
    try {
      panel.update({location:["Stanton","Hurston"]},"SC");
      panel.positions(positions);panel.catalog(report);
      panel.render({records:[{id:1,steps:[{id:1,action:"visit",destination:"Area18",candidates:[{system:"Stanton"}]}]}]});
      origin().value="Port Tressler";
      root.querySelector("[data-task]").click();
      button("Optimizar ruta").click();button("Seguir ruta").click();
      panel.failed("Stanton","offline");
      assert(root.textContent.includes("catálogo vigente") && !button("Siguiente parada").disabled);
      panel.catalog({...report,route:{...report.route,validSeconds:0}});
      assert(button("Optimizar ruta").disabled && !button("Mi ubicación").disabled);
      assert(!root.querySelector(".mr-map").textContent.includes("60 Gm"));
      panel.failed("Stanton","offline");
      panel.catalog(report);
      equal(origin().value,"Port Tressler");
      assert(root.querySelector("[data-task]").checked && button("Seguir ruta").hidden);
      button("Optimizar ruta").click();
      assert(root.querySelector(".mr-guidance").textContent.includes("UEX · 60 Gm"));
    } finally { panel.dispose();controls.dispose();root.remove(); }
  });
  await test("Galaxy: DEMO sample, origin picker, 2D view and isolation from LIVE", async () => {
    const {createMissionRoute}=await import("/assets/mfd/mission-route.js");
    const root=document.createElement("div");
    root.hidden=true; document.body.append(root);
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const panel=createMissionRoute(controls,root);
    const click=name=>[...root.querySelectorAll("button")].find(b=>b.textContent===name).click();
    panel.update({},"DEMO");panel.render({records:[]});
    click("Nyx");click("Galaxia");
    panel.positions(positions);
    assert(root.querySelector("canvas").getAttribute("aria-label").includes("Stanton / Pyro / Nyx"));
    click("Nyx · Sistema");click("2D Eco");
    assert(root.querySelector("canvas").getAttribute("aria-label").includes("Esquema sin escala"));
    const target=root.querySelector('[aria-label="Explorar el mapa"]');
    target.value="People's Service Station Alpha"; target.dispatchEvent(new Event("change"));
    click("Usar como origen");
    equal(root.querySelector('[aria-label="Origen en Nyx"]').value,target.value);
    root.querySelector("[data-task]").click();click("Optimizar ruta");
    assert(root.textContent.includes("60 Gm"));
    panel.dispose();panel.update({location:["Nyx"]},"SC");panel.render({records:[]});
    assert(!root.textContent.includes("Station Alpha") && !root.querySelector("[data-task]"));
    panel.dispose();controls.dispose();root.remove();
  });
  await test("Stanton: shortest open route, precedence, grouping and original order", async () => {
    const map = routing.stantonMap(routing.demoMap());
    const task = (record, action, name) => ({record, action, place:map.lookup(name)});
    const tasks = [task(1, "pickup", "Port Tressler"), task(1, "visit", "AREA-18"),
      task(1, "delivery", "Area18"), task(2, "pickup", "Lorville"), task(2, "delivery", "Orison")];
    const plan = routing.optimize(map, map.lookup("Port Tressler"), tasks);
    equal(plan.stops.map(s => s.place.name), ["Port Tressler", "Lorville", "Area18", "Orison"]);
    equal(plan.stops[2].tasks.length, 2);
    equal([plan.gm, plan.baseline], [100, 115]);
    const reversed = routing.optimize(map, map.lookup("Orison"), tasks.slice(3));
    equal(reversed.stops.map(s => s.place.name), ["Lorville", "Orison"]);
    await rejects(() => routing.optimize(map, map.lookup("Orison"), [tasks[4]]), "carga a bordo");
    equal(routing.optimize(map, map.lookup("Orison"), [{...tasks[4],id:5}], new Set([5])).gm, 0);
    await rejects(() => routing.optimize(map, map.lookup("Orison"), Array(12).fill(tasks[0])), "11");
  });
  await test("Stanton: no synthetic reverse edges, unknown names or routes through Pyro", async () => {
    const input = routing.demoMap();
    input.edges = [[1,2,3], [2,3,7]];
    input.places.push({name:"Central", orbitId:1, system:"Stanton"}, {name:"Central", orbitId:2, system:"Stanton"});
    const map = routing.stantonMap(input);
    assert(!map.lookup("Central"));
    const tasks = routing.objectives([{id:1, steps:[{action:"visit",destination:"Area18",candidates:[{system:"Pyro"}]}]}],map);
    assert(!tasks[0].place);
    const steps = ["Lorville","Area18"].map((name,record)=>({record,action:"visit",place:map.lookup(name)}));
    const route = routing.optimize(map,map.lookup("Port Tressler"),steps);
    equal([route.gm,route.baseline],[10,null]);
    await rejects(() => routing.optimize(map,map.lookup("Lorville"),[steps[1]]), "distancias");
    await rejects(() => routing.optimize(map,null,steps), "partida");
  });
  await test("Mission route: per-device selections, invalidation and no LIVE demo estimates", async () => {
    const {createMissionRoute} = await import("/assets/mfd/mission-route.js");
    const root = document.createElement("div");
    // Chromium dispatches native checkbox change events only on connected inputs.
    root.hidden = true;
    document.body.append(root);
    const controls = ui.createWidgetUi({document, root, alive:()=>true});
    const panel = createMissionRoute(controls, root);
    const data = {records:[{id:2, title:"Test", steps:[{id:3, action:"delivery", destination:"Area18",
      candidates:[{system:"Stanton"}]}]}]};
    panel.update({location:["Stanton","Port Tressler"]},"DEMO");
    panel.render(data);
    root.querySelector("[data-task]").click();
    const run = root.querySelector(".mc-row button");
    run.click();
    assert(root.textContent.includes("carga a bordo"), "missing cargo warning");
    root.querySelector("[data-cargo]").click();
    run.click();
    assert(root.textContent.includes("Siguiente · Area18"), "missing recommendation");
    panel.invalidate();
    assert(run.disabled && !root.textContent.includes("Siguiente"), "invalidated route visible");
    panel.render({...data, records:[{id:2, steps:[{...data.records[0].steps[0],destination:"Lorville"}]}]});
    assert(!root.querySelector("[data-task]").checked, "stale selection");
    panel.dispose();
    panel.update({}, "SC");
    panel.catalog({system:"Stanton", route:{places:[],edges:[],validSeconds:0}});
    panel.render(data);
    assert(run.disabled && !root.textContent.includes("Area18"), "demo data leak");
    panel.dispose(); controls.dispose(); root.remove();
  });
  for (const auto of [true,false]) await test("Route tracking: " + (auto ? "telemetry" : "manual") + " recalculation, consent and alerts", async () => {
    const {createMissionRoute} = await import("/assets/mfd/mission-route.js");
    const root = document.createElement("div");
    root.hidden = true;
    document.body.append(root);
    const controls = ui.createWidgetUi({document,root,alive:()=>true});
    const alerts = [];
    let accept = false;
    const route = createMissionRoute(controls, root, phrase => alerts.push(phrase), () => accept);
    const at = name => route.update({location: ["Stanton", name]}, "DEMO");
    const step = (id,action,destination) => ({id,action,destination,candidates:[{system:"Stanton"}]});
    const data = {records:[{id:1,steps:[step(1,"pickup","Lorville"),step(2,"delivery","Area18")]}]};
    const field = selector => root.querySelector(selector);
    const advance = () => field(".mr-tracker button");
    const follow = () => field(".mr-tracker button:last-child");
    at("Port Tressler");
    route.render(data);
    if (!auto) field('[aria-label="Origen en Stanton"]').value = "Port Tressler";
    field("[data-task='1']").click();
    field("[data-task='2']").click();
    field(".mc-row button").click();
    follow().click();
    assert(advance().textContent.includes("Lorville"));
    equal(alerts.length,1);
    route.invalidate();
    assert(advance().hidden);
    route.render(data);
    equal(alerts.length,1);
    at("Lorville"); at("Lorville");
    equal(alerts.length,auto ? 2 : 1);
    advance().click();
    assert(field("[data-task='1']").checked);
    assert(!field(".mr-trail").textContent.includes("✓"));
    accept = true;
    advance().click();
    assert(!field("[data-task='1']").checked && field("[data-cargo]").checked);
    assert(advance().textContent.includes("Area18"));
    assert(field(".mr-trail").textContent.includes("✓ Confirmadas en esta sesión: Lorville"));
    assert(field(".mr-guidance").textContent.includes("Siguiente · Area18"));
    if (!auto) equal(field('[aria-label="Origen en Stanton"]').value,"Lorville");
    follow().click();
    at("Area18");
    assert(advance().hidden);
    field(".mc-row button").click();
    follow().click(); advance().click();
    assert(root.textContent.includes("Ruta finalizada"));
    assert(field(".mr-trail").textContent.includes("Lorville · Area18"));
    field(".mc-row button:last-child").click();
    assert(!field(".mr-trail").textContent.includes("Lorville"));
    assert(alerts.every(p => p.startsWith("Simulación.") && !p.includes("Area18")));
    route.dispose(); controls.dispose(); root.remove();
  });
  await test("Galaxy: delayed catalogues cannot replace the active system, repeat requests coalesce", async () => {
    const {createCollector}=await import("/assets/mfd/mission-collector.js");
    const root=document.createElement("div");
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const requests=[], finish={};
    const panel=createCollector(controls,root,{
      geography(system) {
        requests.push(system);
        return new Promise(resolve=>{finish[system]=()=>resolve({system, feeds:{}, places:4,
          route:{...routing.demoMap(system),validSeconds:90}});});
      },
      async read() {return {records:[]};}
    });
    panel.update({state:"active",collectionRevision:"test",location:["Pyro"]},"SC");
    const choose=name=>[...root.querySelectorAll("button")].find(b=>b.textContent===name).click();
    choose("Nyx"); choose("Pyro"); choose("Nyx");
    equal(requests,["Pyro","Nyx"]);
    finish.Nyx();
    await new Promise(resolve=>setTimeout(resolve,0));
    finish.Pyro();
    await new Promise(resolve=>setTimeout(resolve,0));
    assert(root.querySelector('[aria-label="Origen en Nyx"]').textContent.includes("Theta"));
    assert(!root.querySelector(".mr-panel").textContent.includes("Ruin Station"));
    panel.dispose();controls.dispose();
  });
  await test("XYZ: responses stay scoped when changing system, refreshing or disposing", async () => {
    const {createCollector}=await import("/assets/mfd/mission-collector.js");
    const root=document.createElement("section");
    const controls=ui.createWidgetUi({document,root,alive:()=>true});
    const calls=[];
    const panel=createCollector(controls,root,{
      async geography(system){ return {system,feeds:{},places:0,pairs:0}; },
      async read(){ return {revision:"r1",records:[]}; },
      positions(system,refresh,signal) {
        return new Promise(resolve=>calls.push({system,refresh,signal,resolve}));
      }
    });
    const click=name=>[...root.querySelectorAll("button")].find(b=>b.textContent===name).click();
    const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
    const shown=()=>root.querySelector("canvas").getAttribute("aria-label");
    panel.update({state:"active",collectionRevision:"r1",location:["Pyro"]},"SC");
    click("Nyx");
    equal(calls.map(c=>[c.system,c.refresh]),[["Pyro",false],["Nyx",false]]);
    calls[1].resolve(nyxXYZ); await tick();
    calls[0].resolve(pyroXYZ); await tick();
    equal(shown(),"Nyx · Atlas XYZ");
    click("Actualizar XYZ · CitizenHQ");
    equal([calls[2].system,calls[2].refresh],["Nyx",true]);
    click("Pyro"); await tick();
    equal(shown(),"Pyro · Atlas XYZ");
    calls[2].resolve(positions); await tick();
    equal(shown(),"Pyro · Atlas XYZ");
    assert(!root.textContent.includes("No se pudo actualizar XYZ"));
    panel.dispose();
    assert(calls[3].signal.aborted);
    calls[3].resolve(pyroXYZ); await tick();
    equal(shown(),null);
    controls.dispose();
  });
  await test("Mission Collector: scoped reads, suggestions, session edits and privacy", async () => {
    const {createCollector} = await import("/assets/mfd/mission-collector.js");
    const root = document.createElement("section");
    const controls = ui.createWidgetUi({document, root, alive: () => true});
    const edits = [], systems = [];
    let reads = 0;
    const panel = createCollector(controls, root, {
      async geography(system) {
        systems.push(system);
        return {system, feeds: {orbits: {source:"unavailable"}}, places: 5, pairs:0, reference:0};
      },
      async read() {
        reads++;
        return {revision:"r1", current:1, records:[{id:1, at:100, title:"<img>", steps:[
          {id:1, action:"pickup", destination:"Area18", confidence:"matched", candidates:[], text:"Collect"}
        ]}]};
      },
      async edit(change) { edits.push(change); },
    });
    const sample = {state:"active", collectionRevision:"r1"};
    panel.update(sample, "PREVIEW");
    panel.update({...sample, restricted:true}, "SC");
    equal(reads, 0);
    panel.update(sample, "DEMO");
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    await tick();
    assert(root.textContent.includes("Recogida · Area18") && !root.querySelector("img"));
    const previous = reads;
    panel.update(sample, "DEMO");
    equal(reads, previous);
    equal(systems, ["Stanton"]);
    root.querySelector("[data-step]").click();
    root.querySelector("input").value = "Lorville";
    panel.update({...sample, collectionRevision:"r2"}, "DEMO");
    equal(root.querySelector("input").value, "Lorville");
    root.querySelector(".mc-editor button").click();
    await tick();
    equal(edits, [{step:1, revision:"r1", action:"pickup", destination:"Lorville"}]);
    panel.update({}, "SC");
    assert(!root.textContent.includes("Area18") && root.querySelector("details").hidden);
    panel.dispose(); controls.dispose();
  });
  await test("Bridge: three HUDs align after wrapping and release spacing when stacked", async () => {
    const root = document.createElement("div");
    root.className = "mfd-widget-grid";
    root.style.cssText = "position:absolute;left:-4000px;width:1320px";
    document.body.append(root);
    const cards = new Map();
    const widgets = ["flight", "ship", "quantum"].map((id, i) => {
      const card = document.createElement("article");
      card.className = "mfd-widget"; card.dataset.instrument = id;
      const body = document.createElement("div");
      body.className = "instrument-body";
      for (const [name, height] of [["mfd-widget-header", 30 + i * 10], ["instrument-source", 22],
        ["fd-toolbar", 40], ["fd-hud", 320 - i * 30], ["reading", 40 + i * 80]]) {
        const el = document.createElement("div");
        el.className = name; el.style.height = height + "px";
        (name.startsWith("fd-") || name === "reading" ? body : card).append(el);
      }
      card.append(body); root.append(card); cards.set(id, card);
      return { id };
    });
    const grid = { columns: 3, rows: 1, items: widgets.map(({id}, x) =>
      ({widgetId:id, x, y:0, width:1, height:1})) };
    const view = renderer.createLayoutRenderer({root});
    const aligned = () => {
      for (const selector of [".fd-toolbar", ".fd-hud", ".reading"]) {
        const tops = [...root.querySelectorAll(selector)].map(el => el.getBoundingClientRect().top);
        assert(Math.max(...tops) - Math.min(...tops) <= 1, selector);
      }
    };
    try {
      view.render(widgets, grid, cards); aligned();
      root.querySelector(".fd-toolbar").style.height = "86px";
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      aligned();
      root.style.width = "360px";
      assert(view.render(widgets, grid, cards).fallback);
      assert([...root.querySelectorAll(".fd-toolbar,.fd-hud")].every(el => !el.style.marginBottom));
    } finally { view.clear(); root.remove(); }
  });
  function node(tag = "div") {
    const listeners = new Map(), attributes = new Map();
    return { tag, children: [], dataset: {}, style: {}, attributes, listeners, value: "", textContent: "", hidden: false, disabled: false, checked: false,
      addEventListener(event, callback) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(callback); },
      removeEventListener(event, callback) { listeners.get(event)?.delete(callback); },
      setAttribute(name, value) { attributes.set(name, value); },
      append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
      async emit(event) { for (const callback of listeners.get(event) || []) await callback({ preventDefault() {} }); },
    };
  }
  function descendants(root) { return [root, ...root.children.flatMap(descendants)]; }
  function control(root, text) { return descendants(root).find((item) => item.tag === "button" && item.textContent === text); }
  const definition = { id: "scu", kind: "manual-data-display", version: 1, config: { label: "Recovered", unit: "SCU", minimum: 0, maximum: 100, precision: 2 } };
  const checklist = { id: "checks", kind: "operations-checklist", version: 1, config: { title: "Preflight", description: "Manual", steps: [{ id: "power", label: "Power reviewed" }, { id: "route", label: "Route reviewed" }] } };
  const action = { id: "actions", kind: "action-group", version: 1, config: { title: "Commands", description: "No telemetry", actions: [{ profile_id: "default", button_id: "gear" }] } };
  function widget(def) {
    const type = registry.createWidgetRegistry().catalogue().find((entry) => entry.kind === def.kind);
    return { ...clone(def), ...type, valid: true, datum: null,
      ...(def.kind === "action-group" ? { actions: [{ profile_id: "default", button_id: "gear", label: "Gear", disabled: false, type: "hotkey" }] } : {}),
    };
  }
  function snapshot(defs = [action, checklist, definition], profileId = "default", screenId = "overview") {
    return { profileId, screenId, revision: "base", screen: { id: screenId, widgets: clone(defs), layouts: { desktop: { columns: 12, rows: 8, items: defs.map((def, index) => ({ widgetId: def.id, x: index * 4, y: 0, width: 4, height: 6 })) } } }, widgets: defs.map(widget) };
  }
  function fixture({ result = snapshot(), loader, context = () => ({ testMode: true }), confirm = () => true, registryOverride, write, read, readMarket } = {}) {
    const root = node(), empty = node(), summary = node(), executions = [], writes = [], reads = [];
    let revision = "base", records = new Map();
    const engine = host.createWidgetHost({ root, empty, summary, document: { createElement: node }, registry: registryOverride,
      loadRuntime: loader || (async () => clone(result)), executionContext: context, confirm, readMarket, getWidth: () => 1200,
      execute: async (ref, options) => { executions.push({ ref, options }); return { button: ref.buttonId, test_mode: options.testMode }; },
      writeData: write || (async (scope, payload, expected) => {
        writes.push({ scope, payload, expected }); if (expected !== revision) throw Error("La configuración cambió (412)");
        const def = result.screen.widgets.find((entry) => entry.id === scope.widgetId);
        const datum = { source: "manual", value: payload.value, updatedAt: "2026-10-10T12:00:00Z", provenance: "manual" };
        revision = `revision-${writes.length}`; records.set(scope.widgetId, datum);
        return { ...scope, datum, revision, definition: clone(def) };
      }),
      readData: read || (async (scope) => { reads.push(scope); return { ...scope, datum: records.get(scope.widgetId) || null, revision, definition: clone(result.screen.widgets.find((entry) => entry.id === scope.widgetId)) }; }),
    });
    return { root, empty, summary, executions, writes, reads, engine, mount: () => engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }) };
  }
  await test("registry declares seven operational types, nine instruments and read-only warnings", () => {
    const types = registry.createWidgetRegistry().catalogue();
    equal(types.map((item) => item.kind), ["action-group", "operations-checklist", "manual-data-display", "mining-computer",
      "salvage-computer", "cargo-computer", "route-planner",
      "telemetry-flight", "telemetry-ship", "telemetry-engineering", "telemetry-quantum", "telemetry-pilot", "telemetry-diagnostics",
      "telemetry-pfd", "telemetry-flight-systems", "telemetry-landing", "telemetry-mission", "master-warning"]);
    equal(types[3].capabilities, ["read-data", "write-manual", "read-telemetry"]);
    assert(types.slice(4, 7).every(t => t.capabilities.join() === "read-data,write-manual,read-market"));
    assert(types.slice(7).every(t => t.dataSource === "telemetry" && t.capabilities.join() === "read-telemetry"));
    assert(types.every((item) => item.version === 1 && item.minimum.width >= 240 && item.capabilities.length && item.dataSource));
  });
  await test("duplicate registration and unknown versions cannot load code", async () => {
    await rejects(() => registry.createWidgetRegistry([{ kind: "x" }, { kind: "x" }]), "duplicado");
    const r = registry.createWidgetRegistry(); await rejects(() => r.resolve({ ...widget(definition), version: 2 }), "versión");
    await rejects(() => r.resolve({ ...widget(definition), kind: "external-url" }), "soportados");
    await rejects(() => r.resolve({ ...widget(definition), valid: false, error: "bad config" }), "bad config");
  });
  const mining = { id: "mine", kind: "mining-computer", version: 1, config: { title: "Mining Computer" } };
  await test("logistics excludes pending salvage and detects incomplete prices", async () => {
    const { manifest } = await import("/assets/mfd/logistics.js");
    const sheet = { crew: 2, rmc: 3, cm: 1, pending: 7, capacity: 10, costs: 50, minutes: 30, rmcPrice: 100, cmPrice: 50 };
    const m = manifest(sheet);
    equal([m.used, m.free, m.net, m.hourly], [4, 6, 300, 600]);
    equal(manifest({ ...sheet, cmPrice: null }).net, null);
    equal(manifest({ items: [{ scu: 10, buy: 5, sell: 9 }], costs: 10 }).net, 30);
  });
  await test("route limits, continuity, capital and demand", async () => {
    const { itinerary, opportunities } = await import("/assets/mfd/logistics.js");
    const base = { product: "A", id: 1 };
    const offers = [{ ...base, name: "Port", terminal: 1, stock: 8, buy: 10 },
      { ...base, name: "Station", terminal: 2, demand: 4, price: 20 }];
    const search = (budget, origin) => opportunities(offers, "a", 10, budget, 5, origin);
    equal(search(500)[0].profit, 35); equal(search(35)[0].scu, 3);
    equal(search(500, "Other"), []); offers[1].demand = 0; equal(search(500), []);
    const leg = { origin: "A", destination: "B", scu: 4, buy: 10, sell: 20, minutes: 15, cost: 5 };
    const plan = itinerary({ budget: 45, capacity: 4, legs: [leg, leg] });
    equal([plan.net, plan.balance, plan.minutes, plan.warnings.length], [70, 115, 30, 1]);
  });
  for (const kind of ["cargo-computer", "salvage-computer", "route-planner"]) {
    await test(kind + " isolated save and reload", async () => {
      const f = fixture({ result: snapshot([{ id: "ops", kind, version: 1, config: { title: "Ops" } }]) });
      await f.mount();
      await control(f.root, "GUARDAR").emit("click");
      await control(f.root, "RECARGAR").emit("click");
      equal([f.writes.length, f.reads.length, f.executions.length], [1, 1, 0]);
      f.engine.unmount();
    });
  }
  await test("destination advisor separates missing demand from zero and never combines terminals", async () => {
    const { destinations } = await import("/assets/mfd/market-advisor.js");
    const cargo = [{ id: 1, scu: 5 }, { id: 2, scu: 2 }];
    const price = (id, terminal, demand, price) => ({ id, terminal, demand, price });
    const sales = destinations(cargo, [
      price(1, 1, 8, 999), price(2, 2, 2, 999),
      price(1, 3, null, 100), price(2, 3, null, 20),
      price(1, 4, 0, 300), price(2, 4, 1, 100),
      price(1, 5, 5, 50), price(2, 5, 2, 100),
    ], 50);
    equal(sales.slice(0, 3).map(s => [s.terminal, s.net, s.expected]),
      [[5, 400, 400], [3, 490, null], [4, 1650, 50]]);
    assert(sales.slice(3).every(s => !s.complete && s.net == null));
    equal(destinations(cargo, [price(1, 1, 10, 30), price(2, 1, 10, 30)], null)[0].net, null);
  });
  await test("refinery comparison weights raw bonuses without altering yields or historical prices", async () => {
    const { evaluateLot } = await import("/assets/mfd/market-advisor.js");
    const lot = { cost: 20, ores: [{ name: "A", scu: 3 }, { name: "B", scu: 1 }] };
    const data = {
      minerals: [{ id: 1, rawId: 2, name: "a" }, { id: 3, rawId: 4, name: "B" }],
      raw: [2, 4].map(id => ({ id, terminal: 8, price: 50, demand: null })),
      refined: [1, 3].map(id => ({ id, terminal: 9, price: 100, demand: 8 })),
      bonuses: [{ id: 2, terminal: 5, bonus: -5 }, { id: 4, terminal: 5, bonus: 15 }, { id: 4, terminal: 6, bonus: 20 }],
    };
    const before = clone(lot);
    const report = evaluateLot(lot, [{ recovery: 80, fee: 30 }], data, { direct: 10, refined: 20 });
    equal([report.raw[0].net, report.plans[0].best.net, report.plans[0].difference], [170, 250, 80]);
    equal(report.refineries.map(r => r.mean), [0, null]); equal(lot, before);
    await rejects(() => evaluateLot(lot, [], { ...data, minerals: [] }, {}), "equivalencia");
    equal(evaluateLot(lot, [], { ...data, raw: [] }, {}).raw, []);
  });
  await test("destination panel requests only fixed public feeds on explicit click, never saves", async () => {
    const calls = [];
    const f = fixture({ result: snapshot([mining]), readMarket: async (_, key) => {
      calls.push(key);
      if (key === "bonuses") throw Error("offline");
      return { source: "cache", fetchedAt: 2000, stale: true,
        items: key === "minerals" ? [{ name: "A", id: 1, rawId: 2 }] :
          [{ terminal: 3, name: "Central", price: 50, demand: null, id: 2 }] };
    } });
    await f.mount();
    try {
      await control(f.root, "+ MINERAL").emit("click");
      const inputs = descendants(f.root).filter(el => el.tag === "input");
      inputs[4].value = "30"; inputs[5].value = "A"; inputs[7].value = "2";
      await descendants(f.root).find(el => el.tag === "fieldset").emit("input");
      equal(calls, []); await control(f.root, "COMPARAR DESTINOS").emit("click");
      equal(calls, ["minerals", "raw", "refined", "bonuses"]);
      assert(descendants(f.root).some(e => e.textContent.includes("Central · Neto teórico 70 aUEC")));
      assert(descendants(f.root).some(e => e.textContent.includes("ANTIGUA")));
      assert(!f.executions.length && !f.writes.length);
    } finally { f.engine.unmount(); }
  });
  await test("market opt-in, import, refresh, manual override and no lot changes", async () => {
    let calls = 0, allowed = false;
    const f = fixture({ result: snapshot([mining]), confirm: () => allowed, readMarket: async () => ({
      source: "cache", stale: true, fetchedAt: 1000, items: [{ id: 5, name: "A", price: ++calls * 10 }],
    }) });
    await f.mount();
    const click = label => control(f.root, label).emit("click");
    equal(calls, 0);
    await click("CONSULTAR UEX"); await click("IMPORTAR PRECIO");
    assert(!control(f.root, "USAR"));
    allowed = true;
    await click("IMPORTAR PRECIO"); await click("CONSULTAR UEX"); await click("ACTUALIZAR VINCULADOS");
    equal(f.writes.length, 0); await click("GUARDAR");
    const first = f.writes[0].payload.value;
    equal(first.ores, []); equal(first.intelligence.catalog, [{ name: "A", price: 20, uexId: 5, fetchedAt: 1000 }]);
    const row = descendants(f.root).find(el => el.children.includes(control(f.root, "USAR")));
    descendants(row).find(el => el.tag === "label" && el.textContent.startsWith("Precio")).children[0].value = "18";
    await row.emit("input"); await click("ACTUALIZAR VINCULADOS"); await click("GUARDAR");
    equal(f.writes[1].payload.value.intelligence.catalog, [{ name: "A", price: 18 }]);
    assert(!f.executions.length); f.engine.unmount();
  });
  await test("market bulk refresh never imports new or unavailable prices", async () => {
    const { mergeQuotes } = await import("/assets/mfd/market-picker.js");
    const old = [{ name: "A", price: 5, uexId: 1, fetchedAt: 9 }, { name: "B", price: 11 }];
    const snapshot = { fetchedAt: 10, items: [{ name: "A", price: null, id: 1 }, { name: "B", price: 10, id: 2 }] };
    equal(mergeQuotes(old, snapshot, null).rows, old);
    snapshot.items[0] = { name: "X", id: 1, price: 100 };
    await rejects(() => mergeQuotes(old, snapshot, null), "identificador");
  });
  await test("intelligence ranks estimated net then time and excludes unsold trips from site rates", async () => {
    const { compareMethods, siteStats } = await import("/assets/mfd/mining-intelligence.js");
    const lot = { site: "Zona", cost: 100, ores: [{ scu: 10, price: 100 }, { scu: 2, price: 500 }] };
    const methods = [{ name: "A", fee: 300, recovery: 90, minutes: 90 },
      { name: "B", fee: 100, recovery: 80, minutes: 30 }, { name: "C", fee: 500, recovery: 95, minutes: 10 }];
    equal(compareMethods(lot, methods).map(m => [m.name, m.net]), [["B", 1400], ["A", 1400], ["C", 1300]]);
    equal(compareMethods({ ...lot, cost: null }, methods), null);
    equal(compareMethods({ ...lot, ores: [{ scu: 1, price: null }] }, methods), null);
    const trip = { lot, minutes: 30, sale: 500, orders: [{ fee: 50 }] };
    const sites = siteStats([trip, { ...trip, sale: null },
      { ...trip, lot: { ...lot, site: "zona" }, sale: 0, minutes: 90 },
      { ...trip, lot: { ...lot, site: "Otra" }, sale: 0 }]);
    equal(sites.map(s => [s.site, s.count, s.hourly]), [["Zona", 2, 100], ["Otra", 1, -300]]);
  });
  await test("catalog applies explicitly to current ore only and persists alongside methods and historical quotes", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    const input = label => descendants(f.root).find(el => el.tag === "label" && el.textContent === label).children[0];
    const click = title => control(f.root, title).emit("click");
    await click("+ PRECIO"); await click("GUARDAR"); equal(f.writes.length, 0);
    input("Nombre del mineral").value = "A"; input("Precio · aUEC/SCU").value = "100,5";
    await click("USAR");
    input("Zona / roca").value = "Sitio"; input("Costes · aUEC").value = "10";
    input("A bordo · SCU").value = "2"; input("Trabajo activo · minutos").value = "20";
    await click("REGISTRAR EXPEDICIÓN");
    input("Precio · aUEC/SCU").value = "200"; equal(input("aUEC / SCU").value, "100.5");
    await click("USAR"); await click("+ MÉTODO");
    input("Método").value = "Prueba"; input("Recuperación · %").value = "90";
    input("Tarifa total · aUEC").value = "50"; input("Duración · min").value = "45";
    await click("GUARDAR");
    const value = f.writes[0].payload.value;
    equal([value.ores.length, value.ores[0].price, value.expeditions[0].lot.ores[0].price], [1, 200, 100.5]);
    equal(value.intelligence.methods[0].minutes, 45);
    await click("RECARGAR");
    assert(descendants(f.root).some(el => el.textContent.includes("Neto est. 300 aUEC")));
    assert(!f.executions.length); f.engine.unmount();
  });
  await test("mining log separates projected and closed net, weighted hourly income and due times", async () => {
    const { closedTotals, earnings, orderStatus } = await import("/assets/mfd/mining-operations.js");
    const order = { started: 1000, minutes: 60, fee: 20, collected: false };
    const trip = { lot: { cost: 10 }, orders: [order], minutes: 30, sale: null };
    equal(earnings(trip, 130), { net: 100, hourly: 200 });
    equal(earnings(trip, null), { net: null, hourly: null });
    equal(closedTotals([trip]).hourly, null);
    const sold = { ...trip, orders: [{ ...order, collected: true }], sale: 130 };
    equal(closedTotals([trip, sold, { ...sold, sale: 0, minutes: 90 }]),
      { count: 2, net: 70, minutes: 120, hourly: 35 });
    equal(orderStatus(order, 1000), "1 h 0 min restantes");
    equal(orderStatus(order, 3600999), "0 h 1 min restantes");
    assert(orderStatus(order, 3601000).startsWith("Lista"));
    equal(orderStatus({ ...order, collected: true }, 3601000), "Recogida");
  });
  await test("mining operation captures an independent lot and persists orders and sales only on save", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    try {
      const fields = () => descendants(f.root).filter(el => el.tag === "input");
      const input = label => descendants(f.root).find(el => el.tag === "label" && el.textContent === label).children[0];
      const click = title => control(f.root, title).emit("click");
      fields()[0].value = "Zona"; fields()[4].value = "100";
      input("Trabajo activo · minutos").value = "30";
      await click("REGISTRAR EXPEDICIÓN");
      fields()[0].value = "Otra";
      input("Refinería / proceso").value = "Centro";
      input("Minutos restantes").value = "60";
      input("Tarifa · aUEC").value = "50";
      await click("AÑADIR ORDEN");
      assert(!control(f.root, "REGISTRAR VENTA") && !f.writes.length && f.engine.busyForNavigation);
      await click("GUARDAR");
      const first = f.writes[0].payload.value;
      equal([first.site, first.expeditions[0].lot.site], ["Otra", "Zona"]);
      await click("MARCAR RECOGIDA");
      input("Venta total real · aUEC").value = "500";
      await click("REGISTRAR VENTA");
      assert(descendants(f.root).some(el => el.textContent.includes("700 aUEC/h activa")));
      await click("GUARDAR");
      equal(f.writes.length, 2);
      assert(!first.expeditions[0].orders[0].collected);
      await click("ELIMINAR EXPEDICIÓN");
      await click("RECARGAR");
      assert(control(f.root, "REABRIR") && !f.executions.length);
    } finally { f.engine.unmount(); }
  });
  await test("assistant maximizes incremental value without replacing cargo or saving projections", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    for (let i = 0; i < 2; i++) await control(f.root, "+ MINERAL").emit("click");
    const all = tag => descendants(f.root).filter(el => el.tag === tag);
    const inputs = all("input");
    ["Zona", "500", "10", "1", "500", "A", "10", "2", "20", "200", "B", "80", "1", "90", "100"]
      .forEach((v,i) => inputs[i].value = v);
    await all("fieldset")[0].emit("input");
    const panel = all("details")[0];
    const [cost, a, b] = descendants(panel).filter(el => el.tag === "input");
    const edit = () => panel.emit("input");
    const contains = s => descendants(panel).some(el => el.textContent.includes(s));
    a.value = "5"; b.value = "4,5"; await edit();
    assert(contains("Falta coste") && contains("1. B") && contains("Cargar 1,5 de 5 SCU"));
    cost.value = "65"; await edit(); assert(contains("Rentable · Neto extra: 400 aUEC"));
    cost.value = "465"; await edit(); assert(contains("Punto de equilibrio"));
    cost.value = "466"; await edit(); assert(contains("Pérdida"));
    cost.value = "-2"; await edit(); assert(!contains("Pérdida"));
    await control(f.root, "GUARDAR").emit("click");
    const saved = f.writes[0].payload.value;
    equal([saved.cost, saved.ores[0].scu, saved.ores[1].scu, saved.ores[0].available], [500, 2, 1, undefined]);
    assert(!f.executions.length);
    f.engine.unmount();
  });
  await test("assistant handles missing, full, fractional and zero-value cargo", async () => {
    const { planRock } = await import("/assets/mfd/mining-assistant.js");
    const ore = { name: "A", available: 1, recovery: 80, price: 100 };
    await rejects(() => planRock(null, [ore], 0), "capacidad");
    for (const free of [0, -1]) await rejects(() => planRock(free, [ore], 0), "Sin espacio");
    await rejects(() => planRock(1, [{ ...ore, price: null }], 0), "precio");
    await rejects(() => planRock(1, [], 0), "extraíbles");
    const plan = planRock(0.301, [{ ...ore, available: 0.3 }, ore], 0);
    equal([plan.remaining, plan.ranked[1].take, plan.net], [0, 0.001, 24.08]);
    equal(planRock(1, [{ ...ore, recovery: 0 }], 0).remaining, 1);
  });
  await test("mining estimates keep mass, cargo and projected sale distinct", async () => {
    const f = fixture({ result: snapshot([mining]) }); await f.mount();
    await control(f.root, "+ MINERAL").emit("click");
    const inputs = descendants(f.root).filter(el => el.tag === "input");
    ["Site", "1200", "32", "2", "100", "Test", "25", "10,5", "90", "1000"].forEach((v,i) => inputs[i].value = v);
    const edit = () => descendants(f.root).find(el => el.tag === "fieldset").emit("input");
    const results = () => descendants(f.root).filter(el => el.tag === "dd").map(el => el.textContent);
    await edit(); assert(f.engine.busyForNavigation && !f.writes.length);
    equal(results(), ["12,5", "19,5", "25%", "9,45", "9.450 aUEC", "9.350 aUEC"]);
    assert(descendants(f.root).some(el => el.textContent.includes("Masa: 300")));
    inputs[1].value = ""; inputs[4].value = ""; inputs[2].value = "10"; await edit();
    equal(results(), ["12,5", "-2,5", "25%", "9,45", "9.450 aUEC", "—"]);
    inputs[9].value = ""; inputs[3].value = ""; await edit();
    equal(results(), ["—", "—", "25%", "9,45", "—", "—"]);
    inputs[9].value = "0"; inputs[3].value = "0"; await edit();
    equal(results()[4], "0 aUEC");
    await control(f.root, "GUARDAR").emit("click");
    assert(!f.engine.busyForNavigation && f.writes.length === 1 && !f.executions.length);
    equal(f.writes[0].payload.value.ores, [{ name: "Test", share: 25, scu: 10.5, recovery: 90, price: 0 }]);
    f.engine.unmount();
  });
  await test("mining rejects duplicate rows, invalid shares and retains draft on conflict", async () => {
    let attempts = 0;
    const f = fixture({ result: snapshot([mining]), write: async () => { attempts++; throw Error("412"); } });
    await f.mount();
    for (let i = 0; i < 2; i++) await control(f.root, "+ MINERAL").emit("click");
    const inputs = descendants(f.root).filter(el => el.tag === "input");
    const save = () => control(f.root, "GUARDAR").emit("click");
    inputs[5].value = "A"; inputs[10].value = " a "; await save();
    inputs[10].value = "B"; inputs[6].value = "60"; inputs[11].value = "40.001"; await save();
    inputs[11].value = "40"; inputs[7].value = "-1"; await save();
    equal(attempts, 0);
    inputs[7].value = "8"; await save(); equal(attempts, 1);
    assert(inputs[7].value === "8" && descendants(f.root).some(el => el.textContent.includes("412")));
    f.engine.unmount();
  });
  await test("host mount and layout are inert until explicit action click", async () => {
    const f = fixture(); await f.mount(); f.engine.renderLayout("phone-portrait"); f.engine.updateContext();
    equal([f.executions.length, f.writes.length, f.reads.length], [0, 0, 0]); assert(!f.root.hidden && f.empty.hidden);
  });
  await test("Action Group captures a catalogue reference and simulates in TEST", async () => {
    const f = fixture(); await f.mount(); await control(f.root, "Gear").emit("click");
    equal(f.executions, [{ ref: { profileId: "default", buttonId: "gear" }, options: { testMode: true } }]);
    assert(descendants(f.root).some((item) => item.textContent.includes("SIMULADO // gear")));
  });
  for (const [name, context, expected] of [["live", () => ({ testMode: false }), false], ["editing", () => ({ testMode: false, editing: true }), true], ["preview", () => ({ testMode: false, preview: true }), true], ["missing context", () => undefined, true]]) {
    await test(`execution context ${name} has explicit fail-closed policy`, async () => {
      const f = fixture({ context }); await f.mount(); await control(f.root, "Gear").emit("click");
      equal(f.executions[0].options.testMode, expected);
    });
  }
  await test("disabled/missing references never substitute or dispatch", async () => {
    const result = snapshot(); result.widgets[0].actions[0] = { profile_id: "default", button_id: "missing", label: "Missing", disabled: true, error: "inexistente" };
    const f = fixture({ result }); await f.mount(); const button = control(f.root, "Missing"); assert(button.disabled);
    await button.emit("click"); equal(f.executions, []); assert(button.attributes.get("aria-label").includes("inexistente"));
  });
  await test("success/error feedback never asserts an actual ship state", async () => {
    const f = fixture({ context: () => ({ testMode: false }) }); await f.mount(); await control(f.root, "Gear").emit("click");
    assert(descendants(f.root).some((item) => item.textContent.includes("No confirma el estado")));
    const broken = fixture(); await broken.mount();
    // A separate factory with injected failure, no network retry.
    const result = snapshot([action]), root = node(); let calls = 0;
    const engine = host.createWidgetHost({ root, document: { createElement: node }, loadRuntime: async () => result,
      executionContext: () => ({ testMode: true }), getWidth: () => 1000, execute: async () => { calls++; throw Error("OBS desconectado"); } });
    await engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }); await control(root, "Gear").emit("click");
    equal(calls, 1); assert(descendants(root).some((item) => item.textContent === "OBS desconectado"));
  });
  await test("duplicate presses are blocked while one request is pending", async () => {
    let release, calls = 0; const result = snapshot([action]), root = node();
    const engine = host.createWidgetHost({ root, document: { createElement: node }, loadRuntime: async () => result, getWidth: () => 1000,
      execute: async () => { calls++; return new Promise((resolve) => { release = resolve; }); } });
    await engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }); const button = control(root, "Gear");
    const first = button.emit("click"); await button.emit("click"); equal(calls, 1);
    engine.unmount(); release({ button: "gear", test_mode: true }); await first; assert(root.hidden);
  });
  await test("one invalid widget or corrupt datum does not block neighbours", async () => {
    const result = snapshot(); result.widgets[1].dataError = "corrupt progress"; result.widgets[2].valid = false; result.widgets[2].error = "bad config";
    const f = fixture({ result }); await f.mount(); equal(f.root.children.length, 3);
    equal(f.root.children.map((card) => card.dataset.state || "ok"), ["ok", "error", "error"]);
    await control(f.root, "Gear").emit("click"); equal(f.executions.length, 1);
  });
  await test("factory exception isolation disposes already-added listeners", async () => {
    const r = registry.createWidgetRegistry([{ kind: "action-group", version: 1, capabilities: [], validate() {}, mount({ ui }) { const button = ui.button("partial", () => {}); throw Error("factory failed"); } }]);
    const f = fixture({ result: snapshot([action]), registryOverride: r }); await f.mount();
    assert(f.root.children[0].dataset.state === "error"); equal(f.executions, []);
  });
  await test("empty runtime and failed load leave safe independent empty/error state", async () => {
    const empty = fixture({ result: snapshot([]) }); await empty.mount(); assert(empty.root.hidden && !empty.empty.hidden);
    const fail = fixture({ loader: async () => { throw Error("offline"); } }); await fail.mount();
    assert(fail.summary.textContent.includes("DECK sigue operativo")); equal(fail.executions, []);
  });
  await test("wrong-profile/screen snapshots are rejected without rendering", async () => {
    for (const result of [snapshot(undefined, "vulture"), snapshot(undefined, "default", "other")]) {
      const f = fixture({ result }); await f.mount(); equal(f.root.children.length, 0); assert(f.summary.textContent.includes("fuera de"));
    }
  });
  await test("late loading cannot resurrect an unmounted host", async () => {
    let release; const f = fixture({ loader: () => new Promise((resolve) => { release = resolve; }) });
    const pending = f.mount(); f.engine.unmount(); release(snapshot()); await pending;
    equal(f.root.children, []); assert(f.root.hidden); equal(f.executions, []);
  });
  await test("latest screen wins over a slower earlier request", async () => {
    const pending = new Map(); const f = fixture({ loader: ({ screenId }) => new Promise((resolve) => pending.set(screenId, resolve)) });
    const first = f.mount(); const second = f.engine.mount({ profileId: "default", screenId: "operations", layoutVariant: "desktop" });
    pending.get("operations")(snapshot([definition], "default", "operations")); await second;
    pending.get("overview")(snapshot()); await first; equal(f.root.children.map((item) => item.dataset.widgetId), ["scu"]);
  });
  await test("100 mount/unmount cycles release every widget listener", async () => {
    const f = fixture(); let old;
    for (let i = 0; i < 100; i++) { await f.mount(); old = descendants(f.root); f.engine.unmount(); assert(old.every((item) => [...item.listeners.values()].every((entries) => entries.size === 0))); }
    equal([f.executions.length, f.writes.length], [0, 0]);
  });
  await test("checklist is ordered, manual and does not write until Save", async () => {
    const f = fixture(); await f.mount(); const inputs = descendants(f.root).filter((item) => item.type === "checkbox");
    equal(inputs.map((item) => item.attributes.get("aria-label")), ["Power reviewed", "Route reviewed"]);
    inputs[0].checked = true; await inputs[0].emit("change"); equal(f.writes, []);
    await control(f.root.children[1], "GUARDAR").emit("click");
    equal(f.writes[0].payload.value, { power: true, route: false }); equal(f.executions, []);
  });
  await test("reset cancellation makes no write and confirmed reset uses explicit flags", async () => {
    const denied = fixture({ confirm: () => false }); await denied.mount(); await control(denied.root, "REINICIAR").emit("click"); equal(denied.writes, []);
    const f = fixture(); await f.mount(); await control(f.root, "REINICIAR").emit("click");
    equal(f.writes[0].payload, { value: { power: false, route: false }, reset: true, confirmed: true });
  });
  await test("manual entry accepts decimal comma and records only explicit save", async () => {
    const f = fixture(); await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text");
    assert(input.value === "" && input.placeholder.includes("Sin dato")); input.value = "12,5"; await input.emit("input"); equal(f.writes, []);
    await control(card, "GUARDAR").emit("click"); equal(f.writes[0].payload, { value: 12.5 });
    assert(descendants(card).some((item) => item.textContent.includes("MANUAL // 2026")));
  });
  await test("invalid manual input never triggers a write or silently rounds", async () => {
    for (const text of ["", "true", "=1+1", "Infinity", "1.234", "-1", "101", "1,2,3"]) await rejects(() => manual.parseManualValue(text, definition.config));
    equal(manual.parseManualValue("1.2500", definition.config), 1.25);
    await rejects(() => manual.parseManualValue("1.1", { ...definition.config, precision: 0 }));
    const f = fixture(); await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text");
    input.value = "1.234"; await control(card, "GUARDAR").emit("click"); equal(f.writes, []);
  });
  await test("source labels distinguish all five origins without inventing telemetry", () => equal(Object.values(ui.sourceLabels), ["MANUAL", "OBSERVADO", "CALCULADO", "SIMULADO", "NO DISPONIBLE"]));
  await test("saving one widget does not bless another stale draft", async () => {
    const f = fixture(); await f.mount(); await control(f.root.children[1], "GUARDAR").emit("click");
    const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text"); input.value = "20"; await input.emit("input");
    await control(card, "GUARDAR").emit("click"); equal(f.writes[1].expected, "base"); equal(input.value, "20");
    assert(descendants(card).some((item) => item.textContent.includes("borrador")));
    await control(card, "RECARGAR DATOS").emit("click"); input.value = "21"; await control(card, "GUARDAR").emit("click");
    equal(f.writes[2].expected, "revision-1");
  });
  await test("manual reload cancelled by user keeps local draft and does no GET", async () => {
    const f = fixture({ confirm: () => false }); await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text");
    input.value = "44"; await input.emit("input"); await control(card, "RECARGAR DATOS").emit("click"); equal(f.reads, []); equal(input.value, "44");
  });
  await test("data session keeps exact revision and never retries stale writes", async () => {
    let count = 0, alive = true; const scope = { profileId: "default", screenId: "overview", widgetId: "scu" };
    const s = session.createDataSession({ scope, definition, datum: null, revision: "old", alive: () => alive,
      writeData: async (captured, payload, expected) => { equal(captured, scope); equal(expected, "old"); count++; throw Error("412 conflict"); } });
    await rejects(() => s.save(3), "412"); equal([count, s.snapshot().revision], [1, "old"]);
    alive = false; await rejects(() => s.save(4), "activo"); equal(count, 1);
  });
  await test("wrong scope or changed widget definition cannot refresh a draft revision", async () => {
    const scope = { profileId: "default", screenId: "overview", widgetId: "scu" };
    for (const response of [{ ...scope, profileId: "vulture", revision: "new", definition }, { ...scope, revision: "new", definition: { ...definition, config: { ...definition.config, unit: "changed" } } }]) {
      const s = session.createDataSession({ scope, definition, datum: null, revision: "old", alive: () => true, readData: async () => response });
      await rejects(() => s.reload()); equal(s.snapshot().revision, "old");
    }
  });
  await test("unmount during data save leaves completion scoped to original widget", async () => {
    let release, captured; const f = fixture({ write: (scope) => { captured = scope; return new Promise((resolve) => { release = resolve; }); } });
    await f.mount(); const card = f.root.children[2], input = descendants(card).find((item) => item.type === "text"); input.value = "1";
    const pending = control(card, "GUARDAR").emit("click"); f.engine.unmount();
    release({ ...captured, datum: { source: "manual", value: 1 }, revision: "new", definition }); await pending;
    equal(captured, { profileId: "default", screenId: "overview", widgetId: "scu" }); assert(f.root.hidden);
  });
  await test("two devices hold independent drafts and no polling or cross-device navigation", async () => {
    const phone = fixture(), tablet = fixture(); await phone.mount(); await tablet.mount();
    const inputA = descendants(phone.root).find((item) => item.type === "text"), inputB = descendants(tablet.root).find((item) => item.type === "text");
    inputA.value = "22"; await inputA.emit("input"); equal(inputB.value, "");
    phone.engine.unmount(); assert(!tablet.root.hidden); equal(tablet.executions, []);
  });
  await test("text labels are not interpolated as executable HTML", async () => {
    const def = clone(definition); def.config.label = "<img src=x onerror=alert(1)>";
    const f = fixture({ result: snapshot([def]) }); await f.mount();
    assert(descendants(f.root).some((item) => item.tag === "h2" && item.textContent === def.config.label));
  });
  await test("valid logical grid respects coordinates and minimum geometry", () => {
    const result = snapshot(); const plan = renderer.planLayout(result.widgets, result.screen.layouts.desktop, 1200);
    assert(!plan.fallback); equal(plan.items.map((item) => [item.x, item.width]), [[0, 4], [4, 4], [8, 4]]);
  });
  for (const fault of ["missing", "overlap", "undersize", "outside", "narrow", "duplicate", "partial"]) {
    await test(`layout ${fault} uses deterministic non-overlapping safe stack`, () => {
      const result = snapshot(), grid = result.screen.layouts.desktop;
      if (fault === "overlap") grid.items[1].x = 0;
      if (fault === "undersize") grid.items[0].width = 1;
      if (fault === "outside") grid.items[2].x = 12;
      if (fault === "duplicate") grid.items[1].widgetId = "actions";
      if (fault === "partial") grid.items.pop();
      const plan = renderer.planLayout(result.widgets, fault === "missing" ? null : grid, fault === "narrow" ? 390 : 1200);
      assert(plan.fallback && plan.columns === 1 && plan.items.length === 3); equal(plan.items.map((item) => item.y), [0, 1, 2]);
    });
  }
  await test("auto/manual variants reuse mounted resources and never dispatch", async () => {
    const f = fixture(); await f.mount(); const buttons = descendants(f.root).filter((item) => item.tag === "button");
    for (const variant of layout.layoutVariants) f.engine.renderLayout(variant);
    equal(descendants(f.root).filter((item) => item.tag === "button"), buttons);
    equal([f.executions.length, f.writes.length], [0, 0]);
  });
  await test("MFD transport retains captured revision and shared API callback", async () => {
    let sent, updated; const headers = (init = {}) => { const values = new Map(Object.entries(init).map(([k,v]) => [k.toLowerCase(), v])); return { set: (k,v) => values.set(k.toLowerCase(),v), get: (k) => values.get(k.toLowerCase()) }; };
    const transport = api.createApiClient({ getRevision: () => "global-new", onRevision: (value) => { updated = value; }, makeHeaders: headers,
      fetchImpl: async (url, options) => { sent = { url, options }; return { ok: true, status: 200, text: async () => JSON.stringify({ revision: "saved" }) }; } });
    const c = client.createMfdClient(transport); await c.writeData({ profileId: "default", screenId: "overview", widgetId: "scu" }, { value: 5 }, "draft-old");
    equal(sent.options.headers.get("If-Match"), "draft-old"); equal(updated, "saved"); equal(JSON.parse(sent.options.body), { value: 5 });
  });
  await test("native shared ActionClient composes with group without raw keys", async () => {
    let request; const a = actions.createActionClient({ requestJson: async (url, options) => { request = { url, options }; return { button: "gear", test_mode: true }; } });
    const root = node(), engine = host.createWidgetHost({ root, document: { createElement: node }, loadRuntime: async () => snapshot([action]), getWidth: () => 1200, execute: a.execute });
    await engine.mount({ profileId: "default", screenId: "overview", layoutVariant: "desktop" }); await control(root, "Gear").emit("click");
    equal(request.url, "/api/commands"); equal(JSON.parse(request.options.body), { profile_id: "default", button_id: "gear", test_mode: true });
  });
  await test("missing MFD draft revision does not fall back to global or send a request", async () => {
    let calls = 0; const c = client.createMfdClient({ requestJson: () => { calls++; } });
    for (const revision of [null, undefined, "", " "]) await rejects(() => c.writeData({ profileId: "default", screenId: "overview", widgetId: "scu" }, { value: 5 }, revision), "revisión");
    equal(calls, 0);
  });
  await test("hidden DECK editor remains an editing context until explicitly closed", async () => {
    const root = node(), editor = node(), nav = node(), body = { classList: { toggle() {} } };
    const view = deck.createDeckView({ root, editor, nav, body }); view.mount(); view.setEditing(true); view.unmount();
    assert(view.editing && editor.hidden);
    const f = fixture({ context: () => ({ testMode: false, editing: view.editing }) }); await f.mount();
    await control(f.root, "Gear").emit("click"); assert(f.executions[0].options.testMode);
    view.setEditing(false); assert(!view.editing); view.mount();
  });
  await test("MFD view disposes host on profile/navigation but resize only relayouts", async () => {
    const nodes = Object.fromEntries(["root", "profileSelect", "screenSelect", "heading", "profileName", "layoutSelect", "layoutStatus", "status", "description", "workspace", "retry"].map((id) => [id, node()]));
    let mounts = 0, unmounts = 0, layouts = 0, resize;
    const view = mfd.createMfdView({ ...nodes, document: { createElement: node }, navigation: navigation.createNavigation(), getProfiles: () => [{ id: "default", name: "Default" }], getDefaultProfile: () => "default",
      loadScreens: async (profileId) => ({ profileId, screens: [{ id: "overview", name: "Overview", layouts: {} }, { id: "operations", name: "Ops", layouts: {} }] }), chooseLayout: layout.chooseMfdLayout,
      widgetHost: { mount() { mounts++; }, unmount() { unmounts++; }, renderLayout() { layouts++; } }, subscribeResize: (callback) => { resize = callback; } });
    await view.mount(); equal(mounts, 1); resize(); equal(mounts, 1); assert(layouts > 1);
    nodes.screenSelect.value = "operations"; await nodes.screenSelect.emit("change"); equal(mounts, 2); view.unmount(); assert(unmounts >= 2);
  });
  return { passed: cases.length, failed: 0, cases };
}
