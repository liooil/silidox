const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("bun:test");

const source = fs.readFileSync(path.join(__dirname, "../src/opening-kerr.js"), "utf8");

// The renderer promise originates outside the VM. Let both realms drain their
// microtasks before checking the result, without advancing any fake timers.
const settleRenderer = () => new Promise((resolve) => setImmediate(resolve));

function fixture(createScene, autoContinueOnRendererFailure = true, reducedMotion = false) {
  const timers = new Map();
  const frames = new Map();
  const elements = new Map();
  const completed = [];
  let serial = 0;
  const element = (id) => {
    if (!elements.has(id)) {
      const item = { dataset: {}, style: {}, hidden: true, classList: new Set() };
      item.classList.remove = (value) => item.classList.delete(value);
      item.classList.toggle = () => {};
      item.querySelectorAll = () => [];
      item.addEventListener = (_, cb) => { item.click = cb; };
      item.removeEventListener = () => {};
      elements.set(id, item);
    }
    return elements.get(id);
  };
  const context = vm.createContext({
    SilidoxKerr: { createScene },
    document: { getElementById: element, body: element("body") },
    performance: { now: () => 0 },
    matchMedia: () => ({ matches: reducedMotion }),
    console: { warn() {} },
    setTimeout: (callback, delay) => {
      timers.set(++serial, { callback, delay });
      return serial;
    },
    clearTimeout: (id) => timers.delete(id),
    requestAnimationFrame: (callback) => {
      frames.set(++serial, callback);
      return serial;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  });
  for (const file of ["data.js", "renderer/kerr/voyage.js", "kerr-score.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../src", file), "utf8"), context);
  }
  vm.runInContext(source, context);
  const opening = context.SilidoxOpening.create({
    autoContinueOnRendererFailure,
    onComplete: (result) => completed.push(result.restorePause),
  });
  function fireTimer(delay) {
    const entry = [...timers].find(([, timer]) => timer.delay === delay);
    assert.ok(entry, `missing ${delay}ms timer`);
    timers.delete(entry[0]);
    entry[1].callback();
  }
  return { opening, element, completed, timers, frames, fireTimer, kerr: context.SilidoxKerr };
}

test("unsupported opening offers immediate entry and automatically continues", async () => {
  const f = fixture(async () => { throw { code: "no_api" }; });
  f.opening.play();
  await settleRenderer();
  assert.equal(f.element("kerrOpening").dataset.renderer, "unsupported");
  assert.equal(f.element("kerrOpeningProgress").style.width, "0%");
  assert.equal(f.element("kerrOpeningSubtitle").hidden, false);
  assert.match(f.element("kerrOpeningSubtitle").textContent, /01011001/);
  assert.equal(f.element("kerrOpeningEnter").textContent, "进入游戏");
  f.fireTimer(5000);
  assert.equal(f.element("kerrOpening").hidden, true);
  assert.deepEqual(f.completed, [false]);
  assert.equal(f.timers.size, 0);
});

test("opening timeout falls back and a late renderer cannot reopen it", async () => {
  let resolveRenderer;
  let disposed = 0;
  const f = fixture(() => new Promise((resolve) => { resolveRenderer = resolve; }));
  f.opening.play();
  assert.equal(f.element("kerrOpeningEnter").textContent, "跳过开场");
  f.fireTimer(6000);
  assert.equal(f.element("kerrOpening").dataset.webgpuFailure, "timeout");
  f.element("kerrOpeningEnter").click();
  resolveRenderer({ dispose: () => { disposed += 1; } });
  await settleRenderer();
  assert.equal(disposed, 1);
  assert.equal(f.element("kerrOpening").hidden, true);
  assert.deepEqual(f.completed, [false]);
  assert.equal(f.timers.size, 0);
});

