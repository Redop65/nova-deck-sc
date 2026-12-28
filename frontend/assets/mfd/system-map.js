import { key } from "./route-optimizer.js";

// One coordinate frame for the whole scene, including every itinerary leg.
// Never fit to a route or substitute an orbital distance for a missing XYZ.
const frames = new Map([
  ["Stanton", {extent:70000000, planets:4}],
  ["Pyro", {extent:76000000, planets:6}],
  ["Nyx", {extent:55000000, planets:3}],
]);

export function projectXYZ(camera, [x,y,z], zoom, extent=frames.get("Stanton").extent) {
  const k = zoom / extent;
  return camera.project(x*k,z*k,-y*k).map(v=>230+230*v);
}

export function systemAtlas(report,system="Stanton") {
  const frame=frames.get(system);
  if (!frame || report?.system !== system || report.frame !== "star" || report.unit !== "km" ||
      !Array.isArray(report.points) || report.points.length > 5000) return null;
  function id(name) {
    const text=key(name);
    if (system==="Pyro" && text==="checkmate station") return "checkmate";
    // UEX uses both "Gateway (Nyx)" and "Gateway (Nyx system)".
    return text.replace(/ gateway \((stanton|pyro|nyx)(?: system)?\)$/,
      (suffix,owner)=>owner===system.toLowerCase()?" gateway":suffix);
  }
  const points = new Map();
  for (const p of report.points) {
    if (typeof p?.name !== "string" || !p.name || points.has(id(p.name)) ||
        !Array.isArray(p.xyz) || p.xyz.length !== 3 ||
        !p.xyz.every(n=>Number.isFinite(n) && Math.abs(n)<=1e8)) return null;
    points.set(id(p.name),p);
  }
  const planets=[], gates=[], stations=[], details=new Map();
  const star=points.get(id(system));
  if (star?.kind!=="star" || star.parent!==null || star.xyz.some(n=>n!==0)) return null;
  for (const p of points.values()) {
    if (p===star) continue;
    if (typeof p.parent!=="string" || !p.xyz.some(n=>n!==0)) return null;
    const parent=points.get(id(p.parent));
    if (!parent || p.parent!==parent.name || !["star","planet","moon"].includes(parent.kind)) return null;
    if (p.kind==="planet") {
      if (parent!==star && !(system==="Pyro" && p.name==="Pyro IV" && parent.name==="Pyro V")) return null;
      planets.push(p);
      if (parent!==star) details.set(parent,p);
    } else if (p.kind==="gateway" && parent===star) gates.push(p);
    else if (p.kind==="station" && parent===star) stations.push(p);
    else if (p.kind==="moon" && parent.kind==="planet") continue;
    else if (["city","station","outpost"].includes(p.kind) && parent!==star) {
      if (p.kind==="city" || (system==="Pyro" && p.kind==="station" && parent.kind==="planet")) details.set(parent,p);
    } else return null;
  }
  if (planets.length!==frame.planets) return null;
  function resolve(place) {
    if (!place || place.system !== system) return;
    const p = points.get(id(place.name));
    if (!p) return;
    const orbit = place.orbit && points.get(id(place.orbit));
    if (orbit?.kind==="planet" && p!==orbit && p.parent!==orbit.name && anchor(p)!==orbit) return;
    return p;
  }
  function anchor(p) {
    // The validated hierarchy terminates at a primary planet, gate or station.
    while (p && p!==star && p.parent!==system) p=points.get(id(p.parent));
    return p;
  }
  function options(places) {
    const known = new Set(places.map(p=>id(p.name)));
    const extra = [...points.values()].filter(p=>p.kind!=="star" && !known.has(id(p.name)))
      .map(p=>({system,name:p.name,kind:p.kind,orbit:p.parent,referenceOnly:true}));
    return [...places,...extra].sort((a,b)=>a.name.localeCompare(b.name));
  }
  const parentOf=p=>p?.parent ? points.get(id(p.parent)) : null;
  return {report, extent:frame.extent, planets, gates, stations, details, resolve, anchor, options, parentOf};
}

export function routeGeometry(atlas, start, stops) {
  const points = [start,...stops.map(s=>s.place)].map(atlas.resolve);
  const legs = [];
  stops.forEach(({historical},i)=>{
    const from = points[i], to = points[i+1];
    if (from && to && from !== to) legs.push({from,to,historical,next:i===0});
  });
  return {points,legs};
}

