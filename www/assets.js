'use strict';
/* Rocketery 3D asset library v1 (2026-12-23).
   Every model is procedural low-poly Three.js: no downloads, no binary
   assets, works offline in the single-file build and in a future APK.
   Rules: 1 tile = 2 world units; shared materials + cached geometries;
   static assets are merged by colour (one mesh per colour) so a detailed
   building costs ~6 draw calls, not ~25. Animated assets (truck, crew,
   rocket) stay unmerged with named parts. */
(function () {

var PALETTE = {
  ink:0x22303a, steel:0x8d979e, steelDark:0x5b666e, concrete:0xb9c2c9,
  wall:0xeef2f4, wallShade:0xd7e0e6, glass:0x9fd4e8, navy:0x123a52,
  blue:0x4f83cc, orange:0xf2a541, rust:0xb5651d, red:0xc94f4f,
  green:0x59a96a, pine:0x2f6b33, leaf:0x4c9440, trunk:0x7a5230,
  rock:0x8d979e, sand:0xd9c28f, white:0xf7fafc, black:0x22282c,
  yellow:0xf2c14e, purple:0x8a6fc9, copper:0xd97b3f, silver:0xc9d2d8,
  nickel:0x7fae7a, silica:0x9fd4e8, gas:0xf2c14e, moon:0xb8bcc0,
  moonDark:0x8a8f94, ice:0xcfeef7, titanium:0xa8b6c4
};

/* shared materials + geometry cache: one of each, reused everywhere */
var matCache = {}, geoCache = {};
function mat(color) {
  if (!matCache[color]) matCache[color] = new THREE.MeshLambertMaterial({ color: color });
  return matCache[color];
}
function geo(key, make) {
  if (!geoCache[key]) geoCache[key] = make();
  return geoCache[key];
}
function mesh(geometry, color, x, y, z, name) {
  var m = new THREE.Mesh(geometry, mat(color));
  m.position.set(x || 0, y || 0, z || 0);
  if (name) m.name = name;
  return m;
}
function box(w, h, d, color, x, y, z, name) {
  return mesh(geo('b' + w + ',' + h + ',' + d, function () {
    return new THREE.BoxGeometry(w, h, d);
  }), color, x, y, z, name);
}
function cyl(rt, rb, h, seg, color, x, y, z, name) {
  return mesh(geo('c' + rt + ',' + rb + ',' + h + ',' + seg, function () {
    return new THREE.CylinderGeometry(rt, rb, h, seg);
  }), color, x, y, z, name);
}
function cone(r, h, seg, color, x, y, z, name) {
  return mesh(geo('k' + r + ',' + h + ',' + seg, function () {
    return new THREE.ConeGeometry(r, h, seg);
  }), color, x, y, z, name);
}
function sph(r, color, x, y, z, name) {
  return mesh(geo('s' + r, function () {
    return new THREE.SphereGeometry(r, 9, 7);
  }), color, x, y, z, name);
}
function torus(r, t, color, x, y, z, name) {
  var m = mesh(geo('t' + r + ',' + t, function () {
    return new THREE.TorusGeometry(r, t, 8, 20);
  }), color, x, y, z, name);
  m.rotation.x = Math.PI / 2;   // horizontal ring around a vertical axis
  return m;
}

/* merge a static group into one mesh per colour (position+normal only) */
function mergeByColor(group) {
  group.updateMatrixWorld(true);
  var byColor = {};
  group.traverse(function (o) {
    if (!o.isMesh) return;
    var g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    var c = o.material.color.getHex();
    if (!byColor[c]) byColor[c] = [];
    byColor[c].push(g);
  });
  var out = new THREE.Group();
  Object.keys(byColor).forEach(function (c) {
    var geos = byColor[c], total = 0;
    geos.forEach(function (g) { total += g.attributes.position.count; });
    var pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), off = 0;
    geos.forEach(function (g) {
      pos.set(g.attributes.position.array, off * 3);
      nor.set(g.attributes.normal.array, off * 3);
      off += g.attributes.position.count;
      g.dispose();
    });
    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.add(new THREE.Mesh(merged, mat(parseInt(c, 10))));
  });
  return out;
}
function ghostify(group) {
  group.traverse(function (o) {
    if (o.isMesh) o.material = new THREE.MeshLambertMaterial({
      color: o.material.color.getHex(), transparent: true, opacity: 0.6, depthWrite: false });
  });
  return group;
}
var KEEP_NAMED = { load:1, wheel:1, beacon:1, flame:1, engine:1, leg:1, fin:1, arm:1, lamp:1 };
function mergeStaticParts(group) {
  /* merge everything except named animated parts, which stay addressable */
  group.updateMatrixWorld(true);
  var statics = [];
  (function walk(o) {
    if (o !== group && KEEP_NAMED[o.name]) return;
    if (o.isMesh) { statics.push(o); return; }
    o.children.slice().forEach(walk);
  })(group);
  var temp = new THREE.Group();
  statics.forEach(function (m) {
    var clone = new THREE.Mesh(m.geometry, m.material);
    clone.applyMatrix4(m.matrixWorld);
    temp.add(clone);
    if (m.parent) m.parent.remove(m);
  });
  var merged = mergeByColor(temp);
  merged.children.slice().forEach(function (m) { group.add(m); });
  return group;
}
function finish(group, opts) {
  opts = opts || {};
  var g = opts.raw ? group
        : opts.merge === false ? mergeStaticParts(group)
        : mergeByColor(group);
  if (opts.ghost) ghostify(g);
  return g;
}
function labelSprite(text, css) {
  /* v0.5.3: half-resolution label canvas (128x32) — same sprite size
     on screen, a quarter of the texture memory */
  var c = document.createElement('canvas'); c.width = 128; c.height = 32;
  var g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.beginPath();
  if (g.roundRect) g.roundRect(14, 4, 100, 24, 12); else g.rect(14, 4, 100, 24);
  g.fill();
  g.fillStyle = css; g.font = 'bold 15px system-ui,sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 17);
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  sp.scale.set(4.4, 1.1, 1); sp.renderOrder = 5;
  return sp;
}

/* ================= environment ================= */
function pineTree() {
  var g = new THREE.Group();
  g.add(cyl(0.13, 0.2, 0.9, 5, PALETTE.trunk, 0, 0.45, 0));
  g.add(cone(1.0, 1.9, 7, PALETTE.pine, 0, 1.65, 0));
  g.add(cone(0.72, 1.5, 7, PALETTE.pine, 0, 2.55, 0));
  g.add(cone(0.45, 1.1, 7, PALETTE.leaf, 0, 3.35, 0));
  return g;
}
function leafTree() {
  var g = new THREE.Group();
  g.add(cyl(0.16, 0.24, 1.3, 6, PALETTE.trunk, 0, 0.65, 0));
  g.add(sph(1.05, PALETTE.leaf, 0, 2.1, 0));
  g.add(sph(0.75, PALETTE.pine, 0.65, 1.65, 0.3));
  g.add(sph(0.65, PALETTE.leaf, -0.6, 1.8, -0.35));
  return g;
}
function rock() {
  var g = new THREE.Group();
  var r = mesh(geo('rock', function () { return new THREE.DodecahedronGeometry(0.65, 0); }),
    PALETTE.rock, 0, 0.4, 0);
  r.scale.y = 0.75; g.add(r);
  var r2 = mesh(geo('rock2', function () { return new THREE.DodecahedronGeometry(0.38, 0); }),
    PALETTE.steelDark, 0.55, 0.25, 0.3);
  g.add(r2);
  return g;
}
function bush() {
  var g = new THREE.Group();
  g.add(sph(0.55, PALETTE.leaf, 0, 0.45, 0));
  g.add(sph(0.4, PALETTE.pine, 0.45, 0.35, 0.2));
  g.add(sph(0.35, PALETTE.leaf, -0.42, 0.32, -0.15));
  return g;
}

/* ================= deposits (one silhouette per resource) ================= */
function depositBase() {
  var g = new THREE.Group();
  g.add(cyl(0.98, 1.1, 0.28, 8, 0x6f7a72, 0, 0.14, 0));
  return g;
}
function crystalCluster(color, n, tall) {
  var g = depositBase();
  for (var i = 0; i < n; i++) {
    var a = i * (Math.PI * 2 / n) + 0.4;
    var c = cone(0.3, tall * (0.75 + (i % 3) * 0.3), 5, color,
      Math.cos(a) * 0.45, tall * 0.42, Math.sin(a) * 0.45);
    c.rotation.set(Math.sin(a) * 0.32, 0, -Math.cos(a) * 0.32);
    g.add(c);
  }
  g.add(cone(0.38, tall * 1.25, 5, color, 0, tall * 0.6, 0));
  return g;
}
function oreBoulders(color) {
  var g = depositBase();
  [[0, 0.55, 0, 0.62], [0.55, 0.4, 0.35, 0.42], [-0.5, 0.42, -0.3, 0.46], [0.1, 0.95, -0.1, 0.4]]
    .forEach(function (p) {
      var b = mesh(geo('ore' + p[3], function () {
        return new THREE.DodecahedronGeometry(p[3], 0);
      }), PALETTE.steelDark, p[0], p[1], p[2]);
      g.add(b);
      g.add(sph(p[3] * 0.42, color, p[0] + p[3] * 0.55, p[1] + p[3] * 0.5, p[2] + p[3] * 0.3));
      g.add(sph(p[3] * 0.3, color, p[0] - p[3] * 0.4, p[1] + p[3] * 0.65, p[2] - p[3] * 0.2));
    });
  return g;
}
function gasVent() {
  var g = depositBase();
  g.add(cyl(0.32, 0.42, 1.1, 8, PALETTE.steel, 0, 0.8, 0));            // wellhead pipe
  g.add(torus(0.34, 0.07, PALETTE.red, 0, 1.42, 0));                    // valve wheel
  var pipe = cyl(0.13, 0.13, 1.3, 7, PALETTE.steelDark, 0.62, 0.95, 0);
  pipe.rotation.z = 0.5; g.add(pipe);
  g.add(cyl(0.45, 0.45, 0.95, 10, PALETTE.yellow, -0.55, 0.62, 0.3));  // storage tank
  g.add(sph(0.45, PALETTE.yellow, -0.55, 1.1, 0.3));
  var flame = cone(0.3, 1.0, 7, PALETTE.orange, 0.92, 1.85, 0, 'flame');
  g.add(flame);
  g.add(cone(0.17, 0.65, 7, PALETTE.yellow, 0.92, 1.8, 0));
  return g;
}
var DEPOSIT_MAKERS = {
  iron: function () { return oreBoulders(PALETTE.rust); },
  copper: function () { return oreBoulders(PALETTE.copper); },
  chromium: function () { return crystalCluster(PALETTE.silver, 5, 1.35); },
  nickel: function () { return crystalCluster(PALETTE.nickel, 4, 1.15); },
  silica: function () { return crystalCluster(PALETTE.silica, 6, 1.6); },
  gas: gasVent
};

/* ================= buildings ================= */
function windows(g, w, y, z, n, color) {
  for (var i = 0; i < n; i++)
    g.add(box(0.55, 0.55, 0.08, color || PALETTE.glass,
      -w / 2 + (i + 0.5) * (w / n), y, z));
}
function hq() {
  var g = new THREE.Group();
  g.add(box(3.5, 0.25, 3.5, PALETTE.concrete, 0, 0.12, 0));
  g.add(box(3.3, 1.8, 3.3, PALETTE.wall, 0, 1.1, 0));
  g.add(box(3.6, 0.35, 3.6, PALETTE.navy, 0, 2.15, 0));
  windows(g, 2.8, 1.35, 1.69, 3);
  g.add(box(0.95, 1.5, 0.1, PALETTE.ink, 0, 0.95, 1.68));            // door
  g.add(box(1.15, 2.7, 1.15, PALETTE.wallShade, -1.0, 1.55, -1.0));  // tower
  g.add(box(1.35, 0.3, 1.35, PALETTE.navy, -1.0, 3.05, -1.0));
  var dish = cone(0.9, 0.55, 12, PALETTE.white, -1.0, 3.65, -1.0);
  dish.rotation.z = 0.75; dish.rotation.x = -0.35; g.add(dish);
  g.add(cyl(0.05, 0.05, 1.6, 5, PALETTE.steelDark, 1.35, 3.0, -1.35)); // antenna mast
  g.add(sph(0.14, PALETTE.red, 1.35, 3.85, -1.35));
  g.add(box(1.5, 0.16, 0.7, PALETTE.blue, 0.75, 2.45, 1.55));         // sign board
  return g;
}
function scienceLab() {
  var g = new THREE.Group();
  g.add(box(3.65, 0.22, 3.65, PALETTE.concrete, 0, 0.11, 0));
  g.add(box(3.3, 1.7, 3.3, PALETTE.wall, 0, 1.05, 0));
  g.add(box(3.55, 0.32, 3.55, PALETTE.blue, 0, 2.05, 0));
  windows(g, 2.8, 1.3, 1.69, 3);
  g.add(box(0.9, 1.4, 0.1, PALETTE.ink, -1.0, 0.9, 1.68));
  var dome = sph(1.05, PALETTE.silver, 0.55, 2.2, -0.45);             // observatory dome
  dome.scale.y = 0.78; g.add(dome);
  var scope = cyl(0.22, 0.3, 1.7, 9, PALETTE.navy, 1.25, 3.05, -0.45);
  scope.rotation.z = -0.85; g.add(scope);
  g.add(cyl(0.34, 0.4, 0.9, 8, PALETTE.steel, -1.25, 2.55, -1.1));    // vent stack
  g.add(torus(0.42, 0.06, PALETTE.blue, -1.25, 3.02, -1.1));
  return g;
}
function engineWorkshop() {
  var g = new THREE.Group();
  g.add(box(3.65, 0.22, 3.65, PALETTE.concrete, 0, 0.11, 0));
  g.add(box(3.3, 1.9, 3.3, PALETTE.wallShade, 0, 1.15, 0));
  for (var i = 0; i < 3; i++) {                                        // sawtooth roof
    var tooth = box(1.15, 0.55, 3.45, PALETTE.rust, -1.15 + i * 1.15, 2.35, 0);
    tooth.rotation.z = 0.32; g.add(tooth);
  }
  g.add(box(1.9, 1.6, 0.12, PALETTE.steelDark, 0.35, 1.0, 1.7));       // roller door
  for (var j = 0; j < 4; j++)
    g.add(box(1.9, 0.09, 0.05, PALETTE.ink, 0.35, 0.45 + j * 0.38, 1.77));
  windows(g, 1.1, 1.65, 1.69, 1);
  g.add(cyl(0.3, 0.38, 1.9, 8, PALETTE.steelDark, -1.35, 2.9, -1.2));  // chimney
  g.add(cyl(0.42, 0.42, 0.28, 8, PALETTE.red, -1.35, 3.9, -1.2));
  var bell = cone(0.55, 0.8, 10, PALETTE.steel, 1.35, 0.75, 1.15);     // spare engine bell
  bell.rotation.x = Math.PI; g.add(bell);
  g.add(box(0.8, 0.8, 0.8, PALETTE.sand, -1.35, 0.55, 1.25));          // crate
  return g;
}
function fuelPlant() {
  var g = new THREE.Group();
  g.add(box(3.65, 0.22, 3.65, PALETTE.concrete, 0, 0.11, 0));
  g.add(box(3.2, 0.9, 1.5, PALETTE.wall, 0, 0.65, 0.85));
  windows(g, 2.4, 0.8, 1.64, 3);
  [[-0.95, PALETTE.green], [0.95, PALETTE.blue]].forEach(function (t) {
    g.add(cyl(0.82, 0.82, 2.5, 14, t[1], t[0], 1.45, -0.75));          // CH4 / LOX tanks
    g.add(sph(0.82, t[1], t[0], 2.7, -0.75));
    g.add(torus(0.84, 0.06, PALETTE.white, t[0], 1.9, -0.75));
    var pipe = cyl(0.11, 0.11, 1.5, 7, PALETTE.steel, t[0], 0.75, 0.1);
    pipe.rotation.x = Math.PI / 2; g.add(pipe);
  });
  var flare = cyl(0.09, 0.13, 2.6, 7, PALETTE.steelDark, 1.55, 1.5, 0.9);
  g.add(flare);
  g.add(cone(0.26, 0.8, 7, PALETTE.orange, 1.55, 3.15, 0.9, 'flame'));
  return g;
}
function assemblyBuilding() {
  var g = new THREE.Group();
  g.add(box(5.7, 0.25, 5.7, PALETTE.concrete, 0, 0.12, 0));
  g.add(box(5.3, 3.6, 5.3, PALETTE.wall, 0, 2.0, 0));
  var roof = cyl(2.75, 2.75, 5.4, 14, PALETTE.purple, 0, 3.8, 0);      // arched roof
  roof.rotation.x = Math.PI / 2; roof.scale.z = 0.42;                  // flatten the arch
  g.add(roof);
  g.add(box(2.3, 3.1, 0.16, PALETTE.steelDark, 0, 1.75, 2.7));         // hangar door
  for (var i = 0; i < 5; i++)
    g.add(box(2.3, 0.1, 0.06, PALETTE.ink, 0, 0.55 + i * 0.62, 2.8));
  g.add(box(0.18, 3.1, 0.06, PALETTE.yellow, 0, 1.75, 2.8));
  windows(g, 4.4, 3.1, 2.69, 4);
  g.add(box(1.7, 0.5, 0.14, PALETTE.navy, 0, 4.45, 2.72));             // sign
  [-2.2, 2.2].forEach(function (x) {
    g.add(cyl(0.07, 0.07, 1.1, 5, PALETTE.steelDark, x, 0.75, 2.95));  // door lights
    g.add(sph(0.16, PALETTE.yellow, x, 1.4, 2.95));
  });
  return g;
}
function launchPad() {
  var g = new THREE.Group();
  g.add(box(5.7, 0.4, 5.7, PALETTE.concrete, 0, 0.2, 0));
  g.add(box(3.2, 0.35, 3.2, PALETTE.steelDark, 0, 0.55, 0));           // mount table
  g.add(box(1.5, 0.2, 1.5, PALETTE.ink, 0, 0.8, 0));                   // flame hole
  [[-1.35, -1.35], [1.35, -1.35], [-1.35, 1.35], [1.35, 1.35]].forEach(function (p) {
    g.add(box(0.4, 0.9, 0.4, PALETTE.yellow, p[0], 0.85, p[1]));       // hold-down posts
  });
  var tx = -2.25, tz = -2.25;                                          // service tower
  [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]].forEach(function (p) {
    g.add(box(0.18, 7.2, 0.18, PALETTE.red, tx + p[0], 3.6, tz + p[1]));
  });
  for (var i = 0; i < 6; i++)
    g.add(box(0.95, 0.16, 0.95, PALETTE.steelDark, tx, 0.9 + i * 1.25, tz));
  g.add(box(1.9, 0.22, 0.5, PALETTE.red, tx + 1.05, 6.3, tz));         // crew arm
  g.add(box(1.5, 0.18, 0.4, PALETTE.steel, tx + 0.85, 4.4, tz));       // umbilical arm
  g.add(cyl(0.06, 0.1, 8.6, 6, PALETTE.steel, 2.45, 4.3, -2.45));      // lightning mast
  g.add(sph(0.16, PALETTE.red, 2.45, 8.7, -2.45));
  [[2.45, 2.45], [-2.45, 2.45]].forEach(function (p) {
    g.add(cyl(0.07, 0.07, 1.4, 5, PALETTE.steelDark, p[0], 0.9, p[1]));
    g.add(sph(0.2, PALETTE.yellow, p[0], 1.75, p[1]));                 // floodlights
  });
  return g;
}
var BUILDING_MAKERS = {
  hq: hq, lab: scienceLab, workshop: engineWorkshop,
  fuel: fuelPlant, assembly: assemblyBuilding, pad: launchPad,
  depot: miningDepot
};

