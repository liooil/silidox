const assert = require("node:assert/strict");
const { test } = require("bun:test");
const fs = require("node:fs");
const path = require("node:path");
require("../src/data.js");
require("../src/grove.js");
require("../src/inner-landscape.js");
require("../src/rain.js");
require("../src/simulation.js");
const { SilidoxRain: Rain, SilidoxData: Data, SilidoxSimulation: Sim } = globalThis;

const score = ["hold", "old", "new", "hold", "new", "hold", "old", "new"];
const save = state => Sim.normalizeState(JSON.parse(JSON.stringify(state)));
const send = (state, type, value, index) => Sim.performAction(state, "rain", { type, value, index });

function marked() {
  const state = Sim.createState();
  state.stage = "inner";
  state.prologue.phase = "done";
  state.structures.lingchu = true;
  state.structures.processor = true;
  state.resources.core = 100;
  state.resources.parts = Data.INNER_RULES.bufferParts;
  const game = save(state);
  game.inner.manualPulses = Data.INNER_RULES.manualPulsesRequired;
  for (const action of ["buildInnerBuffer", "setInnerFeedback", "startInnerPractice"]) {
    assert.ok(Sim.performAction(game, action));
  }
  for (let i = 0; i < 120; i++) Sim.advance(game, Data.STEP_MS);
  assert.ok(game.inner.practice.marked);
  return game;
}

function seal(state, keeper) {
  assert.ok(send(state, "predict", "old"));
  assert.ok(send(state, "compare"));
  assert.equal(send(state, "verify"), false);
  score.forEach((value, i) => assert.ok(send(state, "note", value, i)));
  assert.ok(send(state, "verify"));
  assert.equal(send(state, "verify"), false);
  assert.ok(send(state, "toggle", "shelter"));
  assert.equal(send(state, "verify"), false);
  assert.ok(send(state, "toggle", "divert"));
  assert.ok(send(state, "verify"));
  assert.ok(send(state, "entrust", keeper));
}

test("rain preview shares the chapter but never opens a save or imports a ladder", () => {
  for (const file of ["rain.html", "src/rain-preview.js", "src/rain-scene.js", "src/rain-view.js", "src/rain.js"]) {
    const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.doesNotMatch(src, /localStorage|sessionStorage|SilidoxLadder|src\/app\.js/);
  }
  assert.ok(fs.statSync(path.join(__dirname, "../assets/qingxi.png")).size > 0);
});

test("the inscription and coordinates disagree, guesses never rewrite observations", () => {
  assert.equal(Rain.probe(true).new, 1);
  assert.equal(Rain.probe(false).old, 1);
  for (const guess of ["old", "new", "bridge"]) {
    const rain = Rain.create();
    assert.ok(Rain.act(rain, { type: "predict", value: guess }));
    assert.deepEqual(Rain.normalize(rain), rain);
    assert.equal(Rain.act(rain, { type: "predict", value: "new" }), false);
    assert.equal(Rain.act(rain, { type: "entrust", value: "self" }), false);
  }
});

test("all 6561 scores conserve water, every manual solution admits feedback under all winds", () => {
  let solutions = 0;
  for (let n = 0; n < 3 ** 8; n++) {
    const rain = Rain.create();
    rain.score = [...n.toString(3).padStart(8, "0")].map(d => ["old", "hold", "new"][d]);
    const run = Rain.forecast(rain);
    let water = 0;
    for (const [i, frame] of run.frames.entries()) {
      water += 1 + Data.PROLOGUE_RULES.ringSignature[i];
      const { old, bridge, new: east, held } = frame.totals;
      assert.equal(old + bridge + east + held, water);
      assert.ok(held <= 4);
    }
    if (!run.ok) continue;
    solutions++;
    assert.equal(Rain.forecast(rain, 1).ok, false);
    rain.shelter = true;
    assert.equal(Rain.forecast(rain, 1).ok, false);
    rain.divert = true;
    for (let i = 0; i < Rain.weatherCount; i++) {
      const result = Rain.forecast(rain, i);
      assert.equal(result.ok, true);
      assert.deepEqual(result.totals, { old: 5, new: 7, bridge: 0, held: 0 });
      assert.deepEqual(Rain.forecast(JSON.parse(JSON.stringify(rain)), i), result);
    }
  }
  assert.equal(solutions, 10);
});

test("migration and replay validate the score and the two proofs before accepting a keeper", () => {
  const state = marked();
  delete state.inner.rain;
  const migrated = save(state);
  assert.deepEqual(migrated.inner.rain, Rain.create());
  assert.equal(send(migrated, "cast"), false);
  seal(migrated, "village");
  const raw = migrated.inner.rain;
  assert.deepEqual(save(migrated).inner.rain, raw);
  assert.equal(Rain.normalize({ ...raw, shelter: "true" }).phase, "rules");
  assert.equal(Rain.normalize({ ...raw, keeper: "__proto__" }).phase, "pledge");
  assert.equal(Rain.normalize({ ...raw, score: ["eval()"] }).phase, "score");
  assert.equal(Rain.normalize({ ...raw, cooldownMs: Infinity }).cooldownMs, 0);
  assert.equal(Rain.normalize({ ...raw, step: Rain.durationSteps, cooldownMs: 0 }).step, 0);
  assert.equal(send(migrated, "note", "new", -1), false);
  migrated.inner.practice.marked = false;
  assert.equal(save(migrated).inner.rain, null);
  assert.equal(send(migrated, "cast"), false);
});

