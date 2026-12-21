// Readable Ladder Diagram front end. Drafts and the installed program use
// the same compiler and the same 250 ms simulation in the comparison.
(function productionControl(global) {
  const { PRODUCTION: P } = global.SilidoxData;
  const S = global.SilidoxProduction;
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

  function experiment(s, id, draft) {
    const copy = S.normalizeState(S.packState(s));
    copy.clock.paused = false;
    if (draft) S.command(copy, "mode", { id, mode: "ladder" });
    const evaluate = (machine, signals) => machine === id && draft ?
      L.evaluateDraft(machine, draft, signals) : L.evaluateProgram(machine, signals);
    let firstBatch = null;
    for (let time = 0; time < 60000 && !copy.shutdown; time += global.SilidoxData.STEP_MS) {
      S.advance(copy, global.SilidoxData.STEP_MS, evaluate);
      if (firstBatch === null && copy.controllers[id].outputs > s.controllers[id].outputs)
        firstBatch = (copy.clock.elapsedMs - s.clock.elapsedMs) / 1000;
    }
    return {
      firstBatch, energy: +copy.r.energy.toFixed(1), wood: copy.r.wood,
      timber: copy.stats.wood - s.stats.wood, burned: copy.stats.burned - s.stats.burned,
      ore: copy.stats.ore - s.stats.ore, stone: copy.stats.stone - s.stats.stone,
      iron: copy.stats.iron - s.stats.iron, samples: copy.trace.samples,
      first: !!copy.trace.first, shutdown: copy.shutdown, elapsed: (copy.clock.elapsedMs - s.clock.elapsedMs) / 1000,
    };
  }

  const modeName = mode => ({ auto: "预设", ladder: "已装程序", off: "停用" })[mode];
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
    if (ctrl.mode !== "ladder") return "";
    if (ctrl.on) return ctrl.prefer ? outputs[id][1] : "运转条件已满足";
    const inputs = S.signals(s, id);
    const unmet = L.getProgramStore().programs[id].filter(r => r.enabled && r.coil === "Q0")
      .map(r => r.contacts.filter(c => inputs[c.pin] !== (c.op === "XIC")));
    if (!unmet.length) return "缺少运转梯级";
    if (unmet.some(contacts => !contacts.length)) return "待下次扫描";
    return "还需 " + unmet.map(contacts => contacts.map(c => condition(s,id,c)).join(" 且 ")).join(" 或 ");
  }

  // Keep edits, undo history and simulations outside the real save until Apply.
  function create({ getState, storageKey, commit }) {
    L.init(null, { contexts, storageKey, programId: "generator" });
    const $ = id => document.getElementById(id);
    const dialog = $("pControl");
    const editor = $("pcEditor");
    let id, draft, undo, baseline, drag;
    const choice = (key, title, selected) =>
      '<option value="' + key + '"' + (key === selected ? " selected" : "") + ">" + title + "</option>";

    function open(machine) {
      id = machine;
      const s = getState();
      const saved = L.exportPrograms()[id];
      draft = saved.length ? saved : makeProgram(["0"]);
      undo = [];
      baseline = experiment(s, id);
      $("pcTitle").textContent = P.recipes[id].name + " · 梯形图";
      $("pcTemplates").innerHTML = recipes[id].map(([name], i) =>
        '<button data-edit="example" data-n="' + i + '">' + name + '</button>').join("") +
        (["drill","feeder"].includes(id) && s.trace.path ? '<button data-edit="quiet">测阵时暂停</button>' : "");
      $("pcExample").textContent = saved.length ? "已载入上次保存的程序。关闭窗口会丢弃本次草稿。" :
        recipes[id][0][1] + "　点上方方案即可试跑。";
      render();
      dialog.showModal();
      dialog.scrollTop = 0;
    }

    function change(edit, hint = "") {
      undo.push(draft);
      draft = structuredClone(draft);
      edit();
      $("pcExample").textContent = hint || "已改动草稿。两次试跑使用同一份库存和作业进度。";
      render();
    }

    function render() {
      const s = getState(), signals = S.signals(s, id);
      const inputs = [...contexts[id].inputs.map(p => p.id).filter(pin => pin !== "I6" || s.trace.path ||
        draft.some(r => r.contacts.some(c => c.pin === pin))), "1", "0"];
      const result = L.evaluateDraft(id, draft, signals);
      const valid = draft.some(r => r.enabled && r.coil === "Q0") && result.ok;
      $("pcApply").disabled = !valid;
      $("pcUndo").disabled = !undo.length;
      $("pcSignals").textContent = (s.trace.active ? "测量中" : signals.I3 ? "外出" : "在营地") + "　电 " + s.r.energy.toFixed(1) + "　木 " + s.r.wood +
        "　矿 " + s.r.ore + "　锭 " + s.r.iron;
      $("pcGate").textContent = gates[id];
      editor.innerHTML = draft.map((r, i) => {
        let flowing = r.enabled;
        const pieces = r.contacts.map((c, j) => {
          const on = signals[c.pin], inverted = c.op === "XIO";
          const pass = on !== inverted;
          flowing = flowing && pass;
          return `<div data-j="${j}" draggable="true" class="pc-contact ${flowing ? "lit" : ""}">
            <div><button data-edit="invert" aria-label="切换成立或不成立" title="点击反转条件">${inverted ? "┤/├ 否" : "┤ ├ 是"}</button>
              <small>${pass ? "✓ 通过" : "× 阻断"}</small>
              <button data-edit="remove" aria-label="删除条件">×</button></div>
            <select aria-label="条件 ${j+1}" data-field="pin">${inputs.map(pin =>
              choice(pin, label(s, id, pin), c.pin)).join("")}</select></div>`;
        });
        const output = contexts[id].outputs.find(o => o.id === r.coil);
        const coil = outputs[id].length === 1 ? output.name :
          '<select aria-label="动作" data-field="coil">' + contexts[id].outputs.map(o => choice(o.id,o.name,r.coil)).join("") + '</select>';
        const sentence = r.contacts.map(c => condition(s,id,c)).join(" 且 ");
        return `<section class="pc-row ${flowing ? "connected" : ""}" data-i="${i}">
          <div class="pc-rowhead"><b>梯级 ${i+1}</b>
            <span>${!r.enabled ? "已停用" : flowing ? "已接通" : "未接通"}</span>
            <button data-edit="toggle">${r.enabled ? "停用" : "启用"}</button>
            <button data-edit="delete">删除</button></div>
          <div class="pc-rail">${pieces.join("<em>且</em>")}<button data-edit="and">＋ 且</button>
            <div class="pc-coil"><small>─( ${output.id} )─</small>${coil}</div>
          </div><div class="pc-sentence">若 ${sentence}，则${output.name}。</div></section>`;
      }).join("") || "<p>添加一个梯级，给设备一个运转条件。</p>";
      $("pcDecision").textContent = !valid ? "至少需要一个启用的运转梯级 Q0。" :
        (result.outputs.includes("Q0") ? "接通" : "断开") + " · " + outputs[id][0] +
        (result.outputs.includes("Q1") ? "　" + outputs[id][1] : "") + "　每秒扫描 " + result.scanCost + " 点";
      $("pcDecision").classList.toggle("lit", result.outputs.includes("Q0"));
      if (!valid) {
        $("pcReport").textContent = "补全草稿后自动试跑。";
        $("pcVerdict").textContent = $("pcDiff").textContent = "";
        return;
      }
      const after = experiment(s, id, draft);
      const list = { energy: "余电", wood: "余木", burned: "烧木", timber: "采木", stone: "采石", ore: "采铁矿", iron: "出锭" };
      const first = { generator:"首次发电", logger:"首批木材", drill:"首批矿物", feeder:"首锭铁" };
      list.firstBatch = first[id];
      if (s.trace.active) list.samples = "有效读数";
      const display = (key, v) => key !== "firstBatch" ? v : v === null ? "未产出" : v + " 秒";
      const priority = s.trace.active ? ["samples", "iron"] :
        ({ generator: ["energy","burned"], logger: ["firstBatch","timber"], drill: ["ore","stone"], feeder:["iron","wood"] })[id];
      const deltas = [...new Set([...priority,...Object.keys(list)])].filter(k => baseline[k] !== after[k]);
      $("pcDiff").textContent = !deltas.length ? "本次试跑没有产出差异。可试着切换条件，观察通断。" :
        "试跑 60 秒　" + deltas.slice(0,2).map(k => list[k] + " " + display(k,baseline[k]) + " → " + display(k,after[k])).join("　");
      const report = Object.entries(list).map(([key,name]) => {
        const a = baseline[key], b = after[key];
        return `<div class="${a !== b ? "changed" : ""}"><span>${name}</span><b>${display(key,a)}</b><b>${display(key,b)}</b></div>`;
      }).join("");
      $("pcReport").innerHTML = '<div><span>60 秒</span><span>' + modeName(s.controllers[id].mode) + '</span><span>草稿</span></div>' + report;
      const verdict = x => x.shutdown ? x.elapsed + " 秒停机" : x.first && !s.trace.first ? "成功引气" : "持续供电";
      $("pcVerdict").textContent = "当前 " + verdict(baseline) + "　草稿 " + verdict(after);
    }

    const index = node => Number(node.closest("[data-i]")?.dataset.i);
    const contact = node => Number(node.closest("[data-j]")?.dataset.j);
    editor.addEventListener("change", event => {
      const el = event.target;
      if (!el.dataset.field) return;
      const order = Array.from(editor.querySelectorAll("select")).indexOf(el);
      change(() => {
        const r = draft[index(el)];
        if (el.dataset.field === "coil") r.coil = el.value;
        else r.contacts[contact(el)].pin = el.value;
      });
      editor.querySelectorAll("select")[order]?.focus();
    });
    editor.addEventListener("dragstart", e => {
      if (!e.target.closest("[data-j]")) return;
      drag = [index(e.target), contact(e.target)];
      e.dataTransfer.setData("text/plain", "contact");
    });
    editor.addEventListener("dragend", () => { drag = null; });
    editor.addEventListener("dragover", e => {
      if (drag && e.target.closest("[data-j]")) e.preventDefault();
    });
    editor.addEventListener("drop", e => {
      if (!drag || !e.target.closest("[data-j]")) return;
      e.preventDefault();
      const [from, n] = drag;
      const i = index(e.target), j = contact(e.target);
      drag = null;
      change(() => {
        draft[i].contacts.splice(j, 0, draft[from].contacts.splice(n, 1)[0]);
        if (!draft[from].contacts.length) draft.splice(from, 1);
      });
    });
    dialog.addEventListener("click", event => {
      const node = event.target.closest("[data-edit]");
      if (!node) return;
      const action = node.dataset.edit;
      if (action === "preset") {
        if (commit(id, "auto")) dialog.close();
      } else if (action === "apply") {
        try {
          if (L.installProgram(id, draft) && commit(id, "ladder")) dialog.close();
        } catch { $("pcExample").textContent = "程序保存失败，请检查本机存储空间。"; }
      } else if (action === "undo" && undo.length) {
        draft = undo.pop();
        $("pcExample").textContent = "已撤销上一步。";
        render();
      } else if (action === "example") {
        const [, hint, spec] = recipes[id][node.dataset.n];
        change(() => { draft = makeProgram(spec); }, hint);
      } else if (action === "quiet") {
        change(() => { draft = quiet(draft); }, "在每个运转梯级串入一个常闭触点。测量时断开，结束后恢复。");
      } else if (action === "basic") {
        change(() => { draft = makeProgram(["0"]); }, "只检查设备自身的需求信号。");
      } else if (action === "or") {
        change(() => {
          const r = makeProgram(["0"])[0];
          r.id = "rung-" + (1 + Math.max(0,...draft.map(row => Number(/^rung-(\d+)$/.exec(row.id)?.[1]) || 0)));
          draft.push(r);
        });
      } else {
        change(() => {
          const i = index(node), j = contact(node), r = draft[i];
          if (action === "toggle") r.enabled = !r.enabled;
          if (action === "and") r.contacts.push({ op: "XIC", pin: "I1" });
          if (action === "invert") r.contacts[j].op = r.contacts[j].op === "XIC" ? "XIO" : "XIC";
          if (action === "remove") r.contacts.splice(j, 1);
          if (action === "delete" || !r.contacts.length) draft.splice(i, 1);
        });
      }
    });
    return { open };
  }
  global.SilidoxControl = Object.freeze({ create, contexts, makeProgram, recipes, quiet, experiment, reason });
})(globalThis);
