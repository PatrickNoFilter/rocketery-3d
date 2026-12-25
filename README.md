# Rocketery 3D

Base-building game from Patrisius's guide (2026-12-23): mine, build, launch
and land. No combat. HTML/CSS/JS + Three.js r128 (bundled, offline, $0).

## Status: v0.5.3 — RAM quick wins

v0.5.3 (his pick 2026-12-25, from the RAM audit): save no longer
embeds building geometry (mesh stripped on save/export, old bloated
saves migrated on load — ~1 MB save back to ~1-2 KB); label
textures halved to 128x32; save() debounced to one write per 2 s
(immediate on placement/launch/hide); flight cloud/smoke sprites
only in the scene during flight; placement ghost disposed on
cancel/place. No gameplay or visual changes.

## v0.5.2 — one human, one truck, one robot

v0.5.2 (his word 2026-12-23): mining units capped at one each —
1 human miner, 1 truck, 1 robot miner. Existing saves with more
keep them; no new ones can be added. The single robot redeploys
free to another deposit. Buffs to compensate: human carry 3->4,
truck carry 5->8, robot drill 3.5 s -> 2.5 s per unit. Moon mining
is robot-only (rover + ice drill); no human operator needed there.

## v0.5.1 — performance pass

v0.5.1 (his report 2026-12-23: BGM lagging/unpleasant, game too
heavy on the A33): measured 338 draw calls on a rich save, MSAA on,
pixel ratio 1.5. Fixes: antialias off (MSAA is the priciest fill
cost on Mali), adaptive pixel ratio (steps 1.5 -> 1.25 -> 1.0 if
fps stays under 30), Moon scene hidden while on Earth (zero draw
cost), crew arm lookup cached, minimap at 2 Hz. BGM: playback
latency hint (bigger audio buffer, no crackle on frame hitches),
shared pad filter instead of a biquad per note, longer scheduler
lookahead. Headless software-GL fps improved earth 8->14, moon
14->21 (relative only; A33 verdict owed).

## v0.5.0 — Moon landing + lunar base

v0.5.0 (guide Step 7; numbered 0.5.0 because 0.4.x shipped UI/BGM
iterations): mission selector in Program > Launch (Orbit / Tanker /
Moon ship). Tanker flights fill the orbital fuel depot (2 flights);
the Moon ship (needs depot 2/2 + Engine Mk2, extra stack cost)
refuels in orbit, then the player lands the lander on the Moon in
1.62 m/s² gravity (hold thrust + tilt, touchdown limits). Moon map:
regolith plain, craters, Earth in black sky, ice/titanium/regolith
deposits; lunar rover hauls 4/trip to the lander. Lunar base built
from Moon resources in Program > Moon: habitat (20 regolith +
10 titanium), solar array (10+6), ice drill (8 titanium + 8 regolith,
+1 ice/6 s), landing pad (15 regolith). Earth/Moon view toggle
after landing. Objectives now 28. Autopilot-verified headless
(`tests/moon-test.js`): Moon-ship orbit 100 km/6.86 km/s, touchdown
vy -4.1, rover haul, all four base buildings, no errors.

## v0.4.5 — background music

v0.4.5 (his word 2026-12-23: "Also add bgm"): procedural WebAudio
background music in `www/bgm.js` — no audio files, no copyrighted
music, offline. Calm space-industrial loop at 72 BPM: Am9–Fmaj7–
Cmaj9–G6 pads, sub bass, sparse echoing bell arpeggio, pattern/voicing
variation per loop; a gentle pulse joins during flight. Starts only
after the first tap (autoplay policy), 🔊/🔇 HUD toggle under the
minimap with the mute choice persisted in settings, pauses when the
app is hidden and resumes on return.

## v0.4.4 — placement clears trees/rocks

