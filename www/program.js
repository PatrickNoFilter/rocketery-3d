'use strict';
/* Rocketery 3D v0.2 — Program: team, research, engines, fuel (guide Step 5,
   minus stacking/rollout which is v0.3). Offline-first: timers are stored
   as endsAt timestamps in the save envelope, so research/production also
   complete while the game is closed. No server, no account. */
(function () {

var HIRE = {
  scientist: { name:'Scientist', asset:'scientist', building:'lab',
    cost:{ iron:15 }, max:3, blurb:'Runs engine research. More scientists = faster research.' },
  engineer: { name:'Engineer', asset:'engineer', building:'workshop',
    cost:{ iron:15 }, max:3, blurb:'Builds/tests engines, runs the fuel plant. More = faster builds.' }
};
var RESEARCH = {
  engineMk1: { name:'Engine Mk1', cost:{ copper:8, silica:6 }, seconds:45,
    spec:'Methalox · Isp ≈330 s sea level · thrust 180 kN (game scale)',
    blurb:'First flight engine. Needs a scientist + science lab.' },
  engineMk2: { name:'Engine Mk2', cost:{ chromium:8, nickel:8 }, seconds:90,
    spec:'Methalox · Isp ≈350 s vacuum · thrust 240 kN (game scale)',
    blurb:'Better alloys, better engine. Needs Mk1 first.' }
};
var ENGINE_COST = { iron:10, nickel:4, chromium:2 };
var ENGINE_SECONDS = 30, TEST_SECONDS = 6;
var FUEL_BATCH = { seconds:8, gas:2, methane:3, lox:10 }; // O/F ≈ 3.3 by mass
var FUEL_CAP = { methane:60, lox:200 };                    // per fuel plant

function resName(id){ return RES_BY_ID[id].name; }
function costText(cost){
  return Object.keys(cost).map(function(id){
    return A.icons[id] + ' ' + cost[id] + ' ' + resName(id) +
      ' <span class="sub">(have ' + Math.floor(state.res[id]) + ')</span>';
  }).join(' · ');
}
function canAfford(cost){
  return Object.keys(cost).every(function(id){ return state.res[id] >= cost[id]; });
}
function pay(cost){
  Object.keys(cost).forEach(function(id){ state.res[id] -= cost[id]; });
}
function fuelPlants(){
  return state.buildings.filter(function(b){ return b.type === 'fuel'; }).length;
}
function refreshAll(){
  save(); refreshHUD(); refreshObjectives(); refreshBuildCards(); renderProgram();
}

/* one of each (his word 2026-12-23): 1 human, 1 truck, 1 robot.
   Existing saves with more keep them; no new ones can be added. */
var MINING = {
  minerCost:{ iron:8 }, minerMax:1,
  truckCost:{ iron:8 }, truckMax:1,
  robotCost:{ iron:12, chromium:6, silica:4 }, robotMax:1
};
function hireMiner(){
  if (!hasBuilding('depot')) return toast('Build the Mining depot first');
  if (state.mining.miners >= MINING.minerMax) return toast('Only one human miner');
  if (!canAfford(MINING.minerCost)) return toast('Need ' + costText(MINING.minerCost));
  pay(MINING.minerCost); state.mining.miners++;
  toast(A.icons.miner + ' Miner hired (' + state.mining.miners + '/' + MINING.minerMax + ')');
  window.MiningSync(); refreshAll();
}
function buildTruck(){
  if (!hasBuilding('depot')) return toast('Build the Mining depot first');
  if (state.mining.trucks >= MINING.truckMax) return toast('Only one mining truck');
  if (!canAfford(MINING.truckCost)) return toast('Need ' + costText(MINING.truckCost));
  pay(MINING.truckCost); state.mining.trucks++;
  toast(A.icons.truck + ' Mining truck built (' + state.mining.trucks + '/' + MINING.truckMax + ')');
  window.MiningSync(); refreshAll();
}
function deployRobot(){
  var dep = window.currentDeposit();
  if (!hasBuilding('depot')) return toast('Build the Mining depot first');
  if (state.staff.engineer < 1) return toast('Hire an engineer to deploy robots');
  if (!dep) return toast('Tap a deposit first — robot deploys there');
  if (state.mining.robots.indexOf(dep.id) >= 0)
    return toast('The robot already drills that deposit');
  if (state.mining.robots.length >= MINING.robotMax){
    /* only one robot: redeploying moves it to the new deposit, free */
    state.mining.robots = [dep.id];
    toast(A.icons.robot + ' Robot miner moved to ' + RES_BY_ID[dep.res].name);
    window.MiningSync(); refreshAll(); return;
  }
  if (!canAfford(MINING.robotCost)) return toast('Need ' + costText(MINING.robotCost));
  pay(MINING.robotCost); state.mining.robots.push(dep.id);
  toast(A.icons.robot + ' Robot miner deployed on ' + RES_BY_ID[dep.res].name);
  window.MiningSync(); refreshAll();
}

/* ---------- actions ---------- */
function hire(role){
  var def = HIRE[role];
  if (!hasBuilding(def.building)) return toast('Build the ' + BLD_BY_ID[def.building].name + ' first');
  if (state.staff[role] >= def.max) return toast('Team full: max ' + def.max + ' ' + def.name.toLowerCase() + 's');
  if (!canAfford(def.cost)) return toast('Need ' + costText(def.cost));
  pay(def.cost); state.staff[role]++;
  toast(A.icons.crew + ' ' + def.name + ' hired (' + state.staff[role] + '/' + def.max + ')');
  syncVisuals(); refreshAll();
}
function startResearch(id){
  var def = RESEARCH[id];
  if (state.research[id]) return;
  if (state.research.active) return toast('Research already running');
  if (!hasBuilding('lab') || state.staff.scientist < 1)
    return toast('Need a science lab + scientist');
  if (id === 'engineMk2' && !state.research.engineMk1)
    return toast('Research Engine Mk1 first');
  if (!canAfford(def.cost)) return toast('Need ' + costText(def.cost));
  pay(def.cost);
  var ms = Math.max(15000, def.seconds * 1000 / state.staff.scientist);
  state.research.active = { id:id, endsAt:Date.now() + ms, totalMs:ms };
  toast(A.icons.science + ' Researching ' + def.name + '…');
  refreshAll();
}
function buildEngine(){
  if (!state.research.engineMk1) return toast('Research Engine Mk1 first');
  if (!hasBuilding('workshop') || state.staff.engineer < 1)
    return toast('Need an engine workshop + engineer');
  if (state.engines.building) return toast('An engine is already being built');
  if (!canAfford(ENGINE_COST)) return toast('Need ' + costText(ENGINE_COST));
  pay(ENGINE_COST);
  var ms = Math.max(12000, ENGINE_SECONDS * 1000 / state.staff.engineer);
  state.engines.building = { endsAt:Date.now() + ms, totalMs:ms };
  toast(A.icons.engine + ' Building engine…');
  refreshAll();
}
function testEngine(){
  if (state.engines.built <= state.engines.tested)
    return toast('Build an untested engine first');
  if (state.engines.testing) return toast('Test-fire already running');
  if (!hasBuilding('workshop') || state.staff.engineer < 1)
    return toast('Need an engine workshop + engineer');
  state.engines.testing = { endsAt:Date.now() + TEST_SECONDS * 1000,
                            totalMs:TEST_SECONDS * 1000 };
  toast('🔥 Test-fire! Stand clear…');
  testFireSound();
  refreshAll();
}
function toggleFuel(){
  if (!state.fuel.producing){
    if (!hasBuilding('fuel')) return toast('Build a fuel plant first');
    if (state.staff.engineer < 1) return toast('Hire an engineer to run the plant');
    if (state.res.gas < FUEL_BATCH.gas)
      return toast('Need natural gas — send the truck to a gas vent');
    state.fuel.producing = true;
    state.fuel.batchEndsAt = Date.now() + FUEL_BATCH.seconds * 1000;
    toast(A.icons.fuel + ' Fuel plant running: gas → methane + LOX');
  } else {
    state.fuel.producing = false;
    toast('Fuel plant stopped');
  }
  refreshAll();
}
function saveNames(){
  var c = document.getElementById('companyInput');
  var r = document.getElementById('rocketInput');
  if (c) state.company = c.value.trim().slice(0, 40);
  if (r) state.rocketName = r.value.trim().slice(0, 40);
  if (state.company && state.rocketName)
    toast('🚀 ' + state.company + ' presents: ' + state.rocketName);
  refreshAll();
}

/* ---------- timers (complete even if the game was closed) ---------- */
function progressOf(job){
  if (!job) return 0;
  var left = job.endsAt - Date.now();
  return Math.max(0, Math.min(1, 1 - left / job.totalMs));
}
function secondsLeft(job){
  return Math.max(0, Math.ceil((job.endsAt - Date.now()) / 1000));
}
var lastPanelRender = 0;
function tick(now, dt){
  var changed = false;
  if (state.research.active && Date.now() >= state.research.active.endsAt){
    var id = state.research.active.id;
    state.research[id] = true; state.research.active = null;
    toast(A.icons.science + ' ' + RESEARCH[id].name + ' researched! ' + RESEARCH[id].spec);
    changed = true;
  }
  if (state.engines.building && Date.now() >= state.engines.building.endsAt){
    state.engines.building = null; state.engines.built++;
    toast(A.icons.engine + ' Engine #' + state.engines.built + ' built — test-fire it');
    changed = true;
  }
  if (state.engines.testing && Date.now() >= state.engines.testing.endsAt){
    state.engines.testing = null; state.engines.tested++;
    toast('✅ Test-fire passed! Engine flight-ready (' +
      state.engines.tested + '/' + state.engines.built + ' tested)');
    changed = true;
  }
  if (state.fuel.producing && Date.now() >= state.fuel.batchEndsAt){
    var capM = FUEL_CAP.methane * Math.max(1, fuelPlants());
    var capL = FUEL_CAP.lox * Math.max(1, fuelPlants());
    if (state.res.gas < FUEL_BATCH.gas){
      state.fuel.producing = false;
      toast('Fuel plant stopped: out of natural gas');
    } else if (state.fuel.methane >= capM && state.fuel.lox >= capL){
      state.fuel.producing = false;
      toast('Fuel storage full');
    } else {
      state.res.gas -= FUEL_BATCH.gas;
      state.fuel.methane = Math.min(capM, state.fuel.methane + FUEL_BATCH.methane);
      state.fuel.lox = Math.min(capL, state.fuel.lox + FUEL_BATCH.lox);
      state.fuel.batchEndsAt = Date.now() + FUEL_BATCH.seconds * 1000;
    }
    changed = true;
  }
  animateVisuals(now, dt);
  if (changed){ syncVisuals(); refreshAll(); }
  else if (panelOpen && now - lastPanelRender > 400){
    lastPanelRender = now; updateProgressDom();
  }
}

/* ---------- test-fire sound (procedural, no audio files) ---------- */
var audioCtx = null;
function testFireSound(){
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    var dur = TEST_SECONDS, sr = audioCtx.sampleRate;
    var buffer = audioCtx.createBuffer(1, sr * dur, sr);
    var data = buffer.getChannelData(0), last = 0;
    for (var i = 0; i < data.length; i++){          // brown-ish rumble
      var white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    var src = audioCtx.createBufferSource(); src.buffer = buffer;
    var filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420;
    var gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.5, audioCtx.currentTime + 0.5);
    gain.gain.setValueAtTime(0.5, audioCtx.currentTime + dur - 0.8);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    src.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
    src.start();
  } catch (e) { /* audio is decoration, never break the game */ }
}

/* ---------- world visuals: crew, engine display, test flame ---------- */
var crewGroup = new THREE.Group(); scene.add(crewGroup);
var engineGroup = new THREE.Group(); scene.add(engineGroup);
var crewMembers = [];
var testFlame = null, smokePuffs = [];

function buildingCenter(type){
  var b = state.buildings.filter(function(x){ return x.type === type; })[0];
  if (!b) return null;
  var def = BLD_BY_ID[type];
  return {
    x: tileCenter(b.x) + (def.w - 1) * TILE / 2,
    z: tileCenter(b.y) + (def.h - 1) * TILE / 2,
    frontZ: tileCenter(b.y) + (def.h - 1) * TILE / 2 + def.h * TILE / 2 + 0.9
  };
}
function syncVisuals(){
  while (crewGroup.children.length) crewGroup.remove(crewGroup.children[0]);
  crewMembers = [];
  function addCrew(role, count, spots){
    for (var i = 0; i < count; i++){
      var spot = spots[i % spots.length];
      if (!spot) continue;
      var m = A.make(HIRE[role].asset);
      m.scale.setScalar(0.92);
      m.userData = { baseX:spot.x + (i - 1) * 1.1, baseZ:spot.frontZ,
                     phase:i * 2.1 + (role === 'engineer' ? 1 : 0) };
      crewGroup.add(m); crewMembers.push(m);
    }
  }
  addCrew('scientist', state.staff.scientist, [buildingCenter('lab')]);
  addCrew('engineer', state.staff.engineer,
    [buildingCenter('workshop'), buildingCenter('fuel')].filter(Boolean));

  while (engineGroup.children.length) engineGroup.remove(engineGroup.children[0]);
  testFlame = null; smokePuffs = [];
  var ws = buildingCenter('workshop');
  if (ws){
    var shown = Math.min(4, state.engines.built);
    for (var i = 0; i < shown; i++){
      var stand = A.make('crate');
      stand.position.set(ws.x - 2.6 + i * 1.7, 0, ws.frontZ + 1.1);
      engineGroup.add(stand);
      var eng = A.make('engine');
      eng.scale.setScalar(0.85);
      eng.position.set(ws.x - 2.6 + i * 1.7, 1.55, ws.frontZ + 1.1);
      engineGroup.add(eng);
    }
    /* test stand beside the workshop */
    var tx = ws.x + 3.4, tz = ws.frontZ + 1.1;
    var frame = A.make('crate'); frame.position.set(tx, 0, tz); engineGroup.add(frame);
    var testEng = A.make('engine');
    testEng.scale.setScalar(1.0); testEng.position.set(tx, 1.9, tz);
    engineGroup.add(testEng);
    testFlame = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.6, 12),
      new THREE.MeshBasicMaterial({ color:0xf2762e, transparent:true, opacity:0.9 }));
    testFlame.rotation.x = Math.PI;
    testFlame.position.set(tx, 0.55, tz);
    testFlame.visible = false;
    engineGroup.add(testFlame);
    for (var j = 0; j < 10; j++){
      var puff = new THREE.Sprite(new THREE.SpriteMaterial({
        color:0xe8edf0, transparent:true, opacity:0.35, depthWrite:false }));
      puff.position.set(tx, 0.4, tz);
      puff.scale.setScalar(1);
      puff.visible = false;
      puff.userData = { t:j / 10, x:tx, z:tz };
      engineGroup.add(puff); smokePuffs.push(puff);
    }
  }
}
function animateVisuals(now, dt){
  crewMembers.forEach(function(m){
    var t = now / 1000 + m.userData.phase;
    m.position.set(m.userData.baseX + Math.sin(t * 0.55) * 0.85,
                   Math.abs(Math.sin(t * 5)) * 0.07,
                   m.userData.baseZ + Math.cos(t * 0.55) * 0.35);
    m.rotation.y = Math.cos(t * 0.55) > 0 ? Math.PI / 2 : -Math.PI / 2;
    if (!m.userData.arms){
      m.userData.arms = [];
      m.traverse(function(o){ if (o.name === 'arm') m.userData.arms.push(o); });
    }
    m.userData.arms.forEach(function(o){ o.rotation.x = Math.sin(t * 5) * 0.55; });
  });
  var testing = !!state.engines.testing;
  if (testFlame){
    testFlame.visible = testing;
    if (testing){
      var flicker = 0.9 + Math.random() * 0.35;
      testFlame.scale.set(flicker, 0.95 + Math.random() * 0.4, flicker);
    }
  }
  smokePuffs.forEach(function(p){
    p.visible = testing;
    if (!testing) return;
    p.userData.t += dt * 0.55;
    if (p.userData.t > 1) p.userData.t = 0;
    var t = p.userData.t;
    p.position.set(p.userData.x + t * 2.6, 0.35 + t * 1.5, p.userData.z + t * 0.7);
    p.scale.setScalar(0.8 + t * 2.6);
    p.material.opacity = 0.38 * (1 - t);
  });
}

