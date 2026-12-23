const assert = require("node:assert/strict");
const { test } = require("bun:test");
require("../src/data.js");
require("../src/production-rules.js");
require("../src/production-workshop.js");
require("../src/production.js");
const { PRODUCTION: P, STEP_MS } = globalThis.SilidoxData;
const S = globalThis.SilidoxProduction;

function start() {
  const s = S.createState();
  S.command(s, "completeOpening");
  return s;
}
function act(s, action, payload) {
  assert.equal(S.command(s, action, payload), true, action + " " + JSON.stringify(payload));
}
const restore = s => S.normalizeState(JSON.parse(JSON.stringify(S.packState(s))));

test("the film cannot drain the battery; a twig feeds the first burn", () => {
  const s = S.createState();
  S.advance(s, 60000);
  assert.equal(s.r.energy, 12);
  assert.equal(s.clock.elapsedMs, 0);
  act(s, "completeOpening");
  assert(!S.command(s, "burn"));
  assert(!S.command(s, "mine", "L"));
  assert(!S.command(s, "wood", 2));
  act(s, "wood", 0);
  S.advance(s, 1500);
  assert.equal(s.r.wood, 4);
  assert(!S.command(s, "wood", 0));
  act(s, "burn");
  assert.equal(s.r.wood, 3);
  assert.equal(s.r.energy, 30.5);
  assert(!S.command(s, "build", "pick"));
  assert(!S.command(s, "build", "toString"));
  act(s, "wood", 1);
  S.advance(s, 2000);
  act(s, "build", "pick");
  assert.equal(s.level, 0);
  S.advance(s, 500);
  assert.equal(s.position, 0);
  assert.equal(s.r.wood, 1);
  assert(!S.command(s, "build", "pick"));
  assert(!S.command(s, "mine", "LR"));
});

test("a shutdown preserves split faces, equipment, charge jobs and even partial swings", () => {
  const s = start();
  s.r.wood = 10;
  act(s, "build", "pick");
  act(s, "mine", "L");
  S.advance(s, 1000);
  act(s, "strike");
  assert(!S.command(s, "strike"));
  act(s, "cancel");
  act(s, "mine", "R");
  S.advance(s, 5000);
  assert(s.shutdown);
  const recovered = restore(s);
  assert.deepEqual(recovered.damage, { L: 2, R: 2 });
  assert.equal(recovered.level, 1);
  assert(!S.command(recovered, "mine", "L"));
  act(recovered, "restart");
  act(recovered, "burn");
  S.advance(recovered, S.remaining(recovered, "R"));
  assert.deepEqual(recovered.seams, ["R"]);
  assert.equal(recovered.r.stone, 6);
  act(recovered, "navigate", "");
  S.advance(recovered, 750);
  act(recovered, "navigate", "R");
  S.advance(recovered, 750);
  assert.equal(recovered.r.stone, 6);
  assert.equal(recovered.damage.L, 2);
  assert(!S.command(recovered, "navigate", "L"));
  act(recovered, "pause");
  const before = JSON.stringify(recovered);
  S.advance(recovered, 60000);
  assert(!S.command(recovered, "wood", 0));
  assert.equal(JSON.stringify(recovered), before);
});

test("tool upgrades speed the same deposit without imposing a depth limit", () => {
  const s = start();
  Object.assign(s.r, P.capacity);
  act(s, "build", "pick");
  const wood = S.remaining(s, "LR");
  assert(!S.command(s, "build", "iron"));
  act(s, "build", "stone");
  const stone = S.remaining(s, "LR");
  assert(S.site(s, 2).ready);
  act(s, "build", "kiln");
  act(s, "build", "iron");
  const iron = S.remaining(s, "LR");
  act(s, "build", "drill");
  act(s, "build", "steel");
  assert(wood > stone && stone > iron && iron > S.remaining(s, "LR"));
  assert(P.tools.every(t => !("depth" in t)));
  for (let i = 2; i < 200; i++) {
    const path = "R".repeat(i);
    const fork = ["L","R"].map(side => S.vein(path + side));
    assert.equal(fork.filter(v => v.ore > 0).length, 1);
  }
});

