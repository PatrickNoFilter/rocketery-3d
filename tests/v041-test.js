/* v0.4.1 stockpile: base camp pad carries one pile per resource,
   log-scaled stages, grows on delivery, tap shows amounts.
   - fresh: all piles empty/invisible, stage 0
   - miner delivery: iron pile appears and grows (stage 1)
   - low stock screenshot; tap pad -> panel with amounts
   - his stock (1317 iron etc.): stages/scales ordered, big iron heap
   - spending shrinks the pile back down */
const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
let failures = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
  if (!ok) failures++;
};
const pile = (list, res) => list.find(p => p.res === res);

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
    body: JSON.stringify({ tag_name: 'v0.4.1', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.4.1.apk', browser_download_url: 'x' },
               { name: 'Rocketery3D-www-v0.4.1.zip', browser_download_url: 'x' },
               { name: 'update-manifest.json', browser_download_url: 'x' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.4.1.html');
  await page.waitForTimeout(1500);
  check('title v0.4.1', (await page.title()).includes('v0.4.1'));

  let piles = await page.evaluate(() => window.RocketeryGame.stockpile());
  check('fresh: 6 piles, all empty stage 0 invisible',
    piles.length === 6 && piles.every(p =>
      p.amount === 0 && p.stage === 0 && !p.visible && p.scale === 0),
    JSON.stringify(piles));

  // direct the miner to the near iron deposit; wait for first delivery
  await page.evaluate(() =>
    window.RocketeryGame.assignUnit('miner', 0, 'iron@8,10'));
  let iron = 0;
  for (let i = 0; i < 40 && iron < 3; i++) {
    await page.waitForTimeout(1000);
    iron = await page.evaluate(() => window.RocketeryGame.state().res.iron);
  }
  check('delivery landed (iron >= 3)', iron >= 3, 'iron=' + iron);
  await page.waitForTimeout(1200);   // growth animation settles
  piles = await page.evaluate(() => window.RocketeryGame.stockpile());
  const ironPile = pile(piles, 'iron');
  check('iron pile grew: stage 1, visible, scale ~0.5',
    ironPile.stage === 1 && ironPile.visible &&
    ironPile.scale > 0.4 && ironPile.scale < 0.65,
    JSON.stringify(ironPile));

  // low stock: a little copper + silica beside the iron
  await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    s.res.copper = 5; s.res.silica = 2; s.res.gas = 4;
    window.RocketeryGame.refreshHUD();
  });
  await page.waitForTimeout(1800);
  piles = await page.evaluate(() => window.RocketeryGame.stockpile());
  check('low stock piles visible (copper/silica/gas stage 1)',
    ['copper', 'silica', 'gas'].every(r => {
      const p = pile(piles, r); return p.visible && p.stage === 1; }),
    JSON.stringify(piles));
  check('empty piles stay invisible (chromium/nickel)',
    ['chromium', 'nickel'].every(r => !pile(piles, r).visible));
  await page.mouse.move(457, 206);
  for (let i = 0; i < 7; i++) { await page.mouse.wheel(0, -600); await page.waitForTimeout(120); }
  await page.waitForTimeout(500);
  await page.screenshot({ path: DIST + 'v0.4.1-stockpile-low.png' });

  // tap the stockpile pad (corner tile 11,11) -> panel with amounts.
  // Wait until the miner is away mining so the tap is not a unit pick.
  for (let i = 0; i < 20; i++) {
    const mode = await page.evaluate(() =>
      window.RocketeryGame.agents()[0].mode);
    if (mode === 'loading' || mode === 'toDeposit') break;
    await page.waitForTimeout(700);
  }
  const pt = await page.evaluate(() => {
    const cam = window.RocketeryGame.camera();
    const tc = window.RocketeryGame.tileCenter;
    const v = new THREE.Vector3(tc(11), 0, tc(11)).project(cam);
    return { x: (v.x + 1) / 2 * window.innerWidth,
             y: (1 - v.y) / 2 * window.innerHeight };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(600);
  const panelText = await page.evaluate(() =>
    document.getElementById('panel').textContent);
  check('tap stockpile shows amounts panel',
    /Stockpile/.test(panelText) && /Iron/.test(panelText) &&
    /Copper/.test(panelText), panelText.trim().slice(0, 140));

  // his real stock levels -> stages + ordered scales, big iron heap
  await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    s.res.iron = 1317; s.res.copper = 109; s.res.chromium = 24;
    s.res.nickel = 75; s.res.silica = 194; s.res.gas = 40;
    window.RocketeryGame.refreshHUD();
  });
  await page.waitForTimeout(2500);   // pulse + growth settle
  piles = await page.evaluate(() => window.RocketeryGame.stockpile());
  const stages = Object.fromEntries(piles.map(p => [p.res, p.stage]));
  check('high stock stages iron5 silica3 copper3 nickel3 chromium2 gas2',
    stages.iron === 5 && stages.silica === 3 && stages.copper === 3 &&
    stages.nickel === 3 && stages.chromium === 2 && stages.gas === 2,
    JSON.stringify(stages));
  const sc = Object.fromEntries(piles.map(p => [p.res, p.scale]));
  check('scales ordered by stock, iron big but bounded (~1.18)',
    sc.iron > sc.silica && sc.silica > sc.copper && sc.copper > sc.nickel &&
    sc.nickel > sc.gas && sc.gas > sc.chromium &&
    sc.iron > 1.1 && sc.iron < 1.25, JSON.stringify(sc));
  check('all piles visible at high stock', piles.every(p => p.visible));
  await page.screenshot({ path: DIST + 'v0.4.1-stockpile-high.png' });

  // spending shrinks the pile back down
  await page.evaluate(() => {
    window.RocketeryGame.state().res.iron = 10;
    window.RocketeryGame.refreshStockpile();
  });
  await page.waitForTimeout(2000);
  piles = await page.evaluate(() => window.RocketeryGame.stockpile());
  const shrunk = pile(piles, 'iron');
  check('spending shrinks iron pile (stage 2, scale ~0.62)',
    shrunk.stage === 2 && shrunk.scale > 0.55 && shrunk.scale < 0.7,
    JSON.stringify(shrunk));

  check('0 console/page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures ? 1 : 0);
})();
