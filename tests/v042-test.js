/* v0.4.2 ticker HUD + mission-12 diagnosis.
   - his stock seeded: all 8 ticker amounts (6 res + methane + LOX) readable,
     nat. gas number inside viewport (tape fits or scrolls)
   - delivery/spending flash ▲/▼ on the tape
   - seeded at mission 12/22 (fuel plant built, engineer, gas in stock):
     pill shows live methane/LOX/gas amounts + where to tap; producing
     batches completes the objective (methane >=10 needs 4 batches) */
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
    body: JSON.stringify({ tag_name: 'v0.4.2', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.4.2.apk', browser_download_url: 'x' },
               { name: 'Rocketery3D-www-v0.4.2.zip', browser_download_url: 'x' },
               { name: 'update-manifest.json', browser_download_url: 'x' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.4.2.html');
  await page.waitForTimeout(1500);
  check('title v0.4.2', (await page.title()).includes('v0.4.2'));

  // seed his screenshot state + mission-12 progress
  await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    Object.assign(s.res, { iron:1228, copper:109, chromium:10, nickel:55,
                           silica:194, gas:14 });
    s.minedIron = 2000;
    s.buildings = ['depot','hq','lab','workshop','fuel'].map((t,i) =>
      ({ type:t, x:2+i*3, y:2 }));
    s.mining.trucks = 3;
    s.staff.scientist = 1; s.staff.engineer = 1;
    s.research.engineMk1 = true;
    s.engines.built = 1; s.engines.tested = 1;
    window.RocketeryGame.refreshHUD();
  });
  await page.evaluate(() => window.RocketeryGame.refreshHUD());
  await page.waitForTimeout(400);

  const tape = await page.evaluate(() => {
    const view = document.getElementById('tickerView').getBoundingClientRect();
    const track = document.getElementById('tickerTrack');
    const items = {};
    document.querySelectorAll('#tickerTrack .tick').forEach(el => {
      const id = el.dataset.tick;
      if (!items[id]) items[id] = { text: el.textContent.replace(/\s+/g,' ').trim(),
        rect: el.getBoundingClientRect() };
    });
    const gas = items.gas.rect;
    return { scrolling: track.classList.contains('scrolling'),
      view: { left: view.left, right: view.right },
      gasVisible: gas.left >= view.left - 1 && gas.right <= view.right + 1,
      texts: Object.fromEntries(Object.entries(items).map(([k,v]) => [k, v.text])) };
  });
  check('ticker shows all 8 amounts', Object.keys(tape.texts).length === 8 &&
    tape.texts.iron.includes('1228') && tape.texts.gas.includes('14') &&
    tape.texts.methane.includes('0') && tape.texts.lox.includes('0'),
    JSON.stringify(tape.texts));
  check('nat. gas number inside viewport (or tape scrolls)',
    tape.gasVisible || tape.scrolling,
    'gasVisible=' + tape.gasVisible + ' scrolling=' + tape.scrolling);

  // change flashes: delivery up, spending down
  await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    s.res.iron += 5; s.res.copper -= 3;
    window.RocketeryGame.refreshHUD();
  });
  await page.waitForTimeout(200);
  const flash = await page.evaluate(() => {
    const q = id => document.querySelector('[data-tick="' + id + '"]');
    return { iron: q('iron').className + '|' + q('iron').querySelector('.chg').textContent,
             copper: q('copper').className + '|' + q('copper').querySelector('.chg').textContent };
  });
  check('▲ flash on increase', /up/.test(flash.iron) && flash.iron.includes('▲+5'), flash.iron);
  check('▼ flash on decrease', /down/.test(flash.copper) && flash.copper.includes('▼-3'), flash.copper);

  // mission pill: live amounts + where to tap, count 12/22
  await page.evaluate(() => document.getElementById('currentMission').click());
  await page.waitForTimeout(300);
  const pill = await page.evaluate(() =>
    document.getElementById('currentMission').textContent);
  check('pill shows 12/22 with live amounts + tap path',
    pill.includes('(12/22)') && pill.includes('methane 0/10') &&
    pill.includes('LOX 0/10') && pill.includes('nat. gas 14') &&
    pill.includes('Program > Fuel plant > Start'), pill);
  const progOpen = await page.evaluate(() =>
    document.getElementById('program').style.display === 'block' &&
    document.getElementById('program').textContent.includes('Fuel plant'));
  check('pill tap opened Program (fuel section present)', progOpen);
  await page.screenshot({ path: DIST + 'v0.4.2-ticker.png' });

  // produce batches via the real Start button; fast-forward batch timers
  await page.evaluate(() =>
    document.querySelector('[data-action="toggle-fuel"]').click());
  let done = false;
  for (let i = 0; i < 12 && !done; i++) {
    await page.evaluate(() => {
      const s = window.RocketeryGame.state();
      if (s.fuel.producing) s.fuel.batchEndsAt = Date.now() - 1;
    });
    await page.waitForTimeout(700);
    done = await page.evaluate(() => {
      const s = window.RocketeryGame.state();
      return s.fuel.methane >= 10 && s.fuel.lox >= 10;
    });
  }
  const after = await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    return { methane: s.fuel.methane, lox: s.fuel.lox, gas: s.res.gas,
             pill: document.getElementById('currentMission').textContent };
  });
  check('fuel batches complete objective (methane>=10, LOX>=10)', done,
    JSON.stringify(after));
  check('mission advanced past 12', !after.pill.includes('(12/22)'), after.pill);

  check('0 console/page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures ? failures + ' FAILURES' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
