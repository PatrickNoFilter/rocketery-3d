'use strict';
/* Rocketery 3D v0.4.2 — stock-exchange ticker HUD (all amounts readable,
   auto-scrolls when narrow, ▲/▼ change flashes); mission pill shows live
   amounts + where to tap (fuel objective looked stuck: gas/methane/LOX
   chips overflowed off-screen and the 10/10 target was hidden).
   v0.4.1 — base camp is a visible stockpile: one pile per
   resource on the pad, log-scaled stages, grows (with a pulse) as
   deliveries land; tap it for stock amounts. First in-app bundle
   update for the v0.4.0 shell.
   v0.4.0 — in-app HTML/assets self-update: the Android shell
   serves this bundle from https://rocketery.local/ and can download,
   verify (SHA-256), swap and roll back www bundles without an APK
   reinstall. Save migrated once from the old file:// origin.
   v0.3.7 — placement label icon renders (was raw SVG text), unit chip clear of Place/Cancel.
   v0.3.4: Menu tabs in a left column, Program at top.
   v0.3.3: HQ building after Mining depot.
   v0.3.2: buildings in Menu only, GitHub self-update check.
   v0.3.1: empty start, idle human, tap-to-direct, Menu (Mission/Buildings).
   24x24 tile map, angled fixed-direction camera, one mining truck loop,
   resource HUD + minimap + build tabs, green/red placement preview.
   Offline: models/icons/textures from assets.js, Three.js r128 bundled.
   Mobile rules from research: shadows OFF, pixel ratio capped at 1.5,
   InstancedMesh for trees/rocks, Pointer Events + touch-action:none. */

var A = window.RocketeryAssets;
var APP_VERSION = '0.5.3';
var UPDATE_REPO = 'PatrickNoFilter/rocketery-3d';
var GRID = 24, TILE = 2, WORLD = GRID * TILE; // 48 x 48 world units
var SAVE_KEY = 'rocketery3d-v01';        // legacy raw-state save (migrated)
var SAVE_KEY_V2 = 'rocketery3d-save-v2'; // sync-ready envelope, see below
var DEVICE_KEY = 'rocketery3d-device';

/* Android shell bridge (v0.4.0 in-app updates); null in a plain browser.
   Runs before the save is read below:
   - on the old file:// origin (first v0.4.0 launch) hand every
     localStorage entry to the shell, which reloads us on the stable
     https://rocketery.local/ origin;
   - on the new origin restore those entries if no save exists yet.
   Restore never overwrites an existing save. */
var SHELL = window.RocketeryShell || null;
(function shellBoot(){
  if (!SHELL) return;
  try {
    if (location.protocol === 'file:' &&
        SHELL.needsSaveMigration && SHELL.needsSaveMigration()){
      var data = {};
      for (var i = 0; i < localStorage.length; i++){
        var k = localStorage.key(i);
        data[k] = localStorage.getItem(k);
      }
      SHELL.submitMigratedSave(JSON.stringify(data));
      return;
    }
    if (location.protocol !== 'file:' && SHELL.takeMigratedSave){
      var raw = SHELL.takeMigratedSave();
      if (raw && !localStorage.getItem(SAVE_KEY_V2) &&
          !localStorage.getItem(SAVE_KEY)){
        var migrated = JSON.parse(raw);
        Object.keys(migrated).forEach(function(key){
          localStorage.setItem(key, migrated[key]);
        });
      }
    }
  } catch (e) { /* shell absent/old: play as before */ }
})();

var RES = [
  { id:'iron',     name:'Iron',     icon:A.icons.iron, color:0xb5651d, css:'#b5651d' },
  { id:'copper',   name:'Copper',   icon:A.icons.copper, color:0xd97b3f, css:'#d97b3f' },
  { id:'chromium', name:'Chromium', icon:A.icons.chromium, color:0xc9d2d8, css:'#9fb2bd' },
  { id:'nickel',   name:'Nickel',   icon:A.icons.nickel, color:0x7fae7a, css:'#5d8f57' },
  { id:'silica',   name:'Silica',   icon:A.icons.silica, color:0x9fd4e8, css:'#5aa7c7' },
  { id:'gas',      name:'Nat. gas', icon:A.icons.gas, color:0xf2c14e, css:'#d9a521' }
];
var RES_BY_ID = {}; RES.forEach(function(r){ RES_BY_ID[r.id] = r; });

var BUILDINGS = [
  { id:'depot',    name:'Mining depot',      icon:A.icons.depot, cost:6,  w:2, h:2, color:0xb5651d,
    unlocks:'Trucks, robot miners, more miners' },
  /* HQ (his word 2026-12-23): buildable only AFTER the Mining depot.
     Once built it becomes the main resource drop-off (base camp pad
     serves until then). One HQ per company. */
  { id:'hq',       name:'HQ building',       icon:A.icons.hq, cost:10, w:2, h:2, color:0x123a52,
    unlocks:'Company HQ — main resource drop-off', requires:'depot', unique:true },
  { id:'lab',      name:'Science lab',       icon:A.icons.lab, cost:6,  w:2, h:2, color:0x4f83cc,
    unlocks:'Scientist, engine research' },
  { id:'workshop', name:'Engine workshop',   icon:A.icons.workshop, cost:8,  w:2, h:2, color:0xcc7a4f,
    unlocks:'Engineer, engines' },
  { id:'fuel',     name:'Fuel plant',        icon:A.icons.fuel, cost:6,  w:2, h:2, color:0x59a96a,
    unlocks:'Methane + liquid oxygen' },
  { id:'assembly', name:'Assembly building', icon:A.icons.assembly, cost:12, w:3, h:3, color:0x8a6fc9,
    unlocks:'Rocket stacking' },
  { id:'pad',      name:'Launch pad',        icon:A.icons.pad, cost:10, w:3, h:3, color:0xc94f4f,
    unlocks:'Launch' }
];
var BLD_BY_ID = {}; BUILDINGS.forEach(function(b){ BLD_BY_ID[b.id] = b; });

/* ---------- deterministic RNG so every player gets the same fair map --- */
function mulberry32(a){ return function(){ a|=0; a = a + 0x6D2B79F5 | 0;
  var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
var rng = mulberry32(20261223);

/* ---------- state ---------- */
function freshState(){
  var s = { res:{}, buildings:[], minedIron:0, truckTarget:null,
    staff:{ scientist:0, engineer:0 },
    research:{ engineMk1:false, engineMk2:false, active:null },
    engines:{ built:0, tested:0, building:null, testing:null },
    fuel:{ methane:0, lox:0, producing:false, batchEndsAt:0 },
    mining:{ miners:1, trucks:0, robots:[],
               assignments:{ miner:[null], truck:[] } },
    rocket:{ status:'none', endsAt:0, totalMs:0, mission:'orbit' },
    missions:{ launches:0, orbits:0, boosterLandings:0 },
    moon:{ tankerFlights:0, orbitalFuel:0, landed:false, landings:0,
           res:{ ice:0, titanium:0, regolith:0 }, mined:0,
           base:{ habitat:false, solar:false, iceDrill:false, pad:false },
           roverTarget:null },
    company:'', rocketName:'', cleared:[] };
  RES.forEach(function(r){ s.res[r.id] = 0; });
  /* build from zero (his word 2026-12-23): no starting materials.
     A human gathers by hand first; only then can buildings go up.
     The base camp pad is the drop-off until the player builds the
     HQ building (after the Mining depot). */
  return s;
}
var state = freshState();
/* Save envelope is sync-ready for the later Google cloud save (his word
   2026-12-23: cloud sync needed, but build the game properly first).
   Local stays primary/offline; the envelope carries version + revision +
   savedAt + deviceId so a future Drive appDataFolder sync can detect
   conflicts instead of silently overwriting progress. */
var saveMeta = { version:2, revision:0, savedAt:0, deviceId:'unknown' };
try {
  saveMeta.deviceId = localStorage.getItem(DEVICE_KEY) || '';
  if (!saveMeta.deviceId){
    saveMeta.deviceId = 'dev-' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(DEVICE_KEY, saveMeta.deviceId);
  }
  var envelope = JSON.parse(localStorage.getItem(SAVE_KEY_V2) || 'null');
  if (envelope && envelope.state && envelope.state.res &&
      Array.isArray(envelope.state.buildings)){
    state = envelope.state;
    saveMeta.revision = envelope.revision || 0;
    saveMeta.savedAt = envelope.savedAt || 0;
  } else {
    var legacy = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (legacy && legacy.res && Array.isArray(legacy.buildings)) state = legacy;
  }
} catch (e) { /* private mode etc: play unsaved */ }
/* fill v0.2 fields into older saves without touching progress */
(function ensureProgramFields(){
  var d = freshState();
  if (!state.mining){
    /* pre-v0.2.2 saves already had a truck: don't regress their game */
    state.mining = { miners:1,
      trucks:(state.minedIron > 0 || state.buildings.length) ? 1 : 0,
      robots:[] };
  }
  ['staff','research','engines','fuel','mining','rocket','missions','moon'].forEach(function(k){
    if (!state[k]) state[k] = d[k];
    else Object.keys(d[k]).forEach(function(f){
      if (state[k][f] === undefined) state[k][f] = d[k][f];
    });
  });
  if (!state.mining.assignments){
    /* legacy save: everyone worked the one saved target — keep that */
    state.mining.assignments = {
      miner:Array(state.mining.miners).fill(state.truckTarget || null),
      truck:Array(state.mining.trucks).fill(state.truckTarget || null) };
  }
  if (!state.moon.res) state.moon.res = { ice:0, titanium:0, regolith:0 };
  if (!state.moon.base) state.moon.base = { habitat:false, solar:false, iceDrill:false, pad:false };
  if (!Array.isArray(state.cleared)) state.cleared = []; // v0.4.4: cleared trees/rocks
  if (state.company === undefined) state.company = '';
  if (state.rocketName === undefined) state.rocketName = '';
})();
/* v0.5.3 RAM quick wins: building entries carry a live THREE mesh
   (placeBuildingMesh sets b.mesh) — serializing state used to embed
   every building's full geometry in the save (~1 MB). Strip `mesh`
   keys on the way out; meshes are rebuilt on load anyway. */
function stripMeshKey(k, v){ return k === 'mesh' ? undefined : v; }
/* load migration: drop mesh keys an older bloated save embedded */
(function stripLoadedMeshes(o){
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o)){ o.forEach(stripLoadedMeshes); return; }
  Object.keys(o).forEach(function(k){
    if (k === 'mesh') delete o[k]; else stripLoadedMeshes(o[k]);
  });
})(state);
/* debounced: at most one write per 2 s during play (deliveries used
   to stringify on every drop); save(true) forces an immediate write
   for big events and page hide, so no progress is lost on close. */
var saveTimer = null, savePending = false, lastSaveAt = 0;
function writeSave(){
  savePending = false;
  if (saveTimer){ clearTimeout(saveTimer); saveTimer = null; }
  lastSaveAt = Date.now();
  saveMeta.revision++;
  saveMeta.savedAt = lastSaveAt;
  try {
    localStorage.setItem(SAVE_KEY_V2, JSON.stringify({
      version:saveMeta.version, revision:saveMeta.revision,
      savedAt:saveMeta.savedAt, deviceId:saveMeta.deviceId, state:state
    }, stripMeshKey));
  } catch (e) {}
}
function save(force){
  var wait = 2000 - (Date.now() - lastSaveAt);
  if (force || wait <= 0){ writeSave(); return; }
  savePending = true;
  if (!saveTimer) saveTimer = setTimeout(function(){
    saveTimer = null; if (savePending) writeSave();
  }, wait);
}
document.addEventListener('visibilitychange', function(){
  if (document.visibilityState === 'hidden' && savePending) writeSave();
});
window.addEventListener('pagehide', function(){
  if (savePending) writeSave();
});
/* future cloud-sync surface: export/import the exact envelope */
window.RocketerySave = {
  exportEnvelope:function(){
    return { version:saveMeta.version, revision:saveMeta.revision,
             savedAt:saveMeta.savedAt, deviceId:saveMeta.deviceId,
             state:JSON.parse(JSON.stringify(state, stripMeshKey)) };
  },
  meta:function(){ return saveMeta; }
};

