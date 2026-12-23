'use strict';
/* Rocketery 3D v0.5 — Moon landing + lunar base (guide Step 7).
   Tanker flights fill the orbital depot (2), the Moon ship refuels in
   orbit, then the player lands the lander in lunar gravity (1.62 m/s²).
   The Moon map lives at x=+400 in the same scene: grey regolith plain,
   craters, ice/titanium/regolith deposits, Earth in the black sky.
   A lunar rover hauls 4/trip to the lander; base buildings are built
   from lunar resources in the Program panel's Moon section. */
(function () {

var MX = 400;                       // moon map origin (world x offset)
var view = 'earth';
var DEPOSITS_M = [
  { id:'ice1',  res:'ice',      x:MX - 16, z:-14 },
  { id:'ice2',  res:'ice',      x:MX + 17, z:12 },
  { id:'ti1',   res:'titanium', x:MX + 15, z:-15 },
  { id:'ti2',   res:'titanium', x:MX - 18, z:10 },
  { id:'reg1',  res:'regolith', x:MX - 9,  z:17 },
  { id:'reg2',  res:'regolith', x:MX + 10, z:18 }
];
var RES_M = { ice:'🧊 Ice', titanium:'⬜ Titanium', regolith:'🌑 Regolith' };
var BASE_COSTS = {
  habitat:  { regolith:20, titanium:10 },
  solar:    { regolith:10, titanium:6 },
  iceDrill: { titanium:8, regolith:8 },
  pad:      { regolith:15 }
};
var BASE_NAMES = { habitat:'Lunar habitat', solar:'Solar array',
                   iceDrill:'Ice drill', pad:'Landing pad' };

/* ---------- moon scene ---------- */
var moonGroup = new THREE.Group();
moonGroup.position.set(0, 0, 0);
scene.add(moonGroup);
(function buildMoon(){
  var groundTex = A.texture('moon');
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(6, 6);
  var ground = new THREE.Mesh(new THREE.PlaneGeometry(56, 56),
    new THREE.MeshLambertMaterial({ map:groundTex, color:0x8f959c }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(MX, -0.02, 0);
  moonGroup.add(ground);
  /* craters: flattened dark rings */
  [[-12,-6,4.5],[13,5,3.4],[-4,13,2.8],[8,-13,2.4],[-17,15,3]].forEach(function(c){
    var ring = new THREE.Mesh(new THREE.TorusGeometry(c[2], 0.5, 7, 26),
      A.material(0x8a8f94));
    ring.rotation.x = Math.PI / 2;
    ring.scale.z = 0.35;
    ring.position.set(MX + c[0], 0.05, c[1]);
    moonGroup.add(ring);
    var floor = new THREE.Mesh(new THREE.CircleGeometry(c[2], 26),
      A.material(0x969ca1));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(MX + c[0], 0.01, c[1]);
    moonGroup.add(floor);
  });
  /* rocks scattered deterministically */
  var seed = 777;
  function rnd(){ seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  for (var i = 0; i < 42; i++){
    var rock = A.make('moonRock');
    var rx = MX + (rnd() - 0.5) * 48, rz = (rnd() - 0.5) * 48;
    if (Math.hypot(rx - MX, rz) < 7) continue;
    rock.position.set(rx, 0, rz);
    rock.rotation.y = rnd() * 6.28;
    rock.scale.setScalar(0.6 + rnd() * 1.1);
    moonGroup.add(rock);
  }
  DEPOSITS_M.forEach(function(d){
    var m = A.make('moon_' + d.res);
    m.position.set(d.x, 0, d.z);
    moonGroup.add(m);
    var label = A.labelSprite(RES_M[d.res].split(' ')[1], '#123a52');
    label.position.set(d.x, 3.1, d.z);
    label.scale.set(5.4, 1.35, 1);
    moonGroup.add(label);
  });
  /* Earth in the black sky + stars */
  var earth = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 16),
    new THREE.MeshBasicMaterial({ color:0x3d7ac2 }));
  earth.position.set(MX - 26, 30, -42);
  moonGroup.add(earth);
  var earthGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    color:0x7db8e8, transparent:true, opacity:0.35, depthWrite:false }));
  earthGlow.position.copy(earth.position);
  earthGlow.scale.set(11, 11, 1);
  moonGroup.add(earthGlow);
  var starGeo = new THREE.BufferGeometry();
  var pts = [];
  for (var s = 0; s < 420; s++){
    var a = rnd() * Math.PI * 2, e = rnd() * 0.9 + 0.08, r = 150;
    pts.push(MX + Math.cos(a) * Math.cos(e) * r,
             Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
  }
  starGeo.setAttribute('position',
    new THREE.Float32BufferAttribute(pts, 3));
  var stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color:0xffffff, size:1.6, sizeAttenuation:false, fog:false }));
  moonGroup.add(stars);
})();

