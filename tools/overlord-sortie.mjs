// All commands enter through the packaged War Room controls.
import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sampleObserver} from './war-room-sortie.mjs';

export async function check({evaluate,send,sleep,screenshot,output}) {
  const board=await evaluate('location.href');
  const inspect=()=>evaluate("import('./game/war-room.js').then(m=>m.inspect())");
  async function until(read,test,label,ms=30000){
    const end=Date.now()+ms;
    let last;
    do{
      last=await read();
      if(test(last))return last;
      await sleep(40);
    }while(Date.now()<end);
    throw Error(label+' timed out at '+JSON.stringify([last?.tick,last?.mode,last?.status,last?.receipt?.orders]));
  }
  const wait=(test,label,ms)=>until(inspect,test,label,ms);
  async function click(selector){
    const [x,y]=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});
      e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    for(const type of ['mousePressed','mouseReleased'])
      await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
  }
  const field=(id,v)=>evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});
    e.value=${JSON.stringify(String(v))};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  async function open(selector){
    await click(selector);
    await until(()=>evaluate("location.pathname.endsWith('war-room.html') && document.readyState==='complete'"),Boolean,'station');
    return wait(s=>s.mode==='briefing','briefing');
  }
  const initial=await open('#overlord');
  assert.equal(initial.receipt.scenario,'breakwater-overlord-v2');
  await screenshot('01-overlord-briefing');
  await click('#primary');
  const planning=await wait(s=>s.planning && s.mode==='live','deployment planning');
  assert.equal(planning.tick,0);
  await click('[data-section="2"]');await click('#push');
  const ready=await inspect();
  assert.equal(ready.selected.length,4);
  assert.equal(ready.receipt.orders[0].doctrine,'ASSAULT');
  assert.equal(ready.receipt.orders[0].tick,0);
  const advance='cobalt-helicopter-2',start=ready.visible.find(a=>a.id===advance);
  const detected=ready.contacts.find(c=>c.current);
  assert.ok(detected?.source.startsWith('cobalt-') && detected.tick===0);
  await screenshot('00-overlord-planning');
  await field('rate',.25);await click('#plan');
  await wait(s=>s.tick>60,'quarter speed');
  await click('#plan');
  const held=await inspect();
  assert.ok(held.planning);
  await sleep(180);
  assert.equal((await inspect()).tick,held.tick);
  await field('rate',1);
  await click('#plan');
  const engaged=await wait(s=>s.launches.length && s.visible.some(a=>a.id===advance &&
    Math.hypot(a.x-start.x,a.z-start.z)>1),'moving section under fire');
  assert.ok(engaged.tick>=360 && engaged.tick<1800);
  const roster=await evaluate("document.querySelector('[data-unit=cobalt-helicopter-2]').textContent");
  assert.match(roster,/ASSAULT/);assert.doesNotMatch(roster,/ASSAULT · DEFEND/);
  await click('[data-unit="'+advance+'"]');
  await screenshot('02-overlord-map');
  await click('#tab');await field('camera','director');
  await wait(s=>s.director?.subject===advance,'director on advancing crew');
  await click('#directorInspector summary');
  const decisionText=await evaluate("document.querySelector('#directorDecision').textContent");
  assert.match(decisionText,/Tick \d+/);
  await screenshot('03-overlord-director');
  await click('#tab');
  const end=await wait(s=>s.mode==='debrief','operation outcome',300000);
  assert.equal(end.status,'victory');
  await screenshot('04-overlord-outcome');
  const dir=await mkdtemp(join(output,'download-'));
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir},null);
  await click('#save');
  const files=await until(()=>readdir(dir),files=>files.some(f=>f.endsWith('.json')),'save');
  const file=join(dir,files.find(f=>f.endsWith('.json')));
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),end.receipt);
  const {root}=await send('DOM.getDocument');
  const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'#openReplay'});
  await send('DOM.setFileInputFiles',{nodeId,files:[file]});
  const verified=await wait(s=>s.mode==='verified','reopen',60000);
  assert.deepEqual(verified.receipt,end.receipt);
  await click('#inspectFrame');await wait(s=>s.mode==='inspection','inspect replay');
  assert.deepEqual((await inspect()).receipt,end.receipt);
  await click('#tab');await click('#primary');
  // Exercise linked tasks separately so the default opening above only needs
  // a single commander decision. Both tasks enter through the paused chart.
  const cover='cobalt-tank',leader='cobalt-helicopter';
  const unit=id=>click('[data-unit="'+id+'"]');
  await unit(cover);await click('#multiSelect');await unit('cobalt-mech');
  await field('doctrine','SUPPORT');await click('#assignDoctrine');
  await click('#multiSelect');
  async function task(id,name,x,z){
    await unit(id);await field('task',name);await field('taskEast',x);await field('taskSouth',z);
    await click('#issueTask');
  }
  await task(cover,'COVER',-18,37);await task(leader,'ADVANCE',-30,3);
  const staged=await inspect();
  assert.equal(staged.tick,0);assert.equal(staged.assignments[leader].cover,cover);
  assert.ok(staged.receipt.orders.some(o=>o.type==='DOCTRINE' && o.units.length===2));
  await click('#plan');
  const linked=await wait(s=>s.launches.some(e=>e.owner===cover && e.tick>=s.assignments[leader].releaseTick),
    'covering launch after release');
  assert.ok(linked.visible.some(a=>a.id===leader && a.z<35));
  const lifecycle=[];
  for(const reason of ['pause','blur','pointercancel','contextloss']){
    if((await inspect()).planning)await click('#plan');
    if(reason==='pause'){
      await click('aside > details summary');await click('#music');
      await wait(s=>s.metrics.audioActive,'mission audio');await click('#pause');
    }
    if(reason==='blur')await evaluate("window.dispatchEvent(new Event('blur'))");
    if(reason==='pointercancel'){
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x:320,y:300,button:'left',clickCount:1});
      await wait(s=>s.metrics.dragging,'captured pointer');
      await evaluate("document.querySelector('#strategy').dispatchEvent(new PointerEvent('pointercancel'))");
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:320,y:300,button:'left',clickCount:1});
    }
    if(reason==='contextloss'){
      await click('#tab');await wait(s=>s.metrics.buffers>0,'live scene');
      await evaluate("window.testLoss=document.querySelector('#battlefield').getContext('webgl').getExtension('WEBGL_lose_context');testLoss.loseContext()");
    }
    const paused=await wait(s=>s.mode==='paused',reason);
    assert.equal(paused.metrics.buffers,0);assert.equal(paused.metrics.rafActive,false);
    assert.equal(paused.metrics.audioActive,false);assert.equal(paused.metrics.dragging,false);
    await sleep(100);assert.equal((await inspect()).tick,paused.tick);
    lifecycle.push({reason,tick:paused.tick,buffers:paused.metrics.buffers});
    if(reason==='contextloss')await evaluate('testLoss.restoreContext()');
    await click('#restart');
    const fresh=await inspect();
    assert.equal(fresh.receipt.orders.length,0);assert.equal(fresh.selected.length,0);
  }
  const profiles=[];
  for(const link of ['#bigBattle','#overlord']){
    await send('Page.navigate',{url:board});
    await until(()=>evaluate("document.readyState==='complete' && !!document.querySelector('#bigBattle')"),Boolean,'board');
    const brief=await open(link);
    await click('#primary');if(link==='#overlord')await click('#plan');
    const map=await wait(s=>s.tick>=45,'map frames');
    await click('#tab');await wait(s=>s.metrics.buffers>0,'observer');
    const observer=await evaluate('('+sampleObserver+')()',16000);
    assert.ok(observer.rows.length>=8);
    profiles.push({scenario:brief.receipt.scenario,mapMs:map.metrics.mapMs,mapIntervals:map.metrics.frames,
      observer,heap:await send('Runtime.getHeapUsage')});
  }
  return {recording:end.receipt,reopened:verified.receipt,detected,movement:[start,engaged.visible.find(a=>a.id===advance)],
    engagement:{tick:engaged.tick,launches:engaged.launches,advance:linked.assignments[leader],cover:linked.assignments[cover]},decisionText,lifecycle,profiles};
}