/* ---------- grid helpers ---------- */
function tileCenter(i){ return (i - (GRID - 1) / 2) * TILE; }
function worldToTile(v){ return Math.floor(v / TILE + GRID / 2); }
function inGrid(x, y){ return x >= 0 && y >= 0 && x < GRID && y < GRID; }
var occupied = {};   // "x,y" -> kind string, for placement + pathfinding
function key(x, y){ return x + ',' + y; }
function markRect(x, y, w, h, kind){
  for (var j = y; j < y + h; j++) for (var i = x; i < x + w; i++) occupied[key(i, j)] = kind;
}
function rectFree(x, y, w, h){
  if (!inGrid(x, y) || !inGrid(x + w - 1, y + h - 1)) return false;
  for (var j = y; j < y + h; j++) for (var i = x; i < x + w; i++)
    if (occupied[key(i, j)]) return false;
  return true;
}
/* v0.4.4 (his word: placement "can destroy the rock or tree so it can
   be placed anywhere except the existing buildings"): trees/rocks/
   bushes no longer block placement — building on them clears them.
   Only buildings, deposits, the stockpile pad and out-of-bounds block. */
function rectPlaceable(x, y, w, h){
  if (!inGrid(x, y) || !inGrid(x + w - 1, y + h - 1)) return false;
  for (var j = y; j < y + h; j++) for (var i = x; i < x + w; i++){
    var occ = occupied[key(i, j)];
    if (occ && occ !== 'scenery') return false;
  }
  return true;
}
function sceneryInRect(x, y, w, h){
  return scenerySpots.filter(function(t){
    return !t.cleared && t.x >= x && t.x < x + w && t.y >= y && t.y < y + h;
  });
}

/* ---------- deposits: two nodes per resource, iron close to base ------- */
/* Anti-softlock: the near iron node is bottomless, so the player can
   always earn iron for the next building. Others are rich but finite. */
var DEPOSITS = [
  { res:'iron',     x:8,  y:10, amount:Infinity },
  { res:'iron',     x:17, y:6,  amount:300 },
  { res:'copper',   x:5,  y:16, amount:240 },
  { res:'copper',   x:19, y:15, amount:240 },
  { res:'chromium', x:3,  y:5,  amount:180 },
  { res:'chromium', x:20, y:20, amount:180 },
  { res:'nickel',   x:6,  y:20, amount:180 },
  { res:'nickel',   x:21, y:9,  amount:180 },
  { res:'silica',   x:14, y:19, amount:200 },
  { res:'silica',   x:4,  y:11, amount:200 },
  { res:'gas',      x:18, y:12, amount:200 },
  { res:'gas',      x:9,  y:3,  amount:200 }
];
DEPOSITS.forEach(function(d){ d.id = d.res + '@' + d.x + ',' + d.y; occupied[key(d.x, d.y)] = 'deposit'; });
var HQ = { x:11, y:11, w:2, h:2 };
markRect(HQ.x, HQ.y, HQ.w, HQ.h, 'hq');

/* ---------- three.js scene ---------- */
var container = document.getElementById('game');
/* antialias off: MSAA is the priciest fill cost on Mali GPUs;
   adaptive pixel ratio below keeps edges acceptable */
var renderer = new THREE.WebGLRenderer({ antialias:false, powerPreference:'low-power' });
var pixelCap = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(pixelCap); // cap: DPR 3 = 9x pixels
renderer.shadowMap.enabled = false;                                  // guide: shadows off
container.appendChild(renderer.domElement);

var scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b7d9);
scene.fog = new THREE.Fog(0x87b7d9, 90, 170);

var camera = new THREE.PerspectiveCamera(46, 1, 0.1, 300);
var camTarget = new THREE.Vector3(0, 0, 0);
var camDist = 52;                       // zoom distance, pinch/wheel changes this
var CAM_DIR = new THREE.Vector3(0, 0.78, 0.62).normalize(); // fixed angled direction
function applyCamera(){
  camera.position.copy(camTarget).addScaledVector(CAM_DIR, camDist);
  camera.lookAt(camTarget);
}
function resize(){
  var w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize(); applyCamera();

scene.add(new THREE.HemisphereLight(0xdff2ff, 0x5d7a4a, 0.95));
var sun = new THREE.DirectionalLight(0xffffff, 0.75);
sun.position.set(30, 50, 20); scene.add(sun);   // no shadow camera: cheap on phones

function mat(color){ return new THREE.MeshLambertMaterial({ color:color }); }
function box(w, h, d, color, x, y, z){
  var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x || 0, y || 0, z || 0); return m;
}

/* ground + tile grid */
var grassTex = A.texture('grass'); grassTex.repeat.set(GRID, GRID);
var ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD),
  new THREE.MeshLambertMaterial({ map:grassTex }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
var gridHelper = new THREE.GridHelper(WORLD, GRID, 0x54803f, 0x5f9147);
gridHelper.position.y = 0.02; scene.add(gridHelper);
var apron = new THREE.Mesh(new THREE.BoxGeometry(HQ.w * TILE + 1.2, 0.12, HQ.h * TILE + 1.2),
  new THREE.MeshLambertMaterial({ map:A.texture('concrete') }));
apron.position.set(tileCenter(HQ.x) + TILE / 2, 0.06, tileCenter(HQ.y) + TILE / 2);
scene.add(apron);

/* scenery: instanced parts (pine / leaf tree / rock / bush silhouettes
   from assets.js) = 7 draw calls for all 150 scenery tiles.
   v0.4.4: every spot is tracked (scenerySpots) with its instance parts,
   so building placement can clear trees/rocks on its footprint —
   instances shrink/tilt away with a dust puff, the tile becomes
   walkable, and the cleared key persists in state.cleared. */
var scenerySpots = [];
var clearingAnims = [];   // { spot, t } shrink+tilt in progress
var dustPuffs = [];       // { mesh, t } cheap clearing dust
var _scM4 = null, _scQ = null, _scE = null, _scV = null, _scS = null;
function applySpotInstance(spot, factor, tilt){
  if (!_scM4){ _scM4 = new THREE.Matrix4(); _scQ = new THREE.Quaternion();
    _scE = new THREE.Euler(); _scV = new THREE.Vector3(); _scS = new THREE.Vector3(); }
  var f = Math.max(0.0001, factor);
  spot.parts.forEach(function(part){
    var p = part.place(spot);
    _scE.set(tilt || 0, spot.r, 0); _scQ.setFromEuler(_scE);
    _scV.set(tileCenter(spot.x) + (p.dx || 0) * spot.s * f, p.y * spot.s * f,
             tileCenter(spot.y) + (p.dz || 0) * spot.s * f);
    _scS.set(spot.s * f, spot.s * (p.sy || 1) * f, spot.s * f);
    _scM4.compose(_scV, _scQ, _scS);
    part.im.setMatrixAt(part.index, _scM4);
    part.im.instanceMatrix.needsUpdate = true;
  });
}
function clearSceneryInRect(x, y, w, h){
  var clearedNow = sceneryInRect(x, y, w, h);
  clearedNow.forEach(function(spot){
    spot.cleared = true;
    if (occupied[key(spot.x, spot.y)] === 'scenery') delete occupied[key(spot.x, spot.y)];
    if (state.cleared.indexOf(key(spot.x, spot.y)) < 0)
      state.cleared.push(key(spot.x, spot.y));
    clearingAnims.push({ spot:spot, t:0 });
    var dust = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6),
      new THREE.MeshBasicMaterial({ color:0xd8c49a, transparent:true,
        opacity:0.55, depthWrite:false }));
    dust.position.set(tileCenter(spot.x), 0.5, tileCenter(spot.y));
    dust.scale.set(0.4, 0.25, 0.4);
    scene.add(dust); dustPuffs.push({ mesh:dust, t:0 });
  });
  return clearedNow.length;
}
function updateClearing(dt){
  for (var i = clearingAnims.length - 1; i >= 0; i--){
    var a = clearingAnims[i];
    a.t += dt / 0.55;
    if (a.t >= 1){ applySpotInstance(a.spot, 0, 0); clearingAnims.splice(i, 1); }
    else applySpotInstance(a.spot, 1 - a.t,
      a.spot.kind === 'rock' ? 0 : a.t * 1.1);   // trees fall, rocks sink
  }
  for (var j = dustPuffs.length - 1; j >= 0; j--){
    var d = dustPuffs[j];
    d.t += dt / 0.6;
    if (d.t >= 1){ scene.remove(d.mesh); dustPuffs.splice(j, 1); }
    else {
      var sc = 0.4 + d.t * 1.6;
      d.mesh.scale.set(sc, sc * 0.55, sc);
      d.mesh.material.opacity = 0.55 * (1 - d.t);
      d.mesh.position.y = 0.5 + d.t * 0.7;
    }
  }
}
(function scatter(){
  var spots = [];
  var tries = 0;
  while (spots.length < 150 && tries++ < 4000){
    var x = Math.floor(rng() * GRID), y = Math.floor(rng() * GRID);
    if (occupied[key(x, y)]) continue;
    if (Math.abs(x - 11.5) < 3 && Math.abs(y - 11.5) < 3) continue; // keep base clearing
    // keep every deposit reachable: no scenery on its four neighbour tiles
    if (DEPOSITS.some(function(d){ return Math.abs(d.x - x) + Math.abs(d.y - y) <= 1; })) continue;
    occupied[key(x, y)] = 'scenery';
    spots.push({ x:x, y:y, s:0.75 + rng() * 0.6, r:rng() * Math.PI * 2,
                 kind:'', cleared:false, parts:[] });
  }
  var pines = spots.slice(0, 70), leafs = spots.slice(70, 105),
      rocks = spots.slice(105, 135), bushes = spots.slice(135);
  pines.forEach(function(t){ t.kind = 'pine'; });
  leafs.forEach(function(t){ t.kind = 'leaf'; });
  rocks.forEach(function(t){ t.kind = 'rock'; });
  bushes.forEach(function(t){ t.kind = 'bush'; });
  scenerySpots = spots;
  /* cleared decor stays cleared across reloads (state.cleared keys);
     its tile is walkable/buildable again */
  spots.forEach(function(t){
    if (state.cleared.indexOf(key(t.x, t.y)) >= 0){
      t.cleared = true;
      if (occupied[key(t.x, t.y)] === 'scenery') delete occupied[key(t.x, t.y)];
    }
  });
  function instanced(geo, color, list, place){
    var im = new THREE.InstancedMesh(geo, A.material(color), list.length);
    list.forEach(function(t, i){ t.parts.push({ im:im, index:i, place:place }); });
    scene.add(im);
  }
  var P = A.palette;
  instanced(new THREE.CylinderGeometry(0.14, 0.22, 1.1, 5), P.trunk,
    pines.concat(leafs), function(){ return { y:0.55 }; });
  instanced(new THREE.ConeGeometry(1.0, 2.6, 7), P.pine, pines,
    function(){ return { y:2.2 }; });
  instanced(new THREE.ConeGeometry(0.55, 1.5, 7), P.leaf, pines,
    function(){ return { y:3.4 }; });
  instanced(new THREE.SphereGeometry(1.0, 9, 7), P.leaf, leafs,
    function(){ return { y:2.1 }; });
  instanced(new THREE.DodecahedronGeometry(0.65, 0), P.rock, rocks,
    function(){ return { y:0.4, sy:0.75 }; });
  instanced(new THREE.SphereGeometry(0.55, 9, 7), P.leaf, bushes,
    function(){ return { y:0.45 }; });
  instanced(new THREE.SphereGeometry(0.38, 9, 7), P.pine, bushes,
    function(){ return { y:0.35, dx:0.45, dz:0.2 }; });
  spots.forEach(function(t){ applySpotInstance(t, t.cleared ? 0 : 1, 0); });
})();

