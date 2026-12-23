const { test } = require("bun:test");
const assert = require("node:assert/strict");
require("../src/data.js");
require("../src/production-rules.js");
require("../src/production-workshop.js");
require("../src/production.js");
require("../src/production-control.js");
const { SilidoxRules: R, SilidoxProduction: S, SilidoxControl: C } = globalThis;

function add(defs, name, params, source, device = "logger") {
  const body = R.parse(device, source, defs, params);
  return R.library([...defs, { id: "f" + defs.length, name, params, body }]);
}
const base = add([], "可用电量", ["余量"], "max(0, 电量 - 返程耗电 - 余量)");
const shared = add(base, "燃料安全", ["底线"], "可燃木材() >= 2 且 可用电量(5) >= 底线");
const call = ref => ({ op:"call", ref, args:[] });
function setup() {
  const s = S.createState();
  S.command(s,"completeOpening");
  s.level = 2;
  Object.assign(s.built, { generator:true, logger:true });
  Object.assign(s.r, { energy:35, wood:10 });
  return S.normalizeState(s);
}

test("function DAG, parameters, nested calls, Chinese punctuation and arithmetic round-trip", () => {
  const text = "燃料安全（min（10，木材））且 可用电量(1 + 3) / 2 > 10";
  const root = R.parse("logger",text,shared);
  assert.deepEqual(R.parse("logger",R.format(root,{},shared),shared),root);
  const calls = [];
  const inputs = S.inputs(setup(),"logger");
  const result = R.evaluator(inputs,shared,(node,value) => {
    if (node.op === "call") calls.push([node.ref,value]);
  }).evaluate(root);
  assert(result);
  assert.deepEqual(calls,[["f0",30],["f1",true],["f0",31]]);
  assert.equal(R.evaluator(inputs,shared).evaluate(R.parse("logger","满电缺口() == 65",shared)),true);
  assert.equal(R.evaluator(inputs).evaluate(R.parse("logger","false && 1 / 0 > 1")),false);
});

test("one shared library drives transitions and rules, rename survives reloading, deletion is atomic", () => {
  const s = setup();
  const logger = C.examples("logger")[0].make();
  logger.states[0].transitions[0].when = R.parse("logger","燃料安全(28)",shared);
  const original = JSON.stringify(s);
  const report = C.experiment(s,"logger",logger,shared);
  assert.equal(JSON.stringify(s), original);
  assert(S.command(s,"install",{ id:"logger",program:logger,functions:shared }));
  S.advance(s,1000);
  assert.equal(s.controllers.logger.state,"s1");
  assert.equal(report.timeline[1].time,1);
  const furnace = C.basic("generator");
  furnace.states[0].rules[0].when = R.parse("generator","可用电量(8) < 30",s.functions);
  assert(S.command(s,"install",{ id:"generator",program:furnace }));
  const renamed = structuredClone(s.functions);
  renamed[0].name = "净电量";
  assert(S.command(s,"install",{ id:"logger",program:logger,functions:renamed }));
  assert.match(R.format(s.programs.generator.states[0].rules[0].when,{},s.functions),/净电量/);
  S.advance(s,1000);
  assert.equal(s.stats.burned,1);
  const loaded = S.normalizeState(JSON.parse(JSON.stringify(S.packState(s))));
  assert.deepEqual(loaded,s);
  assert(S.command(s,"mode",{id:"generator",mode:"off"}));
  const before = JSON.stringify(s);
  assert(!S.command(s,"install",{id:"logger",program:C.basic("logger"),functions:[]}));
  assert.equal(JSON.stringify(s),before);
  assert(S.command(s,"install",{id:"generator",program:C.basic("generator")}));
  assert(S.command(s,"install",{id:"logger",program:C.basic("logger"),functions:[]}));
});

test("permissions are transitive and recomputed from saved trees, including device queries", () => {
  const drill = add([],"矿脉收益",[],"铁矿单趟() * 60 / max(采铁耗时(), 1)","drill");
  const wrapper = add(drill,"能采",[],"矿脉收益() > 0","drill");
  for (const def of wrapper) def.devices = ["logger"];
  assert.throws(() => R.parse("logger","能采()",wrapper),/无权/);
  const logger = C.basic("logger");
  logger.states[0].rules[0].when = call("f1");
  assert.throws(() => R.validate("logger",logger,wrapper),/无权/);
  const s = setup();
  s.seams = ["R","RR","RRR","RRL"];
  const v = S.bestVein(s,"ore",true);
  assert(v);
  const inputs = S.inputs(s,"drill");
  assert.equal(R.evaluator(inputs,wrapper).evaluate(call("f0")), v.ore * 60 / (v.ms/1000));
  const local = add([],"满仓",[],"木材 >= 木材目标");
  assert.throws(() => R.parse("generator","满仓()",local));
});

test("invalid calls, scripts, cycles, forged metadata and excessive expanded work are rejected", () => {
  for (const src of ["燃料安全()", "燃料安全(true)", "可用电量(1)", "min(2)", "木材()",
    "可燃木材(1) > 0", "constructor()", "eval('alert(1)')", "window.open()", "参数 > 0"])
    assert.throws(() => R.parse("logger",src,shared),src);
  const cycle = [{id:"f0",name:"甲",params:[],body:call("f1")},{id:"f1",name:"乙",params:[],body:call("f0")}];
  assert.throws(() => R.library(cycle), /递归/);
  cycle[0].body = call("f0");
  assert.throws(() => R.library(cycle), /递归/);
  assert.throws(() => add(base,"电量",[],"1"));
  assert.throws(() => add(base,"重复",["值","值"],"值"));
  let defs = add([],"层0",[],"木材 + 1");
  for (let i = 1; i <= 5; i++) defs = add(defs,"层"+i,[],"层"+(i-1)+"() + 层"+(i-1)+"()");
  assert.throws(() => add(defs,"层6",[],"层5()"),/预算/);
  assert.throws(() => add(defs.slice(0,5),"超限",[],"层4() * 层4() * 层4() * 层4() * 层4() * 层4() * 层4()"), /预算/);
  const prog = C.basic("logger");
  const when = R.parse("logger","层5() > 0",defs);
  prog.states[0].rules = Array.from({length:12},() => ({ when,action:"harvest" }));
  assert.throws(() => R.validate("logger",prog,defs),/预算/);
  const meter = R.evaluator({wood:1},defs);
  assert.throws(() => { for (let i = 0; i < 12; i++) meter.evaluate(when); },/预算/);
});

test("division by zero holds the current state and safely retries at the next scan", () => {
  const s = setup();
  assert(S.command(s,"mode",{id:"generator",mode:"off"}));
  const defs = add([],"比值",[],"电量 / (木材 - 10)");
  const prog = C.examples("logger")[0].make();
  prog.states[0].transitions[0].when = R.parse("logger","比值() > 1",defs);
  assert.match(C.experiment(s,"logger",prog,defs).fault,/除数为零/);
  assert(S.command(s,"install",{id:"logger",program:prog,functions:defs}));
  S.advance(s,1000);
  assert(!s.controllers.logger.on && s.controllers.logger.fault);
  assert.equal(s.controllers.logger.state,"s0");
  s.r.wood = 11;
  S.advance(s,1000);
  assert.equal(s.controllers.logger.state,"s1");
  assert(!s.controllers.logger.fault);
});
