/* v0.4.0 in-app update: mocked Android shell bridge.
   - bridge present + release with www zip/manifest -> "Update inside app",
     progress callbacks, applied -> reload, ping, up to date
   - migrated save (old file:// origin) restored on new origin
   - bridge absent -> APK download fallback wording
   - offline manual check -> graceful error
   - Update tab shows shell vs bundle versions */
const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
let failures = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
  if (!ok) failures++;
};
const release = tag => JSON.stringify({
  tag_name: tag, html_url: 'https://github.com/PatrickNoFilter/rocketery-3d/releases/tag/' + tag,
  assets: [
    { name: 'Rocketery3D-' + tag + '.apk', size: 222217,
      browser_download_url: 'https://example.com/Rocketery3D-' + tag + '.apk' },
    { name: 'Rocketery3D-www-' + tag + '.zip', size: 198263,
      browser_download_url: 'https://example.com/Rocketery3D-www-' + tag + '.zip' },
    { name: 'update-manifest.json', size: 238,
      browser_download_url: 'https://example.com/update-manifest.json' }
  ] });

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });

  /* ---- phase 1: seed a save, capture it as "migrated" data ---- */
  let ctx = await browser.newContext({ viewport: { width: 915, height: 412 } });
  let page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  let latestTag = 'v0.4.0';
  await page.route('https://api.github.com/**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' }, body: release(latestTag) }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.4.0.html');
  await page.waitForTimeout(1500);
  check('title v0.4.0', (await page.title()).includes('v0.4.0'));
  const migrated = await page.evaluate(() => {
    const env = window.RocketerySave.exportEnvelope();
    env.state.res.iron = 777;
    const data = { 'rocketery3d-save-v2': JSON.stringify(env),
                   'rocketery3d-device': 'dev-migrated' };
    return JSON.stringify(data);
  });
  await ctx.close();

  /* ---- phase 2: bridge present, empty localStorage, migrated save,
         newer release with zip+manifest ---- */
  ctx = await browser.newContext({ viewport: { width: 915, height: 412 } });
  page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  latestTag = 'v0.4.1';
  let appliedManifestUrl = null;
  await page.exposeFunction('__mockApplied', url => { appliedManifestUrl = url; });
  await page.addInitScript(migratedJson => {
    window.__mock = { pings: [], progress: [] };
    window.RocketeryShell = {
      shellVersion: () => '0.4.0',
      bundleVersion: () => localStorage.getItem('mock-bundle') || '0.4.0',
      needsSaveMigration: () => false,
      takeMigratedSave: () => {
        if (localStorage.getItem('mock-took')) return '';
        localStorage.setItem('mock-took', '1');
        return migratedJson;
      },
      ping: v => { window.__mock.pings.push(v); },
      applyUpdate: url => {
        window.__mockApplied(url);
        const steps = [[5, 'Downloading update… 0%'], [40, 'Downloading update… 55%'],
                       [72, 'Verifying download…'], [92, 'Applying update…'],
                       [100, 'Restarting with v0.4.1…']];
        steps.forEach(([pct, stage], i) => setTimeout(() => {
          window.__mock.progress.push(pct);
          window.__rocketeryUpdateProgress(pct, stage);
          if (pct === 100) {
            localStorage.setItem('mock-bundle', '0.4.1');
            setTimeout(() => location.reload(), 150);
          }
        }, 120 * (i + 1)));
      },
      resetBundle: () => true
    };
  }, migrated);
  await page.route('https://api.github.com/**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' }, body: release(latestTag) }));
  // serve like the shell does: fixed https://rocketery.local/ origin
  const fs = require('fs');
  await page.route('https://rocketery.local/**', route => route.fulfill({
    status: 200, contentType: 'text/html',
    body: fs.readFileSync(DIST + 'Rocketery3D-v0.4.0.html', 'utf8') }));
  await page.goto('https://rocketery.local/index.html');
  await page.waitForTimeout(1800);

  const iron = await page.evaluate(() => window.RocketeryGame.state().res.iron);
  check('migrated save restored (iron 777)', iron === 777, 'iron=' + iron);
  const pings = await page.evaluate(() => window.__mock.pings);
  check('bridge pinged with bundle version', pings.includes('0.4.0'), pings.join(','));

  // startup banner (3 s check) offers in-app update
  await page.waitForTimeout(2600);
  const banner = await page.evaluate(() => ({
    display: document.getElementById('updateBanner').style.display,
    title: document.getElementById('updBannerTitle').textContent,
    text: document.getElementById('updBannerText').textContent,
    btn: document.getElementById('updBannerNow').textContent }));
  check('banner shows v0.4.1', banner.display === 'block' && /v0\.4\.1/.test(banner.title),
        banner.title);
  check('banner offers in-app update', /inside the app/.test(banner.text) &&
        banner.btn === 'Update inside app', banner.text + ' | ' + banner.btn);
  await page.screenshot({ path: DIST + 'v0.4.0-inapp-update.png' });

  // Update tab: shell vs bundle
  await page.evaluate(() => {
    document.getElementById('updateBanner').style.display = 'none';
    window.RocketeryGame.openMenu('update');
  });
  await page.waitForTimeout(400);
  const shellLine = await page.evaluate(() =>
    document.getElementById('updShellVer').textContent);
  check('update tab shell/bundle versions',
        /App shell v0\.4\.0/.test(shellLine) && /game bundle v0\.4\.0/.test(shellLine),
        shellLine);

  // manual check -> Update inside app button
  await page.click('#updCheckBtn');
  await page.waitForTimeout(800);
  const nowBtn = await page.evaluate(() => ({
    label: document.getElementById('updNowBtn').textContent,
    display: document.getElementById('updNowBtn').style.display,
    status: document.getElementById('updStatus').textContent }));
  check('manual check finds v0.4.1 in-app', nowBtn.label === 'Update inside app' &&
        nowBtn.display === 'block' && /inside the app/.test(nowBtn.status),
        nowBtn.status);

  // apply: progress -> reload (mock flips release to v0.4.0 after apply
  // is not possible mid-flight; instead assert reload happened via
  // mock-bundle + save still intact, banner may reappear: dismiss it)
  await page.click('#updNowBtn');
  await page.waitForTimeout(500);
  const prog = await page.evaluate(() =>
    document.getElementById('updBannerText').textContent);
  check('progress shown during download', /%\)/.test(prog), prog);
  await page.waitForTimeout(2200);   // mock finishes + reloads
  const after = await page.evaluate(() => ({
    bundle: localStorage.getItem('mock-bundle'),
    iron: window.RocketeryGame.state().res.iron,
    shellLine: document.getElementById('updShellVer').textContent,
    pings: window.__mock.pings }));
  check('applyUpdate called with manifest URL',
        appliedManifestUrl === 'https://example.com/update-manifest.json',
        String(appliedManifestUrl));
  check('reloaded on new bundle, save intact',
        after.bundle === '0.4.1' && after.iron === 777,
        JSON.stringify(after));
  check('update tab shows bundle v0.4.1 after reload',
        /game bundle v0\.4\.1/.test(after.shellLine), after.shellLine);
  check('ping after reload', after.pings.includes('0.4.0'), after.pings.join(','));
  await ctx.close();

  /* ---- phase 3: no bridge -> APK fallback; offline -> error ---- */
  ctx = await browser.newContext({ viewport: { width: 915, height: 412 } });
  page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  let offline = false;
  await page.route('https://api.github.com/**', route => offline
    ? route.abort()
    : route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' }, body: release('v0.4.1') }));
  await page.goto('file://' + DIST + 'Rocketery3D-v0.4.0.html');
  await page.waitForTimeout(4400);
  const fb = await page.evaluate(() => ({
    text: document.getElementById('updBannerText').textContent,
    btn: document.getElementById('updBannerNow').textContent,
    shellLine: document.getElementById('updShellVer').textContent }));
  check('browser fallback offers APK', /Download the new APK/.test(fb.text) &&
        fb.btn === 'Update now', fb.text + ' | ' + fb.btn);
  check('browser version line', /Browser version/.test(fb.shellLine), fb.shellLine);
  offline = true;
  await page.evaluate(() => {
    document.getElementById('updateBanner').style.display = 'none';
    window.RocketeryGame.openMenu('update');
  });
  await page.click('#updCheckBtn');
  await page.waitForTimeout(800);
  const off = await page.evaluate(() =>
    document.getElementById('updStatus').textContent);
  check('offline check graceful error', /Could not check/.test(off), off);
  await ctx.close();

  const realErrors = errors.filter(e => !/ERR_FAILED/.test(e)); // offline abort
  check('0 console/page errors', realErrors.length === 0, realErrors.join(' | '));
  await browser.close();
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
