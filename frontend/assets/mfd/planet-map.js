import { drawCaptions, drawLeg, projectXYZ, routeGeometry } from "./system-map.js";

const body = p=>p?.kind==="planet" || p?.kind==="moon";
const km = new Intl.NumberFormat("es-CL",{maximumFractionDigits:1});
const offset = (p,center)=>p.xyz.map((n,i)=>n-center.xyz[i]);
const tau = 2*Math.PI;

// A satellite's installations belong to that satellite, not the surface of
// its primary. In particular the star's independent stations belong to neither.
export function localBody(atlas,point) {
  if (body(point)) return point;
  const parent=atlas.parentOf(point);
  return body(parent) ? parent : null;
}

export function planetFrame(atlas,center,near=false) {
  if (!body(center) || !atlas.report.points.includes(center)) return null;
  const children=atlas.report.points.filter(p=>atlas.parentOf(p)===center);
  const satellites=children.filter(body), sites=children.filter(p=>!body(p));
  const orbital=!!satellites.length && !(near && sites.length);
  const visible=orbital?satellites:sites;
  const relative=new Map([center,...visible].map(p=>[p,offset(p,center)]));
  const distances=visible.map(p=>Math.hypot(...relative.get(p)));
  // Fit once per frame, never to the selected stop or the active route.
  const extent=distances.length ? Math.max(...distances)*1.28 : null;
  function marker(p) {
    if (!p || atlas.anchor(p)!==atlas.anchor(center)) return;
    if (relative.has(p)) return p;
    if (!orbital) return;
    const host=localBody(atlas,p);
    if (relative.has(host)) return host;
  }
  return {center,orbital,sites,satellites,relative,extent,marker};
}

export function planetRoute(frame,atlas,scene) {
  const route=routeGeometry(atlas,scene.start,scene.stops);
  const visits=new Map(), objectives=new Set();
  for (const place of scene.objectives || []) {
    const mark=frame.marker(atlas.resolve(place));
    if (mark) objectives.add(mark);
  }
  route.points.forEach((p,i)=>{
    const mark=frame.marker(p);
    if (!mark) return;
    if (!visits.has(mark)) visits.set(mark,[]);
    visits.get(mark).push(i || "O");
  });
  // Only link actual, consecutive endpoints at the current scale. Never
  // bridge a missing stop, draw a leg to another planet or to a proxy marker.
  const legs=route.legs.filter(l=>frame.relative.has(l.from) && frame.relative.has(l.to));
  return {visits,objectives,legs};
}

export function planetReading(frame,point) {
  if (!frame.extent) return "Sin ubicaciones asociadas en este atlas.";
  if (!point || point===frame.center) {
    return frame.orbital ? "Cuerpos cercanos: "+frame.satellites.length+" · Toca uno para acercarte."
      : "Ubicaciones: "+frame.sites.length+" · Distancias desde el centro, no desde la nave.";
  }
  const vector=offset(point,frame.center);
  return "Desde el centro de "+frame.center.name+": "+km.format(Math.hypot(...vector))+
    " km · ΔXYZ (km): "+vector.map(n=>km.format(n)).join(" / ");
}

// A symbolic graticule, not terrain or a claimed physical radius.
function globe(ctx,camera,r,draw) {
  const {circle,glow,line}=draw;
  glow(230,230,r*2.3,"#56e4ff");
  const g=ctx.createRadialGradient(230-r*.48,230-r*.55,1,230,230,r);
  g.addColorStop(0,"#309db4");g.addColorStop(.52,"#154c67");g.addColorStop(1,"#071b2a");
  circle([230,230],r,g,"#79dcea");
  ctx.save();
  ctx.beginPath();ctx.arc(230,230,r,0,tau);ctx.clip();
  for(let j=0;j<6;j++) {
    const a=j*Math.PI/6;
    const meridian=[], parallel=[];
    for(let i=0;i<=48;i++) {
      const t=i*tau/48;
      const screen=(x,y,z)=>camera.project(x,y,z).map(v=>230+v*r*1.07);
      meridian.push(screen(Math.cos(t)*Math.cos(a),Math.sin(t),Math.cos(t)*Math.sin(a)));
      parallel.push(screen(Math.cos(t)*Math.sin(a),Math.cos(a),Math.sin(t)*Math.sin(a)));
    }
    line(meridian,"#83faff38",.8);line(parallel,"#83faff38",.8);
  }
  ctx.restore();
}

