'use strict';
/* Rocketery 3D v0.3 — stacking, rollout, launch, booster landing
   (guide Step 6). Physics uses the researched form — thrust, gravity
   g = g0(R/(R+h))^2, drag 1/2 rho v^2 with rho = 1.225 e^(-h/8500),
   methalox Isp ~330 s — scaled so a flight fits a phone session:
   thrust/time are game-scale, orbit target 50 km / 6.2 km/s horizontal.
   Autopilot-verified: a gradual gravity turn reaches orbit with margin;
   staying vertical or pitching too early does not. */
(function () {

var STACK_COST = { iron:20, nickel:8, chromium:4 };
var STACK_ENGINES = 2, STACK_SECONDS = 45;
var FUEL_LOAD = { methane:30, lox:100 };
var FUEL_SECONDS = 20;

function buildingCenter(type){
  var b = state.buildings.filter(function(x){ return x.type === type; })[0];
  if (!b) return null;
  var def = BLD_BY_ID[type];
  return { x:tileCenter(b.x) + (def.w - 1) * TILE / 2,
           z:tileCenter(b.y) + (def.h - 1) * TILE / 2,
           tileX:b.x, tileY:b.y, def:def };
}
function refreshAll(){
  save(); refreshHUD(); refreshObjectives(); refreshBuildCards();
  if (window.ProgramRefresh) window.ProgramRefresh();
}

/* ---------- rocket visuals ---------- */
var rocketGroup = new THREE.Group(); scene.add(rocketGroup);
var boosterMesh = A.make('booster');
var shipMesh = A.make('ship');
var crawlerMesh = A.make('crawler');
var rocketLabel = null;
boosterMesh.scale.setScalar(0.78);
shipMesh.scale.setScalar(0.78);
shipMesh.position.y = 6.55;
rocketGroup.add(boosterMesh); rocketGroup.add(shipMesh);
crawlerMesh.visible = false;
scene.add(crawlerMesh);
var boosterFlame = boosterMesh.getObjectByName('flame');
var shipFlame = shipMesh.getObjectByName('flame');

function setRocketLabel(){
  if (rocketLabel){ rocketGroup.remove(rocketLabel); rocketLabel = null; }
  var name = (state.company || 'Rocketery') + ' · ' + (state.rocketName || 'Rocket-1');
  rocketLabel = A.labelSprite(name, '#123a52');
  rocketLabel.position.set(0, 14.6, 0);
  rocketLabel.scale.set(7.5, 1.9, 1);
  rocketGroup.add(rocketLabel);
}
function syncRocketVisual(){
  var st = state.rocket.status;
  rocketGroup.visible = st !== 'none' && !flight;
  crawlerMesh.visible = st === 'rolling';
  boosterMesh.visible = true; shipMesh.visible = true;
  boosterMesh.position.set(0, 0, 0); boosterMesh.rotation.set(0, 0, 0);
  shipMesh.position.set(0, 6.55, 0); shipMesh.rotation.set(0, 0, 0);
  rocketGroup.rotation.set(0, 0, 0);
  if (!rocketGroup.visible) return;
  setRocketLabel();
  if (st === 'stacking' || st === 'stacked'){
    var asm = buildingCenter('assembly');
    if (asm) rocketGroup.position.set(asm.x, 0.4, asm.z + 4.6);
    if (st === 'stacking'){
      var p = 1 - Math.max(0, state.rocket.endsAt - Date.now()) /
                  Math.max(1, state.rocket.totalMs);
      shipMesh.visible = p > 0.55;
      boosterMesh.position.y = p < 0.55 ? (p / 0.55 - 1) * 2.2 : 0;
    }
  } else if (st === 'onpad' || st === 'fueling' || st === 'ready'){
    var pad = buildingCenter('pad');
    if (pad) rocketGroup.position.set(pad.x, 0.95, pad.z);
  }
}

/* ---------- stacking / rollout / fueling actions ---------- */
function canAfford(cost){
  return Object.keys(cost).every(function(id){ return state.res[id] >= cost[id]; });
}
function pay(cost){
  Object.keys(cost).forEach(function(id){ state.res[id] -= cost[id]; });
}
var MISSION_EXTRA = { orbit:{}, tanker:{ iron:5 },
                      moon:{ iron:15, silica:6 } };
function missionCost(){
  var c = Object.assign({}, STACK_COST);
  var extra = MISSION_EXTRA[state.rocket.mission || 'orbit'] || {};
  Object.keys(extra).forEach(function(k){ c[k] = (c[k] || 0) + extra[k]; });
  return c;
}
function setMission(m){
  if (state.rocket.status !== 'none') return toast('Mission is locked once stacked');
  state.rocket.mission = m; save();
  if (window.ProgramRefresh) window.ProgramRefresh();
}
function stackRocket(){
  if (state.rocket.status !== 'none') return toast('A rocket already exists');
  var mission = state.rocket.mission || 'orbit';
  if (mission === 'tanker' && state.missions.orbits < 1)
    return toast('Reach orbit once before tanker flights');
  if (mission === 'moon' && state.moon.orbitalFuel < 2)
    return toast('Moon ship needs a full orbital depot: 2 tanker flights first (' +
      state.moon.orbitalFuel + '/2)');
  if (mission === 'moon' && !state.research.engineMk2)
    return toast('Moon ship needs Engine Mk2 research');
  if (!hasBuilding('assembly')) return toast('Build the Assembly building first');
  if (state.staff.engineer < 1) return toast('Hire an engineer to stack the rocket');
  if (state.engines.tested < STACK_ENGINES)
    return toast('Need ' + STACK_ENGINES + ' tested engines (have ' + state.engines.tested + ')');
  var cost = missionCost();
  if (!canAfford(cost)) return toast('Need structure: ' +
    Object.keys(cost).map(function(k){ return cost[k] + ' ' + k; }).join(', '));
  pay(cost);
  state.engines.built -= STACK_ENGINES;
  state.engines.tested -= STACK_ENGINES;
  var ms = Math.max(15000, STACK_SECONDS * 1000 / state.staff.engineer);
  state.rocket = { status:'stacking', endsAt:Date.now() + ms, totalMs:ms, mission:mission };
  toast('🏗️ Stacking ' + (state.rocketName || 'the rocket') + ' in the assembly building…');
  syncRocketVisual(); refreshAll();
}
var rollout = null;
function startRollout(){
  if (state.rocket.status !== 'stacked') return toast('Stack the rocket first');
  if (!hasBuilding('pad')) return toast('Build the Launch pad first');
  var asm = buildingCenter('assembly'), pad = buildingCenter('pad');
  var from = { x:asm.tileX + 1, y:asm.tileY + asm.def.h };
  var path = bfsPath(from.x, from.y, function(x, y){
    return Math.abs(x - (pad.tileX + 1)) + Math.abs(y - (pad.tileY + 1)) <= 2 &&
           !occupied[key(x, y)];
  });
  if (!path) return toast('No road from assembly to pad — buildings block the crawler');
  rollout = { path:path, pathI:1, heading:0 };
  state.rocket.status = 'rolling';
  crawlerMesh.visible = true;
  var start = path[0];
  crawlerMesh.position.set(tileCenter(start.x), 0, tileCenter(start.y));
  rocketGroup.position.set(tileCenter(start.x), 1.55, tileCenter(start.y));
  toast('🚜 Rollout! Crawler carrying ' + (state.rocketName || 'the rocket') + ' to the pad');
  refreshAll();
}
function updateRollout(dt){
  if (!rollout) return;
  if (rollout.pathI >= rollout.path.length){
    rollout = null;
    state.rocket.status = 'onpad';
    crawlerMesh.visible = false;
    toast('✅ Rocket on the pad — load fuel next');
    syncRocketVisual(); refreshAll();
    return;
  }
  var wp = rollout.path[rollout.pathI];
  var tx = tileCenter(wp.x), tz = tileCenter(wp.y);
  var dx = tx - crawlerMesh.position.x, dz = tz - crawlerMesh.position.z;
  var dist = Math.hypot(dx, dz), step = 2.7 * dt;
  if (dist <= step){
    crawlerMesh.position.x = tx; crawlerMesh.position.z = tz;
    rollout.pathI++;
  } else {
    crawlerMesh.position.x += dx / dist * step;
    crawlerMesh.position.z += dz / dist * step;
    var want = Math.atan2(dx, dz);
    var diff = want - rollout.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    rollout.heading += diff * Math.min(1, dt * 4);
    crawlerMesh.rotation.y = rollout.heading;
  }
  rocketGroup.position.set(crawlerMesh.position.x, 1.55, crawlerMesh.position.z);
  rocketGroup.rotation.y = rollout.heading;
}
function fuelRocket(){
  if (state.rocket.status !== 'onpad') return toast('Roll the rocket to the pad first');
  if (state.fuel.methane < FUEL_LOAD.methane || state.fuel.lox < FUEL_LOAD.lox)
    return toast('Need ' + FUEL_LOAD.methane + ' methane + ' + FUEL_LOAD.lox +
      ' LOX (have ' + Math.floor(state.fuel.methane) + ' / ' + Math.floor(state.fuel.lox) + ')');
  state.fuel.methane -= FUEL_LOAD.methane;
  state.fuel.lox -= FUEL_LOAD.lox;
  state.rocket = { status:'fueling', endsAt:Date.now() + FUEL_SECONDS * 1000,
                   totalMs:FUEL_SECONDS * 1000, mission:state.rocket.mission || 'orbit' };
  toast('⛽ Loading methane + LOX…');
  syncRocketVisual(); refreshAll();
}

/* ---------- flight ---------- */
var flight = null;
var hudEl = document.createElement('div'); hudEl.id = 'flightHud';
document.body.appendChild(hudEl);
var controlsEl = document.createElement('div'); controlsEl.id = 'flightControls';
document.body.appendChild(controlsEl);
var reportEl = document.createElement('div'); reportEl.id = 'report';
document.body.appendChild(reportEl);
var held = {};
var clouds = [], smokePool = [];
(function makeSky(){
  for (var i = 0; i < 26; i++){
    var c = new THREE.Sprite(new THREE.SpriteMaterial({
      color:0xffffff, transparent:true, opacity:0.34, depthWrite:false }));
    c.position.set((Math.random() - 0.5) * 90, 10 + Math.random() * 70,
                   (Math.random() - 0.5) * 90);
    c.scale.set(10 + Math.random() * 10, 3.5 + Math.random() * 3, 1);
    c.visible = false;
    clouds.push(c); // v0.5.3: added to scene only during flight
  }
  for (var j = 0; j < 22; j++){
    var s = new THREE.Sprite(new THREE.SpriteMaterial({
      color:0xe8edf0, transparent:true, opacity:0.4, depthWrite:false }));
    s.visible = false; s.userData = { t:Math.random() };
    smokePool.push(s);
  }
})();
function setFlightSprites(on){
  clouds.concat(smokePool).forEach(function(sp){
    if (on){ if (!sp.parent) scene.add(sp); }
    else { sp.visible = false; if (sp.parent) scene.remove(sp); }
  });
}
var landingRing = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.7, 40),
  new THREE.MeshBasicMaterial({ color:0x2ecc71, side:THREE.DoubleSide, depthWrite:false }));
