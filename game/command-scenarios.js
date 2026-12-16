import {FRONT_ID,front} from '../sim/overlord-front.js';
import {createCommandWorld,issueOrder,stepCommand,commandReceipt,openCommandReplay} from '../sim/command-world.js';
import {FORMATION_REPLAY_BYTES,formationScenario} from '../sim/formation-world.js';

import {bigBattle} from '../sim/big-battle.js';

import {overlord} from '../sim/coordinated-overlord.js';

function recordedScenario(text){
  if(typeof text!=='string' || text.length>FORMATION_REPLAY_BYTES ||
     new TextEncoder().encode(text).length>FORMATION_REPLAY_BYTES)throw RangeError('Recording too large');
  return JSON.parse(text)?.scenario===FRONT_ID?front:overlord;
}

export const commandScenarios={
  overlord:{...front,title:'Operation Overlord',
    briefing:'Plan with the clock stopped. Take out the relay and two defenders, then occupy the crossing. Your crews hold their lines until ordered. Try selecting Section 2 and choosing Push crossing, then start the battle.',
    // Use the recorded simulation for inspection and re-export. Never load
    // a prior deployment into a live front or upgrade its receipt in place.
    replay:text=>recordedScenario(text).replay(text),
    async openReplay(text,options){return recordedScenario(text).openReplay(text,options);},
    receipt:w=>(w.scenario===FRONT_ID?front:overlord).receipt(w)
  },
  classic:{createWorld:createCommandWorld,issueOrder,step:stepCommand,receipt:commandReceipt,openReplay:openCommandReplay},
  formation:{...formationScenario,title:'Formation command',
    briefing:'Select crews and give them a shared MOVE or DEFEND destination. Each crew receives a spaced slot and searches the terrain for a route. Disable the relay and two mobile defenders, then secure the crossing with a surviving crew.'},
  big:{...bigBattle,title:'The Big Battle',
    briefing:'Twelve Cobalt crews and twelve Ember crews are deployed. Each side has three numbered sections. Disable the shore relay and two mobile defenders, then secure the crossing with a surviving crew.'}
};
