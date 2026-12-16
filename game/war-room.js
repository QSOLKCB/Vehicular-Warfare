import {sight} from '../sim/terrain.js';
import {vehicleGun} from '../sim/combined-vehicles.js';
import {FRONT_ID,WAVES} from '../sim/overlord-front.js';
import {Clock,HZ} from '../sim/clock.js';
import {COMBINED_LIMIT,REQUIRED_DEFENDERS} from '../sim/combined-world.js';
import {commandContacts,MAX_COMMAND_REPLAY_BYTES} from '../sim/command-world.js';
import {FORMATION_REPLAY_BYTES} from '../sim/formation-world.js';
import {chartContacts,decisionReport,contactReport} from './overlord-panel.js';
import {commandScenarios} from './command-scenarios.js';
import {CombinedView} from './combined-view.js';
import {StrategicMap,crewName} from './strategic-map.js';
import {CreatorMusic} from './creator-music.js';
import {directorSubject,directorAngle,directorPose} from './battle-director.js';

const scenarioKey=new URLSearchParams(location.search).get('scenario')??'classic';
const scenario=Object.hasOwn(commandScenarios,scenarioKey)?commandScenarios[scenarioKey]:commandScenarios.classic;
const {createWorld:createCommandWorld,issueOrder,step:stepCommand,receipt:commandReceipt,openReplay:openCommandReplay}=scenario;
const replayLimit=scenario===commandScenarios.classic?MAX_COMMAND_REPLAY_BYTES:FORMATION_REPLAY_BYTES;
const el=id=>document.getElementById(id);
const canvas=el('strategy'),battle=el('battlefield'),panel=el('panel');
const clock=new Clock(),selected=new Set(),groups=new Map(),roster=new Map();
const listeners=new AbortController();
const on=(node,type,fn,opts={})=>node.addEventListener(type,fn,{...opts,signal:listeners.signal});
let world=createCommandWorld(),map=new StrategicMap(canvas,world);
let mode='briefing',screen='map',camera='overview',raf=0,lastFrame=null,view=null,music=null;
let drag=null,loading=null,contactKey,contextLost=false;
let heldFrame=null,subjectKey='',sweepStart=null,lastDirector=null;
const director=el('directorTools');
let planning=false;
const isFront=()=>world.scenario===FRONT_ID;
function resetTempo(){
  clock.reset();lastFrame=null;
  const active=isFront() && mode==='live';
  el('tempo').hidden=!active;
  el('plan').textContent=planning?(world.tick?'Resume battle':'Start battle'):'Plan orders';
  document.body.classList.toggle('planning',active && planning);
}
function togglePlan(){
  if(!isFront() || mode!=='live')return;
  planning=!planning;resetTempo();
  (screen==='map'?canvas:battle).focus({preventScroll:true});
}
const metrics={frames:[],mapMs:[],sceneMs:[],tickMs:[],orderMs:[],draws:0,lastDraw:null};
const sample=(values,n)=>{if(values.length===240)values.shift();values.push(n);};
const friendly=()=>world.actors.filter(a=>a.faction==='cobalt');
function visibleActors(){
  const contacts=commandContacts(world);
  const reports=world.tactical?.intel.cobalt.contacts;
  return world.actors.filter(a=>a.faction==='cobalt'?a.hp>0:
    contacts.includes(a.id) && (!reports || reports.some(c=>c.id===a.id && c.visible)));
}
function cameraCrew(){
  return world.actors.find(a=>selected.has(a.id) && a.hp) ?? friendly().find(a=>a.hp) ?? world.player;
}