/* deposit visuals from the asset library + label */
DEPOSITS.forEach(function(d){
  var r = RES_BY_ID[d.res];
  var grp = A.make('dep_' + d.res);
  var lab = A.labelSprite(r.name, r.css); lab.position.y = 3.1; grp.add(lab);
  grp.position.set(tileCenter(d.x), 0, tileCenter(d.y));
  scene.add(grp); d.group = grp;
});

/* Base camp = stockpile (his word 2026-12-23: "Make the base camp into
   stockpile, the stock can seen increasing"). Still no prebuilt
   building: the concrete pad carries one visible pile per resource —
   ore heaps, silica crystals, gas barrels — each log-scaled in stages
   (0 empty spot, 1-9 small, 10-49, 50-199, 200-999, 1000+ huge) so the
   first hand-mined load already shows and 1317 iron reads as a big
   heap without exploding geometry. A delivery pulses its pile as it
   grows; spending shrinks it. The piles stay on the base camp pad
   permanently (the stockpile yard) even after the HQ building becomes
   the unload point. Tap the pad for stock amounts.
   Perf: shared geometries/materials, ~6 meshes per pile, targets update
   only when resource totals change (refreshStockpile via refreshHUD),
   animation runs only while a pile is growing/pulsing. */
var STOCK_SHADES = {   // [main, dark chunk, light chunk] per resource
  iron:     [0xb5651d, 0x7a4210, 0xd98d4a],
  copper:   [0xd97b3f, 0xa35424, 0xf0a56a],
  chromium: [0xc9d2d8, 0x8d9aa4, 0xeef4f8],
  nickel:   [0x7fae7a, 0x527a4e, 0xa8cba2],
  silica:   [0x9fd4e8, 0x5aa7c7, 0xd8f2fc],
  gas:      [0xf2c14e, 0x8a6a1d, 0xf7d98a]
};
var stockPiles = [];   // { res, heap, spot, amount, stage, scale, target, pulse }
var stockInit = false;
(function buildStockpile(){
  var grp = new THREE.Group();
  var cx = tileCenter(HQ.x) + TILE / 2, cz = tileCenter(HQ.y) + TILE / 2;
  var half = HQ.w * TILE / 2;
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(function(c){
    grp.add(box(0.18, 1.1, 0.18, 0x8a6a45, c[0] * half, 0.55, c[1] * half));
  });
  var pole = box(0.09, 2.6, 0.09, 0x6b4f30, -half, 1.3, -half); grp.add(pole);
  var flag = box(0.95, 0.55, 0.05, 0xc94f4f, -half + 0.5, 2.25, -half); grp.add(flag);
  var lab = A.labelSprite('Stockpile', '#123a52'); lab.position.y = 3.4; grp.add(lab);

  /* shared pile geometry, built once */
  var heapGeo = new THREE.ConeGeometry(0.62, 0.9, 7);
  var chunkGeo = new THREE.DodecahedronGeometry(0.17, 0);
  var crystalGeo = new THREE.ConeGeometry(0.14, 0.6, 5);
  var barrelGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.64, 10);
  var bandGeo = new THREE.TorusGeometry(0.215, 0.035, 6, 14);
  var spotGeo = new THREE.CircleGeometry(0.66, 20);
  var chunkSpots = [[0.42,0.10,0.18],[-0.38,0.10,0.30],[0.10,0.10,-0.45],
                    [-0.20,0.42,-0.10],[0.24,0.55,0.14]];
  var barrelSpots = [[0,0],[-0.44,0.16],[0.44,0.16],[-0.22,-0.36],[0.22,-0.36]];

  RES.forEach(function(r, i){
    var px = (i % 3 - 1) * 1.3, pz = (Math.floor(i / 3) - 0.5) * 1.9;
    var shades = STOCK_SHADES[r.id];
    var spot = new THREE.Mesh(spotGeo, new THREE.MeshBasicMaterial({
      color:shades[1], transparent:true, opacity:0.28, depthWrite:false }));
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(px, 0.14, pz);
    grp.add(spot);
    var heap = new THREE.Group();
    heap.position.set(px, 0.12, pz);
    if (r.id === 'gas'){
      barrelSpots.forEach(function(b, j){
        var barrel = new THREE.Mesh(barrelGeo, A.material(shades[0]));
        barrel.position.set(b[0], 0.32, b[1]); heap.add(barrel);
        var band = new THREE.Mesh(bandGeo, A.material(shades[1]));
        band.rotation.x = Math.PI / 2;
        band.position.set(b[0], j === 0 ? 0.5 : 0.32, b[1]); heap.add(band);
      });
    } else {
      var cone = new THREE.Mesh(heapGeo, A.material(shades[0]));
      cone.position.y = 0.45; heap.add(cone);
      chunkSpots.forEach(function(c, j){
        var chunk = new THREE.Mesh(chunkGeo,
          A.material(j % 2 ? shades[2] : shades[1]));
        chunk.position.set(c[0], c[1], c[2]);
        chunk.rotation.set(j * 1.1, j * 2.3, j * 0.7);
        heap.add(chunk);
      });
      if (r.id === 'silica'){
        [[0.3,0.2],[-0.32,0.12],[0.05,-0.34],[-0.1,0.38]].forEach(function(c, j){
          var cr = new THREE.Mesh(crystalGeo, A.material(shades[2]));
          cr.position.set(c[0], 0.55, c[1]);
          cr.rotation.z = (j - 1.5) * 0.22;
          heap.add(cr);
        });
      }
    }
    heap.visible = false;
    grp.add(heap);
    stockPiles.push({ res:r.id, heap:heap, spot:spot, amount:-1, stage:0,
                      scale:0, target:0, pulse:0 });
  });
  grp.position.set(cx, 0, cz);
  scene.add(grp);
})();
function stockStage(amount){
  if (amount <= 0) return 0;
  if (amount < 10) return 1;
  if (amount < 50) return 2;
  if (amount < 200) return 3;
  if (amount < 1000) return 4;
  return 5;
}
function stockScale(amount){
  if (amount <= 0) return 0;
  /* log scale: first load visible, 1317 iron big but bounded */
  return Math.min(1.22, 0.34 + 0.27 * Math.log10(1 + amount));
}
function refreshStockpile(){
  if (!stockPiles.length) return;
  var changed = false;
  stockPiles.forEach(function(p){
    var amt = Math.floor(state.res[p.res] || 0);
    if (amt === p.amount) return;
    if (stockInit && amt > p.amount) p.pulse = 1;  // delivery landed: grow + pulse
    p.amount = amt;
    p.stage = stockStage(amt);
    p.target = stockScale(amt);
    if (!stockInit) p.scale = p.target;             // load: already at size
    p.heap.scale.set(p.scale, p.scale * 1.12, p.scale);
    p.heap.visible = amt > 0 || p.scale > 0.02;
    p.spot.material.opacity = amt > 0 ? 0.45 : 0.28;
    changed = true;
  });
  stockInit = true;
  if (changed && typeof selected !== 'undefined' && selected &&
      selected.kind === 'hq') refreshPanel();       // live amounts if open
}
function updateStockpile(dt){
  stockPiles.forEach(function(p){
    if (p.pulse <= 0 && Math.abs(p.scale - p.target) < 0.002){
      if (p.target === 0 && p.heap.visible) p.heap.visible = false;
      return;
    }
    p.scale += (p.target - p.scale) * Math.min(1, dt * 5);
    if (Math.abs(p.scale - p.target) < 0.002) p.scale = p.target;
    p.pulse = Math.max(0, p.pulse - dt * 1.4);
    var s = p.scale * (1 + 0.16 * Math.sin(p.pulse * Math.PI));
    p.heap.scale.set(s, s * 1.12, s);
    p.heap.visible = p.scale > 0.02;
  });
}

/* buildings from the asset library (merged by colour, ghost = preview) */
function buildingMesh(def, ghost){
  return A.make(def.id, { ghost: !!ghost });
}
function placeBuildingMesh(b){
  var def = BLD_BY_ID[b.type];
  var mesh = buildingMesh(def, false);
  mesh.position.set(tileCenter(b.x) + (def.w - 1) * TILE / 2, 0,
                    tileCenter(b.y) + (def.h - 1) * TILE / 2);
  scene.add(mesh); b.mesh = mesh;
}
state.buildings.forEach(function(b){
  markRect(b.x, b.y, BLD_BY_ID[b.type].w, BLD_BY_ID[b.type].h, 'building');
  placeBuildingMesh(b);
});

/* ---------- gatherers: human by hand -> trucks -> robot miners ----------
   Progression (his word 2026-12-23): at first a human gathers by hand.
   The Mining depot unlocks trucks (fast, carry 5) and robot miners
   (stationary drills at a deposit). BFS pathfinding on the tile grid. */
var AGENT_KINDS = {
  miner: { asset:'miner', speed:4.2, carry:4, loadTime:2.2, unloadTime:0.8, scale:0.95 },
  truck: { asset:'truck', speed:5.6, carry:8, loadTime:2.2, unloadTime:1.0, scale:1 }
};
var agents = [];
var currentTarget = null;
/* destination marker shown where the player tapped (tap-to-direct) */
var destMarker = new THREE.Group();
var destRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.78, 32),
  new THREE.MeshBasicMaterial({ color:0xffb300, side:THREE.DoubleSide, depthWrite:false }));
destRing.rotation.x = -Math.PI / 2; destRing.position.y = 0.07;
var destPole = box(0.07, 1.5, 0.07, 0xffb300, 0, 0.75, 0);
var destFlag = box(0.62, 0.36, 0.04, 0xffb300, 0.33, 1.3, 0);
destMarker.add(destRing); destMarker.add(destPole); destMarker.add(destFlag);
destMarker.visible = false;
scene.add(destMarker);
function showDestMarker(wx, wz){
  destMarker.position.set(wx, 0, wz); destMarker.visible = true;
}
function leadMiner(){
  return agents.filter(function(a){ return a.kind === 'miner'; })[0] || null;
}
function unitName(a){
  return (a.kind === 'miner' ? 'Miner ' : 'Truck ') + (a.index + 1);
}
function depositById(id){
  return DEPOSITS.filter(function(d){ return d.id === id; })[0] || null;
}
function setAssignment(a, depId){
  a.assignId = depId;
  if (!state.mining.assignments) state.mining.assignments = { miner:[], truck:[] };
  state.mining.assignments[a.kind][a.index] = depId;
  save();
}
/* Tap ground with a unit picked: send THAT unit to the exact point, then
   idle there. Clears its mine assignment; cargo is kept and unloaded
   only when next assigned/home. No unit picked: lead miner (old way). */