/* ================= vehicles ================= */
function wheel(r, w) {
  var m = cyl(r, r, w, 12, PALETTE.black, 0, 0, 0);
  m.rotation.z = Math.PI / 2;
  var hub = cyl(r * 0.45, r * 0.45, w + 0.04, 8, PALETTE.steel, 0, 0, 0);
  hub.rotation.z = Math.PI / 2;
  var g = new THREE.Group(); g.add(m); g.add(hub); return g;
}
function miningTruck() {
  var g = new THREE.Group();
  g.add(box(1.2, 0.3, 2.5, PALETTE.steelDark, 0, 0.55, 0));            // chassis
  g.add(box(1.25, 0.65, 1.55, PALETTE.orange, 0, 0.95, -0.42));        // dump bed
  g.add(box(1.05, 0.18, 1.35, PALETTE.ink, 0, 1.3, -0.42));
  var load = box(1.0, 0.5, 1.3, PALETTE.rust, 0, 1.45, -0.42, 'load');
  load.visible = false; g.add(load);
  g.add(box(1.15, 0.95, 0.85, PALETTE.blue, 0, 1.05, 0.82));           // cab
  g.add(box(1.0, 0.45, 0.08, PALETTE.glass, 0, 1.28, 1.27));           // windshield
  g.add(box(0.06, 0.4, 0.6, PALETTE.glass, 0.6, 1.28, 0.82));
  g.add(box(0.06, 0.4, 0.6, PALETTE.glass, -0.6, 1.28, 0.82));
  g.add(box(1.2, 0.18, 0.25, PALETTE.steelDark, 0, 0.5, 1.32));        // bumper
  g.add(sph(0.11, PALETTE.yellow, 0.42, 0.78, 1.28));                  // headlights
  g.add(sph(0.11, PALETTE.yellow, -0.42, 0.78, 1.28));
  g.add(sph(0.13, PALETTE.orange, 0, 1.68, 0.82, 'beacon'));
  [[-0.62, 0.85], [0.62, 0.85], [-0.62, -0.85], [0.62, -0.85]].forEach(function (p) {
    var w = wheel(0.37, 0.26); w.position.set(p[0], 0.37, p[1]);
    w.name = 'wheel'; g.add(w);
  });
  return g;
}
function crawler() {  // rocket transporter for rollout (Step 5/6)
  var g = new THREE.Group();
  g.add(box(2.6, 0.5, 4.4, PALETTE.steelDark, 0, 0.75, 0));
  [-1.25, 1.25].forEach(function (x) {
    g.add(box(0.65, 0.85, 4.5, PALETTE.black, x, 0.45, 0));            // tracks
    for (var i = 0; i < 5; i++) {
      var w = wheel(0.3, 0.7); w.position.set(x, 0.45, -1.8 + i * 0.9); g.add(w);
    }
  });
  g.add(box(1.9, 0.35, 1.9, PALETTE.yellow, 0, 1.2, -0.6));            // mount ring base
  g.add(torus(0.85, 0.12, PALETTE.steel, 0, 1.5, -0.6));
  g.add(box(1.5, 1.0, 1.1, PALETTE.blue, 0, 1.5, 1.55));               // cab block
  g.add(box(1.3, 0.45, 0.08, PALETTE.glass, 0, 1.72, 2.12));
  return g;
}

