// Deterministic production slice. All jobs, reserve policies and controller outputs
// run on the same 250 ms clock. No browser, storage or wall-clock dependencies.
(function production(global) {
  const { STEP_MS, PRODUCTION: P, OPENING_ORIGINS } = global.SilidoxData;
  const { tools, recipes, capacity, travel } = P;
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
  const valid = path => typeof path === "string" && /^[LR]+$/.test(path);
  const tool = s => tools[s.level];
  const coordinate = pos => Number.isSafeInteger(pos) && pos >= 0;
  const tree = pos => pos < 9 ? [2, 5, 7].includes(pos) : (Math.imul(pos, 2654435761) >>> 0) < 1900000000;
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
      sites: {}, position: 0,
      path: "", seams: [], damage: {}, manual: null, logger: null, drill: null,
      heat: 0, autoHeat: false, queue: 0, stats: baseStats(), auto: baseStats(),
      last: "", serial: 0, independent: 0, best: 0,
    };
  }

  // The shaft, workshop and first patch of fallen branches share coordinate 0.
  // Switching tunnels requires walking back up to their common junction.
  function junction(a, b) {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i;
  }

  function travelTime(s, pos = 0, path = "") {
    const layers = s.path.length + path.length - 2 * junction(s.path, path);
    return Math.abs(pos - s.position) * travel.forestMs + layers * travel.tunnelMs;
  }

  function dispatch(s, job, pos = 0, path = "") {
    const total = travelTime(s, pos, path);
    if (total) job.route = { pos, path, total, step: 0 };
    else if (!job.path && job.pos == null) return false;
    s.manual = job;
    return true;
  }

  function walk(s, job) {
    const r = job.route;
    const surface = s.position > 0 || (!s.path && r.pos > 0);
    r.step += STEP_MS;
    if (r.step < (surface ? travel.forestMs : travel.tunnelMs)) return;
    r.step = 0;
    if (surface) s.position += Math.sign(r.pos - s.position);
    else if (r.path.startsWith(s.path)) s.path = r.path.slice(0, s.path.length + 1);
    else s.path = s.path.slice(0, -1);
    if (s.position !== r.pos || s.path !== r.path) return;
    delete job.route;
    if (job.path || job.pos != null) return;
    s.manual = null;
    if (job.build) {
      if (!build(s, job.build)) note(s, "已回营，材料不足，暂未装配");
    } else note(s, s.path ? "抵达地下 " + s.path.length + " 层" :
      s.position ? "抵达林地 " + s.position + " 格" : "已回到营地");
  }

  // Each fork offers a predictable trade: rock or a harder iron-bearing vein.
  // Richer deposits pay out more per swing and remain available after tunnelling.
  function vein(path) {
    const depth = path.length;
    let seed = 11;
    for (const c of path.slice(0, -1)) seed = (seed * 31 + (c === "L" ? 7 : 14)) % 991;
    const rich = path.endsWith(seed % 2 ? "R" : "L");
    const ore = depth >= 3 && rich;
    // Keep the opening deposits. Beyond them, yield grows more slowly than hardness.
    const extra = Math.max(0, depth - 12);
    const grade = Math.log2(1 + extra / 8);
    const strength = [0, 10, 12, 17, 21, 25, 31, 36, 42, 47, 56, 64, 72][depth] ?? 72 + 6 * extra;
    const amount = [0, 4, 5, 7, 9, 11, 14, 17, 20, 24, 30, 36, 44][depth] ?? Math.min(capacity.stone, 44 + Math.floor(28 * grade));
    const iron = [0, 0, 0, 3, 4, 5, 7, 8, 10, 12, 15, 19, 23][depth] ?? Math.min(capacity.ore, 23 + Math.floor(15 * grade));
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

  function remaining(s, path, id = "manual", deposit = vein(path)) {
    const job = s[id];
    const done = id === "drill" ? (job?.progress || 0) : (s.damage[path] || 0);
    const wait = job?.path === path ? job.ms : 0;
    return Math.max(0, Math.ceil((deposit.hp - done) / tool(s).power) * impactTime(s, id) - wait);
  }

  // Seams only grow. Reuse the index for saves and for selecting a deposit,
  // without hashing every path and all its ancestors on every simulation tick.
  const tunnelTables = new WeakMap();
  function tunnelTable(s) {
    let table = tunnelTables.get(s.seams);
    if (!table) {
      table = { ids: new Map([["", 0]]), rows: [{ common: 0 }], links: [] };
      tunnelTables.set(s.seams, table);
    }
    while (table.links.length < s.seams.length) {
      const path = s.seams[table.links.length];
      const parent = table.ids.get(path.slice(0, -1));
      table.ids.set(path, table.rows.length);
      table.rows.push({ parent, v: vein(path), common: 0 });
      table.links.push(2 * parent + Number(path.endsWith("R")));
    }
    return table;
  }

  function bestVein(s, kind, auto = false) {
    let best = null;
    const { rows } = tunnelTable(s);
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i], { v } = row;
      // Parent precedes child. Extend the shared route by at most one edge.
      if (!auto) {
        const common = rows[row.parent].common;
        row.common = common === v.depth - 1 && s.path[common] === v.path[common] ? v.depth : common;
      }
      if (v.kind !== kind || (auto && !fitsBatch(s, v))) continue;
      const trip = auto ? 2 * v.depth * travel.tunnelMs :
        s.position * travel.forestMs + (s.path.length + v.depth - 2 * row.common) * travel.tunnelMs;
      const work = auto ? Math.ceil(v.hp / tool(s).power) * impactTime(s, "drill") :
        remaining(s, v.path, "manual", v);
      const rate = v[kind] / (work + trip);
      if (!best || rate > best.rate) best = { ...v, rate, trip, ms: work + trip };
    }
    return best;
  }

  function site(s, pos, auto = false) {
    const standing = tree(pos);
    const available = standing ? tool(s).tree : tool(s).branch;
    const ready = available && !s.sites[pos] && pos !== s.logger?.pos && pos !== s.manual?.pos;
    const bonus = Math.floor(Math.log2(1 + pos / 9));
    const amount = available ? Math.min(capacity.wood, available + bonus * (standing ? 3 : 1)) : 0;
    const duration = auto ? (standing ? 24000 : 14000) / (fast(s, "logger") ? 2 : 1)
      : standing ? tool(s).chop : 1500;
    const trip = auto ? 2 * pos * travel.forestMs : travelTime(s, pos);
    return { pos, standing, amount, duration, trip, ms: duration + trip, ready: !!ready && s.r.wood < capacity.wood };
  }

  function nextSite(s, auto = false) {
    if (s.r.wood >= capacity.wood) return;
    const center = auto ? 0 : s.position;
    let best;
    // Search outwards until even the fastest possible next site cannot win.
    for (let d = 0; ; d++) {
      for (const pos of d && d <= center ? [center - d, center + d] : [center + d]) {
        const item = site(s, pos, auto);
        if (!item.ready) continue;
        if (!best || (auto ? item.amount / item.ms > best.amount / best.ms :
          item.ms < best.ms || (item.ms === best.ms && item.amount > best.amount))) best = item;
      }
      const next = (d + 1) * travel.forestMs;
      if (best && (auto ? capacity.wood / (2 * next + (fast(s, "logger") ? 7000 : 14000)) <= best.amount / best.ms
        : s.path.length * travel.tunnelMs + next + 1500 > best.ms)) return best;
    }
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
    if (!coordinate(pos)) return false;
    const item = site(s, pos, auto);
    if (!item.ready) return false;
    const job = { pos, ms: 0, duration: item.duration };
    if (!auto) return dispatch(s, job, pos);
    s.logger = { ...job, outbound: item.trip / 2 };
    return true;
  }

  function harvest(s, job, auto) {
    if (s.r.wood >= capacity.wood) {
      if (!auto) s.manual = null;
      return;
    }
    if (job.ms < job.duration) {
      job.ms += STEP_MS;
      if (job.ms < job.duration) return;
      if (auto && job.pos) {
        job.inbound = job.pos * travel.forestMs;
        return;
      }
    }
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
    if (!extra && job.progress !== v.hp) {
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
    if (auto && job.progress !== v.hp) {
      job.progress = v.hp;
      job.inbound = v.depth * travel.tunnelMs;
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
    note(s, !stone && !ore ? "已打通第 " + v.depth + " 层　库存已满" :
      (auto ? "采掘机" : "采出") + (stone ? "　石材 +" + stone : "") + (ore ? "　铁矿 +" + ore : ""));
  }

  function room(s, v) {
    return s.r[v.kind] < capacity[v.kind];
  }

  function startMine(s, path) {
    if (!s.level || !valid(path)) return false;
    const known = s.seams.includes(path);
    if (!known && path.slice(0, -1) !== s.path) return false;
    if (known && !room(s, vein(path))) return false;
    return dispatch(s, { path, ms: 0 }, 0, known ? path : s.path);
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
    if (action === "build") {
      if (s.manual || !canBuild(s, value) || !affordable(s, recipes[value].cost)) return false;
      return travelTime(s) ? dispatch(s, { build: value }) : build(s, value);
    }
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
    if (action === "move") return !s.manual && coordinate(value) && dispatch(s, {}, value);
    if (action === "navigate") {
      if (s.manual || (value !== "" && !s.seams.includes(value))) return false;
      return dispatch(s, {}, 0, value);
    }
    if (action === "cancel" && s.manual) {
      s.manual = null;
      return true;
    }
    if (action === "strike") {
      if (!s.manual?.path || s.manual.route || s.r.energy <= 3 || s.cooldown) return false;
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
      const v = bestVein(s, kind, true);
      if (v) return v;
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
    if (s.manual?.route) watts = travel.watts;
    else if (s.manual) watts = s.manual.path ? P.miningWatts : P.harvestWatts;
    if (running(s, "logger")) watts += fast(s, "logger") ? 0.75 : 0.375;
    if (running(s, "drill")) watts += fast(s, "drill") ? 2.5 : 1.25;
    for (const id of machines) watts += s.controllers[id].cost * 0.002;
    return watts;
  }

  function runMachine(s, id) {
    if (!running(s, id)) return;
    const job = s[id];
    if (job.outbound) {
      job.outbound -= STEP_MS;
      return;
    }
    if (job.inbound) {
      job.inbound -= STEP_MS;
      if (job.inbound) return;
    }
    if (id === "logger") harvest(s, job, true);
    else mine(s, job, true);
  }

  function tick(s, evaluate) {
    s.clock.elapsedMs += STEP_MS;
    s.cooldown = Math.max(0, s.cooldown - STEP_MS);
    for (const pos in s.sites) {
      s.sites[pos] -= STEP_MS;
      if (!s.sites[pos]) delete s.sites[pos];
    }
    scan(s, evaluate);
    const c = s.controllers;
    if (c.generator.on) burn(s, true);
    if (c.logger.on && !s.logger) startHarvest(s, nextSite(s, true)?.pos, true);
    // Let the furnace or the player empty a full bin. A cancelled priority
    // may switch seams instead of waiting for space in the previous bin.
    if (s.drill && !fitsBatch(s, vein(s.drill.path)) && drillTarget(s)) s.drill = null;
    if (c.drill.on && !s.drill && s.r.energy >= 15) {
      const v = drillTarget(s);
      if (v) s.drill = { path: v.path, ms: 0, progress: 0, outbound: v.trip / 2 };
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

    if (s.manual?.route) walk(s, s.manual);
    else if (s.manual?.path) mine(s, s.manual, false);
    else if (s.manual) harvest(s, s.manual, false);
    runMachine(s, "logger");
    runMachine(s, "drill");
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
    if (!s.stats.wood) return "电量告急。先拾取树枝，再烧掉 1 木发电。";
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
    if (!s.built.drill) return "采掘机会把往返时间算进产量，自动挑选高效矿脉。";
    if (!s.built.feeder) return "装上自动上料器，让采出的铁矿直接进炉。";
    if (s.level < 4) return "让两条线自己运转。用产出的铁锭淬钢，提高破岩效率。";
    if (!s.built.blast) return "铁矿积压时，鼓风改造能让炼铁炉的吞吐量翻倍。";
    if (!s.built.gears) return "继续深挖或复采，装上双速传动组，加快两条生产线。";
    return "工具已升至淬钢。可调整机器速度、木材留量和矿种，观察产出。";
  }

  // Persist one parent index and one direction per tunnel, so a long shaft
  // does not write every prefix of its path to localStorage.
  function packState(s) {
    return { ...s, seams: undefined, tunnels: tunnelTable(s).links.slice() };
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
    // Earlier saves used a nine-entry array and two independent locations.
    for (const [key, ms] of Object.entries(raw.sites || {})) {
      const left = time(ms, 105000);
      if (left && coordinate(Number(key))) s.sites[Number(key)] = left;
    }
    s.position = coordinate(raw.position) ? raw.position : 0;
    const known = new Set();
    const reachable = p => s.level && valid(p) && (p.length === 1 || known.has(p.slice(0, -1)));
    if (Array.isArray(raw.seams)) {
      for (const path of raw.seams) if (reachable(path)) known.add(path);
    } else if (s.level && Array.isArray(raw.tunnels)) {
      for (const link of raw.tunnels) {
        const parent = Math.floor(link / 2);
        if (!coordinate(link) || parent > s.seams.length) break;
        const path = (parent ? s.seams[parent - 1] : "") + (link % 2 ? "R" : "L");
        if (known.has(path)) break;
        s.seams.push(path);
        known.add(path);
      }
    }
    s.seams = [...known];
    if (known.has(raw.path) && !(Array.isArray(raw.sites) && coordinate(raw.manual?.pos))) {
      s.path = raw.path;
      s.position = 0;
    }
    for (const [path, damage] of Object.entries(raw.damage || {})) {
      if (reachable(path)) s.damage[path] = count(damage, vein(path).hp - 1);
    }
    for (const id of ["manual", "logger", "drill"]) {
      const job = raw[id];
      if (!job || (id !== "manual" && !s.built[id])) continue;
      const r = job.route;
      const auto = id !== "manual";
      let pos = 0, path = "", work;
      if (id !== "logger" && reachable(job.path) && (!auto || known.has(job.path))) {
        path = known.has(job.path) ? job.path : job.path.slice(0, -1);
        work = { path: job.path, ms: time(job.ms, 1500) };
        if (auto) work.progress = count(job.progress, vein(path).hp);
      } else if (id !== "drill" && coordinate(job.pos) && site(s, job.pos).amount &&
          !s.sites[job.pos] && (!auto || job.pos !== s.manual?.pos)) {
        pos = job.pos;
        const duration = Math.max(STEP_MS, time(job.duration, 24000));
        work = { pos, ms: time(job.ms, auto ? duration : duration - STEP_MS), duration };
      } else if (!auto && r && canBuild(s, job.build)) {
        work = { build: job.build };
      } else if (!auto && r && coordinate(r.pos) && (r.path === "" || (!r.pos && known.has(r.path)))) {
        pos = r.pos;
        path = r.path;
        work = {};
      } else continue;

      if (auto) {
        const leg = pos * travel.forestMs + path.length * travel.tunnelMs;
        work.outbound = time(job.outbound, leg);
        const returning = path ? work.progress === vein(path).hp : work.ms === work.duration;
        if (returning) work.inbound = time(job.inbound, leg) || leg;
        s[id] = work;
      } else if (dispatch(s, work, pos, path) && work.route && r) {
        const surface = s.position || (!s.path && pos);
        work.route.step = time(r.step, (surface ? travel.forestMs : travel.tunnelMs) - STEP_MS);
        work.route.total = Math.max(work.route.total, time(r.total));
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
    createState, packState, normalizeState, advance, command, canBuild, affordable, canSmelt,
    tool, vein, travelTime, site, nextSite, impactTime, remaining, bestVein, drillTarget,
    objective, signals, running, load, machines, preferences, fitsBatch,
  });
})(globalThis);
