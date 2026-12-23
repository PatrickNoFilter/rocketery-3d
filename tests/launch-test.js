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
      state:{ res:{iron:200,copper:50,chromium:50,nickel:50,silica:50,gas:50},
        buildings:[{type:'depot',x:8,y:8},{type:'lab',x:14,y:8},
                   {type:'workshop',x:8,y:14},{type:'fuel',x:14,y:14},
                   {type:'assembly',x:17,y:10},{type:'pad',x:4,y:17}],
        minedIron:300, truckTarget:null,
        staff:{scientist:1,engineer:2},
        research:{engineMk1:true,engineMk2:false,active:null},
        engines:{built:3,tested:3,building:null,testing:null},
        fuel:{methane:50,lox:150,producing:false,batchEndsAt:0},
        mining:{miners:1,trucks:1,robots:[]},
        rocket:{status:'none',endsAt:0,totalMs:0},
        missions:{launches:0,orbits:0,boosterLandings:0},
        company:'Salatiga Spaceworks', rocketName:'Merbabu-1' }}));
  });
  await page.goto('file://' + DIST + 'Rocketery3D-v0.3.0.html');
  await page.waitForTimeout(1500);
  const status = () => page.evaluate(() => window.RocketeryProgram.state().rocket.status);
  await page.click('#programBtn');
  await page.waitForTimeout(400);
  await page.click('[data-action="stack-rocket"]');
  await page.waitForTimeout(600);
  console.log('stacking:', await status());
  await page.evaluate(() => { window.RocketeryProgram.state().rocket.endsAt = Date.now() - 1; });
  await page.waitForTimeout(1200);
  console.log('after stack timer:', await status());
  await page.screenshot({ path: DIST + 'v0.3.0-stacked.png' });
  await page.click('[data-action="rollout"]');
  for (let i = 0; i < 150; i++) {
    await page.waitForTimeout(1000);
    if (await status() === 'onpad') break;
  }
  console.log('after rollout:', await status());
  await page.click('[data-action="fuel-rocket"]');
  await page.evaluate(() => { window.RocketeryProgram.state().rocket.endsAt = Date.now() - 1; });
  await page.waitForTimeout(1200);
  console.log('after fueling:', await status());
  await page.screenshot({ path: DIST + 'v0.3.0-onpad.png' });
  await page.click('[data-action="launch-rocket"]');
  await page.waitForTimeout(1000);
  await page.click('#warpBtn'); // x2 -> x4
  let shotAscent = false;
  for (let i = 0; i < 300; i++) {
    await page.waitForTimeout(250);
    const f = await page.evaluate(() => {
      const fl = window.Launch.flight();
      return fl ? { phase:fl.phase, t:fl.t, pitch:fl.pitch, y:fl.y, vx:fl.vx, fuel:fl.fuel } : null;
    });
    if (!f) break;
    if (f.phase === 'landing') break;
    if (f.phase === 'ascent') {
      const ideal = f.t < 6 ? 0 : Math.min(80, (f.t - 6) * 1.2);
      if (f.pitch < ideal - 1) await page.keyboard.down('ArrowRight');
      else await page.keyboard.up('ArrowRight');
      if (!shotAscent && f.y > 8000) {
        shotAscent = true;
        await page.screenshot({ path: DIST + 'v0.3.0-ascent.png' });
        console.log('ascent shot alt km', (f.y/1000).toFixed(1), 'vx', Math.round(f.vx));
      }
    }
  }
  await page.keyboard.up('ArrowRight');
  console.log('phase:', await page.evaluate(() => window.Launch.flight()?.phase));
  console.log('sep:', await page.evaluate(() => window.Launch.flight()?.sepResult));
  await page.click('#warpBtn'); // landing x1 -> x2 for test speed
  let thrustHeld=false, leftHeld=false, rightHeld=false, shotLand=false;
  for (let i = 0; i < 900; i++) {
    await page.waitForTimeout(200);
    const f = await page.evaluate(() => {
      const fl = window.Launch.flight();
      return fl && fl.land ? { phase:fl.phase, ...fl.land } : null;
    });
    if (!f || f.phase === 'done') break;
    const wantVy = -Math.max(4, Math.min(55, f.y * 0.06));
    const wantThrust = f.vy < wantVy;
    if (wantThrust && !thrustHeld) { await page.keyboard.down(' '); thrustHeld = true; }
    if (!wantThrust && thrustHeld) { await page.keyboard.up(' '); thrustHeld = false; }
    const wantVx = Math.max(-35, Math.min(35, -f.x * 0.08));
    const wantPitch = Math.max(-22, Math.min(22, (wantVx - f.vx) * 0.8));
    if (f.pitch < wantPitch - 2 && !rightHeld) { await page.keyboard.down('ArrowRight'); rightHeld = true; }
    if (f.pitch >= wantPitch - 2 && rightHeld) { await page.keyboard.up('ArrowRight'); rightHeld = false; }
    if (f.pitch > wantPitch + 2 && !leftHeld) { await page.keyboard.down('ArrowLeft'); leftHeld = true; }
    if (f.pitch <= wantPitch + 2 && leftHeld) { await page.keyboard.up('ArrowLeft'); leftHeld = false; }
    if (!shotLand && f.y < 1500) {
      shotLand = true;
      await page.screenshot({ path: DIST + 'v0.3.0-landing.png' });
    }
  }
  await page.keyboard.up(' '); await page.keyboard.up('ArrowLeft'); await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(1000);
  console.log('report:', await page.evaluate(() =>
    document.querySelector('#report').textContent.replace(/\s+/g,' ').trim()));
  await page.screenshot({ path: DIST + 'v0.3.0-report.png' });
  console.log('missions:', await page.evaluate(() => window.RocketeryProgram.state().missions));
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('TEST FAIL', e.message); process.exit(1); });