v0.4.4 (his word 2026-12-23: "Make the building placement can destroy
the rock or tree so it can be placed anywhere except the existing
buildings"): trees/rocks/bushes no longer block building placement —
placing on them clears them (fall/shrink + dust puff), the footprint
tiles become building-blocked for pathing and cleared tiles elsewhere
are walkable. Only existing buildings, deposits, the stockpile pad
and out-of-bounds still block (red preview). Preview hint shows
"clears 🌲🪨 ×N". Cleared decor persists in the save
(`state.cleared` tile keys; older saves migrate to none cleared);
Reset save restores all decor. Units standing on a new footprint are
nudged to the nearest free tile and re-routed.

## v0.4.3 — naming keyboard stays open

v0.4.3 (his word 2026-12-23: "I cant name the company and rocket, the
keyboard keeps auto hide"): root cause — `renderProgram()` replaced the
whole Program panel `innerHTML` on every fuel batch (8 s), research/
engine completion and Program action, destroying the focused name
input, so Android hid the keyboard mid-typing. Now the panel never
re-renders while a name input is focused (render deferred to blur,
progress bars still update in place), unsaved name drafts survive
re-renders, Enter moves company → rocket → save, and the manifest
uses `adjustResize` so the keyboard shrinks the WebView instead of
covering the panel. The two name inputs are the only text inputs in
the game.

## v0.4.2 — stock-exchange ticker HUD

v0.4.2 (his word 2026-12-23: "Natural gas number can be seen, can u
make it like on stock exchange view. Also seems the number stuck at
12"): top resource chips overflowed his phone — nat. gas, methane and
LOX amounts were off-screen, and the fuel objective hid its 10/10
target (one batch = +3 methane, so 4 batches), making mission 12/22
look stuck. Now a dark stock-exchange ticker strip: title left, all
six resources + methane + LOX on a tape that auto-scrolls only when it
cannot fit (pause on touch/hover), ▲/▼ change flashes on
delivery/spending. Mission pill shows live amounts + where to tap for
the fuel objective and opens Program on tap.

## v0.4.1 — base camp stockpile

v0.4.1 (his word 2026-12-23: "Make the base camp into stockpile, the
stock can seen increasing"): the base camp pad is now a visible
stockpile — one pile per resource (iron/copper/chromium/nickel ore
heaps with chunks, silica crystals, nat. gas barrels) in a 3x2 grid on
the pad, log-scaled in stages (0 empty spot, 1-9 small, 10-49, 50-199,
200-999, 1000+ huge) so the first hand-mined load shows and 1317 iron
is a big heap. Deliveries pulse their pile as it grows; spending
shrinks it. Piles stay on the pad permanently (stockpile yard) even
after the HQ building becomes the unload point; tapping the pad shows
stock amounts live. Targets update only when totals change (hooked
into refreshHUD), shared geometry/materials. First in-app bundle
update for the v0.4.0 shell: release carries www zip + manifest + APK.
Verified headless: tests/v041-test.js (fresh empty, delivery growth,
tap panel, his stock levels stages/scales, spending shrink, 0 errors;
screenshots dist/v0.4.1-stockpile-low.png / -high.png). APK
v0.4.1/vc401, INTERNET only, same cert. No APK sent to him — GitHub
release only, his app self-updates.

## v0.4.0 — in-app HTML/assets self-update

v0.4.0 (his word 2026-12-23: "Can we make update inside the app, the
html, assets update inside the app?"): the Android shell now serves
the game from a fixed origin https://rocketery.local/ (request
interception), from filesDir/www-current when a downloaded bundle
exists, else the bundled assets/www — so localStorage (the save)
stays stable across bundle swaps. One-time migration: first v0.4.0
launch loads the bundled page once from the old file:// origin, JS
hands every localStorage entry to the shell bridge, and the
rocketery.local page restores them before the game reads its save
(never overwriting an existing save). Update flow: release carries
Rocketery3D-www-vX.Y.Z.zip + update-manifest.json (version, zip URL,
sha256, size; built by build-www.py); banner/Update tab offers
"Update inside app" when the bridge is present — native code
downloads the manifest + zip with progress, verifies SHA-256,
unzips to www-next (zip-slip guarded), validates version.json,
swaps www-current->www-prev / www-next->www-current, reloads. The
new bundle must ping the bridge within 20 s or the shell rolls back
to www-prev/bundled. Any failure keeps the old bundle and offers
the APK route. Update tab shows shell vs bundle version and a
"Reset to bundled game" button when they differ. Plain browser:
APK download fallback as before. v0.4.0 itself ships as an APK
(one last install, via the v0.3.7 update banner); future game
updates need only zip+manifest in the release (APK still attached
for fresh installs). Verified headless with a mocked bridge:
tests/v040-test.js (migrated save restored iron 777, banner/manual
in-app offer, progress, apply->reload save intact, shell/bundle
lines, browser APK fallback, offline error, 0 console errors).
Native download/swap/rollback is compile-verified only — on-device
flow is his test. APK v0.4.0/vc400, INTERNET only, same cert.

## v0.3.7 — placement label icon fix

v0.3.7 (his word 2026-12-23, from his v0.3.6 phone screenshot): the
placement bar showed the building icon's raw SVG markup as literal
text ("<svg viewBox=...> Engine workshop — tap Place to build")
because placeMsg was set via textContent; now innerHTML like every
other icon injection (toast/cards/panels/chips audited — all already
innerHTML). The selected-unit chip also overlapped the Place/Cancel
bar; while placing, the chip lifts above it. No gameplay/save
changes. Verified headless: `tests/v037-test.js` (Engine workshop
placement with a unit picked, no literal "<svg" in rendered text,
chip clear of Place/Cancel, Place works). APK v0.3.7/vc307,
INTERNET only. Releases go to GitHub only — he asked not to be sent
the APK anymore; his app self-updates.

## v0.3.6 — Program Close at top

v0.3.6 (his word 2026-12-23, from his v0.3.5 phone screenshot): the
Program panel's Close button moved from bottom-right to a sticky header
row at the panel top (title left, ✕ Close right, always visible while
scrolling; bottom Close removed). Menu panel already had Close at top.
Also fixed the unit bar (4 miners + 3 trucks) overlapping the
current-mission pill: the bar's height is capped below the pill and
wraps into columns. No gameplay/save changes. Verified headless:
`tests/v036-test.js` (seeded 4 miners + 3 trucks, no overlap, Close
pinned at top, closes panel). APK v0.3.6/vc306, INTERNET only.
Releases go to GitHub only — he asked not to be sent the APK anymore;
his app self-updates.

## v0.3.5 — pick one unit, assign its mine

v0.3.5 (his word 2026-12-23): tap a miner or truck in the world (or its
button in the unit bar, bottom-left) to pick it — green ring + chip show
the unit and its assignment. With a unit picked, tapping a deposit
assigns THAT unit to gather that mine, so different units work different
mines at the same time; assignments persist in the save and resume on
load. Tap ground with a unit picked: it moves there and idles
(assignment cleared); tap base camp: it goes home. Nobody picked: old
behaviour (deposit tap sends all gatherers, ground tap moves lead
miner). New hires/trucks start idle until assigned. Reset save (☰ Menu
footer) verified back to the true start: empty pad, 0 resources, one
idle miner. Verified headless: `tests/v035-test.js` (miner→iron +
truck→copper concurrently, persistence, reset). APK v0.3.5/vc305,
INTERNET only.

## v0.3.4 — Menu tabs in a column, Program at top

v0.3.4 (his word 2026-12-23): ☰ Menu sub-tabs (🎯 Mission / 🏗️ Buildings /
🔄 Update) now run down a vertical column on the left of the panel, with
the tab content beside them flowing in rows (building cards wrap in rows;
content scrolls, tab column stays). 🚀 Program button moved from
bottom-right to top-right under the header (minimap shifted below it);
the Program panel opens anchored from the top. Menu footer keeps Program +
Reset save as secondary entries. No gameplay/save changes. Verified
headless at 915×412 + desktop: `tests/v034-test.js`. APK v0.3.4/vc304,
INTERNET only.

## v0.3.3 — HQ building after Mining depot

v0.3.3 (his word 2026-12-23): buildable **HQ building** (10 iron, 2×2,
unique) in ☰ Menu > Buildings, locked until the Mining depot is built
("🔒 Build Mining depot first"); mission order is now gather iron →
Mining depot → HQ → truck → … Once built, the HQ is the main resource
drop-off (base camp pad serves until then). Start unchanged: empty pad,
one idle miner, tap a deposit to gather to base camp. Verified headless:
`tests/v033-test.js`. APK v0.3.3/vc303, INTERNET only. First release his
installed v0.3.2 should self-detect via the update check.

## v0.3.2 — buildings in Menu only, GitHub self-update

v0.3.2 (his word 2026-12-23): bottom building row removed (buildings live
in ☰ Menu > Buildings; Reset save + Program moved to the Menu footer).
New public repo **PatrickNoFilter/rocketery-3d**; the app checks
`releases/latest` at startup (silent unless newer and not dismissed) and
manually via ☰ Menu > 🔄 Update, then hands the APK download to the
browser. APK now requests **INTERNET only** (update check; game itself
offline) — no longer zero-permission. Verified headless:
`tests/v032-test.js` (mocked GitHub: newer → banner + Update now, same →
up to date, offline → error state, bottom row gone, 3 tabs render, no
console errors). APK v0.3.2/vc302.

v0.3.1: base camp starts as an empty pad (no prebuilt building), one human
miner stands idle until directed — tap ground to walk to that point (flag
marker), tap a deposit to mine by hand (loop until redirected), tap base
camp to come home and unload. Save envelope v2 unchanged; a saved mining
order still resumes on load, fresh saves idle.

Play: open `dist/Rocketery3D-v0.3.5.html` (single file, works offline) or
serve `www/`. Source: `www/index.html`, `www/assets.js` (~700 lines),
`www/game.js` (~700 lines), `www/program.js` (~560 lines),
`www/launch.js` (~560 lines). Tests: `tests/launch-test.js`,
`tests/landing-test.js` (headless autopilot missions). Rebuild dist with `python3 build-dist.py`
(old dist versions are kept).

- 24×24 tile map, angled fixed-direction camera; drag pan, pinch/wheel zoom,
  tap select (Pointer Events + `touch-action:none`, no page scroll/zoom theft)
- 6 resources (iron, copper, chromium, nickel, silica, natural gas), two
  deposits each; build-from-zero gathering (v0.2.1/v0.2.2): one human miner
  gathers by hand first (carry 3), mining depot (6 iron) unlocks trucks
  (8 iron, carry 5, max 3), more hand miners (8 iron, max 4) and robot
  miners (12 iron + 6 chromium + 4 silica, needs an engineer, +1/3.5 s
  drilling in place); BFS pathfinding around buildings/trees/deposits
- HUD: resources on top, minimap corner, ☰ Menu (Mission / Buildings /
  Update sub-tabs), current-mission pill, red Program panel for team /
  research / engines / fuel / mining fleet / stacking / rollout / launch
- 6 buildings (mining depot 6, lab 6, workshop 8, fuel plant 6, assembly 12,
  launch pad 10 iron), green/red placement preview, tap-to-position + Place
- Save: sync-ready envelope in localStorage (version/revision/savedAt/
  deviceId/state, legacy saves migrate; old saves keep their truck);
  Reset save in Menu footer. APK save is separate from browser save.
- Anti-softlock: fresh start is true zero, but the near iron deposit is
  bottomless and hand-mining always works, so the next building is always
  earnable; scenery never blocks a deposit's neighbour tiles (all 12
  deposits verified reachable by BFS)

Verified 2026-12-23 in headless Chromium (software WebGL): no page errors,
hand-mining → depot → truck → robot progression, team/research/engine/
fuel flow, and autopilot stack → rollout → fuel → launch → orbit plus
booster touchdown (see Roadmap). Phone GPU fps/touch is his A33 test of
the v0.3.0 APK, not proven here — verdict owed.

## Asset library (`www/assets.js`, gallery: `dist/Rocketery3D-AssetGallery.html`)

Built at his word 2026-12-23 ("Lets build the assets first"), before v0.2.
37 procedural low-poly assets, no downloads/binary files: environment
(pine, leaf tree, rock, bush), 6 distinct deposits, HQ + 6 buildings
(incl. mining depot), miner human, mining truck, robot miner, rocket
crawler, booster/ship/tank/engine, scientist/engineer, Moon set
(habitat, solar, lander, ice/titanium/regolith), props, plus canvas
textures (grass/concrete/metal/moon) and inline SVG UI icons.
Shared materials/geometries; static parts merged by colour, named animated
parts (wheels, load, beacon, flames, legs, arms) stay addressable.
Gallery-measured at 34 assets: 194 meshes / 19,758 triangles (miner,
depot and robot added in v0.2.2; gallery rebuilt). Moon assets are ready
for v0.4 (Step 7).

## Research notes (2026-12-23)

- Mobile Three.js: cap pixel ratio (DPR 3 = 9× pixels; capped 1.5 here),
  shadows off, InstancedMesh for repeated scenery (trees/rocks = 3 draw
  calls), shared materials, target <100 draw calls.
- Touch: Pointer Events unify mouse/touch; `touch-action:none` on the canvas
  stops the browser stealing drags/pinches (`pointercancel`).
- Methalox physics for Step 6: CH₄/LOX Isp ≈ 330 s sea level / ~350–363 s
  vacuum, O/F mass ratio ≈ 3.6 (fuel-rich), Δv = Isp·g₀·ln(m₀/m_f),
  ṁ = F/(Isp·g₀), gravity falls with altitude g = g₀(R/(R+h))²,
  drag = ½ρv²CdA with ρ = 1.225·e^(−h/8500). Orbit needs ~7.8 km/s plus
  ~1.5–2 km/s gravity/drag/steering losses — the game will scale distances
  and time so a launch fits a phone session while keeping these equations.

## Roadmap (his pick, one milestone at a time)

1. ~~v0.2 Team & production~~ **done 2026-12-23 (v0.2.0)**: hire up to
   3 scientists (lab) / 3 engineers (workshop) at 15 iron each, crew
   walk at their buildings; Engine Mk1 research (8 copper + 6 silica,
   45 s/scientists, Isp ≈330 s) and Mk2 (8 chromium + 8 nickel, 90 s,
   Isp ≈350 s); engine build (10 iron + 4 nickel + 2 chromium, 30 s/
   engineers), test-fire on the stand with flame/smoke/procedural rumble
   (test propellant included, no fuel softlock); fuel plant batches
   2 natural gas → 3 methane + 10 LOX every 8 s (O/F ≈3.3, storage caps
   per plant); company + rocket naming. Timers are `endsAt` timestamps,
   so jobs complete while the game is closed. Program panel (red button)
   holds all actions with costs/reasons/progress.
2. ~~v0.3 Launch~~ **done 2026-12-23 (v0.3.0)**: stack in assembly
   (20 iron + 8 nickel + 4 chromium + 2 tested engines, 45 s/engineers),
   crawler rollout (BFS road), fuel load 30 methane + 100 LOX, countdown,
   player-flown gravity turn (tilt/throttle/warp controls, guidance pitch,
   thrust/gravity g(h)/drag rho(h) sim, game-scale), stage separation
   (auto at MECO), ship insertion simulated (orbit = 50 km + 6.2 km/s
   horizontal), booster landing minigame (hold thrust + tilt, touchdown
   limits vy/vx/pitch/pad distance; landed = 1 tested engine recovered,
   orbit = +25 iron sponsor bonus), mission report. Autopilot-verified
   headless: full stack→rollout→fuel→launch→orbit (100 km, 6.87 km/s)
   and booster touchdown (vy -7.7, vx -1.0, on pad).
3. ~~Moon (Step 7)~~ **done v0.5.0**: tanker refuel, Moon landing,
   ice/titanium/regolith mining, lunar base.
4. ~~APK wrap~~ **done 2026-12-23 at his word**: `dist/Rocketery3D-v0.3.0.apk`
   (206 KB, package `id.rocketery3d.game`, vc300, minSdk 26/target 34,
   landscape, WebView + bundled www, rocket icon,
   own keystore in `keystore/` — keep for update installs).
   Rebuild: `./build-apk.sh <version>` (manual aapt2 pipeline).
   Note: APK save (app localStorage) is separate from browser save.
5. **Cloud save (later, his word 2026-12-23)**: Google-account login +
   cross-device sync is required eventually, but the game comes first.
   Chosen route: **Google Drive `appDataFolder`** — hidden per-app folder,
   non-sensitive `drive.appdata` scope, works for web + Android with the
   same save, and needs no server of ours (Google is the storage).
   Play Games Saved Games was rejected for now: Android-only and needs
   Play Console game-services registration. Save format is already
   sync-ready (v0.1.2 envelope: version/revision/savedAt/deviceId/state,
   legacy saves migrate). Later work: OAuth client in his Google Cloud
   project, sign-in button, upload/download `save.json`, conflict prompt
   (never silent overwrite), offline-first with sync on start/pause.