test("a mid-animation render error exits WebGPU; inspector keeps fallback open", async () => {
  let calls = 0;
  let disposed = 0;
  const f = fixture(async () => ({
    backend: "webgpu",
    render() { if (++calls === 2) throw Error("frame failed"); },
    dispose() { disposed += 1; },
  }), false);
  f.opening.play();
  await settleRenderer();
  assert.equal(f.element("kerrOpening").dataset.renderer, "webgpu");
  const frame = f.frames.values().next().value;
  assert.equal(typeof frame, "function");
  frame(17);
  assert.equal(f.element("kerrOpening").dataset.renderer, "unsupported");
  assert.equal(disposed, 1);
  assert.equal(f.timers.size, 0);
  assert.equal(f.element("kerrOpening").hidden, false);
});

test("reduced-motion preference reaches the opening renderer", async () => {
  for (const reducedMotion of [true, false]) {
    const options = [];
    const f = fixture(async () => ({
      backend: "webgpu",
      render(time, progress, style) { options.push(style); },
    }), true, reducedMotion);
    f.opening.play();
    await settleRenderer();
    assert.equal(f.element("kerrOpening").dataset.renderer, "webgpu");
    assert.equal(options[0].reducedMotion, reducedMotion);
  }
});

test("formal film advances in seconds and hands off to recovery exactly once", async () => {
  const rendered = [];
  let disposed = 0;
  const f = fixture(async () => ({
    backend: "WebGPU",
    render(time, progress, style) { rendered.push({ time, progress, style }); },
    dispose() { disposed++; },
  }));
  f.opening.play();
  await settleRenderer();
  const frame = f.frames.values().next().value;
  frame(12450);
  assert.equal(rendered.at(-1).time, 12.45);
  assert.equal(rendered.at(-1).style.cinematic, true);
  assert.equal(f.element("kerrPhaseReadout").textContent, "100%");
  frame(16400);
  assert.match(f.element("kerrRendererStatus").textContent, /01011001/);
  frame(18000);
  assert.equal(f.element("kerrOpening").dataset.signal, "fault");
  frame(20400);
  assert.equal(f.element("kerrOpening").dataset.signal, "lost");
  assert.equal(f.opening.active, true);
  frame(22000);
  f.element("kerrOpeningEnter").click();
  frame(22100);
  assert.equal(disposed, 1);
  assert.deepEqual(f.completed, [false]);
  assert.equal(f.opening.active, false);
});

test("inspector clock and source are independent of the formal film", async () => {
  const rendered = [];
  const f = fixture(async () => ({
    backend: "WebGPU",
    render(time, progress, style) { rendered.push({ time, progress, style }); },
  }));
  f.opening.setDebugPlayback({ enabled: true, paused: true, sourceMode: "grid", timeSeconds: 4 });
  f.opening.play();
  await settleRenderer();
  f.frames.values().next().value(25000);
  assert.equal(rendered.at(-1).time, 4);
  assert.equal(rendered.at(-1).style.cinematic, false);
  assert.equal(rendered.at(-1).style.sourceMode, "grid");
  assert.deepEqual(f.completed, []);
  f.opening.setDebugPlayback({ enabled: false });
  f.opening.play();
  await settleRenderer();
  assert.equal(rendered.at(-1).style.cinematic, true);
  assert.equal(rendered.at(-1).style.sourceMode, "stars");
  f.opening.dispose();
});

test("the camera, ring and collapse stay synchronized across orientations", () => {
  const { kerr } = fixture(null);
  const p = (seconds) => seconds / kerr.duration;
  assert.equal(kerr.closure(p(5)), 0);
  assert.equal(kerr.closure(p(12.5)), 1);
  assert.equal(kerr.duration, 22);
  for (const aspect of [0.5, 1, 2.2]) {
    const shot = (t) => kerr.shot(t, p(t), aspect);
    assert.ok(shot(0).lens[0] > aspect);
    assert.equal(shot(12).cue[0], 0);
    assert.equal(shot(16).cue[0], 1);
    assert.equal(shot(16).cue[1], 0);
    assert.equal(shot(20).cue[2], 1);
    assert.equal(kerr.shot(18, p(18), aspect, true).cue[1], 0);
    for (let t = 0; t <= 22; t += 0.25) {
      const values = Object.values(shot(t)).flat();
      assert.equal(values.length, 16);
      assert.ok(values.every(Number.isFinite));
    }
  }
});
