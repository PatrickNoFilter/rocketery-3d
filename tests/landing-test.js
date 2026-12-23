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
        buildings:[{type:'assembly',x:17,y:10},{type:'pad',x:4,y:17}],
        minedIron:300, truckTarget:null,
        staff:{scientist:1,engineer:2},
        research:{engineMk1:true,engineMk2:false,active:null},
        engines:{built:1,tested:1,building:null,testing:null},
        fuel:{methane:20,lox:50,producing:false,batchEndsAt:0},
        mining:{miners:1,trucks:1,robots:[]},
        rocket:{status:'ready',endsAt:0,totalMs:0},
        missions:{launches:0,orbits:0,boosterLandings:0},
        company:'Salatiga Spaceworks', rocketName:'Merbabu-1' }}));
  });
  await page.goto('file://' + DIST + 'Rocketery3D-v0.3.0.html');
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.Launch.launch());
  await page.waitForTimeout(500);
  // jump straight to a good separation state to test landing alone
  await page.evaluate(() => {
    const f = window.Launch.flight();
    f.phase = 'ascent'; f.t = 60; f.y = 42000; f.vx = 2400; f.vy = 900; f.fuel = 2;
    window.Launch.sep();
  });
  await page.waitForTimeout(400);
  await page.click('#warpBtn'); // x1 -> x2
  let thrustHeld=false, leftHeld=false, rightHeld=false, last=null;
  for (let i = 0; i < 900; i++) {
    await page.waitForTimeout(120);
    const f = await page.evaluate(() => {
      const fl = window.Launch.flight();
      return fl && fl.land ? { phase:fl.phase, ...fl.land } : null;
    });
    if (!f || f.phase === 'done') { last = f; break; }
    last = f;
    const wantVy = -Math.max(3, Math.min(48, 3 + f.y * 0.045));
    const wantThrust = f.vy < wantVy - 1;
    if (wantThrust && !thrustHeld) { await page.keyboard.down(' '); thrustHeld = true; }
    if (!wantThrust && thrustHeld) { await page.keyboard.up(' '); thrustHeld = false; }
    const wantVx = Math.max(-30, Math.min(30, -f.x * 0.07));
    const wantPitch = Math.max(-18, Math.min(18, (wantVx - f.vx) * 0.7));
    if (f.pitch < wantPitch - 2 && !rightHeld) { await page.keyboard.down('ArrowRight'); rightHeld = true; }
    if (f.pitch >= wantPitch - 2 && rightHeld) { await page.keyboard.up('ArrowRight'); rightHeld = false; }
    if (f.pitch > wantPitch + 2 && !leftHeld) { await page.keyboard.down('ArrowLeft'); leftHeld = true; }
    if (f.pitch <= wantPitch + 2 && leftHeld) { await page.keyboard.up('ArrowLeft'); leftHeld = false; }
  }
  await page.keyboard.up(' '); await page.keyboard.up('ArrowLeft'); await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(800);
  console.log('last land state:', last);
  console.log('report:', await page.evaluate(() =>
    document.querySelector('#report').textContent.replace(/\s+/g,' ').trim()));
  console.log('missions:', await page.evaluate(() => window.RocketeryProgram.state().missions));
  await page.screenshot({ path: DIST + 'v0.3.0-landing-report.png' });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('TEST FAIL', e.message); process.exit(1); });
