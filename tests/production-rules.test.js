const { test } = require("bun:test");
const assert = require("node:assert/strict");
require("../src/data.js");
require("../src/production-rules.js");
require("../src/production-workshop.js");
require("../src/production.js");
require("../src/production-control.js");

const R = globalThis.SilidoxRules;
const S = globalThis.SilidoxProduction;
const C = globalThis.SilidoxControl;
const program = id => C.examples(id)[0].make();
const clone = s => S.normalizeState(JSON.parse(JSON.stringify(S.packState(s))));
const install = (s, id, p = program(id)) => assert(S.command(s, "install", { id, program: p }));
const state = (s, id) => C.current(s, id).name;

function factory(...ids) {
  const s = S.createState();
  S.command(s, "completeOpening");
  Object.assign(s.r, { energy: 65, wood: 3 });
  s.level = 2;
  for (const id of ids) s.built[id] = true;
  return clone(s);
}

test("Chinese and text conditions round-trip with arithmetic, precedence and short circuiting", () => {
  const parse = source => R.parse("logger", source);
  const a = parse("外出中且木材≤6 或 (电量 < 返程耗电 + 2 * 10 且 非手采中)");
  const b = parse("away && wood <= 6 || energy < returnCost + 2 * 10 && !mining");
  assert.deepEqual(a,b);
  const labels = { ...R.schema("logger").numbers, ...R.schema("logger").flags };
  for (const input of [a, parse("energy - (wood - 1) > -2.5"), parse("!(wood != 5 || away) && 1.25 < 2")]) {
    assert.deepEqual(parse(R.format(input)),input);
    assert.deepEqual(parse(R.format(input, labels)),input);
  }
  const run = R.evaluator({ away: true, wood: 5, get energy() { throw Error("must short circuit"); } });
  assert(run.evaluate(a));
  assert(!R.evaluator({ away: false, energy: 34, returnCost: 12, mining: false }).evaluate(a));
  assert(R.evaluator({ away: false, energy: 31, returnCost: 12, mining: false }).evaluate(a));
});

test("invalid types, foreign capabilities, oversized trees and executable input never reach a controller", () => {
  for (const text of ["energy", "wood && away", "energy < true", "away + 1", "energy < stock",
    "energy <= 1e100", "window.alert(1)", "constructor", "wood; true", "true ||", "!".repeat(30)+"away"])
    assert.throws(() => R.parse("generator", text), text);
  const s = factory("generator");
  install(s, "generator");
  const original = JSON.stringify(s);
  for (const corrupt of [
    p => { p.device = "logger"; },
    p => { p.states[0].rules[0].action = "express"; },
    p => { p.states[0].rules[0].action = "constructor"; },
    p => { p.states[0].transitions[0].when = R.parse("logger", "wood < stock"); },
    p => { p.states[0].transitions[0].to = "s9"; },
    p => { p.states[1].name = p.states[0].name; },
    p => { p.states[1].rules[0].when.value = NaN; },
    p => { p.states[0].rules[0].when = { op: "call", name: "eval" }; },
  ]) {
    const p = program("generator");
    corrupt(p);
    assert(!S.command(s, "install", { id: "generator", program: p }));
    assert.equal(JSON.stringify(s), original);
  }
  assert(!S.command(s, "install", { id: "logger", program: program("logger") }));
  s.programs.generator.states[0].rules[0].action = "feed";
  const repaired = clone(s);
  assert.equal(repaired.controllers.generator.mode, "auto");
  assert.deepEqual(s.r, repaired.r);
});

