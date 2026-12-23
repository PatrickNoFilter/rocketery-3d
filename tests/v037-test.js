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
    body: JSON.stringify({ tag_name: 'v0.3.7', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.3.7.apk', browser_download_url: 'x' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.3.7.html');
  await page.waitForTimeout(1500);
  check('title v0.3.7', (await page.title()).includes('v0.3.7'));

  // seed his screenshot state: plenty of iron, 1 truck, depot built
  await page.evaluate(() => {
    const env = window.RocketerySave.exportEnvelope();
    env.state.res.iron = 1317;
    env.state.mining.trucks = 1;
    env.state.buildings.push({ type: 'depot', x: 14, y: 12 });
    localStorage.setItem('rocketery3d-save-v2', JSON.stringify(env));
  });
  await page.reload(); await page.waitForTimeout(1800);

  // pick the truck via unit bar (last button) -> chip visible
  await page.evaluate(() => {
    const btns = document.querySelectorAll('#unitBar .unitBtn');
    btns[btns.length - 1].click();
  });
  await page.waitForTimeout(400);
  const chipText = await page.evaluate(() =>
    document.getElementById('unitChip').textContent);
  check('truck picked, chip visible', /Truck 1/.test(chipText), chipText.trim());

  // Menu > Buildings > Engine workshop card -> placement mode
  await page.click('#menuBtn'); await page.waitForTimeout(400);
  await page.click('#tabBuildings'); await page.waitForTimeout(400);
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#menuBuildings .card')];
    const ws = cards.find(c => c.textContent.includes('Engine workshop'));
    ws.click();
  });
  await page.waitForTimeout(600);

  const st = await page.evaluate(() => {
    const r = el => { const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height,
               right: b.right, bottom: b.bottom }; };
    return {
      bodyText: document.body.innerText,
      placeMsgText: document.getElementById('placeMsg').textContent.trim(),
      placeMsgSvg: !!document.querySelector('#placeMsg svg'),
      chip: r(document.getElementById('unitChip')),
      chipDisplay: document.getElementById('unitChip').style.display,
      placeBar: r(document.getElementById('placeBar')),
      placeOk: r(document.getElementById('placeOk')),
      placeCancel: r(document.getElementById('placeCancel')),
      placeOkDisabled: document.getElementById('placeOk').disabled,
    };
  });
  check('no literal "<svg" in rendered text', !st.bodyText.includes('<svg'));
  check('placement label is icon + text',
    st.placeMsgSvg && st.placeMsgText === 'Engine workshop — tap Place to build',
    JSON.stringify(st.placeMsgText));
  const overlap = (a, b) => a.x < b.right && b.x < a.right &&
                             a.y < b.bottom && b.y < a.bottom;
  check('chip visible while placing', st.chipDisplay === 'block' && st.chip.h > 0);
  check('chip does not overlap Place/Cancel bar',
    !overlap(st.chip, st.placeBar) && !overlap(st.chip, st.placeOk) &&
    !overlap(st.chip, st.placeCancel),
    JSON.stringify({ chip: st.chip, placeBar: st.placeBar }));
  check('Place enabled (valid tile)', !st.placeOkDisabled);

  await page.screenshot({ path: DIST + 'v0.3.7-placement.png' });

  // Place still works: building placed, iron deducted, bar+chip restored
  await page.click('#placeOk'); await page.waitForTimeout(600);
  const after = await page.evaluate(() => {
    const env = window.RocketerySave.exportEnvelope();
    return {
      buildings: env.state.buildings.map(b => b.type),
      iron: env.state.res.iron,
      placeBarDisplay: document.getElementById('placeBar').style.display,
      bodyPlacing: document.body.classList.contains('placing'),
      bodyText: document.body.innerText,
    };
  });
  check('workshop placed', after.buildings.includes('workshop'),
    after.buildings.join(','));
  check('iron deducted 1317 -> 1309', after.iron === 1309, 'iron=' + after.iron);
  check('place bar hidden, placing class removed',
    after.placeBarDisplay === 'none' && !after.bodyPlacing);
  check('no literal "<svg" after build (toast)', !after.bodyText.includes('<svg'));

  check('0 console/page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures ? 1 : 0);
})();
