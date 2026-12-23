const { test } = require("bun:test");
const assert = require("node:assert/strict");
require("../src/data.js");
require("../src/production-rules.js");
require("../src/production-workshop.js");
require("../src/production.js");
require("../src/production-control.js");

const { SilidoxProduction: S, SilidoxWorkshop: W, SilidoxRules: R, SilidoxControl: C } = globalThis;
const save = s => JSON.parse(JSON.stringify(S.packState(s)));
function reload(s) {
  const copy = S.normalizeState(save(s));
  assert.deepEqual(copy, s);
  return copy;
}
function act(s, action, payload) {
  assert(S.command(s,action,payload), action + " " + JSON.stringify(payload));
}
const order = (s,unit,action,drawing) => act(s,"order",{ unit,action,drawing });
const plan = (s,load,program = "") => act(s,"plan",{ load,program });
const rule = (expr,action,drawing) => ({ when:R.parse("woodbot",expr), action, drawing });
const program = (...rules) => ({ device:"woodbot", version:1, initial:"s0",
  states:[{ id:"s0", name:"作业", transitions:[], rules }] });
const target = { unit:1, name:"巡作", ref:"" };
const install = (s,code,info = target) => act(s,"install",{ ...info, id:"woodbot", program:code });
function camp() {
  const s = S.createState();
  act(s,"completeOpening");
  Object.assign(s.r,{ wood:60, stone:30, energy:100 });
  act(s,"build","pick");
  act(s,"mine","L");
  S.advance(s,10000);
  act(s,"navigate","");
  S.advance(s,750);
  return s;
}
function first(s) {
  order(s,0,"assemble","bot");
  S.advance(s,30000);
  return s.workshop.bots[0];
}
const route = () => program(
  rule("装配次数 >= 1","stop"),
  rule("电量 < 12 且 木材 > 0","refuel"),
  rule("木材 >= 9 且 石材 >= 4","assemble","bot"),
  rule("木材 >= 9 且 石材 < 4","gatherStone"),
  rule("真","gatherWood")
);

test("camp assembly pays at dispatch, snapshots the load and survives pause, power loss and reload", () => {
  let s = camp();
  const before = { ...s.r };
  order(s,0,"assemble","bot");
  assert.equal(s.r.wood,before.wood-9);
  assert.equal(s.r.stone,before.stone-4);
  assert.equal(s.r.energy,before.energy-8);
  assert(!S.command(s,"cancel"));
  assert(!S.command(s,"order",{unit:0,action:"assemble",drawing:"bot"}));
  plan(s,4);
  S.advance(s,10250);
  act(s,"pause");
  const paused = save(s);
  S.advance(s,60000);
  assert.deepEqual(save(s),paused);
  s = reload(s);
  act(s,"pause");
  s.r.energy = 0.125;
  S.advance(s,1000);
  assert(s.shutdown);
  s = reload(s);
  act(s,"restart");
  S.advance(s,19500);
  assert.equal(s.workshop.bots.length,0);
  s = reload(s);
  S.advance(s,250);
  assert.deepEqual(s.workshop.bots[0].r,{ energy:0,wood:1,stone:0,frame:0 });
  s = reload(s);
  S.advance(s,1000);
  assert.equal(s.workshop.bots.length,1);
  assert.equal(s.workshop.plan.load,4);
});

test("discarding a corrupt program keeps paid orders, their load and progress, without rebinding a reused id", () => {
  let s = camp();
  const b = first(s);
  Object.assign(b.r,{wood:9,stone:2,energy:6,frame:1});
  install(s,program(rule("真","stop")));
  plan(s,3,"p1");
  order(s,1,"assemble","bot");
  order(s,0,"assemble","bot");
  S.advance(s,10000);
  const raw = save(s);
  raw.workshop.programs[0].code.states[0].rules[0].action = "invalid";
  s = S.normalizeState(raw);
  assert.deepEqual(s.workshop.programs,[]);
  assert.deepEqual(s.workshop.plan,{load:3,program:""});
  assert(!s.workshop.bots[0].enabled);
  assert.deepEqual(s.workshop.bots[0].r,{wood:0,stone:0,energy:0,frame:0});
  for (const j of [s.manual.assembly,s.workshop.bots[0].job]) {
    assert.equal(j.ms,10000);
    assert.deepEqual(j.plan,{load:3,program:""});
  }
  install(s,program(rule("真","refuel")));
  assert.equal(s.workshop.programs[0].id,"p1");
  plan(s,0,"p1");
  s = reload(s);
  S.advance(s,15000);
  assert.equal(s.workshop.bots.length,2);
  s = reload(s);
  S.advance(s,6000);
  assert.equal(s.workshop.bots.length,3);
  for (const child of s.workshop.bots.slice(1)) {
    assert.equal(child.program,"");
    assert.equal(child.r.wood,3);
    assert.equal(child.r.energy,0);
  }
  assert.equal(s.r.wood,raw.r.wood);
  assert.equal(s.r.stone,raw.r.stone);
  assert.equal(s.r.energy,raw.r.energy-10.5);
  assert.equal(s.workshop.bots[0].completed,1);
  reload(s);
});

