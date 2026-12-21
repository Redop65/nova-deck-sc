'use strict';
const $=id=>document.getElementById(id), none='—';
const num=(x,unit='')=>Number.isFinite(x)?x.toLocaleString('es-CL',{maximumFractionDigits:1})+unit:none;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={FRONT_END:'Menú',LOADING:'Cargando',IN_GAME:'En partida',SEATED:'En asiento',ON_FOOT:'A pie',EVA:'EVA',FLIGHT:'Vuelo',INACTIVE:'Inactivo',MINING:'Minería',TURRET:'Torreta',COMBAT:'Combate',SALVAGE:'Salvage',SCANNING:'Escaneo',QUANTUM_NAVIGATION:'Quantum',NAVIGATION:'NAV',SCM:'SCM',RETRACTED:'Arriba',DEPLOYING:'Bajando',RETRACTING:'Subiendo',DEPLOYED:'Abajo',UNSPECIFIED:none,UNKNOWN:none,OPENED:'Abiertas',CLOSED:'Cerradas',LOCKED:'Bloqueadas',UNLOCKED:'Sin bloqueo',TRAVELING:'En tránsito',ALIGNING:'Alineando',IDLE:'En espera',OFF:'Apagado',COOLDOWN:'Enfriando',PILOT:'Piloto',GUNNER:'Artillero',CREW:'Tripulación'};
const word=x=>labels[x]??esc(x||none);
const yn=(b,on='Sí',off='No')=>b==null?none:b?on:off;
const metric=(label,val,u='')=>`<div class="entry"><span>${label}</span><b>${typeof val==='string'?val:num(val)}${u&&Number.isFinite(val)?'<small>'+u+'</small>':''}</b></div>`;
const pair=(label,value,cl='')=>`<div class="row"><span>${label}</span><b class="${cl}">${value}</b></div>`;
const grid=(arr,cls='')=>`<div class="grid ${cls}">${arr.map(p=>metric(...p)).join('')}</div>`;
const bar=(label,n,cl='')=>`<div class="level ${cl}"><span>${label}</span><b>${num(n,' %')}</b><progress aria-label="${label}" max="100" value="${n??0}"></progress></div>`;
const path=(value,size=24)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" aria-hidden="true"><path d="${value}"/></svg>`;
const icons=['M12 2 9 9 2 13v2l8-1v4l-3 3 5-1 5 1-3-3v-4l8 1v-2l-7-4Z','M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z M12 6v11M7 10h10','M3 5h18M3 12h18M3 19h18M7 3v4M16 10v4M11 17v4','M3 10 21 3l-7 18-3-8Z M11 13 21 3','M2 12h5l3-8 4 16 3-8h5','M3 20V4M3 20h18M6 14l4-5 4 3 6-7'];
const names=['Vuelo','Nave','Ingeniería','Navegación','Piloto','Diagnóstico'];
function empty(i,title,help){return `<div class="empty">${path(icons[i],54)}<b>${title}</b><p>${help}</p></div>`}
function sideReading(x,title,value,unit){
 const valid=Number.isFinite(value) && (unit==='m'?value>=0 && value<=1e7:Math.abs(value)<=1e9);
 const kilo=valid && Math.abs(value)>=10000;
 const text=valid?num(kilo?value/1000:value):none;
 const fit=text.length>6?' textLength="72" lengthAdjust="spacingAndGlyphs"':'';
 return `<g transform="translate(${x} 120)"><text y="-49">${title}</text>
 <path d="M-34 -29H34M-34 27H34" class="line"/><text class="accent" y="6"${fit}>${text}</text>
 <text y="49">${valid?(kilo?'k':'')+unit:''}</text></g>`;
}
function dial(d){
 const h=d.heading,ticks=Array.from({length:72},(_,i)=>`<path d="M0 -110V${i%6?-105:-99}" transform="rotate(${i*5})" class="${i%6?'ticks':'hi'}"/>`).join('');
 const dirs=['N','E','S','O'].map((l,i)=>`<text transform="rotate(${i*90}) translate(0 -89) rotate(${(h??0)-i*90})" y="4">${l}</text>`).join('');
 return `<svg class="dial" viewBox="0 0 460 240" role="img" aria-label="Velocidad y rumbo">
 <g transform="translate(230 120)"><circle r="113" class="line"/><circle r="75" class="thin"/>
 <g transform="rotate(${-(h??0)})">${ticks}${h==null?'':dirs}</g>
 <path d="M-6 -119H6L0 -107Z" fill="#55e7ca"/><path d="M-87 0H-72M87 0H72" class="hi" stroke-width="2"/>
 <text y="-36">VELOCIDAD</text><text y="8" class="read" lengthAdjust="spacingAndGlyphs" textLength="${num(d.speed).length>5?134:Math.max(20,num(d.speed).length*22)}">${num(d.speed)}</text><text y="31">m/s</text>
 <text y="57" class="accent">${num(h,'°')}</text></g>
 ${sideReading(47,'RADAR',d.radar,'m')}${sideReading(413,'VERTICAL',d.vs,'m/s')}</svg>`
}
function flight(d){
 return dial(d)+grid([['Altitud',d.alt,'m'],['Fuerza',d.g,'G'],['Pico',d.gmax,'G'],['Tren',word(d.gear)],['VTOL',yn(d.vtol==null?null:d.vtol==='DEPLOYED','Activo',d.vtol==='RETRACTED'?'Inactivo':'Transición')],['Luces',yn(d.lights,'On','Off')]])+bar('Reserva de boost',d.boost);
}
function shield(d){
 const faces=d.faces||[],count=faces.length;
 const arcs=count===4?[[0,86],[180,86],[270,86],[90,86]]:count===2?[[0,176],[180,176]]:count===1?[[0,356]]:[];
 const coords=[[230,16],[230,237],[52,124],[408,124]];
 const corners=arcs.map(([a,span],i)=>{
 const n=faces[i],color=n==null?'#405766':n<25?'#ffac75':'#55e7ca';
 const [x,y]=coords[i],pct=Math.max(0,Math.min(1,(n??0)/100));
 return `<g transform="rotate(${a-90-span/2} 230 121)" fill="none" stroke-width="7"><circle cx="230" cy="121" r="92" stroke="#273e4d" pathLength="360" stroke-dasharray="${span} 360"/>
 <circle cx="230" cy="121" r="92" stroke="${color}" pathLength="360" stroke-dasharray="${span*pct} 360"/></g><text x="${x}" y="${y}" class="accent">${num(n,' %')}</text>`
 }).join('');
 return `<svg class="dial" viewBox="0 0 460 244" role="img" aria-label="Escudos por cara, proa arriba">
 <circle cx="230" cy="121" r="76" class="thin"/><circle cx="230" cy="121" r="55" class="thin"/>
 <path d="M98 121H362M230 29V213M164 55 296 187M164 187 296 55" class="thin" stroke-dasharray="3 5"/>
 <g transform="translate(230 121)">${[1,-1].map(k=>`<g transform="scale(${k} 1)"><path class="shape" d="M0-70 8-49 13-16 29 4 33-7 39-3 42 20 60 42 60 48 34 42 31 57 20 57 17 40 12 39 10 51 0 48Z"/>
 <path d="M0-66 4-36 5 0 13 27 10 44M14-12 17 8 37 31 52 40M22 53 24 25 29 32 29 53M12 15 8-6 2-23" fill="none" stroke="#74afc5"/>
 <path d="M20 60h10M2 52h7" stroke="#55e7ca" stroke-width="3"/></g>`).join('')}</g>${corners}
 ${count===4?'<text x="52" y="100">BABOR</text><text x="408" y="100">ESTRIBOR</text>':'<text x="51" y="118">PROA ↑</text>'}
 </svg>`
}
function ship(d){
 return shield(d)+`<div class="grid two">${bar('Integridad',d.health)+bar('Escudos',d.shields,'blue')+bar('Hidrógeno',d.h2)+bar('Quantum',d.qt,'blue')}</div>`+grid([['Puertas',word(d.doors)],['Seguro',word(d.locks)],['Modo',word(d.master)]]);
}
const systems={powerplants:'Reactores',engines:'Motores',weapons:'Armas',coolers:'Refrigeración',life_support:'Soporte vital',gravity_generators:'Gravedad',sensors:'Sensores',shield_generators:'Gen. escudos',shield_emitters:'Emisores'};
const alarm={pwr:'Energía',wpn:'Armas',thr:'Propulsión',shld:'Escudos',cool:'Refrigeración',qdrv:'Quantum',radr:'Radar',prox:'Proximidad',hit:'Impacto',misl:'Misil'};
const severity=v=>v?.startsWith('MAJOR')?'danger':v?.startsWith('MINOR')?'caution':v==='NOMINAL'?'ok':'muted';
function engineering(d){
 return '<div class="eyebrow">Alimentación de sistemas</div><div class="rows">'+Object.entries(systems).map(([k,n])=>pair(n,yn(d.power?.[k],'ON','OFF'),d.power?.[k]?'ok':'muted')).join('')+'</div><div class="eyebrow">Indicadores de la nave</div><div class="lamps">'+Object.entries(alarm).map(([k,n])=>{
 const v=d.alerts?.[k],c=severity(v);return `<div title="${n}" class="lamp ${c}">${k.toUpperCase()}<small>${c==='ok'?'OK':c==='danger'?'GRAVE':c==='caution'?'AVISO':v==='OFF'?'OFF':none}</small></div>`
 }).join('')+'</div>';
}
function clock(secs){
 if(!Number.isFinite(secs)||secs<0)return none;
 const n=Math.ceil(secs);
 return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
}
function navigation(d){
 const p=d.progress,loc=(d.place||[]).map(esc).join('  ›  ')||'Ubicación sin informar';
 return `<div class="titleline"><div class="eyebrow">Destino Quantum</div><div class="tag">${word(d.drive)}</div></div>
 <div class="destination">${esc(d.destination||'Sin destino visible')}</div>
 <div class="subtitle">${loc}</div>
 <svg class="path" viewBox="0 0 440 65" aria-hidden="true"><path class="line" stroke-dasharray="4 5" d="M19 32H420"/>
 <circle cx="18" cy="32" r="10" class="line"/><circle cx="420" cy="32" r="13" class="hi"/><circle cx="420" cy="32" r="6" class="line"/>
 ${p==null?'':`<path d="M18 32h${p*4.02}" class="hi" stroke-width="3"/><path d="M-8 -8 10 0-8 8-4 0Z" transform="translate(${18+p*4.02} 32)" fill="#55e7ca"/>`}</svg>
 ${grid([['Tiempo restante',clock(d.eta)],['Distancia restante',d.distance==null?null:Math.round(d.distance/1000),'km']],'two')}
 ${bar('Avance desde la primera lectura',p)}${bar('Carga del motor',d.spool,'blue')}${bar('Calibración',d.calibration,'blue')}
 ${pair('Combustible Quantum',num(d.qt,' %'))}`
}
function pilot(d){
 return `<div class="hero"><div><div class="eyebrow">Frecuencia cardíaca</div><strong>${num(d.pulse)}</strong><small>lpm</small></div><span class="tag">${word(d.motion)}</span></div>
 <div class="grid two">${bar('Salud',d.vitals?.health)+bar('Oxígeno',d.vitals?.oxygen,'blue')+bar('Nutrición',d.vitals?.hunger)+bar('Hidratación',d.vitals?.thirst,'blue')}</div>
 ${grid([['Temperatura',d.temp,'°C'],['Presión',d.pressure,'atm'],['Gravedad',d.gravity,'G'],['Exterior',d.ambient,'°C'],['Aire respirable',yn(d.air)],['CrimeStat',d.crime]])}
 ${pair('Ubicación',esc(d.place?.at(-1)||none))}${pair('Jurisdicción',esc(d.law||none))}${pair('Armisticio',yn(d.safe))}`
}
const samples=[];
function diag(d,s){
 const ceiling=Math.max(30,...samples);
 const points=samples.map((n,i)=>[500-(samples.length-1-i)*5,74-70*n/ceiling].join(',')).join(' ');
 return `<div class="hero"><div><div class="eyebrow">Frecuencia gRPC</div><strong>${num(s.hz)}</strong><small>Hz</small></div><span class="tag">${num(s.age,' ms')}</span></div>
 <svg class="chart" viewBox="0 0 500 80" preserveAspectRatio="none"><path d="M0 20H500M0 40H500M0 60H500" class="line"/><polyline points="${points}" class="hi" stroke-width="2"/></svg>
 ${grid([['FPS del PC',d.fps],['FPS servidor',d.server],['Latencia',d.ping,'ms'],['Hilo principal',d.cpu,'ms'],['GPU',d.gpu,'ms'],['Renderizado',d.render,'ms'],['Pérdida',d.loss,'%'],['VRAM usada',d.vram,'MB'],['Presupuesto',d.budget,'MB']])}
 ${pair('Muestras recibidas',num(s.total))}${pair('Acciones declaradas',num(s.count))}
 ${d.fps==null?'<p class="subtitle">Para ver el rendimiento, activa Game Telemetry Debug Info.</p>':''}`
}

