/* v0.5.3 RAM quick wins verification, 915x412, seeded full base. */
const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
let fails = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  if (!ok) fails++;
}
const SEED = {
  version: 2, revision: 9, savedAt: Date.now(), deviceId: 'dev-test',
  state: { res: { iron: 1317, copper: 109, chromium: 60, nickel: 80, silica: 194, gas: 40 },
    buildings: [{type:'depot',x:8,y:8},{type:'hq',x:11,y:11},
                {type:'lab',x:14,y:8},{type:'workshop',x:8,y:14},
                {type:'fuel',x:14,y:14},{type:'assembly',x:17,y:10},
                {type:'pad',x:4,y:17}],
    minedIron: 2000, truckTarget: null,
    staff: { scientist: 3, engineer: 3 },
    research: { engineMk1: true, engineMk2: true, active: null },
    engines: { built: 4, tested: 4, building: null, testing: null },
    fuel: { methane: 50, lox: 150, producing: false, batchEndsAt: 0 },
    mining: { miners: 1, trucks: 1, robots: [],
              assignments: { miner: [null], truck: [null] } },
    rocket: { status: 'ready', endsAt: 0, totalMs: 0, mission: 'orbit' },
    missions: { launches: 3, orbits: 2, boosterLandings: 1 },
    moon: { tankerFlights: 0, orbitalFuel: 0, landed: true, landings: 1,
            res: { ice: 5, titanium: 5, regolith: 5 }, mined: 15,
            base: { habitat: true, solar: true, iceDrill: true, pad: true },
            roverTarget: 'reg1' },
    company: 'Salatiga Spaceworks', rocketName: 'Merbabu-1', cleared: [] }
};
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const errors = [];
  page.on('console', m => { // update-check fetch fails offline in headless: not a code error
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(seed => {
    if (!localStorage.getItem('rocketery3d-save-v2'))
      localStorage.setItem('rocketery3d-save-v2', JSON.stringify(seed));
  }, SEED);
  await page.goto('file://' + DIST + 'Rocketery3D-v0.5.3.html');
  await page.waitForTimeout(2500);

  const m1 = await page.evaluate(() => {
    const raw = localStorage.getItem('rocketery3d-save-v2');
    let sprites = 0, labelTex = [];
    scene.traverse(o => {
      if (o.isSprite) { sprites++;
        const img = o.material.map && o.material.map.image;
        if (img) labelTex.push(img.width + 'x' + img.height); }
    });
    return {
      saveLen: raw.length, hasMeshKey: raw.includes('"mesh"'),
      buildings: state.buildings.length, iron: state.res.iron,
      company: state.company,
      exportLen: JSON.stringify(window.RocketerySave.exportEnvelope()).length,
      exportMesh: JSON.stringify(window.RocketerySave.exportEnvelope()).includes('"mesh"'),
      sprites, labelTex,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) : null,
      bloatedLen: JSON.stringify({ state }).length, // old behaviour: mesh embedded
      pill: document.getElementById('currentMission').textContent
    };
  });
  console.log('seeded base:', JSON.stringify(m1));
  check('save small (1-3K chars)', m1.saveLen > 500 && m1.saveLen < 3000, m1.saveLen + ' chars');
  check('no mesh key in save', !m1.hasMeshKey);
  check('old-style bloated save was ~1M chars', m1.bloatedLen > 500000, m1.bloatedLen + ' chars');
  check('exportEnvelope small, no mesh', m1.exportLen < 3000 && !m1.exportMesh, m1.exportLen + ' chars');
  check('7 buildings + resources intact', m1.buildings === 7 && m1.iron === 1317);
  check('all label textures 128x32', m1.labelTex.length > 5 &&
        m1.labelTex.every(t => t === '128x32'), m1.labelTex.join(','));
  await page.screenshot({ path: DIST + 'v0.5.3-ram.png' });

  /* old bloated save loads + re-saves small */
  await page.evaluate(() => {
    const env = JSON.parse(localStorage.getItem('rocketery3d-save-v2'));
    env.state = JSON.parse(JSON.stringify(state)); // embeds mesh geometry
    localStorage.setItem('rocketery3d-save-v2', JSON.stringify(env));
  });
  const bloatedStored = await page.evaluate(() =>
    localStorage.getItem('rocketery3d-save-v2').length);
  await page.reload();
  await page.waitForTimeout(2500);
  const m2 = await page.evaluate(() => {
    const raw = localStorage.getItem('rocketery3d-save-v2');
    return { saveLen: raw.length, hasMeshKey: raw.includes('"mesh"'),
             buildings: state.buildings.length, iron: state.res.iron,
             company: state.company, rocketName: state.rocketName,
             launches: state.missions.launches };
  });
  console.log('bloated stored:', bloatedStored, 'after reload:', JSON.stringify(m2));
  check('bloated save migrated to small on load', m2.saveLen < 3000 && !m2.hasMeshKey,
        bloatedStored + ' -> ' + m2.saveLen + ' chars');
  check('progress intact after migration',
        m2.buildings === 7 && m2.iron === 1317 && m2.company === 'Salatiga Spaceworks' &&
        m2.rocketName === 'Merbabu-1' && m2.launches === 3);

  /* debounce: no write inside 2s window, write after, pagehide immediate */
  const deb = await page.evaluate(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    save(true);
    state.res.iron += 777; save();
    const immediate = JSON.parse(localStorage.getItem('rocketery3d-save-v2')).state.res.iron;
    await sleep(2400);
    const later = JSON.parse(localStorage.getItem('rocketery3d-save-v2')).state.res.iron;
    state.res.iron += 111; save();
    window.dispatchEvent(new Event('pagehide'));
    const onHide = JSON.parse(localStorage.getItem('rocketery3d-save-v2')).state.res.iron;
    state.res.iron -= 888; save(true);
    return { immediate, later, onHide };
  });
  console.log('debounce:', JSON.stringify(deb));
  check('debounce holds write <2s', deb.immediate === 1317);
  check('debounced write lands after 2s', deb.later === 1317 + 777);
  check('pagehide writes immediately', deb.onHide === 1317 + 888);

  /* ghost place/cancel x5: no geometry growth */
  const ghost = await page.evaluate(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    await sleep(400);
    const before = renderer.info.memory.geometries;
    for (let i = 0; i < 5; i++) {
      window.RocketeryGame.startPlacing('lab');
      window.RocketeryGame.movePreview(2, 2);
      await sleep(350);
      cancelPlacing();
      await sleep(350);
    }
    return { before, after: renderer.info.memory.geometries };
  });
  console.log('ghost geometries:', JSON.stringify(ghost));
  check('ghost x5 cancel: no geometry growth', ghost.after <= ghost.before,
        ghost.before + ' -> ' + ghost.after);

  /* place still works (and force-saves) */
  const placed = await page.evaluate(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const n0 = state.buildings.length;
    window.RocketeryGame.startPlacing('lab');
    window.RocketeryGame.movePreview(2, 2);
    await sleep(300);
    document.getElementById('placeOk').click();
    await sleep(300);
    const raw = localStorage.getItem('rocketery3d-save-v2');
    return { n0, n1: state.buildings.length,
             savedBuildings: JSON.parse(raw).state.buildings.length,
             saveLen: raw.length };
  });
  console.log('placed:', JSON.stringify(placed));
  check('placement works + saved immediately',
        placed.n1 === placed.n0 + 1 && placed.savedBuildings === placed.n1 &&
        placed.saveLen < 3000);

  /* flight sprites: absent on ground, present in flight, removed after */
  const spritesBefore = await page.evaluate(() => {
    let n = 0; scene.traverse(o => { if (o.isSprite) n++; }); return n;
  });
  await page.evaluate(() => window.Launch.launch());
  await page.waitForTimeout(1200);
  const inFlight = await page.evaluate(() => {
    let n = 0, visible = 0;
    scene.traverse(o => { if (o.isSprite) { n++; if (o.visible) visible++; } });
    const f = window.Launch.flight();
    return { n, visible, phase: f && f.phase,
             savedStatus: JSON.parse(localStorage.getItem('rocketery3d-save-v2')).state.rocket.status };
  });
  console.log('sprites before:', spritesBefore, 'in flight:', JSON.stringify(inFlight));
  check('flight sprites added for flight (+48)', inFlight.n === spritesBefore + 48);
  check('clouds visible in flight', inFlight.visible >= 26);
  check('launch force-saved', inFlight.savedStatus === 'launched');
  await page.evaluate(() => {
    const f = window.Launch.flight();
    f.phase = 'ascent'; f.t = 30;
    window.Launch.sep();
  });
  await page.waitForTimeout(600);
  await page.click('#skipBtn');
  await page.waitForTimeout(600);
  await page.click('#reportClose');
  await page.waitForTimeout(800);
  const spritesAfter = await page.evaluate(() => {
    let n = 0; scene.traverse(o => { if (o.isSprite) n++; }); return n;
  });
  console.log('sprites after flight:', spritesAfter);
  check('flight sprites removed after flight', spritesAfter === spritesBefore);

  const fin = await page.evaluate(() => ({
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2) : null,
    saveLen: localStorage.getItem('rocketery3d-save-v2').length
  }));
  console.log('final:', JSON.stringify(fin));
  check('0 console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(fails ? ('FAILURES: ' + fails) : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
