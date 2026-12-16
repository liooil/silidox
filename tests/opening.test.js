const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("bun:test");

const source = fs.readFileSync(path.join(__dirname, "../src/opening-kerr.js"), "utf8");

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
  return { opening, element, completed, timers, frames, fireTimer };
}

test("unsupported opening offers immediate entry and automatically continues", async () => {
  const f = fixture(async () => { throw { code: "no_api" }; });
  f.opening.play();
  await Promise.resolve();
  assert.equal(f.element("kerrOpening").dataset.renderer, "unsupported");
  assert.equal(f.element("kerrOpeningProgress").style.width, "0%");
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
  await Promise.resolve();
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
  await Promise.resolve();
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
    await Promise.resolve();
    assert.equal(f.element("kerrOpening").dataset.renderer, "webgpu");
    assert.equal(options[0].reducedMotion, reducedMotion);
  }
});
