// The drawing uses 460 logical units. A finger, unlike a symbol, occupies a
// fixed area in CSS pixels regardless of canvas resolution or device zoom.
export function pickTargets(hits, rect, pointer) {
  const x=pointer.clientX-rect.left, y=pointer.clientY-rect.top;
  if (!rect.width || !rect.height || x<0 || y<0 || x>rect.width || y>rect.height) return [];
  const sx=rect.width/460, sy=rect.height/460;
  const touch=pointer.pointerType!=="mouse";
  const matches=new Map();
  for (const hit of hits) {
    const dx=Math.abs(x-hit.x*sx), dy=Math.abs(y-hit.y*sy);
    const distance=hit.w ? Math.hypot(Math.max(0,dx-hit.w*sx),Math.max(0,dy-(hit.h||9)*sy))
      : Math.max(0,Math.hypot(dx,dy)-(hit.r||6)*Math.min(sx,sy));
    if (distance>(touch?18:6)) continue;
    matches.set(hit.value,Math.min(distance,matches.get(hit.value) ?? Infinity));
  }
  const sorted=[...matches].sort((a,b)=>a[1]-b[1]);
  return sorted.filter(([,d])=>d<=sorted[0][1]+(touch?8:1)).map(([value])=>value);
}

export function mapGestures(ui,canvas,{rotate,scale,pick,dismiss}) {
  const fingers=new Map();
  let tap, drag;
  const span=()=>{
    const [a,b]=fingers.values();
    return Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY);
  };
  function release(e) {
    if (!fingers.delete(e.pointerId)) return;
    tap=null;
    drag=fingers.size===2 ? span() : null;
  }
  ui.listen(canvas,"pointerdown",e=>{
    if (e.button!==0) return;
    dismiss();
    canvas.setPointerCapture?.(e.pointerId);
    fingers.set(e.pointerId,e);
    tap=fingers.size===1 ? {event:e,rect:canvas.getBoundingClientRect()} : null;
    if (fingers.size===2) drag=span();
  });
  ui.listen(canvas,"pointerup",e=>{
    const start=tap?.event, rect=tap?.rect;
    release(e);
    if (start?.pointerId!==e.pointerId || Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>7) return;
    // A telemetry update above the map can reflow the page under the finger.
    const current=canvas.getBoundingClientRect();
    if (["left","top","width","height"].some(k=>Math.abs(rect[k]-current[k])>2)) return;
    pick(start,rect);
  });
  ui.listen(canvas,"pointercancel",release);
  ui.listen(canvas,"lostpointercapture",release);
  ui.listen(canvas,"pointermove",e=>{
    const last=fingers.get(e.pointerId);
    if (!last) return;
    if (tap && Math.hypot(e.clientX-tap.event.clientX,e.clientY-tap.event.clientY)<=7) return;
    tap=null;
    fingers.set(e.pointerId,e);
    if (fingers.size===2) {
      const d=span();
      if (drag && d) scale(d/drag);
      drag=d;
    } else if (fingers.size===1) rotate(e.clientX-last.clientX,e.clientY-last.clientY);
  });
  return ()=>{ fingers.clear(); tap=drag=null; dismiss(); };
}

// Move one map, not a copy of the widget. Keep the PC, fullscreen/kiosk,
// tracking session and other MFD instances entirely independent.
export function mapViewport(ui,root,box,info,resetInput) {
  const doc=root.ownerDocument;
  const modal=ui.node("dialog","mr-overlay mc-panel");
  const spacer=ui.node("div");
  spacer.setAttribute("aria-hidden","true");
  modal.setAttribute("aria-label","Navegador galáctico");
  const toggle=ui.button("Ampliar mapa",()=>modal.parentNode ? close() : open());
  const panel=ui.button("Detalles",()=>details(info.hidden));
  panel.hidden=true;
  function details(visible) {
    info.hidden=!visible;
    panel.setAttribute("aria-expanded",String(visible));
    if (visible) info.scrollTop=0;
  }
  function open() {
    resetInput();
    // Keep the underlying mission panel at the same scroll position.
    spacer.style.height=box.getBoundingClientRect().height+"px";
    box.before(spacer);
    doc.body.append(modal);
    modal.append(box);
    panel.hidden=false;
    toggle.textContent="Salir del mapa";
    details(doc.defaultView.innerWidth>=1000 && doc.defaultView.innerHeight>=520);
    try {
      if (modal.showModal) modal.showModal();
      else modal.setAttribute("open","");
    } catch {
      close();
      throw Error("No se pudo ampliar el mapa. Continúa en la vista integrada.");
    }
    toggle.focus({preventScroll:true});
  }
  function close(restoreFocus=true) {
    if (!modal.parentNode) return;
    resetInput();
    if (modal.open) modal.close?.();
    modal.removeAttribute("open");
    spacer.replaceWith(box);
    modal.remove();
    toggle.textContent="Ampliar mapa";
    details(true);
    panel.hidden=true;
    if (restoreFocus) toggle.focus({preventScroll:true});
  }
  function cancel(e) {
    if (!modal.parentNode) return;
    e.preventDefault();
    close();
  }
  ui.listen(modal,"cancel",cancel);
  ui.listen(modal,"close",()=>{ if (!modal.open) close(); });
  return {toggle,panel,close,collapse() {
    if (modal.parentNode && (doc.defaultView.innerWidth<1000 || doc.defaultView.innerHeight<520)) details(false);
  }};
}

const distance=new Intl.NumberFormat("es-CL",{maximumFractionDigits:3});
export function nextLeg(scene) {
  const first=scene.stops[0];
  const source=scene.demo ? "DEMO" : first?.historical ? "Histórico "+first.historical : "UEX";
  if (!first) return [scene.system+" // "+(scene.demo?"DEMO":"Mapa"),"Sin ruta activa"];
  const leg=Number.isFinite(first.leg) && first.leg>=0 ?
    first.leg===0 ? "Misma órbita" : distance.format(first.leg)+" Gm orbitales" : "Sin distancia";
  return ["Siguiente · "+first.place.name,source+" · "+leg];
}