function directUnitTo(a, wx, wz){
  if (!a) return false;
  var tx = clamp(worldToTile(wx), 0, GRID - 1);
  var ty = clamp(worldToTile(wz), 0, GRID - 1);
  var path = null;
  if (!occupied[key(tx, ty)]) path = bfsPath(a.tile.x, a.tile.y,
    function(x, y){ return x === tx && y === ty; });
  if (!path) path = bfsPath(a.tile.x, a.tile.y, adjacentGoal(tx, ty));
  if (!path){ toast('Cannot walk there'); return false; }
  path = path.slice();
  path.push({ x:tx, y:ty, wx:clamp(wx, -WORLD / 2 + 0.5, WORLD / 2 - 0.5),
              wz:clamp(wz, -WORLD / 2 + 0.5, WORLD / 2 - 0.5) });
  setAssignment(a, null);
  a.path = path; a.pathI = 1; a.mode = 'toPoint'; a.stopAfterUnload = false;
  a.group.position.y = 0;
  if (a.pick) a.pick.rotation.x = 0;
  showDestMarker(path[path.length - 1].wx, path[path.length - 1].wz);
  refreshUnitChip();
  return true;
}
function directMinerTo(wx, wz){ return directUnitTo(leadMiner(), wx, wz); }
/* Tap base camp: picked unit (or lead miner) walks home, unloads, idles. */
function directUnitHome(a){
  if (!a) return false;
  setAssignment(a, null);
  var path = bfsPath(a.tile.x, a.tile.y, hqGoal);
  if (!path) return false;
  a.path = path; a.pathI = 1; a.mode = 'toBase'; a.stopAfterUnload = true;
  var r = dropRect();
  showDestMarker(tileCenter(r.x) + TILE / 2, tileCenter(r.y) + TILE / 2);
  refreshUnitChip();
  return true;
}
function directMinerHome(){ return directUnitHome(leadMiner()); }
var SPAWN_TILES = [{x:10,y:11},{x:10,y:12},{x:13,y:11},{x:13,y:12},
                   {x:11,y:10},{x:12,y:10},{x:11,y:13},{x:12,y:13}];

function spawnAgent(kind){
  var cfg = AGENT_KINDS[kind];
  var tile = SPAWN_TILES[agents.length % SPAWN_TILES.length];
  var a = {
    kind:kind, cfg:cfg, tile:{ x:tile.x, y:tile.y }, path:[], pathI:0,
    mode:'idle', timer:0, cargo:0, cargoRes:null, target:null,
    heading:0, phase:Math.random() * 6,
    index:agents.filter(function(x){ return x.kind === kind; }).length,
    assignId:null
  };
  var savedAssign = state.mining.assignments &&
    state.mining.assignments[kind][a.index];
  if (savedAssign) a.assignId = savedAssign;
  a.group = A.make(cfg.asset);
  a.group.scale.setScalar(cfg.scale);
  a.loadMesh = a.group.getObjectByName('load');
  a.beacon = a.group.getObjectByName('beacon');
  a.pick = a.group.getObjectByName('pick');
  a.arms = []; a.wheels = [];
  a.group.traverse(function(o){
    if (o.name === 'arm') a.arms.push(o);
    if (o.name === 'wheel') a.wheels.push(o);
  });
  a.group.position.set(tileCenter(tile.x), 0, tileCenter(tile.y));
  scene.add(a.group);
  agents.push(a);
  var dep = a.assignId && depositById(a.assignId);
  if (dep && dep.amount > 0) routeAgent(a, dep);  // resume its own mine
  else if (a.assignId) a.assignId = null;
  return a;
}
function syncAgents(){
  var want = { miner:state.mining.miners, truck:state.mining.trucks };
  Object.keys(want).forEach(function(kind){
    var have = agents.filter(function(a){ return a.kind === kind; });
    while (have.length < want[kind]){ have.push(spawnAgent(kind)); }
    while (have.length > want[kind]){
      var extra = have.pop();
      if (selectedUnit === extra) selectUnit(null);
      scene.remove(extra.group);
      agents.splice(agents.indexOf(extra), 1);
    }
  });
}
function routeAgent(a, deposit){
  var path = bfsPath(a.tile.x, a.tile.y, adjacentGoal(deposit.x, deposit.y));
  if (!path){ a.mode = 'idle'; return false; }
  a.target = deposit; a.path = path; a.pathI = 1; a.mode = 'toDeposit';
  return true;
}
function assignUnit(a, deposit, quiet){
  if (!a || !deposit || deposit.amount <= 0){
    if (!quiet) toast('That deposit is depleted');
    return false;
  }
  setAssignment(a, deposit.id);
  a.stopAfterUnload = false;
  if (a.mode === 'toBase' || a.mode === 'unloading') a.target = deposit;
  else if (a.cargo > 0){
    var p = bfsPath(a.tile.x, a.tile.y, hqGoal);
    if (p){ a.path = p; a.pathI = 1; a.mode = 'toBase'; a.target = deposit; }
    else routeAgent(a, deposit);
  }
  else routeAgent(a, deposit);   // idle/loading/toPoint/toDeposit: go now
  destMarker.visible = false;
  if (!quiet) toast(A.icons[a.kind] + ' ' + unitName(a) + ' → ' +
                    RES_BY_ID[deposit.res].name + ' mine');
  refreshUnitChip(); refreshPanel();
  return true;
}
function sendGatherers(deposit, quiet){
  if (!deposit || deposit.amount <= 0){ toast('That deposit is depleted'); return; }
  currentTarget = deposit;
  state.truckTarget = deposit.id; save();
  agents.forEach(function(a){ assignUnit(a, deposit, true); });
  if (!quiet) toast(A.icons.miner + ' Gatherers → ' + RES_BY_ID[deposit.res].name);
  refreshPanel();
}
function agentArrived(a){
  if (a.mode === 'toDeposit'){ a.mode = 'loading'; a.timer = a.cfg.loadTime; }
  else if (a.mode === 'toBase'){ a.mode = 'unloading'; a.timer = a.cfg.unloadTime; }
  else if (a.mode === 'toPoint'){
    a.mode = 'idle';                       // wait there for the next order
    if (a === leadMiner() || a === selectedUnit) destMarker.visible = false;
  }
}
function updateAgent(a, dt, now){
  if (a.beacon) a.beacon.visible = (now % 900) < 550;
  if (a.mode === 'loading' || a.mode === 'unloading'){
    if (a.kind === 'miner' && a.mode === 'loading'){
      var swing = Math.sin(now / 130 + a.phase);
      if (a.pick) a.pick.rotation.x = swing * 0.85;
      a.arms.forEach(function(arm){ arm.rotation.x = swing * 0.7; });
      a.group.position.y = Math.abs(Math.sin(now / 130 + a.phase)) * 0.06;
    }
    a.timer -= dt;
    if (a.timer > 0) return;
    a.group.position.y = 0;
    if (a.pick) a.pick.rotation.x = 0;
    if (a.mode === 'loading'){
      var take = Math.min(a.cfg.carry, a.target.amount);
      if (a.target.amount !== Infinity) a.target.amount -= take;
      a.cargo = take; a.cargoRes = a.target.res;
      if (a.loadMesh){
        a.loadMesh.material = mat(RES_BY_ID[a.cargoRes].color);
        a.loadMesh.visible = take > 0;
      }
      var path = bfsPath(a.tile.x, a.tile.y, hqGoal);
      a.path = path || [a.tile]; a.pathI = 1; a.mode = 'toBase';
    } else {
      if (a.cargo > 0){
        state.res[a.cargoRes] += a.cargo;
        if (a.cargoRes === 'iron') state.minedIron += a.cargo;
        a.cargo = 0;
        if (a.loadMesh) a.loadMesh.visible = false;
        save(); refreshHUD(); refreshBuildCards(); refreshObjectives();
      }
      if (a.stopAfterUnload){ a.stopAfterUnload = false; a.mode = 'idle';
        if (a === leadMiner() || a === selectedUnit) destMarker.visible = false; }
      else {
        var next = a.assignId && depositById(a.assignId);
        if (next && next.amount > 0) routeAgent(a, next);  // its own mine, loop
        else { a.mode = 'idle';
          if (a.assignId){ setAssignment(a, null);
            toast(unitName(a) + ': deposit depleted — tap another mine'); } }
      }
    }
    return;
  }
  if (a.mode === 'idle'){
    if (a.kind === 'miner'){               // idle: gentle breathing sway, no walking
      var it = now / 600 + a.phase;
      a.group.position.y = Math.sin(it) * 0.03;
      a.arms.forEach(function(arm, i){ arm.rotation.x = Math.sin(it + i * Math.PI) * 0.12; });
    }
    return;
  }
  if (a.mode !== 'toDeposit' && a.mode !== 'toBase' && a.mode !== 'toPoint') return;
  if (a.pathI >= a.path.length){ agentArrived(a); return; }
  var wp = a.path[a.pathI];
  var tx = wp.wx !== undefined ? wp.wx : tileCenter(wp.x);
  var tz = wp.wz !== undefined ? wp.wz : tileCenter(wp.y);
  var dx = tx - a.group.position.x, dz = tz - a.group.position.z;
  var dist = Math.hypot(dx, dz), step = a.cfg.speed * dt;
  if (dist <= step){
    a.group.position.x = tx; a.group.position.z = tz;
    a.tile = { x:wp.x, y:wp.y }; a.pathI++;
    if (a.pathI >= a.path.length) agentArrived(a);
  } else {
    a.group.position.x += dx / dist * step;
    a.group.position.z += dz / dist * step;
    var want = Math.atan2(dx, dz);
    var diff = want - a.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    a.heading += diff * Math.min(1, dt * 8);
    a.group.rotation.y = a.heading;
    a.wheels.forEach(function(w){ w.rotation.x += dt * 9; });
    if (a.kind === 'miner'){
      var t = now / 110 + a.phase;
      a.group.position.y = Math.abs(Math.sin(t)) * 0.09;
      a.arms.forEach(function(arm, i){ arm.rotation.x = Math.sin(t + i * Math.PI) * 0.55; });
    }
  }
}

/* robot miner (one only): stationary drill, +1 resource every 2.5 s */
var robotsGroup = new THREE.Group(); scene.add(robotsGroup);
var robotUnits = [];
function syncRobots(){
  while (robotsGroup.children.length) robotsGroup.remove(robotsGroup.children[0]);
  robotUnits = [];
  state.mining.robots.forEach(function(depId){
    var dep = DEPOSITS.filter(function(d){ return d.id === depId; })[0];
    if (!dep) return;
    var m = A.make('robot');
    m.position.set(tileCenter(dep.x) + 1.05, 0, tileCenter(dep.y) + 1.05);
    m.rotation.y = Math.atan2(-1.05, -1.05);
    robotsGroup.add(m);
    robotUnits.push({ dep:dep, mesh:m, timer:Math.random() * 2,
                      arm:m.getObjectByName('arm'),
                      beacon:m.getObjectByName('beacon') });
  });
}
function updateRobots(dt, now){
  robotUnits.forEach(function(r){
    if (r.beacon) r.beacon.visible = (now % 900) < 550;
    if (r.arm) r.arm.position.y = 1.25 + Math.sin(now / 90) * 0.07;
    r.timer -= dt;
    if (r.timer > 0) return;
    r.timer = 2.5;
    if (r.dep.amount <= 0) return;
    if (r.dep.amount !== Infinity) r.dep.amount -= 1;
    state.res[r.dep.res] += 1;
    if (r.dep.res === 'iron') state.minedIron += 1;
    save(); refreshHUD(); refreshBuildCards(); refreshObjectives();
  });
}
window.MiningSync = function(){ syncAgents(); syncRobots(); };
window.currentDeposit = function(){ return currentTarget; };