/* base building slots around the lander */
var baseMeshes = {};
function syncBase(){
  var slots = {
    habitat:  { make:function(){ return A.make('habitat'); }, x:MX - 6.5, z:-4, ry:0.5 },
    solar:    { make:function(){ var g = new THREE.Group();
                  [-2.6, 0, 2.6].forEach(function(dx){
                    var p = A.make('solar'); p.position.x = dx; g.add(p); });
                  return g; }, x:MX + 7, z:-5, ry:-0.4 },
    iceDrill: { make:function(){ return A.make('robot'); }, x:MX - 16, z:-11.5, ry:0.8 },
    pad:      { make:function(){ var g = new THREE.Group();
                  var disc = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 0.22, 28),
                    A.material(0x5b666e));
                  disc.position.y = 0.11; g.add(disc);
                  var ringM = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.9, 36),
                    new THREE.MeshBasicMaterial({ color:0xffb300, side:THREE.DoubleSide }));
                  ringM.rotation.x = -Math.PI / 2; ringM.position.y = 0.24; g.add(ringM);
                  return g; }, x:MX, z:0, ry:0 }
  };
  Object.keys(slots).forEach(function(id){
    var built = !!(state.moon.base && state.moon.base[id]);
    if (built && !baseMeshes[id]){
      var m = slots[id].make();
      m.position.set(slots[id].x, id === 'pad' ? 0 : 0, slots[id].z);
      m.rotation.y = slots[id].ry;
      moonGroup.add(m);
      baseMeshes[id] = m;
    }
    if (baseMeshes[id]) baseMeshes[id].visible = built;
  });
  landerMesh.visible = state.moon.landed && !landing;
  if (state.moon.landed)
    landerMesh.position.set(MX, state.moon.base.pad ? 0.22 : 0, 0);
}
var landerMesh = A.make('lander');
landerMesh.scale.setScalar(1.25);
moonGroup.add(landerMesh);
var landerFlame = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.6, 12),
  new THREE.MeshBasicMaterial({ color:0xf28c28, transparent:true, opacity:0.9 }));
landerFlame.rotation.x = Math.PI;
landerFlame.position.y = 0.1;
landerFlame.visible = false;
landerMesh.add(landerFlame);

/* lunar rover: robot miner hauling between deposit and lander */
var rover = { mesh:A.make('robot'), mode:'idle', target:null, cargo:0,
              cargoRes:null, timer:0, heading:0 };
