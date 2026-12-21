// Deterministic production slice. All jobs, reserve policies and controller outputs
// run on the same 250 ms clock. No browser, storage or wall-clock dependencies.
(function production(global) {
  const { TRACK, STEP_MS, PRODUCTION: P, OPENING_ORIGINS } = global.SilidoxData;
  const { tools, recipes, capacity } = P;
  const machines = ["generator", "logger", "drill", "feeder"];
  const preferences = {
    threshold: [20, 40, 65],
    stock: [12, 36, 96],
    priority: ["mixed", "stone", "ore"],
    reserve: [2, 6, 12],
  };
  const resources = Object.keys(capacity);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const clamp = (number, max) => Number.isFinite(number) ? Math.max(0, Math.min(number, max)) : 0;
  const valid = path => typeof path === "string" && /^[LR]{1,12}$/.test(path);
  const tool = s => tools[s.level];
  const tree = pos => TRACK.trees.includes(pos);
  const fast = (s, id) => s.built.gears && s.fast[id];
  const threshold = s => s.settings.threshold;
  const baseStats = () => ({ wood: 0, burned: 0, stone: 0, ore: 0, iron: 0 });
  const controller = () => ({ mode: "auto", outputs: 0, cost: 0, on: false });

  function createState() {
    return {
      version: 1,
      origin: { id: OPENING_ORIGINS.kerrBlackHole.id, openingViewed: false },
      clock: { elapsedMs: 0, paused: false },
      r: { energy: 12, wood: 0, stone: 0, ore: 0, iron: 0 },
      shutdown: false, restarts: 0, cooldown: 0,
      level: 0, built: {}, settings: { threshold: 40, stock: 36, priority: "mixed", reserve: 6 },
      fast: { logger: false, drill: false },
      controllers: Object.fromEntries(machines.map(id => [id, controller()])),
      sites: Array(TRACK.length).fill(0), position: TRACK.start,
      path: "", seams: [], damage: {}, manual: null, logger: null, drill: null,
      heat: 0, autoHeat: false, queue: 0, stats: baseStats(), auto: baseStats(),
      last: "", serial: 0, independent: 0, best: 0,
    };
  }

  // Each fork offers a predictable trade: rock or a harder iron-bearing vein.
  // Richer deposits pay out more per swing and remain available after tunnelling.
  function vein(path) {
    const depth = path.length;
    let seed = 11;
    for (const c of path.slice(0, -1)) seed = (seed * 31 + (c === "L" ? 7 : 14)) % 991;
    const rich = path.endsWith(seed % 2 ? "R" : "L");
    const ore = depth >= 3 && rich;
    const strength = [0, 10, 12, 17, 21, 25, 31, 36, 42, 47, 56, 64, 72][depth];
    const amount = [0, 4, 5, 7, 9, 11, 14, 17, 20, 24, 30, 36, 44][depth];
    const iron = [0, 0, 0, 3, 4, 5, 7, 8, 10, 12, 15, 19, 23][depth];
    const heavy = ore || (rich && depth < 3);
    return {
      path, depth, kind: ore ? "ore" : "stone",
      name: ore ? "铁矿脉" : heavy ? "厚石层" : "石层",
      hp: strength + (heavy ? 4 : 0),
      stone: ore ? Math.ceil(amount / 5) : amount + (heavy ? 2 : 0),
      ore: ore ? iron : 0,
    };
  }

  function impactTime(s, id) {
    if (id === "drill") return fast(s, id) ? 750 : 1500;
    return tool(s).interval;
  }

  function remaining(s, path, id = "manual") {
    const job = s[id];
    const done = id === "drill" ? (job?.progress || 0) : (s.damage[path] || 0);
    const wait = job?.path === path ? job.ms : 0;
    return Math.max(0, Math.ceil((vein(path).hp - done) / tool(s).power) * impactTime(s, id) - wait);
  }

  function bestVein(s, kind) {
    let best = null;
    for (const path of s.seams) {
      const v = vein(path);
      if (v.kind !== kind) continue;
      const rate = v[kind] / Math.ceil(v.hp / tool(s).power);
      if (!best || rate > best.rate) best = { ...v, rate };
    }
    return best;
  }

  function site(s, pos, auto = false) {
    const standing = tree(pos);
    const available = standing ? tool(s).tree : tool(s).branch;
    const ready = available && !s.sites[pos] && pos !== s.logger?.pos && pos !== s.manual?.pos;
    const duration = standing ? tool(s).chop : 1500;
    const ms = auto ? (standing ? 24000 : 14000) / (fast(s, "logger") ? 2 : 1)
      : duration + Math.abs(pos - s.position) * 250;
    return { pos, standing, amount: available, ms, ready: !!ready && s.r.wood < capacity.wood };
  }

  function nextSite(s, auto = false) {
    const choices = TRACK.branches.concat(TRACK.trees).map(pos => site(s, pos, auto))
      .filter(item => item.ready);
    return choices.sort((a, b) => auto
      ? b.amount / b.ms - a.amount / a.ms || b.amount - a.amount
      : a.ms - b.ms || b.amount - a.amount)[0];
  }

  function canBuild(s, id) {
    if (!own(recipes, id) || s.built[id]) return false;
    switch (id) {
      case "pick": return true;
      case "stone": case "generator": return s.level >= 1;
      case "logger": case "kiln": return s.level >= 2;
      case "iron": return !!s.built.kiln;
      case "drill": case "feeder": return s.level >= 3;
      case "steel": return s.level >= 3 && !!s.built.drill;
      case "blast": return !!s.built.feeder;
      case "gears": return s.level === 4 && !!s.built.logger;
      default: return false;
    }
  }

  function affordable(s, cost) {
    return Object.entries(cost).every(([key, n]) => s.r[key] >= n);
  }

  function spend(s, cost) {
    for (const [key, n] of Object.entries(cost)) s.r[key] -= n;
  }

  function note(s, message) {
    s.last = message;
    s.serial++;
  }

  function give(s, key, amount, auto) {
    const n = Math.min(capacity[key] - s.r[key], amount);
    s.r[key] += n;
    s.stats[key] += n;
    if (auto) s.auto[key] += n;
    return n;
  }

  function build(s, id) {
    if (!canBuild(s, id) || !affordable(s, recipes[id].cost)) return false;
    const spec = recipes[id];
    spend(s, spec.cost);
    s.built[id] = true;
    if (spec.level) s.level = spec.level;
    if (id === "blast" && s.heat) s.heat = Math.ceil(s.heat / 2 / STEP_MS) * STEP_MS;
    if (id === "gears") s.fast.drill = s.fast.logger = true;
    note(s, spec.name + "已装配　" + spec.effect);
    return true;
  }

  function burn(s, auto = false) {
    const energy = auto ? P.generator : P.burn;
    if (s.r.wood < 1 || s.r.energy > capacity.energy - energy) return false;
    s.r.wood--;
    s.r.energy += energy;
    s.stats.burned++;
    if (auto) {
      s.auto.burned++;
      s.controllers.generator.outputs++;
    }
    note(s, (auto ? "气化炉" : "手动燃烧") + "　木材 −1　电量 +" + energy);
    return true;
  }

  function startHarvest(s, pos, auto) {
    if (!Number.isInteger(pos) || pos < 0 || pos >= TRACK.length) return false;
    const item = site(s, pos, auto);
    if (!item.ready) return false;
    s[auto ? "logger" : "manual"] = { pos, ms: 0, duration: item.ms };
    if (!auto) s.position = pos;
    return true;
  }

  function harvest(s, job, auto) {
    if (s.r.wood >= capacity.wood) {
      if (!auto) s.manual = null;
      return;
    }
    job.ms += STEP_MS;
    if (job.ms < job.duration) return;
    const item = site(s, job.pos, auto);
    const n = give(s, "wood", item.amount, auto);
    s.sites[job.pos] = item.standing ? 105000 : 65000;
    s[auto ? "logger" : "manual"] = null;
    if (auto) s.controllers.logger.outputs++;
    note(s, (auto ? "采伐机" : item.standing ? "伐木" : "拾枝") + "　木材 +" + n);
  }

  function mine(s, job, auto, extra = false) {
    const v = vein(job.path);
    // A new branch may still lead to deeper deposits when its product is full.
    if (!room(s, v) && (auto || s.seams.includes(job.path))) {
      if (!auto) s.manual = null;
      return;
    }
    if (!extra) {
      const interval = impactTime(s, auto ? "drill" : "manual");
      job.ms += STEP_MS;
      if (job.ms < interval) return;
      job.ms %= interval;
    }
    const damage = (auto ? job.progress : s.damage[v.path] || 0) + tool(s).power;
    if (damage < v.hp) {
      if (auto) job.progress = damage;
      else s.damage[v.path] = damage;
      return;
    }
    const stone = give(s, "stone", v.stone, auto);
    const ore = give(s, "ore", v.ore, auto);
    if (auto) {
      s.controllers.drill.outputs++;
      s.drill = null;
    } else {
      delete s.damage[v.path];
      if (!s.seams.includes(v.path)) s.seams.push(v.path);
      s.path = v.path;
      s.manual = null;
    }
    note(s, (auto ? "采掘机" : "采出") + (stone ? "　石材 +" + stone : "") + (ore ? "　铁矿 +" + ore : ""));
  }

  function room(s, v) {
    return s.r[v.kind] < capacity[v.kind];
  }

  function startMine(s, path) {
    if (!valid(path) || path.length > tool(s).depth) return false;
    const known = s.seams.includes(path);
    if (!known && path.slice(0, -1) !== s.path) return false;
    if (known && !room(s, vein(path))) return false;
    s.manual = { path, ms: 0 };
    return true;
  }

  function canSmelt(s, auto = false) {
    return s.built.kiln && !s.heat && s.r.iron < capacity.iron &&
      affordable(s, P.furnace.cost) && (!auto || s.r.wood > s.settings.reserve && s.r.energy >= 25);
  }

  function smelt(s, auto) {
    if (!canSmelt(s, auto) || s.r.energy <= P.furnace.cost.energy) return false;
    spend(s, P.furnace.cost);
    s.heat = s.built.blast ? P.furnace.duration / 2 : P.furnace.duration;
    s.autoHeat = auto;
    return true;
  }

  function command(s, action, value) {
    if (action === "completeOpening") {
      if (s.origin.openingViewed) return false;
      s.origin.openingViewed = true;
      return true;
    }
    if (!s.origin.openingViewed) return false;
    if (action === "pause" && !s.shutdown) {
      s.clock.paused = !s.clock.paused;
      return true;
    }
    if (s.clock.paused) return false;
    if (s.shutdown) {
      if (action !== "restart") return false;
      s.r.energy = 10;
      s.shutdown = false;
      s.restarts++;
      note(s, "应急电容已放电　电量 +10");
      return true;
    }
    if (action === "build") return build(s, value);
    if (action === "setting") {
      if (!value || !own(preferences, value.key) || !preferences[value.key].includes(value.option)) return false;
      s.settings[value.key] = value.option;
      return true;
    }
    if (action === "mode") {
      if (!value || !machines.includes(value.id) || !s.built[value.id] ||
          !["off", "auto", "ladder"].includes(value.mode)) return false;
      if (value.mode === "off" && value.id === "logger") s.logger = null;
      s.controllers[value.id].mode = value.mode;
      s.controllers[value.id].on = false;
      s.controllers[value.id].cost = 0;
      return true;
    }
    if (action === "speed" && s.built.gears && own(s.fast, value)) {
      s.fast[value] = !s.fast[value];
      return true;
    }
    if (action === "navigate") {
      if (s.manual?.path || (value !== "" && !s.seams.includes(value))) return false;
      s.path = value;
      return true;
    }
    if (action === "cancel" && s.manual) {
      s.manual = null;
      return true;
    }
    if (action === "strike") {
      if (!s.manual?.path || s.r.energy <= 3 || s.cooldown) return false;
      s.r.energy -= 3;
      s.cooldown = 750;
      mine(s, s.manual, false, true);
      return true;
    }
    if (action === "burn") {
      if (!burn(s)) return false;
    } else if (action === "smelt") {
      if (!smelt(s, false)) return false;
    } else if (action === "queue") {
      if (!s.built.kiln || ![0, 1, 5].includes(value)) return false;
      if (value && (s.queue >= 10 || s.r.ore < 3)) return false;
      s.queue = value ? Math.min(10, s.queue + value) : 0;
    } else if (action === "wood" && !s.manual) {
      if (!startHarvest(s, value, false)) return false;
    } else if (action === "mine" && !s.manual) {
      if (!startMine(s, value)) return false;
    } else return false;
    s.independent = 0;
    return true;
  }

  // The controller asks for work. The machine retains responsibility for fuel,
  // the physical cycle time and the safety cut-out, including in program mode.
  function signals(s, id) {
    const common = { 0: false, 1: true, I1: s.r.energy >= 25, I2: s.r.wood > s.settings.reserve };
    const requests = {
      generator: s.r.energy <= threshold(s),
      logger: s.r.wood < s.settings.stock,
      drill: s.r.energy >= 15,
      feeder: s.r.ore >= P.furnace.cost.ore,
    };
    return { ...common, I0: requests[id] };
  }

  function scan(s, evaluate) {
    for (const id of machines) {
      if (!s.built[id]) continue;
      const ctrl = s.controllers[id];
      if (ctrl.mode === "ladder") {
        if (s.clock.elapsedMs % 1000 !== 0) continue;
        const result = evaluate?.(id, signals(s, id));
        ctrl.on = !!result?.ok && !!result.outputs?.includes("Q0");
        ctrl.cost = clamp(result?.scanCost, 1000);
      } else {
        ctrl.on = ctrl.mode === "auto" && signals(s, id).I0;
      }
    }
  }

  function fitsBatch(s, v) {
    return capacity[v.kind] - s.r[v.kind] >= v[v.kind];
  }

  function drillTarget(s) {
    const choice = s.settings.priority;
    const mixed = choice === "mixed";
    const first = mixed ? (s.controllers.drill.outputs % 3 === 0 ? "stone" : "ore") : choice;
    for (const kind of mixed ? [first, first === "ore" ? "stone" : "ore"] : [first]) {
      const v = bestVein(s, kind);
      if (v && fitsBatch(s, v)) return v;
    }
    return null;
  }

  function running(s, id) {
    const ctrl = s.controllers[id];
    if (!s.built[id] || ctrl.mode === "off" || (ctrl.mode === "ladder" && !ctrl.on)) return false;
    if (id === "drill") return s.r.energy >= 15 && !!s.drill && fitsBatch(s, vein(s.drill.path));
    return id === "logger" && !!s.logger && s.r.wood < capacity.wood;
  }

  function load(s) {
    let watts = P.idleWatts;
    if (s.manual) watts += s.manual.path ? 1.75 : 0.5;
    if (running(s, "logger")) watts += fast(s, "logger") ? 0.75 : 0.375;
    if (running(s, "drill")) watts += fast(s, "drill") ? 2.5 : 1.25;
    for (const id of machines) watts += s.controllers[id].cost * 0.002;
    return watts;
  }

  function tick(s, evaluate) {
    s.clock.elapsedMs += STEP_MS;
    s.cooldown = Math.max(0, s.cooldown - STEP_MS);
    s.sites.forEach((ms, i) => { if (ms) s.sites[i] = Math.max(0, ms - STEP_MS); });
    scan(s, evaluate);
    const c = s.controllers;
    if (c.generator.on) burn(s, true);
    if (c.logger.on && !s.logger) startHarvest(s, nextSite(s, true)?.pos, true);
    // Let the furnace or the player empty a full bin. A cancelled priority
    // may switch seams instead of waiting for space in the previous bin.
    if (s.drill && !fitsBatch(s, vein(s.drill.path)) && drillTarget(s)) s.drill = null;
    if (c.drill.on && !s.drill && s.r.energy >= 15) {
      const v = drillTarget(s);
      if (v) s.drill = { path: v.path, ms: 0, progress: 0 };
    }
    if (!s.heat && s.queue > 0 && canSmelt(s, true)) {
      if (smelt(s, false)) s.queue--;
    } else if (!s.heat && c.feeder.on) smelt(s, true);

    s.r.energy = Math.max(0, s.r.energy - load(s) * STEP_MS / 1000);
    if (s.r.energy === 0) {
      s.shutdown = true;
      s.independent = 0;
      note(s, "电量耗尽　作业进度已保留");
      return;
    }

    if (s.manual?.path) mine(s, s.manual, false);
    else if (s.manual) harvest(s, s.manual, false);
    if (running(s, "logger")) harvest(s, s.logger, true);
    if (running(s, "drill")) mine(s, s.drill, true);
    if (s.heat) {
      s.heat -= STEP_MS;
      if (!s.heat) {
        give(s, "iron", 1, s.autoHeat);
        if (s.autoHeat) c.feeder.outputs++;
        note(s, (s.autoHeat ? "自动出炉" : "炼铁炉") + "　铁锭 +1");
        s.autoHeat = false;
      }
    }
    if (machines.every(id => s.built[id] && c[id].mode !== "off" && c[id].outputs) &&
        !s.manual && !s.queue && (!s.heat || s.autoHeat)) {
      s.independent += STEP_MS;
      s.best = Math.max(s.best, s.independent);
    } else s.independent = 0;
  }

  function advance(s, ms = STEP_MS, evaluate) {
    if (!s.origin.openingViewed || s.clock.paused || !Number.isFinite(ms)) return;
    for (let i = STEP_MS; i <= ms && !s.shutdown; i += STEP_MS) tick(s, evaluate);
  }

  function objective(s) {
    if (s.shutdown) return "停机保护。用应急电容恢复供电，所有进度都在。";
    if (!s.stats.wood) return "电量告急。先捡脚边的树枝，再烧掉 1 木发电。";
    if (!s.stats.burned) return "烧掉 1 木换 20 电，剩下的木材用来做木镐。";
    if (s.r.energy < 16 && (!s.built.generator || !s.r.wood || s.controllers.generator.mode !== "auto"))
      return s.r.wood ? "电量告急，先烧木发电。" : "缺少燃料，尽快采木。";
    if (s.level && !s.r.wood && s.r.energy < 35 && !s.built.logger) return "燃料用完了。切回林地拾枝，挖矿进度会保留。";
    if (!s.level) return "攒够 6 木做木镐。留些木材给自己发电。";
    if (!s.stats.stone) return "用木镐开采石材。选一侧矿壁，机体会连续敲到击穿。";
    if (s.level < 2) return "采够 12 石做石器。已挖开的矿层可以反复采。";
    if (!s.built.generator) return "木气化炉能自己添柴，也比手动燃烧多发 6 电。";
    if (!s.built.logger) return "装配采伐机，去挖矿时也能补充木材。";
    if (!s.built.kiln) return "搭起炼铁炉，往下挖到第 3 层就能找到铁矿。";
    if (!s.stats.ore) return "开采带赤色矿纹的支路。每个岔口都有一侧富含铁矿。";
    if (s.level < 3) return "采铁矿，炼出 12 铁锭。换上铁器能更快开采深层矿脉。";
    if (!s.built.drill) return "采掘机会反复开采已探明的高效矿脉。继续往深处挖能提高它的产量。";
    if (!s.built.feeder) return "装上自动上料器，让采出的铁矿直接进炉。";
    if (s.level < 4) return "让两条线自己运转。用产出的铁锭淬钢，提高破岩效率。";
    if (!s.built.blast) return "铁矿积压时，鼓风改造能让炼铁炉的吞吐量翻倍。";
    if (!s.built.gears) return "继续深挖或复采，装上双速传动组，加快两条生产线。";
    return "工具已升至淬钢。可调整机器速度、木材留量和矿种，观察产出。";
  }

  function normalizeState(raw) {
    const s = createState();
    if (raw?.version !== 1 || !raw.r || !raw.clock) return s;
    const count = (n, max = Number.MAX_SAFE_INTEGER) => Math.floor(clamp(n, max));
    const time = (n, max) => Math.floor(count(n, max) / STEP_MS) * STEP_MS;
    s.origin.openingViewed = !!raw.origin?.openingViewed;
    s.clock.elapsedMs = time(raw.clock.elapsedMs);
    s.clock.paused = !!raw.clock.paused;
    s.level = count(raw.level, tools.length - 1);
    s.restarts = count(raw.restarts);
    s.cooldown = time(raw.cooldown, 750);
    for (const key of resources) {
      const n = clamp(raw.r[key], capacity[key]);
      s.r[key] = key === "energy" ? n : Math.floor(n);
    }
    s.shutdown = !s.r.energy;
    if (s.shutdown) s.clock.paused = false;
    for (const [key, options] of Object.entries(preferences)) {
      if (options.includes(raw.settings?.[key])) s.settings[key] = raw.settings[key];
    }
    for (const [id, spec] of Object.entries(recipes)) {
      if (spec.level ? s.level >= spec.level : raw.built?.[id]) s.built[id] = true;
    }
    for (const id of machines) {
      if (!s.built[id]) continue;
      const ctrl = raw.controllers?.[id];
      if (!ctrl) continue;
      const c = s.controllers[id];
      c.mode = ["ladder", "off", "auto"].includes(ctrl.mode) ? ctrl.mode : "auto";
      c.outputs = count(ctrl.outputs);
      c.on = c.mode !== "off" && !!ctrl.on;
      c.cost = c.mode === "ladder" ? count(ctrl.cost, 1000) : 0;
    }
    if (s.built.gears) for (const id of Object.keys(s.fast)) s.fast[id] = !!raw.fast?.[id];
    for (const key of Object.keys(s.stats)) {
      s.stats[key] = count(raw.stats?.[key]);
      s.auto[key] = count(raw.auto?.[key], s.stats[key]);
    }
    s.sites = s.sites.map((_, i) => time(raw.sites?.[i], 105000));
    s.position = count(raw.position, TRACK.length - 1);
    const known = new Set();
    if (Array.isArray(raw.seams)) {
      for (const path of raw.seams) {
        if (valid(path) && path.length <= tool(s).depth && (!path.slice(0,-1) || known.has(path.slice(0,-1)))) known.add(path);
      }
    }
    s.seams = [...known];
    if (known.has(raw.path)) s.path = raw.path;
    const reachable = p => valid(p) && p.length <= tool(s).depth && (p.length === 1 || known.has(p.slice(0,-1)));
    for (const [path, damage] of Object.entries(raw.damage || {})) {
      if (reachable(path)) s.damage[path] = count(damage, vein(path).hp - 1);
    }
    for (const id of ["manual", "logger", "drill"]) {
      const job = raw[id];
      if (!job || (id !== "manual" && !s.built[id])) continue;
      if (id !== "logger" && reachable(job.path) && (id === "manual" || known.has(job.path))) {
        s[id] = { path: job.path, ms: time(job.ms, 1500) };
        if (id === "drill") s.drill.progress = count(job.progress, vein(job.path).hp - 1);
      } else if (id !== "drill" && Number.isInteger(job.pos) && job.pos >= 0 && job.pos < TRACK.length &&
                 site(s, job.pos).amount && !s.sites[job.pos] && (id === "manual" || job.pos !== s.manual?.pos)) {
        const duration = Math.max(STEP_MS, time(job.duration, 24000));
        s[id] = { pos: job.pos, ms: time(job.ms, duration - STEP_MS), duration };
      }
    }
    if (s.built.kiln) {
      s.queue = count(raw.queue, 10);
      s.heat = time(raw.heat, P.furnace.duration);
      s.autoHeat = !!s.heat && !!raw.autoHeat;
    }
    s.independent = time(raw.independent);
    s.best = time(raw.best);
    s.serial = count(raw.serial);
    s.last = typeof raw.last === "string" ? raw.last.slice(0, 120) : "";
    return s;
  }

  global.SilidoxProduction = Object.freeze({
    createState, normalizeState, advance, command, canBuild, affordable, canSmelt,
    tool, vein, site, nextSite, impactTime, remaining, bestVein, drillTarget,
    objective, signals, running, load, machines, preferences, fitsBatch,
  });
})(globalThis);