/* ================= rocket (Step 6 assets, built now) ================= */
function engineBell(scale) {
  var g = new THREE.Group();
  g.add(cyl(0.16, 0.22, 0.35, 9, PALETTE.steelDark, 0, 0.45, 0));
  var bell = cone(0.42, 0.75, 12, PALETTE.steel, 0, 0, 0);
  bell.rotation.x = Math.PI; g.add(bell);
  g.add(torus(0.4, 0.05, PALETTE.ink, 0, -0.36, 0));
  if (scale) g.scale.set(scale, scale, scale);
  return g;
}
function booster() {
  var g = new THREE.Group();
  g.add(cyl(0.95, 0.95, 7.6, 18, PALETTE.white, 0, 4.6, 0));           // tank body
  g.add(cyl(0.97, 0.97, 0.5, 18, PALETTE.navy, 0, 8.15, 0));           // interstage band
  g.add(cyl(0.97, 0.97, 0.45, 18, PALETTE.orange, 0, 1.15, 0));
  g.add(box(0.5, 2.6, 0.1, PALETTE.blue, 0, 5.4, 0.96));               // livery stripe
  for (var i = 0; i < 4; i++) {                                        // grid fins
    var a = i * Math.PI / 2 + Math.PI / 4;
    var fin = box(0.08, 0.85, 0.7, PALETTE.steelDark,
      Math.cos(a) * 1.15, 7.55, Math.sin(a) * 1.15);
    fin.rotation.y = -a; g.add(fin);
  }
  for (var j = 0; j < 4; j++) {                                        // landing legs
    var b = j * Math.PI / 2;
    var leg = box(0.16, 2.2, 0.5, PALETTE.ink,
      Math.cos(b) * 1.25, 1.15, Math.sin(b) * 1.25, 'leg');
    leg.rotation.z = Math.cos(b) * 0.42;
    leg.rotation.x = -Math.sin(b) * 0.42;
    g.add(leg);
  }
  var center = engineBell(1.15); center.position.set(0, 0.55, 0);
  center.name = 'engine'; g.add(center);
  for (var k = 0; k < 4; k++) {
    var e = engineBell(0.85);
    var ang = k * Math.PI / 2 + Math.PI / 4;
    e.position.set(Math.cos(ang) * 0.58, 0.55, Math.sin(ang) * 0.58);
    e.name = 'engine'; g.add(e);
  }
  var flame = cone(0.75, 3.2, 12, PALETTE.orange, 0, -1.4, 0, 'flame');
  flame.rotation.x = Math.PI; flame.visible = false; g.add(flame);
  return g;
}
function ship() {
  var g = new THREE.Group();
  g.add(cyl(0.95, 0.95, 4.6, 18, PALETTE.white, 0, 2.9, 0));
  g.add(cone(0.95, 1.9, 18, PALETTE.white, 0, 6.15, 0));               // nose
  g.add(cyl(0.97, 0.97, 0.4, 18, PALETTE.red, 0, 1.0, 0));
  g.add(box(0.5, 1.8, 0.1, PALETTE.blue, 0, 3.6, 0.96));
  [-0.42, 0, 0.42].forEach(function (x) {
    g.add(sph(0.17, PALETTE.glass, x, 4.55, 0.88));                    // windows
  });
  for (var i = 0; i < 3; i++) {                                        // aero fins
    var a = i * (Math.PI * 2 / 3) + 0.5;
    var fin = box(0.1, 1.7, 0.95, PALETTE.steelDark,
      Math.cos(a) * 1.2, 1.5, Math.sin(a) * 1.2, 'fin');
    fin.rotation.y = -a + Math.PI / 2;
    fin.rotation.x = Math.sin(a) * 0.25;
    g.add(fin);
  }
  [-0.45, 0.45].forEach(function (x) {
    var e = engineBell(0.95); e.position.set(x, 0.5, 0);
    e.name = 'engine'; g.add(e);
  });
  var flame = cone(0.65, 2.8, 12, PALETTE.orange, 0, -1.2, 0, 'flame');
  flame.rotation.x = Math.PI; flame.visible = false; g.add(flame);
  return g;
}
function tankSegment() {
  var g = new THREE.Group();
  g.add(cyl(0.95, 0.95, 2.4, 18, PALETTE.silver, 0, 1.2, 0));
  g.add(torus(0.96, 0.07, PALETTE.steelDark, 0, 2.3, 0));
  g.add(torus(0.96, 0.07, PALETTE.steelDark, 0, 0.15, 0));
  g.add(box(0.4, 1.6, 0.1, PALETTE.green, 0, 1.2, 0.96));
  return g;
}