rover.mesh.scale.setScalar(0.9);
rover.mesh.position.set(MX + 3.4, 0, 2.6);
moonGroup.add(rover.mesh);
function roverGo(dep){
  rover.target = dep; rover.mode = 'toDeposit';
  state.moon.roverTarget = dep.id; save();
  toast('🌕 Robot rover → ' + RES_M[dep.res] + ' (no human operator)');
}
function updateRover(dt, now){
  if (!state.moon.landed) { rover.mesh.visible = false; return; }
  rover.mesh.visible = true;
  var beacon = rover.mesh.getObjectByName('beacon');
  if (beacon) beacon.visible = (now % 900) < 550;
  if (rover.mode === 'idle'){
    if (state.moon.roverTarget){
      var d = DEPOSITS_M.filter(function(x){ return x.id === state.moon.roverTarget; })[0];
      if (d) roverGo(d);
    }
    return;
  }
  if (rover.mode === 'loading' || rover.mode === 'unloading'){
    rover.timer -= dt;
    var arm = rover.mesh.getObjectByName('arm');
    if (arm && rover.mode === 'loading')
      arm.position.y = 1.25 + Math.sin(now / 90) * 0.07;
    if (rover.timer > 0) return;
    if (rover.mode === 'loading'){
      rover.cargo = 4; rover.cargoRes = rover.target.res;
      rover.mode = 'toBase';
    } else {
      if (rover.cargo > 0){
        state.moon.res[rover.cargoRes] += rover.cargo;
        state.moon.mined += rover.cargo;
        rover.cargo = 0;
        save(); refreshObjectives();
        if (window.ProgramRefresh) window.ProgramRefresh();
      }
      rover.mode = rover.target ? 'toDeposit' : 'idle';
    }
    return;
  }
  var dest = rover.mode === 'toDeposit'
    ? { x:rover.target.x, z:rover.target.z } : { x:MX + 3.4, z:2.6 };
  var dx = dest.x - rover.mesh.position.x, dz = dest.z - rover.mesh.position.z;
  var dist = Math.hypot(dx, dz), step = 3.1 * dt;
  if (dist < 1.6){
    rover.mode = rover.mode === 'toDeposit' ? 'loading' : 'unloading';
    rover.timer = rover.mode === 'loading' ? 2.4 : 0.9;
    rover.mesh.position.y = 0;
    return;
  }
  rover.mesh.position.x += dx / dist * step;
  rover.mesh.position.z += dz / dist * step;
  rover.mesh.position.y = Math.abs(Math.sin(now / 260)) * 0.16;  // low-g hop
  var want = Math.atan2(dx, dz);
  var diff = want - rover.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  rover.heading += diff * Math.min(1, dt * 5);
  rover.mesh.rotation.y = rover.heading;
}

/* ---------- view toggle ---------- */
var viewBtn = document.createElement('button');
viewBtn.id = 'moonViewBtn';
viewBtn.className = 'btn';
viewBtn.style.cssText = 'position:fixed;right:12px;bottom:86px;z-index:8;' +
  'display:none;border-radius:999px;padding:10px 16px;font-weight:800;' +
  'box-shadow:0 2px 10px rgba(0,0,0,.4)';
document.body.appendChild(viewBtn);
function setView(v){
  view = v;
  moonGroup.visible = v === 'moon';  // zero Moon draw cost on Earth
  if (v === 'moon'){
    camTarget.set(MX, 0, 0); camDist = 52;
    scene.background.set(0x05070f);
    scene.fog.color.set(0x05070f);
    scene.fog.near = 90; scene.fog.far = 260;
    viewBtn.textContent = '🌍 Earth base';
    toast('🌕 Moon — tap a deposit to send the rover');
  } else {
    camTarget.set(0, 0, 0); camDist = 52;
    scene.background.set(0x87b7d9);
    scene.fog.color.set(0x87b7d9);
    scene.fog.near = 90; scene.fog.far = 170;
    viewBtn.textContent = '🌕 Moon base';
  }
  applyCamera();
}
viewBtn.addEventListener('click', function(){
  setView(view === 'moon' ? 'earth' : 'moon');
});
function syncViewBtn(){
  viewBtn.style.display = state.moon.landed && !landing ? 'block' : 'none';
  if (view === 'earth') viewBtn.textContent = '🌕 Moon base';
}

