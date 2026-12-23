const { test } = require("bun:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");

function play() {
  const storage = new Map();
  const ctx = vm.createContext({ localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } });
  for (const name of ["data", "ladder-editor", "production-rules", "production-workshop", "production", "production-control"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/" + name + ".js"), "utf8"), ctx);
  }
  const { SilidoxProduction: S, SilidoxLadder: L, SilidoxControl: C, SilidoxData: { PRODUCTION: P } } = ctx;
  const key = P.trial + ".ladder";
  const load = () => L.init(null, { storageKey: key, contexts: C.contexts, programId: "generator" });
  load();
  const s = S.createState();
  S.command(s, "completeOpening");
  Object.assign(s.r, { energy: 75, wood: 20, ore: 18, stone: 100, iron: 50 });
  s.level = 4;
  for (const id of ["generator","logger","drill","feeder","kiln"]) s.built[id] = true;
  for (let i = 1; i <= P.trace.depth; i++) s.seams.push("R".repeat(i));
  s.seams.push("RRL");
  // An existing save from before the trace was introduced.
  const w = S.normalizeState(s);
  const install = (id, program) => {
    assert(L.installProgram(id, program));
    assert(S.command(w, "mode", { id, mode:"ladder" }));
  };
  return { S, L, C, w, key, storage, load, install };
}

test("each control uses the real ladder compiler, independent storage, AND, OR and inversion", () => {
  const { S, L, C, w, install, storage, key, load } = play();
  assert.equal(S.machines.length,4);
  for (const id of S.machines) {
    for (const [, , spec] of C.recipes[id]) {
      const draft = C.makeProgram(spec);
      const result = L.evaluateDraft(id, draft, S.signals(w,id));
      assert(result.ok && result.scanCost > 0);
    }
    install(id, C.makeProgram(C.recipes[id][0][2]));
  }
  const saved = storage.get(key);
  assert(!L.installProgram("generator", C.makeProgram(["0>1"])));
  assert(!L.installProgram("logger", C.makeProgram(["99"])));
  assert.equal(saved,storage.get(key));
  load();
  for (const id of S.machines) assert(L.programReady(id));
  const fire = () => L.evaluateProgram("generator",S.signals(w,"generator")).outputs.includes("Q0");
  w.r.energy = 55;
  assert(!fire());
  w.position = 10;
  assert(fire());
  w.r.wood = 3;
  assert(!fire());
  w.r.energy = 30;
  assert(fire());
});

test("power sharing starts at the rock face, not on the trip to a known vein", () => {
  const { S, L, C, w } = play();
  w.r.energy = 40;
  const draft = C.makeProgram(C.recipes.drill[1][2]);
  const permitted = () => L.evaluateDraft("drill", draft, S.signals(w,"drill")).outputs.includes("Q0");
  for (const id of S.machines) S.command(w,"mode",{id,mode:"off"});
  assert(S.command(w, "mine", w.trace.path));
  assert(w.manual.route && permitted());
  S.advance(w, S.travelTime(w, 0, w.trace.path));
  assert(!w.manual.route && !permitted());
  assert(S.command(w,"cancel"));
  assert(permitted());
});

test("the stopped machine reports missing conditions and notices an already satisfied alternative", () => {
  const { C, w, install } = play();
  Object.assign(w.r, { energy: 40, wood: 5, iron: 10 });
  install("feeder", C.makeProgram(["0 5 4", "11"]));
  const reason = C.reason(w, "feeder");
  assert.equal(reason, "还需 木材 ≥ 12 且 电量 ≥ 50 或 铁锭 ≥ 32");
  w.r.iron = 32;
  assert.equal(C.reason(w, "feeder"), "待下次扫描");
});

test("a dry run is isolated and predicts actual production including delivery and charge", () => {
  const { S, L, C, w, install, storage, key } = play();
  w.r.wood = 3;
  const original = JSON.stringify(w), saved = storage.get(key);
  const draft = C.makeProgram(C.recipes.logger[0][2]);
  const base = C.experiment(w,"logger");
  const after = C.experiment(w,"logger", draft);
  assert(after.firstBatch < base.firstBatch);
  assert.equal(original,JSON.stringify(w));
  assert.equal(saved,storage.get(key));
  install("logger",draft);
  S.advance(w,60000,L.evaluateProgram);
  assert.equal(+w.r.energy.toFixed(1),after.energy);
  assert.equal(w.r.wood,after.wood);
  assert.equal(w.stats.wood,after.timber);
  assert.equal(w.stats.iron,after.iron);
});

test("ore preference reroutes the next trip only and respects charge and furnace safeguards", () => {
  const { S, L, C, w, install } = play();
  w.settings.priority = "stone";
  w.r.ore = 0;
  install("drill",C.makeProgram(C.recipes.drill[0][2]));
  S.advance(w,1000,L.evaluateProgram);
  assert.equal(S.vein(w.drill.path).kind,"ore");
  const picked = w.drill.path;
  w.r.ore = 40;
  w.r.wood = 4;
  install("feeder",C.makeProgram(["0"]));
  S.advance(w,1000,L.evaluateProgram);
  assert(!w.heat && !w.controllers.drill.prefer);
  assert.equal(w.drill.path,picked);
  S.command(w,"mode",{id:"generator",mode:"off"});
  install("drill",C.makeProgram(["!8","8"]));
  w.r.energy = 12;
  const frozen = JSON.stringify(w.drill);
  S.advance(w,1000,L.evaluateProgram);
  assert(w.controllers.drill.on && !S.running(w,"drill"));
  assert.equal(JSON.stringify(w.drill),frozen);
});

