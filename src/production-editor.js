// Natural-language rows and text edit the same expression nodes. The only
// mutable program here is the draft. Installation goes through the simulation.
(function productionEditor(global) {
  const R = global.SilidoxRules, C = global.SilidoxControl, S = global.SilidoxProduction;
  const P = global.SilidoxData.PRODUCTION;
  const W = global.SilidoxWorkshop;
  const drawings = Object.fromEntries(Object.entries(P.workshop.drawings).map(([key,v]) => [key,v.name]));
  const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const operators = { "<": "<", "<=": "≤", "==": "=", "!=": "≠", ">=": "≥", ">": ">" };
  const select = (field, label, options, value) =>
    `<select data-field="${field}" aria-label="${label}">${Object.entries(options).map(([key, text]) =>
      `<option value="${escape(key)}"${key === value ? " selected" : ""}>${escape(text)}</option>`).join("")}</select>`;
  const button = (action, title, disabled = false, label = title) =>
    `<button data-edit="${action}" title="${label}" aria-label="${label}"${disabled ? " disabled" : ""}>${title}</button>`;
  const literal = value => ({ op: "literal", value });
  const signal = name => ({ op: "signal", name });
  const logical = node => node.op === "&&" || node.op === "||";
  const leaf = (tree, path) => [...path].reduce((node, part) => node[part], tree);
  function replace(row, path, node) {
    if (!path) row.when = node;
    else leaf(row.when, path.slice(0,-1))[path.at(-1)] = node;
  }

  function create({ getState, storageKey, commit }) {
    const $ = key => document.getElementById(key);
    const dialog = $("pControl"), editor = $("pcEditor");
    const ladder = global.SilidoxLadder;
    ladder.init(null, { contexts: C.contexts, storageKey, programId: "generator" });
    const graph = global.SilidoxProductionGraph.create(escape);
    let id, spec, labels, functions, draft, selected, examples, baseline, undo, textRow, editing, invalid;
    let unit, ref, programName;
    const target = () => ({ unit, ref, name: programName.trim() });
    const isBot = () => id === "woodbot";
    const active = () => draft.states.find(st => st.id === selected);
    const nameOf = key => draft.states.find(st => st.id === key).name;
    const showHint = hint => { $("pcExample").textContent = hint; };

    function open(machine, builder, fresh = false) {
      id = machine;
      unit = builder;
      spec = R.schema(id);
      labels = { ...spec.numbers, ...spec.flags };
      const s = getState(), bot = W.botAt(s, unit);
      ref = bot && !fresh ? bot.program : "";
      const entry = W.find(s, ref);
      const saved = isBot() ? entry?.code : s.programs[id], old = ladder.exportPrograms()[id];
      $("pcProgram").hidden = !isBot();
      dialog.querySelector('[data-edit="preset"]').hidden = isBot();
      $("pcTemplates").parentElement.hidden = isBot();
      let n = 1;
      while (s.workshop.programs.some(p => p.name === "工序 " + n)) n++;
      programName = entry?.name || "工序 " + n;
      examples = C.examples(id);
      baseline = C.experiment(s, id, null, null, target());
      functions = R.library(s.functions);
      draft = saved ? R.validate(id, saved, functions) : C.basic(id);
      showHint(saved ? "正在编辑已保存的程序。关闭会放弃本次改动。" : isBot() ?
        "木机按本机余电和库存作业。试跑会保留已经开始的工单。" : examples[0].hint + " 点上方方案试跑。");
      if (!saved && old?.length) {
        try {
          draft = C.fromLadder(id, old);
          showHint("已将旧梯形图读成规则。应用后切换到新程序，保留旧档。");
        } catch { showHint("旧程序超出规则编辑器限制，已打开基础草稿。关闭可继续使用原程序。"); }
      }
      selected = saved && C.mode(s,id,unit) === "rules" ? C.current(s,id,unit).id : draft.initial;
      undo = [];
      $("pcTitle").textContent = (isBot() ? W.name(unit) : P.recipes[id].name) + " · 状态与规则";
      $("pcTemplates").innerHTML = examples.map(({ name }, i) =>
        `<button data-edit="example" data-n="${i}">${name}</button>`).join("") +
        (["drill","feeder"].includes(id) && s.trace.path ? button("quiet", "测阵时暂停") : "");
      $("pcGate").textContent = C.gates[id];
      render();
      dialog.showModal();
      dialog.scrollTop = 0;
    }

    function functionNames(current, numbersOnly = false) {
      return Object.fromEntries(functions
        .filter(f => f.devices.includes(id) && (!numbersOnly || f.type === "number"))
        .map(f => [f.id, current?.ref === f.id ? R.format(current,labels,functions) :
          f.name + "(" + f.params.join(", ") + ")"]));
    }
    function source(key) {
      const f = functions.find(item => item.id === key);
      return f ? { op: "call", ref: f.id, args: f.params.map(() => literal(0)) } : signal(key);
    }
    const sourceKey = node => node.op === "call" ? node.ref : node.op === "signal" ? node.name : "";
    function renderLibrary() {
      const chips = functions.map(f => {
        const permitted = f.devices.includes(id);
        const name = f.name + "(" + f.params.join(", ") + ")";
        const scope = permitted ? "" : f.devices.length === 4 ? " · 限营地设备" :
          " · 限" + (P.recipes[f.devices[0]]?.name || "木机");
        return `<button data-edit="function" data-ref="${f.id}" ${permitted ? "" : "disabled"}
          title="${escape(permitted ? R.format(f.body, labels, functions) : scope)}">${escape(name + scope)}</button>`;
      });
      const changed = JSON.stringify(functions) !== JSON.stringify(getState().functions);
      $("pcLibrary").innerHTML = "<b>共享函数</b>" + chips.join("") + button("function","＋ 新建函数",functions.length >= 16) +
        `<small>${changed ? "应用时同步更新引用它的设备。 " : ""}${functions.length ?
          "在条件信号中选函数，点「函数图」填入参数。默认参数为 0。" : "把常用计算做成信号，供规则和状态转换调用。"}</small>`;
    }
    function showGraph(row, ref) {
      graph.open({
        id, functions, definition: functions.find(f => f.id === ref), condition: row?.when,
        inputs: S.inputs(getState(),id,unit), trace: !!getState().trace.path,
        validate(next, body) {
          if (!row) return S.prepareInstall(getState(), id, draft, next, ref);
          const test = { ...draft, states: draft.states.map(state => {
            const replaceRow = item => item === row ? { ...item, when:body } : item;
            return { ...state, transitions:state.transitions.map(replaceRow), rules:state.rules.map(replaceRow) };
          }) };
          R.validate(id, test, next);
        },
        save(next, body) {
          change(() => {
            functions = next;
            if (row) row.when = body;
          }, row ? "已更新条件，试跑使用新的调用结果。" : "已更新共享函数草稿。应用并接管后生效。");
        },
      });
    }

    // A nested boolean expression keeps its exact grouping. Arithmetic and
    // uncommon subtrees stay editable via the row's text field.
    function condition(node, path = "") {
      const { op, a, b } = node;
      if (logical(node)) {
        const parts = condition(a, path + "a") +
          `<span data-path="${path}">${select("join", "连接条件", { "&&": "且", "||": "或" }, op)}</span>` +
          condition(b, path + "b");
        return path ? `<span class="pc-group">${parts}</span>` : parts;
      }
      const choices = { always: "始终", never: "永不", ...functionNames(op === "!" || b ? a : node), ...labels };
      if (!getState().trace.path && !R.format(node, {}, functions).includes("measuring")) delete choices.measuring;
      let key, detail = "";
      if (op === "literal") key = node.value ? "always" : "never";
      else if (sourceKey(node) || (op === "!" && sourceKey(a))) {
        key = sourceKey(a || node);
        detail = select("flag", "是否成立", { yes: "是", no: "否" }, a ? "no" : "yes");
      } else if (Object.hasOwn(operators, op) && sourceKey(a) && (b.op === "literal" || sourceKey(b))) {
        key = sourceKey(a);
        detail = select("operator", "比较方式", operators, op);
        const compare = select("operand", "比较对象", { value: "数值", ...functionNames(b,true), ...spec.numbers }, sourceKey(b) || "value");
        detail += b.op === "literal" ?
          `<input type="number" step="any" aria-label="比较数值" data-field="number" value="${b.value}">${compare}` : compare;
      }
      const content = key ? select("signal", "条件信号", choices, key) + detail :
        `<button data-edit="text" title="编辑表达式">${escape(R.format(node, labels, functions))}</button>`;
      return `<span class="pc-atom" data-path="${path}">${content}${path ? button("remove", "×", false, "删除条件") : ""}</span>`;
    }

    function rowHtml(row, kind, i, count) {
      const transition = kind === "transitions";
      const targets = Object.fromEntries(draft.states.filter(st => st.id !== selected).map(st => [st.id, st.name]));
      const result = transition ? "转到 " + select("to", "切换到", targets, row.to) :
        "就 " + select("action", "执行动作", spec.actions, row.action) +
          (row.action === "assemble" ? select("drawing", "装配图纸", drawings, row.drawing) : "");
      const text = R.format(row.when, labels, functions);
      const details = textRow === row ?
        `<div class="pc-expression">
          <input data-field="expression" aria-label="文本条件" maxlength="2048" spellcheck="false" value="${escape(text)}">
          <small>例如　${isBot() ? "石材 &lt; 4 且 电量 ≥ 8" : "木材 &lt; 6 或 (外出中 且 电量 &lt; 返程耗电 + 20)"}　·　支持 + - * /、min、max 和函数调用</small>
          <small>${Object.values(labels).filter(n => getState().trace.path || n !== labels.measuring).join("　")}</small>
        </div>` :
        `<div class="pc-if">当 ${condition(row.when)} ${button("and", "＋ 且")}${button("or", "＋ 或")}</div>`;
      return `<section data-kind="${kind}" data-i="${i}" class="pc-row">
        <div class="pc-rowhead"><b>${transition ? "转换" : "规则"} ${i+1}</b><span class="pc-match"></span>
          ${button("graph", "函数图")}
          ${button("text", textRow === row ? "返回规则" : "文本")}
          ${button("up", "↑", !i, "提高优先级") + button("down", "↓", i === count - 1, "降低优先级") + button("delete", "删除")}
        </div>${details}<div class="pc-then">↳ ${result}</div><div class="pc-calls"></div></section>`;
    }

    function render(text = null) {
      $("pcProgramName").value = programName;
      renderLibrary();
      textRow = text;
      invalid = editing = null;
      const state = active();
      const tabs = draft.states.map(st =>
        `<button data-edit="state" data-state="${st.id}" aria-pressed="${st.id === selected}">${st.id === draft.initial ? "起 · " : ""}${escape(st.name)}</button>`);
      const rows = (kind, title, action) => {
        const items = state[kind];
        return `<div class="pc-list"><b>${title}</b>
            ${button(action, "＋ " + (kind === "rules" ? "规则" : "转换"), items.length >= 12 || (kind === "transitions" && draft.states.length === 1))}</div>` +
          (items.map((row,i) => rowHtml(row, kind, i, items.length)).join("") ||
           `<small>${kind === "rules" ? "没有运行规则，设备待机。" : draft.states.length === 1 ? "新建第二个状态，就可以设置切换条件。" : "没有转换条件，进入后将保持这个状态。"}</small>`);
      };
      const linked = draft.states.some(st => st.transitions.some(t => t.to === selected));
      const missing = !linked && selected !== draft.initial;
      editor.innerHTML = `<div class="pc-tools pc-tabs">${tabs.join("")}${button("new", "＋ 状态", tabs.length >= 8)}</div>
        <div class="pc-tools pc-name"><label>状态名 <input aria-label="状态名" data-field="name" maxlength="16" value="${escape(state.name)}"></label>
          ${button("initial", "设为启动", selected === draft.initial)}
          ${button("drop", "删除状态", tabs.length === 1 || linked, linked ? "先删除指向此状态的转换" : "删除状态")}
        </div>
        ${missing ? '<div class="pc-missing">还没有转换能进入这个状态。' +
          button("connect", "从启动状态转入") + '</div>' : ""}
        ${rows("transitions", "先判断是否切换", "transition")}
        ${rows("rules", "按优先级执行", "rule")}`;
      update();
    }
    function report(after) {
      const s = getState();
      const list = { energy: "余电", wood: "余木", burned: "烧木", timber: "采木", stone: "采石",
        ...(isBot() ? { stoneLeft:"余石", completed:"装配" } : { ore: "采铁矿", iron: "出锭" }) };
      list.firstBatch = { generator:"首次发电", logger:"首批木材", drill:"首批矿物", feeder:"首锭铁", woodbot:"首单完成" }[id];
      if (!isBot() && s.trace.active) list.samples = "有效读数";
      const display = (key, v) => key !== "firstBatch" ? v : v === null ? "未产出" : v + " 秒";
      const priority = isBot() ? ["completed", "timber", "stone"] : s.trace.active ? ["samples", "iron"] :
        ({ generator: ["energy","burned"], logger: ["firstBatch","timber"], drill: ["ore","stone"], feeder:["iron","wood"] })[id];
      const keys = [...new Set([...priority, ...Object.keys(list)])];
      const deltas = keys.filter(k => baseline[k] !== after[k]);
      $("pcDiff").textContent = !deltas.length ? "60 秒内产出相同。试试改变条件，观察试跑的状态变化。" :
        "试跑 60 秒　" + deltas.slice(0,2).map(k => list[k] + " " + display(k,baseline[k]) + " → " + display(k,after[k])).join("　");
      const table = keys.map(key => {
        const a = baseline[key], b = after[key];
        return `<div class="${a !== b ? "changed" : ""}"><span>${list[key]}</span><b>${display(key,a)}</b><b>${display(key,b)}</b></div>`;
      }).join("");
      $("pcReport").innerHTML = '<div><span>指标</span><span>' + C.modeName(C.mode(s,id,unit)) + '</span><span>草稿</span></div>' + table;
      const verdict = x => x.fault ? x.fault + "，该次待机" : x.shutdown ? x.elapsed + " 秒停机" : isBot() ? x.status : x.first && !s.trace.first ? "成功引气" : "持续供电";
      $("pcVerdict").textContent = "当前 " + verdict(baseline) + "　草稿 " + verdict(after);
      $("pcTimeline").innerHTML = "<b>草稿状态变化</b>" + after.timeline.map(t =>
        `<div><time>${t.time}s</time>${escape(t.name)}</div>`).join("");
    }

    function update(error = "") {
      const s = getState(), mode = C.mode(s,id,unit), inputs = S.inputs(s, id, unit);
      if (!error && isBot() && (!target().name || s.workshop.programs.some(p => p.id !== ref && p.name === target().name)))
        error = "请填写不重名的程序名";
      $("pcCurrent").textContent = "当前 · " + (mode === "rules" ? C.current(s,id,unit).name : C.modeName(mode));
      $("pcSignals").textContent = Object.entries(inputs)
        .filter(([key]) => key !== "measuring" || s.trace.path)
        .map(([key, v]) => typeof v === "boolean" ? (v ? labels[key] : "") : labels[key] + " " + Number(v.toFixed(2)))
        .filter(Boolean).join("　");
      $("pcUndo").disabled = !undo.length;
      $("pcProgramName").disabled = !!invalid;
      $("pcStart").textContent = "从「" + nameOf(draft.initial) + "」启动";
      $("pcDiff").classList.toggle("pc-error", !!error);
      editor.querySelector(".pc-problem")?.remove();
      if (error && invalid) {
        const message = document.createElement("div");
        message.className = "pc-problem";
        message.textContent = error;
        invalid.closest(".pc-row,.pc-name").append(message);
      }
      $("pcApply").disabled = !!error;
      if (error) {
        $("pcDiff").textContent = error;
        $("pcReport").textContent = "修正条件后自动试跑。";
        for (const el of editor.querySelectorAll(".pc-row")) {
          el.classList.remove("connected");
          el.querySelector(".pc-match").textContent = "";
          el.querySelector(".pc-calls").textContent = "";
        }
        for (const key of ["pcTimeline","pcVerdict","pcDecision"]) $(key).textContent = "";
        return;
      }
      const matched = new Set();
      for (const el of editor.querySelectorAll(".pc-row")) {
        const { kind, i } = el.dataset;
        const calls = [], seen = new Set();
        const { evaluate } = R.evaluator(inputs, functions, (node, value) => {
          if (node.op === "call" && calls.length < 6) {
            seen.add(node);
            const result = typeof value === "boolean" ? (value ? "真" : "假") : Number(value.toFixed(3));
            calls.push(R.format(node, labels, functions) + " = " + result);
          }
        });
        let pass = false;
        try { pass = evaluate(active()[kind][i].when); }
        catch (error) { calls.push(error.message); }
        function skippedCalls(node) {
          if (!node || calls.length >= 6) return;
          if (node.op === "call") {
            if (!seen.has(node)) calls.push(R.format(node, labels, functions) + " · 短路未执行");
            return;
          }
          skippedCalls(node.a);
          skippedCalls(node.b);
        }
        skippedCalls(active()[kind][i].when);
        el.querySelector(".pc-calls").textContent = calls.join("　");
        const skipped = kind === "rules" && matched.has("transitions");
        const hit = pass && !skipped && !matched.has(kind);
        el.querySelector(".pc-match").textContent = skipped ? "先切换，跳过此行" : !pass ? "不满足" : hit ? "首条满足" : "优先级靠后";
        el.classList.toggle("connected", hit);
        if (hit) matched.add(kind);
      }
      const result = R.scan(draft, draft.initial, inputs, functions);
      const nextState = draft.states.find(st => st.id === result.state);
      $("pcDecision").textContent = "按当前信号启动 → " + nextState.name + " · " + (result.fault || C.describe(id, nextState, result.hit));
      report(C.experiment(s, id, draft, functions, target()));
    }

    function remember() {
      if (undo.length >= 50) undo.shift();
      undo.push({ draft: structuredClone(draft), functions, selected, programName });
    }
    function restoreSnapshot() {
      ({ draft, functions, selected, programName } = undo.pop());
    }
    function change(fn, hint) {
      remember();
      try {
        fn();
        S.prepareInstall(getState(), id, draft, functions, ref);
      } catch (error) {
        restoreSnapshot();
        hint = error.message;
      }
      showHint(hint || "草稿已更新。关闭放弃修改，应用后从启动状态运行。");
      render();
    }
    function rowOf(el) {
      const data = el.closest(".pc-row")?.dataset;
      if (data) return active()[data.kind][data.i];
    }

    // Keep the caret and partial numeric input intact during live comparisons.
    // An unfinished edit blocks application and can always be undone.
    $("pcProgramName").addEventListener("input", ({ target: el }) => {
      if (editing !== el) { remember(); editing = el; }
      programName = el.value;
      update();
    });
    $("pcProgramName").addEventListener("blur", () => { editing = null; });
    editor.addEventListener("input", event => {
      const el = event.target, field = el.dataset.field;
      if (el.tagName !== "INPUT" || !field || (invalid && invalid !== el)) return;
      if (editing !== el) { remember(); editing = el; }
      try {
        if (field === "name") active().name = el.value;
        else if (field === "expression") rowOf(el).when = R.parse(id, el.value, functions);
        else {
          const n = el.valueAsNumber;
          if (!Number.isFinite(n)) throw Error("请填入比较数值");
          leaf(rowOf(el).when, el.closest("[data-path]").dataset.path).b = literal(n);
        }
        S.prepareInstall(getState(), id, draft, functions, ref);
        invalid = null;
        el.removeAttribute("aria-invalid");
        if (field === "name") editor.querySelector('[aria-pressed="true"]').textContent =
          (selected === draft.initial ? "起 · " : "") + active().name;
        update();
      } catch (error) {
        invalid = el;
        el.setAttribute("aria-invalid", "true");
        update(error.message);
      }
      for (const other of editor.querySelectorAll("input,select")) other.disabled = !!invalid && other !== el;
    });

    editor.addEventListener("change", event => {
      const el = event.target, field = el.dataset.field, value = el.value;
      if (el.tagName !== "SELECT" || !field || invalid) return;
      const row = rowOf(el);
      change(() => {
        if (field === "action") {
          row.action = value;
          if (value === "assemble") row.drawing = "frame";
          else delete row.drawing;
          return;
        }
        if (field === "drawing" || field === "to") { row[field] = value; return; }
        const path = el.closest("[data-path]").dataset.path;
        const node = leaf(row.when, path);
        if (field === "join" || field === "operator") node.op = value;
        if (field === "operand") node.b = value === "value" ? literal(0) : source(value);
        if (field === "flag") {
          const flag = node.a || node;
          replace(row, path, value === "yes" ? flag : { op: "!", a: flag });
        }
        if (field === "signal") {
          let next;
          if (value === "always" || value === "never") next = literal(value === "always");
          else if (Object.hasOwn(spec.flags, value) || functions.some(f => f.id === value && f.type === "boolean")) next = source(value);
          else next = { op: node.b ? node.op : ">=", a: source(value), b: node.b || literal(1) };
          replace(row, path, next);
        }
      });
    });

    dialog.addEventListener("click", event => {
      const el = event.target.closest("[data-edit]");
      if (!el || el.disabled) return;
      const action = el.dataset.edit;
      if (action === "undo" && undo.length) {
        restoreSnapshot();
        showHint("已撤销上一步。");
        return render();
      }
      if (invalid) return invalid.focus();
      if (action === "apply" || action === "preset") {
        if (commit(id, action === "apply" ? draft : null, functions, target())) dialog.close();
        return;
      }
      if (action === "state") { selected = el.dataset.state; return render(); }
      const row = rowOf(el), state = active();
      if (action === "function" || action === "graph") return showGraph(row, el.dataset.ref);
      if (action === "text") {
        render(textRow === row ? null : row);
        editor.querySelector('[data-field="expression"]')?.focus();
        return;
      }
      if (action === "example" || action === "basic") {
        const example = examples[el.dataset.n];
        return change(() => {
          draft = example ? example.make() : C.basic(id);
          selected = draft.initial;
        }, example?.hint || "已恢复设备的基础需求条件。");
      }
      if (action === "quiet") return change(() => { draft = C.addQuiet(draft, functions); },
        "已在每个状态的首行加入测阵待机。测量结束后自动恢复。");
      change(() => {
        if (action === "new") {
          let n = 1;
          while (draft.states.some(st => st.id === "s" + n || st.name === "状态 " + n)) n++;
          selected = "s" + n;
          draft.states.push({ id: selected, name: "状态 " + n, transitions: [], rules: [] });
        }
        if (action === "initial") draft.initial = selected;
        if (action === "drop") {
          draft.states = draft.states.filter(st => st !== state);
          if (selected === draft.initial) draft.initial = draft.states[0].id;
          selected = draft.initial;
        }
        if (action === "connect") {
          selected = draft.initial;
          active().transitions.push({ when: R.parse(id, C.demandText[id]), to: state.id });
        }
        if (action === "transition") state.transitions.push({ when: R.parse(id, C.demandText[id]),
          to: draft.states.find(st => st !== state).id });
        if (action === "rule") state.rules.push({ when: literal(true), action: Object.keys(spec.actions)[0] });
        if (!row) return;
        const { kind, i } = el.closest(".pc-row").dataset;
        const rows = state[kind], pos = Number(i);
        if (action === "delete") rows.splice(pos, 1);
        if (action === "up" || action === "down") {
          rows.splice(pos, 1);
          rows.splice(pos + (action === "up" ? -1 : 1), 0, row);
        }
        if (action === "and" || action === "or") {
          row.when = { op: action === "and" ? "&&" : "||", a: row.when, b: R.parse(id, isBot() ? "energy >= 8" : "energy >= 25") };
        }
        if (action === "remove") {
          const path = el.closest("[data-path]").dataset.path;
          const parent = path.slice(0,-1);
          replace(row, parent, leaf(row.when, parent)[path.at(-1) === "a" ? "b" : "a"]);
        }
      });
      if (action === "new") editor.querySelector('[data-field="name"]').select();
    });
    return { open };
  }
  global.SilidoxProductionEditor = Object.freeze({ create });
})(globalThis);
