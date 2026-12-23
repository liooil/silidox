const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("bun:test");

const root = path.resolve(__dirname, "..");
const scripts = [
  "src/data.js",
  "src/grove.js",
  "src/grove-view.js",
  "src/renderer/kerr/grid-background.js",
  "src/renderer/kerr/voyage.js",
  "src/renderer/kerr/kerr-lens.js",
  "src/renderer/kerr/ring-direct.js",
  "src/renderer/kerr/energy-flow.js",
  "src/renderer/kerr/post-process.js",
  "src/renderer/kerr/kerr-scene.js",
  "src/kerr-score.js",
  "src/opening-kerr.js",
  "src/opening-preview.js",
  "src/simulation.js",
  "src/inner-landscape.js",
  "src/rain.js",
  "src/rain-scene.js",
  "src/rain-view.js",
  "src/rain-preview.js",
  "src/ladder-editor.js",
  "src/automation-plan.js",
  "src/ui.js",
  "src/production-rules.js",
  "src/production-workshop.js",
  "src/production.js",
  "src/production-control.js",
  "src/production-graph.js",
  "src/production-editor.js",
  "src/production-workshop-view.js",
  "src/production-view.js",
  "src/app.js",
  "debug/kerr-opening.js",
];

test("classic JavaScript files parse without executing browser globals", () => {
  for (const script of scripts) {
    const source = fs.readFileSync(path.join(root, script), "utf8");
    assert.doesNotThrow(() => new Function(source), `${script} has invalid syntax`);
  }
});

test("kerr opening keeps the classic multi-pass renderer boundary", () => {
  const opening = fs.readFileSync(path.join(root, "src/opening-kerr.js"), "utf8");
  const background = fs.readFileSync(path.join(root, "src/renderer/kerr/grid-background.js"), "utf8");
  const direct = fs.readFileSync(path.join(root, "src/renderer/kerr/ring-direct.js"), "utf8");
  const scene = fs.readFileSync(path.join(root, "src/renderer/kerr/kerr-scene.js"), "utf8");

  assert.doesNotMatch(opening, /@fragment/);
  assert.match(opening, /SilidoxKerr\.createScene/);
  assert.match(background, /namespace\.createSourceCanvas/);
  assert.match(background, /stars: "stars"/);
  assert.match(background, /grid: "grid"/);
  assert.match(direct, /namespace\.ringDirectShader/);
  for (const pass of [
    "simulation.compute",
    "kerr-lens.fragment",
    "ring-direct.render",
    "ring-deck.render",
    "far-ring-source.render",
    "far-sparks.render",
    "foreground.render",
    "energy-ribbons.render",
    "bloom.render",
    "tone-map.render",
  ]) {
    assert.match(scene, new RegExp(pass.replace(".", "\\.")));
  }
});

test("ring deck has one continuous backbone with separately detailed bays", () => {
  const scope = require("node:vm").createContext({});
  require("node:vm").runInContext(
    fs.readFileSync(path.join(root, "src/renderer/kerr/ring-direct.js"), "utf8"),
    scope,
  );
  const instances = scope.SilidoxKerr.createRingDeckInstances();
  const backbone = [];
  let lights = 0;
  for (let i = 0; i < instances.length; i += 8) {
    const [angle, along, y, offset, halfLength, height, width, finish] = instances.slice(i, i + 8);
    assert.ok([angle, along, y, offset, halfLength, height, width, finish].every(Number.isFinite));
    assert.ok(halfLength > 0 && height > 0 && width > 0);
    if (finish === 0) backbone.push({ angle, halfLength, offset, width });
    if (finish === 3 || finish === 4) lights++;
  }
  assert.equal(backbone.length, 144);
  assert.ok(lights >= backbone.length * 2);
  const spacing = 2 * Math.PI / backbone.length;
  for (const [i, bay] of backbone.entries()) {
    assert.ok(Math.abs(bay.angle - i * spacing) < 1e-6);
    assert.equal(bay.offset, 0);
    assert.ok(Math.abs(bay.halfLength * 2 - 32 * spacing) < 1e-6);
  }
});

test("the near deck and far lens source partition the same ring without dropping or duplicating parts", () => {
  const scope = require("node:vm").createContext({});
  require("node:vm").runInContext(
    fs.readFileSync(path.join(root, "src/renderer/kerr/ring-direct.js"), "utf8"),
    scope,
  );
  const create = scope.SilidoxKerr.createRingDeckInstances;
  const near = create("near");
  const far = create("far");
  const all = create();
  assert.equal(near.length + far.length, all.length);
  const keys = (parts) => {
    const rows = [];
    for (let i = 0; i < parts.length; i += 8) rows.push(parts.slice(i, i + 8).join(","));
    return rows;
  };
  assert.deepEqual([...keys(near), ...keys(far)].sort(), keys(all).sort());
  let signalBeacons = 0;
  for (let i = 0; i < far.length; i += 8) {
    assert.ok(Math.cos(far[i]) <= 1e-6, "far source must not lens the deck under the camera");
    if (far[i + 7] === 7) signalBeacons++;
  }
  assert.equal(signalBeacons, 6);
  for (let i = 0; i < near.length; i += 8) {
    assert.notEqual(near[i + 7], 7, "the shared pulse should come from the far-side beacons only");
  }
});
