const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox','--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(() => {
    localStorage.setItem('rocketery3d-save-v2', JSON.stringify({
      version:2, revision:9, savedAt:Date.now(), deviceId:'dev-test',
      state:{ res:{iron:300,copper:50,chromium:50,nickel:50,silica:50,gas:50},
        buildings:[{type:'depot',x:8,y:8},{type:'hq',x:11,y:11},
                   {type:'lab',x:14,y:8},{type:'workshop',x:8,y:14},
                   {type:'fuel',x:14,y:14},{type:'assembly',x:17,y:10},
                   {type:'pad',x:4,y:17}],
        minedIron:400, truckTarget:null,
        staff:{scientist:2,engineer:2},
        research:{engineMk1:true,engineMk2:true,active:null},
        engines:{built:4,tested:4,building:null,testing:null},
        fuel:{methane:50,lox:150,producing:false,batchEndsAt:0},
        mining:{miners:1,trucks:1,robots:[],assignments:{miner:[null],truck:[null]}},
        rocket:{status:'ready',endsAt:0,totalMs:0,mission:'moon'},
        missions:{launches:3,orbits:3,boosterLandings:1},
        moon:{tankerFlights:2,orbitalFuel:2,landed:false,landings:0,
              res:{ice:0,titanium:0,regolith:0},mined:0,
              base:{habitat:false,solar:false,iceDrill:false,pad:false},
              roverTarget:null},
        company:'Salatiga Spaceworks', rocketName:'Merbabu-1', cleared:[] }}));
  });
  await page.goto('file://' + DIST + 'Rocketery3D-v0.5.0.html');
  await page.waitForTimeout(1500);
  console.log('version/moon state:', await page.evaluate(() => ({
    moon: window.RocketeryProgram.state().moon,
    mission: window.RocketeryProgram.state().rocket.mission })));
  await page.evaluate(() => window.Launch.launch());
  await page.waitForTimeout(800);
  await page.click('#warpBtn'); // x4
  for (let i = 0; i < 300; i++) {
    await page.waitForTimeout(250);
    const f = await page.evaluate(() => {
      const fl = window.Launch.flight();
      return fl ? { phase:fl.phase, t:fl.t, pitch:fl.pitch, y:fl.y } : null;
    });
    if (!f || f.phase === 'landing') break;
    if (f.phase === 'ascent') {
      const ideal = f.t < 6 ? 0 : Math.min(80, (f.t - 6) * 1.2);
      if (f.pitch < ideal - 1) await page.keyboard.down('ArrowRight');
      else await page.keyboard.up('ArrowRight');
    }
  }
  await page.keyboard.up('ArrowRight');
  console.log('sep:', await page.evaluate(() => window.Launch.flight()?.sepResult));
  await page.click('#skipBtn'); // skip booster landing -> report
  await page.waitForTimeout(800);
  console.log('report:', await page.evaluate(() =>
    document.querySelector('#report').textContent.replace(/\s+/g,' ').trim()));
  await page.click('#moonLandBtn');
  await page.waitForTimeout(600);
  await page.click('#mWarp'); // x2
  await page.click('#mWarp'); // x4
  let thrust=false, left=false, right=false, last=null, shot=false;
  for (let i = 0; i < 900; i++) {
    await page.waitForTimeout(120);
    const L = await page.evaluate(() => window.Moon.landing());
    if (!L) break;
    last = { ...L };
    if (!shot && L.y < 900) {
      shot = true;
      await page.screenshot({ path: DIST + 'v0.5.0-moon-landing.png' });
    }
    const wantVy = -Math.max(2.5, Math.min(30, 2.5 + L.y * 0.035));
    const wantThrust = L.vy < wantVy - 0.7;
    if (wantThrust && !thrust) { await page.keyboard.down(' '); thrust = true; }
    if (!wantThrust && thrust) { await page.keyboard.up(' '); thrust = false; }
    const wantVx = Math.max(-22, Math.min(22, -L.x * 0.06));
    const wantPitch = Math.max(-16, Math.min(16, (wantVx - L.vx) * 0.9));
    if (L.pitch < wantPitch - 2 && !right) { await page.keyboard.down('ArrowRight'); right = true; }
    if (L.pitch >= wantPitch - 2 && right) { await page.keyboard.up('ArrowRight'); right = false; }
    if (L.pitch > wantPitch + 2 && !left) { await page.keyboard.down('ArrowLeft'); left = true; }
    if (L.pitch <= wantPitch + 2 && left) { await page.keyboard.up('ArrowLeft'); left = false; }
  }
  await page.keyboard.up(' '); await page.keyboard.up('ArrowLeft'); await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(800);
  console.log('moon touchdown state:', last);
  console.log('moon after landing:', await page.evaluate(() =>
    window.RocketeryProgram.state().moon));
  await page.screenshot({ path: DIST + 'v0.5.0-moon-base.png' });
  // rover mining: tap regolith deposit world coords
  await page.evaluate(() => window.Moon.tap(400 - 9, 17));
  for (let i = 0; i < 90; i++) {
    await page.waitForTimeout(1000);
    const mined = await page.evaluate(() => window.RocketeryProgram.state().moon.mined);
    if (mined >= 4) break;
  }
  console.log('after rover haul:', await page.evaluate(() =>
    window.RocketeryProgram.state().moon.res));
  // grant lunar resources, build base through Program UI
  await page.evaluate(() => {
    const m = window.RocketeryProgram.state().moon;
    m.res.regolith += 60; m.res.titanium += 40; m.res.ice += 10;
  });
  await page.evaluate(() => window.RocketeryProgram.open());
  await page.waitForTimeout(600);
  for (const id of ['habitat','solar','iceDrill','pad']) {
    await page.click(`[data-action="moon-build-${id}"]`);
    await page.waitForTimeout(400);
  }
  console.log('base:', await page.evaluate(() =>
    window.RocketeryProgram.state().moon.base));
  await page.evaluate(() => { window.RocketeryProgram.open(); });
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => {
    document.getElementById('program').style.display = 'none';
    window.Moon.setView('moon');
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: DIST + 'v0.5.0-lunar-base.png' });
  console.log('objectives:', await page.evaluate(() =>
    document.getElementById('currentMission')?.textContent));
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('TEST FAIL', e.message); process.exit(1); });