/* ---------- moon landing minigame ---------- */
var landing = null;
var heldM = {};
var hudM = document.createElement('div');
hudM.id = 'flightHud';
hudM.style.display = 'none';
document.body.appendChild(hudM);
var controlsM = document.createElement('div');
controlsM.id = 'flightControls';
controlsM.style.display = 'none';
document.body.appendChild(controlsM);
function bindHoldM(el, name){
  el.addEventListener('pointerdown', function(e){
    e.preventDefault(); heldM[name] = true; el.classList.add('held'); });
  ['pointerup','pointerleave','pointercancel'].forEach(function(ev){
    el.addEventListener(ev, function(){
      heldM[name] = false; el.classList.remove('held'); });
  });
}
function startLanding(){
  landing = { x:-350, y:1800, vx:38, vy:-45, pitch:6, fuel:100,
              warp:1, lastNow:0, hudAt:0 };
  document.body.classList.add('flying');
  setView('moon');
  landerMesh.visible = true;
  controlsM.innerHTML =
    '<div class="cluster">' +
      '<button class="fbtn" id="mTiltL">◀ Tilt</button>' +
      '<button class="fbtn" id="mTiltR">Tilt ▶</button></div>' +
    '<div class="cluster"><button class="fbtn" id="mWarp">⏩ ×1</button></div>' +
    '<div class="cluster"><button class="fbtn go" id="mThrust">🔥 HOLD thrust</button></div>';
  bindHoldM(document.getElementById('mTiltL'), 'tiltL');
  bindHoldM(document.getElementById('mTiltR'), 'tiltR');
  bindHoldM(document.getElementById('mThrust'), 'thrust');
  document.getElementById('mWarp').addEventListener('click', function(){
    landing.warp = landing.warp >= 4 ? 1 : landing.warp * 2;
    this.textContent = '⏩ ×' + landing.warp;
  });
  hudM.style.display = 'block';
  controlsM.style.display = 'flex';
  syncViewBtn();
  toast('🌕 Moon landing — gravity is only 1.62 m/s², she floats. ' +
        'Kill horizontal speed, flare late.');
}
document.addEventListener('keydown', function(e){
  if (!landing) return;
  if (e.key === 'ArrowLeft') heldM.tiltL = true;
  if (e.key === 'ArrowRight') heldM.tiltR = true;
  if (e.key === ' '){ heldM.thrust = true; e.preventDefault(); }
});
document.addEventListener('keyup', function(e){
  if (e.key === 'ArrowLeft') heldM.tiltL = false;
  if (e.key === 'ArrowRight') heldM.tiltR = false;
  if (e.key === ' ') heldM.thrust = false;
});
function finishMoonLanding(ok, L){
  landing = null; heldM = {};
  hudM.style.display = 'none';
  controlsM.style.display = 'none';
  document.body.classList.remove('flying');
  landerFlame.visible = false;
  if (ok){
    state.moon.landed = true;
    state.moon.landings++;
    state.res.iron += 50;
    toast('🌕 TOUCHDOWN! ' + (state.company || 'Your company') +
      ' is on the Moon. Sponsor bonus +50 iron. Tap a deposit — the rover mines.');
  } else {
    toast('💥 Lander crashed (vy ' + Math.round(L.vy) + ' m/s, vx ' +
      Math.round(L.vx) + ' m/s). Refly: 2 tanker flights + Moon ship. ' +
      'Tip: gravity is weak — brake earlier and softer than on Earth.');
    setView('earth');
  }
  syncBase(); syncViewBtn();
  save(); refreshHUD(); refreshObjectives();
  if (window.ProgramRefresh) window.ProgramRefresh();
}
function updateLanding(now, dt){
  var L = landing;
  var realDt = Math.min(0.12, (now - (L.lastNow || now)) / 1000) || dt;
  L.lastNow = now;
  var sdt = Math.min(realDt, 0.06) * L.warp;
  if (heldM.tiltL) L.pitch = Math.max(-24, L.pitch - 26 * sdt);
  if (heldM.tiltR) L.pitch = Math.min(24, L.pitch + 26 * sdt);
  var thrusting = heldM.thrust && L.fuel > 0;
  if (thrusting) L.fuel = Math.max(0, L.fuel - 1.4 * sdt);
  var acc = thrusting ? 9 : 0;
  var pr = L.pitch * Math.PI / 180;
  L.vx += acc * Math.sin(pr) * sdt;
  L.vy += (acc * Math.cos(pr) - 1.62) * sdt;
  L.x += L.vx * sdt; L.y += L.vy * sdt;
  landerFlame.visible = thrusting;
  if (thrusting) landerFlame.scale.set(1, 0.9 + Math.random() * 0.5, 1);
  landerMesh.position.set(MX + L.x * 0.02, Math.max(0, L.y) * 0.011, 0);
  landerMesh.rotation.z = -pr;
  camTarget.set(landerMesh.position.x,
                Math.max(4, landerMesh.position.y + 3), 0);
  if (L.y <= 0){
    var ok = Math.abs(L.vy) <= 6 && Math.abs(L.vx) <= 8 &&
             Math.abs(L.pitch) <= 14 && Math.abs(L.x) <= 160;
    finishMoonLanding(ok, L);
    return;
  }
  if (now - L.hudAt > 120){
    L.hudAt = now;
    hudM.innerHTML =
      '<div class="big">🌕 Moon landing · ' + Math.max(0, Math.round(L.y)) + ' m</div>' +
      '<div>Vertical ' + Math.round(L.vy) + ' m/s (land ≥ −6) · Horizontal ' +
        Math.round(L.vx) + ' m/s · Site ' + Math.round(-L.x) + ' m</div>' +
      '<div class="sub">Pitch ' + Math.round(L.pitch) + '° · Fuel ' +
        Math.round(L.fuel) + '% · gravity 1.62 m/s² — HOLD thrust to brake</div>';
  }
}

