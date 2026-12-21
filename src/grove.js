// 听山. One beat per second, eight beats per loop. Bit i represents one tree.
// The editor and the machine share the same propagation and impact functions.
(function defineGrove(global) {
  const { TRACK, RESOURCE_LIMITS, FOREST_RULES } = global.SilidoxData;
  const sites = TRACK.trees;
  const names = ["西杉", "中榆", "东松"];
  const chords = ["", "西杉", "中榆", "杉榆", "东松", "杉松", "榆松", "三树"];
  const projects = {
    drum: { name: "步进鼓", costs: [[5, 4, 0], [60, 4, 0], [360, 6, 2], [1800, 8, 4]] },
    coil: { name: "感应线圈", costs: [[24, 3, 0], [144, 6, 0], [680, 8, 3], [2600, 12, 6], [8400, 18, 10]] },
    fins: { name: "散热翼", costs: [[48, 4, 0], [240, 6, 2], [960, 8, 4], [3800, 12, 6]] },
    winch: { name: "牵引索", costs: [[36, 4, 0]] },
    fire: { name: "燃木增幅", costs: [[180, 4, 2]] },
    gear: { name: "工坊传动", costs: [[90, 4, 1]] },
    relay: { name: "反馈继电器", costs: [[110, 3, 1]] },
  };
  const challenges = [
    { name: "长明", beats: 32, target: 96, reward: "回充", text: "锁定自动鼓谱，连续 32 拍取功 96，全程不停机、不跳闸。", prize: "电量低于 30 时，每拍可用 2 功补 1 电。" },
    { name: "裂石", beats: 32, target: 384, reward: "冲击钻", text: "32 拍内，单次收振达到 384 功。可以手动补敲。", prize: "每次手动掘进可用 12 功多打两击，只耗一击电量。" },
    { name: "叩天门", beats: 48, target: 12288, reward: "回声壁", text: "48 拍内向山外发出 12,288 功。已存的功不计入。", prize: "四拍后，山壁会再送回一次同样的振动。可随时关闭。" },
  ];
  const switches = ["winch", "fire", "gear", "charge", "drill", "mirror"];
  const empty = () => Array(8).fill(0);
  const count = m => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);
  const canMove = g => [3, 5, 6, 7].some(mask => g.seen & (1 << mask));
  const pins = score => score.reduce((sum, m) => sum + count(m), 0);
  const capacity = g => g.level.drum * 3;
  const cooling = g => 3 + g.level.fins * 2;
  const delay = (g, i) => Math.abs(g.receiver - sites[i]);
  const enabled = (g, id) => !!(g.level[id] || g.won[switches.indexOf(id) - 3]);
  const max = 999999999;
  const int = (v, cap = max) => Number.isInteger(v) && v >= 0 ? Math.min(v, cap) : 0;
  const grid = a => empty().map((_, i) => int(a?.[i], 7));
  const choice = (v, options, fallback) => options.includes(v) ? v : fallback;

  function create() {
    return {
      active: false, beat: 0, ms: 0, receiver: 8, queued: 0, flight: empty(), reflection: empty(),
      score: empty(), history: empty(), lastHits: empty(), lastPower: empty(), saved: null, imprint: null,
      level: Object.fromEntries(Object.keys(projects).map(key => [key, 0])),
      on: Object.fromEntries(switches.map(key => [key, false])),
      running: false, heat: 0, trip: 0, bank: 0, total: 0, peak: 0, seen: 0, trips: 0,
      hotAt: 0, lowAt: 0, auto: 0, test: null, best: [0, 0, 0], won: [false, false, false],
      note: "折枝声在地下多走了几步。", event: 0, finds: [],
    };
  }

  function normalize(raw) {
    const g = create();
    // The listening site is chosen before the first branch wakes the grove.
    g.receiver = choice(raw?.receiver, [4, 6, 8], 8);
    if (raw?.active !== true) return g;
    g.active = true;
    for (const id of Object.keys(projects)) g.level[id] = int(raw.level?.[id], projects[id].costs.length);
    for (const id of ["beat", "peak", "total", "bank", "trips", "event", "auto"]) g[id] = int(raw[id]);
    g.bank = Math.min(g.bank, g.total);
    g.ms = int(raw.ms, 999);
    g.seen = int(raw.seen, 255);
    if (canMove(g)) g.receiver = int(raw.receiver, 8);
    g.heat = int(raw.heat, 100);
    g.trip = int(raw.trip, 8);
    g.queued = int(raw.queued, 7);
    if (raw.imprint && [3, 5, 6, 7].includes(raw.imprint.mask)) {
      g.imprint = { mask: raw.imprint.mask, work: int(raw.imprint.work) };
    }
    for (const k of ["flight", "history", "lastHits", "reflection"]) g[k] = grid(raw[k]);
    g.lastPower = empty().map((_, i) => int(raw.lastPower?.[i]));
    for (const k of ["score", "saved"]) {
      const notes = grid(raw[k]);
      if (Array.isArray(raw[k]) && pins(notes) <= capacity(g)) g[k] = notes;
    }
    g.running = !!g.level.drum && raw.running === true;
    if (g.level.relay) {
      g.hotAt = choice(raw.hotAt, [60, 70, 80, 90], 0);
      g.lowAt = choice(raw.lowAt, [5, 10, 20], 0);
    }
    challenges.forEach((c, i) => {
      g.best[i] = int(raw.best?.[i]);
      g.won[i] = g.best[i] >= c.target;
    });
    for (const id of switches) g.on[id] = enabled(g, id) && raw.on?.[id] === true;
    if (!g.on.mirror) g.reflection = empty();
    const t = raw.test;
    if (t && [0, 1, 2].includes(t.id) && (t.id !== 0 || g.running)) {
      g.test = { id: t.id, beats: int(t.beats, challenges[t.id].beats - 1), value: int(t.value) };
    }
    if (typeof raw.note === "string") g.note = raw.note.slice(0, 128);
    if (Array.isArray(raw.finds)) g.finds = raw.finds.filter(v => typeof v === "string").slice(-9).map(v => v.slice(0, 92));
    return g;
  }

  function say(g, text, keep = false) {
    g.event++;
    g.note = text;
    if (keep) {
      g.finds.unshift(text);
      g.finds.length = Math.min(9, g.finds.length);
    }
  }

  // A pickup transmits a free mechanical shock. Only intentional taps cost power.
  function disturb(state, position, tree) {
    const g = state.grove;
    const first = !g.active;
    g.active = true;
    const site = position <= 3 ? 0 : position <= 6 ? 1 : 2;
    if (first || tree) g.queued |= 1 << site;
    if (first) say(g, "树枝折断了。" + names[site] + "的树根也响了一声。", true);
    if (tree) say(g, names[site] + "倒下了。下一次读数还会一样吗？", true);
  }

  function project(g, id) {
    const level = g.level[id];
    return Object.hasOwn(projects, id) ? projects[id].costs[level] : undefined;
  }

  function canBuild(state, id) {
    const cost = project(state.grove, id);
    return !!cost && state.grove.bank >= cost[0] && state.resources.wood >= cost[1] &&
      state.resources.material >= cost[2];
  }

  function endTest(g, reason = "") {
    if (!g.test) return;
    const { id, value } = g.test;
    const c = challenges[id];
    g.test = null;
    if (!reason) g.best[id] = Math.max(g.best[id], value);
    if (reason || value < c.target) {
      say(g, c.name + " · " + (reason || "差 " + (c.target - value) + " 功。调整后可再试。"), true);
      return;
    }
    const first = !g.won[id];
    if (first) g.on[switches[id + 3]] = id !== 2;
    g.won[id] = true;
    if (!first) say(g, c.name + " · 本次 " + value + " 功，最佳 " + g.best[id] + " 功。", true);
    else say(g, id === 2 ? "山外传回了八拍。第九拍，来自你脚下。现在可以开启回声壁了。"
      : c.name + " · " + value + " 功。" + c.reward + "已接通。" + c.prize, true);
  }

  function command(state, input) {
    const g = state.grove;
    if (!input || !g.active || state.shutdown) return false;
    const { type, value, index } = input;
    const locked = g.test?.id === 0;
    const editing = ["toggle", "clear", "capture", "copy", "preset", "store", "recall", "hotAt", "lowAt", "receiver"];
    if (state.clock.paused && !editing.includes(type)) return false;
    if (locked && !["cancel", "store"].includes(type)) return false;
    switch (type) {
      case "tap": {
        if (state.world.depth || ![0, 1, 2].includes(index) || g.trip || state.resources.energy < 0.25) return false;
        const bit = 1 << index;
        if (g.queued & bit) return false;
        state.resources.energy -= 0.25;
        g.queued |= bit;
        return true;
      }
      case "receiver":
        if (!canMove(g) || !Number.isInteger(value) || value < 0 || value > 8 || value === g.receiver) return false;
        g.receiver = value;
        g.flight = empty();
        g.reflection = empty();
        say(g, "拾振器移到 " + value + " 号。旧回波已断开。");
        return true;
      case "build": {
        if (!canBuild(state, value)) return false;
        const [work, wood, material] = project(g, value);
        g.bank -= work;
        state.resources.wood -= wood;
        state.resources.material -= material;
        g.level[value]++;
        if (Object.hasOwn(g.on, value) && value !== "fire") g.on[value] = true;
        if (value === "drum" && g.level.drum === 1) g.score = preset(g);
        say(g, projects[value].name + "已安装。" + (value === "drum" ? "鼓钉可随时改动。试试让几声落在同一拍。" : ""));
        return true;
      }
      case "switch":
        if (!switches.includes(value) || !enabled(g, value)) return false;
        g.on[value] = !g.on[value];
        if (value === "mirror") g.reflection = empty();
        return true;
      case "test":
        if (g.test || g.trip || ![0, 1, 2].includes(value) || (value === 0 && !g.running)) return false;
        g.test = { id: value, beats: 0, value: 0 };
        // No banking an impact before a trial, or sneaking a manual tap into 长明.
        g.flight = empty();
        g.reflection = empty();
        g.queued = 0;
        say(g, challenges[value].name + "开始。振动从这一拍重新计。");
        return true;
      case "cancel":
        if (!g.test) return false;
        endTest(g, "已撤回。");
        return true;
      case "hotAt":
      case "lowAt":
        if (!g.level.relay || !(type === "hotAt" ? [0, 60, 70, 80, 90] : [0, 5, 10, 20]).includes(value)) return false;
        g[type] = value;
        return true;
    }
    if (!g.level.drum) return false;
    switch (type) {
      case "play":
        if (!g.running && !pins(g.score)) return false;
        g.running = !g.running;
        return true;
      case "toggle": {
        if (!Number.isInteger(index) || index < 0 || index >= 8 || ![0, 1, 2].includes(value)) return false;
        const bit = 1 << value;
        if (!(g.score[index] & bit) && pins(g.score) >= capacity(g)) return false;
        g.score[index] ^= bit;
        if (!pins(g.score)) g.running = false;
        return true;
      }
      case "clear": g.score = empty(); g.running = false; return true;
      case "preset": g.score = preset(g); return true;
      case "copy":
        if (!g.imprint) return false;
        g.score = empty();
        // Keep the contributing strikes, discarding unrelated taps. Rephase
        // them for the current pickup so that the chord lands on beat eight.
        sites.forEach((_, i) => {
          if (g.imprint.mask & (1 << i)) g.score[7 - delay(g, i)] |= 1 << i;
        });
        say(g, "已还原" + chords[g.imprint.mask] + "同拍。第八拍听它们一起到。");
        return true;
      case "capture":
        if (!pins(g.history) || pins(g.history) > capacity(g)) return false;
        g.score = [...g.history];
        return true;
      case "store": g.saved = [...g.score]; return true;
      case "recall":
        if (!g.saved) return false;
        g.score = [...g.saved];
        if (!pins(g.score)) g.running = false;
        return true;
      default: return false;
    }
  }

  function preset(g) {
    // One isolated arrival per tree. Presets favor a cool, power-positive loop.
    const score = empty();
    sites.forEach((_, i) => { score[(8 + i * 3 - delay(g, i)) % 8] |= 1 << i; });
    return score;
  }

  function send(g, queue, mask, start = 0) {
    sites.forEach((_, i) => {
      if (mask & (1 << i)) queue[(start + delay(g, i)) % 8] |= 1 << i;
    });
  }

  function pattern(g) {
    const result = empty();
    g.score.forEach((mask, i) => send(g, result, mask, i));
    if (g.on.mirror) return result.map((m, i) => m | result[(i + 4) % 8]);
    return result;
  }

  function impact(mask, g, trees) {
    if (!mask) return { work: 0, heat: 0, energy: 0 };
    const n = count(mask);
    const west = !!(mask & 1) && trees.includes(sites[0]);
    const middle = !!(mask & 2) && trees.includes(sites[1]);
    const east = !!(mask & 4) && trees.includes(sites[2]);
    const base = n === 3 ? 32 : n === 2 ? 8 : mask === 1 ? 3 : 1;
    const work = Math.floor(base * 2 ** g.level.coil * (west ? 1.5 : 1));
    const heat = (n === 3 ? 30 : n === 2 ? 12 : [0, 5, 3, 0, -10][mask]) +
      (mask === 4 ? 0 : 2 * g.level.coil) - (east ? 4 : 0);
    const energy = (mask === 2 ? 1 : 0) + (middle ? 0.25 : 0);
    return { work, heat, energy };
  }

  function beat(state) {
    const g = state.grove;
    const r = state.resources;
    const column = g.beat++ % 8;
    const coolingOff = g.trip > 0;
    g.heat = Math.max(0, g.heat - (coolingOff ? 10 : cooling(g)));
    if (coolingOff) g.trip--;
    let manual = g.queued;
    g.queued = 0;
    if (g.test?.id === 0 || coolingOff) manual = 0;
    let auto = !coolingOff && g.running ? g.score[column] : 0;
    if (g.running && !coolingOff) {
      if (g.lowAt && r.energy <= g.lowAt) auto = 2;
      if (g.hotAt && g.heat >= g.hotAt) auto = 4;
    }
    auto &= ~manual;
    if (r.energy < count(auto) * 0.25) {
      if (g.running && !g.trip) say(g, "电量不够敲击。可燃木补电。");
      auto = 0;
    }
    r.energy -= count(auto) * 0.25;
    g.auto += count(auto);
    const shot = manual | auto;
    g.history.shift();
    g.history.push(shot);
    send(g, g.flight, shot);
    const direct = g.flight[0];
    const mask = coolingOff ? 0 : direct | g.reflection[0];
    g.flight.shift();
    g.flight.push(0);
    g.reflection.shift();
    g.reflection.push(0);
    if (g.on.mirror) g.reflection[3] = direct;
    const strike = impact(mask, g, state.world.trees);
    const hot = g.heat >= 50;
    const fire = g.on.fire && count(mask) >= 2 && r.wood >= 1;
    if (fire) r.wood--;
    let work = strike.work * (hot ? 2 : 1) * (fire ? 3 : 1);
    g.heat = Math.max(0, g.heat + strike.heat + (fire ? 6 : 0));
    if (g.heat >= 100) {
      g.heat = 100;
      g.trip = 8;
      g.trips++;
      g.flight = empty();
      g.reflection = empty();
      work = 0;
      say(g, "过热跳闸！这一拍的功散掉了。拾振器冷却 8 拍，鼓谱保留。", true);
    } else if (mask) {
      r.energy = Math.min(RESOURCE_LIMITS.energy, r.energy + strike.energy);
      const firstChord = !canMove(g) && count(mask) > 1;
      const fresh = !(g.seen & (1 << mask));
      g.seen |= 1 << mask;
      const label = chords[mask] + (count(mask) > 1 ? "同拍" : "独响");
      if (count(mask) > 1 && (!g.imprint || work > g.imprint.work)) g.imprint = { mask, work };
      if (firstChord) say(g, label + "！+" + work + " 功。已记下合鸣，可用步进鼓还原。", true);
      else if (fresh || (work > g.peak && work >= 32)) say(g, label + " · +" + work + " 功，" +
        (strike.heat >= 0 ? "升温 " : "降温 ") + Math.abs(strike.heat) + "°" +
        (strike.energy ? "，回电 +" + strike.energy : "") + "。", true);
      g.peak = Math.max(g.peak, work);
      g.total = Math.min(max, g.total + work);
      g.bank = Math.min(max, g.bank + work);
    }
    g.lastHits.shift(); g.lastHits.push(mask);
    g.lastPower.shift(); g.lastPower.push(work);
    const t = g.test;
    if (t) {
      t.beats++;
      t.value = t.id === 1 ? Math.max(t.value, work) : t.value + work;
      if (t.id === 0 && g.trip) endTest(g, "过热中断。");
      else if (t.beats >= challenges[t.id].beats || (t.id === 1 && t.value >= challenges[t.id].target)) endTest(g);
    }

    if (g.on.charge && r.energy < 30 && g.bank >= 2) {
      g.bank -= 2;
      r.energy++;
    }
    if (g.on.winch && g.beat % 5 === 0 && g.bank >= 10 && r.wood <= RESOURCE_LIMITS.wood - FOREST_RULES.woodPerBranch) {
      const pos = state.world.branches[0];
      if (pos != null) {
        state.world.branches.shift();
        state.world.branchRespawn[pos] = FOREST_RULES.branchRespawnMs;
        r.wood += FOREST_RULES.woodPerBranch;
        state.milestones.branchPickups++;
        g.bank -= 10;
      }
    }
  }

  function advance(state, elapsed) {
    const g = state.grove;
    if (!g.active) return;
    g.ms += elapsed;
    while (g.ms >= 1000) {
      g.ms -= 1000;
      beat(state);
    }
  }

  global.SilidoxGrove = Object.freeze({
    create, normalize, advance, command, disturb, endTest, project, canBuild, pattern,
    impact, pins, count, capacity, cooling, delay, enabled, canMove, challenges, projects, chords, names,
  });
})(globalThis);