test("quiet conditions isolate the detector, preserve completed samples, and release both machines", () => {
  const { S, L, C, w, install } = play();
  assert.equal(w.trace.path,"RRRRRR");
  assert(!S.command(w,"link"));
  assert(S.command(w,"build","probe"));
  assert(!S.command(w,"observe"));
  assert(S.command(w,"navigate",w.trace.path));
  S.advance(w,4500);
  assert(S.command(w,"observe"));
  assert(!S.command(w,"move",1));
  S.advance(w,3000);
  assert(S.interference(w).length && !w.trace.ms);
  const program = C.quiet(C.makeProgram(["0","4"]));
  install("drill",program);
  install("feeder",program);
  S.advance(w,12500,L.evaluateProgram);
  assert(w.trace.samples >= 1 && w.trace.active);
  assert(S.command(w,"withdraw"));
  assert(!w.trace.ms && w.trace.samples);
  assert(S.command(w,"observe"));
  let resumed = S.normalizeState(S.packState(w));
  S.advance(w,15000,L.evaluateProgram);
  S.advance(resumed,15000,L.evaluateProgram);
  assert.deepEqual(w,resumed);
  assert.equal(w.trace.samples,3);
  assert(w.controllers.drill.on);
  assert(!S.command(w,"inhale"));
  w.r.iron = 6;
  assert(S.command(w,"link"));
  assert.equal(w.r.iron,0);
  assert(!S.command(w,"link"));
  assert(S.command(w,"inhale"));
  S.advance(w,12000,L.evaluateProgram);
  assert(w.trace.first && !w.trace.active && !w.shutdown);
  assert(!S.command(w,"inhale"));
  assert.deepEqual(S.normalizeState(S.packState(w)).trace,w.trace);
  assert(S.command(w,"navigate",""));
});

test("manual shutdown of both noisy devices works, but a hot kiln still spoils a reading", () => {
  const { S, w } = play();
  assert(S.command(w,"build","probe"));
  w.path = w.trace.path;
  for (const id of S.machines) S.command(w,"mode",{id,mode:"off"});
  assert(S.command(w,"smelt"));
  assert(S.command(w,"observe"));
  S.advance(w,6000);
  assert(!w.trace.ms);
  const start = w.r.energy;
  S.advance(w,15000);
  assert.equal(w.trace.samples,3);
  assert(Math.abs(start-w.r.energy - 12 - 7.5) < 1e-8);
  assert(S.command(w,"link"));
  w.r.energy = 1;
  assert(S.command(w,"inhale"));
  S.advance(w,6000);
  assert(w.shutdown && !w.trace.active && !w.trace.first && w.trace.linked);
  assert(S.command(w,"restart"));
  assert(S.command(w,"inhale"));
  S.advance(w,5000);
  assert(w.trace.first);
});

test("old ladder drafts open as typed rules without writing to the old slot", () => {
  const { S, L, C, w, storage, key, install } = play();
  for (const id of S.machines) {
    for (const [, , spec] of C.recipes[id]) {
      const rows = C.makeProgram(spec);
      install(id, rows);
      const old = storage.get(key);
      const program = C.fromLadder(id,L.exportPrograms()[id]);
      assert.equal(storage.get(key),old);
      for (const [energy, wood, ore] of [[18,1,0],[38,8,21],[51,15,6],[71,60,52]]) {
        Object.assign(w.r,{energy,wood,ore});
        const previous = L.evaluateProgram(id,S.signals(w,id)).outputs;
        const copy = S.normalizeState(S.packState(w));
        assert(S.command(copy,"install",{id,program}));
        S.advance(copy,1000,L.evaluateProgram);
        const ctrl = copy.controllers[id];
        assert.equal(ctrl.on,previous.includes("Q0"));
        assert.equal(ctrl.prefer,ctrl.on && previous.includes("Q1"));
      }
      assert.equal(storage.get(key),old);
    }
  }
});

test("new quiet rules outrank production on both machines and release the line after the first breath", () => {
  const { S, C, w } = play();
  assert(S.command(w,"build","probe"));
  w.path = w.trace.path;
  for (const id of S.machines) {
    let program = C.basic(id);
    if (id === "drill" || id === "feeder") {
      program = C.addQuiet(program);
      assert.deepEqual(C.addQuiet(program),program);
    }
    assert(S.command(w,"install",{ id, program }));
  }
  assert(S.command(w,"observe"));
  S.advance(w,1000);
  assert(!w.controllers.drill.on && !w.controllers.feeder.on);
  assert.equal(w.controllers.drill.hit,0);
  const saved = S.normalizeState(S.packState(w));
  S.advance(saved,15000);
  assert.equal(saved.trace.samples,3);
  assert(saved.controllers.drill.on && saved.controllers.feeder.on);
  assert(S.command(saved,"link"));
  assert(S.command(saved,"inhale"));
  S.advance(saved,12000);
  assert(saved.trace.first && !saved.shutdown);
  assert(saved.controllers.drill.on && saved.controllers.feeder.on);
});
