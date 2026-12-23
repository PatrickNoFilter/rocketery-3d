const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rel = tag => JSON.stringify({
  tag_name: tag,
  html_url: 'https://github.com/PatrickNoFilter/rocketery-3d/releases/tag/' + tag,
  assets: [{ name: 'Rocketery3D-' + tag + '.apk',
             browser_download_url: 'https://github.com/PatrickNoFilter/rocketery-3d/releases/download/' + tag + '/Rocketery3D-' + tag + '.apk' }]
});
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  let failures = 0;
  const check = (name, ok, extra) => {
    console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
    if (!ok) failures++;
  };

  async function scenario(mock) {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('https://api.github.com/**', mock);
    await page.goto('file://' + DIST + 'Rocketery3D-v0.3.2.html');
    await page.waitForTimeout(1200);
    return { ctx, page, errors };
  }
  const json = body => route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' }, body });

  // --- scenario 1: newer release v9.9.9 -> startup banner + tab state
  {
    const { ctx, page, errors } = await scenario(json(rel('v9.9.9')));
    const hud = await page.evaluate(() => ({
      buildRow: !!document.getElementById('buildRow'),
      bottomCards: document.querySelectorAll('#bottombar .card').length,
      placeBar: !!document.getElementById('placeBar'),
      title: document.getElementById('title').textContent,
      pill: document.getElementById('currentMission').textContent.trim().slice(0, 30),
    }));
    console.log('hud:', JSON.stringify(hud));
    check('bottom build row gone', !hud.buildRow && hud.bottomCards === 0);
    check('placeBar kept', hud.placeBar);
    check('title v0.3.2', hud.title.includes('0.3.2'));
    await sleep(3200); // startup check at 3 s
    const banner = await page.evaluate(() => ({
      display: document.getElementById('updateBanner').style.display,
      title: document.getElementById('updBannerTitle').textContent,
    }));
    console.log('banner:', JSON.stringify(banner));
    check('startup banner for newer', banner.display === 'block' && banner.title.includes('9.9.9'));
    await page.click('#updBannerLater');
    const dismissed = await page.evaluate(() => ({
      display: document.getElementById('updateBanner').style.display,
      stored: localStorage.getItem('rocketery3d-dismissed-update'),
    }));
    check('Later dismisses + remembers', dismissed.display === 'none' && dismissed.stored === '9.9.9');
    // menu tabs
    await page.click('#menuBtn');
    await page.waitForTimeout(300);
    const tabs = await page.evaluate(() => ['tabMission', 'tabBuildings', 'tabUpdate']
      .map(id => document.getElementById(id).textContent.trim()));
    console.log('tabs:', tabs.join(' | '));
    check('three menu tabs', tabs.length === 3 && tabs[2].includes('Update'));
    await page.click('#tabBuildings');
    const cards = await page.evaluate(() =>
      document.querySelectorAll('#menuBuildings .card').length);
    check('buildings cards in menu', cards === 6, 'cards=' + cards);
    await page.click('#tabUpdate');
    await page.waitForTimeout(200);
    const upd0 = await page.evaluate(() => ({
      cur: document.getElementById('updCurVer').textContent,
      visible: document.getElementById('menuUpdate').style.display,
      reset: !!document.getElementById('menuResetBtn'),
      program: !!document.getElementById('menuProgramBtn'),
    }));
    check('update tab shows current version', upd0.cur === 'v0.3.2' && upd0.visible === 'block');
    check('reset + program in menu footer', upd0.reset && upd0.program);
    await page.click('#updCheckBtn');
    await page.waitForTimeout(700);
    const upd1 = await page.evaluate(() => ({
      status: document.getElementById('updStatus').textContent,
      cls: document.getElementById('updStatus').className,
      now: document.getElementById('updNowBtn').style.display,
    }));
    console.log('update tab newer:', JSON.stringify(upd1));
    check('manual check finds newer', upd1.cls.includes('new') && upd1.now === 'block');
    await page.screenshot({ path: DIST + 'v0.3.2-menu-update.png' });
    // reset reachable: dialog appears (dismiss it)
    let dialogSeen = false;
    page.on('dialog', d => { dialogSeen = true; d.dismiss(); });
    await page.click('#menuResetBtn');
    await page.waitForTimeout(400);
    check('reset save confirm reachable', dialogSeen);
    // program via menu footer
    await page.click('#menuProgramBtn');
    await page.waitForTimeout(400);
    const prog = await page.evaluate(() =>
      document.getElementById('program').style.display);
    check('program opens from menu', prog === 'block');
    check('no console errors (newer)', errors.length === 0, errors.join(';'));
    await ctx.close();
  }

  // --- scenario 2: same version -> no banner, up to date
  {
    const { ctx, page, errors } = await scenario(json(rel('v0.3.2')));
    await sleep(3200);
    const banner = await page.evaluate(() =>
      document.getElementById('updateBanner').style.display);
    check('no banner when up to date', banner !== 'block');
    await page.click('#menuBtn'); await page.click('#tabUpdate');
    await page.click('#updCheckBtn');
    await page.waitForTimeout(700);
    const st = await page.evaluate(() => ({
      text: document.getElementById('updStatus').textContent,
      cls: document.getElementById('updStatus').className,
    }));
    console.log('update tab same:', JSON.stringify(st));
    check('up-to-date state', st.cls.includes('ok'));
    check('no console errors (same)', errors.length === 0, errors.join(';'));
    await ctx.close();
  }

  // --- scenario 3: offline -> silent startup, error state on manual check
  {
    const { ctx, page, errors } = await scenario(route => route.abort());
    await sleep(3200);
    const banner = await page.evaluate(() =>
      document.getElementById('updateBanner').style.display);
    check('no banner offline', banner !== 'block');
    await page.click('#menuBtn'); await page.click('#tabUpdate');
    await page.click('#updCheckBtn');
    const checking = await page.evaluate(() =>
      document.getElementById('updStatus').innerHTML.includes('spinner'));
    await page.waitForTimeout(900);
    const st = await page.evaluate(() => ({
      text: document.getElementById('updStatus').textContent,
      cls: document.getElementById('updStatus').className,
    }));
    console.log('update tab offline:', JSON.stringify(st), 'spinnerSeen=' + checking);
    check('offline error state', st.cls.includes('err'));
    const realErrors = errors.filter(e => !/Failed to load resource|net::/.test(e));
    check('no page errors (offline)', realErrors.length === 0, realErrors.join(';'));
    await ctx.close();
  }

  await browser.close();
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e.message); process.exit(2); });