test("a controller cannot duplicate timber, starve the generator or mine into a full bin", () => {
  const s = start();
  s.level = 3;
  Object.assign(s.built, { generator: true, logger: true, drill: true, kiln: true, feeder: true });
  s.seams = ["R", "RL", "RLR", "RLL"];
  Object.assign(s.r, { energy: 20, ore: 179, stone: 600, wood: 7 });
  S.advance(s);
  assert.equal(s.r.wood, 6);
  assert.equal(s.auto.burned, 1);
  assert.equal(s.heat, 0);
  assert(!s.drill);
  assert(!S.command(s, "wood", s.logger.pos));
  assert(!S.command(s, "setting", { key: "reserve", option: -4 }));
  S.advance(s, 60000);
  assert(s.auto.wood > 0 && s.auto.iron > 0);
  assert(s.r.stone <= 600 && s.r.ore <= 180);
  act(s, "mode", { id: "logger", mode: "ladder" });
  const before = s.auto.wood;
  S.advance(s, 30000, () => ({ ok: true, outputs: [], scanCost: 2 }));
  assert.equal(s.auto.wood, before);
  S.advance(s, 40000, () => ({ ok: true, outputs: ["Q0"], scanCost: 2 }));
  assert(s.auto.wood > before);
  assert.equal(s.controllers.logger.cost, 2);
});

test("forest travel has no end, yields only on arrival and can be interrupted or resumed", () => {
  let s = start();
  s.r.energy = 100;
  act(s, "move", 40);
  S.advance(s, 5250);
  assert.equal(s.position, 10);
  assert.equal(s.manual.route.step, 250);
  assert.equal(s.r.energy, 100 - 5.25 * P.travel.watts);
  assert(!S.command(s, "navigate", ""));
  assert.deepEqual(restore(s), s);
  act(s, "cancel");
  assert.equal(s.position, 10);
  act(s, "move", 40);
  S.advance(s, 15000);
  assert.equal(s.position, 40);
  const item = S.nextSite(s);
  assert(!S.command(s, "move", -1));
  assert(item.pos >= 39 && item.amount > 4);
  act(s, "wood", item.pos);
  S.advance(s, item.ms - STEP_MS);
  assert.equal(s.r.wood, 0);
  S.advance(s);
  assert.equal(s.r.wood, item.amount);
  assert.equal(Object.keys(s.sites).length, 1);
  assert.deepEqual(restore(s), s);
  const back = S.travelTime(s);
  const before = s.r.energy;
  act(s, "build", "pick");
  S.advance(s, back - STEP_MS);
  assert.equal(s.position, 1);
  assert(!s.level);
  s = restore(s);
  S.advance(s);
  assert.equal(s.r.energy, before - back / 1000 * P.travel.watts);
  assert.equal(s.position, 0);
  assert.equal(s.level, 1);
  s.r.energy = 100;
  s.r.wood = P.capacity.wood;
  act(s, "move", 100000);
  S.advance(s, 66000);
  assert.equal(s.position, 132);
  assert.deepEqual(s.sites, {});
  S.advance(s, 1000);
  assert(s.shutdown);
  s = restore(s);
  const stop = s.position;
  act(s, "restart");
  act(s, "burn");
  S.advance(s, 500);
  assert.equal(s.position, stop + 1);
  assert.equal(s.manual.route.pos, 100000);
});

test("a wooden pick breaks through the old bottom and a packed deep shaft survives reload", () => {
  let s = start();
  s.r.wood = 160;
  act(s, "build", "pick");
  for (let i = 1; i <= 15; i++) {
    const path = "R".repeat(i);
    act(s, "mine", path);
    while (s.manual) {
      if (s.r.energy < 30) act(s, "burn");
      S.advance(s, 1000);
      assert(!s.shutdown);
    }
    assert.equal(s.path, path);
  }
  const raw = JSON.parse(JSON.stringify(s));
  raw.seams = Array.from({ length: 1024 }, (_, i) => "R".repeat(i + 1));
  raw.path = raw.seams.at(-1);
  s = S.normalizeState(raw);
  assert.equal(s.path.length, 1024);
  assert(JSON.stringify(S.packState(s)).length < 10000);
  assert.deepEqual(restore(s), s);
  assert.equal(S.travelTime(s), 1024 * 750);
  act(s, "mine", s.path + "L");
  assert(Number.isFinite(S.remaining(s, s.manual.path)));
  S.advance(s, 1000);
  assert.deepEqual(restore(s), s);
});