test("one paid batch occupies a real site, moves, regenerates and unloads exactly once", () => {
  let s = camp();
  first(s);
  order(s,1,"refuel");
  S.advance(s,4000);
  act(s,"wood",0);
  order(s,1,"gatherWood");
  let b = s.workshop.bots[0];
  assert.equal(b.job.pos,1);
  assert.equal(b.r.energy,6);
  assert.equal(b.r.wood,0);
  assert(!S.site(s,1).ready);
  assert(!S.command(s,"supply",{unit:1}));
  S.advance(s,250);
  assert.equal(W.location(b).pos,0.5);
  s = reload(s);
  S.advance(s,8250);
  assert.equal(s.sites[1],65000);
  s = reload(s);
  S.advance(s,250);
  assert.equal(W.location(s.workshop.bots[0]).phase,"返程");
  assert.equal(s.workshop.bots[0].r.wood,0);
  s = reload(s);
  S.advance(s,250);
  b = s.workshop.bots[0];
  assert.equal(b.r.wood,4);
  assert.equal(W.location(b).pos,0);
  const stock = s.r.wood;
  order(s,1,"unloadWood");
  assert.equal(s.r.wood,stock+4);
  assert.equal(b.r.wood,0);
  s = reload(s);
  S.advance(s,1000);
  assert.equal(s.r.wood,stock+4);
  assert(!S.command(s,"order",{ unit:1,action:"gatherStone" }));
  act(s,"supply",{unit:1});
  assert.equal(s.r.wood,stock+3);
  order(s,1,"refuel");
  S.advance(s,4000);
  order(s,1,"gatherStone");
  S.advance(s,500);
  s = reload(s);
  assert.equal(W.location(s.workshop.bots[0]).depth,2/3);
  S.advance(s,13000);
  assert.equal(s.workshop.bots[0].r.stone,4);
  assert.equal(s.workshop.bots[0].r.energy,10);
});

test("returnCost and a shared power function use actual travel energy without charging prepaid trips twice", () => {
  const functions = R.library([{ id:"f0", name:"可用电量", params:["预留"],
    body:R.parse("generator","max(0, 电量 - 返程耗电 - 预留)",[],["预留"]) }]);
  const call = R.parse("woodbot","可用电量(1)",functions,[]);
  for (const [action,leg,work,workEnergy,total] of [
    ["gatherWood",1500,8000,4,10], // Three forest tiles, not a normalized coordinate.
    ["gatherStone",750,12000,5,8],
  ]) {
    let s = camp();
    first(s);
    order(s,1,"refuel");
    S.advance(s,4000);
    Object.assign(s.sites,{0:65000,1:65000,2:105000});
    const read = () => S.inputs(s,"woodbot",1);
    assert.equal(read().returnCost,0);
    assert.equal(read().woodCost,10);
    order(s,1,action);
    const finalCharge = 12-total;
    assert.equal(s.workshop.bots[0].r.energy,finalCharge);
    for (let ms = 0; ms <= leg*2+work; ms += 250) {
      if (ms) S.advance(s,250);
      if (ms === 500 || ms === leg+work+250) s = reload(s);
      const values = read();
      const outbound = Math.min(ms,leg), inbound = Math.max(0,ms-leg-work);
      assert.equal(values.returnCost,(outbound-inbound)*2/1000);
      assert.equal(values.energy,12-workEnergy-(outbound+inbound)*2/1000);
      assert.equal(values.queries.gap,24-values.energy);
      if (ms >= leg) {
        assert.equal(values.energy-values.returnCost,finalCharge);
        assert.equal(R.evaluator(values,functions).evaluate(call),finalCharge-1);
      }
    }
    assert.equal(read().returnCost,0);
    assert.equal(read().energy,finalCharge);
  }
});

