/* v0.4.3 naming keyboard auto-hide fix.
   Root cause was renderProgram() replacing panel innerHTML (every fuel
   batch / completion / action), destroying the focused name input.
   Test: type slowly into company + rocket inputs while forcing fuel
   batch completions, ProgramRefresh calls and HUD refreshes; focus and
   value must survive. Save names, reload, names persist. */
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
    body: JSON.stringify({ tag_name: 'v0.4.3', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.4.3.apk', browser_download_url: 'x' },
               { name: 'Rocketery3D-www-v0.4.3.zip', browser_download_url: 'x' },
               { name: 'update-manifest.json', browser_download_url: 'x' }] }) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.4.3.html');
  await page.waitForTimeout(1500);
  check('title v0.4.3', (await page.title()).includes('v0.4.3'));

  // seed his state: fuel plant producing (batch re-render every 8 s was the killer)
  await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    Object.assign(s.res, { iron:1228, copper:109, chromium:10, nickel:55,
                           silica:194, gas:40 });
    s.minedIron = 2000;
    s.buildings = ['depot','hq','lab','workshop','fuel'].map((t,i) =>
      ({ type:t, x:2+i*3, y:2 }));
    s.mining.trucks = 3;
    s.staff.scientist = 1; s.staff.engineer = 1;
    s.research.engineMk1 = true;
    s.fuel.producing = true;
    s.fuel.batchEndsAt = Date.now() + 60000;
    window.RocketeryGame.refreshHUD();
    window.RocketeryProgram.open();
  });
  await page.waitForTimeout(400);
  await page.evaluate(() =>
    document.getElementById('companyInput').scrollIntoView({ block:'center' }));

  const active = () => page.evaluate(() => ({
    id: document.activeElement && document.activeElement.id,
    company: document.getElementById('companyInput').value,
    rocket: document.getElementById('rocketInput').value }));
  const churn = async () => {  // everything that used to kill the keyboard
    await page.evaluate(() => {
      const s = window.RocketeryGame.state();
      s.fuel.batchEndsAt = Date.now() - 1;      // batch completes -> refreshAll
      s.res.iron += 5;                          // delivery
      window.RocketeryGame.refreshHUD();
      if (window.ProgramRefresh) window.ProgramRefresh();
    });
    await page.waitForTimeout(450);
  };

  // tap company input, type slowly across churn ticks
  await page.click('#companyInput');
  await page.keyboard.type('Salatiga ', { delay: 60 });
  await churn();
  let a = await active();
  check('focus+value survive fuel batch while typing company',
    a.id === 'companyInput' && a.company === 'Salatiga ', JSON.stringify(a));
  await page.keyboard.type('Spaceworks', { delay: 60 });
  await churn(); await churn();
  a = await active();
  check('company fully typed across churn', a.id === 'companyInput' &&
    a.company === 'Salatiga Spaceworks', JSON.stringify(a));
  await page.screenshot({ path: DIST + 'v0.4.3-naming.png' });

  // Enter moves to rocket input; type there across churn too
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  a = await active();
  check('Enter moves focus company -> rocket', a.id === 'rocketInput', JSON.stringify(a));
  await page.keyboard.type('Merbabu-', { delay: 60 });
  await churn();
  await page.keyboard.type('1', { delay: 60 });
  await churn();
  a = await active();
  check('focus+values survive churn while typing rocket',
    a.id === 'rocketInput' && a.rocket === 'Merbabu-1' &&
    a.company === 'Salatiga Spaceworks', JSON.stringify(a));

  // unsaved draft survives a re-render after blur (tap panel heading area)
  await page.evaluate(() => document.querySelector('#program h3').click());
  await page.waitForTimeout(600);  // deferred render flushes
  a = await active();
  check('drafts survive deferred re-render after blur',
    a.company === 'Salatiga Spaceworks' && a.rocket === 'Merbabu-1',
    JSON.stringify(a));

  // real click on Save names
  await page.evaluate(() =>
    document.querySelector('[data-action="save-names"]').scrollIntoView({ block:'center' }));
  await page.click('[data-action="save-names"]');
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    return { company: s.company, rocket: s.rocketName,
      head: document.querySelector('#program h2').textContent };
  });
  check('Save names stores + header shows company',
    saved.company === 'Salatiga Spaceworks' && saved.rocket === 'Merbabu-1' &&
    saved.head.includes('Salatiga Spaceworks'), JSON.stringify(saved));

  // reload: names persist in save and refill the inputs
  await page.reload();
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.RocketeryProgram.open());
  await page.waitForTimeout(400);
  a = await active();
  const st = await page.evaluate(() => {
    const s = window.RocketeryGame.state();
    return { company: s.company, rocket: s.rocketName };
  });
  check('names persist after reload (state + inputs)',
    st.company === 'Salatiga Spaceworks' && st.rocket === 'Merbabu-1' &&
    a.company === 'Salatiga Spaceworks' && a.rocket === 'Merbabu-1',
    JSON.stringify({ st, a }));

  check('0 console/page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures ? failures + ' FAILURES' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
