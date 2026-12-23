const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  let failures = 0;
  const check = (name, ok, extra) => {
    console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
    if (!ok) failures++;
  };
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // mock GitHub latest = v0.3.3 (same version -> up to date, no banner)
  await page.route('https://api.github.com/**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ tag_name: 'v0.3.3',
      html_url: 'https://github.com/PatrickNoFilter/rocketery-3d/releases/tag/v0.3.3',
      assets: [{ name: 'Rocketery3D-v0.3.3.apk',
        browser_download_url: 'https://github.com/PatrickNoFilter/rocketery-3d/releases/download/v0.3.3/Rocketery3D-v0.3.3.apk' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.3.3.html');
  await page.waitForTimeout(1500);

  const snap = () => page.evaluate(() => ({
    agents: window.RocketeryGame.agents(),
    iron: window.RocketeryGame.state().res.iron,
    buildings: window.RocketeryGame.state().buildings.map(b => b.type + '@' + b.x + ',' + b.y),
    drop: window.RocketeryGame.dropRect(),
    title: document.title,
  }));
  const project = (wx, wz) => page.evaluate(([x, z]) => {
    const v = new THREE.Vector3(x, 0, z).project(window.RocketeryGame.camera());
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }, [wx, wz]);
  const tileC = i => page.evaluate(i => window.RocketeryGame.tileCenter(i), i);
  const tapTile = async (tx, ty) => {
    const pt = await project(await tileC(tx), await tileC(ty));
    await page.mouse.click(pt.x, pt.y);
    await sleep(350);
  };

  // --- fresh start: one idle miner, empty pad, drop-off = base camp
  const s0 = await snap();
  console.log('fresh:', JSON.stringify(s0));
  check('fresh: 1 miner idle, 0 buildings, 0 iron',
    s0.agents.length === 1 && s0.agents[0].kind === 'miner' &&
    s0.agents[0].mode === 'idle' && s0.buildings.length === 0 && s0.iron === 0);
  check('title v0.3.3', s0.title.includes('0.3.3'));
  check('drop-off is base camp pad', s0.drop.x === 11 && s0.drop.y === 11);
  await sleep(2500);
  const s1 = await snap();
  const idleMoved = Math.hypot(s1.agents[0].x - s0.agents[0].x, s1.agents[0].z - s0.agents[0].z);
  check('miner stays idle until directed', idleMoved < 0.01 && s1.iron === 0,
    'moved=' + idleMoved.toFixed(3));

  // --- Menu: mission order + HQ card locked before Mining depot
  await page.click('#menuBtn'); await sleep(400);
  const mission = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#missionList > div')).map(d => d.textContent.trim()));
  console.log('mission rows:', mission.length);
  const iDepot = mission.findIndex(t => t.includes('Mining depot'));
  const iHq = mission.findIndex(t => t.includes('HQ building'));
  const iTruck = mission.findIndex(t => t.includes('mining truck'));
  check('mission order depot -> HQ -> truck, 22 objectives',
    mission.length === 23 && iDepot > 0 && iHq === iDepot + 1 && iTruck === iHq + 1,
    `depot=${iDepot} hq=${iHq} truck=${iTruck}`);
  await page.click('#tabBuildings'); await sleep(400);
  const cards0 = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#menuBuildings .card')).map(c => c.textContent.replace(/\s+/g, ' ').trim()));
  console.log('cards:', cards0.length, '| HQ card:', cards0[1]);
  check('7 building cards, HQ second + locked',
    cards0.length === 7 && cards0[1].includes('HQ building') &&
    cards0[1].includes('Build Mining depot first'));
  // clicking locked HQ must not start placement / close menu
  await page.evaluate(() => document.querySelectorAll('#menuBuildings .card')[1].click());
  await sleep(400);
  const lockedClick = await page.evaluate(() => ({
    menu: document.getElementById('menu').style.display,
    placeBar: document.getElementById('placeBar').style.display,
    toast: document.getElementById('toast').textContent,
  }));
  console.log('locked click:', JSON.stringify(lockedClick));
  check('locked HQ click: menu stays, no placement',
    lockedClick.menu === 'block' && lockedClick.placeBar !== 'flex');
  await page.click('#menuClose'); await sleep(300);

  // --- tap iron deposit (8,10): gather by hand to base camp
  await tapTile(8, 10);
  console.log('after deposit tap: mode', (await snap()).agents[0].mode);
  let mined = null;
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    const s = await snap();
    if (s.iron >= 3) { mined = s; break; }
  }
  check('tap mine -> iron hauled to base camp', !!mined && mined.iron >= 3,
    mined && ('iron=' + mined.iron + ' mode=' + mined.agents[0].mode));

  // --- simulate gathered iron, build Mining depot, then HQ unlocks
  await page.evaluate(() => { window.RocketeryGame.state().res.iron += 40; });
  async function buildViaMenu(cardIdx, label) {
    await page.click('#menuBtn'); await sleep(300);
    await page.click('#tabBuildings'); await sleep(300);
    await page.evaluate(i => document.querySelectorAll('#menuBuildings .card')[i].click(), cardIdx);
    await sleep(400);
    // try candidate tap tiles until preview is valid (placeOk enabled)
    const cands = [[15,11],[15,13],[8,14],[15,9],[7,13],[16,12],[9,15],[14,15],[6,9],[17,14]];
    for (const [tx, ty] of cands) {
      await tapTile(tx, ty);
      const ok = await page.evaluate(() => !document.getElementById('placeOk').disabled);
      if (ok) break;
    }
    const msg = await page.evaluate(() => document.getElementById('placeMsg').textContent);
    console.log(label, 'placement:', msg);
    await page.click('#placeOk'); await sleep(600);
  }
  await buildViaMenu(0, 'depot');
  let s = await snap();
  console.log('after depot:', JSON.stringify(s.buildings), 'iron', s.iron);
  check('Mining depot built', s.buildings.some(b => b.startsWith('depot@')));

  await page.click('#menuBtn'); await sleep(300);
  await page.click('#tabBuildings'); await sleep(300);
  const hqCard1 = await page.evaluate(() =>
    document.querySelectorAll('#menuBuildings .card')[1].textContent.replace(/\s+/g, ' ').trim());
  console.log('HQ card after depot:', hqCard1);
  check('HQ unlocked after Mining depot',
    hqCard1.includes('HQ building') && !hqCard1.includes('Build Mining depot first'));
  await page.click('#menuClose'); await sleep(300);

  await buildViaMenu(1, 'hq');
  s = await snap();
  console.log('after HQ:', JSON.stringify(s.buildings), 'iron', s.iron, 'drop', JSON.stringify(s.drop));
  const hqB = s.buildings.find(b => b.startsWith('hq@'));
  check('HQ building placed in world', !!hqB);
  check('drop-off moved to HQ building',
    !!hqB && s.drop.x === Number(hqB.split('@')[1].split(',')[0]) &&
    s.drop.y === Number(hqB.split('@')[1].split(',')[1]));
  await page.screenshot({ path: DIST + 'v0.3.3-hq.png' });

  // HQ card now shows Built (unique)
  await page.click('#menuBtn'); await sleep(300);
  await page.click('#tabBuildings'); await sleep(300);
  const hqCard2 = await page.evaluate(() =>
    document.querySelectorAll('#menuBuildings .card')[1].textContent.replace(/\s+/g, ' ').trim());
  check('HQ card shows Built after placement', hqCard2.includes('Built'), hqCard2);

  // --- update tab still works (mocked same version)
  await page.click('#tabUpdate'); await sleep(300);
  const cur = await page.evaluate(() => document.getElementById('updCurVer').textContent);
  await page.click('#updCheckBtn'); await sleep(800);
  const upd = await page.evaluate(() => ({
    text: document.getElementById('updStatus').textContent,
    cls: document.getElementById('updStatus').className,
    banner: document.getElementById('updateBanner').style.display,
  }));
  console.log('update tab:', cur, JSON.stringify(upd));
  check('update tab: v0.3.3 up to date, no banner',
    cur === 'v0.3.3' && upd.cls.includes('ok') && upd.banner !== 'block');
  await page.click('#menuClose');

  // --- save compatibility: reload keeps depot + HQ, HQ stays built/unlocked
  await page.reload(); await page.waitForTimeout(1800);
  s = await snap();
  console.log('after reload:', JSON.stringify(s.buildings), 'drop', JSON.stringify(s.drop));
  check('save reload: depot + HQ persist, drop-off = HQ',
    s.buildings.some(b => b.startsWith('depot@')) &&
    s.buildings.some(b => b.startsWith('hq@')) &&
    !(s.drop.x === 11 && s.drop.y === 11));

  check('no console errors', errors.length === 0, errors.join(';'));
  await ctx.close();
  await browser.close();
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(2); });
