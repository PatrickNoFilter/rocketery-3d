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
    body: JSON.stringify({ tag_name: 'v0.3.6', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.3.6.apk', browser_download_url: 'x' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.3.6.html');
  await page.waitForTimeout(1500);
  check('title v0.3.6', (await page.title()).includes('v0.3.6'));

  // seed 4 miners + 3 trucks + depot (his screenshot state), reload
  await page.evaluate(() => {
    const env = window.RocketerySave.exportEnvelope();
    env.state.mining.miners = 4;
    env.state.mining.trucks = 3;
    env.state.buildings.push({ type: 'depot', x: 14, y: 12 });
    localStorage.setItem('rocketery3d-save-v2', JSON.stringify(env));
  });
  await page.reload(); await page.waitForTimeout(1800);

  const boxes = await page.evaluate(() => {
    const r = el => { const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height,
               right: b.right, bottom: b.bottom }; };
    return {
      pill: r(document.getElementById('currentMission')),
      pillText: document.getElementById('currentMission').textContent,
      bar: r(document.getElementById('unitBar')),
      btns: [...document.querySelectorAll('#unitBar .unitBtn')].map(r),
    };
  });
  check('7 unit buttons', boxes.btns.length === 7, 'n=' + boxes.btns.length);
  const overlap = (a, b) => a.x < b.right && b.x < a.right &&
                             a.y < b.bottom && b.y < a.bottom;
  check('unit bar does not overlap mission pill',
    !overlap(boxes.bar, boxes.pill) &&
    boxes.btns.every(b => !overlap(b, boxes.pill)),
    JSON.stringify({ pill: boxes.pill, bar: boxes.bar }));
  check('mission pill visible with text', boxes.pill.h > 0 && boxes.pillText.length > 3,
    boxes.pillText.trim());

  // open Program: Close at panel top, visible without scrolling, only one
  await page.click('#programBtn');
  await page.waitForTimeout(600);
  const prog = await page.evaluate(() => {
    const el = document.getElementById('program');
    const closes = [...el.querySelectorAll('[data-action="close-program"]')];
    const r = e => { const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height, bottom: b.bottom }; };
    return { panel: r(el), scrollTop: el.scrollTop,
             closes: closes.map(r),
             closeText: closes.map(c => c.textContent.trim()) };
  });
  check('exactly one Program Close button', prog.closes.length === 1,
    JSON.stringify(prog.closeText));
  check('Close at panel top, visible without scrolling',
    prog.scrollTop === 0 && prog.closes[0].y - prog.panel.y < 24 &&
    prog.closes[0].bottom < 412,
    JSON.stringify({ panel: prog.panel, close: prog.closes[0] }));

  await page.screenshot({ path: DIST + 'v0.3.6-program-close-top.png' });

  // scroll panel to bottom: sticky header Close stays visible
  const sticky = await page.evaluate(() => {
    const el = document.getElementById('program');
    el.scrollTop = el.scrollHeight;
    const c = el.querySelector('[data-action="close-program"]')
      .getBoundingClientRect();
    const p = el.getBoundingClientRect();
    return { scrollTop: el.scrollTop, closeY: c.y, panelY: p.y, closeBottom: c.bottom };
  });
  check('Close stays pinned at top after scrolling to bottom',
    sticky.scrollTop > 0 && sticky.closeY - sticky.panelY < 24 &&
    sticky.closeBottom < 412, JSON.stringify(sticky));

  // click Close -> panel closes, Program button back
  await page.click('#program [data-action="close-program"]');
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    program: getComputedStyle(document.getElementById('program')).display,
    btn: getComputedStyle(document.getElementById('programBtn')).display }));
  check('Close closes Program panel', after.program === 'none' && after.btn !== 'none',
    JSON.stringify(after));

  check('0 console/page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures ? failures + ' FAILURES' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})();