function presentation(visible,player=cameraCrew()){
  const ids=new Set(visible.map(a=>a.id));
  // Hide tracer paths and debris when their origin or struck unit is hidden.
  // Combat always uses the full, unfiltered authority.
  const known=id=>ids.has(id) || ['terrain','boundary','water'].includes(id);
  const eyes=visible.filter(a=>a.faction==='cobalt').map(a=>vehicleGun(a).pivot);
  function observedPoint(point){
    if(!point)return false;
    return eyes.some(eye=>{
      const delta=point.map((v,i)=>v-eye[i]);
      return Math.hypot(...delta)<=100 && sight(world.field,eye,point) && !world.water.castSegment(eye,delta);
    });
  }
  const shots=world.shots.filter(s=>ids.has(s.owner) && observedPoint(s.p));
  // Tactical replays have no per-event sight receipt for past debris.
  const events=world.tactical?[]:world.events.filter(e=>world.tick-e.tick<=108 && known(e.owner??e.source) &&
    (!e.target || known(e.target)) && observedPoint(e.point));
  const {tick,seed,field,water,beacon,captured,status}=world;
  // The fixed relay site is on the briefing chart. Its hidden health and
  // mount pose are unavailable to the overview camera and beacon display.
  const relay=visible.find(a=>a.kind==='relay') ??
    {p:world.relay.p,half:world.relay.half,hp:captured?0:1};
  return {tick,seed,field,water,beacon,captured,status,relay,actors:visible,player,selection:player.kind,shots,events};
}
function releaseView(){view?.dispose();view=null;}
function cancelDrag(){
  const id=drag?.id;drag=null;
  if(id!==undefined && canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
}
function clearSession(){
  cancelAnimationFrame(raf);raf=0;clock.reset();lastFrame=null;
  cancelDrag();releaseView();music?.dispose();music=null;
}
function abortImport(){loading?.abort();loading=null;el('openReplay').value='';}
function box(){
  return drag?.button===0 && drag.moved ? [drag.x,drag.y,drag.u-drag.x,drag.v-drag.y]:null;
}
function liveMusic(visible){
  if(el('music').checked && mode==='live' && !planning){
    try{
      const w=presentation(visible);
      if(!music)music=new CreatorMusic(w);
      else music.update(w);
    }catch(error){el('music').checked=false;el('feedback').textContent=error.message;}
  }else if(music){music.dispose();music=null;}
}

function setSelected(ids,additive=false){
  if(!additive)selected.clear();
  for(const a of friendly())if(a.hp && ids.includes(a.id))selected.add(a.id);
  updateUi(visibleActors());
}
function selectOne(id,toggle){
  if(toggle && selected.has(id)){selected.delete(id);updateUi(visibleActors());}
  else setSelected([id],toggle);
}
function orderLabel(u,automatic=false){
  const head=u.queue[0],last=u.lastResult;
  if(!head && automatic && planning && !last)return 'ready';
  if(!head)return u.status+(last ? ' · '+last.reason : '');
  const metres=Number.isFinite(u.distance)?' · '+Math.round(u.distance)+' m':'';
  const route=head.route?.length>1?' · '+head.route.length+' legs':'';
  const queued=u.queue.length>1?' · '+(u.queue.length-1)+' queued':'';
  const history=last?' · last '+last.type+' '+last.status:'';
  // AI routes use a DEFEND leg internally even for an assault. The roster
  // should show the doctrine and progress, plus any explicit commander order.
  return (automatic?'':head.type+' · ')+(u.onStation?'on station':u.status)+metres+route+queued+history;
}
function initRoster(){
  const rows=[];
  roster.clear();
  for(const a of friendly()){
    const button=document.createElement('button'),name=document.createElement('b');
    const hp=document.createElement('em'),state=document.createElement('span');
    button.type='button';button.className='unit';button.dataset.unit=a.id;
    name.textContent=crewName(a)+' / '+a.kind;
    button.append(name,hp,state);rows.push(button);roster.set(a.id,{button,hp,state});
  }
  el('roster').replaceChildren(...rows);
}
function changeText(node,text){if(node.textContent!==text)node.textContent=text;}
function updateUi(visible){
  for(const a of friendly()){
    if(!a.hp)selected.delete(a.id);
    const r=roster.get(a.id);
    r.button.disabled=!a.hp;
    r.button.setAttribute('aria-pressed',String(selected.has(a.id)));
    changeText(r.hp,a.hp+' HP');
    const unit=world.units[a.id],crew=world.tactical?.crews[a.id];
    const controller=crew && !unit.queue.length && a.hp ? crew.controller : unit;
    changeText(r.state,(crew?crew.doctrine+' · ':'')+orderLabel(controller,isFront() && controller!==unit));
  }
  const enemies=visible.filter(a=>a.faction==='ember'),key=enemies.map(a=>a.id).join(',');
  if(key!==contactKey){
    contactKey=key;
    const previous=el('contact').value;
    el('contact').replaceChildren(...enemies.map(a=>new Option(a.id,a.id)));
    if(enemies.some(a=>a.id===previous))el('contact').value=previous;
  }
  if(world.tactical){
    changeText(el('decisionText'),decisionReport(world,selected));
    if(el('contactText').parentElement.open)
      changeText(el('contactText'),contactReport(chartContacts(world,visible),world.tick));
    for(const id of ['assignDoctrine','issueTask'])el(id).disabled=!selected.size || mode!=='live';
  }
  el('front').hidden=!isFront();
  if(isFront()){
    const active=friendly().filter(a=>a.hp);
    const next=WAVES.find(t=>t>world.tick);
    const phase=planning?'Clock stopped':next?'Ember push in '+Math.ceil((next-world.tick)/HZ)+'s':'Final push';
    changeText(el('phase'),phase+' · '+active.length+'/12 crews');
    for(const button of el('sections').children){
      const members=active.filter(a=>a.section===Number(button.dataset.section));
      button.disabled=!members.length;
      button.setAttribute('aria-pressed',String(members.length>0 && selected.size===members.length && members.every(a=>selected.has(a.id))));
    }
    for(const id of ['push','guard'])el(id).disabled=!selected.size || mode!=='live';
  }
  const sec=Math.ceil((COMBINED_LIMIT-world.tick)/HZ);
  changeText(el('clock'),String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0'));
  const relay=visible.some(a=>a.kind==='relay')?'online':world.captured?'disabled':'unconfirmed';
  changeText(el('objective'),'Shore relay '+relay+' · Crossing '+
    (world.captured?'secured':'open objective')+(world.tactical?' · Disable two mobile defenders':
    ' · '+world.mobileKills+'/'+REQUIRED_DEFENDERS+' mobile defenders disabled'));
}
function draw(){
  const visible=visibleActors();
  if(screen==='map'){
    const t=performance.now();map.draw(world,visible,selected,box(),el('retro').checked,isFront()?presentation(visible).shots:null,planning);
    sample(metrics.mapMs,performance.now()-t);
  }else{
    const t=performance.now();
    let subject,pose;
    if(camera==='director'){
      const crews=visible.filter(a=>a.faction==='cobalt');
      const key=crews.map(a=>a.id).join(',');
      const picker=el('directorSubject');
      if(subjectKey!==key){
        const pin=picker.value;
        picker.replaceChildren(new Option('Current selection',''),...crews.map(a=>new Option(a.id,a.id)));
        picker.value=crews.some(a=>a.id===pin)?pin:'';
        subjectKey=key;
      }
      subject=directorSubject(crews,picker.value,selected);
      const bearing=directorAngle(el('bearing').valueAsNumber,world.tick,sweepStart);
      const tilt=el('tilt').valueAsNumber,range=el('range').valueAsNumber;
      pose=directorPose(world,subject,bearing,tilt,range);
      changeText(el('bearingText'),Math.round(bearing)+'°');
      changeText(el('tiltText'),tilt+'°');changeText(el('rangeText'),range+' m');
      const reading=subject?subject.id+' · '+subject.hp+' HP':'Crossing';
      changeText(el('directorReadout'),reading+' · tick '+world.tick);
      if(world.tactical && subject)
        changeText(el('directorDecision'),decisionReport(world,new Set([subject.id])));
      lastDirector={subject:subject?.id??null,eye:pose.eye,bearing,tilt,range,tick:world.tick};
    }
    const shell=presentation(visible,subject??cameraCrew());
    view??=new CombinedView(battle,shell,{retro:el('retro').checked,fx:el('fx').checked,crewSets:world.crewSets??1});
    view.setRetro(el('retro').checked);view.fx=el('fx').checked;
    metrics.lastDraw=view.draw(shell,camera,pose);
    metrics.draws=metrics.lastDraw.draws;
    sample(metrics.sceneMs,performance.now()-t);
  }
  updateUi(visible);liveMusic(visible);
}
function showScreen(next){
  releaseView();cancelDrag();
  screen=next;
  const observing=next==='observation';
  canvas.hidden=observing;battle.hidden=!observing;
  el('theatreMap').hidden=!observing;el('mapTools').hidden=observing;el('camera').hidden=!observing;
  el('camera').value=camera;el('tab').textContent=observing?'Return to map':'Observe in 3D';
  director.hidden=!observing || camera!=='director';
}
function dialog(next,text){
  clearSession();mode=next;resetTempo();
  const names={briefing:scenario.title??'The War Room',paused:'Command paused',debrief:world.status==='victory'?'Crossing secured':'Operation ended',
    verified:'Replay verified'};
  el('panelTitle').textContent=names[next];if(text)el('panelText').textContent=text;
  el('primary').textContent=next==='paused'?'Resume command':next==='briefing'?'Deploy crews':'New mission';
  el('inspectFrame').hidden=next==='briefing' || contextLost;
  if(isFront() && next==='briefing')el('primary').textContent='Plan deployment';
  el('restart').hidden=next!=='paused';el('save').hidden=next==='briefing';
  if(!panel.open)panel.showModal();
}
// Hold the accepted world while inspecting a paused, verified or terminal tick.
function inspectHeld(){
  if(!['paused','verified','debrief'].includes(mode) || contextLost)return;
  if(loading){
    abortImport();
    el('report').textContent='Replay verification cancelled.';
  }
  heldFrame={mode,screen,camera,text:el('panelText').textContent};
  panel.close();mode='inspection';camera='director';
  document.body.classList.add('inspecting');
  showScreen('observation');
  el('camera').hidden=true;el('expand').hidden=true;el('pause').hidden=true;
  el('directorSweep').disabled=true;
  el('tab').textContent='Return to '+({paused:'pause',verified:'replay',debrief:'debrief'})[heldFrame.mode];
  el('tab').focus();
  drawHeld();
}
function closeHeld(){
  if(!heldFrame)return;
  const previous=heldFrame;
  heldFrame=null;document.body.classList.remove('inspecting');
  el('expand').hidden=false;el('pause').hidden=false;el('directorSweep').disabled=false;
  camera=previous.camera;showScreen(contextLost?'map':previous.screen);
  dialog(previous.mode,previous.text);
}
function drawHeld(){
  if(!heldFrame || raf)return;
  raf=requestAnimationFrame(()=>{
    raf=0;
    try{draw();}
    catch(error){closeHeld();el('report').textContent=error.message;}
  });
}
function pause(reason='Your crews are standing by.'){
  if(heldFrame)closeHeld();
  else if(mode==='live')dialog('paused',reason);
}
function frame(now){
  raf=0;
  if(mode!=='live')return;
  if(lastFrame!==null)sample(metrics.frames,now-lastFrame);lastFrame=now;
  try{
    if(!planning)clock.frame(isFront()?now*(Number(el('rate').value)||1):now,()=>{
      if(world.status!=='active')return;
      const start=performance.now();stepCommand(world);sample(metrics.tickMs,performance.now()-start);
    });
    draw();
    if(world.status!=='active'){
      dialog('debrief',world.reason+' · '+world.score+' points · '+world.tick+' accepted ticks.');return;
    }
    raf=requestAnimationFrame(frame);
  }catch(error){
    showScreen('map');pause('Display interrupted. '+error.message);
  }
}
function start(fresh){
  clearSession();abortImport();
  if(fresh){
    el('directorSubject').value='';el('directorSweep').checked=false;sweepStart=null;
    el('bearing').value='40';el('tilt').value='19';el('range').value='18';lastDirector=null;
    const oldSeed=world.seed;
    world=createCommandWorld();
    if(world.seed!==oldSeed)map=new StrategicMap(canvas,world);
    selected.clear();groups.clear();contactKey=undefined;camera='overview';
    planning=isFront();
    el('rate').value='1';
    map.cx=-6;map.cz=0;map.zoom=isFront()?1.12:2.2;showScreen('map');
    for(const n of ['frames','mapMs','sceneMs','tickMs','orderMs'])metrics[n].length=0;
    metrics.lastDraw=null;metrics.draws=0;
    el('feedback').textContent=isFront()?'Select a section, then give orders. Space starts or stops the clock.':'Select a crew to issue orders.';
  }
  panel.close();el('report').textContent='';mode='live';resetTempo();
  (screen==='map'?canvas:battle).focus({preventScroll:true});
  frame(performance.now());
}
function toggleView(next,follow=false){
  if(mode!=='live')return;
  if(next==='observation' && contextLost){
    el('feedback').textContent='3D display is restoring. The command map is available.';return;
  }
  if(follow)camera='chase';
  showScreen(next);(next==='map'?canvas:battle).focus({preventScroll:true});
}
function give(order,append){
  if(mode!=='live')return;
  const t=performance.now();
  try{
    const accepted=issueOrder(world,{tick:world.tick,units:[...selected],append,...order});
    const instruction=accepted.doctrine??accepted.task??accepted.type;
    el('feedback').textContent=instruction+(append?' queued for ':' issued to ')+accepted.units.map(id=>crewName(world.actors.find(a=>a.id===id))).join(', ')+'.';
  }catch(error){el('feedback').textContent='Order rejected. '+error.message;}
  sample(metrics.orderMs,performance.now()-t);updateUi(visibleActors());
}
function group(n,store){
  if(mode!=='live')return;
  if(store)groups.set(n,[...selected]);
  else setSelected(groups.get(n)??[]);
  el('feedback').textContent='Group '+n+(store?' assigned':' recalled')+' · '+selected.size+' selected.';
}
function xy(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
function zoom(factor){
  map.zoomAt(canvas.clientWidth/2,canvas.clientHeight/2,factor);
}

on(canvas,'pointerdown',e=>{
  if(mode!=='live' || drag || e.button>2)return;
  const [x,y]=xy(e);
  e.preventDefault();canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,button:e.button,x,y,u:x,v:y,shift:e.shiftKey,moved:false};
});
on(canvas,'pointermove',e=>{
  if(!drag || drag.id!==e.pointerId)return;
  const [u,v]=xy(e);
  if(drag.button===1)map.pan(u-drag.u,v-drag.v);
  drag.moved ||= Math.hypot(u-drag.x,v-drag.y)>4;
  drag.u=u;drag.v=v;
});
on(canvas,'pointerup',e=>{
  if(!drag || drag.id!==e.pointerId)return;
  const d=drag,[u,v]=xy(e);cancelDrag();
  if(mode!=='live')return;
  const visible=visibleActors();
  if(d.button===2){
    const target=map.hit(visible.filter(a=>a.faction==='ember'),u,v);
    const [x,z]=map.transform().world(u,v);
    give(target?{type:'ATTACK',target:target.id}:{type:'MOVE',x,z},d.shift);
  }else if(d.button===0){
    const own=visible.filter(a=>a.faction==='cobalt');
    if(Math.hypot(d.x-u,d.y-v)>4){
      const tr=map.transform(),ids=own.filter(a=>{
        const [x,y]=tr.screen(a.p[0],a.p[2]);
        return x>=Math.min(d.x,u) && x<=Math.max(d.x,u) && y>=Math.min(d.y,v) && y<=Math.max(d.y,v);
      }).map(a=>a.id);
      setSelected(ids,d.shift);
    }else{
      const actor=map.hit(own,u,v);
      if(actor)selectOne(actor.id,d.shift);
      else if(!d.shift)setSelected([]);
    }
  }
});
on(canvas,'contextmenu',e=>e.preventDefault());
on(canvas,'pointercancel',()=>pause('Pointer cancelled. Resume to continue.'));
on(canvas,'lostpointercapture',e=>{if(drag?.id===e.pointerId)cancelDrag();});
on(canvas,'wheel',e=>{
  if(mode!=='live')return;
  e.preventDefault();
  const [u,v]=xy(e);map.zoomAt(u,v,Math.exp(-Math.sign(e.deltaY)*.15));
},{passive:false});
on(el('more'),'click',()=>zoom(1.25));on(el('less'),'click',()=>zoom(.8));
on(el('fit'),'click',()=>{map.cx=0;map.cz=0;map.zoom=1;});
on(el('roster'),'click',e=>{
  const b=e.target.closest('.unit');
  if(mode==='live' && b)selectOne(b.dataset.unit,e.shiftKey || Boolean(el('multiSelect')?.checked));
});
on(el('roster'),'keydown',e=>{
  if(e.shiftKey && ['Space','Enter'].includes(e.code) && mode==='live'){
    const b=e.target.closest('.unit');
    if(b){e.preventDefault();selectOne(b.dataset.unit,true);}
  }
});
on(el('all'),'click',()=>setSelected(friendly().filter(a=>a.hp).map(a=>a.id)));
on(el('type'),'change',()=>{
  const type=el('type').value;
  const coords=['MOVE','DEFEND'].includes(type);
  el('coords').hidden=!coords;el('east').disabled=!coords;el('south').disabled=!coords;
  el('contactLabel').hidden=type!=='ATTACK';
});
on(el('orderForm'),'submit',e=>{
  e.preventDefault();const type=el('type').value,order={type};
  if(type==='MOVE' || type==='DEFEND'){order.x=el('east').valueAsNumber;order.z=el('south').valueAsNumber;}
  if(type==='ATTACK')order.target=el('contact').value;
  give(order,el('append').checked);
});
on(el('assignDoctrine'),'click',()=>give({type:'DOCTRINE',doctrine:el('doctrine').value},false));
on(el('taskForm'),'submit',e=>{
  e.preventDefault();
  give({type:'TASK',task:el('task').value,x:el('taskEast').valueAsNumber,z:el('taskSouth').valueAsNumber},false);
});
on(el('expand'),'click',()=>{
  const expanded=document.body.classList.toggle('expanded');
  el('expand').setAttribute('aria-pressed',String(expanded));
  el('expand').textContent=expanded?'Show roster':'Expand chart';
});
on(el('tab'),'click',()=>heldFrame?closeHeld():toggleView(screen==='map'?'observation':'map'));
on(el('inspectFrame'),'click',inspectHeld);
on(el('directorSubject'),'change',drawHeld);
for(const id of ['bearing','tilt','range'])on(el(id),'input',drawHeld);
on(el('directorSweep'),'change',()=>{
  if(el('directorSweep').checked)sweepStart=world.tick;
  else{
    el('bearing').value=Math.round(directorAngle(el('bearing').valueAsNumber,world.tick,sweepStart));
    sweepStart=null;
  }
});
on(window,'resize',drawHeld);
on(el('camera'),'change',()=>{camera=el('camera').value;director.hidden=camera!=='director';battle.focus();});
on(el('plan'),'click',togglePlan);
on(el('rate'),'change',resetTempo);
on(el('sections'),'click',e=>{
  if(mode!=='live'||!isFront())return;
  const n=Number(e.target.dataset.section);
  if(!n)return;
  setSelected(friendly().filter(a=>a.section===n).map(a=>a.id));
  const first=roster.get([...selected][0])?.button;
  if(first)el('roster').scrollTop=first.offsetTop-el('roster').offsetTop;
  el('feedback').textContent='Section '+n+' · '+selected.size+' crews selected.';
});
function quickDoctrine(doctrine){
  if(!isFront()||mode!=='live')return;
  el('doctrine').value=doctrine;
  give({type:'DOCTRINE',doctrine},false);
  if([...selected].some(id=>world.units[id].queue.length))
    el('feedback').textContent+=' Existing orders run first.';
}
for(const [id,doctrine] of [['push','ASSAULT'],['guard','DEFEND']]){
  on(el(id),'click',event=>{
    quickDoctrine(doctrine);
    if(event.detail)(screen==='map'?canvas:battle).focus({preventScroll:true});
  });
}
on(el('primary'),'click',()=>start(mode!=='paused'));
on(el('restart'),'click',()=>start(true));
on(el('pause'),'click',()=>pause());
on(el('music'),'change',()=>liveMusic(visibleActors()));
on(panel,'cancel',e=>{e.preventDefault();if(mode==='paused')start(false);});
if(el('storeGroup'))on(el('storeGroup'),'click',()=>group(el('groupNumber').value,true));
if(el('recallGroup'))on(el('recallGroup'),'click',()=>group(el('groupNumber').value,false));
on(window,'keydown',e=>{
  if(e.altKey || e.metaKey)return;
  if(e.code==='Escape' || e.code==='KeyP' && !e.target.closest('input,select,textarea')){
    if(e.repeat)return;
    if(heldFrame){e.preventDefault();closeHeld();}
    else if(mode==='live'){e.preventDefault();pause();}
    else if(mode==='paused'){e.preventDefault();start(false);}
    return;
  }
  if(mode!=='live' || e.target.closest('input,select,textarea'))return;
  if(isFront() && e.code==='Space' && !e.ctrlKey && !e.target.closest('button,a,summary')){
    e.preventDefault();if(!e.repeat)togglePlan();return;
  }
  const n=/^Digit([1-9])$/.exec(e.code);
  if(n){e.preventDefault();if(!e.repeat)group(n[1],e.ctrlKey);return;}
  if(e.ctrlKey)return;
  if(screen==='map' && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)){
    e.preventDefault();map.pan(({ArrowLeft:35,ArrowRight:-35})[e.code]??0,({ArrowUp:35,ArrowDown:-35})[e.code]??0);return;
  }
  if(e.repeat)return;
  if(e.code==='Tab' && !e.shiftKey && (e.target===canvas || e.target===battle)){
    e.preventDefault();toggleView(screen==='map'?'observation':'map');
    // The view switch takes focus so the next Tab reaches normal controls.
    el('tab').focus({preventScroll:true});
  }
  if(e.code==='KeyF')toggleView('observation',true);
  if(e.code==='KeyC'){
    const cameras=['overview','chase','sight','director'];
    camera=cameras[(cameras.indexOf(camera)+1)%cameras.length];toggleView('observation');
  }
  if(e.code==='KeyM')el('retro').checked=!el('retro').checked;
  if(e.code==='KeyG')el('fx').checked=!el('fx').checked;
});
on(window,'blur',()=>pause('Window lost focus.'));
on(document,'visibilitychange',()=>{if(document.hidden)pause('Tab hidden.');});
on(battle,'webglcontextlost',e=>{
  e.preventDefault();contextLost=true;el('inspectFrame').hidden=true;
  showScreen('map');pause('3D context lost. Resume on the command map.');
});
on(battle,'webglcontextrestored',()=>{
  contextLost=false;
  el('inspectFrame').hidden=!['paused','debrief','verified'].includes(mode);
});
on(window,'pagehide',e=>{
  abortImport();pause('Left the command station.');clearSession();
  if(!e.persisted)listeners.abort();
});

on(el('save'),'click',()=>{
  const blob=new Blob([JSON.stringify(commandReceipt(world),null,2)+'\n'],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='war-room-'+world.tick+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
});
on(el('openReplay'),'change',async()=>{
  const file=el('openReplay').files[0];if(!file)return;
  abortImport();const controller=loading=new AbortController();
  try{
    if(file.size>replayLimit)throw RangeError('Command replay exceeds file limit');
    const recovered=await openCommandReplay(await file.text(),{signal:controller.signal,
      onProgress:n=>el('report').textContent='Verifying tick '+n+'…'});
    controller.signal.throwIfAborted();
    planning=false;world=recovered;map=new StrategicMap(canvas,world);if(isFront())map.zoom=1.12;selected.clear();groups.clear();contactKey=undefined;
    showScreen('map');draw();dialog('verified',world.status+' · '+world.tick+' reproduced ticks · '+world.score+' points.');
    const r=commandReceipt(world);el('report').textContent='Verified state '+r.stateHash+' · events '+r.eventHash;
  }catch(error){
    if(!controller.signal.aborted){
      const help=error.message==='Tactical replay diverged'?' Try the browser version used to record this battle.':'';
      el('report').textContent='Replay rejected. '+error.message+help;
    }
  }finally{if(loading===controller)loading=null;}
});

export function inspect(){
  const tr=map.transform(),r=canvas.getBoundingClientRect();
  const visible=visibleActors().map(a=>{
    const [u,v]=tr.screen(a.p[0],a.p[2]);
    return {id:a.id,x:a.p[0],z:a.p[2],u:u+r.left,v:v+r.top,...(!world.tactical||a.faction==='cobalt'?{hp:a.hp}:{})};
  });
  return structuredClone({mode,planning,tick:world.tick,status:world.status,selected:[...selected],visible,
    ...(world.tactical?{contacts:chartContacts(world,visibleActors()),
      assignments:Object.fromEntries(friendly().map(a=>[a.id,world.tactical.crews[a.id].task])),
      decisions:Object.fromEntries(friendly().map(a=>[a.id,world.tactical.crews[a.id].decision])),
      launches:world.events.filter(e=>e.type==='launch' && e.owner.startsWith('cobalt-'))}:{}),
    camera,screen,director:screen==='observation' && camera==='director'?lastDirector:null,units:world.units,metrics:{...metrics,buffers:view?.r.meshes.size??0,rafActive:Boolean(raf),
      dragging:Boolean(drag),audioActive:Boolean(music)},receipt:commandReceipt(world),zoom:map.zoom,cx:map.cx,cz:map.cz});
}
if(scenario.briefing)el('panelText').textContent=scenario.briefing;
el('tactics').hidden=!world.tactical;
el('directorInspector').hidden=!world.tactical;
document.body.classList.toggle('overlord',Boolean(world.tactical));
document.body.classList.toggle('big-battle',world.crewSets===3);
if(world.tactical)document.querySelector('h1').textContent='Operation Overlord';
if(isFront())map.zoom=1.12;
initRoster();draw();dialog('briefing');
