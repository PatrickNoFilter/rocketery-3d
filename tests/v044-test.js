/* v0.4.4 placement clears trees/rocks.
   His word: "Make the building placement can destroy the rock or tree
   so it can be placed anywhere exept the existing buildings".
   Test: place on a pine tile and a rock tile (preview green, decor
   gone), placement over building/deposit/stockpile still blocked,
   cleared decor persists after reload, reset restores, miner still
   gathers around the new buildings. */
const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
let failures = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
  if (!ok) failures++;
};

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 915, height: 412 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  await page.route('https://api.github.com/**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ tag_name: 'v0.4.4', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.4.4.apk', browser_download_url: 'x' },
               { name: 'Rocketery3D-www-v0.4.4.zip', browser_download_url: 'x' },
               { name: 'update-manifest.json', browser_download_url: 'x' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.4.4.html');
  await page.waitForTimeout(1500);
  check('title v0.4.4', (await page.title()).includes('v0.4.4'));

  await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    s.res.iron = 500; s.minedIron = 500;
    window.RocketeryGame.refreshHUD();
  });

  // find a pine and a rock whose 2x2 footprint is placeable
  const spots = await page.evaluate(() => {
    const G = window.RocketeryGame;
    const find = kind => G.scenery()
      .filter(t => t.kind === kind && !t.cleared && G.rectPlaceable(t.x, t.y, 2, 2))
      .sort((a, b) => (Math.abs(a.x-9)+Math.abs(a.y-14)) -
                      (Math.abs(b.x-9)+Math.abs(b.y-14)))[0];
    return { pine: find('pine'), rock: find('rock'),
             total: G.scenery().length,
             cleared0: G.scenery().filter(t => t.cleared).length };
  });
  check('scenery tracked, none cleared at start',
    spots.total > 100 && spots.cleared0 === 0 && !!spots.pine && !!spots.rock,
    JSON.stringify(spots));

  // --- place Mining depot on the pine tile ---
  await page.evaluate(p => {
    window.RocketeryGame.startPlacing('depot');
    window.RocketeryGame.movePreview(p.x, p.y);
  }, spots.pine);
  await page.waitForTimeout(300);
  let pl = await page.evaluate(() => ({
    placing: window.RocketeryGame.placing(),
    msg: document.getElementById('placeMsg').textContent,
    okDisabled: document.getElementById('placeOk').disabled }));
  check('preview green over pine, hint shows clears',
    pl.placing.valid && pl.placing.clears >= 1 && !pl.okDisabled &&
    pl.msg.includes('clears'), JSON.stringify(pl));
  await page.screenshot({ path: DIST + 'v0.4.4-clearing.png' });
  await page.click('#placeOk');
  await page.waitForTimeout(900); // clearing animation finishes
  let after1 = await page.evaluate(p => {
    const G = window.RocketeryGame, s = G.state();
    return { buildings: s.buildings.map(b => b.type + '@' + b.x + ',' + b.y),
             clearedKeys: s.cleared,
             pineCleared: G.scenery().find(t => t.x === p.x && t.y === p.y).cleared };
  }, spots.pine);
  check('depot placed on pine tile, tree cleared + persisted in state',
    after1.buildings.includes('depot@' + spots.pine.x + ',' + spots.pine.y) &&
    after1.pineCleared &&
    after1.clearedKeys.includes(spots.pine.x + ',' + spots.pine.y),
    JSON.stringify(after1));

  // --- place Science lab on the rock tile ---
  await page.evaluate(p => {
    window.RocketeryGame.startPlacing('lab');
    window.RocketeryGame.movePreview(p.x, p.y);
  }, spots.rock);
  await page.waitForTimeout(300);
  pl = await page.evaluate(() => window.RocketeryGame.placing());
  check('preview green over rock', pl.valid && pl.clears >= 1, JSON.stringify(pl));
  await page.click('#placeOk');
  await page.waitForTimeout(900);
  let after2 = await page.evaluate(p => {
    const G = window.RocketeryGame;
    return { buildings: G.state().buildings.map(b => b.type),
             rockCleared: G.scenery().find(t => t.x === p.x && t.y === p.y).cleared,
             clearedCount: G.scenery().filter(t => t.cleared).length };
  }, spots.rock);
  check('lab placed on rock tile, rock cleared',
    after2.buildings.includes('lab') && after2.rockCleared &&
    after2.clearedCount >= 2, JSON.stringify(after2));

  // --- still blocked: existing building / deposit / stockpile pad ---
  const blocked = await page.evaluate(p => {
    const G = window.RocketeryGame;
    G.startPlacing('workshop');
    const probe = (x, y) => { G.movePreview(x, y); return G.placing().valid; };
    const r = {
      overBuilding: probe(p.x, p.y),       // depot footprint
      overDeposit: probe(8, 10),           // iron deposit tile in footprint
      overStockpile: probe(11, 11),        // base camp / stockpile pad
      okDisabled: document.getElementById('placeOk').disabled,
      msg: document.getElementById('placeMsg').textContent };
    document.getElementById('placeCancel').click();
    return r;
  }, spots.pine);
  check('blocked over building/deposit/stockpile',
    !blocked.overBuilding && !blocked.overDeposit && !blocked.overStockpile &&
    blocked.okDisabled, JSON.stringify(blocked));

  // --- miner still paths/gathers around the new buildings ---
  const iron0 = await page.evaluate(() => {
    window.RocketeryGame.assignUnit('miner', 0, 'iron@8,10');
    return window.RocketeryGame.state().res.iron;
  });
  let gathered = false;
  for (let i = 0; i < 40 && !gathered; i++) {
    await page.waitForTimeout(500);
    gathered = await page.evaluate(v =>
      window.RocketeryGame.state().res.iron > v, iron0);
  }
  check('miner gathers iron around new buildings', gathered, 'iron0=' + iron0);

  // --- reload: cleared decor + buildings persist ---
  await page.reload();
  await page.waitForTimeout(1500);
  const reloaded = await page.evaluate(() => {
    const G = window.RocketeryGame;
    return { buildings: G.state().buildings.map(b => b.type),
             cleared: G.scenery().filter(t => t.cleared).length,
             clearedKeys: G.state().cleared.length };
  });
  check('cleared decor persists after reload',
    reloaded.buildings.includes('depot') && reloaded.buildings.includes('lab') &&
    reloaded.cleared >= 2 && reloaded.cleared === reloaded.clearedKeys,
    JSON.stringify(reloaded));

  // --- reset restores all decor ---
  await page.evaluate(() => window.RocketeryGame.openMenu());
  await page.waitForTimeout(300);
  await page.click('#menuResetBtn');
  await page.waitForTimeout(2000);
  const reset = await page.evaluate(() => {
    const G = window.RocketeryGame;
    return { buildings: G.state().buildings.length,
             cleared: G.scenery().filter(t => t.cleared).length,
             iron: G.state().res.iron };
  });
  check('reset restores decor + empty start',
    reset.buildings === 0 && reset.cleared === 0 && reset.iron === 0,
    JSON.stringify(reset));

  check('0 console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures ? failures + ' FAILURES' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