/* ================= crew (Step 5 assets) ================= */
function crewMember(suit, hat) {
  var g = new THREE.Group();
  g.add(cyl(0.26, 0.32, 0.85, 9, suit, 0, 0.85, 0));                   // torso
  g.add(sph(0.3, 0xf2c9a0, 0, 1.58, 0));                               // head
  var cap = sph(0.33, hat, 0, 1.68, 0); cap.scale.y = 0.62; g.add(cap);
  g.add(box(0.5, 0.08, 0.35, hat, 0, 1.66, 0.32));                     // brim
  [-0.42, 0.42].forEach(function (x) {
    var arm = cyl(0.11, 0.11, 0.75, 7, suit, x, 0.95, 0, 'arm');
    arm.rotation.z = x > 0 ? -0.35 : 0.35; g.add(arm);
    g.add(cyl(0.13, 0.15, 0.55, 7, PALETTE.ink, x * 0.45, 0.28, 0));   // legs
  });
  g.add(box(0.42, 0.5, 0.18, PALETTE.white, 0, 1.0, -0.34));           // backpack
  return g;
}

/* ================= Moon set (Step 7 assets) ================= */
function lunarHabitat() {
  var g = new THREE.Group();
  var hull = cyl(1.15, 1.15, 3.6, 14, PALETTE.white, 0, 1.35, 0);
  hull.rotation.z = Math.PI / 2; g.add(hull);
  g.add(sph(1.15, PALETTE.white, 1.8, 1.35, 0));
  g.add(sph(1.15, PALETTE.white, -1.8, 1.35, 0));
  [-1.2, 0, 1.2].forEach(function (x) {
    var ring = torus(1.17, 0.06, PALETTE.orange, x, 1.35, 0);
    ring.rotation.set(0, Math.PI / 2, 0);                              // around the hull axis
    g.add(ring);
    g.add(sph(0.24, PALETTE.glass, x, 1.65, 1.05));
    g.add(box(0.18, 0.7, 0.18, PALETTE.steelDark, x, 0.35, 0.75));
    g.add(box(0.18, 0.7, 0.18, PALETTE.steelDark, x, 0.35, -0.75));
  });
  g.add(box(0.8, 1.3, 0.14, PALETTE.ink, 0, 0.95, 1.14));              // airlock
  return g;
}
function solarPanel() {
  var g = new THREE.Group();
  g.add(cyl(0.09, 0.12, 1.1, 7, PALETTE.steelDark, 0, 0.55, 0));
  var panel = box(2.6, 0.1, 1.5, PALETTE.navy, 0, 1.45, 0);
  panel.rotation.x = -0.5; g.add(panel);
  for (var i = 0; i < 4; i++) {
    var cell = box(0.55, 0.05, 1.3, PALETTE.blue, -0.95 + i * 0.63, 1.52, 0.02);
    cell.rotation.x = -0.5; g.add(cell);
  }
  return g;
}
function lander() {
  var g = new THREE.Group();
  g.add(cyl(1.05, 1.25, 1.7, 10, PALETTE.silver, 0, 2.0, 0));
  g.add(cone(1.05, 0.9, 10, PALETTE.white, 0, 3.3, 0));
  g.add(sph(0.26, PALETTE.glass, 0, 2.5, 1.08));
  g.add(box(0.7, 1.1, 0.12, PALETTE.ink, 0, 1.8, 1.18));
  for (var i = 0; i < 4; i++) {
    var a = i * Math.PI / 2 + Math.PI / 4;
    var leg = cyl(0.09, 0.09, 2.0, 6, PALETTE.steelDark,
      Math.cos(a) * 1.35, 0.95, Math.sin(a) * 1.35, 'leg');
    leg.rotation.z = Math.cos(a) * 0.55;
    leg.rotation.x = -Math.sin(a) * 0.55;
    g.add(leg);
    g.add(cyl(0.42, 0.5, 0.14, 9, PALETTE.yellow,
      Math.cos(a) * 1.85, 0.08, Math.sin(a) * 1.85));
  }
  var e = engineBell(0.9); e.position.set(0, 1.0, 0); e.name = 'engine'; g.add(e);
  return g;
}
function moonRock() {
  var g = new THREE.Group();
  var r = mesh(geo('mrock', function () { return new THREE.DodecahedronGeometry(0.7, 0); }),
    PALETTE.moonDark, 0, 0.42, 0);
  r.scale.y = 0.7; g.add(r);
  return g;
}
var MOON_DEPOSITS = {
  ice: function () { return crystalCluster(PALETTE.ice, 6, 1.5); },
  titanium: function () { return oreBoulders(PALETTE.titanium); },
  regolith: function () {
    var g = depositBase();
    var mound = sph(0.85, PALETTE.moon, 0, 0.15, 0); mound.scale.y = 0.55; g.add(mound);
    g.add(sph(0.3, PALETTE.moonDark, 0.5, 0.45, 0.3));
    g.add(sph(0.22, PALETTE.moonDark, -0.45, 0.4, -0.25));
    return g;
  }
};