test("branch changes, repeat mining and cross-region harvesting use the whole route", () => {
  let s = start();
  s.r.energy = 100;
  s.r.wood = 6;
  act(s, "build", "pick");
  s.seams = ["L", "LL", "LLR", "LR", "LRL"];
  s.path = "LLR";
  act(s, "mine", "LRL");
  assert.equal(s.manual.route.total, 3000);
  assert(!S.command(s, "strike"));
  S.advance(s, 1500);
  assert.equal(s.path, "L");
  assert.deepEqual(restore(s), s);
  s = restore(s);
  S.advance(s, 1500);
  assert.equal(s.path, "LRL");
  assert.equal(s.r.energy, 95.5);
  assert.deepEqual(s.damage, {});
  act(s, "strike");
  act(s, "cancel");
  act(s, "wood", 1);
  S.advance(s, 2250);
  assert(!s.path && !s.position && !s.r.wood);
  S.advance(s, 2000);
  assert.equal(s.position, 1);
  assert.equal(s.r.wood, 4);
  act(s, "mine", "LRL");
  S.advance(s, 2500);
  assert.equal(s.path, "LR");
  assert(!S.command(s, "strike"));
  assert.deepEqual(restore(s), s);
  S.advance(s, 250);
  assert.equal(s.path, "LRL");
  assert.equal(s.damage.LRL, 1);
});

test("automatic trips consume power and only book a batch on delivery", () => {
  for (const id of ["drill", "logger"]) {
    let s = start();
    s.r.energy = 100;
    s.level = 3;
    Object.assign(s.built, { pick: true, stone: true, kiln: true, iron: true, [id]: true });
    s.seams = ["R", "RL", "RLL"];
    if (id === "logger") {
      for (let i = 0; i <= 12; i++) s.sites[i] = 65000;
    } else {
      s.settings.priority = S.vein("RLL").kind;
    }
    S.advance(s);
    const job = s[id];
    assert(job.outbound > 0);
    const oneWay = job.outbound + STEP_MS;
    if (id === "logger") assert(job.pos > 12);
    const watts = S.load(s);
    const duration = job.duration || S.remaining(s, job.path, id);
    S.advance(s, oneWay - STEP_MS + duration);
    assert.equal(job.inbound, oneWay);
    assert.deepEqual(restore(s), s);
    s = restore(s);
    S.advance(s, oneWay - STEP_MS);
    assert(!s.controllers[id].outputs);
    assert(!s.auto.wood && !s.auto.stone);
    S.advance(s);
    assert.equal(s.controllers[id].outputs, 1);
    assert(s.auto.wood || s.auto.stone);
    assert.equal(s.r.energy, 100 - (2 * oneWay + duration) / 1000 * watts);
  }
});

test("migrating old nine-site saves preserves the active job without inventing a second location", () => {
  const old = start();
  old.sites = [0, 12000, 0, 0, 0, 0, 0, 0, 0];
  old.level = 1;
  old.seams = ["L", "LR"];
  old.position = 6;
  old.path = "LR";
  old.manual = { pos: 6, ms: 500, duration: 1750 };
  const onFoot = S.normalizeState(old);
  assert.equal(onFoot.position, 6);
  assert.equal(onFoot.path, "");
  assert.deepEqual(onFoot.sites, { 1: 12000 });
  S.advance(onFoot, 1250);
  assert.equal(onFoot.r.wood, 4);
  old.manual = { path: "LRR", ms: 250 };
  const below = S.normalizeState(old);
  assert.equal(below.position, 0);
  assert.equal(below.path, "LR");
  assert.deepEqual(restore(below), below);
});