landingRing.rotation.x = -Math.PI / 2; landingRing.position.y = 0.08;
landingRing.visible = false;
scene.add(landingRing);

function bindHold(el, name){
  function on(e){ e.preventDefault(); held[name] = true; el.classList.add('held'); }
  function off(e){ held[name] = false; el.classList.remove('held'); }
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}
function buildControls(){
  controlsEl.innerHTML =
    '<div class="cluster">' +
      '<button class="fbtn" id="tiltL">◀ Tilt</button>' +
      '<button class="fbtn" id="tiltR">Tilt ▶</button>' +
    '</div>' +
    '<div class="cluster">' +
      '<button class="fbtn" id="warpBtn">⏩ ×2</button>' +
      '<button class="fbtn danger" id="sepBtn">Stage sep</button>' +
    '</div>' +
    '<div class="cluster" id="throttleCluster">' +
      '<button class="fbtn" id="thrDown">Throttle −</button>' +
      '<button class="fbtn go" id="thrUp">Throttle +</button>' +
    '</div>' +
    '<div class="cluster" id="landingCluster" style="display:none">' +
      '<button class="fbtn" id="skipBtn">Skip landing</button>' +
      '<button class="fbtn go" id="thrustBtn">🔥 HOLD thrust</button>' +
    '</div>';
  bindHold(document.getElementById('tiltL'), 'tiltL');
  bindHold(document.getElementById('tiltR'), 'tiltR');
  bindHold(document.getElementById('thrustBtn'), 'thrust');
  document.getElementById('thrUp').addEventListener('click', function(){
    if (flight) flight.throttle = Math.min(1.1, flight.throttle + 0.1);
  });
  document.getElementById('thrDown').addEventListener('click', function(){
    if (flight) flight.throttle = Math.max(0.45, flight.throttle - 0.1);
  });
  document.getElementById('sepBtn').addEventListener('click', function(){ stageSep(false); });
  document.getElementById('skipBtn').addEventListener('click', function(){ finishLanding('skipped'); });
  document.getElementById('warpBtn').addEventListener('click', function(){
    if (!flight) return;
    flight.warp = flight.warp >= 4 ? 1 : flight.warp * 2;
    this.textContent = '⏩ ×' + flight.warp;
  });
}
document.addEventListener('keydown', function(e){
  if (!flight) return;
  if (e.key === 'ArrowLeft') held.tiltL = true;
  if (e.key === 'ArrowRight') held.tiltR = true;
  if (e.key === ' '){ held.thrust = true; e.preventDefault(); }
  if (e.key === '+' || e.key === '=') flight.throttle = Math.min(1.1, flight.throttle + 0.1);
  if (e.key === '-') flight.throttle = Math.max(0.45, flight.throttle - 0.1);
});
document.addEventListener('keyup', function(e){
  if (e.key === 'ArrowLeft') held.tiltL = false;
  if (e.key === 'ArrowRight') held.tiltR = false;
  if (e.key === ' ') held.thrust = false;
});

