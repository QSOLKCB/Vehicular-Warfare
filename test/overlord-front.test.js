import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {overlord as v1} from '../sim/coordinated-overlord.js';
import {commandScenarios} from '../game/command-scenarios.js';
import {front,FRONT_ID,WAVES} from '../sim/overlord-front.js';
import {COMBINED_LIMIT,MAX_PULSES} from '../sim/combined-world.js';
import {HZ} from '../sim/clock.js';

const living=(w,side)=>w.actors.filter(a=>a.kind!=='relay' && a.hp && a.faction===side);
const assault=(w,section)=>front.issueOrder(w,{tick:w.tick,type:'DOCTRINE',doctrine:'ASSAULT',append:false,
  units:living(w,'cobalt').filter(a=>a.section===section).map(a=>a.id)});
function run(w,end){
  while(w.status==='active' && w.tick<end){
    front.step(w);
    assert.ok(w.shots.length<=MAX_PULSES);
  }
}

test('Overlord opens with separated sections and no barrage, then commits the existing relief crews',()=>{
  const w=front.createWorld(),roster=w.actors.slice();
  assert.equal(w.scenario,FRONT_ID);
  assert.equal(w.tactical.intel.cobalt.contacts.some(c=>c.id.endsWith('-3')),false);
  assert.equal(w.actors.length,25);
  for(const a of w.actors){
    assert.equal(w.tactical.crews[a.id].doctrine,'DEFEND');
    if(a.section>1){
      assert.equal(Math.sign(a.p[2]),a.faction==='cobalt'?1:-1);
      assert.ok(Math.abs(a.p[2])>65);
      assert.deepEqual(a.home,[a.p[0],a.p[2]]);
    }
  }
  run(w,3*HZ-1);assert.equal(w.serial,0);
  run(w,15*HZ);
  assert.ok(w.serial>0);
  assert.equal(living(w,'cobalt').length,12);
  assert.equal(living(w,'ember').length,12);
  for(const [index,tick] of WAVES.entries()){
    const id='ember-tank-'+(index+2),crew=w.tactical.crews[id];
    run(w,tick);assert.equal(crew.doctrine,'DEFEND');
    run(w,tick+1);assert.equal(crew.doctrine,'ASSAULT');
    assert.equal(w.status,'active');assert.equal(w.captured,false);
    assert.ok(w.actors.every((a,i)=>a===roster[i]));
  }
  run(w,COMBINED_LIMIT);
  assert.equal(w.reason,'command time expired');
  assert.ok(living(w,'cobalt').length>=4 && living(w,'ember').length>=4);
});

test('support section can secure the crossing with both reserves intact, then replay exactly',()=>{
  const w=front.createWorld();
  assault(w,2);
  const launches=new Map();
  while(w.status==='active' && w.tick<COMBINED_LIMIT){
    front.step(w);
    for(const e of w.events){
      if(e.tick!==w.tick || e.type!=='launch')continue;
      const prior=launches.get(e.owner);
      if(prior)assert.ok(e.tick-prior>=3*HZ);
      launches.set(e.owner,e.tick);
    }
  }
  assert.equal(w.status,'victory');
  assert.ok(w.tick>20*HZ && w.tick<COMBINED_LIMIT);
  assert.ok(!w.relay.hp && w.captured && w.mobileKills>=2);
  for(const side of ['cobalt','ember']){
    assert.equal(living(w,side).filter(a=>a.section===3).length,4);
  }
  const receipt=front.receipt(w);
  assert.deepEqual(front.receipt(front.replay(JSON.stringify(receipt))),receipt);
  assert.throws(()=>front.replay(JSON.stringify({...receipt,scenario:'breakwater-overlord-v1'})));
  assert.throws(()=>front.replay(JSON.stringify({...receipt,orders:[]})));
});

test('a later counterattack remains playable after the first wave',()=>{
  const w=front.createWorld();
  run(w,30*HZ);
  assert.equal(w.status,'active');assert.ok(living(w,'cobalt').length>=8);
  assault(w,2);
  run(w,COMBINED_LIMIT);
  assert.equal(w.status,'victory');
});

test('v1 recording still opens through the same briefing with its original identity',async()=>{
  // Chrome recordings are runtime-specific. Reissue the archived commands
  // with v1 here, then ask the new dispatcher to open this runtime's receipt.
  const original=JSON.parse(await readFile(new URL('../evidence/overlord/software-recording.json',import.meta.url),'utf8'));
  const old=v1.createWorld({seed:original.seed});
  for(let tick=0;tick<original.ticks;tick++){
    for(const order of original.orders)if(order.tick===tick)v1.issueOrder(old,order);
    v1.step(old);
  }
  const expected=v1.receipt(old),text=JSON.stringify(expected);
  assert.equal(expected.source,original.source);
  assert.deepEqual(expected.orders,original.orders);
  const sim=commandScenarios.overlord;
  const prior=await sim.openReplay(text);
  assert.deepEqual(sim.receipt(prior),expected);
  assert.equal(sim.createWorld().scenario,FRONT_ID);
  await assert.rejects(sim.openReplay(text.replace('breakwater-overlord-v1',FRONT_ID)));
});
