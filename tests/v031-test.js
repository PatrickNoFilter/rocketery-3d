const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox','--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + DIST + 'Rocketery3D-v0.3.1.html');
  await page.waitForTimeout(1500);

  const snap = () => page.evaluate(() => ({
    agents: window.RocketeryGame.agents(),
    iron: window.RocketeryGame.state().res.iron,
    buildings: window.RocketeryGame.state().buildings.length,
    miners: window.RocketeryGame.state().mining.miners,
    trucks: window.RocketeryGame.state().mining.trucks,
    title: document.title,
    menuBtn: document.getElementById('menuBtn').textContent.trim(),
    mission: document.getElementById('currentMission').textContent.trim(),
  }));
  const project = (wx, wz) => page.evaluate(([x, z]) => {
    const v = new THREE.Vector3(x, 0, z).project(window.RocketeryGame.camera());
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }, [wx, wz]);
  const tileC = i => page.evaluate(i => window.RocketeryGame.tileCenter(i), i);

  const s0 = await snap();
  console.log('fresh:', JSON.stringify(s0));
  await page.screenshot({ path: DIST + 'v0.3.1-fresh-start.png' });

  // idle: no auto movement over 4 s
  await sleep(4000);
  const s1 = await snap();
  const idleMoved = Math.hypot(s1.agents[0].x - s0.agents[0].x, s1.agents[0].z - s0.agents[0].z);
  console.log('idle 4s: mode', s1.agents[0].mode, 'moved', idleMoved.toFixed(3), 'iron', s1.iron);

  // drag must pan camera, NOT direct the miner
  await page.mouse.move(550, 350); await page.mouse.down();
  await page.mouse.move(700, 420, { steps: 12 }); await page.mouse.up();
  await sleep(1200);
  const s2 = await snap();
  console.log('after drag: mode', s2.agents[0].mode,
    'moved', Math.hypot(s2.agents[0].x - s1.agents[0].x, s2.agents[0].z - s1.agents[0].z).toFixed(3));

  // tap ground point (tile 15,13 centre) -> walk there, then idle
  const gx = await tileC(15), gz = await tileC(13);
  let pt = await project(gx, gz);
  await page.mouse.click(pt.x, pt.y);
  await sleep(600);
  console.log('after ground tap: mode', (await snap()).agents[0].mode, 'target', gx, gz);
  let arrived = null;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const s = await snap();
    if (s.agents[0].mode === 'idle') { arrived = s; break; }
  }
  console.log('arrived:', arrived && JSON.stringify(arrived.agents[0]),
    'distToPoint', arrived && Math.hypot(arrived.agents[0].x - gx, arrived.agents[0].z - gz).toFixed(2));

  // tap iron deposit (8,10) -> mine by hand, iron increases, loop continues
  const dx = await tileC(8), dz = await tileC(10);
  pt = await project(dx, dz);
  await page.mouse.click(pt.x, pt.y);
  await sleep(600);
  console.log('after deposit tap: mode', (await snap()).agents[0].mode);
  let mined = null;
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    const s = await snap();
    if (s.iron >= 3) { mined = s; break; }
  }
  console.log('mined:', mined && ('iron=' + mined.iron + ' mode=' + mined.agents[0].mode));

  // Menu: Mission tab then Buildings tab
  await page.click('#menuBtn');
  await sleep(500);
  const menu1 = await page.evaluate(() => ({
    visible: getComputedStyle(document.getElementById('menu')).display,
    missionVisible: getComputedStyle(document.getElementById('missionList')).display,
    missionItems: document.querySelectorAll('#missionList > div').length,
    current: document.querySelector('#missionList .current')?.textContent.trim(),
  }));
  console.log('menu mission:', JSON.stringify(menu1));
  await page.screenshot({ path: DIST + 'v0.3.1-menu-mission.png' });
  await page.click('#tabBuildings');
  await sleep(500);
  const menu2 = await page.evaluate(() => ({
    buildingsVisible: getComputedStyle(document.getElementById('menuBuildings')).display,
    cards: document.querySelectorAll('#menuBuildings .card').length,
    firstCard: document.querySelector('#menuBuildings .card .nm')?.textContent,
    cantCards: document.querySelectorAll('#menuBuildings .card.cant').length,
  }));
  console.log('menu buildings:', JSON.stringify(menu2));
  await page.screenshot({ path: DIST + 'v0.3.1-menu-buildings.png' });
  await page.click('#menuClose');

  // Program panel still opens
  await page.click('#programBtn');
  await sleep(600);
  console.log('program visible:', await page.evaluate(() =>
    getComputedStyle(document.getElementById('program')).display));
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  const ok = s0.buildings === 0 && s0.agents.length === 1 && s0.agents[0].mode === 'idle'
    && idleMoved < 0.01 && s1.iron === 0 && s2.agents[0].mode === 'idle'
    && arrived && Math.hypot(arrived.agents[0].x - gx, arrived.agents[0].z - gz) < 1.6
    && mined && mined.iron >= 3
    && menu1.visible === 'block' && menu1.missionItems > 10
    && menu2.cards === 6 && errors.length === 0;
  console.log(ok ? 'V031 TEST PASS' : 'V031 TEST FAIL');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('TEST FAIL', e); process.exit(1); });