function launchRocket(){
  if (state.rocket.status !== 'ready') return toast('Rocket must be fueled and ready');
  var pad = buildingCenter('pad');
  state.rocket.status = 'launched';
  state.missions.launches++;
  flight = {
    phase:'countdown', count:3.2, t:0, warp:2,
    x:0, y:0, vx:0, vy:0, pitch:0, throttle:1, fuel:85,
    padX:pad ? pad.x : 0, padZ:pad ? pad.z : 0,
    mission:state.rocket.mission || 'orbit',
    maxAlt:0, sepResult:null, boosterResult:null, hudAt:0
  };
  rocketGroup.visible = true;
  rocketGroup.position.set(flight.padX, 0.95, flight.padZ);
  rocketGroup.rotation.set(0, 0, 0);
  shipMesh.visible = true; boosterMesh.visible = true;
  shipMesh.position.set(0, 6.55, 0);
  boosterMesh.position.set(0, 0, 0); boosterMesh.rotation.set(0, 0, 0);
  setRocketLabel();
  if (rocketLabel) rocketLabel.visible = false;
  setFlightSprites(true);
  clouds.forEach(function(c){
    c.visible = true;
    c.position.x = flight.padX + (Math.random() - 0.5) * 90;
    c.position.z = flight.padZ + (Math.random() - 0.5) * 90;
  });
  buildControls();
  document.body.classList.add('flying');
  hudEl.style.display = 'block';
  controlsEl.style.display = 'flex';
  document.getElementById('program').style.display = 'none';
  camDist = 38;
  toast('🚀 Launch sequence started');
  save(true); // launch: big event, write now
  refreshAll();
}
function gravityAt(y){ return 9.81 * Math.pow(6371000 / (6371000 + y), 2); }
function idealPitch(t){ return t < 6 ? 0 : Math.min(80, (t - 6) * 1.2); }