/* ---------- Program panel ---------- */
var programEl = document.getElementById('program');
var panelOpen = false;
function progressBar(job, id){
  if (!job) return '';
  return '<div class="prog"><i data-prog="' + id + '" style="width:' +
    Math.round(progressOf(job) * 100) + '%"></i></div>' +
    '<div class="sub" data-progtext="' + id + '">' + secondsLeft(job) + 's left</div>';
}
/* update bars in place: full re-renders would detach buttons mid-tap */
function updateProgressDom(){
  var jobs = { rocket:(state.rocket.status==='stacking'||state.rocket.status==='fueling')?state.rocket:null, research:state.research.active, engine:state.engines.building,
               test:state.engines.testing };
  Object.keys(jobs).forEach(function(id){
    var bar = programEl.querySelector('[data-prog="' + id + '"]');
    var txt = programEl.querySelector('[data-progtext="' + id + '"]');
    if (bar && jobs[id]) bar.style.width = Math.round(progressOf(jobs[id]) * 100) + '%';
    if (txt && jobs[id]) txt.textContent = secondsLeft(jobs[id]) + 's left';
  });
  var fc = programEl.querySelector('[data-fuelcount]');
  if (fc && state.fuel.producing)
    fc.textContent = Math.max(0, Math.ceil((state.fuel.batchEndsAt - Date.now()) / 1000));
}
function row(info, btnHtml){
  return '<div class="row"><div class="info">' + info + '</div>' + btnHtml + '</div>';
}
function actionBtn(id, label, enabled){
  return '<button class="btn" data-action="' + id + '"' +
    (enabled ? '' : ' disabled') + '>' + label + '</button>';
}
/* While a name input is focused, NEVER replace the panel DOM: innerHTML
   re-render destroys the focused input and Android hides the keyboard
   (his v0.4.2 bug — fuel batches re-render every 8 s). Defer the render
   until focus leaves the inputs; progress bars still update in place. */