function bfsPath(sx, sy, isGoal){
  if (isGoal(sx, sy)) return [{ x:sx, y:sy }];
  var prev = {}, seen = {}, q = [{ x:sx, y:sy }];
  seen[key(sx, sy)] = true;
  while (q.length){
    var cur = q.shift();
    var dirs = [[1,0],[-1,0],[0,1],[0,-1]];
    for (var i = 0; i < 4; i++){
      var nx = cur.x + dirs[i][0], ny = cur.y + dirs[i][1];
      if (!inGrid(nx, ny) || seen[key(nx, ny)]) continue;
      var goal = isGoal(nx, ny);
      if (!goal && occupied[key(nx, ny)] && occupied[key(nx, ny)] !== 'scenery') continue;
      if (!goal && occupied[key(nx, ny)] === 'scenery') continue; // don't drive through trees
      seen[key(nx, ny)] = true; prev[key(nx, ny)] = cur;
      if (goal){
        var path = [{ x:nx, y:ny }], p = cur;
        while (p){ path.unshift(p); p = prev[key(p.x, p.y)]; }
        return path;
      }
      q.push({ x:nx, y:ny });
    }
  }
  return null;
}
function adjacentGoal(tx, ty){
  return function(x, y){ return Math.abs(x - tx) + Math.abs(y - ty) === 1 && !occupied[key(x, y)]; };
}
function dropRect(){  // built HQ building if any, else the base camp pad
  var b = state.buildings.filter(function(bb){ return bb.type === 'hq'; })[0];
  return b ? { x:b.x, y:b.y, w:2, h:2 } : HQ;
}
function hqGoal(x, y){  // any free tile touching the drop-off building/pad
  if (occupied[key(x, y)]) return false;
  var r = dropRect();
  for (var j = r.y; j < r.y + r.h; j++)
    for (var i = r.x; i < r.x + r.w; i++)
      if (Math.abs(x - i) + Math.abs(y - j) === 1) return true;
  return false;
}

/* ---------- HUD, objectives, build cards, minimap ---------- */
var topbar = document.getElementById('topbar');
/* Stock-exchange ticker: persistent DOM (built once) so the tape animation
   never resets; amounts update in place with ▲/▼ change flashes. Two copies
   of the tape for a seamless loop, scrolling only when it cannot fit. */
var TICKER = RES.map(function(r){
  return { id:r.id, sym:r.name.toUpperCase(), icon:r.icon,
           get:function(){ return Math.floor(state.res[r.id]); } };
}).concat([
  { id:'methane', sym:'METHANE', icon:A.icons.methane,
    get:function(){ return Math.floor(state.fuel.methane); } },
  { id:'lox', sym:'LOX', icon:A.icons.lox,
    get:function(){ return Math.floor(state.fuel.lox); } }
]);
var tickerEls = {}, tickerPrev = {}, tickerBuilt = false;
function buildTicker(){
  var tape = TICKER.map(function(t){
    return '<span class="tick" data-tick="' + t.id + '">' + t.icon +
      '<span class="sym">' + t.sym + '</span><b>0</b>' +
      '<span class="chg"></span></span>';
  }).join('');
  topbar.innerHTML = '<span id="title">🚀 Rocketery 3D v' + APP_VERSION + '</span>' +
    '<div id="tickerView"><div id="tickerTrack">' + tape + tape + '</div></div>' +
    '<span id="fpsChip">– fps</span>';
  TICKER.forEach(function(t){
    tickerEls[t.id] = Array.prototype.slice.call(
      topbar.querySelectorAll('[data-tick="' + t.id + '"]'));
    tickerPrev[t.id] = null;
  });
  ['pointerdown','pointerenter'].forEach(function(ev){
    topbar.addEventListener(ev, function(){ topbar.classList.add('paused'); });
  });
  ['pointerup','pointerleave','pointercancel'].forEach(function(ev){
    topbar.addEventListener(ev, function(){ topbar.classList.remove('paused'); });
  });
  tickerBuilt = true;
  fitTicker();
}
function fitTicker(){
  var view = document.getElementById('tickerView');
  var track = document.getElementById('tickerTrack');
  if (!view || !track) return;
  var half = track.scrollWidth / 2;
  track.classList.toggle('scrolling', half > view.clientWidth + 4);
}
window.addEventListener('resize', fitTicker);
function refreshHUD(){
  if (!tickerBuilt) buildTicker();
  TICKER.forEach(function(t){
    var v = t.get(), prev = tickerPrev[t.id];
    tickerEls[t.id].forEach(function(el){
      el.querySelector('b').textContent = v;
      if (prev !== null && v !== prev){
        var d = v - prev;
        el.classList.remove('up','down');
        void el.offsetWidth;   // restart flash
        el.classList.add(d > 0 ? 'up' : 'down');
        el.querySelector('.chg').textContent =
          (d > 0 ? '▲+' : '▼') + d;
        clearTimeout(el._chgTimer);
        el._chgTimer = setTimeout(function(){
          el.classList.remove('up','down');
          el.querySelector('.chg').textContent = '';
        }, 4000);
      }
    });
    tickerPrev[t.id] = v;
  });
  fitTicker();
  refreshObjectives();  // pill live amounts follow the same totals
  refreshStockpile();   // piles follow the same totals the HUD shows
}
var OBJECTIVES = [
  { text:'Tap the ground to move your miner; tap an iron deposit to mine by hand (gather 6 iron)', done:function(){ return state.minedIron >= 6; } },
  { text:'Build a Mining depot (6 iron)', done:function(){ return hasBuilding('depot'); } },
  { text:'Build the HQ building (10 iron)', done:function(){ return hasBuilding('hq'); } },
  { text:'Build a mining truck (Program, 8 iron)', done:function(){ return state.mining.trucks >= 1; } },
  { text:'Build a Science lab (6 iron)', done:function(){ return hasBuilding('lab'); } },
  { text:'Hire a scientist (Program)', done:function(){ return state.staff.scientist >= 1; } },
  { text:'Research Engine Mk1 (copper + silica)', done:function(){ return state.research.engineMk1; } },
  { text:'Build an Engine workshop (8 iron)', done:function(){ return hasBuilding('workshop'); } },
  { text:'Hire an engineer (Program)', done:function(){ return state.staff.engineer >= 1; } },
  { text:'Build an engine (iron + nickel + chromium)', done:function(){ return state.engines.built >= 1; } },
  { text:'Test-fire an engine', done:function(){ return state.engines.tested >= 1; } },
  { text:'Build a Fuel plant (6 iron)', done:function(){ return hasBuilding('fuel'); } },
  { text:'Produce methane + LOX (needs natural gas)',
    live:function(){ return 'Produce methane + LOX — methane ' +
      Math.floor(state.fuel.methane) + '/10 · LOX ' + Math.floor(state.fuel.lox) +
      '/10 · nat. gas ' + Math.floor(state.res.gas) +
      ' (batch: 2 gas → 3 methane + 10 LOX). Tap a Nat. gas vent to gather, ' +
      'then 🚀 Program > Fuel plant > Start'; },
    done:function(){ return state.fuel.methane >= 10 && state.fuel.lox >= 10; } },
  { text:'Deploy a robot miner (Program)', done:function(){ return state.mining.robots.length >= 1; } },
  { text:'Name your company and rocket (Program)', done:function(){ return !!state.company && !!state.rocketName; } },
  { text:'Build the Assembly building (12 iron)', done:function(){ return hasBuilding('assembly'); } },
  { text:'Build the Launch pad (10 iron)', done:function(){ return hasBuilding('pad'); } },
  { text:'Stack the rocket (Program: 2 tested engines + structure)', done:function(){ return state.rocket.status !== 'none' || state.missions.launches > 0; } },
  { text:'Roll out + fuel the rocket (30 methane + 100 LOX)', done:function(){ return ['ready','launched'].indexOf(state.rocket.status) >= 0 || state.missions.launches > 0; } },
  { text:'Launch! Fly the gravity turn (tilt gradually)', done:function(){ return state.missions.launches >= 1; } },
  { text:'Reach orbit (ship insertion succeeds)', done:function(){ return state.missions.orbits >= 1; } },
  { text:'Land the booster upright on the pad', done:function(){ return state.missions.boosterLandings >= 1; } },
  { text:'Fly a tanker to orbit (Program: mission Tanker, stack + launch)', done:function(){ return state.moon.tankerFlights >= 1; } },
  { text:'Fill the orbital fuel depot (2 tanker flights)', done:function(){ return state.moon.orbitalFuel >= 2 || state.moon.landed; } },
  { text:'Moon mission: stack the Moon ship, launch, land on the Moon', done:function(){ return state.moon.landed; } },
  { text:'Mine lunar resources (tap a Moon deposit, rover hauls 4/trip)', done:function(){ return state.moon.mined >= 10; } },
  { text:'Build the lunar habitat (20 regolith + 10 titanium)', done:function(){ return state.moon.base.habitat; } },
  { text:'Build the lunar solar array (10 regolith + 6 titanium)', done:function(){ return state.moon.base.solar; } }
];
function hasBuilding(id){ return state.buildings.some(function(b){ return b.type === id; }); }
function refreshObjectives(){
  var doneCount = OBJECTIVES.filter(function(o){ return o.done(); }).length;
  var current = OBJECTIVES.filter(function(o){ return !o.done(); })[0];
  var pill = document.getElementById('currentMission');
  if (pill) pill.innerHTML = current
    ? '🎯 ' + (current.live ? current.live() : current.text) +
      ' <span style="color:#37617c">(' + doneCount + '/' + OBJECTIVES.length + ')</span>'
    : '🏆 All missions complete!';
  var list = document.getElementById('missionList');
  if (!list) return;
  var seenCurrent = false;
  list.innerHTML = '<div class="done" style="padding:2px 8px">☑ ' + doneCount + ' / ' +
    OBJECTIVES.length + ' complete</div>' + OBJECTIVES.map(function(o){
      if (o.done()) return '<div class="done" style="padding:2px 8px">☑ ' + o.text + '</div>';
      if (!seenCurrent){ seenCurrent = true;
        return '<div class="current">▶ ' + (o.live ? o.live() : o.text) + '</div>'; }
      return '<div class="todo">☐ ' + o.text + '</div>';
    }).join('');
}
var placing = null;   // { def, x, y, valid, ghost }
function buildingLocked(def){
  return !!(def.requires && !hasBuilding(def.requires));
}
function buildingDone(def){  // unique building already built
  return !!(def.unique && hasBuilding(def.id));
}
function makeBuildCard(def, inMenu){
    var locked = buildingLocked(def), done = buildingDone(def);
    var card = document.createElement('button');
    card.className = 'card' + (placing && placing.def.id === def.id ? ' sel' : '') +
                     ((state.res.iron < def.cost || locked || done) ? ' cant' : '');
    card.innerHTML = '<div class="ic">' + def.icon + '</div><div class="nm">' + def.name + '</div>' +
      '<div class="cost">' + A.icons.iron + ' ' + def.cost + ' iron · ' + def.w + '×' + def.h + '</div>' +
      '<div class="un">' + def.unlocks + '</div>' +
      (done
        ? '<div class="un" style="color:#59a96a;font-weight:700">☑ Built</div>'
        : locked
        ? '<div class="un" style="color:#c94f4f;font-weight:700">🔒 Build ' +
          BLD_BY_ID[def.requires].name + ' first</div>'
        : state.res.iron < def.cost
        ? '<div class="un" style="color:#c94f4f;font-weight:700">Gather ' +
          (def.cost - Math.floor(state.res.iron)) + ' more iron first</div>' : '');
    card.addEventListener('click', function(){
      if (done){ toast('☑ ' + def.name + ' already built'); return; }
      if (locked){
        toast('🔒 Build the ' + BLD_BY_ID[def.requires].name + ' first');
        return;
      }
      if (inMenu) closeMenu();
      startPlacing(def);
    });
    return card;
}
function refreshBuildCards(){
  var menuB = document.getElementById('menuBuildings');
  if (menuB){
    menuB.innerHTML = '';
    BUILDINGS.forEach(function(def){ menuB.appendChild(makeBuildCard(def, true)); });
  }
}
document.getElementById('menuResetBtn').addEventListener('click', function(){
  if (confirm('Reset Rocketery 3D save and start over?')){
    savePending = false; // a debounced write must not resurrect the save on reload
    if (saveTimer){ clearTimeout(saveTimer); saveTimer = null; }
    try { localStorage.removeItem(SAVE_KEY); localStorage.removeItem(SAVE_KEY_V2); } catch (e) {}
    location.reload();
  }
});
document.getElementById('menuProgramBtn').addEventListener('click', function(){
  closeMenu();
  document.getElementById('programBtn').click();
});
/* ---------- Menu: Mission + Buildings sub-tabs ---------- */
var menuEl = document.getElementById('menu');
function openMenu(tab){
  refreshObjectives(); refreshBuildCards();
  menuEl.style.display = 'flex';
  document.getElementById('menuBtn').style.display = 'none';
  showMenuTab(tab || 'mission');
}
function closeMenu(){
  menuEl.style.display = 'none';
  document.getElementById('menuBtn').style.display = 'block';
}
function showMenuTab(tab){
  document.getElementById('tabMission').className = tab === 'mission' ? 'sel' : '';
  document.getElementById('tabBuildings').className = tab === 'buildings' ? 'sel' : '';
  document.getElementById('tabUpdate').className = tab === 'update' ? 'sel' : '';
  document.getElementById('missionList').style.display = tab === 'mission' ? 'block' : 'none';
  document.getElementById('menuBuildings').style.display = tab === 'buildings' ? 'grid' : 'none';
  document.getElementById('menuUpdate').style.display = tab === 'update' ? 'block' : 'none';
}
document.getElementById('menuBtn').addEventListener('click', function(){ openMenu('mission'); });
document.getElementById('menuClose').addEventListener('click', closeMenu);
document.getElementById('tabMission').addEventListener('click', function(){ showMenuTab('mission'); });
document.getElementById('tabBuildings').addEventListener('click', function(){ showMenuTab('buildings'); });
document.getElementById('tabUpdate').addEventListener('click', function(){ showMenuTab('update'); });

