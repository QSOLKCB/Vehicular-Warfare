# Operation Overlord · Command tempo

[Offline game ZIP](Vehicular-Warfare.zip) · [Commander guide](../../docs/OVERLORD.md)

The package was built from `a70ae825fcbc0fdb372756ca283d89a78dbf44e5`. Its SHA-256 is `e4328a05e9ea446178ce6d0b3965c921aef93b5b552e7148cc71a3d9cebf6e28`. The evidence commit adds files outside the packaging list.

Extract the ZIP. In the extracted Vehicular-Warfare folder, run `python3 -m http.server 8080 --bind 127.0.0.1`. Open [the Overlord briefing](http://127.0.0.1:8080/war-room.html?scenario=overlord). Choose **Plan deployment → 2 · Support → Push crossing → Start battle**. Press **Space** on the chart to stop the clock while giving further orders.

![Orders for Section 2 at the opening tick](00-overlord-planning.png)

## Balance check

The comparison uses the default seed 2505. Time is simulated at 120 ticks per second. Counts exclude the shore relay.

| Run | Time | Cobalt remaining | Ember remaining | Result |
| --- | ---: | ---: | ---: | --- |
| Original Overlord, no orders | 6.48 s | 11 | 10 | Automatic victory |
| Original Overlord, all on DEFEND | 30 s | 4 | 4 | Still active |
| New Overlord, no orders | 15 s | 12 | 12 | Still active |
| New Overlord, no orders | 30 s | 9 | 12 | Still active |
| New Overlord, no orders | 120 s | 5 | 7 | Time expired |
| New Overlord, Section 2 on ASSAULT at tick zero | 31.92 s | 9 | 10 | Crossing secured |

The simulation tests also wait 30 seconds before committing Section 2 and complete that run. The older scenario remains available to the receipt reader. No changes were made to the pinned engine or to the individual vehicle solvers.

## Reproduction

From the source checkout, with Chromium available and the extracted game selected as the runtime directory, run the following checks.

```sh
python3 tools/identity.py --check
node --test test/*.test.js
bun test --timeout 180000 test/overlord-front.test.js
CHROMIUM=chromium CHROMIUM_BACKEND=software RIDGEFIRE_WEB_ROOT=/path/to/Vehicular-Warfare \
  node tools/browser.mjs /tmp/overlord-front overlord
```

The numerical suite passed all 165 tests under Node. The four new tests also passed in Bun. The browser check uses the actual menu, order controls and replay file input. It checks the stopped opening, quarter-speed start, planning during play, actual motion, observer, mission outcome, replay, linked tasks, restart and interruption handling.

![Battle Director following a crew during the advance](03-overlord-director.png)

The [browser observations](verification.json) include the source manifest, accepted movement, linked tasks and the two matching receipts. Open the [saved battle](recording.json) through the Overlord briefing in the recording runtime. The crossing was secured at tick 3830.

## Limits

Verification used Chromium 141 with software WebGL. Human balance, native GPU performance and touch play remain unverified. The two archived Chrome 158 Overlord recordings did not match their original hashes under Chromium 141. In that browser, running both archived order streams on the original checkout and the revised v1 reader produced identical state and event pairs for each stream. Both same-runtime v1 recordings verified through the revised briefing. The importer still rejects any divergent recording.
