const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
let failures = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
  if (!ok) failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
    body: JSON.stringify({ tag_name: 'v0.3.5', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.3.5.apk', browser_download_url: 'x' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.3.5.html');
  await page.waitForTimeout(1500);
  check('title v0.3.5', (await page.title()).includes('v0.3.5'));

  const agents = () => page.evaluate(() => window.RocketeryGame.agents());
  const res = () => page.evaluate(() => window.RocketeryGame.state().res);
  const project = (wx, wz, wy) => page.evaluate(([x, z, y]) => {
    const v = new THREE.Vector3(x, y || 0, z).project(window.RocketeryGame.camera());
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }, [wx, wz, wy]);
  const depPoint = resId => page.evaluate(r => {
    const d = window.RocketeryGame.deposits().filter(x => x.res === r)[0];
    return { id: d.id, wx: window.RocketeryGame.tileCenter(d.x),
             wz: window.RocketeryGame.tileCenter(d.y) };
  }, resId);
  const tapWorld = async (wx, wz, wy) => {
    const pt = await project(wx, wz, wy);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(350);
  };

  let ag = await agents();
  check('fresh: 1 idle miner, unassigned',
    ag.length === 1 && ag[0].kind === 'miner' && ag[0].mode === 'idle' && !ag[0].assignId,
    JSON.stringify(ag));
  const barBtns = await page.evaluate(() =>
    document.querySelectorAll('#unitBar .unitBtn').length);
  check('unit bar shows 1 unit button', barBtns === 1, 'n=' + barBtns);

  // tap the miner in the world -> picked, chip shows
  await tapWorld(ag[0].x, ag[0].z, 0.8);
  let sel = await page.evaluate(() => window.RocketeryGame.selectedUnit());
  const chip = await page.evaluate(() => {
    const c = document.getElementById('unitChip');
    return { display: getComputedStyle(c).display, text: c.textContent }; });
  check('tap miner picks him + chip visible',
    sel && sel.kind === 'miner' && chip.display !== 'none' && /Miner 1/.test(chip.text),
    JSON.stringify({ sel, chip: chip.text }));

  // tap iron deposit -> miner assigned to iron, iron grows
  const ironDep = await depPoint('iron');
  await tapWorld(ironDep.wx, ironDep.wz);
  ag = await agents();
  check('miner assigned to iron mine', ag[0].assignId === ironDep.id,
    ag[0].assignId + ' vs ' + ironDep.id);
  for (let i = 0; i < 40 && (await res()).iron < 3; i++) await sleep(1000);
  check('iron gathered by miner', (await res()).iron >= 3, 'iron=' + (await res()).iron);

  // seed a truck + depot into the save, reload: miner keeps iron, truck idle
  await page.evaluate(() => {
    const env = window.RocketerySave.exportEnvelope();
    env.state.mining.trucks = 1;
    env.state.buildings.push({ type: 'depot', x: 14, y: 12 });
    localStorage.setItem('rocketery3d-save-v2', JSON.stringify(env));
  });
  await page.reload(); await page.waitForTimeout(1800);
  ag = await agents();
  const miner = ag.filter(a => a.kind === 'miner')[0];
  const truck = ag.filter(a => a.kind === 'truck')[0];
  check('after reload: miner still on iron, truck idle unassigned',
    ag.length === 2 && miner.assignId === ironDep.id && truck && !truck.assignId,
    JSON.stringify(ag.map(a => a.kind + ':' + a.mode + ':' + a.assignId)));

  // pick truck via unit bar, tap copper deposit -> truck on copper
  const copperDep = await depPoint('copper');
  await page.evaluate(() => {
    const btns = document.querySelectorAll('#unitBar .unitBtn');
    btns[btns.length - 1].click();
  });
  await page.waitForTimeout(300);
  sel = await page.evaluate(() => window.RocketeryGame.selectedUnit());
  check('unit bar picks truck', sel && sel.kind === 'truck', JSON.stringify(sel));
  await tapWorld(copperDep.wx, copperDep.wz);
  ag = await agents();
  const m2 = ag.filter(a => a.kind === 'miner')[0];
  const t2 = ag.filter(a => a.kind === 'truck')[0];
  check('different units on different mines',
    m2.assignId === ironDep.id && t2.assignId === copperDep.id,
    m2.assignId + ' / ' + t2.assignId);
  await page.screenshot({ path: DIST + 'v0.3.5-two-units.png' });

  // both gather concurrently
  const before = await res();
  let both = false;
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    const r = await res();
    if (r.iron > before.iron && r.copper > before.copper) { both = true; break; }
  }
  const after = await res();
  check('iron AND copper increase concurrently', both,
    `iron ${before.iron}->${after.iron} copper ${before.copper}->${after.copper}`);

  // assignments persist after reload
  await page.reload(); await page.waitForTimeout(1800);
  ag = await agents();
  check('assignments persist after reload',
    ag.filter(a => a.kind === 'miner')[0].assignId === ironDep.id &&
    ag.filter(a => a.kind === 'truck')[0].assignId === copperDep.id,
    JSON.stringify(ag.map(a => a.kind + ':' + a.assignId)));

  // reset game -> true start
  await page.click('#menuBtn'); await page.waitForTimeout(400);
  await page.click('#menuResetBtn');
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => window.RocketeryGame.state());
  ag = await agents();
  const pos1 = { x: ag[0].x, z: ag[0].z };
  await sleep(2500);
  ag = await agents();
  const moved = Math.hypot(ag[0].x - pos1.x, ag[0].z - pos1.z);
  check('reset: empty pad, 0 resources, 1 idle unassigned miner, stays put',
    st.buildings.length === 0 && st.mining.trucks === 0 &&
    Object.values(st.res).every(v => v === 0) &&
    ag.length === 1 && ag[0].mode === 'idle' && !ag[0].assignId && moved < 0.01,
    `buildings=${st.buildings.length} moved=${moved.toFixed(3)}`);

  check('0 console/page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures ? failures + ' FAILURES' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})();