/* ship insertion: simulated at sep, revealed in the report */
function simulateInsertion(x, y, vx, vy){
  var fuel = 45, t = 0, dt = 0.1;
  while (fuel > 0 && t < 240){
    var pitch = Math.min(92, 80 + t * 0.4) * Math.PI / 180;
    var acc = 48 * 0.8 * (80 / (35 + fuel));
    vx += acc * Math.sin(pitch) * dt;
    vy += (acc * Math.cos(pitch) - gravityAt(y)) * dt;
    x += vx * dt; y += vy * dt;
    fuel -= 0.575 * dt; t += dt;
    if (y < 0) break;
  }
  return { alt:y, vx:vx, vy:vy,
           orbit: y >= 50000 && vx >= 6200 && Math.abs(vy) <= 1400 };
}
function stageSep(auto){
  if (!flight || flight.phase !== 'ascent') return;
  if (flight.t < 8 && !auto) return toast('Too early to separate');
  flight.sepResult = simulateInsertion(flight.x, flight.y, flight.vx, flight.vy);
  flight.phase = 'landing';
  flight.land = { x:-420, y:2400, vx:55, vy:-95, pitch:8, fuel:100 };
  flight.warp = 1;
  var wb = document.getElementById('warpBtn');
  if (wb) wb.textContent = '⏩ ×1';
  shipMesh.visible = false;
  boosterFlame.visible = false;
  landingRing.visible = true;
  landingRing.position.x = flight.padX;
  landingRing.position.z = flight.padZ;
  document.getElementById('throttleCluster').style.display = 'none';
  document.getElementById('sepBtn').style.display = 'none';
  document.getElementById('landingCluster').style.display = 'flex';
  toast('🛰️ Stage separation! Ship insertion burn auto — now land the booster');
}
function finishLanding(result){
  if (!flight || flight.phase !== 'landing') return;
  flight.boosterResult = result;
  flight.phase = 'done';
  showReport();
}
function showReport(){
  var sep = flight.sepResult, orbit = !!(sep && sep.orbit);
  var landed = flight.boosterResult === 'landed';
  var mission = flight.mission || 'orbit';
  var moonReady = false;
  if (orbit){
    state.missions.orbits++;
    state.res.iron += 25;
    if (mission === 'tanker'){
      state.moon.tankerFlights++;
      state.moon.orbitalFuel = Math.min(2, state.moon.orbitalFuel + 1);
    }
    if (mission === 'moon'){
      state.moon.orbitalFuel = Math.max(0, state.moon.orbitalFuel - 2);
      moonReady = true;
    }
  }
  if (landed){
    state.missions.boosterLandings++;
    state.engines.built += 1;
    state.engines.tested += 1;
  }
  state.rocket = { status:'none', endsAt:0, totalMs:0, mission:'orbit' };
  var name = (state.company || 'Rocketery') + ' · ' + (state.rocketName || 'Rocket-1');
  reportEl.innerHTML = '<h2>' + (orbit ? '🛰️ Orbit achieved!' : '💥 Mission report') + '</h2>' +
    '<div><b>' + name + '</b></div>' +
    '<div>Max altitude: <b>' + (flight.maxAlt / 1000).toFixed(1) + ' km</b></div>' +
    (sep ? '<div>Ship final: ' + (sep.alt / 1000).toFixed(0) + ' km · horizontal ' +
      (sep.vx / 1000).toFixed(2) + ' km/s</div>' : '') +
    (orbit && mission === 'tanker'
      ? '<div>⛽ Tanker docked — orbital depot ' + state.moon.orbitalFuel +
        '/2' + (state.moon.orbitalFuel >= 2
          ? '. Depot full: the Moon ship can fly!' : '. One more tanker flight.') + '</div>'
      : '') +
    (moonReady
      ? '<div>🌕 Refuelled in orbit and on translunar coast. ' +
        'Next: land the ship on the Moon (gravity 1.62 m/s² — floaty!).</div>'
      : '') +
    '<div>' + (orbit
      ? '✅ Ship in orbit (target 50 km / 6.2 km/s). Sponsor bonus: +25 iron.'
      : '❌ Ship did not reach orbit. Tip: tilt gradually right after liftoff — ' +
        'follow the guidance pitch, separate when booster fuel is empty.') + '</div>' +
    '<div>' + (landed
      ? '✅ Booster landed upright — 1 tested engine recovered.'
      : flight.boosterResult === 'skipped'
        ? '⏭️ Booster landing skipped — booster lost.'
        : '❌ Booster crashed. Tip: kill horizontal speed first, flare late.') + '</div>' +
    '<div class="sub" style="color:#4a6a7a">Launches ' + state.missions.launches +
      ' · Orbits ' + state.missions.orbits +
      ' · Booster landings ' + state.missions.boosterLandings + '</div>' +
    '<p>' + (moonReady
      ? '<button class="btn" id="moonLandBtn">🌕 Begin Moon landing</button> '
      : '') +
    '<button class="btn" id="reportClose">Back to base</button></p>';
  reportEl.style.display = 'block';
  document.getElementById('reportClose').addEventListener('click', endFlight);
  var mlb = document.getElementById('moonLandBtn');
  if (mlb) mlb.addEventListener('click', function(){
    reportEl.style.display = 'none';
    flight = null; held = {};
    setFlightSprites(false);
    landingRing.visible = false;
    if (window.Moon) window.Moon.startLanding();
  });
  hudEl.style.display = 'none';
  controlsEl.style.display = 'none';
  refreshAll();
}
function endFlight(){
  document.body.classList.remove('flying');
  reportEl.style.display = 'none';
  flight = null;
  held = {};
  setFlightSprites(false);
  landingRing.visible = false;
  boosterFlame.visible = false; shipFlame.visible = false;
  scene.background.set(0x87b7d9);
  scene.fog.color.set(0x87b7d9);
  camTarget.set(0, 0, 0); camDist = 52;
  syncRocketVisual();
  refreshAll();
}