/* ================= mining (v0.2.2: hand -> truck -> robot) ================= */
function minerHuman() {
  var g = crewMember(PALETTE.rust, PALETTE.yellow);       // hi-vis miner
  g.add(sph(0.12, PALETTE.yellow, 0, 1.78, 0.3, 'lamp')); // helmet lamp
  var pick = new THREE.Group(); pick.name = 'pick';
  var handle = cyl(0.045, 0.045, 1.05, 6, PALETTE.trunk, 0, 0, 0);
  pick.add(handle);
  var head = box(0.85, 0.11, 0.11, PALETTE.steelDark, 0, 0.52, 0);
  pick.add(head);
  [-0.42, 0.42].forEach(function (x) {
    var tip = cone(0.09, 0.3, 6, PALETTE.steel, x, 0.4, 0);
    tip.rotation.z = x > 0 ? -0.5 : 0.5;
    pick.add(tip);
  });
  pick.position.set(0.55, 1.0, 0.25);
  pick.rotation.z = -0.5;
  g.add(pick);
  var sack = box(0.45, 0.55, 0.3, PALETTE.sand, 0, 0.95, -0.42, 'load');
  sack.visible = false; g.add(sack);
  return g;
}
function miningDepot() {
  var g = new THREE.Group();
  g.add(box(3.7, 0.25, 3.7, PALETTE.concrete, 0, 0.12, 0));
  g.add(box(2.6, 1.7, 2.2, PALETTE.sand, -0.3, 1.05, -0.4));        // shed
  var roof = box(2.9, 0.22, 2.5, PALETTE.rust, -0.3, 2.05, -0.4);
  roof.rotation.z = 0.1; g.add(roof);
  g.add(box(1.5, 1.35, 0.14, PALETTE.ink, -0.3, 0.9, 0.72));        // garage door
  for (var i = 0; i < 4; i++)
    g.add(box(1.5, 0.08, 0.05, PALETTE.steel, -0.3, 0.45 + i * 0.34, 0.8));
  /* headframe tower with wheel */
  [[1.15, -1.15], [1.75, -1.15], [1.15, -0.55], [1.75, -0.55]].forEach(function (p) {
    g.add(box(0.14, 3.6, 0.14, PALETTE.trunk, p[0], 1.8, p[1]));
  });
  g.add(box(0.85, 0.16, 0.85, PALETTE.trunk, 1.45, 3.65, -0.85));
  var wheelTop = torus(0.42, 0.09, PALETTE.steelDark, 1.45, 3.25, -0.85, 'wheel');
  g.add(wheelTop);
  g.add(cyl(0.03, 0.03, 2.2, 5, PALETTE.ink, 1.45, 2.0, -0.85));    // cable
  g.add(box(0.5, 0.5, 0.5, PALETTE.steelDark, 1.45, 0.85, -0.85));  // ore bucket
  /* conveyor + ore pile */
  var belt = box(2.4, 0.16, 0.55, PALETTE.ink, 0.55, 1.05, 1.25);
  belt.rotation.z = -0.32; g.add(belt);
  [[-0.35, 0.55], [1.45, 1.35]].forEach(function (p) {
    g.add(box(0.12, p[1] * 2, 0.12, PALETTE.steelDark, p[0], p[1], 1.25));
  });
  g.add(cone(0.85, 0.95, 9, PALETTE.rust, 1.65, 0.48, 1.3));        // ore pile
  g.add(cone(0.5, 0.6, 8, PALETTE.copper, 0.95, 0.3, 1.55));
  windows(g, 2.2, 1.55, 0.72, 2);
  g.add(box(1.5, 0.45, 0.12, PALETTE.navy, -0.3, 2.45, 0.72));      // sign
  return g;
}
function robotMiner() {
  var g = new THREE.Group();
  [-0.55, 0.55].forEach(function (x) {
    g.add(box(0.42, 0.55, 1.7, PALETTE.black, x, 0.32, 0));         // tracks
    for (var i = 0; i < 4; i++)
      g.add(cyl(0.17, 0.17, 0.46, 9, PALETTE.steelDark, x, 0.3, -0.6 + i * 0.4));
  });
  g.add(box(1.25, 0.75, 1.45, PALETTE.yellow, 0, 0.95, -0.1));      // body
  g.add(box(1.0, 0.5, 0.9, PALETTE.steelDark, 0, 1.55, -0.35));     // hopper
  g.add(box(0.85, 0.22, 0.75, PALETTE.rust, 0, 1.85, -0.35));       // ore in hopper
  g.add(sph(0.13, PALETTE.red, 0, 2.05, -0.35, 'beacon'));
  var arm = new THREE.Group(); arm.name = 'arm';
  var boom = box(0.24, 0.24, 1.5, PALETTE.steelDark, 0, 0, 0.7);
  arm.add(boom);
  var drill = cone(0.34, 1.15, 9, PALETTE.steel, 0, -0.45, 1.45, 'drill');
  drill.rotation.x = Math.PI;
  arm.add(drill);
  arm.add(cyl(0.2, 0.24, 0.45, 9, PALETTE.rust, 0, 0.18, 1.45));    // drill motor
  arm.position.set(0, 1.25, 0.55);
  arm.rotation.x = 0.35;
  g.add(arm);
  g.add(sph(0.11, PALETTE.glass, -0.3, 1.25, 0.65));                // sensor eyes
  g.add(sph(0.11, PALETTE.glass, 0.3, 1.25, 0.65));
  return g;
}

