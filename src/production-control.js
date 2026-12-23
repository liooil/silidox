// Production programs, legacy ladder adapter and isolated comparison runs.
(function productionControl(global) {
  const { PRODUCTION: P } = global.SilidoxData;
  const S = global.SilidoxProduction;
  const R = global.SilidoxRules;
  const W = global.SilidoxWorkshop;
  const L = global.SilidoxLadder;
  const outputs = {
    generator: ["点火发电"],
    logger: ["采木", "下趟最快送达"],
    drill: ["采掘", "下趟优先铁矿"],
    feeder: ["向炉内上料"],
  };
  const demand = {
    generator: "电量不高于补电线", logger: "木材低于目标",
    drill: "电量 ≥ 15", feeder: "铁矿 ≥ 3",
  };
  const pins = ["", "电量 ≥ 25", "木材高于留量", "正在外出", "电量 ≥ 50",
    "木材 ≥ 12", "正在测阵或引气", "铁矿 ≥ 18", "电量 ≤ 20", "木材 ≥ 48",
    "正在手动采矿", "铁锭 ≥ 32", "电量 ≥ 70"];
  const contexts = Object.fromEntries(S.machines.map(id => [id, {
    id, name: P.recipes[id].name,
    inputs: pins.map((name, i) => ({ id: "I" + i, name: name || demand[id] })),
    outputs: outputs[id].map((name, i) => ({ id: "Q" + i, name })),
  }]));

  const recipes = {
    generator: [
      ["远行蓄电", "离营且有余柴时，提前补到至少 70 电。平时沿用补电线。", ["0", "3 2 !12"]],
      ["留木装配", "最后几块木材留给装配，电量跌到 20 再动用。", ["0 2", "8"]],
    ],
    logger: [
      ["缺木先救急", "木材降到留量时先跑最快的一趟，平时按每秒产量选地点。", ["0", "!2>1"]],
      ["外出多备木", "外出时至少备到 48 木，回营后恢复原目标。", ["0", "3 !9"]],
    ],
    drill: [
      ["铁矿告急", "库存不足 18 铁矿，下一趟优先采铁。补够后恢复原矿种。", ["0", "!7>1"]],
      ["给手采让电", "手动采矿时，低于 50 电就暂停采掘机。", ["0 !10", "4"]],
    ],
    feeder: [
      ["留木发电", "至少有 12 木、50 电才投料。省下木材和电量，出锭会变慢。", ["0 5 4"]],
      ["攒够一套", "铁锭达到 32 就停止上料，装配消耗后自动续炼。", ["0 !11"]],
    ],
  };
  const gates = {
    woodbot: "信号取本机库存。每木补 12 电，最多 24 电。采石需 8 电，采木耗电为 0 表示航程内暂无空位。工单会先扣料，完工后再判断规则。",
    generator: "每次消耗 1 木，电池至少要空出 26 电。",
    logger: "送达偏好只影响下一趟，当前作业保留进度。木材满仓停机。",
    drill: "低于 15 电或整批放不下时停机。优先矿种从下一趟生效。",
    feeder: "开炉仍需 25 电和超过留量的木材。已点火的炉次和手动排炉独立完成。",
  };
  function makeProgram(spec) {
    return spec.map((line, i) => {
      const [contacts, coil = "0"] = line.split(">");
      return { id: "rung-" + (i + 1), enabled: true, coil: "Q" + coil,
        contacts: contacts.split(" ").map(pin => ({
          op: pin.startsWith("!") ? "XIO" : "XIC", pin: "I" + pin.replace("!", ""),
        })) };
    });
  }

  function quiet(program) {
    return program.map(r => r.coil !== "Q0" ? r : { ...r,
      contacts: [...r.contacts.filter(c => c.pin !== "I6"), { op: "XIO", pin: "I6" }] });
  }

  // Old ladder saves continue running until the player applies a conversion.
  // Combine Q1 with Q0 so preference alone never starts a stopped machine.
  const demandText = { generator: "energy <= threshold", logger: "wood < stock", drill: "energy >= 15", feeder: "ore >= 3", woodbot: "energy < 12" };
  function fromLadder(id, rows) {
    const source = [demandText[id], "energy >= 25", "wood > reserve", "away", "energy >= 50",
      "wood >= 12", "measuring", "ore >= 18", "energy <= 20", "wood >= 48", "mining", "iron >= 32", "energy >= 70"];
    function contact({ pin, op }) {
      const text = pin === "0" ? "false" : pin === "1" ? "true" : source[Number(pin.slice(1))];
      if (op !== "XIO") return text;
      const inverse = { ">=": "<", "<=": ">", "<": ">=", ">": "<=" };
      return /[<>]/.test(text) ? text.replace(/>=|<=|<|>/, key => inverse[key]) : "!" + text;
    }
    const requests = coil => rows.filter(r => r.enabled && r.coil === coil)
      .map(r => r.contacts.map(contact).join(" && "));
    const run = requests("Q0"), prefer = requests("Q1");
    const [action, priority] = Object.keys(R.schema(id).actions);
    const rules = [];
    if (run.length && prefer.length && priority !== "stop") {
      rules.push({ when: R.parse(id, "(" + run.join(" || ") + ") && (" + prefer.join(" || ") + ")"), action: priority });
    }
    for (const text of run) rules.push({ when: R.parse(id, text), action });
    return R.validate(id, { device: id, version: 1, initial: "s0",
      states: [{ id: "s0", name: "正常生产", rules, transitions: [] }] });
  }

  function basic(id) {
    if (id === "woodbot") return { device: id, version: 1, initial: "s0", states: [
      { id: "s0", name: "作业", transitions: [], rules: [{ when: R.parse(id, demandText[id]), action: "refuel" }] },
    ] };
    return fromLadder(id, makeProgram(["0"]));
  }

  function examples(id) {
    if (id === "woodbot") return [];
    const list = recipes[id].map(([name, hint, spec]) => ({ name, hint, make: () => fromLadder(id, makeProgram(spec)) }));
    function cycle(first, second, enter, exit, normalAction, urgentAction) {
      const state = (key, name, condition, to, action) => ({
        id: key, name, transitions: [{ when: R.parse(id, condition), to }],
        rules: [{ when: R.parse(id, action === "harvest" ? demandText.logger : "true"), action }],
      });
      return { device: id, version: 1, initial: "s0", states: [
        state("s0", first, enter, "s1", normalAction),
        state("s1", second, exit, "s0", urgentAction),
      ] };
    }
    if (id === "logger") list.splice(0, 1, {
      name: "紧急补给", hint: "木材 ≤ 6 时先送最快的一批。回到 12 木才恢复正常采伐，中途不换目的地。",
      make: () => cycle("正常生产", "紧急补给", "wood <= 6", "wood >= 12", "harvest", "express"),
    });
    if (id === "generator") list.unshift({
      name: "蓄电周期", hint: "电量 ≤ 30 才开始蓄电，升到 74 或以上再停。每次点火都要留出 26 电的空间。",
      make: () => cycle("待机", "蓄电", "energy <= 30", "energy >= 74", "stop", "ignite"),
    });
    return list;
  }

  function addQuiet(program, functions) {
    const copy = R.validate(program.device, program, functions);
    for (const state of copy.states) {
      const when = R.parse(copy.device, "measuring");
      state.rules = [{ when, action: "stop" }, ...state.rules.filter(r => !(r.when.name === "measuring" && r.action === "stop"))];
    }
    return R.validate(copy.device, copy, functions);
  }

  function controller(s, id, unit) {
    return id === "woodbot" ? W.botAt(s, unit) : s.controllers[id];
  }
  function mode(s, id, unit) {
    if (id !== "woodbot") return s.controllers[id].mode;
    const bot = W.botAt(s, unit);
    return bot.enabled ? "rules" : bot.program ? "off" : "manual";
  }
  function current(s, id, unit) {
    const ctrl = controller(s, id, unit);
    if (id === "woodbot") return W.find(s, ctrl.program)?.code.states.find(st => st.id === ctrl.state);
    return s.programs[id]?.states.find(st => st.id === ctrl.state);
  }

  function describe(id, state, hit) {
    if (hit === null) return "等待首次扫描";
    if (hit < 0) return "无匹配 · 待机";
    const row = state.rules[hit];
    return "规则 " + (hit + 1) + " · " + R.schema(id).actions[row.action] +
      (row.drawing ? " · " + P.workshop.drawings[row.drawing].name : "");
  }

  function experiment(s, id, draft, functions, target = {}) {
    const copy = S.normalizeState(S.packState(s));
    copy.clock.paused = false;
    const { unit, ref, name } = target;
    const initial = controller(s, id, unit);
    const ctrl = controller(copy, id, unit);
    const legacy = Array.isArray(draft);
    if (legacy) S.command(copy, "mode", { id, mode: "ladder" });
    else if (draft && !S.command(copy, "install", { id, program: draft, functions, unit, ref, name })) throw Error("草稿无法安装");
    let fault = "";
    const timeline = [];
    let last;
    function record() {
      if (ctrl.fault && !fault) fault = ((copy.clock.elapsedMs - s.clock.elapsedMs) / 1000) + " 秒 · " + ctrl.fault;
      if (mode(copy,id,unit) !== "rules" || last === ctrl.state) return;
      last = ctrl.state;
      timeline.push({ time: (copy.clock.elapsedMs - s.clock.elapsedMs) / 1000, name: current(copy, id, unit).name });
    }
    record();
    const evaluate = (machine, signals) => machine === id && legacy ?
      L.evaluateDraft(machine, draft, signals) : L.evaluateProgram(machine, signals);
    let firstBatch = null;
    for (let time = 0; time < 60000 && !copy.shutdown; time += global.SilidoxData.STEP_MS) {
      S.advance(copy, global.SilidoxData.STEP_MS, evaluate);
      record();
      if (firstBatch === null && ctrl.outputs > initial.outputs)
        firstBatch = (copy.clock.elapsedMs - s.clock.elapsedMs) / 1000;
    }
    if (id === "woodbot") return {
      timeline, fault, firstBatch, energy: W.charge(ctrl), wood: ctrl.r.wood, stoneLeft: ctrl.r.stone,
      timber: ctrl.timber - initial.timber, stone: ctrl.mined - initial.mined,
      burned: ctrl.burned - initial.burned, completed: ctrl.completed - initial.completed,
      status: W.status(ctrl), shutdown: copy.shutdown, elapsed: (copy.clock.elapsedMs - s.clock.elapsedMs) / 1000,
    };
    return {
      timeline, fault, firstBatch, energy: +copy.r.energy.toFixed(1), wood: copy.r.wood,
      timber: copy.stats.wood - s.stats.wood, burned: copy.stats.burned - s.stats.burned,
      ore: copy.stats.ore - s.stats.ore, stone: copy.stats.stone - s.stats.stone,
      iron: copy.stats.iron - s.stats.iron, samples: copy.trace.samples,
      first: !!copy.trace.first, shutdown: copy.shutdown, elapsed: (copy.clock.elapsedMs - s.clock.elapsedMs) / 1000,
    };
  }

  const modeName = mode => ({ auto: "预设", rules: "已装程序", ladder: "旧程序", off: "停用", manual: "手动" })[mode];
  const label = (s, id, pin) => {
    if (pin === "0" || pin === "1") return pin === "0" ? "始终为假" : "始终为真";
    if (pin === "I2") return "木材 > " + s.settings.reserve + "（留量）";
    if (pin === "I0" && id === "generator") return "电量 ≤ " + s.settings.threshold + "（补电线）";
    if (pin === "I0" && id === "logger") return "木材 < " + s.settings.stock + "（目标）";
    return contexts[id].inputs.find(x => x.id === pin)?.name || "";
  };
  function condition(s, id, c) {
    const title = label(s, id, c.pin);
    if (c.op === "XIC") return title;
    const inverse = { "≥": "<", "≤": ">", ">": "≤", "<": "≥" };
    if (/[≥≤><]/.test(title)) return title.replace(/[≥≤><]/, sign => inverse[sign]);
    return ({ I3: "留在营地", I6: "未在测阵或引气", I10: "没有手动采矿", 0: "始终为真", 1: "始终为假" })[c.pin];
  }
  function reason(s, id) {
    const ctrl = s.controllers[id];
    if (ctrl.mode === "rules" && ctrl.fault) return ctrl.fault + " · 本次待机";
    if (ctrl.mode === "rules") return describe(id, current(s, id), ctrl.hit);
    if (ctrl.mode !== "ladder") return "";
    if (ctrl.on) return ctrl.prefer ? outputs[id][1] : "运转条件已满足";
    const inputs = S.signals(s, id);
    const unmet = L.getProgramStore().programs[id].filter(r => r.enabled && r.coil === "Q0")
      .map(r => r.contacts.filter(c => inputs[c.pin] !== (c.op === "XIC")));
    if (!unmet.length) return "缺少运转梯级";
    if (unmet.some(contacts => !contacts.length)) return "待下次扫描";
    return "还需 " + unmet.map(contacts => contacts.map(c => condition(s,id,c)).join(" 且 ")).join(" 或 ");
  }

  global.SilidoxControl = Object.freeze({
    contexts, makeProgram, recipes, quiet, experiment, reason, modeName, gates,
    fromLadder, demandText, basic, examples, addQuiet, current, describe, mode,
  });
})(globalThis);