/* ---------- self-update: GitHub releases/latest. Startup check is
   silent unless a newer version exists and was not dismissed; Menu >
   Update checks manually. v0.4.0: when the Android shell bridge is
   present and the release carries a www zip + update manifest, the
   update downloads and applies INSIDE the app (progress shown, shell
   verifies SHA-256, swaps bundle, reloads, rolls back if the new
   bundle fails to ping). Plain browser / old shell: APK download. --- */
var updateInfo = null;   // { version, apkUrl, zipUrl, manifestUrl, pageUrl }
function cmpVersion(a, b){
  var pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (var i = 0; i < 3; i++){
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}
function checkForUpdate(){
  return fetch('https://api.github.com/repos/' + UPDATE_REPO + '/releases/latest',
               { headers: { 'Accept': 'application/vnd.github+json' } })
    .then(function(r){
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function(rel){
      var latest = String(rel.tag_name || '').replace(/^v/, '');
      var assets = rel.assets || [];
      var apk = assets.filter(function(a){
        return /\.apk$/i.test(a.name || '');
      })[0];
      var zip = assets.filter(function(a){
        return /-www-v.*\.zip$/i.test(a.name || '');
      })[0];
      var manifest = assets.filter(function(a){
        return /update-manifest\.json$/i.test(a.name || '');
      })[0];
      updateInfo = {
        version: latest,
        apkUrl: apk ? apk.browser_download_url : rel.html_url,
        zipUrl: zip ? zip.browser_download_url : null,
        zipSize: zip ? zip.size : 0,
        manifestUrl: manifest ? manifest.browser_download_url : null,
        pageUrl: rel.html_url,
        forceApk: false
      };
      return updateInfo;
    });
}
function openUpdateDownload(){
  if (!updateInfo) return;
  var url = updateInfo.apkUrl || updateInfo.pageUrl;
  var w = window.open(url, '_blank');
  if (!w) location.href = url;   // WebView: shell sends http(s) external
}
function canInAppUpdate(){
  return !!(SHELL && SHELL.applyUpdate && updateInfo &&
            updateInfo.manifestUrl && updateInfo.zipUrl &&
            !updateInfo.forceApk);
}
var inAppUpdating = false;
function startInAppUpdate(){
  if (!canInAppUpdate() || inAppUpdating) return;
  inAppUpdating = true;
  document.getElementById('updateBanner').style.display = 'block';
  document.getElementById('updBannerTitle').textContent =
    '⬇️ Updating to v' + updateInfo.version + ' inside the app…';
  document.getElementById('updBannerText').textContent = 'Starting…';
  document.getElementById('updBannerNow').disabled = true;
  document.getElementById('updBannerLater').disabled = true;
  var status = document.getElementById('updStatus');
  status.className = 'status';
  status.innerHTML = '<span class="spinner"></span>Updating inside the app…';
  document.getElementById('updNowBtn').disabled = true;
  SHELL.applyUpdate(updateInfo.manifestUrl);
}
/* shell callbacks during download/verify/swap (native reloads on success) */
window.__rocketeryUpdateProgress = function(pct, stage){
  document.getElementById('updBannerText').textContent =
    stage + ' (' + pct + '%)';
  var status = document.getElementById('updStatus');
  status.className = 'status';
  status.innerHTML = '<span class="spinner"></span>' +
    stage.replace(/</g, '&lt;') + ' (' + pct + '%)';
};
window.__rocketeryUpdateError = function(msg){
  inAppUpdating = false;
  if (updateInfo) updateInfo.forceApk = true;   // offer APK route instead
  document.getElementById('updBannerTitle').textContent =
    '⚠️ In-app update failed';
  document.getElementById('updBannerText').textContent = msg +
    ' You can still download the APK and install it over this version.';
  var now = document.getElementById('updBannerNow');
  now.textContent = 'Download APK instead';
  now.disabled = false;
  document.getElementById('updBannerLater').disabled = false;
  var status = document.getElementById('updStatus');
  status.className = 'status err';
  status.textContent = '⚠️ ' + msg;
  var nowBtn = document.getElementById('updNowBtn');
  nowBtn.textContent = 'Download APK instead';
  nowBtn.disabled = false;
  nowBtn.style.display = 'block';
};
function showUpdateBanner(){
  if (!updateInfo) return;
  document.getElementById('updBannerTitle').textContent =
    '🚀 Update available: v' + updateInfo.version;
  var now = document.getElementById('updBannerNow');
  if (canInAppUpdate()){
    var kb = updateInfo.zipSize
      ? ' (~' + Math.round(updateInfo.zipSize / 1024) + ' KB)' : '';
    document.getElementById('updBannerText').textContent =
      'You are on v' + APP_VERSION + '. Update inside the app' + kb +
      ' — no reinstall, your save stays.';
    now.textContent = 'Update inside app';
  } else {
    document.getElementById('updBannerText').textContent =
      'You are on v' + APP_VERSION + '. Download the new APK and install it ' +
      'over this version — your save stays.';
    now.textContent = 'Update now';
  }
  document.getElementById('updateBanner').style.display = 'block';
}
function hideUpdateBanner(){
  document.getElementById('updateBanner').style.display = 'none';
}
document.getElementById('updBannerNow').addEventListener('click', function(){
  if (canInAppUpdate()){ startInAppUpdate(); return; }
  hideUpdateBanner(); openUpdateDownload();
});
document.getElementById('updBannerLater').addEventListener('click', function(){
  hideUpdateBanner();
  if (updateInfo){
    try { localStorage.setItem('rocketery3d-dismissed-update', updateInfo.version); }
    catch (e) {}
  }
});
document.getElementById('updCurVer').textContent = 'v' + APP_VERSION;
(function shellVersionLine(){
  var el = document.getElementById('updShellVer');
  if (!el) return;
  if (SHELL && SHELL.shellVersion){
    try {
      el.textContent = 'App shell v' + SHELL.shellVersion() +
        ' · game bundle v' + SHELL.bundleVersion() +
        ' — updates apply inside the app, no reinstall.';
      var reset = document.getElementById('updResetBtn');
      if (reset && SHELL.resetBundle &&
          SHELL.bundleVersion() !== SHELL.shellVersion()){
        reset.style.display = 'block';
        reset.addEventListener('click', function(){
          if (confirm('Reset the game bundle to the version built into ' +
                      'the app? Your save stays.')) SHELL.resetBundle();
        });
      }
      return;
    } catch (e) { /* fall through */ }
  }
  el.textContent = 'Browser version — updates download the APK.';
})();
document.getElementById('updNowBtn').addEventListener('click', function(){
  if (canInAppUpdate()){ startInAppUpdate(); return; }
  openUpdateDownload();
});
document.getElementById('updCheckBtn').addEventListener('click', function(){
  var status = document.getElementById('updStatus');
  var checkBtn = document.getElementById('updCheckBtn');
  var nowBtn = document.getElementById('updNowBtn');
  checkBtn.disabled = true;
  nowBtn.style.display = 'none';
  status.className = 'status';
  status.innerHTML = '<span class="spinner"></span>Checking GitHub for the latest release…';
  checkForUpdate().then(function(info){
    checkBtn.disabled = false;
    if (cmpVersion(info.version, APP_VERSION) > 0){
      status.className = 'status new';
      status.textContent = '🎉 New version v' + info.version + ' is available ' +
        '(you have v' + APP_VERSION + ').' +
        (canInAppUpdate()
          ? ' It updates inside the app — no reinstall.'
          : ' Download the APK and install it over this version.');
      nowBtn.textContent = canInAppUpdate() ? 'Update inside app' : 'Update now';
      nowBtn.disabled = false;
      nowBtn.style.display = 'block';
    } else {
      status.className = 'status ok';
      status.textContent = '✅ You are up to date (v' + APP_VERSION + ').';
    }
  }).catch(function(){
    checkBtn.disabled = false;
    status.className = 'status err';
    status.textContent = '⚠️ Could not check — no connection or GitHub unreachable. ' +
      'The game works fully offline; try again later.';
  });
});
setTimeout(function(){   // quiet startup check; only speaks if newer + not dismissed
  checkForUpdate().then(function(info){
    var dismissed = null;
    try { dismissed = localStorage.getItem('rocketery3d-dismissed-update'); } catch (e) {}
    if (cmpVersion(info.version, APP_VERSION) > 0 && dismissed !== info.version)
      showUpdateBanner();
  }).catch(function(){ /* offline: stay silent */ });
}, 3000);

var toastTimer = null;
function toast(msg){
  var el = document.getElementById('toast');
  el.innerHTML = msg; el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.style.display = 'none'; }, 2600);
}

var minimap = document.getElementById('minimap').getContext('2d');
function drawMinimap(){
  var S = 104, cell = S / GRID;
  minimap.fillStyle = '#77a95c'; minimap.fillRect(0, 0, S, S);
  DEPOSITS.forEach(function(d){
    minimap.fillStyle = RES_BY_ID[d.res].css;
    minimap.fillRect(d.x * cell, d.y * cell, cell, cell);
  });
  minimap.fillStyle = '#8a6a45';   // stockpile pad
  minimap.fillRect(HQ.x * cell, HQ.y * cell, HQ.w * cell, HQ.h * cell);
  state.buildings.forEach(function(b){
    var def = BLD_BY_ID[b.type];
    minimap.fillStyle = '#' + def.color.toString(16).padStart(6, '0');
    minimap.fillRect(b.x * cell, b.y * cell, def.w * cell, def.h * cell);
  });
  minimap.fillStyle = '#ffb300';
  minimap.beginPath();
  agents.forEach(function(a){
    minimap.beginPath();
    minimap.arc((a.tile.x + 0.5) * cell, (a.tile.y + 0.5) * cell, 3, 0, Math.PI * 2);
    minimap.fill();
  });
  minimap.fill();
  var vx = (camTarget.x / TILE + GRID / 2) * cell, vy = (camTarget.z / TILE + GRID / 2) * cell;
  minimap.strokeStyle = 'rgba(255,255,255,0.9)'; minimap.lineWidth = 1.5;
  minimap.strokeRect(vx - 13, vy - 13, 26, 26);
}