/* ================= props ================= */
function crate() {
  var g = new THREE.Group();
  g.add(box(0.9, 0.9, 0.9, PALETTE.sand, 0, 0.45, 0));
  g.add(box(0.96, 0.16, 0.96, PALETTE.trunk, 0, 0.88, 0));
  g.add(box(0.16, 0.9, 0.96, PALETTE.trunk, 0, 0.45, 0));
  return g;
}
function barrel(color) {
  var g = new THREE.Group();
  g.add(cyl(0.36, 0.36, 0.95, 12, color || PALETTE.blue, 0, 0.48, 0));
  g.add(torus(0.37, 0.04, PALETTE.steelDark, 0, 0.75, 0));
  g.add(torus(0.37, 0.04, PALETTE.steelDark, 0, 0.25, 0));
  return g;
}
function lampPost() {
  var g = new THREE.Group();
  g.add(cyl(0.07, 0.1, 2.2, 7, PALETTE.steelDark, 0, 1.1, 0));
  g.add(sph(0.22, PALETTE.yellow, 0, 2.35, 0, 'lamp'));
  g.add(cone(0.34, 0.3, 9, PALETTE.navy, 0, 2.6, 0));
  return g;
}

/* ================= canvas textures (no image files) ================= */
var texCache = {};
function texture(kind) {
  if (texCache[kind]) return texCache[kind];
  var c = document.createElement('canvas'); c.width = c.height = 128;
  var g = c.getContext('2d');
  var bases = { grass:'#5c9450', concrete:'#b9c2c9', metal:'#9aa5ad', moon:'#a9adb2' };
  var speck = { grass:['#548a47','#67a259','#4c7f40'], concrete:['#aeb8bf','#c4ccd2'],
    metal:['#8d979e','#a7b1b9'], moon:['#989da3','#bcbfc4','#878c92'] };
  g.fillStyle = bases[kind] || '#888'; g.fillRect(0, 0, 128, 128);
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  for (var i = 0; i < 900; i++) {
    g.fillStyle = speck[kind][i % speck[kind].length];
    g.fillRect(rnd() * 128, rnd() * 128, 2, 2);
  }
  if (kind === 'concrete' || kind === 'metal') {
    g.strokeStyle = 'rgba(60,70,78,0.55)'; g.lineWidth = 2;
    g.strokeRect(1, 1, 126, 126);
    g.fillStyle = 'rgba(60,70,78,0.8)';
    [[10, 10], [118, 10], [10, 118], [118, 118]].forEach(function (p) {
      g.beginPath(); g.arc(p[0], p[1], 3, 0, Math.PI * 2); g.fill();
    });
  }
  if (kind === 'moon') {
    for (var j = 0; j < 7; j++) {
      g.strokeStyle = 'rgba(110,115,122,0.7)'; g.lineWidth = 3;
      g.beginPath(); g.arc(rnd() * 128, rnd() * 128, 6 + rnd() * 14, 0, Math.PI * 2); g.stroke();
    }
  }
  var t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache[kind] = t;
  return t;
}

