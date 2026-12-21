// Bounded expressions and ordered state programs. This is the only executable
// representation. Neither text nor saved objects are evaluated as JavaScript.
(function productionRules(global) {
  const devices = {
    generator: { ignite: "点火发电" },
    logger: { harvest: "正常采木", express: "采木并优先快送" },
    drill: { mine: "按设定采掘", oreFirst: "采掘并优先铁矿" },
    feeder: { feed: "投入一炉" },
  };
  const numeric = {
    energy: "电量", wood: "木材", stone: "石材", ore: "铁矿", iron: "铁锭",
    returnCost: "返程耗电", reserve: "木材留量",
  };
  const flags = { away: "外出中", mining: "手采中", measuring: "测阵或引气中" };
  const local = {
    logger: { stock: "木材目标" }, generator: { threshold: "补电线" },
    feeder: { heat: "炉火剩余秒数" }, drill: { depth: "开采深度" },
  };
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const check = (ok, message) => { if (!ok) throw Error(message); };
  function schema(id) {
    check(own(devices, id), "未知设备");
    return {
      numbers: { ...numeric, ...local[id] }, flags: { ...flags },
      actions: { ...devices[id], stop: "待机" },
    };
  }

  const precedence = { "||": 1, "&&": 2, "==": 3, "!=": 3, ">": 3, ">=": 3, "<": 3, "<=": 3,
    "+": 4, "-": 4, "*": 5 };
  const aliases = { 且: "&&", 或: "||", 非: "!", "≥": ">=", "≤": "<=", "≠": "!=", "=": "==",
    "（": "(", "）": ")", 真: "true", 假: "false" };

  // Normalize the inbound tree to plain data, stripping any unknown properties.
  // Bound each expression separately so both UI and scan work have a ceiling.
  function expression(id, tree) {
    const { numbers, flags } = schema(id);
    let count = 0;
    function visit(node, depth) {
      check(depth <= 16 && ++count <= 63, "条件太复杂，请拆成多条规则");
      check(node && typeof node === "object", "条件不完整");
      const { op, value, name } = node;
      if (op === "literal") {
        check(typeof value === "boolean" || (Number.isFinite(value) && Math.abs(value) <= 1e9), "数值需在正负十亿以内");
        return [{ op, value }, typeof value];
      }
      if (op === "signal") {
        check(typeof name === "string" && (own(numbers, name) || own(flags, name)), "设备没有这个信号");
        return [{ op, name }, own(numbers, name) ? "number" : "boolean"];
      }
      const unary = op === "!" || op === "neg";
      check(typeof op === "string" && (unary || own(precedence, op)), "未知运算符");
      const [a, left] = visit(node.a, depth + 1);
      const logic = op === "!" || op === "&&" || op === "||";
      const required = logic ? "boolean" : "number";
      check(left === required, logic ? "逻辑运算需要真假条件" : "比较和算术需要数值");
      if (unary) return [{ op, a }, left];
      const [b, right] = visit(node.b, depth + 1);
      check(right === required, "运算两侧类型不一致");
      return [{ op, a, b }, precedence[op] >= 4 ? "number" : "boolean"];
    }
    const [root, type] = visit(tree, 1);
    check(type === "boolean", "条件需要返回真假，请加上比较符和数值");
    return root;
  }

  function parse(id, source) {
    const { numbers, flags } = schema(id);
    const names = new Map();
    for (const [key, name] of Object.entries({ ...numbers, ...flags })) {
      names.set(key, key);
      names.set(name, key);
    }
    check(typeof source === "string" && source.length <= 1024, "条件文本过长");
    const tokens = [];
    const re = /\s+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-zA-Z_]\w*|[\u4e00-\u9fff]+|&&|\|\||>=|<=|==|!=|./gy;
    // Split compact Chinese expressions such as 外出中且木材<6.
    const words = [...names.keys(), ...Object.keys(aliases)].sort((a,b) => b.length - a.length);
    for (const [word] of source.matchAll(re)) {
      if (!word.trim()) continue;
      if (/^[\u4e00-\u9fff]/.test(word)) {
        let rest = word;
        while (rest) {
          const key = words.find(w => rest.startsWith(w));
          check(key, "无法识别「" + rest + "」");
          tokens.push(aliases[key] || key);
          rest = rest.slice(key.length);
        }
      } else tokens.push(own(aliases, word) ? aliases[word] : word);
    }
    check(tokens.length <= 192, "条件过长");
    let i = 0;
    function read(min) {
      let a;
      const t = tokens[i++];
      if (t === "(") {
        a = read(1);
        check(tokens[i++] === ")", "缺少右括号");
      } else if (t === "!" || t === "-") {
        const arg = read(6);
        a = t === "-" && typeof arg.value === "number" ? { op: "literal", value: -arg.value } :
          { op: t === "-" ? "neg" : t, a: arg };
      } else if (t === "true" || t === "false") a = { op: "literal", value: t === "true" };
      else if (/^[.\d]/.test(t) && Number.isFinite(Number(t))) a = { op: "literal", value: Number(t) };
      else {
        check(names.has(t), t ? "无法识别「" + t + "」" : "条件未写完");
        a = { op: "signal", name: names.get(t) };
      }
      while (own(precedence, tokens[i]) && precedence[tokens[i]] >= min) {
        const op = tokens[i++];
        a = { op, a, b: read(precedence[op] + 1) };
      }
      return a;
    }
    const tree = read(1);
    check(i === tokens.length, "多余的符号「" + tokens[i] + "」");
    return expression(id, tree);
  }

  function format(node, labels = {}, min = 0) {
    const { op, a, b } = node;
    if (op === "signal") return labels[node.name] || node.name;
    if (op === "literal") return String(node.value);
    if (!b) return (op === "neg" ? "-" : "!") + format(a, labels, 6);
    const rank = precedence[op];
    const line = format(a, labels, rank) + " " + op + " " + format(b, labels, rank + 1);
    return rank < min ? "(" + line + ")" : line;
  }

  function validate(id, data) {
    const { actions } = schema(id);
    check(data?.version === 1 && data.device === id, "设备或程序版本不符");
    check(Array.isArray(data.states) && data.states.length && data.states.length <= 8, "请保留 1 到 8 个状态");
    const ids = new Set(), names = new Set();
    for (const state of data.states) {
      check(typeof state?.id === "string" && /^s\d{1,6}$/.test(state.id) && !ids.has(state.id), "无效的状态编号");
      check(typeof state.name === "string" && state.name.trim() && state.name.length <= 16 && !names.has(state.name.trim()), "状态名需唯一，长度为 1 到 16 字");
      ids.add(state.id);
      names.add(state.name.trim());
    }
    check(ids.has(data.initial), "缺少启动状态");
    const states = data.states.map(({ id: key, name, transitions, rules }) => {
      check([transitions, rules].every(rows => Array.isArray(rows) && rows.length <= 12), "每个状态最多 12 条转换和 12 条规则");
      return { id: key, name: name.trim(),
        transitions: transitions.map(({ when, to }) => {
          check(ids.has(to) && to !== key, "请选择另一个目标状态");
          return { when: expression(id, when), to };
        }),
        rules: rules.map(({ when, action }) => {
          check(typeof action === "string" && own(actions, action), "本设备无权执行该动作");
          return { when: expression(id, when), action };
        }),
      };
    });
    return { version: 1, device: id, initial: data.initial, states };
  }

  // Only validated programs reach this interpreter. Count the operations actually
  // performed, including short-circuit evaluation, for the existing energy model.
  function evaluator(inputs) {
    let cost = 0;
    function evaluate(node) {
      cost++;
      if (node.op === "literal") return node.value;
      if (node.op === "signal") return inputs[node.name];
      const a = evaluate(node.a);
      switch (node.op) {
        case "!": return !a;
        case "neg": return -a;
        case "&&": return a && evaluate(node.b);
        case "||": return a || evaluate(node.b);
        case ">": return a > evaluate(node.b);
        case "<": return a < evaluate(node.b);
        case ">=": return a >= evaluate(node.b);
        case "<=": return a <= evaluate(node.b);
        case "==": return a === evaluate(node.b);
        case "!=": return a !== evaluate(node.b);
        case "+": return a + evaluate(node.b);
        case "-": return a - evaluate(node.b);
        case "*": return a * evaluate(node.b);
      }
    }
    return { evaluate, cost: () => Math.min(1000, cost) };
  }

  function scan(program, current, inputs) {
    const { evaluate, cost } = evaluator(inputs);
    const find = key => program.states.find(s => s.id === key);
    const from = find(current) || find(program.initial);
    const transition = from.transitions.find(t => evaluate(t.when));
    const state = transition ? find(transition.to) : from;
    const hit = state.rules.findIndex(r => evaluate(r.when));
    const action = state.rules[hit]?.action || "stop";
    return { state: state.id, hit, action, on: action !== "stop",
      prefer: action === "express" || action === "oreFirst", cost: cost() };
  }

  global.SilidoxRules = Object.freeze({ schema, parse, format, validate, evaluator, scan });
})(globalThis);