/* ---------- placement: green preview on free tiles, red on blocked ---- */
var placeBar = document.getElementById('placeBar');
var placeMsg = document.getElementById('placeMsg');
var placeOk = document.getElementById('placeOk');
var previewBox = null;
function startPlacing(def){
  if (buildingDone(def)){ toast('☑ ' + def.name + ' already built'); return; }
  if (buildingLocked(def)){
    toast('🔒 Build the ' + BLD_BY_ID[def.requires].name + ' first'); return;
  }
  cancelPlacing();
  if (state.res.iron < def.cost){
    toast('Need ' + def.cost + ' iron — gather more first');
  }
  placing = { def:def, x:9, y:9, valid:false, ghost:buildingMesh(def, true) };
  scene.add(placing.ghost);
  previewBox = new THREE.Mesh(
    new THREE.BoxGeometry(def.w * TILE, 0.14, def.h * TILE),
    new THREE.MeshBasicMaterial({ color:0x2ecc71, transparent:true, opacity:0.45, depthWrite:false }));
  scene.add(previewBox);
  placeBar.style.display = 'flex';
  document.body.classList.add('placing');
  movePreview(9, 9);
  refreshBuildCards();
}
function movePreview(x, y){
  if (!placing) return;
  var def = placing.def;
  placing.x = Math.max(0, Math.min(GRID - def.w, x));
  placing.y = Math.max(0, Math.min(GRID - def.h, y));
  placing.clears = sceneryInRect(placing.x, placing.y, def.w, def.h).length;
  placing.valid = rectPlaceable(placing.x, placing.y, def.w, def.h) && state.res.iron >= def.cost &&
    !buildingLocked(def) && !buildingDone(def);
  var cx = tileCenter(placing.x) + (def.w - 1) * TILE / 2;
  var cz = tileCenter(placing.y) + (def.h - 1) * TILE / 2;
  placing.ghost.position.set(cx, 0, cz);
  previewBox.position.set(cx, 0.08, cz);
  previewBox.material.color.setHex(placing.valid ? 0x2ecc71 : 0xe74c3c);
  placeMsg.innerHTML = def.icon + ' ' + def.name + ' — ' +
    (state.res.iron < def.cost ? 'need ' + def.cost + ' iron'
     : placing.valid ? 'tap Place to build' +
         (placing.clears ? ' · clears 🌲🪨 ×' + placing.clears : '')
       : 'blocked — building, deposit or stockpile there');
  placeOk.disabled = !placing.valid;
}
function disposePreview(obj){
  /* v0.5.3: ghost geometry/materials are made fresh per placement —
     dispose them instead of leaking a building's worth per preview */
  obj.traverse(function(o){
    if (o.geometry) o.geometry.dispose();
    if (o.material){
      if (o.material.map) o.material.map.dispose();
      o.material.dispose();
    }
  });
}
function cancelPlacing(){
  if (placing){ scene.remove(placing.ghost); disposePreview(placing.ghost); placing = null; }
  if (previewBox){ scene.remove(previewBox); disposePreview(previewBox); previewBox = null; }
  placeBar.style.display = 'none';
  document.body.classList.remove('placing');
}
placeOk.addEventListener('click', function(){
  if (!placing || !placing.valid) return;
  var def = placing.def;
  state.res.iron -= def.cost;
  var b = { type:def.id, x:placing.x, y:placing.y };
  var clearedCount = clearSceneryInRect(b.x, b.y, def.w, def.h);
  state.buildings.push(b);
  markRect(b.x, b.y, def.w, def.h, 'building');
  placeBuildingMesh(b);
  cancelPlacing(); save(true); // placement: big event, write now
  agents.forEach(function(a){
    /* unit standing on the footprint: step out to the nearest free tile */
    if (a.tile.x >= b.x && a.tile.x < b.x + def.w &&
        a.tile.y >= b.y && a.tile.y < b.y + def.h){
      var spot = null;
      for (var rad = 1; rad <= GRID && !spot; rad++)
        for (var dy = -rad; dy <= rad && !spot; dy++)
          for (var dx = -rad; dx <= rad && !spot; dx++){
            var nx = a.tile.x + dx, ny = a.tile.y + dy;
            if (inGrid(nx, ny) && !occupied[key(nx, ny)]) spot = { x:nx, y:ny };
          }
      if (spot){
        a.tile = spot; a.path = []; a.pathI = 0;
        a.group.position.x = tileCenter(spot.x);
        a.group.position.z = tileCenter(spot.y);
        if (a.mode === 'toPoint') a.mode = 'idle';
      }
    }
    if (a.mode === 'toDeposit' && a.target) routeAgent(a, a.target);
    else if (a.mode === 'toBase'){
      var p = bfsPath(a.tile.x, a.tile.y, hqGoal);
      if (p){ a.path = p; a.pathI = 1; }
    } else if (a.mode === 'toPoint' && a.path &&
        a.path.some(function(wp){ return wp.x >= b.x && wp.x < b.x + def.w &&
                                         wp.y >= b.y && wp.y < b.y + def.h; })){
      var dest = a.path[a.path.length - 1];
      if (!directUnitTo(a, dest.wx !== undefined ? dest.wx : tileCenter(dest.x),
                             dest.wz !== undefined ? dest.wz : tileCenter(dest.y)))
        a.mode = 'idle';
    }
  });
  refreshHUD(); refreshBuildCards(); refreshObjectives();
  if (window.ProgramSync) window.ProgramSync();
  toast(def.icon + ' ' + def.name + ' built' +
    (clearedCount ? ' (cleared 🌲🪨 ×' + clearedCount + ')' : '') +
    ' — unlocks: ' + def.unlocks);
  if (OBJECTIVES.every(function(o){ return o.done(); }))
    toast('🏆 Base complete! Next milestone: stacking & launch');
});
document.getElementById('placeCancel').addEventListener('click', function(){
  cancelPlacing(); refreshBuildCards();
});

/* ---------- selection panel ---------- */
var panel = document.getElementById('panel');
var selected = null;   // { kind:'deposit'|'building'|'hq', ref }
var ring = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.4, 32),
  new THREE.MeshBasicMaterial({ color:0xffb300, side:THREE.DoubleSide, depthWrite:false }));
ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.visible = false;
scene.add(ring);
function selectTile(tx, ty){
  selected = null; ring.visible = false;
  var dep = DEPOSITS.filter(function(d){ return d.x === tx && d.y === ty; })[0];
  if (dep) selected = { kind:'deposit', ref:dep };
  else if (tx >= HQ.x && tx < HQ.x + HQ.w && ty >= HQ.y && ty < HQ.y + HQ.h)
    selected = { kind:'hq', ref:HQ };
  else {
    var b = state.buildings.filter(function(bb){
      var def = BLD_BY_ID[bb.type];
      return tx >= bb.x && tx < bb.x + def.w && ty >= bb.y && ty < bb.y + def.h;
    })[0];
    if (b) selected = { kind:'building', ref:b };
  }
  if (selected){
    ring.position.x = tileCenter(tx); ring.position.z = tileCenter(ty);
    ring.visible = true;
  }
  refreshPanel();
}
function refreshPanel(){
  if (!selected){ panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  if (selected.kind === 'deposit'){
    var d = selected.ref, r = RES_BY_ID[d.res];
    var amt = d.amount === Infinity ? 'bottomless (anti-softlock)' : Math.floor(d.amount) + ' left';
    var assignedHere = agents.filter(function(a){ return a.assignId === d.id; });
    var active = assignedHere.length > 0;
    panel.innerHTML = '<h3>' + r.icon + ' ' + r.name + ' deposit</h3>' +
      '<p>' + amt + ' · human carries 4, truck 8 per trip' +
      (state.mining.robots.indexOf(d.id) >= 0 ? ' · <b>robot miner drilling here</b>' : '') +
      (active ? ' · <b>' + assignedHere.map(unitName).join(', ') +
                ' gathering here</b>' : '') + '</p>' +
      '<button class="btn" id="sendBtn"' + (d.amount <= 0 ? ' disabled' : '') + '>Send gatherers</button> ' +
      '<button class="btn ghost" id="closeBtn">Close</button>';
    document.getElementById('sendBtn').addEventListener('click', function(){ sendGatherers(d); });
  } else if (selected.kind === 'hq'){
    var stockLine = RES.map(function(r){
      return r.icon + ' ' + r.name + ' <b>' + Math.floor(state.res[r.id]) + '</b>';
    }).join(' · ');
    panel.innerHTML = '<h3>📦 Stockpile (base camp)</h3><p>' + stockLine + '</p><p>' +
      (hasBuilding('hq')
        ? 'Your gatherers unload at the HQ building; the piles here grow ' +
          'with everything in stock.'
        : 'Miners and trucks unload here until you build the HQ building ' +
          '(after the Mining depot). Watch the piles grow with every load.') + '</p>' +
      '<button class="btn" id="homeBtn">Send miner home</button> ' +
      '<button class="btn ghost" id="closeBtn">Close</button>';
    document.getElementById('homeBtn').addEventListener('click', function(){ directMinerHome(); });
  } else {
    var def = BLD_BY_ID[selected.ref.type];
    panel.innerHTML = '<h3>' + def.icon + ' ' + def.name + '</h3>' +
      '<p>Unlocks: ' + def.unlocks + '.' +
      (def.id === 'hq'
        ? '<br>Your gatherers unload resources here now. Stock piles grow on the base camp stockpile pad.'
        : '<br>Staffing and production arrive in the next milestone.') + '</p>' +
      '<button class="btn ghost" id="closeBtn">Close</button>';
  }
  document.getElementById('closeBtn').addEventListener('click', function(){
    selected = null; ring.visible = false; refreshPanel();
  });
}

/* ---------- unit selection: pick one miner/truck, assign its mine ------
   Tap a unit (or its button in the unit bar) to pick it; then tap a
   deposit to assign THAT unit to gather that mine. Different units can
   work different mines at the same time. Tap ground: picked unit moves
   there and idles (assignment cleared). No unit picked: old behaviour —
   tap deposit sends all gatherers, tap ground moves the lead miner. */
var selectedUnit = null;
var unitRing = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.95, 32),
  new THREE.MeshBasicMaterial({ color:0x00c853, side:THREE.DoubleSide, depthWrite:false }));