/* ================= UI icons (inline SVG, no emoji dependency) ================= */
function svg(inner) {
  return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" ' +
    'style="vertical-align:-3px">' + inner + '</svg>';
}
var ICONS = {
  iron: svg('<path d="M4 15 L9 8 H15 L20 15 L17 19 H7 Z" fill="#b5651d"/>'),
  copper: svg('<circle cx="12" cy="12" r="8" fill="none" stroke="#d97b3f" stroke-width="3"/><circle cx="12" cy="12" r="3" fill="#d97b3f"/>'),
  chromium: svg('<path d="M12 3 L19 12 L12 21 L5 12 Z" fill="#c9d2d8" stroke="#8d979e"/>'),
  nickel: svg('<circle cx="12" cy="12" r="9" fill="#7fae7a"/><circle cx="12" cy="12" r="5" fill="#5d8f57"/>'),
  silica: svg('<path d="M12 2 L17 10 L14 22 H10 L7 10 Z" fill="#9fd4e8" stroke="#5aa7c7"/>'),
  gas: svg('<path d="M12 2 C15 7 19 9 19 14 a7 7 0 1 1 -14 0 C5 9 9 7 12 2Z" fill="#f2a541"/><path d="M12 10 c2 2.5 3.5 3.6 3.5 5.5 a3.5 3.5 0 1 1 -7 0 C8.5 13.6 10 12.5 12 10Z" fill="#f2c14e"/>'),
  lab: svg('<path d="M10 3 h4 M11 3 v6 L5 20 a1.5 1.5 0 0 0 1.4 2 h11.2 A1.5 1.5 0 0 0 19 20 L13 9 V3" fill="none" stroke="#4f83cc" stroke-width="2"/><path d="M8 15 h8 l2 5 H6Z" fill="#4f83cc"/>'),
  workshop: svg('<path d="M20 7 a5 5 0 0 1 -6.6 4.7 L5 20 a2 2 0 0 1 -2.8-2.8 l8.3-8.4 A5 5 0 0 1 15 2.4 l-2.6 2.6 2.4 2.4 2.6-2.6A5 5 0 0 1 20 7Z" fill="#cc7a4f"/>'),
  fuel: svg('<path d="M12 3 C15 8 18 10.5 18 15 a6 6 0 1 1 -12 0 C6 10.5 9 8 12 3Z" fill="#59a96a"/>'),
  assembly: svg('<path d="M3 21 V11 l6 4 V11 l6 4 V6 h3 v15Z" fill="#8a6fc9"/><rect x="6" y="17" width="3" height="4" fill="#fff"/><rect x="12" y="17" width="3" height="4" fill="#fff"/>'),
  pad: svg('<path d="M12 2 c3 3 4.5 7 4.5 11 l3 4 -4-1 a12 12 0 0 1 -7 0 l-4 1 3-4 C7.5 9 9 5 12 2Z" fill="#c94f4f"/><circle cx="12" cy="9" r="2.4" fill="#fff"/><path d="M10 19 c.5 1.8 1 3 2 3 s1.5-1.2 2-3Z" fill="#f2a541"/>'),
  hq: svg('<rect x="5" y="8" width="14" height="13" fill="#123a52"/><rect x="9" y="3" width="6" height="5" fill="#4f83cc"/><rect x="10.5" y="15" width="3" height="6" fill="#fff"/>'),
  truck: svg('<rect x="2" y="8" width="11" height="7" fill="#f2a541"/><path d="M13 11 h5 l3 4 h-8Z" fill="#1976d2"/><circle cx="7" cy="18" r="2.4" fill="#22282c"/><circle cx="17" cy="18" r="2.4" fill="#22282c"/>'),
  methane: svg('<rect x="7" y="4" width="10" height="17" rx="5" fill="#59a96a"/><rect x="7" y="10" width="10" height="3" fill="#fff"/>'),
  lox: svg('<rect x="7" y="4" width="10" height="17" rx="5" fill="#4f83cc"/><path d="M12 8 v8 M8.5 10 l7 4 M15.5 10 l-7 4" stroke="#fff" stroke-width="1.6"/>'),
  science: svg('<circle cx="12" cy="12" r="2.2" fill="#4f83cc"/><ellipse cx="12" cy="12" rx="10" ry="4.2" fill="none" stroke="#4f83cc" stroke-width="1.6"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(60 12 12)" fill="none" stroke="#8a6fc9" stroke-width="1.6"/>'),
  engine: svg('<path d="M9 3 h6 l1 7 3 9 a1.5 1.5 0 0 1 -1.4 2 H6.4 A1.5 1.5 0 0 1 5 19 l3-9Z" fill="#8d979e"/><rect x="8" y="3" width="8" height="4" fill="#5b666e"/>'),
  crew: svg('<circle cx="12" cy="8" r="4" fill="#f2c9a0"/><path d="M4 21 c1-5 4-7 8-7 s7 2 8 7Z" fill="#123a52"/>'),
  depot: svg('<path d="M4 21 V10 l8-6 8 6 v11Z" fill="#d9c28f"/><path d="M2 11 L12 3 l10 8" fill="none" stroke="#b5651d" stroke-width="2.4"/><rect x="9" y="14" width="6" height="7" fill="#22303a"/>'),
  miner: svg('<path d="M5 20 L16 6" stroke="#7a5230" stroke-width="2.6"/><path d="M8 4 a9 9 0 0 1 12 4 l-3 1 a7 7 0 0 0-7-2Z" fill="#5b666e"/>'),
  robot: svg('<rect x="6" y="5" width="12" height="9" rx="2" fill="#f2c14e"/><circle cx="10" cy="10" r="1.6" fill="#22303a"/><circle cx="14" cy="10" r="1.6" fill="#22303a"/><path d="M12 14 l-3 7 h6Z" fill="#8d979e"/><path d="M12 5 V2" stroke="#c94f4f" stroke-width="2"/>')
};