test("manual rain spends actual spirit once, advances only growing sites and respects cooldown", () => {
  const state = marked();
  seal(state, "self");
  state.world.trees = [2, 5];
  state.world.treeRespawn = { 7: 60000 };
  state.world.branches = Data.TRACK.branches.filter(p => p !== 0);
  state.world.branchRespawn = { 0: 30000 };
  const baseline = save(state);
  assert.ok(send(state, "cast"));
  assert.equal(send(state, "cast"), false);
  for (let i = 0; i < 13; i++) Sim.advance(state, Data.STEP_MS);
  const loaded = save(state);
  assert.deepEqual(loaded.inner.rain, state.inner.rain);
  loaded.clock.paused = true;
  Sim.advance(loaded, Data.STEP_MS);
  assert.deepEqual(loaded.inner.rain, state.inner.rain);
  assert.equal(send(loaded, "changeKeeper"), false);
  loaded.clock.paused = false;
  for (let i = 0; i < Rain.durationSteps; i++) {
    Sim.advance(baseline, Data.STEP_MS);
    if (i >= 13) {
      Sim.advance(loaded, Data.STEP_MS);
      Sim.advance(state, Data.STEP_MS);
    }
  }
  assert.deepEqual(loaded.inner, state.inner);
  assert.equal(loaded.inner.rain.casts, 1);
  assert.equal(loaded.world.treeRespawn[7], 22000);
  assert.ok(loaded.world.branches.includes(0));
  assert.equal(loaded.world.branchRespawn[0], undefined);
  const spent = baseline.inner.kernel.nodes.dantian.pressure - loaded.inner.kernel.nodes.dantian.pressure;
  assert.ok(Math.abs(spent - Rain.cost) < 1e-8);
  for (let i = 0; i < 124; i++) Sim.advance(loaded, Data.STEP_MS);
  assert.equal(send(loaded, "cast"), false);
  assert.equal(loaded.inner.rain.casts, 1);
});

test("either keeper can halt a cast without refunding spent water or maturing a site", () => {
  for (const keeper of ["self", "village"]) {
    const game = marked();
    seal(game, keeper);
    const baseline = save(game);
    assert.equal(send(game, "stop"), false);
    if (keeper === "self") assert.ok(send(game, "cast"));
    for (let i = 0; i < Rain.stepsPerBeat; i++) {
      Sim.advance(game, Data.STEP_MS);
      if (keeper === "self") Sim.advance(baseline, Data.STEP_MS);
    }
    const loaded = save(game);
    assert.equal(loaded.inner.rain.step, Rain.stepsPerBeat + 1);
    const pressure = loaded.inner.kernel.nodes.dantian.pressure;
    if (keeper === "self") assert.equal(baseline.inner.kernel.nodes.dantian.pressure - pressure, 1);
    assert.ok(send(loaded, "stop"));
    assert.equal(loaded.inner.kernel.nodes.dantian.pressure, pressure);
    assert.equal(send(loaded, "cast"), false);
    const before = loaded.world.treeRespawn[2];
    for (let i = 0; i < Rain.durationSteps; i++) Sim.advance(loaded, Data.STEP_MS);
    assert.equal(loaded.inner.rain.casts, 0);
    assert.equal(loaded.inner.rain.step, 0);
    assert.equal(loaded.world.treeRespawn[2], before - Rain.durationSteps * Data.STEP_MS);
  }
});

test("village automation needs running practice, charge and an unmet need, never offline time", () => {
  const state = marked();
  seal(state, "village");
  state.world.trees = [];
  state.world.treeRespawn = { 2: 95000, 5: 90000, 7: 75000 };
  state.clock.savedAt = 0;
  const loaded = save(state);
  assert.equal(loaded.inner.rain.casts, 0);
  assert.equal(send(loaded, "cast"), false);
  Sim.performAction(loaded, "stopInnerPractice");
  Sim.advance(loaded, Data.STEP_MS);
  assert.equal(loaded.inner.rain.casts, 0);
  Sim.performAction(loaded, "startInnerPractice");
  const depleted = save(loaded);
  depleted.inner.kernel.nodes.dantian.pressure = 0;
  depleted.inner.kernel.nodes.dantian.history = [];
  Sim.advance(depleted, Data.STEP_MS);
  assert.equal(depleted.inner.rain.step, 0);
  for (let i = 0; i < Rain.durationSteps; i++) Sim.advance(loaded, Data.STEP_MS);
  assert.equal(loaded.inner.rain.casts, 1);
  assert.equal(loaded.world.treeRespawn[2], 56750);
  for (let i = 0; i < 120; i++) Sim.advance(loaded, Data.STEP_MS);
  assert.equal(loaded.inner.rain.casts, 2);
  assert.equal(loaded.inner.practice.mode, "support");
  assert.ok(send(loaded, "changeKeeper"));
  assert.equal(loaded.inner.rain.keeper, "self");
  loaded.resources.core = 0;
  Sim.advance(loaded, Data.STEP_MS);
  assert.equal(send(loaded, "cast"), false);
  assert.equal(loaded.inner.rain.casts, 2);
});