function playOpening(upgrades) {
  let s = start();
  const order = ["pick", "stone", "generator", "logger", "kiln", "iron",
    "drill", "feeder", "steel", ...upgrades];
  const times = {};
  // Use only public actions, with a decision every 3.75 seconds. All outputs
  // must come from actual jobs, including the first charge and the first tools.
  function decide() {
    const { wood, stone, ore, iron, energy } = s.r;
    const id = order.find(k => !s.built[k]);
    if (!id) return;
    if (s.built.logger && s.settings.stock < 96) return act(s, "setting", { key: "stock", option: 96 });
    const cost = P.recipes[id].cost;
    if (!s.built.generator && energy < 45 && wood) return act(s, "burn");
    if (s.built.kiln && !s.built.feeder && !s.queue && ore >= 3 && wood > 4)
      return act(s, "queue", 5);
    if (s.manual) return;
    if (S.affordable(s,cost) && (wood > cost.wood || energy > 65 || s.built.logger)) {
      return act(s, "build", id);
    }
    const need = 3 * ((cost.iron || 0) - iron - Number(s.heat > 0));
    const stocked = stone >= (cost.stone || 0) && ore >= need;
    if (wood < Math.max(cost.wood + 1, 6) && (!s.built.logger || wood < 7 || stocked)) {
      const item = S.nextSite(s);
      if (item) return act(s,"wood",item.pos);
    }
    if (!s.level || (stone >= 540 && ore >= 160)) return;
    const kind = ore < 170 && (stone >= 550 || (stone >= cost.stone && need > ore)) ? "ore" : "stone";
    // Voluntarily turn back when travel would eat too much of the next batch.
    const limit = [0, 2, 5, 9, 14][s.level];
    if (s.path.length < limit) {
      const a = s.path + "L", b = s.path + "R";
      const p = S.vein(a)[kind] >= S.vein(b)[kind] ? a : b;
      return act(s, s.seams.includes(p) ? "navigate" : "mine", p);
    }
    const best = S.bestVein(s,kind);
    if (best) return act(s,"mine",best.path);
    act(s, "navigate", s.path.slice(0,-1));
  }
  for (let i = 0; i < 1200000 / STEP_MS; i++) {
    if (s.built.probe) break;
    if (!(i % 15)) decide();
    S.advance(s);
    assert(!s.shutdown);
    for (const id of order) if (s.built[id] && !times[id]) times[id] = s.clock.elapsedMs;
    if (i % 247 === 0) {
      const resumed = restore(s);
      assert.deepEqual(resumed, s);
      s = resumed;
    }
  }
  assert(times.generator < 180000 && times.logger < 300000);
  assert(times.iron < 600000 && times.feeder < 900000);
  return { s, times };
}

test("a new save runs both lines within twenty minutes, then sustains them without inputs", () => {
  const { s, times } = playOpening(["blast", "gears"]);
  assert(times.gears < 1200000);
  const before = { ...s.auto };
  S.advance(s, 300000);
  for (const resource of ["wood", "burned", "ore", "iron"]) assert(s.auto[resource] > before[resource]);
  assert(!s.shutdown);
  assert(s.independent >= 300000);
  S.advance(s, 3600000);
  assert(!s.shutdown);
  for (const [key, amount] of Object.entries(s.r)) assert(amount >= 0 && amount <= P.capacity[key]);
});

test("the twenty-minute route reaches first breath on real stocks without needing a program", () => {
  const { s } = playOpening(["probe"]);
  assert(s.built.probe && s.trace.path && !s.path);
  act(s, "navigate", s.trace.path);
  S.advance(s, S.travelTime(s, 0, s.trace.path));
  while (s.r.iron < P.trace.contactIron && s.clock.elapsedMs < 1200000 && !s.shutdown) S.advance(s);
  for (const id of ["drill","feeder"]) act(s, "mode", {id, mode:"off"});
  act(s, "observe");
  S.advance(s, 21000);
  assert.equal(s.trace.samples,3);
  act(s, "link");
  act(s, "inhale");
  S.advance(s, 5000);
  assert(s.trace.first > 0 && s.trace.first <= 1200000);
  assert.deepEqual(restore(s),s);
});
