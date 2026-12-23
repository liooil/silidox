// A typed expression tree rendered as a call diagram. Edits replace a single
// subtree, then go through the same parser and validator as the text field.
(function productionGraph(global) {
  const R = global.SilidoxRules;
  const literal = value => ({ op: "literal", value });
  const operations = {
    "+": "相加 +", "-": "相减 −", "*": "相乘 ×", "/": "相除 ÷", neg: "取负",
    min: "最小值", max: "最大值", "<": "小于 <", "<=": "不高于 ≤", ">": "大于 >",
    ">=": "不低于 ≥", "==": "相等 =", "!=": "不等 ≠", "&&": "且", "||": "或", "!": "非",
  };
  const logical = op => ["&&","||","!"].includes(op);
  const numeric = op => ["+","-","*","/","min","max","neg"].includes(op);
  const display = value => value === undefined ? "未执行" : typeof value === "boolean" ?
    (value ? "真" : "假") : String(Number(value.toFixed(3)));
  const templates = [
    ["可用电量","预留","max(0, 电量 - 返程耗电 - 预留)",5],
    ["燃料安全","底线","可燃木材() >= 底线",2],
    ["矿脉收益","","铁矿单趟() * 60 / max(1, 采铁耗时())",0,"drill"],
  ];

  function create(escape) {
    const $ = name => document.getElementById("pf" + name);
    const dialog = $("Dialog");
    let cfg, spec, labels, body, defs, params, focus, examples, candidate, values;
    const fn = ref => cfg.functions.find(f => f.id === ref);
    const children = node => node.args || (node.b ? [node.a, node.b] : node.a ? [node.a] : []);
    const at = path => [...path].reduce((n,i) => children(n)[i],body);
    const format = node => R.format(node,labels,cfg.functions);
    const type = node => {
      if (node.op === "literal") return typeof node.value;
      if (node.op === "signal") return Object.hasOwn(spec.flags,node.name) ? "boolean" : "number";
      if (node.op === "call") return fn(node.ref).type;
      return numeric(node.op) || ["query","param"].includes(node.op) ? "number" : "boolean";
    };
    function options(selected) {
      const groups = new Map();
      function add(group,key,name) {
        if (!groups.has(group)) groups.set(group,[]);
        groups.get(group).push(`<option value="${escape(key)}"${key === selected ? " selected" : ""}>${escape(name)}</option>`);
      }
      // A function can change result type. Other sockets have fixed types.
      const need = focus ? type(at(focus)) : cfg.condition ? "boolean" : null;
      if (need !== "boolean") {
        add("输入","number","数值常量");
        for (const p of params || []) add("输入","param:"+p,"参数 · "+p);
        for (const [key,name] of Object.entries(spec.numbers)) add("输入","signal:"+key,name);
        for (const [key,q] of Object.entries(R.queries)) {
          if (!q.device || q.device === cfg.id) add("设备查询","query:"+key,q.label+"()");
        }
      }
      if (need !== "number") {
        add("输入","true","真");
        add("输入","false","假");
        for (const [key,name] of Object.entries(spec.flags)) {
          if (key !== "measuring" || cfg.trace || selected === "signal:measuring") add("输入","signal:"+key,name);
        }
      }
      for (const f of cfg.functions) {
        if (f.id !== cfg.definition?.id && f.devices.includes(cfg.id) && (!need || need === f.type))
          add("共享函数","call:"+f.id,f.name+"("+f.params.join(", ")+")");
      }
      for (const [op,name] of Object.entries(operations)) {
        const result = numeric(op) ? "number" : "boolean";
        if (!need || need === result) add(numeric(op) ? "算术" : logical(op) ? "逻辑" : "比较",op,name);
      }
      return [...groups].map(([group,items]) => `<optgroup label="${group}">${items.join("")}</optgroup>`).join("");
    }

    function draw(node, path, port) {
      const { op } = node;
      const sub = children(node).map((child,i) => draw(child,path+i,
        op === "call" ? fn(node.ref).params[i] : ["左","右"][i]));
      const name = op === "call" ? fn(node.ref).name + "()" :
        op === "literal" ? (values.has(node) ? "常量" : "常量 · " + format(node)) : op === "param" ? "参数 · " + node.name : operations[op] || format(node);
      return `<div class="pf-branch">
        ${sub.length ? '<div class="pf-children">' + sub.join("") + '</div>' : ""}
        <button data-node="${path}" aria-pressed="${path === focus}" title="${escape(format(node))}">
          <small>${escape(port)} · ${type(node) === "number" ? "数值" : "真假"}</small>
          <b>${escape(name)}</b><output>${display(values.get(node))}</output>
        </button></div>`;
    }

    function inspect() {
      const node = at(focus), { op } = node;
      const key = op === "literal" ? (typeof node.value === "boolean" ? String(node.value) : "number") :
        op === "call" ? "call:"+node.ref : node.name ? op+":"+node.name : op;
      $("Kind").innerHTML = options(key);
      $("Number").hidden = key !== "number";
      if (key === "number") $("Number").value = node.value;
      $("Wrap").innerHTML = type(node) === "number" ?
        '<button data-wrap="+">＋ 数值</button><button data-wrap="*">× 数值</button><button data-wrap="max">取较大值</button>' :
        '<button data-wrap="&&">＋ 且</button><button data-wrap="||">＋ 或</button><button data-wrap="!">取反</button>';
      $("Unwrap").hidden = !focus || type(node) !== type(at(focus.slice(0,-1)));
      $("Help").textContent = op === "query" ? R.queries[node.name].help : op === "call" ?
        fn(node.ref).name + " = " + format(fn(node.ref).body) : "点选节点，更换输入、运算或调用。短路跳过的分支标为「未执行」。";
    }

    function preview(redraw = true) {
      const code = $("Code").value;
      try {
        params = cfg.condition ? null : $("Params").value.trim().split(/[,，\s]+/).filter(Boolean);
        body = R.parse(cfg.id,code,cfg.functions,params);
        defs = cfg.functions;
        if (!cfg.condition) {
          const name = $("Name").value.trim();
          const next = {id:cfg.ref,name,params,body};
          defs = R.library(cfg.definition ? defs.map(f => f.id === cfg.ref ? next : f) : [...defs,next]);
          candidate = defs.find(f => f.id === cfg.ref);
        }
        // A legal expression may still conflict with another installed device.
        // Keep its nodes editable while blocking the incompatible change.
        let conflict = "";
        try { cfg.validate(defs,body); }
        catch (error) { conflict = error.message; }
        if (!at(focus)) focus = "";
        if (redraw) {
          $("Samples").innerHTML = (params || []).map((p,i) =>
            `<label>${escape(p)} <input data-sample="${i}" type="number" step="any" value="${examples[i] ?? 0}"></label>`).join("");
        }
        const bindings = new Map((params || []).map((p,i) => [p,examples[i] ?? 0]));
        values = new Map();
        const meter = R.evaluator(cfg.inputs,defs,(node,value) => values.set(node,value));
        let problem = "";
        try { meter.evaluate(body,bindings); }
        catch (error) { problem = error.message; }
        $("Tree").innerHTML = draw(body,"","输出");
        if (redraw) inspect();
        $("Result").textContent = problem || display(values.get(body));
        $("Info").textContent = (type(body) === "number" ? "数值" : "真假") +
          " · 本次 " + meter.steps() + " 步" + (cfg.condition ? "" :
          candidate.devices.length === 5 ? " · 全部设备共享" :
          candidate.devices.length === 4 ? " · 四台共享" : " · 仅当前设备");
        $("Notice").textContent = conflict || (problem ? problem + "，运行时将停止本次扫描，下一秒重试。" : "");
        $("Save").disabled = !!conflict;
        $("Tools").disabled = false;
        $("Tree").inert = false;
      } catch (error) {
        $("Save").disabled = true;
        $("Tools").disabled = true;
        $("Tree").inert = true;
        $("Result").textContent = "—";
        $("Info").textContent = "请修正表达式";
        $("Notice").textContent = error.message;
      }
    }

    function replace(path, node) {
      const copy = structuredClone(body);
      if (!path) body = node;
      else {
        const parent = [...path.slice(0,-1)].reduce((p,i) => children(p)[i],copy);
        const i = Number(path.at(-1));
        if (parent.args) parent.args[i] = node;
        else parent[i ? "b" : "a"] = node;
        body = copy;
      }
      focus = path;
      $("Code").value = format(body);
      preview();
    }
    function modify(key, wrap = false) {
      const [op,name] = key.split(":");
      const old = at(focus);
      let node;
      if (op === "number") node = literal(0);
      else if (op === "true" || op === "false") node = literal(op === "true");
      else if (op === "call") node = { op, ref:name, args:fn(name).params.map(() => literal(0)) };
      else if (name) node = { op,name };
      else {
        const required = logical(op) ? "boolean" : "number";
        const existing = !wrap && operations[old.op] && type(old) === (numeric(op) ? "number" : "boolean") ?
          children(old) : [];
        const take = (i, fallback) => existing[i] && type(existing[i]) === required ? existing[i] : fallback;
        node = { op, a: take(0,type(old) === required ? old : required === "boolean" ? literal(true) : {op:"signal",name:"energy"}) };
        if (!["!","neg"].includes(op)) node.b = take(1,literal(logical(op) ? true : 1));
      }
      replace(focus,node);
    }
    function loadTemplate(i) {
      const [name,arg,code,value] = templates[i];
      $("Name").value = name;
      $("Params").value = arg;
      $("Code").value = code;
      examples = [value];
      focus = "";
      preview();
    }
    function open(config) {
      cfg = config;
      spec = R.schema(cfg.id);
      labels = { ...spec.numbers,...spec.flags };
      const f = cfg.definition;
      let n = 0;
      while (fn("f"+n)) n++;
      cfg.ref = f?.id || "f"+n;
      $("Title").textContent = cfg.condition ? "条件调用图" : f ? "编辑共享函数" : "创建共享函数";
      $("Signature").hidden = !!cfg.condition;
      $("Remove").hidden = !f;
      $("Templates").innerHTML = cfg.condition || f ? "" : templates.map(([name,,,,device],i) =>
        device && device !== cfg.id ? "" : `<button data-example="${i}">${name}</button>`).join("");
      $("Templates").hidden = !!(cfg.condition || f);
      $("Scope").textContent = cfg.condition ? "保存后返回规则草稿" : "应用程序后，同档引用此函数的设备会一起更新";
      examples = [];
      focus = "";
      $("Tree").replaceChildren();
      if (cfg.condition || f) {
        $("Name").value = f?.name || "";
        $("Params").value = f?.params.join(", ") || "";
        $("Code").value = format(cfg.condition || f.body);
        preview();
      } else {
        $("Name").value = "函数"+(n+1);
        $("Params").value = "";
        $("Code").value = "电量";
        preview();
      }
      dialog.showModal();
      dialog.scrollTop = 0;
      $("Canvas").scrollLeft = $("Canvas").scrollWidth;
      $("Canvas").scrollTop = 0;
      if (!cfg.condition && !f) $("Name").select();
    }

    for (const key of ["Name","Params","Code"]) $(key).addEventListener("input", () => {
      focus = "";
      preview();
    });
    $("Samples").addEventListener("input", e => {
      examples[e.target.dataset.sample] = e.target.valueAsNumber;
      preview(false);
    });
    $("Kind").addEventListener("change", e => modify(e.target.value));
    $("Number").addEventListener("input", e => {
      const v = e.target.valueAsNumber;
      if (!Number.isFinite(v) || Math.abs(v) > 1e9) {
        $("Notice").textContent = "请填写有效数值，范围为正负十亿以内";
        $("Save").disabled = true;
        return;
      }
      at(focus).value = v;
      $("Code").value = format(body);
      preview(false);
    });
    dialog.addEventListener("click", e => {
      const el = e.target.closest("button");
      if (!el || el.disabled) return;
      const { node, wrap, example } = el.dataset;
      if (node !== undefined) {
        focus = node;
        for (const btn of $("Tree").querySelectorAll("button")) btn.setAttribute("aria-pressed",btn === el);
        inspect();
      } else if (wrap) modify(wrap,true);
      else if (example !== undefined) loadTemplate(example);
      else if (el === $("Unwrap")) replace(focus.slice(0,-1),at(focus));
      else if (el === $("Cancel")) dialog.close();
      else if (el === $("Save") || el === $("Remove")) {
        try {
          const next = el === $("Remove") ? R.library(cfg.functions.filter(f => f.id !== cfg.ref)) : defs;
          cfg.validate(next,body);
          cfg.save(next,body);
          dialog.close();
        } catch (error) { $("Notice").textContent = error.message; }
      }
    });
    return { open };
  }
  global.SilidoxProductionGraph = Object.freeze({ create });
})(globalThis);
