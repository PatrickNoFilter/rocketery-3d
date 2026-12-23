'use strict';
/* Rocketery 3D v0.4.5 — background music (his word 2026-12-23: "Also
   add bgm"). Fully procedural WebAudio: no audio files, no copyrighted
   music, works offline, adds ~5 KB to the bundle.

   The loop: calm space-industrial ambience at 72 BPM. A four-bar chord
   progression (Am9 – Fmaj7 – Cmaj9 – G6) of soft detuned pads, a round
   sub bass on each root, and a sparse bell arpeggio through a dotted
   echo. Arpeggio pattern and pad voicing rotate each loop, with an
   occasional high sparkle note, so it can run for a long session
   without grating. During flight (body.flying) a gentle eighth-note
   pulse joins and the arpeggio brightens.

   Rules honoured:
   - Nothing sounds before the first user tap/key (autoplay policy);
     the AudioContext is not even created until then.
   - 🔊/🔇 toggle in the HUD; the mute choice persists in settings
     (localStorage, survives save resets and bundle updates).
   - Pauses when the tab/app is hidden, resumes on return.
   - Modest default volume through a compressor, so no clipping. */
(function () {
  var MUTE_KEY = 'rocketery3d-bgm-muted';
  var muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) {}

  var ctx = null, master = null, echoIn = null, padBus = null;
  var started = false;          // context created + scheduler running
  var timer = null;
  var nextBarTime = 0, barIndex = 0;
  var stats = { bars: 0, notes: 0 };

  var BPM = 72, BEAT = 60 / BPM, BAR = BEAT * 4;
  /* midi note numbers: bass root + pad voicing per chord */
  var CHORDS = [
    { bass: 45, pad: [57, 60, 64, 71] },  // Am9
    { bass: 41, pad: [53, 57, 60, 64] },  // Fmaj7
    { bass: 36, pad: [52, 55, 59, 62] },  // Cmaj9 (bass C2)
    { bass: 43, pad: [55, 59, 62, 64] }   // G6
  ];
  var ARP_PATTERNS = [
    [0, 1, 2, 3, 2, 1, 2, 3],
    [3, 2, 1, 2, 3, 1, 2, 1],
    [0, 2, 1, 3, 2, 1, 3, 2]
  ];
  var ARP_STEPS = [0, 2, 3, 5, 6]; // sparse: 5 of 8 eighth-notes
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function flying() { return document.body.classList.contains('flying'); }

  /* ---------- toggle button ---------- */
  var btn = document.createElement('button');
  btn.id = 'bgmBtn';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Toggle background music');
  function paintBtn() {
    btn.textContent = muted ? '🔇' : '🔊';
    btn.title = muted ? 'Music off — tap to play' : 'Music on — tap to mute';
    btn.classList.toggle('muted', muted);
  }
  paintBtn();
  document.body.appendChild(btn);
  btn.addEventListener('click', function (ev) {
    ev.stopPropagation();
    setMuted(!muted);
  });

  function setMuted(m) {
    muted = m;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) {}
    paintBtn();
    if (m) {
      if (ctx && ctx.state === 'running') ctx.suspend();
    } else {
      ensureStarted(); // the tap on the button is the user gesture
      if (ctx && ctx.state === 'suspended' && !document.hidden) ctx.resume();
    }
  }

  /* ---------- audio graph ---------- */
  function ensureStarted() {
    if (started) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    /* playback latency: bigger audio buffer = no crackle when the
       game thread hitches; music doesn't need low latency */
    ctx = new AC({ latencyHint: 'playback' });
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(comp);
    /* dotted-eighth echo for the arpeggio */
    var delay = ctx.createDelay(1);
    delay.delayTime.value = BEAT * 0.75;
    var fb = ctx.createGain(); fb.gain.value = 0.32;
    var wet = ctx.createGain(); wet.gain.value = 0.35;
    var damp = ctx.createBiquadFilter();
    damp.type = 'lowpass'; damp.frequency.value = 1800;
    /* one shared lowpass for all pad voices (was a filter per note) */
    padBus = ctx.createBiquadFilter();
    padBus.type = 'lowpass'; padBus.frequency.value = 1100;
    padBus.connect(master);
    echoIn = ctx.createGain();
    echoIn.connect(delay); delay.connect(damp); damp.connect(fb);
    fb.connect(delay); damp.connect(wet); wet.connect(master);
    started = true;
    nextBarTime = ctx.currentTime + 0.15;
    barIndex = 0;
    timer = setInterval(scheduler, 300);
    scheduler();
    /* fade in gently, never a blast */
    master.gain.setTargetAtTime(0.85, ctx.currentTime, 1.2);
    if (ctx.state === 'suspended' && !muted && !document.hidden) ctx.resume();
  }

  function tone(opts) {
    var o = ctx.createOscillator();
    o.type = opts.type || 'sine';
    o.frequency.value = mtof(opts.midi);
    if (opts.detune) o.detune.value = opts.detune;
    var g = ctx.createGain();
    var t = opts.at, dur = opts.dur, peak = opts.gain;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + (opts.attack || 0.02));
    g.gain.setTargetAtTime(0, t + dur * 0.55, dur * 0.22);
    o.connect(g);
    var node = g;
    if (opts.pad && padBus) node.connect(padBus);
    else node.connect(master);
    if (opts.echo && echoIn) node.connect(echoIn);
    o.start(t);
    o.stop(t + dur + 1.5);
    stats.notes++;
  }

  function scheduleBar(bar, at) {
    var chord = CHORDS[bar % CHORDS.length];
    var loop = Math.floor(bar / CHORDS.length);
    var fly = flying();
    /* pad: two detuned triangles per chord tone, slow swell, and the
       top voice lifts an octave on alternate loops for variation */
    chord.pad.forEach(function (m, i) {
      var note = m + (i === 3 && loop % 2 === 1 ? 12 : 0);
      [-6, 6].forEach(function (det) {
        tone({ midi: note, type: 'triangle', detune: det, at: at,
               dur: BAR * 1.05, gain: 0.020, attack: BAR * 0.3, pad: true });
      });
    });
    /* bass: root on beat 1, soft fifth pickup late in the bar */
    tone({ midi: chord.bass, type: 'sine', at: at, dur: BAR * 0.9,
           gain: 0.075, attack: 0.03 });
    tone({ midi: chord.bass + 7, type: 'sine', at: at + BEAT * 3,
           dur: BEAT * 0.9, gain: 0.035, attack: 0.03 });
    /* arpeggio bells, pattern rotates per loop */
    var pat = ARP_PATTERNS[loop % ARP_PATTERNS.length];
    ARP_STEPS.forEach(function (step, i) {
      var idx = pat[(step + i) % pat.length];
      tone({ midi: chord.pad[idx] + 12, type: 'sine',
             at: at + step * BEAT / 2, dur: BEAT * 1.4,
             gain: fly ? 0.050 : 0.038, attack: 0.005, echo: true });
    });
    /* occasional high sparkle at the end of every other loop */
    if (bar % CHORDS.length === 3 && loop % 2 === 1) {
      tone({ midi: chord.pad[3] + 24, type: 'sine',
             at: at + BEAT * 3.5, dur: BEAT * 2, gain: 0.022,
             attack: 0.01, echo: true });
    }
    /* flight pulse: soft eighth-note root/octave heartbeat */
    if (fly) {
      for (var s = 0; s < 8; s++) {
        tone({ midi: chord.bass + 12 + (s % 2 ? 12 : 0),
               type: 'triangle', at: at + s * BEAT / 2,
               dur: BEAT * 0.42, gain: 0.026, attack: 0.008, pad: true });
      }
    }
    stats.bars++;
  }

  function scheduler() {
    if (!ctx || ctx.state !== 'running') return;
    if (padBus) padBus.frequency.setTargetAtTime(
      flying() ? 1600 : 1100, ctx.currentTime, 0.8);
    while (nextBarTime < ctx.currentTime + 1.8) {
      scheduleBar(barIndex, nextBarTime);
      nextBarTime += BAR;
      barIndex++;
    }
  }

  /* ---------- lifecycle ---------- */
  function firstGesture(ev) {
    if (muted) return;                    // respect a saved mute
    if (ev && ev.target === btn) return;  // button handles itself
    ensureStarted();
    if (ctx && ctx.state === 'suspended' && !document.hidden) ctx.resume();
  }
  window.addEventListener('pointerdown', firstGesture, true);
  window.addEventListener('keydown', firstGesture, true);

  document.addEventListener('visibilitychange', function () {
    if (!ctx) return;
    if (document.hidden) {
      if (ctx.state === 'running') ctx.suspend();
    } else if (!muted && ctx.state === 'suspended') {
      /* resync the schedule so we don't burst-schedule missed bars */
      nextBarTime = Math.max(nextBarTime, ctx.currentTime + 0.15);
      ctx.resume();
    }
  });
  window.addEventListener('pagehide', function () {
    if (ctx && ctx.state === 'running') ctx.suspend();
  });

  /* test/debug surface */
  window.RocketeryBGM = {
    started: function () { return started; },
    muted: function () { return muted; },
    state: function () { return ctx ? ctx.state : 'none'; },
    stats: function () { return { bars: stats.bars, notes: stats.notes }; },
    toggle: function () { setMuted(!muted); }
  };
})();
