// Operation Overlord v2. Keep the original objective, terrain and vehicle solvers.
// All distances are board metres. Section clocks count simulation ticks only.
import {HZ} from './clock.js';
import {createVehicle} from './combined-vehicles.js';
import {beforeGroupStep,groupPlan} from './overlord-groups.js';
import {makeOverlordScenario} from './overlord.js';
import {FRONT_SOURCE} from './overlord-front-identity.js';

export const FRONT_ID='breakwater-overlord-v2';
export const WAVES=Object.freeze([18*HZ,45*HZ]);
const bays={
  helicopter:[[-44,70],[-48,104]],tank:[[-32,73],[-29,103]],
  mech:[[-15,71],[-12,101]],ship:[[38,69],[46,102]]
};
const readiness={helicopter:0,tank:115,mech:220,ship:310,relay:155};

function deploy(w){
  for(const a of w.actors){
    const crew=w.tactical.crews[a.id];
    if(a.section>1){
      const [x,depth]=bays[a.kind][a.section-2];
      const z=depth*(a.faction==='cobalt'?1:-1);
      // Recreate the entire contact state (feet, suspension or waterline).
      const fresh=createVehicle(w,a.kind,a.id,a.faction,x,z,a.yaw);
      Object.assign(a,fresh,{ammo:a.ammo,home:[x,z]});
      crew.station=[x,z];
    }
    crew.doctrine='DEFEND';
    crew.lastAmmo=a.ammo;
    a.hp=a.maxHp=a.kind==='relay'?320:a.kind==='tank'?240:200;
    a.ready=3*HZ+readiness[a.kind]+(a.faction==='ember'?60:0);
  }
}

function commandStep(w){
  beforeGroupStep(w);
  // Each wave commits only surviving mobile crews, through the ordinary AI
  // scheduler. The relief sections are real actors from the first tick.
  const wave=WAVES.indexOf(w.tick);
  if(wave>=0)for(const a of w.actors){
    if(a.hp && a.faction==='ember' && a.section===wave+2)
      w.tactical.crews[a.id].doctrine='ASSAULT';
  }
  // A full volley should not erase a section before a commander can react.
  // Apply recovery only to launches accepted on the preceding step.
  for(const a of w.actors){
    const crew=w.tactical.crews[a.id];
    if(a.ammo<crew.lastAmmo)
      a.ready=Math.max(a.ready,w.tick+3*HZ+Math.floor(readiness[a.kind]/3));
    crew.lastAmmo=a.ammo;
  }
}

export const front=makeOverlordScenario({
  id:FRONT_ID,source:FRONT_SOURCE,groupPlan,beforeGroupStep:commandStep,deploy
});