// Pan the whole projected frame, not the individual markers. Orbit guides,
// taps and route endpoints stay registered even while rotating the view.
export function centeredCamera(camera,point,zoom,extent) {
  if (!point) return camera;
  const [u,v]=projectXYZ(camera,point.xyz,zoom,extent);
  return {project(x,y,z) {
    const [a,b]=camera.project(x,y,z);
    return [a-(u-230)/230,b-(v-230)/230];
  }};
}

export function drawLeg(line,ctx,a,b,leg,color) {
  if (leg.historical) ctx.setLineDash([6,5]);
  line([a,b],color,leg.next?2.8:1.7);
  ctx.setLineDash([]);
  if (Math.hypot(b[0]-a[0],b[1]-a[1])<44) return;
  const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
  const mid=a.map((v,k)=>(v+b[k])/2);
  const wing=t=>[mid[0]-10*Math.cos(t),mid[1]-10*Math.sin(t)];
  line([wing(angle-.55),mid,wing(angle+.55)],color,2);
}

export function paintSystem(ctx,camera,zoom,atlas,scene,focus,labels,draw) {
  const {line,circle,ring,glow,hits} = draw;
  camera=centeredCamera(camera,atlas.resolve(draw.centered),zoom,atlas.extent);
  const cyan="#76e5f6", amber="#ffd087", green="#75edbe", violet="#ceb4ff";
  const xy = p => projectXYZ(camera,p.xyz,zoom,atlas.extent);
  const route = routeGeometry(atlas,scene.start,scene.stops);
  const actual = atlas.resolve(scene.actual), selected = atlas.resolve(focus);
  const markers = new Map();
  function mark(p) {
    if (!p) return;
    const body = atlas.anchor(p);
    if (!markers.has(body)) markers.set(body,{body,visits:[]});
    return markers.get(body);
  }
  for (const p of atlas.planets) {
    if (atlas.anchor(p)!==p) continue;
    const r = Math.hypot(...p.xyz);
    line(Array.from({length:101},(_,i)=>{
      const a = 2*Math.PI*i/100;
      return projectXYZ(camera,[r*Math.cos(a),r*Math.sin(a),0],zoom,atlas.extent);
    }),"#234654");
    mark(p);
  }
  for (const p of atlas.gates) mark(p);
  for (const p of atlas.stations) mark(p);
  if (actual) mark(actual).actual=actual;
  if (selected) mark(selected).selected=selected;
  for (const place of scene.confirmed || []) {
    const p=atlas.resolve(place);
    if (p) mark(p).confirmed=true;
  }
  route.points.forEach((p,i)=>{
    if (!p) return;
    const m = mark(p);
    m.visits.push(i || "O");
    if (!m.destination || i===1) m.destination=p;
  });
  const segments=[];
  for (const leg of route.legs) {
    const [x,y]=xy(leg.from), [u,v]=xy(leg.to);
    if (Math.hypot(x-u,y-v)<2) continue;
    segments.push([x,y,u,v]);
    const color = leg.next ? amber : cyan;
    drawLeg(line,ctx,[x,y],[u,v],leg,color);
  }
  const [sx,sy]=projectXYZ(camera,[0,0,0],zoom,atlas.extent);
  glow(sx,sy,31,amber);
  circle([sx,sy],7,"#fff1c6",amber);
  const occupied=[{x:sx,y:sy,w:11,h:11}];
  const captions=[];
  for (const m of markers.values()) {
    const {body,visits,selected,actual,destination,confirmed}=m;
    const gate=body.kind==="gateway", station=body.kind==="station", next=visits.includes(1);
    const target=selected || destination || actual || body;
    const [x,y]=xy(body);
    if (x<0 || y<0 || x>460 || y>460) continue;
    const color=next ? amber : confirmed && !visits.some(Number.isInteger) ? "#a2c4ce" : gate ? violet : station ? "#b4d9f7" : cyan;
    const secondary=station && !selected && !actual && !confirmed && !visits.length && body.name!=="Levski" &&
      !body.name.startsWith("People's Service Station ") && body.name!=="Checkmate";
    const r=station && !selected && !actual ? 8 : 16;
    occupied.push({x,y,w:r,h:r});
    const value=labels.get(body);
    if (value) hits.push({x,y,value,r:station?6:10});
    glow(x,y,station?12:gate?16:26,color);
    if (gate) ring(x,y,8,6,color);
    else if (station) ring(x,y,visits.length?8:5,4,color);
    else {
      const radius=body.kind==="star" ? 7 : 10;
      const g=ctx.createRadialGradient(x-4,y-4,1,x,y,radius);
      g.addColorStop(0,color);g.addColorStop(.5,"#1f6380");g.addColorStop(1,"#06141e");
      circle([x,y],radius,g,color);
    }
    if (actual) ring(...xy(actual),14,40,green);
    if (next) ring(x,y,21,8,amber);
    if (selected) ring(...xy(selected),18,8,amber);
    const detail=target!==body ? target : atlas.details.get(body);
    // On crowded overviews the symbol remains selectable even when its label
    // would obscure a stop. The picker always retains the full provider name.
    if (secondary && (route.legs.length || zoom<1)) continue;
    const title=body.name.replace(/ Gateway$/,"").replace(/^People's Service Station /,"")
      .replace(/^QV Breaker Station /,"").replace(/^Transit Point /,"").replace(/ Service Station$/,"");
    const prefix=visits.length ? (visits.length>3?visits.slice(0,2).join("/")+"…":visits.join("/"))+" · " : "";
    captions.push({x,y,color,title:(confirmed?"✓ ":"")+prefix+title,detail:detail?.name,value:detail && labels.get(detail),primary:value,
      weight:(selected?16:0)+(next?8:0)+(visits.length?4:0)+(actual?4:0)+(confirmed?4:0)+
        (station ? (secondary?0:1) : gate?2:3)});
  }
  drawCaptions(ctx,draw,captions,occupied,segments);
}

export function drawCaptions(ctx,{line,hits,compact},captions,occupied,segments) {
  for (const item of captions.sort((a,b)=>b.weight-a.weight)) caption(item);
  // Move labels only. A nearby city may occupy the same pixel as its planet.
  function caption({x,y,title,detail,color,value,primary,weight}) {
    ctx.font=compact?"bold 19px system-ui":"bold 16px system-ui";
    const w=Math.min(93,Math.max(ctx.measureText(title).width,
      detail ? ctx.measureText(detail).width*.9 : 0)/2+6);
    const h=detail?(compact?24:21):13;
    const candidates=[[0,-h-20],[0,h+20],[w+21,0],[-w-21,0],[w+12,-h-18],
      [-w-12,-h-18],[w+12,h+18],[-w-12,h+18],[0,-h-54],[0,h+54]];
    let best=null;
    for (const [dx,dy] of candidates) {
      const u=Math.max(w+3,Math.min(457-w,x+dx)), v=y+dy;
      if (v<h+3 || v>457-h ||
          occupied.some(b=>Math.abs(b.x-u)<b.w+w && Math.abs(b.y-v)<b.h+h)) continue;
      if (weight>=4) best ??= [u,v];
      const crosses=segments.some(([a,b,c,d])=>
        u+w>=Math.min(a,c) && u-w<=Math.max(a,c) && v+h>=Math.min(b,d) && v-h<=Math.max(b,d) &&
        Math.abs((u-a)*(d-b)-(v-b)*(c-a)) <= w*Math.abs(d-b)+h*Math.abs(c-a));
      if (!crosses) {
        best=[u,v];
        break;
      }
    }
    if (!best) return;
    const [u,v]=best;
    occupied.push({x:u,y:v,w,h});
    const distance=Math.hypot(u-x,v-y);
    line([[x+12*(u-x)/distance,y+12*(v-y)/distance],best],color+"88");
    ctx.fillStyle="#06141ef5";ctx.fillRect(u-w,v-h,2*w,2*h);
    ctx.fillStyle=color;ctx.textAlign="center";
    ctx.fillText(title,u,v+(detail?-2:5),2*w-8);
    if (primary) hits.push({x:u,y:v-(detail?8:0),w,value:primary});
    if (detail) {
      ctx.font=compact?"16px system-ui":"14px system-ui";ctx.fillStyle="#c0d6df";
      ctx.fillText(detail,u,v+15,2*w-8);
      if (value) hits.push({x:u,y:v+10,w,value});
    }
  }
}
