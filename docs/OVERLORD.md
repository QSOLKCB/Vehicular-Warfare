# Operation Overlord

Open **Operation Overlord · Tactical Intelligence** on the mission board. You have two minutes of battle time to disable the shore relay and two mobile defenders and occupy the crossing with a surviving crew after the relay falls.

## First command

1. Choose **Plan deployment**. The clock stays at 02:00 while you inspect the coast and give orders.
2. Select **2 · Support**, then **Push crossing**. The arrows show the intended direction. Each crew computes its route once the clock starts. Cutters head up the channel.
3. Choose **Start battle**. Use **Plan orders** as often as you like to stop the clock and redirect crews. **Space** toggles planning when the map or 3D view has focus. **P** or **Escape** opens the separate pause and replay menu.
4. Select ¼×, ½× or 1× to control the pace. Watch your crews’ hull bars and keep **3 · Reserve** available to relieve damaged crews. **Defend here** assigns the current position as the new station. Explicit orders already in the queue run first.

The three sections start in separate positions on each side. The front line can see the relay at deployment. The support and reserve sections start farther from the crossing. All 24 vehicles are on the board from the first tick. Ember switches surviving crews in its second and third sections to ASSAULT at 18 and 45 seconds. The wave clock describes the schedule and reveals no hidden positions.

Crews start on DEFEND. Tanks have 240 hull points, other vehicles 200 and the relay 320. Opening readiness is staggered by class and faction. Each accepted launch has at least three seconds of recovery. Sight, physical travel, contact and damage still use the existing 120 Hz simulation. Time spent planning costs no mission time. Holding all three sections back can cost the mission even if several crews survive.

## Command and observation

Select crews on the map or roster. **Assign** changes their autonomous doctrine. Use MANUAL to stop automatic engagements when a crew has no order. An explicit order takes precedence, including queued waypoints. For a section task, select ADVANCE, COVER, FLANK or REGROUP, enter a chart position and choose **Issue task**. This replaces the selected crews’ explicit queues. A nearby active COVER task can hold an ADVANCE group until the supporting crew arrives or the bounded wait expires. The route can still fail on the physical board.

The roster shows doctrine, hull status and the executing controller. **Faction contacts** lists the reporting crew, observation age and observed coordinates. A filled enemy symbol requires a sampled contact and current physical visibility. A dashed ring stays at the reported position after sight is lost. The strategic and 3D displays omit unseen live pieces. The tactical observer omits historical debris because an old impact has no contemporaneous observer receipt.

Open **Decision inspector** with a crew selected. The tick, target, score and observation source come from the crew's most recent accepted decision. **Subject decision** follows the camera subject in Battle Director, including during paused or verified-frame inspection. Camera controls, display preferences and selection never enter the command stream.

From pause or debrief choose **Save replay**. Reopen it on this mission's briefing using **Open replay**. The version 3 receipt for `breakwater-overlord-v2` reconstructs the board and faction decisions from the seed and accepted commands. Verification checks the state and combat-event digests in the recording runtime. The same briefing dispatches earlier `breakwater-overlord-v1` receipts to their original rules. A new mission always uses v2. If a digest differs, use the runtime that made the recording. Playback across browser versions can differ. Clock speed, planning time and camera changes are display choices.

[Contact rules](OVERLORD_INTEL.md) · [Doctrine and replay contract](OVERLORD_AUTHORITY.md) · [Section tasks](OVERLORD_GROUPS.md)
