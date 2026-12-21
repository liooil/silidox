const assert = require("node:assert/strict");
const { test } = require("bun:test");
require("../src/data.js");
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
const restore = s => S.normalizeState(JSON.parse(JSON.stringify(s)));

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
  S.advance(s, 1750);
  act(s, "build", "pick");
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
  act(recovered, "navigate", "R");
  assert.equal(recovered.r.stone, 6);
  assert.equal(recovered.damage.L, 2);
  assert(!S.command(recovered, "navigate", "L"));
  act(recovered, "pause");
  const before = JSON.stringify(recovered);
  S.advance(recovered, 60000);
  assert(!S.command(recovered, "wood", 0));
  assert.equal(JSON.stringify(recovered), before);
});

test("tool upgrades speed the same deposit and open deeper layers", () => {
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
  assert.equal(S.tool(s).depth, 12);
  for (let i = 2; i < 12; i++) {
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
  S.advance(s, 30000, () => ({ ok: true, outputs: ["Q0"], scanCost: 2 }));
  assert(s.auto.wood > before);
  assert.equal(s.controllers.logger.cost, 2);
});

test("a new save runs both lines within twenty minutes, then sustains them without inputs", () => {
  let s = start();
  const order = ["pick", "stone", "generator", "logger", "kiln", "iron",
    "drill", "feeder", "steel", "blast", "gears"];
  const times = {};
  // Use only public actions, with a decision every 3.75 seconds. All outputs
  // must come from actual jobs, including the first charge and the first tools.
  function decide() {
    const { wood, stone, ore, iron, energy } = s.r;
    const id = order.find(k => !s.built[k]);
    if (!id) return;
    const cost = P.recipes[id].cost;
    if (!s.built.generator && energy < 45 && wood) return act(s, "burn");
    if (s.built.kiln && !s.built.feeder && !s.queue && ore >= 3 && wood > 4)
      return act(s, "queue", 5);
    if (S.affordable(s,cost) && (wood > cost.wood || energy > 65 || s.built.logger)) {
      times[id] = s.clock.elapsedMs;
      return act(s, "build", id);
    }
    if (s.manual) return;
    if (wood < Math.max(cost.wood + 1, 6) && (!s.built.logger || wood < 7)) {
      const item = S.nextSite(s);
      if (item) return act(s,"wood",item.pos);
    }
    if (!s.level || (stone >= 540 && ore >= 160)) return;
    const need = 3 * ((cost.iron || 0) - iron - Number(s.heat > 0));
    const kind = ore < 170 && (stone >= 550 || (stone >= cost.stone && need > ore)) ? "ore" : "stone";
    if (s.path.length < S.tool(s).depth) {
      const a = s.path + "L", b = s.path + "R";
      const p = S.vein(a)[kind] >= S.vein(b)[kind] ? a : b;
      return act(s, s.seams.includes(p) ? "navigate" : "mine", p);
    }
    const best = S.bestVein(s,kind);
    if (best) return act(s,"mine",best.path);
    act(s, "navigate", s.path.slice(0,-1));
  }
  for (let i = 0; i < 1200000 / STEP_MS; i++) {
    if (!(i % 15)) decide();
    S.advance(s);
    assert(!s.shutdown);
    if (i % 247 === 0) {
      const resumed = restore(s);
      assert.deepEqual(resumed, s);
      s = resumed;
    }
  }
  assert(times.generator < 180000 && times.logger < 300000);
  assert(times.iron < 600000 && times.feeder < 900000);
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