/* ================= catalog + public API ================= */
var MAKERS = {
  pine: pineTree, leafTree: leafTree, rock: rock, bush: bush,
  truck: miningTruck, crawler: crawler,
  booster: booster, ship: ship, tank: tankSegment,
  engine: function () { return engineBell(1.6); },
  scientist: function () { return crewMember(PALETTE.white, PALETTE.blue); },
  engineer: function () { return crewMember(PALETTE.orange, PALETTE.yellow); },
  miner: minerHuman, robot: robotMiner,
  habitat: lunarHabitat, solar: solarPanel, lander: lander, moonRock: moonRock,
  crate: crate, barrel: function () { return barrel(); }, lamp: lampPost
};
Object.keys(BUILDING_MAKERS).forEach(function (k) { MAKERS[k] = BUILDING_MAKERS[k]; });
Object.keys(DEPOSIT_MAKERS).forEach(function (k) { MAKERS['dep_' + k] = DEPOSIT_MAKERS[k]; });
Object.keys(MOON_DEPOSITS).forEach(function (k) { MAKERS['moon_' + k] = MOON_DEPOSITS[k]; });

var ANIMATED = { truck:1, crawler:1, booster:1, ship:1, lander:1,
                 scientist:1, engineer:1, miner:1, robot:1, dep_gas:1, fuel:1, depot:1 };
var CATALOG = [
  ['pine','Pine tree','Environment'], ['leafTree','Leaf tree','Environment'],
  ['rock','Rock','Environment'], ['bush','Bush','Environment'],
  ['dep_iron','Iron deposit','Deposits'], ['dep_copper','Copper deposit','Deposits'],
  ['dep_chromium','Chromium deposit','Deposits'], ['dep_nickel','Nickel deposit','Deposits'],
  ['dep_silica','Silica deposit','Deposits'], ['dep_gas','Gas vent','Deposits'],
  ['hq','Headquarters','Buildings'], ['lab','Science lab','Buildings'],
  ['workshop','Engine workshop','Buildings'], ['fuel','Fuel plant','Buildings'],
  ['assembly','Assembly building','Buildings'], ['pad','Launch pad','Buildings'],
  ['depot','Mining depot','Buildings'],
  ['truck','Mining truck','Vehicles'], ['crawler','Rocket crawler','Vehicles'],
  ['booster','Booster stage','Rocket'], ['ship','Ship / upper stage','Rocket'],
  ['tank','Tank segment','Rocket'], ['engine','Engine','Rocket'],
  ['scientist','Scientist','Crew'], ['engineer','Engineer','Crew'],
  ['miner','Miner (by hand)','Crew'], ['robot','Robot miner','Vehicles'],
  ['habitat','Lunar habitat','Moon'], ['solar','Solar panel','Moon'],
  ['lander','Lander','Moon'], ['moonRock','Moon rock','Moon'],
  ['moon_ice','Ice deposit','Moon'], ['moon_titanium','Titanium deposit','Moon'],
  ['moon_regolith','Regolith','Moon'],
  ['crate','Crate','Props'], ['barrel','Barrel','Props'], ['lamp','Lamp post','Props']
].map(function (row) { return { id: row[0], name: row[1], category: row[2] }; });

function make(id, opts) {
  opts = opts || {};
  if (!MAKERS[id]) throw new Error('unknown asset: ' + id);
  if (opts.merge === undefined && ANIMATED[id]) opts.merge = false;
  var g = finish(MAKERS[id](), opts);
  g.name = id;
  return g;
}
function stats(group) {
  var meshes = 0, tris = 0;
  group.traverse(function (o) {
    if (!o.isMesh) return;
    meshes++;
    var g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { meshes: meshes, triangles: Math.round(tris) };
}

window.RocketeryAssets = {
  palette: PALETTE, icons: ICONS, catalog: CATALOG,
  make: make, stats: stats, texture: texture,
  labelSprite: labelSprite, material: mat
};
})();