var skyLow = new THREE.Color(0x87b7d9), skyHigh = new THREE.Color(0x0b1026);
function flightTick(now, dt){
  /* stacking / fueling timers complete while closed, like Program jobs */
  if (state.rocket.status === 'stacking'){
    syncRocketVisual();
    if (Date.now() >= state.rocket.endsAt){
      state.rocket = { status:'stacked', endsAt:0, totalMs:0, mission:state.rocket.mission || 'orbit' };
      toast('🚀 Rocket stacked — roll it out to the pad');
      syncRocketVisual(); refreshAll();
    }
  }
  if (state.rocket.status === 'fueling' && Date.now() >= state.rocket.endsAt){
    state.rocket = { status:'ready', endsAt:0, totalMs:0, mission:state.rocket.mission || 'orbit' };
    toast('✅ Rocket fueled and ready — LAUNCH when ready (Program panel)');
    syncRocketVisual(); refreshAll();
  }
  if (state.rocket.status === 'rolling'){
    /* wall-clock step: rollout takes the same real time at any fps */
    var rdt = Math.min(0.12, (now - (flightTick.lastRoll || now)) / 1000);
    flightTick.lastRoll = now;
    updateRollout(Math.max(dt, rdt));
  } else flightTick.lastRoll = now;
  if (!flight) return;

  var f = flight;
  var realDt = Math.min(0.12, (now - (f.lastNow || now)) / 1000) || dt;
  f.lastNow = now;
  if (f.phase === 'countdown'){
    f.count -= realDt;
    boosterFlame.visible = f.count < 0.6;
    if (boosterFlame.visible)
      boosterFlame.scale.set(1 + Math.random() * 0.4, 1 + Math.random() * 0.5, 1);
    updateSmoke(now, dt, 1);
    hudEl.innerHTML = '<div class="big">' +
      (f.count > 0.6 ? 'T-' + Math.ceil(f.count) : 'IGNITION!') + '</div>' +
      '<div class="sub">' + (state.rocketName || 'Rocket-1') +
      ' · tilt gradually right after liftoff</div>';
    if (f.count <= 0){ f.phase = 'ascent'; toast('🚀 Liftoff!'); }
    camTarget.set(f.padX, 5, f.padZ);
    return;
  }

  var sdt = Math.min(realDt, 0.06) * f.warp;
  if (f.phase === 'ascent'){
    f.t += sdt;
    if (held.tiltL) f.pitch = Math.max(-10, f.pitch - 16 * sdt);
    if (held.tiltR) f.pitch = Math.min(90, f.pitch + 16 * sdt);
    var burning = f.fuel > 0;
    var mass = 70 + f.fuel + 45;
    var acc = burning ? 48 * f.throttle * (205 / mass) : 0;
    if (burning) f.fuel = Math.max(0, f.fuel - 1.15 * f.throttle * sdt);
    var v = Math.hypot(f.vx, f.vy);
    var rho = 1.225 * Math.exp(-f.y / 8500);
    var drag = 0.0002 * rho * v * v;
    var pr = f.pitch * Math.PI / 180;
    f.vx += (acc * Math.sin(pr) - (v ? drag * f.vx / v : 0)) * sdt;
    f.vy += (acc * Math.cos(pr) - gravityAt(f.y) - (v ? drag * f.vy / v : 0)) * sdt;
    f.x += f.vx * sdt; f.y += f.vy * sdt;
    f.maxAlt = Math.max(f.maxAlt, f.y);
    boosterFlame.visible = burning;
    if (burning)
      boosterFlame.scale.set(0.9 + Math.random() * 0.35,
                             f.throttle * (1 + Math.random() * 0.45), 0.9);
    if (f.fuel <= 0 && burning === false && f.t > 8){
      toast('MECO — booster empty, separating');
      stageSep(true);
      return;
    }
    if (f.y <= 0 && f.t > 2){
      f.sepResult = { alt:0, vx:f.vx, vy:f.vy, orbit:false };
      f.boosterResult = 'crashed';
      f.phase = 'done';
      boosterFlame.visible = false;
      showReport();
      return;
    }
    var visualY = 0.95 + 95 * Math.log10(1 + f.y / 300);
    rocketGroup.position.set(f.padX + Math.min(34, f.x * 0.0012), visualY, f.padZ);
    rocketGroup.rotation.z = -pr;
    camTarget.set(rocketGroup.position.x, visualY + 5, f.padZ);
    scene.background.copy(skyLow).lerp(skyHigh, Math.min(1, f.y / 70000));
    scene.fog.color.copy(scene.background);
    updateSmoke(now, dt, f.y < 2500 ? 1 : 0);
    if (now - f.hudAt > 120){
      f.hudAt = now;
      var ideal = idealPitch(f.t);
      var arrow = f.pitch < ideal - 4 ? 'tilt ▶ more' :
                  f.pitch > ideal + 4 ? '◀ tilt back' : 'on guidance ✓';
      hudEl.innerHTML =
        '<div class="big">' + (f.y / 1000).toFixed(1) + ' km · ' +
          (v / 1000).toFixed(2) + ' km/s</div>' +
        '<div>Horizontal ' + (f.vx / 1000).toFixed(2) + ' km/s · Vertical ' +
          Math.round(f.vy) + ' m/s</div>' +
        '<div class="sub">Pitch ' + Math.round(f.pitch) + '° (guidance ' +
          Math.round(ideal) + '° — ' + arrow + ') · Throttle ' +
          Math.round(f.throttle * 100) + '% · Booster fuel ' +
          Math.round(f.fuel / 85 * 100) + '%</div>';
    }
    return;
  }

  if (f.phase === 'landing'){
    var L = f.land;
    if (held.tiltL) L.pitch = Math.max(-22, L.pitch - 30 * sdt);
    if (held.tiltR) L.pitch = Math.min(22, L.pitch + 30 * sdt);
    var thrusting = held.thrust && L.fuel > 0;
    if (thrusting) L.fuel = Math.max(0, L.fuel - 2.4 * sdt);
    var lacc = thrusting ? 34 : 0;
    var lpr = L.pitch * Math.PI / 180;
    L.vx += lacc * Math.sin(lpr) * sdt;
    L.vy += (lacc * Math.cos(lpr) - 9.81) * sdt;
    L.x += L.vx * sdt; L.y += L.vy * sdt;
    boosterFlame.visible = thrusting;
    if (thrusting)
      boosterFlame.scale.set(0.8, 0.85 + Math.random() * 0.4, 0.8);
    rocketGroup.position.set(f.padX + L.x * 0.02,
                             0.95 + Math.max(0, L.y) * 0.008, f.padZ);
    rocketGroup.rotation.z = -lpr;
    camTarget.set(rocketGroup.position.x,
                  Math.max(5, rocketGroup.position.y + 4), f.padZ);
    scene.background.copy(skyLow).lerp(skyHigh, Math.min(1, L.y / 9000));
    scene.fog.color.copy(scene.background);
    if (L.y <= 0){
      var ok = Math.abs(L.vy) <= 9 && Math.abs(L.vx) <= 12 &&
               Math.abs(L.pitch) <= 16 && Math.abs(L.x) <= 170;
      boosterFlame.visible = false;
      if (!ok) updateSmoke(now, dt, 1);
      finishLanding(ok ? 'landed' : 'crashed');
      return;
    }
    if (now - f.hudAt > 120){
      f.hudAt = now;
      hudEl.innerHTML =
        '<div class="big">Booster landing · ' + Math.max(0, Math.round(L.y)) + ' m</div>' +
        '<div>Vertical ' + Math.round(L.vy) + ' m/s (land ≥ −9) · Horizontal ' +
          Math.round(L.vx) + ' m/s · Pad ' + Math.round(-L.x) + ' m</div>' +
        '<div class="sub">Pitch ' + Math.round(L.pitch) + '° · Landing fuel ' +
          Math.round(L.fuel) + '% · HOLD thrust to brake, tilt to steer</div>';
    }
  }
}
function updateSmoke(now, dt, strength){
  smokePool.forEach(function(s, i){
    if (!strength){ s.visible = false; return; }
    s.visible = true;
    s.userData.t += dt * 0.7;
    if (s.userData.t > 1) s.userData.t = 0;
    var t = s.userData.t, side = i % 2 ? 1 : -1;
    s.position.set(flight.padX + side * (1 + t * 7), 0.7 + t * 2.2,
                   flight.padZ + Math.sin(i * 2.4) * (1 + t * 4));
    s.scale.set(2 + t * 8, 1.6 + t * 5, 1);
    s.material.opacity = 0.42 * (1 - t);
  });
}

window.LaunchTick = flightTick;
window.Launch = {
  stack:stackRocket, rollout:startRollout, fuel:fuelRocket,
  launch:launchRocket, sep:function(){ stageSep(false); },
  setMission:setMission, missionCost:missionCost,
  costs:{ stack:STACK_COST, engines:STACK_ENGINES, fuel:FUEL_LOAD },
  flight:function(){ return flight; },
  sync:syncRocketVisual
};
syncRocketVisual();
})();
