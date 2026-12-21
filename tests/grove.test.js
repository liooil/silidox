const { test } = require("bun:test");
const assert = require("node:assert/strict");
require("../src/data.js");
require("../src/grove.js");
require("../src/rain.js");
require("../src/inner-landscape.js");
require("../src/simulation.js");

const { SilidoxData: Data, SilidoxGrove: G, SilidoxSimulation: S } = globalThis;
const reload = state => S.normalizeState(JSON.parse(JSON.stringify(state)));
const send = (s, type, value, index) => S.performAction(s, "grove", { type, value, index });
function doIt(s, action, payload) {
  assert.ok(S.performAction(s, action, payload), "action failed: " + action + " " + JSON.stringify(payload));
}
function run(s, seconds) {
  for (let i = 0; i < seconds * 4; i++) S.advance(s, Data.STEP_MS);
}
function start(pos = 8) {
  const s = S.createState();
  assert.equal(send(s, "tap", null, 1), false);
  for (const a of ["heartbeat", "prologueRoute", "prologueScan", "prologueSync"]) doIt(s, a);
  run(s, 3.25);
  assert.equal(S.performAction(s, "prologueExplore", 3), false);
  doIt(s, "prologueExplore", pos);
  doIt(s, "pickup");
  return s;
}
function manualChord(s) {
  run(s, 3);
  assert.ok(send(s, "tap", null, 1));
  run(s, 2);
  assert.ok(send(s, "tap", null, 2));
  run(s, 2);
}
function install(s, id) {
  const g = s.grove;
  assert.ok(send(s, "build", id), id + " needs " + G.project(g, id) + ", has " +
    [g.bank, s.resources.wood, s.resources.material] + " at beat " + g.beat);
}
function sweep(s) {
  for (let p = 1; p < Data.TRACK.length; p++) {
    doIt(s, "move");
    if (Data.TRACK.branches.includes(p)) doIt(s, "pickup");
  }
}
function dig(s, dir) {
  const depth = s.world.depth;
  while (s.world.depth === depth) doIt(s, dir === "L" ? "digLeft" : "digRight");
}
function drum(s) {
  sweep(s);
  doIt(s, "installController", "heart");
  manualChord(s);
  install(s, "drum");
  assert.ok(send(s, "copy"));
  assert.ok(send(s, "play"));
}

test("the landing decision changes real travel times, first unison unlocks relocation", () => {
  const s = start(6);
  assert.equal(s.grove.receiver, 6);
  assert.equal(reload(s).grove.receiver, 6);
  assert.equal(send(s, "receiver", 3), false);
  assert.ok(send(s, "tap", null, 1));
  assert.equal(send(s, "tap", null, 1), false);
  assert.ok(send(s, "tap", null, 2));
  run(s, 2);
  assert.equal(s.grove.lastHits[7], 6);
  assert.equal(s.grove.bank, 8);
  assert.ok(send(s, "receiver", 3));
  assert.equal(s.grove.flight.every(m => m === 0), true);
  assert.deepEqual(reload(s).grove, s.grove);
});

test("the selected listening site survives a reload before touching the forest", () => {
  const s = S.createState();
  for (const a of ["heartbeat", "prologueRoute", "prologueScan", "prologueSync"]) doIt(s, a);
  run(s, 3.25);
  doIt(s, "prologueExplore", 4);
  const after = reload(s);
  assert.equal(after.grove.active, false);
  doIt(after, "pickup");
  assert.equal(G.delay(after.grove, 0), 2);
  run(after, 3);
  assert.equal(after.grove.lastHits[7], 1);
});

test("relay prioritizes heat, then low power, then the player's score", () => {
  let s = start();
  drum(s);
  assert.equal(send(s, "hotAt", 60), false);
  run(s, 32);
  s.resources.material = 1;
  install(s, "relay");
  assert.ok(send(s, "hotAt", 60));
  assert.ok(send(s, "lowAt", 5));
  assert.equal(send(s, "lowAt", 999), false);
  s.resources.energy = 4;
  // A three-tree impact is already on its way. Leave room for its 30°.
  s.grove.heat = 70;
  s = reload(s);
  run(s, 1);
  assert.equal(s.grove.history[7], 4);
  s.grove.heat = 0;
  run(s, 1);
  assert.equal(s.grove.history[7], 2);
  s.resources.energy = 20;
  const scheduled = s.grove.score[s.grove.beat % 8];
  run(s, 1);
  assert.equal(s.grove.history[7], scheduled);
});

test("all receiver positions predict the same arrivals as the actual drum after warmup", () => {
  for (let receiver = 0; receiver < 9; receiver++) {
    const s = start();
    drum(s);
    if (receiver !== 8) assert.ok(send(s, "receiver", receiver));
    assert.ok(send(s, "preset"));
    run(s, 17);
    assert.deepEqual(s.grove.lastHits, G.pattern(s.grove));
    assert.ok(send(s, "copy"));
    run(s, 16);
    assert.deepEqual(s.grove.lastHits, G.pattern(s.grove));
    assert.equal(s.grove.lastHits[7], 7);
  }
});