test("one transition per snapshot, then the target state's first matching action wins", () => {
  const p = program("logger");
  p.states[1].transitions[0].when = R.parse("logger","true");
  p.states[1].rules.unshift({ action: "stop", when: R.parse("logger","wood == 3") });
  p.states[0].transitions.push({ when: R.parse("logger","true"), to: "s2" });
  p.states.push({ id: "s2", name: "空闲", transitions: [], rules: [] });
  const plan = R.validate("logger", p);
  const step = (key, wood) => R.scan(plan, key, { wood, stock: 36 });
  const first = step("s0", 3);
  assert.equal(first.state,"s1");
  assert.equal(first.hit,0);
  assert(!first.on);
  assert.equal(step(first.state, 3).state, "s0");
  assert(step("s0", 4).prefer);
  plan.states[1].rules.reverse();
  assert(step("s0", 3).prefer);
  assert.equal(step("s0", 7).hit,-1);
});

test("logger switches both ways, remembers the band across save and stop, and never redirects a trip", () => {
  const s = factory("logger");
  const draft = program("logger");
  install(s, "logger", draft);
  draft.states[1].name = "edited after install";
  S.advance(s, 1000);
  assert.equal(state(s,"logger"), "紧急补给");
  assert.equal(s.logger.pos,0);
  s.r.wood = 9;
  S.advance(s,1250);
  const resumed = clone(s);
  assert.deepEqual(resumed,s);
  for (const mode of ["off","rules"]) assert(S.command(resumed,"mode",{ id: "logger", mode }));
  S.advance(resumed,1000);
  assert.equal(state(resumed,"logger"),"紧急补给");
  assert(resumed.controllers.logger.prefer);
  resumed.r.wood = 12;
  S.advance(resumed,1000);
  assert.equal(state(resumed,"logger"),"正常生产");
  assert(!resumed.controllers.logger.prefer);
  assert.equal(resumed.logger.pos,0);
  resumed.r.wood = 9;
  S.advance(resumed,1000);
  assert.equal(state(resumed,"logger"),"正常生产");
  resumed.r.wood = 6;
  S.advance(resumed,1000);
  assert.equal(state(resumed,"logger"),"紧急补给");
});

test("gasifier latches across intermediate charge, burns at most once a scan and repeats", () => {
  const s = factory("generator");
  s.r.energy = 30;
  s.r.wood = 10;
  install(s,"generator");
  S.advance(s,1750);
  assert.equal(state(s,"generator"),"蓄电");
  assert.equal(s.stats.burned,1);
  const saved = clone(s);
  assert.deepEqual(saved,s);
  const waiting = factory("generator");
  waiting.r.energy = s.r.energy;
  install(waiting,"generator");
  S.advance(waiting,1000);
  assert.equal(state(waiting,"generator"),"待机");
  assert.equal(waiting.stats.burned,0);
  S.advance(saved,1250);
  assert.equal(state(saved,"generator"),"待机");
  assert.equal(saved.stats.burned,2);
  assert(saved.r.energy >= 74);
  S.advance(saved,120000);
  assert(saved.stats.burned >= 4);
  assert.equal(saved.stats.burned + saved.r.wood,10);
  S.advance(s,121250);
  assert.deepEqual(s,saved);
});

test("60-second trial is isolated and matches delivery, charge and every state change after installation", () => {
  for (const id of ["logger", "generator"]) {
    const s = factory("logger","generator");
    if (id === "generator") s.r.energy = 29;
    // Start between controller scans with no dispatched trip.
    s.clock.elapsedMs = 250;
    const before = JSON.stringify(s);
    const baseline = C.experiment(s,id);
    const result = C.experiment(s,id,program(id));
    assert.equal(JSON.stringify(s),before);
    if (id === "logger") assert(result.firstBatch < baseline.firstBatch);
    install(s,id);
    const timeline = [{ time: 0, name: state(s,id) }];
    for (let ms = 250; ms <= 60000; ms += 250) {
      S.advance(s);
      if (state(s,id) !== timeline.at(-1).name) timeline.push({ time: ms/1000, name: state(s,id) });
    }
    assert(timeline.length >= 3);
    assert.deepEqual(timeline,result.timeline);
    assert.equal(+s.r.energy.toFixed(1),result.energy);
    assert.equal(s.r.wood,result.wood);
    assert.equal(s.stats.burned,result.burned);
    assert.equal(s.stats.wood,result.timber);
  }
});
