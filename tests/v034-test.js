const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
let failures = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
  if (!ok) failures++;
};
const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width &&
  a.y < b.y + b.height && b.y < a.y + a.height;

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });

  for (const vp of [{ width: 915, height: 412, name: 'landscape-phone' },
                    { width: 1280, height: 800, name: 'desktop' }]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('https://api.github.com/**', route => route.fulfill({
      status: 200, contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ tag_name: 'v0.3.4',
        html_url: 'https://github.com/PatrickNoFilter/rocketery-3d/releases/tag/v0.3.4',
        assets: [{ name: 'Rocketery3D-v0.3.4.apk',
          browser_download_url: 'https://github.com/PatrickNoFilter/rocketery-3d/releases/download/v0.3.4/Rocketery3D-v0.3.4.apk' }] }) }));
    await page.goto('file://' + DIST + 'Rocketery3D-v0.3.4.html');
    await page.waitForTimeout(1500);
    check(vp.name + ' title v0.3.4', (await page.title()).includes('v0.3.4'), await page.title());

    // Program button at top, no overlap with menu btn / minimap / topbar
    const btn = await page.evaluate(() => {
      const r = id => { const e = document.getElementById(id);
        const b = e.getBoundingClientRect();
        return { x: b.x, y: b.y, width: b.width, height: b.height,
                 display: getComputedStyle(e).display }; };
      return { programBtn: r('programBtn'), menuBtn: r('menuBtn'),
               minimap: r('minimapWrap'), topbar: r('topbar'),
               mission: r('currentMission') };
    });
    check(vp.name + ' Program button at top (y<80)', btn.programBtn.y < 80, 'y=' + btn.programBtn.y);
    check(vp.name + ' Program btn right side', btn.programBtn.x > vp.width / 2, 'x=' + btn.programBtn.x);
    check(vp.name + ' Program btn no overlap menu/minimap/topbar/mission',
      !overlap(btn.programBtn, btn.menuBtn) && !overlap(btn.programBtn, btn.minimap) &&
      !overlap(btn.programBtn, btn.topbar) && !overlap(btn.programBtn, btn.mission));

    // Open menu: tabs vertical column left, content right
    await page.click('#menuBtn');
    await page.waitForTimeout(400);
    const lay = await page.evaluate(() => {
      const r = id => { const b = document.getElementById(id).getBoundingClientRect();
        return { x: b.x, y: b.y, width: b.width, height: b.height,
                 right: b.right, bottom: b.bottom }; };
      return { menu: r('menu'), tabs: r('menuTabs'), content: r('menuContent'),
        tM: r('tabMission'), tB: r('tabBuildings'), tU: r('tabUpdate'),
        missionRows: document.getElementById('missionList').children.length,
        footer: r('menuFooter') };
    });
    check(vp.name + ' tabs stacked vertically (Mission<Buildings<Update y)',
      lay.tM.y < lay.tB.y && lay.tB.y < lay.tU.y &&
      Math.abs(lay.tM.x - lay.tB.x) < 2 && Math.abs(lay.tB.x - lay.tU.x) < 2,
      JSON.stringify([lay.tM.y, lay.tB.y, lay.tU.y].map(Math.round)));
    check(vp.name + ' content right of tab column', lay.content.x >= lay.tabs.right - 1,
      'content.x=' + Math.round(lay.content.x) + ' tabs.right=' + Math.round(lay.tabs.right));
    check(vp.name + ' menu inside viewport',
      lay.menu.x >= 0 && lay.menu.y >= 0 && lay.menu.right <= vp.width + 1 &&
      lay.menu.bottom <= vp.height + 1,
      'menu=' + JSON.stringify([lay.menu.x, lay.menu.y, lay.menu.right, lay.menu.bottom].map(Math.round)));
    check(vp.name + ' mission rows render', lay.missionRows >= 22, 'rows=' + lay.missionRows);
    if (vp.name === 'landscape-phone')
      await page.screenshot({ path: DIST + 'v0.3.4-menu-column.png' });

    // Buildings tab: 7 cards in rows
    await page.click('#tabBuildings');
    await page.waitForTimeout(300);
    const bld = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#menuBuildings .card')];
      return { n: cards.length,
        ys: [...new Set(cards.map(c => Math.round(c.getBoundingClientRect().y)))],
        xs: [...new Set(cards.map(c => Math.round(c.getBoundingClientRect().x)))],
        text: document.getElementById('menuBuildings').textContent };
    });
    check(vp.name + ' 7 building cards', bld.n === 7, 'n=' + bld.n);
    check(vp.name + ' cards flow in rows (multiple x, wraps to >1 row)',
      bld.xs.length >= 2 && bld.ys.length >= 2,
      'xs=' + bld.xs.length + ' rows=' + bld.ys.length);
    check(vp.name + ' HQ locked state shown', /Mining depot first/.test(bld.text));

    // Update tab
    await page.click('#tabUpdate');
    await page.waitForTimeout(300);
    const upd = await page.evaluate(() => ({
      ver: document.getElementById('updCurVer').textContent,
      visible: getComputedStyle(document.getElementById('menuUpdate')).display }));
    check(vp.name + ' update tab v0.3.4 visible',
      upd.ver === 'v0.3.4' && upd.visible !== 'none', JSON.stringify(upd));

    // Close menu, open Program from top button: panel anchored top
    await page.click('#menuClose');
    await page.waitForTimeout(200);
    await page.click('#programBtn');
    await page.waitForTimeout(500);
    const prog = await page.evaluate(() => {
      const b = document.getElementById('program').getBoundingClientRect();
      return { x: b.x, y: b.y, right: b.right, bottom: b.bottom,
        display: getComputedStyle(document.getElementById('program')).display,
        text: document.getElementById('program').textContent.slice(0, 60) };
    });
    check(vp.name + ' Program panel opens from top (y<80, right side)',
      prog.display !== 'none' && prog.y < 80 && prog.x > vp.width / 3,
      'y=' + Math.round(prog.y) + ' x=' + Math.round(prog.x));
    check(vp.name + ' Program panel inside viewport',
      prog.right <= vp.width + 1 && prog.bottom <= vp.height + 1,
      'bottom=' + Math.round(prog.bottom) + '/' + vp.height);
    if (vp.name === 'landscape-phone')
      await page.screenshot({ path: DIST + 'v0.3.4-program-top.png' });

    check(vp.name + ' 0 console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(failures ? failures + ' FAILURES' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})();