test("edits respect memory, paused beats and save recovery, including the last manual chord", () => {
  const s = start();
  drum(s);
  assert.equal(s.grove.peak, 32);
  assert.ok(send(s, "store"));
  assert.equal(send(s, "toggle", 0, 0), false);
  assert.equal(send(s, "toggle", 3, -1), false);
  doIt(s, "togglePause");
  assert.ok(send(s, "clear"));
  assert.equal(send(s, "build", "coil"), false);
  assert.ok(send(s, "recall"));
  assert.deepEqual(s.grove.score, s.grove.saved);
  const paused = reload(s);
  run(s, 112);
  assert.deepEqual(paused.grove, s.grove);
  doIt(s, "togglePause");
  assert.ok(send(s, "play"));
  run(s, 5.75);
  const after = reload(s);
  run(s, 40);
  run(after, 40);
  assert.deepEqual(s.grove, after.grove);
  assert.deepEqual(s.resources, after.resources);
  assert.ok(send(after, "capture"));
  assert.equal(G.pins(after.grove.score), 3);
  const forged = G.normalize({ active: true, score: [7, 7], receiver: 1, on: { fire: true, mirror: true },
    test: { id: "__proto__" }, won: [true, true, true], level: { coil: -1 } });
  assert.equal(forged.test, null);
  assert.equal(G.pins(forged.score), 0);
  assert.equal(forged.on.fire || forged.on.mirror, false);
  assert.equal(forged.level.coil, 0);
  assert.equal(forged.receiver, 8);
});

test("trip discards the last impact, clears waves and recovers without deleting a score", () => {
  const s = start();
  drum(s);
  const score = [...s.grove.score];
  for (let i = 0; !s.grove.trip && i < 12; i++) {
    for (let j = 0; j < 3; j++) send(s, "tap", null, j);
    run(s, 1);
  }
  assert.equal(s.grove.trip, 8);
  assert.equal(s.grove.lastPower[7], 0);
  assert.equal(s.grove.flight.some(Boolean), false);
  assert.equal(send(s, "tap", null, 2), false);
  run(s, 8);
  assert.equal(s.grove.trip, 0);
  assert.deepEqual(score, s.grove.score);
  assert.ok(send(s, "test", 0));
  assert.equal(send(s, "tap", null, 0), false);
  assert.equal(send(s, "clear"), false);
  s.resources.core = 0;
  run(s, 1);
  assert.equal(s.shutdown, true);
  assert.equal(s.grove.test, null);
  assert.equal(s.grove.won[0], false);
  const frozen = {...s.grove};
  run(s, 7);
  assert.deepEqual(s.grove, frozen);
});

test("twenty online minutes from a new save, no injected supplies, three independent trials", () => {
  let s = start();
  drum(s);
  doIt(s, "startJob", "mineHead");
  assert.ok(send(s, "test", 0));
  run(s, 32);
  assert.ok(s.grove.won[0]);
  install(s, "winch");
  install(s, "coil");
  install(s, "fins");
  for (const dir of "LLLL") dig(s, dir);
  doIt(s, "startJob", "bench");
  run(s, 55);
  install(s, "coil");
  install(s, "fire");
  assert.ok(send(s, "switch", "fire"));
  assert.ok(send(s, "test", 1));
  run(s, 32);
  assert.ok(s.grove.won[1]);
  assert.ok(send(s, "switch", "fire"));
  const before = s.resources.energy;
  dig(s, "L");
  assert.equal(s.resources.energy, before - 2);
  install(s, "gear");
  doIt(s, "startJob", "generator");
  run(s, 15);
  assert.ok(s.structures.generator);
  run(s, 80);
  install(s, "coil");
  for (const dir of "LLLLL") dig(s, dir);
  install(s, "fins");
  run(s, 90);
  install(s, "coil");
  s = reload(s);
  run(s, 100);
  install(s, "coil");
  while (s.world.depth) doIt(s, "ascend");
  install(s, "drum");
  assert.ok(send(s, "toggle", 0, 5));
  assert.ok(send(s, "toggle", 1, 0));
  assert.ok(send(s, "toggle", 2, 2));
  run(s, 30);
  install(s, "fins");
  assert.ok(send(s, "switch", "fire"));
  assert.ok(send(s, "test", 2));
  run(s, 17.25);
  s = reload(s);
  run(s, 30.75);
  assert.ok(s.grove.won[2], "trial output " + s.grove.best[2]);
  assert.ok(send(s, "switch", "fire"));
  assert.ok(send(s, "play"));
  run(s, 24);
  assert.ok(send(s, "switch", "mirror"));
  assert.ok(send(s, "preset"));
  assert.ok(send(s, "play"));
  run(s, 16);
  assert.equal(s.grove.lastHits.filter(Boolean).length, 6);
  assert.ok(send(s, "switch", "mirror"));
  run(s, 1200 - s.grove.beat);
  assert.equal(s.grove.beat, 1200);
  assert.equal(s.milestones.shutdowns, 0);
  assert.ok(s.grove.auto > 200);
  assert.deepEqual(reload(s).grove, s.grove);
});
