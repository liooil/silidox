// Camp orders use the builder's own stock. Every accepted job is paid once,
// advances on the world clock, and carries its own immutable delivery manifest.
(function workshop(global) {
  const { PRODUCTION: P, STEP_MS } = global.SilidoxData;
  const { workshop: W, travel } = P;
  const R = global.SilidoxRules;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const drawings = W.drawings;
  const name = unit => unit ? "木机 " + String(unit).padStart(2, "0") : "维";
  const create = () => ({ bots: [], programs: [], frame: 0, lastClaim: 0, plan: { load: 1, program: "" }, log: [] });
  const find = (s, ref) => s.workshop.programs.find(p => p.id === ref);
  const validLoad = p => Number.isInteger(p?.load) && p.load >= 0 && p.load <= 4;
  const validPlan = (s, p) => validLoad(p) && (p.program === "" || !!find(s, p.program));
  const copyPlan = ({ load, program }) => ({ load, program });
  // A broken program reference must not invalidate a paid physical delivery.
  const restorePlan = (s, p) => validLoad(p) ? { load: p.load, program: find(s, p.program)?.id || "" } : null;
  const actions = R.schema("woodbot").actions;
  const botAt = (s, unit) => Number.isSafeInteger(unit) && s.workshop.bots[unit - 1];
  const available = s => !!s.seams.length;
  const limit = 12;
  function log(s, unit, text) {
    const rows = s.workshop.log;
    rows.unshift({ time: s.clock.elapsedMs, unit, text });
    if (rows.length > 120) rows.pop();
  }
  function assign(s, b, ref) {
    const entry = find(s, ref);
    b.program = entry?.id || "";
    b.state = entry?.code.initial || "";
    b.hit = null;
    b.wait = b.fault = "";
    b.enabled = !!entry;
  }
  function blank(unit, wood) {
    return { unit, r: { energy: 0, wood, stone: 0, frame: 0 }, job: null,
      program: "", enabled: false, state: "", hit: null, wait: "", fault: "",
      outputs: 0, timber: 0, mined: 0, burned: 0, completed: 0 };
  }
  function install(s, value, checked) {
    const bot = botAt(s, value.unit);
    const title = typeof value.name === "string" && value.name.trim();
    const list = s.workshop.programs;
    let entry = find(s, value.ref);
    if (!bot || !title || title.length > 16 || list.some(p => p !== entry && p.name === title)) return false;
    if (!entry) {
      if (value.ref || list.length >= limit) return false;
      let n = 1;
      while (find(s, "p" + n)) n++;
      entry = { id: "p" + n };
      list.push(entry);
    }
    entry.name = title;
    entry.code = checked.program;
    s.functions = checked.functions;
    for (const other of s.workshop.bots) {
      if (other === bot || other.program !== entry.id) continue;
      const enabled = other.enabled;
      assign(s, other, entry.id);
      other.enabled = enabled;
    }
    assign(s, bot, entry.id);
    return true;
  }

  // Orders reserve the whole trip at dispatch. The unspent travel reserve
  // is still in the battery, but cannot be spent on a second order.
  const travelEnergy = ms => ms * W.travelWatts / 1000;
  const woodEnergy = pos => W.woodWorkEnergy + travelEnergy(2 * pos * travel.forestMs);
  const homeMs = j => j?.leg ? Math.min(j.ms, j.duration - j.ms, j.leg) : 0;
  function charge(b) {
    const j = b.job;
    if (!j?.leg) return b.r.energy;
    const remaining = Math.max(0, j.leg - j.ms) + Math.min(j.leg, j.duration - j.ms);
    return b.r.energy + travelEnergy(remaining);
  }
  function location(b) {
    const j = b.job;
    if (!j?.leg) return { pos: 0, path: "", phase: "" };
    const distance = homeMs(j);
    const phase = j.ms < j.leg ? "去程" : j.ms < j.duration - j.leg ? "采集" : "返程";
    return j.path ? { pos: 0, path: j.path, depth: distance / j.leg, phase } :
      { pos: distance / travel.forestMs, path: "", phase };
  }
  function reserved(s, pos) {
    return s.workshop.bots.some(({ job }) => job?.pos === pos && job.ms < job.duration - job.leg);
  }
  function free(s, pos) {
    return !s.sites[pos] && s.logger?.pos !== pos && s.manual?.pos !== pos && !reserved(s, pos);
  }
  function nearest(s) {
    for (let pos = 0; woodEnergy(pos) <= W.capacity.energy; pos++) {
      if (free(s, pos)) return pos;
    }
    return null;
  }
  function inputs(s, b) {
    const pos = nearest(s), energy = charge(b);
    const { wood, stone, frame } = b.r;
    const values = { energy, wood, stone, frame, unit: b.unit, completed: b.completed,
      returnCost: travelEnergy(homeMs(b.job)), woodCost: pos === null ? 0 : woodEnergy(pos) };
    Object.defineProperty(values, "queries", { value: { fuel: wood, gap: W.capacity.energy - energy } });
    return values;
  }

  function toolBusy(s) {
    return s.workshop.bots.some(b => b.job?.drawing === "stone");
  }
  function assembly(s, b, drawing) {
    const spec = drawings[drawing];
    const j = { action: "assemble", drawing, ms: 0, duration: spec.duration };
    const cost = { ...spec.cost };
    if (drawing === "stone") {
      Object.assign(cost, P.recipes.stone.cost);
      if (b) cost.energy = 4;
      else j.duration = 0; // Wei's original tool recipe is instantaneous.
    }
    if (drawing === "bot") {
      j.plan = copyPlan(s.workshop.plan);
      cost.wood += j.plan.load;
      if ((b ? b.r : s.workshop).frame) {
        cost.frame = 1;
        for (const k in drawings.frame.cost) cost[k] -= drawings.frame.cost[k];
        j.duration -= drawings.frame.duration;
      }
    }
    return { job: j, cost };
  }
  function quote(s, b, action, drawing) {
    let job = { action, ms: 0 }, cost = {};
    const r = b ? b.r : s.r;
    let reason = "";
    if (!available(s)) reason = "尚未开通矿道";
    if (action === "assemble" && typeof drawing === "string" && own(drawings, drawing)) {
      ({ job, cost } = assembly(s, b, drawing));
      if (drawing === "stone" && (s.level !== 1 || toolBusy(s) || s.manual?.build === "stone"))
        reason = s.level > 1 ? "石器已装配" : "石器正在装配";
      if (drawing === "frame" && (b ? r : s.workshop).frame >= W.capacity.frame) reason = "机架已满";
    } else if (!b) return { reason: "图纸不可用" };
    else if (action === "refuel") {
      cost.wood = 1;
      job.duration = W.burnMs;
      if (r.energy >= W.capacity.energy) reason = "电量已满";
    } else if (action === "gatherWood" || action === "gatherStone") {
      const wood = action === "gatherWood";
      const key = wood ? "wood" : "stone";
      if (r[key] + W.batch > W.capacity[key]) reason = P.names[key] + "仓不足 " + W.batch + " 格";
      if (wood) {
        job.pos = nearest(s);
        if (job.pos === null) reason ||= "航程内无空闲木材，等待再生";
        job.leg = job.pos * travel.forestMs;
        cost.energy = woodEnergy(job.pos);
      } else {
        job.path = s.seams[0];
        job.leg = travel.tunnelMs;
        cost.energy = W.stoneWorkEnergy + travelEnergy(2 * job.leg);
      }
      job.duration = job.leg * 2 + (wood ? W.woodMs : W.stoneMs);
    } else if (action === "unloadWood" || action === "unloadStone") {
      const key = action === "unloadWood" ? "wood" : "stone";
      cost[key] = Math.min(W.batch, r[key]);
      if (!cost[key]) reason = "没有可交付的" + P.names[key];
      else if (s.r[key] + cost[key] > P.capacity[key]) reason = "营地仓位不足";
      // Both bins are at camp. Transfer now, then spend a second unloading.
      job.duration = 1000;
    } else return { reason: "未知工单" };
    const stock = k => !b && k === "frame" ? s.workshop.frame : r[k];
    for (const [k, n] of Object.entries(cost)) {
      if (!b && k === "energy" && stock(k) === n) reason ||= "需留电维持机体";
      if (stock(k) < n)
        reason ||= (action === "refuel" ? "缺燃料" : "缺" + P.names[k]) + " · 现有 " + Math.floor(stock(k)) + " / 需 " + n;
    }
    if (b ? b.job : s.manual) reason = "施工中";
    else if (!b && (s.path || s.position || s.trace.active)) reason = "维需在营地空闲";
    return { job, cost, reason };
  }
  function complete(s, b, j) {
    const unit = b?.unit || 0;
    if (b) { b.job = null; b.outputs++; }
    else s.manual = null;
    if (j.action === "assemble") {
      if (b) b.completed++;
      let label = drawings[j.drawing].name;
      if (j.drawing === "bot") {
        const next = blank(s.workshop.bots.length + 1, j.plan.load);
        assign(s, next, j.plan.program);
        s.workshop.bots.push(next);
        label = name(next.unit) + " · 装载 " + j.plan.load + " 木";
      } else if (j.drawing === "frame") (b ? b.r : s.workshop).frame++;
      else { s.level = 2; s.built.stone = true; }
      log(s, unit, "完成装配 · " + label);
    } else if (j.action === "refuel") {
      const gain = Math.min(W.fuel, W.capacity.energy - b.r.energy);
      b.r.energy += gain;
      b.burned++;
      log(s, unit, "烧木 −1 · 电量 +" + gain);
    } else if (j.action === "gatherWood" || j.action === "gatherStone") {
      const key = j.action === "gatherWood" ? "wood" : "stone";
      b.r[key] += W.batch;
      b[key === "wood" ? "timber" : "mined"] += W.batch;
      log(s, unit, "运回" + P.names[key] + " +" + W.batch);
    }
  }
  function start(s, b, action, drawing) {
    const { job, cost, reason } = quote(s, b, action, drawing);
    if (reason) return reason;
    for (const [k, n] of Object.entries(cost)) {
      const bin = b ? b.r : k === "frame" ? s.workshop : s.r;
      bin[k] -= n;
      if (action === "unloadWood" || action === "unloadStone") {
        s.r[k] += n;
        s.stats[k] += n;
        s.auto[k] += n;
        log(s, b.unit, "交付营地 · " + P.names[k] + " +" + n);
      }
    }
    if (action === "gatherWood") s.workshop.lastClaim = b.unit;
    if (b) { b.job = job; b.wait = ""; }
    else { s.manual = { assembly: job }; s.independent = 0; }
    if (!job.duration) complete(s, b, job);
    return "";
  }
  function command(s, action, v) {
    if (!available(s) || !v) return false;
    if (action === "plan" && validPlan(s, v)) {
      s.workshop.plan = copyPlan(v);
      return true;
    }
    const b = botAt(s, v.unit);
    if (!b && v.unit !== 0) return false;
    if (action === "order") {
      if (!b && v.action !== "assemble") return false;
      return !start(s, b, v.action, v.drawing);
    }
    if (!b) return false;
    if (action === "assign" && (v.ref === "" || find(s, v.ref))) {
      assign(s, b, v.ref);
      return true;
    }
    if (action === "toggleBot" && b.program) {
      b.enabled = !b.enabled;
      return true;
    }
    if (action === "supply" && !b.job && s.r.wood && b.r.wood < W.capacity.wood) {
      s.r.wood--;
      b.r.wood++;
      log(s, b.unit, "从营地装入 1 木");
      return true;
    }
    return false;
  }
  function status(b) {
    const j = b.job;
    if (j) {
      const phase = location(b).phase;
      return (phase ? phase + " · " : "") + (j.drawing ? "装配" + drawings[j.drawing].name : actions[j.action]) +
        " " + (j.duration - j.ms) / 1000 + " 秒";
    }
    if (!b.enabled) return b.program ? "程序已暂停" : "手动待命";
    return b.fault || b.wait || (b.hit === null ? "等待扫描" : "待机");
  }
  function tick(s, tree) {
    // Only builders present at the beginning of the tick may run.
    const { bots, lastClaim } = s.workshop;
    const n = bots.length;
    const manual = s.manual?.assembly;
    if (manual && (manual.ms += STEP_MS) >= manual.duration) complete(s, null, manual);
    for (let i = 0; i < n; i++) {
      // Rotate first choice of a newly grown site past the last claimant.
      const b = bots[(lastClaim + i) % n];
      if (!b.job && b.enabled && s.clock.elapsedMs % 1000 === 0) {
        const code = find(s, b.program).code;
        const result = R.scan(code, b.state, inputs(s, b), s.functions);
        b.state = result.state;
        b.hit = result.hit;
        b.fault = result.fault;
        const wait = result.on ? start(s, b, result.action, result.drawing) : result.fault;
        if (wait && wait !== b.wait) log(s, b.unit, wait);
        b.wait = wait;
      }
      const j = b.job;
      if (!j) continue;
      j.ms += STEP_MS;
      if (j.action === "gatherWood" && j.ms === j.duration - j.leg)
        s.sites[j.pos] = tree(j.pos) ? 105000 : 65000;
      if (j.ms === j.duration) complete(s, b, j);
    }
  }

  // A saved job has already spent its inputs. Reconstruct its route from the
  // world and its recipe from the order, never from today's plan or stock.
  function restoreJob(s, b, j) {
    if (!j || !Number.isSafeInteger(j.ms) || j.ms < 0 || j.ms % STEP_MS) return null;
    const { action, ms } = j;
    const job = { action, ms };
    if (action === "assemble") {
      if (typeof j.drawing !== "string" || !own(drawings, j.drawing)) return null;
      job.drawing = j.drawing;
      job.duration = drawings[j.drawing].duration;
      if (j.drawing === "bot") {
        job.plan = restorePlan(s, j.plan);
        if (!job.plan) return null;
        if (j.duration === job.duration - drawings.frame.duration) job.duration = j.duration;
      } else if (j.drawing === "stone") {
        if (!b || s.level !== 1 || toolBusy(s) || s.manual?.build === "stone") return null;
      } else if ((b ? b.r : s.workshop).frame >= W.capacity.frame) return null;
    } else if (!b) return null;
    else if (action === "gatherWood") {
      if (!Number.isInteger(j.pos) || j.pos < 0 || woodEnergy(j.pos) > W.capacity.energy ||
          b.r.wood + W.batch > W.capacity.wood) return null;
      job.pos = j.pos;
      job.leg = j.pos * travel.forestMs;
      job.duration = W.woodMs + job.leg * 2;
      if (ms < job.duration - job.leg ? !free(s, j.pos) : !s.sites[j.pos]) return null;
    } else if (action === "gatherStone") {
      if (j.path !== s.seams[0] || b.r.stone + W.batch > W.capacity.stone) return null;
      job.path = j.path;
      job.leg = travel.tunnelMs;
      job.duration = W.stoneMs + job.leg * 2;
    } else if (action === "refuel") job.duration = W.burnMs;
    else if (action === "unloadWood" || action === "unloadStone") job.duration = 1000;
    else return null;
    return job.duration === j.duration && ms < job.duration ? job : null;
  }
  function restore(s, raw) {
    const w = s.workshop, data = raw.workshop;
    if (!data) return;
    if (Array.isArray(data.programs)) {
      for (const p of data.programs.slice(0, limit)) {
        if (typeof p?.id !== "string" || !/^p[1-9]\d?$/.test(p.id) || find(s, p.id) ||
            typeof p.name !== "string" || !p.name.trim() || p.name.length > 16 ||
            w.programs.some(e => e.name === p.name)) continue;
        try { w.programs.push({ id: p.id, name: p.name, code: R.validate("woodbot", p.code, s.functions) }); }
        catch { /* Discard an invalid program without discarding its machines. */ }
      }
    }
    if (!available(s)) return;
    const amount = (n, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= 0 ? Math.min(max, n) : 0;
    w.frame = amount(data.frame, W.capacity.frame);
    w.plan = restorePlan(s, data.plan) || w.plan;
    const manual = !s.manual && !s.position && !s.path && restoreJob(s, null, raw.manual?.assembly);
    if (manual) s.manual = { assembly: manual };
    if (Array.isArray(data.bots)) for (const item of data.bots) {
      if (item?.unit !== w.bots.length + 1) break;
      const b = blank(item.unit, 0);
      for (const k in W.capacity) b.r[k] = amount(item.r?.[k], W.capacity[k]);
      for (const k of ["outputs","timber","mined","burned","completed"]) b[k] = amount(item[k]);
      b.job = restoreJob(s, b, item.job);
      const program = find(s, item.program);
      if (program) {
        assign(s, b, program.id);
        b.enabled = !!item.enabled;
        const st = program.code.states.find(x => x.id === item.state);
        if (st) {
          b.state = st.id;
          if (Number.isInteger(item.hit) && item.hit >= -1 && item.hit < st.rules.length) b.hit = item.hit;
        }
        for (const key of ["fault","wait"]) if (typeof item[key] === "string") b[key] = item[key].slice(0, 100);
      }
      w.bots.push(b);
    }
    w.lastClaim = amount(data.lastClaim, w.bots.length);
    if (Array.isArray(data.log)) for (const row of data.log.slice(0, 120)) {
      if (typeof row?.text === "string" && (row.unit === 0 || botAt(s, row.unit)))
        w.log.push({ time: amount(row.time, s.clock.elapsedMs), unit: row.unit, text: row.text.slice(0, 100) });
    }
  }
  global.SilidoxWorkshop = Object.freeze({
    create, name, available, find, botAt, limit, location, reserved, toolBusy, inputs, charge,
    install, command, quote, status, tick, restore, log,
  });
})(globalThis);