const pages=[flight,ship,engineering,navigation,pilot,diag];
const stateMap={CONNECTING:'Conectando',STARTING:'Iniciando',STALE:'Sin actualización',LIMIT:'En espera',AUTH:'Clave rechazada',SCHEMA:'SDK incompatible',OFFLINE:'Buscando el juego',CLOSED:'Panel desconectado'};
const notes={STALE:'La secuencia se detuvo. NOVA limpiará los datos y volverá a conectarse.',AUTH:'La frase cambió o es incorrecta. Cierra la consola y vuelve a ejecutar CONECTAR.bat con la frase de telemetría.',SCHEMA:'El juego informó un esquema incompatible. Revisa la versión de la fase 7A.',OFFLINE:'Abre Star Citizen y comprueba Game Telemetry en el menú de opciones. NOVA seguirá intentando.',CLOSED:'Abre el enlace privado de la consola de 7B. Si ya la cerraste, vuelve a iniciar el módulo.'};
stateMap.DENIED='Permiso denegado';
notes.DENIED='Revisa Local Services Access y Game Telemetry en el juego.';
let packet={data:{},status:'STARTING'},selected=[0,1],focus=0,dual=innerWidth>780,deckOpen=false;
const paneList=[0,1].map((v,i)=>{
 const pane=document.createElement('article');
 pane.innerHTML=`<button class="phead"><span>MFD 0${i+1}</span><strong></strong><span></span></button><div class="body"></div>`;
 pane.firstChild.onclick=()=>{focus=i;paint()};
 $('panes').append(pane);
 return pane;
});
const nav=names.map((n,i)=>{
 const button=document.createElement('button');
 button.innerHTML=path(icons[i])+n;
 button.title='Mostrar '+n+' en el MFD seleccionado';
 button.onclick=()=>choose(i);
 document.querySelector('nav').append(button);
 return button;
});
function choose(i){
 if(dual&&selected[1-focus]===i) focus=1-focus;
 else {
  if(selected[1-focus]===i) selected[1-focus]=selected[focus];
  selected[focus]=i;
 }
 paint();
}
function paint(){
 const s=packet,d=s.data,live=s.status==='LIVE',demo=s.source==='DEMO';
 $('source').textContent=demo?'DEMO':s.source==='SC'?'JUEGO':'LOCAL';
 $('source').className='source '+(demo?'demo':'ok');
 $('connection').className=live?'ok':'caution';
 $('connection').textContent=live?(demo?'Simulando':'Conectado'):stateMap[s.status]||'En espera';
 $('notice').hidden=live||!notes[s.status];$('notice').textContent=notes[s.status]||'';
 $('sim').hidden=!demo;
 if(s.scene&&document.activeElement!==$('scene'))$('scene').value=s.scene;
 $('ship').textContent=d.ship||(live?(d.motion==='ON_FOOT'?'A pie':d.motion==='EVA'?'EVA':'Sin nave activa'):'NOVA MFD');
 $('mode').textContent=[d.game,d.role,d.master,d.mode,d.menu?'Menú abierto':null].filter(v=>v&&v!=='UNSPECIFIED').map(x=>labels[x]||x).join('   /   ').toUpperCase()||'ESPERANDO TELEMETRÍA';
 const red=Object.keys(alarm).filter(k=>['danger','caution'].includes(severity(d.alerts?.[k])));
 $('warn').hidden=!red.length;
 $('warn').textContent='Avisos de la nave   /   '+red.map(k=>alarm[k]).join('   ·   ');
 $('freq').textContent=`${num(s.hz,' Hz')}   /   ${num(s.total)} MUESTRAS`;
 $('foot').textContent=deckOpen?'DECK ORIGINAL · CONTROLES PROPIOS':demo?'DATOS SIMULADOS   /   MFD DE SOLO LECTURA':'MFD DE SOLO LECTURA   /   LOCAL';
 if(deckOpen)return;
 $('panes').classList.toggle('single',!dual);
 $('layout').textContent=dual?'Vista individual':'Vista doble';
 paneList.forEach((pane,i)=>{
  const id=selected[i];pane.hidden=i===1&&!dual;
  if(pane.hidden)return;
  pane.classList.toggle('active',focus===i);
  const head=pane.firstChild;
  head.setAttribute('aria-pressed',String(focus===i));
  head.querySelector('strong').textContent=names[id];
  head.lastChild.textContent=dual?(focus===i?'SELECCIONADO':'SELECCIONAR'):'7B';
  let view;
  if(!live)view=empty(id,stateMap[s.status]||'Sin datos','Los instrumentos aparecerán al recibir telemetría.');
  else if(!d.ship&&id<3)view=empty(id,'Sin nave activa','Siéntate al mando de la nave o selecciona Piloto para ver tus signos vitales.');
  else if(id===4&&!d.motion&&!d.vitals)view=empty(id,'Sin personaje activo','Los datos aparecerán al entrar a la partida.');
  else view=pages[id](d,s);
  if(pane.lastView!==view){pane.lastChild.innerHTML=view;pane.lastView=view}
 });
 nav.forEach((button,i)=>{
  button.classList.toggle('lit',selected[focus]===i);
  button.classList.toggle('other',dual&&selected[1-focus]===i);
  button.setAttribute('aria-pressed',String(selected[focus]===i));
 });
}
$('layout').onclick=()=>{
 if(dual&&focus===1)selected.reverse();
 dual=!dual;focus=0;paint()
};
$('full').onclick=async()=>{
 try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen()}
 catch{$('full').textContent='F11'}
};
document.addEventListener('keydown',ev=>{
 if(deckOpen||ev.altKey||ev.metaKey||ev.ctrlKey||ev.target.tagName==='SELECT')return;
 if(/^[1-6]$/.test(ev.key))choose(+ev.key-1);
 if(dual&&(ev.key==='ArrowLeft'||ev.key==='ArrowRight')){focus=ev.key==='ArrowLeft'?0:1;paint()}
});
let ws,last=0,retry=0;
function closeDeck(){
 deckOpen=false;$('deck').textContent='DECK ↗';$('deckview').hidden=true;
 $('cab').hidden=false;$('layout').hidden=false;paint()
}
$('deck').onclick=()=>{
 if(deckOpen){closeDeck();return}
 if(ws?.readyState!==1)return;
 deckOpen=true;$('deckview').hidden=false;$('cab').hidden=true;$('layout').hidden=true;
 $('deck').textContent='Volver a MFD';$('deckstatus').textContent='Buscando NOVA local…';
 $('frame').hidden=true;
 ws.send('deck');paint();
};
function handleDeck(status){
 if(!deckOpen||!status)return;
 if(status==='missing'){
  $('deckstatus').textContent='No se detectó el DECK en el puerto 8765. Inicia tu NOVA original con start-test.bat y vuelve a abrir DECK.';
  return;
 }
 $('deckstatus').innerHTML=(status==='test'?'DECK en modo de prueba. ':'DECK original. Sus botones pueden ejecutar acciones reales. ')+
    '<a href="http://127.0.0.1:8765/" target="_blank" rel="noopener noreferrer">Abrir en otra ventana</a>';
 if(!$('frame').children.length){
  const iframe=document.createElement('iframe');iframe.title='NOVA DECK original';iframe.referrerPolicy='no-referrer';
  iframe.src='http://127.0.0.1:8765/';$('frame').append(iframe)
 }
 $('frame').hidden=false;
}
$('scene').onchange=()=>{if(packet.source==='DEMO'&&ws?.readyState===1)ws.send('scene/'+$('scene').value)};
const ticket=location.hash.slice(1)||sessionStorage.getItem('nova7b');
history.replaceState(null,'',location.pathname);
function disconnect(){
 $('frame').replaceChildren();samples.length=0;packet={status:'CLOSED',data:{}};closeDeck();
}
function openLink(){
 if(!ticket){disconnect();return}
 ws=new WebSocket('ws://'+location.host+'/live');last=Date.now();
 ws.onopen=()=>ws.send(ticket);
 ws.onmessage=evt=>{
  last=Date.now();packet=JSON.parse(evt.data);retry=0;
  if(sessionStorage.getItem('nova7b')!==ticket)sessionStorage.setItem('nova7b',ticket);
  if(packet.hz==null)samples.length=0;else samples.push(packet.hz);
  if(samples.length>100)samples.shift();
  handleDeck(packet.deck);paint()
 };
 ws.onclose=evt=>{
  disconnect();
  if(evt.code===1008)sessionStorage.removeItem('nova7b');
  else if(retry++<4)setTimeout(openLink,1500);
 };
}
setInterval(()=>{if(ws?.readyState===1&&Date.now()-last>4500){disconnect();ws.close()}},1000);
paint();openLink();