var pendingProgramRender = false;
function focusedNameInput(){
  var a = document.activeElement;
  return (a && a.tagName === 'INPUT' && programEl.contains(a)) ? a : null;
}
programEl.addEventListener('focusout', function(ev){
  if (!ev.target || ev.target.tagName !== 'INPUT') return;
  var next = ev.relatedTarget;
  if (next && next.tagName === 'INPUT' && programEl.contains(next)) return;
  /* delay so a tap on Save names completes its click before we re-render */
  setTimeout(function(){
    if (pendingProgramRender && !focusedNameInput()) renderProgram();
  }, 350);
});
/* taps/keys inside name inputs must never reach canvas tap/drag handling */
['pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach(function(type){
  programEl.addEventListener(type, function(ev){
    if (ev.target && ev.target.tagName === 'INPUT') ev.stopPropagation();
  }, { passive:true });
});
programEl.addEventListener('keydown', function(ev){
  if (!ev.target || ev.target.tagName !== 'INPUT' || ev.key !== 'Enter') return;
  ev.preventDefault();
  if (ev.target.id === 'companyInput'){
    var r = document.getElementById('rocketInput');
    if (r) r.focus();
  } else {
    saveNames();
    ev.target.blur();
  }
});
function renderProgram(){
  if (!panelOpen) return;
  if (focusedNameInput()){
    pendingProgramRender = true;
    updateProgressDom();
    return;
  }
  pendingProgramRender = false;
  /* preserve unsaved name drafts across re-renders */
  var draftCompany = document.getElementById('companyInput');
  var draftRocket = document.getElementById('rocketInput');
  draftCompany = draftCompany ? draftCompany.value : null;
  draftRocket = draftRocket ? draftRocket.value : null;
  var scroll = programEl.scrollTop;
  var capM = FUEL_CAP.methane * Math.max(1, fuelPlants());
  var capL = FUEL_CAP.lox * Math.max(1, fuelPlants());
  var html = '<div class="programHead"><h2>' + A.icons.pad + ' ' +
    (state.company ? escapeHtml(state.company) : 'Rocket Program') + '</h2>' +
    '<button class="btn ghost" data-action="close-program">✕ Close</button></div>' +
    '<div class="sub">Team · research · engines · fuel' +
    (state.rocketName ? ' · rocket: <b>' + escapeHtml(state.rocketName) + '</b>' : '') +
    '</div>';

  var dep = window.currentDeposit();
  html += '<h3>' + A.icons.depot + ' Mining</h3>';
  html += row('<b>' + A.icons.miner + ' Human miner (by hand): ' + state.mining.miners +
      '/' + MINING.minerMax + '</b><div class="sub">Carry 4 per trip. One human only; he is free.</div>' +
    '<div class="sub">' + (!hasBuilding('depot') ? 'Build the Mining depot first'
      : state.mining.miners >= MINING.minerMax ? 'One human only' : costText(MINING.minerCost)) + '</div>',
    actionBtn('hire-miner', 'Hire miner',
      hasBuilding('depot') && state.mining.miners < MINING.minerMax && canAfford(MINING.minerCost)));
  html += row('<b>' + A.icons.truck + ' Mining truck: ' + state.mining.trucks +
      '/' + MINING.truckMax + '</b><div class="sub">Fast, carry 8 per trip. One truck only.</div>' +
    '<div class="sub">' + (!hasBuilding('depot') ? 'Build the Mining depot first'
      : state.mining.trucks >= MINING.truckMax ? 'One truck only' : costText(MINING.truckCost)) + '</div>',
    actionBtn('build-truck', 'Build truck',
      hasBuilding('depot') && state.mining.trucks < MINING.truckMax && canAfford(MINING.truckCost)));
  html += row('<b>' + A.icons.robot + ' Robot miner: ' + state.mining.robots.length + '/1' +
      '</b><div class="sub">Stationary drill: +1 resource every 2.5 s, no trips. One robot only — redeploy moves it. ' +
      'Deploys on the deposit your gatherers target' +
      (dep ? ' (now: <b>' + RES_BY_ID[dep.res].name + '</b>)' : '') + '.</div>' +
    '<div class="sub">' + (!hasBuilding('depot') ? 'Build the Mining depot first'
      : state.staff.engineer < 1 ? 'Needs an engineer'
      : dep && state.mining.robots.indexOf(dep.id) >= 0 ? 'Robot already on that deposit — tap another'
      : state.mining.robots.length >= MINING.robotMax ? 'Move the robot to the targeted deposit (free)'
      : costText(MINING.robotCost)) + '</div>',
    actionBtn('deploy-robot',
      state.mining.robots.length >= MINING.robotMax ? 'Move robot here' : 'Deploy robot',
      hasBuilding('depot') && state.staff.engineer >= 1 && dep &&
      state.mining.robots.indexOf(dep.id) < 0 &&
      (state.mining.robots.length >= MINING.robotMax || canAfford(MINING.robotCost))));

  html += '<h3>' + A.icons.crew + ' Team</h3>';
  Object.keys(HIRE).forEach(function(role){
    var def = HIRE[role];
    var reason = !hasBuilding(def.building)
      ? 'Build the ' + BLD_BY_ID[def.building].name + ' first'
      : state.staff[role] >= def.max ? 'Team full'
      : !canAfford(def.cost) ? 'Not enough iron' : '';
    html += row('<b>' + def.name + 's: ' + state.staff[role] + '/' + def.max + '</b>' +
      '<div class="sub">' + def.blurb + '</div>' +
      '<div class="sub">' + (reason || costText(def.cost)) + '</div>',
      actionBtn('hire-' + role, 'Hire', !reason));
  });

  html += '<h3>' + A.icons.science + ' Research</h3>';
  Object.keys(RESEARCH).forEach(function(id){
    var def = RESEARCH[id], done = state.research[id];
    var active = state.research.active && state.research.active.id === id;
    var reason = done ? 'Researched ✓'
      : active ? 'Researching…'
      : state.research.active ? 'Another research running'
      : !hasBuilding('lab') || state.staff.scientist < 1 ? 'Need lab + scientist'
      : id === 'engineMk2' && !state.research.engineMk1 ? 'Needs Mk1 first'
      : !canAfford(def.cost) ? 'Missing resources — mine them' : '';
    html += row('<b>' + def.name + '</b><div class="sub">' + def.spec + '</div>' +
      '<div class="sub">' + def.blurb + '</div>' +
      '<div class="sub">' + (reason || costText(def.cost) + ' · ~' +
        Math.round(def.seconds / Math.max(1, state.staff.scientist)) + 's') + '</div>' +
      (active ? progressBar(state.research.active, 'research') : ''),
      actionBtn('research-' + id, done ? 'Done' : 'Research', !reason));
  });

  html += '<h3>' + A.icons.engine + ' Engines</h3>';
  html += row('<b>Built: ' + state.engines.built +
      ' · Flight-ready (tested): ' + state.engines.tested + '</b>' +
    '<div class="sub">Build cost ' + costText(ENGINE_COST) + '</div>' +
    (state.engines.building ? progressBar(state.engines.building, 'engine') : ''),
    actionBtn('build-engine', 'Build engine',
      state.research.engineMk1 && hasBuilding('workshop') &&
      state.staff.engineer >= 1 && !state.engines.building && canAfford(ENGINE_COST)));
  html += row('<b>Test-fire</b><div class="sub">Static fire on the test stand ' +
      '(test propellant included). Flight engines must pass.</div>' +
    (state.engines.testing ? progressBar(state.engines.testing, 'test') : ''),
    actionBtn('test-engine', '🔥 Test-fire',
      state.engines.built > state.engines.tested && !state.engines.testing &&
      hasBuilding('workshop') && state.staff.engineer >= 1));

  html += '<h3>' + A.icons.fuel + ' Fuel plant</h3>';
  html += row('<b>' + A.icons.methane + ' Methane ' + Math.floor(state.fuel.methane) +
      '/' + capM + ' · ' + A.icons.lox + ' LOX ' + Math.floor(state.fuel.lox) +
      '/' + capL + '</b>' +
    '<div class="sub">Batch: ' + FUEL_BATCH.gas + ' natural gas → ' +
      FUEL_BATCH.methane + ' methane + ' + FUEL_BATCH.lox + ' LOX every ' +
      FUEL_BATCH.seconds + 's (O/F ≈ 3.3). Gas have: ' + Math.floor(state.res.gas) + '</div>' +
    (state.fuel.producing
      ? '<div class="sub">Producing… next batch in <span data-fuelcount>' +
        Math.max(0, Math.ceil((state.fuel.batchEndsAt - Date.now()) / 1000)) + '</span>s</div>'
      : '<div class="sub">' + (!hasBuilding('fuel') ? 'Build a fuel plant first'
          : state.staff.engineer < 1 ? 'Hire an engineer to run it' : 'Stopped') + '</div>'),
    actionBtn('toggle-fuel', state.fuel.producing ? 'Stop' : 'Start',
      state.fuel.producing || (hasBuilding('fuel') && state.staff.engineer >= 1)));

  html += '<h3>🏢 Company & rocket</h3>' +
    '<label class="sub">Company name</label>' +
    '<input id="companyInput" type="text" maxlength="40" autocomplete="off" ' +
      'autocapitalize="words" enterkeyhint="next" ' +
      'placeholder="e.g. Salatiga Spaceworks" value="' +
      escapeHtml(draftCompany !== null ? draftCompany : state.company) + '">' +
    '<label class="sub">Rocket name</label>' +
    '<input id="rocketInput" type="text" maxlength="40" autocomplete="off" ' +
      'autocapitalize="words" enterkeyhint="done" ' +
      'placeholder="e.g. Merbabu-1" value="' +
      escapeHtml(draftRocket !== null ? draftRocket : state.rocketName) + '">' +
    row('<div class="sub">Names appear on the rocket and in mission reports.</div>',
      actionBtn('save-names', 'Save names', true));
  /* Launch section (v0.3) */
  var rk = state.rocket, LC = window.Launch ? window.Launch.costs : null;
  html += '<h3>' + A.icons.pad + ' Launch</h3>';
  var mission = rk.mission || 'orbit';
  if (rk.status === 'none'){
    html += row('<b>Mission:</b> ' +
      ['orbit','tanker','moon'].map(function(m){
        var label = m === 'orbit' ? '🛰️ Orbit' :
                    m === 'tanker' ? '⛽ Tanker' : '🌕 Moon ship';
        return '<button class="btn' + (mission === m ? '' : ' ghost') +
          '" data-action="mission-' + m + '">' + label + '</button>';
      }).join(' ') +
      '<div class="sub">' + (mission === 'orbit'
        ? 'Standard flight to orbit.'
        : mission === 'tanker'
        ? 'Tanker fills the orbital fuel depot (' + state.moon.orbitalFuel +
          '/2). Needs one orbit first.'
        : 'Moon ship refuels at the orbital depot (needs 2/2, now ' +
          state.moon.orbitalFuel + '/2) + Engine Mk2, then you land on the Moon.') +
      '</div>', '');
  }
  html += row('<b>Rocket: ' + rk.status + '</b>' +
    '<div class="sub">Stack: ' + costText(window.Launch.missionCost()) + ' + ' + LC.engines +
    ' tested engines (have ' + state.engines.tested + '). ' +
    'Fuel load: ' + LC.fuel.methane + ' methane + ' + LC.fuel.lox + ' LOX.</div>' +
    '<div class="sub">Missions: ' + state.missions.launches + ' launches · ' +
    state.missions.orbits + ' orbits · ' + state.missions.boosterLandings +
    ' booster landings</div>' +
    ((rk.status === 'stacking' || rk.status === 'fueling')
      ? progressBar({ endsAt:rk.endsAt, totalMs:rk.totalMs }, 'rocket') : ''),
    rk.status === 'none'
      ? actionBtn('stack-rocket', 'Stack rocket',
          hasBuilding('assembly') && state.staff.engineer >= 1 &&
          state.engines.tested >= LC.engines && canAfford(window.Launch.missionCost()))
      : rk.status === 'stacked'
      ? actionBtn('rollout', 'Roll out', hasBuilding('pad'))
      : rk.status === 'onpad'
      ? actionBtn('fuel-rocket', 'Load fuel',
          state.fuel.methane >= LC.fuel.methane && state.fuel.lox >= LC.fuel.lox)
      : rk.status === 'ready'
      ? actionBtn('launch-rocket', '🚀 LAUNCH', true)
      : actionBtn('launch-wait', rk.status + '…', false));
  /* Moon section (v0.5) */
  var mn = state.moon;
  html += '<h3>🌕 Moon</h3>';
  html += row('<b>Orbital depot: ' + mn.orbitalFuel + '/2</b> · tanker flights ' +
    mn.tankerFlights + (mn.landed ? ' · <b>landed on the Moon</b> (' +
      mn.landings + ')' : '') +
    '<div class="sub">🧊 Ice <b>' + mn.res.ice + '</b> · ⬜ Titanium <b>' +
    mn.res.titanium + '</b> · 🌑 Regolith <b>' + mn.res.regolith + '</b>' +
    (mn.landed ? ' — tap a Moon deposit to send the robot rover (4/trip). No human needed on the Moon: the rover and ice drill are robots.' : '') +
    '</div>',
    mn.landed ? actionBtn('moon-view', '🌕 View Moon', true) : '');
  if (mn.landed && window.Moon){
    Object.keys(window.Moon.costs).forEach(function(id){
      var cost = window.Moon.costs[id];
      var costLine = Object.keys(cost).map(function(k){
        return cost[k] + ' ' + k + ' (have ' + mn.res[k] + ')'; }).join(' · ');
      html += row('<b>' + window.Moon.names[id] + '</b>' +
        '<div class="sub">' + (mn.base[id] ? '✅ Built' : costLine) + '</div>',
        mn.base[id] ? actionBtn('moon-built-' + id, 'Built', false)
          : actionBtn('moon-build-' + id, 'Build',
              Object.keys(cost).every(function(k){ return mn.res[k] >= cost[k]; })));
    });
  }
  programEl.innerHTML = html;
  programEl.scrollTop = scroll;
  programEl.querySelectorAll('[data-action]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var a = btn.getAttribute('data-action');
      if (a === 'hire-miner') hireMiner();
      else if (a === 'build-truck') buildTruck();
      else if (a === 'deploy-robot') deployRobot();
      else if (a.indexOf('hire-') === 0) hire(a.slice(5));
      else if (a.indexOf('research-') === 0) startResearch(a.slice(9));
      else if (a === 'build-engine') buildEngine();
      else if (a === 'test-engine') testEngine();
      else if (a === 'toggle-fuel') toggleFuel();
      else if (a === 'save-names') saveNames();
      else if (a === 'stack-rocket') window.Launch.stack();
      else if (a === 'rollout') window.Launch.rollout();
      else if (a === 'fuel-rocket') window.Launch.fuel();
      else if (a === 'launch-rocket') window.Launch.launch();
      else if (a.indexOf('mission-') === 0) window.Launch.setMission(a.slice(8));
      else if (a === 'moon-view'){ toggleProgram(false); window.Moon.setView('moon'); }
      else if (a.indexOf('moon-build-') === 0) window.Moon.buildBase(a.slice(11));
      else if (a === 'close-program') toggleProgram(false);
    });
  });
}
function escapeHtml(s){
  return String(s || '').replace(/[&<>"']/g, function(c){
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
  });
}
function toggleProgram(open){
  panelOpen = open === undefined ? !panelOpen : open;
  programEl.style.display = panelOpen ? 'block' : 'none';
  document.getElementById('programBtn').style.display = panelOpen ? 'none' : 'block';
  if (panelOpen) renderProgram();
}
document.getElementById('programBtn').addEventListener('click', function(){
  toggleProgram(true);
});

window.ProgramTick = tick;
window.ProgramRefresh = renderProgram;
window.ProgramSync = syncVisuals;
window.RocketeryProgram = {
  hire:hire, hireMiner:hireMiner, buildTruck:buildTruck, deployRobot:deployRobot, startResearch:startResearch, buildEngine:buildEngine,
  testEngine:testEngine, toggleFuel:toggleFuel, saveNames:saveNames,
  open:function(){ toggleProgram(true); },
  state:function(){ return state; }
};
syncVisuals();
})();
