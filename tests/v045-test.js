/* v0.4.5 background music (his word: "Also add bgm").
   Procedural WebAudio loop, no audio files. Test with an instrumented
   AudioContext stub: no context before first gesture, starts after
   tap, toggle mutes/unmutes + persists across reload, saved mute is
   respected on first tap, visibilitychange pauses/resumes. */
const { chromium } = require('/home/hatch/workspace/explainer-video/node_modules/playwright-core');
const DIST = process.env.HOME + '/workspace/rocketery-3d/dist/';
let failures = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL'), name, extra || '');
  if (!ok) failures++;
};

const STUB = () => {
  window.__audio = { created: 0, oscStarted: 0, suspends: 0, resumes: 0 };
  const param = v => ({ value: v || 0,
    setValueAtTime() {}, linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}, setTargetAtTime() {},
    cancelScheduledValues() {} });
  const node = extra => Object.assign(
    { connect() {}, disconnect() {} }, extra || {});
  class FakeCtx {
    constructor() {
      window.__audio.created++;
      this.state = 'running';
      this.destination = node();
      this._t0 = performance.now();
    }
    get currentTime() { return (performance.now() - this._t0) / 1000; }
    createGain() { return node({ gain: param(1) }); }
    createOscillator() {
      return node({ type: 'sine', frequency: param(440), detune: param(0),
        start() { window.__audio.oscStarted++; }, stop() {} });
    }
    createBiquadFilter() {
      return node({ type: 'lowpass', frequency: param(1000), Q: param(1) });
    }
    createDelay() { return node({ delayTime: param(0) }); }
    createDynamicsCompressor() {
      return node({ threshold: param(0), ratio: param(1) });
    }
    suspend() { window.__audio.suspends++; this.state = 'suspended';
      return Promise.resolve(); }
    resume() { window.__audio.resumes++; this.state = 'running';
      return Promise.resolve(); }
  }
  window.AudioContext = FakeCtx;
  window.webkitAudioContext = FakeCtx;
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
    body: JSON.stringify({ tag_name: 'v0.4.5', html_url: 'x',
      assets: [{ name: 'Rocketery3D-v0.4.5.apk', browser_download_url: 'x' },
               { name: 'Rocketery3D-www-v0.4.5.zip', browser_download_url: 'x' },
               { name: 'update-manifest.json', browser_download_url: 'x' }] }) }));
  await page.addInitScript(STUB);
  await page.goto('file://' + DIST + 'Rocketery3D-v0.4.5.html');
  await page.waitForTimeout(1500);
  check('title v0.4.5', (await page.title()).includes('v0.4.5'));

  // --- no audio before gesture; toggle visible showing 🔊 ---
  let s = await page.evaluate(() => ({
    created: window.__audio.created,
    started: window.RocketeryBGM.started(),
    muted: window.RocketeryBGM.muted(),
    btn: document.getElementById('bgmBtn').textContent,
    btnBox: (() => { const r = document.getElementById('bgmBtn')
      .getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height }; })()
  }));
  check('no AudioContext before first tap', s.created === 0 && !s.started,
    JSON.stringify(s));
  check('toggle visible 🔊 in viewport',
    s.btn === '🔊' && !s.muted && s.btnBox.x + s.btnBox.w <= 915 &&
    s.btnBox.y + s.btnBox.h <= 412, JSON.stringify(s.btnBox));

  // --- first tap on the map starts the music ---
  await page.mouse.click(450, 220);
  await page.waitForTimeout(600);
  s = await page.evaluate(() => ({
    created: window.__audio.created, osc: window.__audio.oscStarted,
    state: window.RocketeryBGM.state(),
    stats: window.RocketeryBGM.stats() }));
  check('music starts after tap (ctx running, notes scheduled)',
    s.created === 1 && s.state === 'running' && s.osc > 10 &&
    s.stats.bars >= 1, JSON.stringify(s));
  await page.screenshot({ path: DIST + 'v0.4.5-bgm.png' });

  // --- scheduler keeps looping (more bars over time) ---
  const bars0 = s.stats.bars;
  await page.waitForTimeout(3600); // > 1 bar at 72 BPM (3.33 s)
  s = await page.evaluate(() => window.RocketeryBGM.stats());
  check('loop keeps scheduling bars', s.bars > bars0, JSON.stringify(s));

  // --- flight intensity: body.flying adds pulse notes per bar ---
  const notesBase = await page.evaluate(async () => {
    const a = window.RocketeryBGM.stats().notes;
    await new Promise(r => setTimeout(r, 3400));
    return window.RocketeryBGM.stats().notes - a;
  });
  const notesFly = await page.evaluate(async () => {
    document.body.classList.add('flying');
    const a = window.RocketeryBGM.stats().notes;
    await new Promise(r => setTimeout(r, 3400));
    document.body.classList.remove('flying');
    return window.RocketeryBGM.stats().notes - a;
  });
  check('flight adds pulse layer (more notes/bar)',
    notesFly > notesBase, `base=${notesBase} fly=${notesFly}`);

  // --- visibility: hidden pauses, visible resumes ---
  s = await page.evaluate(() => {
    Object.defineProperty(document, 'hidden',
      { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    return { state: window.RocketeryBGM.state(),
             suspends: window.__audio.suspends };
  });
  check('hidden tab pauses music', s.state === 'suspended' && s.suspends >= 1,
    JSON.stringify(s));
  s = await page.evaluate(() => {
    Object.defineProperty(document, 'hidden',
      { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    return { state: window.RocketeryBGM.state(),
             resumes: window.__audio.resumes };
  });
  check('visible again resumes music', s.state === 'running' && s.resumes >= 1,
    JSON.stringify(s));

  // --- toggle mutes, persists; unmute resumes ---
  await page.click('#bgmBtn');
  await page.waitForTimeout(200);
  s = await page.evaluate(() => ({
    muted: window.RocketeryBGM.muted(),
    state: window.RocketeryBGM.state(),
    btn: document.getElementById('bgmBtn').textContent,
    saved: localStorage.getItem('rocketery3d-bgm-muted') }));
  check('toggle mutes + persists choice',
    s.muted && s.state === 'suspended' && s.btn === '🔇' && s.saved === '1',
    JSON.stringify(s));

  // --- reload: saved mute respected, first tap does NOT start audio ---
  await page.reload();
  await page.waitForTimeout(1500);
  s = await page.evaluate(() => ({
    muted: window.RocketeryBGM.muted(),
    btn: document.getElementById('bgmBtn').textContent,
    created: window.__audio.created }));
  check('after reload mute persists 🔇, no ctx yet',
    s.muted && s.btn === '🔇' && s.created === 0, JSON.stringify(s));
  await page.mouse.click(450, 220);
  await page.waitForTimeout(400);
  s = await page.evaluate(() => ({ created: window.__audio.created,
    started: window.RocketeryBGM.started() }));
  check('tap on map respects saved mute (still silent)',
    s.created === 0 && !s.started, JSON.stringify(s));

  // --- tapping the toggle unmutes and starts music ---
  await page.click('#bgmBtn');
  await page.waitForTimeout(600);
  s = await page.evaluate(() => ({
    muted: window.RocketeryBGM.muted(),
    state: window.RocketeryBGM.state(),
    osc: window.__audio.oscStarted,
    btn: document.getElementById('bgmBtn').textContent,
    saved: localStorage.getItem('rocketery3d-bgm-muted') }));
  check('toggle unmutes, music starts, choice saved',
    !s.muted && s.state === 'running' && s.osc > 10 &&
    s.btn === '🔊' && s.saved === '0', JSON.stringify(s));

  check('0 console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASS');
  process.exit(failures ? 1 : 0);
})();