test("a 60s comparison ending at a seam reports the same battery as the live signal", () => {
  const s = camp();
  first(s);
  order(s,1,"refuel");
  S.advance(s,4000);
  act(s,"supply",{unit:1});
  act(s,"supply",{unit:1});
  const code = program(rule("电量 < 8","refuel"),rule("真","gatherStone"));
  const report = C.experiment(s,"woodbot",code,s.functions,target);
  install(s,code);
  S.advance(s,60000);
  const values = S.inputs(s,"woodbot",1);
  assert.equal(values.returnCost,1.5);
  assert.equal(report.energy,5.5);
  assert.equal(report.energy,values.energy);
  assert.equal(report.energy-values.returnCost,s.workshop.bots[0].r.energy);
});

test("multiple builders cannot double book a forest patch or borrow the camp's battery", () => {
  const s = camp();
  first(s);
  order(s,0,"assemble","bot");
  S.advance(s,30000);
  for (const unit of [1,2]) order(s,unit,"refuel");
  S.advance(s,4000);
  for (const unit of [1,2]) order(s,unit,"gatherWood");
  assert.deepEqual(s.workshop.bots.map(b=>b.job.pos),[0,1]);
  assert(!S.command(s,"wood",1));
  const balance = s.r.energy;
  S.advance(s,9000);
  assert.equal(s.r.energy,balance-4.5);
  assert.deepEqual(s.workshop.bots.map(b=>[b.r.wood,b.r.energy]),[[4,8],[4,6]]);
  reload(s);
});

test("a paid frame offsets exactly its own cost and work; either builder can deliver real tools", () => {
  let s = camp();
  const stock = { ...s.r };
  order(s,0,"assemble","frame");
  S.advance(s,5000);
  assert.equal(s.workshop.frame,1);
  order(s,0,"assemble","bot");
  assert.equal(s.workshop.frame,0);
  assert.equal(s.manual.assembly.duration,25000);
  s = reload(s);
  S.advance(s,25000);
  assert.equal(s.r.wood,stock.wood-9);
  assert.equal(s.r.stone,stock.stone-4);
  assert.equal(s.r.energy,stock.energy-8-15);
  const b = s.workshop.bots[0];
  Object.assign(b.r,{wood:5,stone:12,energy:4});
  order(s,1,"assemble","stone");
  assert(!S.command(s,"build","stone"));
  s = reload(s);
  S.advance(s,12000);
  assert.equal(s.level,2);
  assert.equal(s.workshop.bots[0].r.stone,0);
  assert(!S.command(s,"order",{ unit:0,action:"assemble",drawing:"stone" }));
  const second = camp();
  order(second,0,"assemble","stone");
  assert.equal(second.level,2);
  assert(!second.manual);
});

test("ordinary programs can keep working from local materials across independent deliveries", () => {
  let s = camp();
  act(s,"build","generator");
  first(s);
  install(s,route());
  plan(s,1,"p1");
  const stock = { ...s.r };
  S.advance(s,70000);
  assert.equal(s.workshop.bots[0].job.drawing,"bot");
  plan(s,0);
  s = reload(s);
  S.advance(s,20000);
  const second = s.workshop.bots[1];
  assert.equal(second.program,"p1");
  assert.equal(second.completed,0);
  assert.equal(second.job.action,"refuel");
  assert.equal(second.state,"s0");
  plan(s,1,"p1");
  S.advance(s,90000);
  assert.equal(s.workshop.bots.length,3);
  const history = s.workshop.log.filter(row=>row.text.includes("完成装配 · 木机"));
  assert.deepEqual(history.map(row=>row.unit),[2,1,0]);
  for (const b of s.workshop.bots.slice(0,2)) {
    assert.equal(b.completed,1);
    assert.equal(1+b.timber-b.burned-9,b.r.wood);
    assert.equal(b.mined-4,b.r.stone);
    assert.equal(b.state,"s0");
  }
  assert.equal(s.r.stone,stock.stone);
  assert.equal(s.r.wood,stock.wood-s.stats.burned);
  s = reload(s);
  S.advance(s,300000);
  assert(s.workshop.bots.length >= 6);
});

test("a bad order stalls once, stays legible, and 60s draft matches the actual local ledger", () => {
  const s = camp();
  const b = first(s);
  install(s,program(rule("真","refuel")));
  S.advance(s,18000);
  assert.match(b.wait,/缺燃料/);
  assert.equal(b.burned,1);
  assert.equal(s.workshop.log.filter(row=>row.text.includes("缺燃料")).length,1);
  const base = save(s), info = { ...target,ref:"p1" };
  const bad = C.experiment(s,"woodbot",null,null,info);
  assert.match(bad.status,/缺燃料/);
  const after = C.experiment(s,"woodbot",route(),s.functions,info);
  assert.deepEqual(save(s),base);
  install(s,route(),info);
  S.advance(s,60000);
  assert.equal(after.status,W.status(b));
  assert.equal(after.timber,b.timber);
  assert.equal(after.stone,b.mined);
  assert.equal(after.energy,b.r.energy);
  assert.equal(after.wood,b.r.wood);
  assert.equal(after.burned,b.burned-1);
  assert(b.timber>0 && b.mined>0);
});

