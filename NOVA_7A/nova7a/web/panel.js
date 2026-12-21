'use strict';
const byId=id=>document.getElementById(id);
const write=(id,x)=>{byId(id).textContent=x??'—'};
const fmt=(x,u='')=>Number.isFinite(x)? x.toLocaleString('es-CL',{maximumFractionDigits:1})+u:'—';
const words={FRONT_END:'Menú principal',LOADING:'Cargando',IN_GAME:'En partida',ON_FOOT:'A pie',EVA:'EVA',SEATED:'En asiento',FLIGHT:'Vuelo',MINING:'Minería',SALVAGE:'Salvage',SCANNING:'Escaneo',DEPLOYED:'Abajo',RETRACTED:'Arriba',RETRACTING:'Subiendo',DEPLOYING:'Bajando',QUANTUM_NAVIGATION:'Quantum',UNSPECIFIED:'—'};
const translate=x=>words[x]??x?.replaceAll('_',' ')??'—';
const statuses={
  CONNECTING:['Conectando','Buscando el juego en el PC. El servicio puede tardar unos segundos.'],
  AUTH:['Clave rechazada','Reinicia CONECTAR e ingresa la frase actual de Game Telemetry. Los reintentos se detuvieron.'],
  DENIED:['Permiso denegado','Revisa Local Services Access y Game Telemetry en el juego.'],
  SCHEMA:['SDK incompatible','La versión del juego no coincide con el esquema esperado. Revisa el SDK antes de continuar.'],
  OFFLINE:['Sin conexión','Abre Star Citizen y activa Game Telemetry. NOVA volverá a intentar la conexión.'],
  STALE:['Flujo detenido','La secuencia dejó de avanzar. Se limpiaron los instrumentos y se está recuperando la conexión.'],
  LIMIT:['En espera','El juego está limitando las solicitudes. NOVA reintentará con una pausa.'],
  CLOSED:['Panel desconectado','Vuelve a abrir el enlace privado desde la consola de NOVA.'],
  LIVE:['Conectado','El juego entrega datos. Los guiones indican información que no está disponible en este momento.']
};
const levels={h2:'Hidrógeno',qt:'Quantum',health:'Integridad',shields:'Escudos'};
const stats={fps:'FPS del PC',server:'FPS del servidor',ping:'Latencia',loss:'Pérdida de paquetes'};
for(const [id,name] of Object.entries({...levels,...stats})){
  const box=document.createElement('div'),bar=Object.hasOwn(levels,id);
  box.className=bar?'level':'stat';
  box.append(name);
  const val=document.createElement('b');val.id=id;box.append(val);
  if(bar){const p=document.createElement('progress');p.max=100;p.value=0;p.id='bar'+id;p.setAttribute('aria-label',name);box.append(p)}
  byId(bar?'levels':'stats').append(box);
}
const samples=[],ctx=byId('graph').getContext('2d');
function graph(hz){
  if(hz==null)samples.length=0;else samples.push(hz);
  if(samples.length>100)samples.shift();
  ctx.clearRect(0,0,640,110);ctx.lineWidth=1;ctx.strokeStyle='#283b49';
  for(let y=8;y<110;y+=24){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(640,y);ctx.stroke()}
  ctx.beginPath();ctx.strokeStyle='#56e3d0';ctx.lineWidth=3;
  const max=Math.max(25,...samples);
  samples.forEach((v,i)=>ctx.lineTo(640-(samples.length-1-i)*6.4,104-v*96/max));ctx.stroke();
}
let prev='';
function display(s){
 const d=s.data, demo=s.source==='DEMO', live=s.status==='LIVE';
 const [status,note]=statuses[s.status]||statuses.CLOSED;
 write('source',demo?'DEMO':s.source==='SC'?'JUEGO':'LOCAL');
 byId('source').classList.toggle('real',s.source==='SC');
 write('endpoint',demo?'SIMULADOR LOCAL':s.source==='SC'?'127.0.0.1 · 2942':'NOVA / LOCAL');
 write('status',live&&demo?'Simulando':status);
 byId('status').classList.toggle('ok',live);
 byId('note').classList.toggle('warn',demo||!live);
 write('note',live&&demo?'Datos ficticios de una Reclaimer. La demo alterna entre vuelo y Salvage cada 12 segundos.':note);
 for(const k of ['total','attempts'])write(k,s[k]);
 write('seq',d.seq);write('hz',fmt(s.hz));write('age',s.age==null?'—':'Hace '+s.age+' ms');graph(s.hz);
 write('ship',d.ship|| (live?'Sin nave activa':'Sin datos de nave'));
 write('mode',[d.game,d.motion,d.mode,d.menu?'Pausa':null].filter(Boolean).map(translate).join('  /  ').toUpperCase()||'—');
 write('speed',fmt(d.speed,' m/s'));write('gear',translate(d.gear));write('lights',d.lights==null?'—':d.lights?'Encendidas':'Apagadas');
 for(const k in levels){write(k,fmt(d[k],' %'));byId('bar'+k).value=d[k]??0}
 for(const k in stats)write(k,fmt(d[k],k==='loss'?' %':k==='ping'?' ms':''));
 write('actions',s.count==null?'Catálogo sin datos':s.count+(demo?' acciones simuladas':' acciones declaradas'));
 const code=JSON.stringify([s.config,s.count,s.matches]);
 if(prev===code)return;prev=code;
 write('profiles',!live?'Sin lecturas activas.':s.config==='absent'?'Modo independiente. Para comparar botones, coloca NOVA_7A junto a la carpeta config de NOVA.':s.config==='unknown'?'No se pudo reconocer el formato de perfiles. Tu configuración sigue intacta.':s.count==null?'El catálogo es opcional. La telemetría sigue activa.':'Posibles equivalencias por perfil. No se ejecutan acciones.');
 for(const profile of s.matches||[]){
  const item=document.createElement('details'),title=document.createElement('summary');
  title.textContent=profile.name+' · '+profile.hits.length+' coincidencias';
  item.append(title,profile.hits.join(' · ')||'Sin coincidencias');byId('profiles').append(item);
 }
}
const session=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
const clearPanel=()=>display({data:{},status:'CLOSED'});
if(!session)clearPanel();
else{
 const ws=new WebSocket('ws://'+location.host+'/live');
 let last=Date.now();
 ws.onopen=()=>ws.send(session);
 ws.onmessage=evt=>{last=Date.now();display(JSON.parse(evt.data))};
 const check=setInterval(()=>{if(Date.now()-last>5000){clearPanel();ws.close()}},1000);
 ws.onclose=()=>{clearInterval(check);clearPanel()};
}