unitRing.rotation.x = -Math.PI / 2; unitRing.position.y = 0.08;
unitRing.visible = false;
scene.add(unitRing);
function unitStatus(a){
  var dep = a.assignId && depositById(a.assignId);
  if (dep) return 'gathering ' + RES_BY_ID[dep.res].name;
  if (a.mode === 'toPoint') return 'moving';
  if (a.mode === 'toBase' || a.mode === 'unloading') return 'hauling home';
  return 'idle';
}
function refreshUnitChip(){
  var chip = document.getElementById('unitChip');
  if (!chip) return;
  if (!selectedUnit){ chip.style.display = 'none'; return; }
  chip.style.display = 'block';
  chip.innerHTML = '<b>' + A.icons[selectedUnit.kind] + ' ' +
    unitName(selectedUnit) + '</b> — ' + unitStatus(selectedUnit) +
    ' · tap a mine to assign · tap ground to move ' +
    '<button class="btn ghost" id="unitDeselect">✕</button>';
  document.getElementById('unitDeselect').addEventListener('click', function(){
    selectUnit(null);
  });
}
var unitBarSig = '';
function refreshUnitBar(){
  var bar = document.getElementById('unitBar');
  if (!bar) return;
  var sig = agents.map(function(a){
    return a.kind + a.index + (a === selectedUnit ? '*' : ''); }).join(',');
  if (sig === unitBarSig) return;
  unitBarSig = sig;
  bar.innerHTML = '';
  agents.forEach(function(a){
    var b = document.createElement('button');
    b.className = 'unitBtn' + (a === selectedUnit ? ' sel' : '');
    b.innerHTML = A.icons[a.kind] + ' ' + (a.index + 1);
    b.title = 'Pick ' + unitName(a);
    b.addEventListener('click', function(){
      selectUnit(a === selectedUnit ? null : a);
    });
    bar.appendChild(b);
  });
}
function selectUnit(a){
  selectedUnit = a;
  unitRing.visible = !!a;
  if (a){
    unitRing.position.x = a.group.position.x;
    unitRing.position.z = a.group.position.z;
    toast(A.icons[a.kind] + ' ' + unitName(a) + ' picked — tap a mine to assign it');
  }
  refreshUnitBar(); refreshUnitChip();
}
function pickUnitAt(clientX, clientY){
  var best = null, bestD = 46;   // generous touch radius, px
  agents.forEach(function(a){
    var v = new THREE.Vector3(a.group.position.x, 0.8, a.group.position.z)
      .project(camera);
    var sx = (v.x + 1) / 2 * window.innerWidth;
    var sy = (1 - v.y) / 2 * window.innerHeight;
    var d = Math.hypot(sx - clientX, sy - clientY);
    if (d < bestD){ bestD = d; best = a; }
  });
  return best;
}

/* ---------- pointer input: drag pan, pinch zoom, tap select -----------
   Pointer Events unify mouse/touch; CSS touch-action:none stops the
   browser stealing the gesture (scroll / double-tap zoom / pointercancel). */
var pointers = new Map();
var downAt = null, downTime = 0, pinchDist = 0, dragged = false;
var raycaster = new THREE.Raycaster();
var groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pickTile(clientX, clientY){
  var ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1,
                              -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  var hit = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(groundPlane, hit)) return null;
  return { x:worldToTile(hit.x), y:worldToTile(hit.z), wx:hit.x, wz:hit.z };
}
var el = renderer.domElement;
el.addEventListener('pointerdown', function(ev){
  el.setPointerCapture(ev.pointerId);
  pointers.set(ev.pointerId, { x:ev.clientX, y:ev.clientY });
  if (pointers.size === 1){ downAt = { x:ev.clientX, y:ev.clientY };
    downTime = performance.now(); dragged = false; }
  if (pointers.size === 2){
    var p = Array.from(pointers.values());
    pinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    dragged = true; // a pinch is never a tap
  }
});
el.addEventListener('pointermove', function(ev){
  if (!pointers.has(ev.pointerId)) return;
  var prev = pointers.get(ev.pointerId);
  pointers.set(ev.pointerId, { x:ev.clientX, y:ev.clientY });
  if (pointers.size === 2){
    var p = Array.from(pointers.values());
    var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    if (pinchDist > 0) camDist = clamp(camDist * pinchDist / d, 26, 78);
    pinchDist = d; applyCamera(); return;
  }
  if (pointers.size !== 1 || !downAt) return;
  if (Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 9) dragged = true;
  if (!dragged) return;
  if (placing){
    var t = pickTile(ev.clientX, ev.clientY);
    if (t) movePreview(t.x - Math.floor(placing.def.w / 2), t.y - Math.floor(placing.def.h / 2));
    return;
  }
  var scale = camDist / window.innerHeight * 1.9;
  var viewCx = (window.Moon && window.Moon.view() === 'moon') ? 400 : 0;
  camTarget.x = clamp(camTarget.x - (ev.clientX - prev.x) * scale,
                      viewCx - WORLD / 2, viewCx + WORLD / 2);
  camTarget.z = clamp(camTarget.z - (ev.clientY - prev.y) * scale * 1.25, -WORLD / 2, WORLD / 2);
  applyCamera();
});
function endPointer(ev){
  /* tap = small movement AND short press; anything else is camera drag */
  var wasTap = pointers.size === 1 && !dragged && downAt &&
               performance.now() - downTime < 500;
  pointers.delete(ev.pointerId);
  if (pointers.size < 2) pinchDist = 0;
  if (wasTap){
    var t = pickTile(ev.clientX, ev.clientY);
    if (t && window.Moon && window.Moon.view() === 'moon' && !placing){
      window.Moon.tap(t.wx, t.wz);
    } else if (t && inGrid(t.x, t.y)){
      if (placing) movePreview(t.x - Math.floor(placing.def.w / 2),
                               t.y - Math.floor(placing.def.h / 2));
      else {
        var dep = DEPOSITS.filter(function(d){
          return d.x === t.x && d.y === t.y; })[0];
        var unit = pickUnitAt(ev.clientX, ev.clientY);
        if (unit && unit !== selectedUnit && !dep){
          selectUnit(unit);                     // tap a unit = pick it
          selected = null; ring.visible = false; refreshPanel();
        } else if (dep){
          selectTile(t.x, t.y);
          if (selectedUnit) assignUnit(selectedUnit, dep);  // its own mine
          else sendGatherers(dep);              // nobody picked: everyone
        } else {
          selectTile(t.x, t.y);
          if (selected && selected.kind === 'hq')
            directUnitHome(selectedUnit || leadMiner());
          else if (!selected)
            directUnitTo(selectedUnit || leadMiner(), t.wx, t.wz);
        }
      }
    }
  }
  if (pointers.size === 0) downAt = null;
}
el.addEventListener('pointerup', endPointer);
el.addEventListener('pointercancel', function(ev){
  pointers.delete(ev.pointerId); pinchDist = 0; downAt = null;
});
el.addEventListener('wheel', function(ev){
  ev.preventDefault();
  camDist = clamp(camDist * (ev.deltaY > 0 ? 1.1 : 0.9), 26, 78);
  applyCamera();
}, { passive:false });
function clamp(v, lo, hi){ return Math.max(lo, Math.min(hi, v)); }

/* ---------- main loop ---------- */
var last = performance.now(), fpsFrames = 0, fpsTime = 0, mapTime = 0, slowWindows = 0;
function loop(now){
  requestAnimationFrame(loop);
  var dt = Math.min(0.05, (now - last) / 1000); last = now;
  agents.forEach(function(a){ updateAgent(a, dt, now); });
  updateRobots(dt, now);
  updateStockpile(dt);
  updateClearing(dt);
  if (window.ProgramTick) window.ProgramTick(now, dt);
  if (window.LaunchTick) window.LaunchTick(now, dt);
  if (window.MoonTick) window.MoonTick(now, dt);
  if (ring.visible){ var s = 1 + Math.sin(now / 280) * 0.08; ring.scale.set(s, s, 1); }
  if (destMarker.visible){
    var ds = 1 + Math.sin(now / 220) * 0.18; destRing.scale.set(ds, ds, 1);
    destFlag.position.y = 1.3 + Math.sin(now / 300) * 0.05;
  }
  applyCamera();
  renderer.render(scene, camera);
  fpsFrames++; fpsTime += dt; mapTime += dt;
  if (fpsTime >= 0.5){
    var fpsNow = fpsFrames / fpsTime;
    var chip = document.getElementById('fpsChip');
    if (chip) chip.textContent = Math.round(fpsNow) + ' fps · ' +
      renderer.info.render.calls + ' draws';
    fpsFrames = 0; fpsTime = 0;
    /* adaptive quality: if the GPU can't hold 30 fps, step the pixel
       ratio down (1.5 -> 1.25 -> 1.0) instead of stuttering + BGM crackle */
    if (fpsNow < 30 && pixelCap > 1.01){
      slowWindows++;
      if (slowWindows >= 4){
        slowWindows = 0;
        pixelCap = pixelCap > 1.3 ? 1.25 : 1.0;
        renderer.setPixelRatio(pixelCap);
        renderer.setSize(window.innerWidth, window.innerHeight);
      }
    } else slowWindows = 0;
  }
  if (selectedUnit){
    unitRing.position.x = selectedUnit.group.position.x;
    unitRing.position.z = selectedUnit.group.position.z;
    var us = 1 + Math.sin(now / 240) * 0.1; unitRing.scale.set(us, us, 1);
  }
  if (mapTime >= 0.5){ drawMinimap(); refreshUnitBar(); mapTime = 0; }
}

/* ---------- init ---------- */
refreshHUD(); refreshObjectives(); refreshBuildCards(); drawMinimap();
document.getElementById('currentMission').addEventListener('click', function(){
  document.getElementById('programBtn').click();
});
save(true); // persist migrated envelope
if (state.minedIron === 0 && state.buildings.length === 0)
  setTimeout(function(){
    toast('📦 Empty stockpile — your miner is idle. Tap the ground to move him, tap an iron deposit to mine by hand');
  }, 600);
syncAgents(); syncRobots(); refreshUnitBar(); refreshUnitChip();
/* Fresh start: the human stands idle until directed (his word 2026-12-23).
   Saved per-unit mine assignments resume on load (spawnAgent routes). */

/* small test/inspection surface (also useful for future sync tooling) */
window.RocketeryGame = {
  state:function(){ return state; },
  agents:function(){ return agents.map(function(a){
    return { kind:a.kind, index:a.index, mode:a.mode, assignId:a.assignId,
             tile:{ x:a.tile.x, y:a.tile.y },
             x:a.group.position.x, z:a.group.position.z, cargo:a.cargo,
             cargoRes:a.cargoRes }; }); },
  assignUnit:function(kind, index, depId){
    var a = agents.filter(function(x){
      return x.kind === kind && x.index === index; })[0];
    return assignUnit(a, depositById(depId), true); },
  selectUnit:function(kind, index){
    selectUnit(agents.filter(function(x){
      return x.kind === kind && x.index === index; })[0] || null); },
  selectedUnit:function(){ return selectedUnit
    ? { kind:selectedUnit.kind, index:selectedUnit.index } : null; },
  deposits:function(){ return DEPOSITS; },
  directMinerTo:directMinerTo,
  directMinerHome:directMinerHome,
  dropRect:dropRect,
  stockpile:function(){ return stockPiles.map(function(p){
    return { res:p.res, amount:p.amount, stage:p.stage,
             scale:+p.scale.toFixed(3), target:+p.target.toFixed(3),
             pulse:+p.pulse.toFixed(3), visible:p.heap.visible }; }); },
  refreshStockpile:refreshStockpile,
  scenery:function(){ return scenerySpots.map(function(t){
    return { x:t.x, y:t.y, kind:t.kind, cleared:t.cleared }; }); },
  rectPlaceable:rectPlaceable,
  placing:function(){ return placing ? { x:placing.x, y:placing.y,
    valid:placing.valid, clears:placing.clears || 0, def:placing.def.id } : null; },
  startPlacing:function(id){ startPlacing(BLD_BY_ID[id]); },
  movePreview:movePreview,
  refreshHUD:refreshHUD,
  hasBuilding:hasBuilding,
  sendGatherers:sendGatherers,
  pickTile:pickTile,
  tileCenter:tileCenter,
  camera:function(){ return camera; },
  openMenu:openMenu, closeMenu:closeMenu
};
/* tell the shell this bundle booted OK (cancels update rollback) */
if (SHELL && SHELL.ping){ try { SHELL.ping(APP_VERSION); } catch (e) {} }
requestAnimationFrame(loop);