test("bot states, shared functions, action permissions and legacy function names survive validation", () => {
  const s = camp();
  first(s);
  const defs = R.library([{id:"f0",name:"余量",params:[],body:R.parse("woodbot","采木耗电",[],[])}]);
  const code = program(rule("真","refuel"));
  code.states.push({id:"s1",name:"外勤",transitions:[],rules:[rule("真","gatherWood")]});
  code.states[0].transitions.push({when:R.parse("woodbot","电量 >= 余量()",defs),to:"s1"});
  act(s,"install",{ id:"woodbot",...target,program:code,functions:defs });
  S.advance(s,6000);
  assert.equal(s.workshop.bots[0].state,"s1");
  reload(s);
  assert.throws(()=>R.parse("logger","余量() > 1",defs));
  assert.throws(()=>R.parse("woodbot","铁矿单趟() > 0"));
  assert.throws(()=>R.validate("woodbot",program(rule("真","ignite"))));
  for (const id of ["__proto__","constructor","copy","",null])
    assert.throws(()=>R.validate("woodbot",program(rule("真","assemble",id))));
  const other = C.basic("generator");
  other.states[0].rules[0] = rule("真","assemble","bot");
  assert.throws(()=>R.validate("generator",other));
  assert.throws(()=>S.prepareInstall(s,"generator",C.basic("generator"),[]));
  assert(!S.command(s,"plan",{load:-1,program:""}));
  assert(!S.command(s,"plan",{load:1,program:"missing"}));
  const old = save(camp());
  delete old.workshop;
  old.functions = [{id:"f0",name:"机架",params:["unit"],body:{op:"param",name:"unit"}}];
  const migrated = S.normalizeState(old);
  assert.equal(migrated.functions[0].name,"机架");
  assert.deepEqual(migrated.workshop,W.create());
});

test("simultaneous builders share supplies fairly, start fresh and finish in the same order after reload", () => {
  const s = camp();
  act(s,"build","generator");
  first(s);
  const code = program(
    rule("(电量 < 12 或 电量 < 采木耗电) 且 木材 > 0","refuel"),
    rule("木材 >= 11 且 石材 >= 4","assemble","bot"),
    rule("木材 >= 11 且 石材 < 4","gatherStone"),
    rule("真","gatherWood")
  );
  install(s,code);
  plan(s,1,"p1");
  S.advance(s,300000);
  const copy = reload(s);
  S.advance(s,300000);
  for (let i = 0; i < 1200; i++) S.advance(copy,250);
  assert.deepEqual(s,copy);
  const bots = s.workshop.bots;
  assert(bots.length >= 8);
  assert(bots[0].completed >= 2 && bots[1].completed >= 1);
  assert.equal(bots.length - 1,bots.reduce((n,b)=>n+b.completed,0));
  for (const b of bots) {
    assert(b.r.energy >= 0 && b.r.energy <= 24);
    const committed = b.completed + Number(b.job?.drawing === "bot");
    assert.equal(b.r.wood,1 + b.timber - b.burned - Number(b.job?.action === "refuel") - committed * 9);
    assert.equal(b.r.stone,b.mined - committed * 4);
  }
  reload(s);
});

test("a manual construction order uses the chosen builder even while Wei is down the mine", () => {
  const s = camp();
  const b = first(s);
  order(s,1,"refuel");
  S.advance(s,4000);
  order(s,1,"gatherWood");
  S.advance(s,8000);
  order(s,1,"refuel");
  S.advance(s,4000);
  order(s,1,"gatherStone");
  S.advance(s,13500);
  act(s,"navigate","L");
  S.advance(s,750);
  assert(!S.command(s,"order",{unit:0,action:"assemble",drawing:"frame"}));
  const stock = { ...s.r };
  order(s,1,"assemble","frame");
  S.advance(s,5000);
  assert.equal(b.r.frame,1);
  assert.equal(b.r.wood,1);
  assert.equal(b.r.stone,2);
  assert.equal(s.r.wood,stock.wood);
  assert.equal(s.r.stone,stock.stone);
  assert.equal(s.path,"L");
  assert.equal(s.workshop.log[0].unit,1);
  assert.match(s.workshop.log[0].text,/榫接机架/);
  reload(s);
});
