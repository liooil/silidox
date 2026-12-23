const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("bun:test");

const root = path.resolve(__dirname, "..");
const pages = [
  {
    file: "index.html",
    scripts: [
      "./src/data.js",
      "./src/grove.js",
      "./src/renderer/kerr/grid-background.js",
      "./src/renderer/kerr/voyage.js",
      "./src/renderer/kerr/kerr-lens.js",
      "./src/renderer/kerr/ring-direct.js",
      "./src/renderer/kerr/energy-flow.js",
      "./src/renderer/kerr/post-process.js",
      "./src/renderer/kerr/kerr-scene.js",
      "./src/kerr-score.js",
      "./src/opening-kerr.js",
      "./src/simulation.js",
      "./src/inner-landscape.js",
      "./src/rain.js",
      "./src/rain-scene.js",
      "./src/rain-view.js",
      "./src/ladder-editor.js",
      "./src/automation-plan.js",
      "./src/grove-view.js",
      "./src/ui.js",
      "./src/production-rules.js",
      "./src/production-workshop.js",
      "./src/production.js",
      "./src/production-control.js",
      "./src/production-graph.js",
      "./src/production-editor.js",
      "./src/production-workshop-view.js",
      "./src/production-view.js",
      "./src/app.js",
    ],
    styles: ["./styles.css", "./rain.css", "./grove.css", "./production.css"],
  },
  {
    file: "opening.html",
    scripts: [
      "./src/data.js",
      "./src/renderer/kerr/grid-background.js",
      "./src/renderer/kerr/voyage.js",
      "./src/renderer/kerr/kerr-lens.js",
      "./src/renderer/kerr/ring-direct.js",
      "./src/renderer/kerr/energy-flow.js",
      "./src/renderer/kerr/post-process.js",
      "./src/renderer/kerr/kerr-scene.js",
      "./src/kerr-score.js",
      "./src/opening-kerr.js",
      "./src/opening-preview.js",
    ],
    styles: ["./styles.css"],
  },
  {
    file: "rain.html",
    scripts: [
      "./src/data.js",
      "./src/rain.js",
      "./src/rain-scene.js",
      "./src/rain-view.js",
      "./src/rain-preview.js",
    ],
    styles: ["./rain.css"],
  },
  {
    file: "debug/index.html",
    scripts: [],
    styles: ["../styles.css", "./debug.css"],
  },
  {
    file: "debug/kerr-opening.html",
    scripts: [
      "../src/data.js",
      "../src/renderer/kerr/grid-background.js",
      "../src/renderer/kerr/voyage.js",
      "../src/renderer/kerr/kerr-lens.js",
      "../src/renderer/kerr/ring-direct.js",
      "../src/renderer/kerr/energy-flow.js",
      "../src/renderer/kerr/post-process.js",
      "../src/renderer/kerr/kerr-scene.js",
      "../src/kerr-score.js",
      "../src/opening-kerr.js",
      "./kerr-opening.js",
    ],
    styles: ["../styles.css", "./debug.css"],
  },
];

test("direct-file pages use classic scripts and relative assets", () => {
  for (const page of pages) {
    const htmlPath = path.join(root, page.file);
    const html = fs.readFileSync(htmlPath, "utf8");
    const baseDir = path.dirname(htmlPath);
    const scriptSources = Array.from(
      html.matchAll(/<script\s+src="([^"]+)"\s*><\/script>/g),
      (match) => match[1],
    );
    const styleSources = Array.from(
      html.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g),
      (match) => match[1],
    );

    assert.deepEqual(scriptSources, page.scripts, `${page.file} script order changed`);
    assert.deepEqual(styleSources, page.styles, `${page.file} stylesheet order changed`);
    assert.equal(/type\s*=\s*["']module["']/.test(html), false, `${page.file} uses modules`);

    for (const source of scriptSources) {
      const resolved = path.resolve(baseDir, source);
      assert.equal(
        fs.existsSync(resolved),
        true,
        `missing direct-file script in ${page.file}: ${source}`,
      );
      assert.doesNotThrow(
        () => new vm.Script(fs.readFileSync(resolved, "utf8"), { filename: resolved }),
        `invalid direct-file script syntax in ${page.file}: ${source}`,
      );
    }

    for (const source of styleSources) {
      assert.equal(
        fs.existsSync(path.resolve(baseDir, source)),
        true,
        `missing direct-file stylesheet in ${page.file}: ${source}`,
      );
    }
  }
});

test("the forest shortcut and fallback link both open the isolated trial", () => {
  const html = fs.readFileSync(path.join(root, "forest.html"), "utf8");
  assert.ok(html.includes('content="0;url=./index.html?forest"'));
  assert.ok(html.includes('href="./index.html?forest"'));
});

test("local scene artwork ships with the two direct-file pages", () => {
  for (const asset of ["awakening.png", "mine.png", "forest.png", "wei.svg", "qingxi.png"]) {
    const css = fs.readFileSync(path.join(root, asset === "mine.png" ? "production.css" : asset === "qingxi.png" ? "rain.css" : "styles.css"), "utf8");
    assert.ok(css.includes("./assets/" + asset));
    assert.ok(fs.statSync(path.join(root, "assets", asset)).size > 0);
  }
});

test("kerr debug page exposes local timeline and canvas diagnostics", () => {
  const html = fs.readFileSync(path.join(root, "debug/kerr-opening.html"), "utf8");
  const debugSource = fs.readFileSync(path.join(root, "debug/kerr-opening.js"), "utf8");
  const openingSource = fs.readFileSync(path.join(root, "src/opening-kerr.js"), "utf8");
  const sceneSource = fs.readFileSync(path.join(root, "src/renderer/kerr/kerr-scene.js"), "utf8");

  for (const id of [
    "debugPlayPauseBtn",
    "debugStepBtn",
    "debugTimeRange",
    "debugProgressRange",
    "debugTracerToggle",
    "debugSourceStarsBtn",
    "debugSourceGridBtn",
    "debugPixelCheckBtn",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }

  assert.match(debugSource, /opening\.readDiagnosticPixels\(\)/);
  assert.doesNotMatch(debugSource, /localStorage/);
  assert.match(openingSource, /setDebugPlayback/);
  assert.match(sceneSource, /GPUTextureUsage\.RENDER_ATTACHMENT \| GPUTextureUsage\.COPY_SRC/);
  assert.match(sceneSource, /copyTextureToBuffer/);
});

test("formal Kerr opening opts into a dedicated cinematic canvas row", () => {
  const openingSource = fs.readFileSync(path.join(root, "src/opening-kerr.js"), "utf8");
  const appSource = fs.readFileSync(path.join(root, "src/app.js"), "utf8");
  const sceneSource = fs.readFileSync(path.join(root, "src/renderer/kerr/kerr-scene.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");

  assert.match(appSource, /cinematicLayout: true/);
  assert.match(openingSource, /opening-stage[^>]*>\s*<canvas/);
  assert.match(css, /\[data-layout="cinema"\] \.opening-stage \{[^}]*grid-row: 2/);
  assert.match(css, /\[data-layout="cinema"\] \.opening-control \{[^}]*grid-row: 3/);
  assert.match(sceneSource, /COPY_DST \| GPUTextureUsage\.TEXTURE_BINDING \| GPUTextureUsage\.RENDER_ATTACHMENT/);
});