/* ---------- base building ---------- */
function buildBase(id){
  if (!state.moon.landed) return toast('Land on the Moon first');
  if (state.moon.base[id]) return toast(BASE_NAMES[id] + ' already built');
  var cost = BASE_COSTS[id];
  var lacking = Object.keys(cost).filter(function(k){
    return state.moon.res[k] < cost[k]; });
  if (lacking.length)
    return toast('Need ' + lacking.map(function(k){
      return cost[k] + ' ' + k + ' (have ' + state.moon.res[k] + ')';
    }).join(', ') + ' — send the rover');
  Object.keys(cost).forEach(function(k){ state.moon.res[k] -= cost[k]; });
  state.moon.base[id] = true;
  toast('🌕 ' + BASE_NAMES[id] + ' built on the Moon');
  syncBase(); save(); refreshObjectives();
  if (window.ProgramRefresh) window.ProgramRefresh();
}

/* ---------- tick ---------- */
var drillTimer = 0;
function moonTick(now, dt){
  if (landing) updateLanding(now, dt);
  updateRover(dt, now);
  if (state.moon.base.iceDrill && state.moon.landed){
    drillTimer -= dt;
    if (drillTimer <= 0){
      drillTimer = 6;
      state.moon.res.ice += 1;
      state.moon.mined += 1;
      save(); refreshObjectives();
    }
  }
  syncViewBtn();
}
window.MoonTick = moonTick;
window.Moon = {
  view:function(){ return view; },
  setView:setView,
  startLanding:startLanding,
  buildBase:buildBase,
  costs:BASE_COSTS, names:BASE_NAMES, resNames:RES_M,
  tap:function(wx, wz){
    var dep = DEPOSITS_M.filter(function(d){
      return Math.hypot(d.x - wx, d.z - wz) < 3.4; })[0];
    if (dep){ roverGo(dep); return; }
    if (Math.hypot(MX - wx, wz) < 5)
      toast('🌕 Lunar base — ice ' + state.moon.res.ice +
        ' · titanium ' + state.moon.res.titanium +
        ' · regolith ' + state.moon.res.regolith +
        '. Build in 🚀 Program > Moon.');
  },
  landing:function(){ return landing; },
  sync:function(){ syncBase(); syncViewBtn(); }
};
moonGroup.visible = false;
syncBase(); syncViewBtn();
})();