export function paintPlanet(ctx,camera,zoom,atlas,frame,scene,focus,labels,draw) {
  const {line,circle,ring,hits,glow}=draw;
  const {visits,objectives,legs}=planetRoute(frame,atlas,scene);
  const confirmed=new Set((scene.confirmed||[]).map(p=>frame.marker(atlas.resolve(p))).filter(Boolean));
  const current=frame.marker(atlas.resolve(scene.actual));
  const selected=frame.marker(atlas.resolve(focus));
  const xy=p=>projectXYZ(camera,frame.relative.get(p),zoom,frame.extent || 1);
  const amber="#ffd087", cyan="#76e5f6", green="#75edbe";
  const occupied=[],captions=[],segments=[];
  const marks=[...frame.relative.keys()];
  // Pyro IV and the inner moons of Pyro V span very different radii.
  // Shrink the symbolic globe before it masks the closest projected moon.
  const nearest=Math.min(...marks.slice(1).map(p=>{
    const [x,y]=xy(p);
    return Math.hypot(x-230,y-230);
  }));
  const radius=frame.extent ? Math.min(24,Math.max(6,nearest-11)) : 70;
  if (frame.extent) {
    ctx.setLineDash([3,5]);
    for (const f of [.25,.5,.75,1]) {
      line(Array.from({length:81},(_,i)=>projectXYZ(camera,
        [f*Math.cos(i*tau/80),f*Math.sin(i*tau/80),0],zoom,1.28)),"#315469");
    }
    ctx.setLineDash([]);
  }
  for (const leg of legs) {
    const a=xy(leg.from), b=xy(leg.to);
    drawLeg(line,ctx,a,b,leg,leg.next?amber:cyan);
    segments.push([...a,...b]);
  }
  globe(ctx,camera,radius,draw);
  function priority(p) {
    return (p===selected?32:0)+(visits.get(p)?.includes(1)?16:0)+(visits.has(p)?8:0)+
      (p===current?4:0)+(objectives.has(p)||confirmed.has(p)?4:0)+(p===frame.center?3:p.kind==="outpost"?0:2);
  }
  marks.sort((a,b)=>priority(a)-priority(b));
  for (const p of marks) {
    const [x,y]=xy(p);
    if (x<0 || x>460 || y<0 || y>460) continue;
    const center=p===frame.center, value=labels.get(p);
    const nums=visits.get(p),color=nums?.includes(1)?amber:p.kind==="station"?"#c6bfff":cyan;
    const size=center?radius:p.kind==="outpost"?3:7;
    if (!center) {
      glow(x,y,size*3,color);
      if (body(p)) circle([x,y],size,"#1a4a63",color);
      else ring(x,y,size,p.kind==="station"?4:p.kind==="city"?6:3,color);
    }
    if (p===current) ring(x,y,size+4,32,green);
    if ((p===selected && !center) || nums) ring(x,y,size+8,8,nums?color:"#fff");
    occupied.push({x,y,w:size+4,h:size+4});
    if (value) hits.push({x,y,value,r:size});
    const prefix=(confirmed.has(p)?"✓ ":"")+(nums ? nums.join("/")+" · " : objectives.has(p)?"◎ ":"");
    captions.push({x,y,color,title:prefix+p.name,primary:value,weight:priority(p)});
  }
  drawCaptions(ctx,draw,captions,occupied,segments);
}
