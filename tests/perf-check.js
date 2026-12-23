const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox','--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 915, height: 412 } });
  await page.addInitScript(() => {
    localStorage.setItem('rocketery3d-save-v2', JSON.stringify({
      version:2, revision:9, savedAt:Date.now(), deviceId:'dev-test',
      state:{ res:{iron:1317,copper:109,chromium:60,nickel:80,silica:194,gas:40},
        buildings:[{type:'depot',x:8,y:8},{type:'hq',x:11,y:11},
                   {type:'lab',x:14,y:8},{type:'workshop',x:8,y:14},
                   {type:'fuel',x:14,y:14},{type:'assembly',x:17,y:10},
                   {type:'pad',x:4,y:17}],
        minedIron:2000, truckTarget:null,
        staff:{scientist:3,engineer:3},
        research:{engineMk1:true,engineMk2:true,active:null},
        engines:{built:4,tested:4,building:null,testing:null},
        fuel:{methane:50,lox:150,producing:true,batchEndsAt:Date.now()+4000},
        mining:{miners:4,trucks:3,robots:['iron@8,10'],
                assignments:{miner:[null,null,null,null],truck:[null,null,null]}},
        rocket:{status:'none',endsAt:0,totalMs:0,mission:'orbit'},
        missions:{launches:3,orbits:2,boosterLandings:1},
        moon:{tankerFlights:0,orbitalFuel:0,landed:true,landings:1,
              res:{ice:5,titanium:5,regolith:5},mined:15,
              base:{habitat:true,solar:true,iceDrill:true,pad:true},
              roverTarget:'reg1'},
        company:'X', rocketName:'Y', cleared:[] }}));
  });
  await page.goto('file://' + DIST + 'Rocketery3D-v0.5.1.html');
  await page.waitForTimeout(2000);
  const measure = async (label) => {
    const r = await page.evaluate(() => new Promise(res => {
      let frames = 0, worst = 0, last = performance.now(), long = 0;
      const t0 = last;
      function f(now){
        const d = now - last; last = now;
        if (frames > 5){ worst = Math.max(worst, d); if (d > 50) long++; }
        frames++;
        if (now - t0 < 5000) requestAnimationFrame(f);
        else res({ fps: Math.round(frames / ((now - t0) / 1000)),
                   worstMs: Math.round(worst), longFrames: long,
                   chip: document.getElementById('fpsChip')?.textContent });
      }
      requestAnimationFrame(f);
    }));
    console.log(label, r);
  };
  await measure('earth view (software GL):');
  await page.evaluate(() => window.Moon.setView('moon'));
  await page.waitForTimeout(800);
  await measure('moon view (software GL):');
  console.log('scene stats:', await page.evaluate(() => {
    let meshes = 0, tris = 0, sprites = 0, points = 0;
    // scene/camera/renderer are page globals from game.js
    scene.traverse(o => {
      if (o.isMesh){ meshes++;
        const g = o.geometry;
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3; }
      if (o.isSprite) sprites++;
      if (o.isPoints) points++;
    });
    return { meshes, tris: Math.round(tris), sprites, points,
             pixelRatio: renderer.getPixelRatio(),
             canvas: [renderer.domElement.width, renderer.domElement.height],
             draws: renderer.info.render.calls,
             programs: renderer.info.programs?.length };
  }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
