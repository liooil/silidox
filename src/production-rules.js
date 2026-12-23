// Bounded expressions and ordered state programs. This is the only executable
// representation. Neither text nor saved objects are evaluated as JavaScript.
(function productionRules(global) {
  const devices = {
    generator: { ignite: "点火发电" },
    logger: { harvest: "正常采木", express: "采木并优先快送" },
    drill: { mine: "按设定采掘", oreFirst: "采掘并优先铁矿" },
    feeder: { feed: "投入一炉" },
    woodbot: { gatherWood: "采木", gatherStone: "采石", refuel: "烧木补能",
      unloadWood: "交付木材", unloadStone: "交付石材", assemble: "装配" },
  };
  const numeric = {
    energy: "电量", wood: "木材", stone: "石材", ore: "铁矿", iron: "铁锭",
    returnCost: "返程耗电", reserve: "木材留量",
  };
  const flags = { away: "外出中", mining: "手采中", measuring: "测阵或引气中" };
  const local = {
    logger: { stock: "木材目标" }, generator: { threshold: "补电线" },
    feeder: { heat: "炉火剩余秒数" }, drill: { depth: "开采深度" },
    woodbot: { woodCost: "采木耗电", frame: "机架", completed: "装配次数", unit: "机号" },
  };
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const check = (ok, message) => { if (!ok) throw Error(message); };
  function schema(id) {
    check(own(devices, id), "未知设备");
    const numbers = { ...numeric, ...local[id] };
    if (id === "woodbot") {
      delete numbers.ore;
      delete numbers.iron;
      delete numbers.reserve;
    }
    return {
      numbers, flags: id === "woodbot" ? {} : { ...flags },
      actions: { ...devices[id], stop: "待机" },
    };
  }

  const precedence = { "||": 1, "&&": 2, "==": 3, "!=": 3, ">": 3, ">=": 3, "<": 3, "<=": 3,
    "+": 4, "-": 4, "*": 5, "/": 5 };
  const aliases = { 且: "&&", 或: "||", 非: "!", "≥": ">=", "≤": "<=", "≠": "!=", "=": "==",
    "（": "(", "）": ")", "，": ",", 真: "true", 假: "false", 最小值: "min", 最大值: "max" };
  const queries = {
    fuel: { label: "可燃木材", help: "木材减去留量，最低为 0" },
    gap: { label: "满电缺口", help: "充满电池还差多少电" },
    oreBatch: { label: "铁矿单趟", device: "drill", help: "当前可装下的最优铁矿单趟产量，无矿时为 0" },
    oreSeconds: { label: "采铁耗时", device: "drill", help: "同一矿脉开采与往返秒数，无矿时为 0" },
  };
  const allDevices = Object.keys(devices);
  const signals = Object.assign({}, numeric, flags, ...Object.values(local));
  const signalDevices = new Map(Object.keys(signals).map(name => [name, allDevices.filter(id => {
    const spec = schema(id);
    return own(spec.numbers, name) || own(spec.flags, name);
  })]));
  // Names valid in v1 saves must remain valid. A function is distinguished by
  // parentheses, and a parameter already takes precedence over a signal.
  const original = Object.assign({}, numeric, flags, local.logger, local.generator, local.feeder, local.drill);
  const reserved = new Set([...Object.keys(original), ...Object.values(original), ...Object.keys(aliases),
    ...Object.keys(queries), ...Object.values(queries).map(q => q.label), "min", "max", "true", "false",
    ...Object.getOwnPropertyNames(Object.prototype), "prototype", "eval", "Function"]);
  const budget = 2048;
  const identifier = name => typeof name === "string" && /^[a-zA-Z_\u4e00-\u9fff][\w\u4e00-\u9fff]{0,15}$/.test(name)
    && !reserved.has(name);
  function parameters(params) {
    check(Array.isArray(params) && params.length <= 4 && new Set(params).size === params.length &&
      params.every(identifier), "最多 4 个数值参数，名称需唯一且不能与系统信号重名");
  }

  // Rebuild plain data. Count a callee's expanded cost at every use, without
  // actually expanding the DAG. A wrapper inherits all device restrictions.
  function analyze(id, tree, params, resolve) {
    let cost = 0, count = 0, depth = 0, allowed = allDevices;
    function restrict(list) {
      allowed = allowed.filter(device => list.includes(device));
      check(allowed.length && (!id || allowed.includes(id)), "本设备无权读取该信号或调用该函数");
    }
    function visit(node, level) {
      check(level <= 16 && ++count <= 63, "表达式过于复杂，请拆成函数");
      cost++;
      check(node && typeof node === "object", "条件不完整");
      const { op, value, name } = node;
      if (op === "literal") {
        check(typeof value === "boolean" || (Number.isFinite(value) && Math.abs(value) <= 1e9), "数值需在正负十亿以内");
        return [{ op, value }, typeof value];
      }
      if (op === "signal") {
        check(typeof name === "string" && own(signals, name), "未知信号");
        restrict(signalDevices.get(name));
        return [{ op, name }, own(flags, name) ? "boolean" : "number"];
      }
      if (op === "param") {
        check(params.includes(name), "参数未定义");
        return [{ op, name }, "number"];
      }
      if (op === "query") {
        check(typeof name === "string" && own(queries, name), "未知设备查询");
        if (queries[name].device) restrict([queries[name].device]);
        return [{ op, name }, "number"];
      }
      if (op === "call") {
        const fn = resolve(node.ref);
        check(fn, "找不到被调用的函数，可能仍有设备或其他函数在引用它");
        restrict(fn.devices);
        depth = Math.max(depth, fn.depth);
        cost += fn.cost;
        check(Array.isArray(node.args) && node.args.length === fn.params.length,
          fn.name + " 需要 " + fn.params.length + " 个数值参数");
        const args = Array.from(node.args, arg => {
          const [child, type] = visit(arg, level + 1);
          check(type === "number", fn.name + " 只接受数值参数");
          return child;
        });
        return [{ op, ref: fn.id, args }, fn.type];
      }
      const unary = op === "!" || op === "neg";
      check(typeof op === "string" && (unary || op === "min" || op === "max" || own(precedence, op)), "未知运算符");
      const [a, left] = visit(node.a, level + 1);
      const logic = op === "!" || op === "&&" || op === "||";
      const required = logic ? "boolean" : "number";
      check(left === required, logic ? "逻辑运算需要真假条件" : "比较和算术需要数值");
      if (unary) return [{ op, a }, left];
      const [b, right] = visit(node.b, level + 1);
      check(right === required, "运算两侧类型不一致");
      return [{ op, a, b }, precedence[op] <= 3 ? "boolean" : "number"];
    }
    const [body, type] = visit(tree, 1);
    check(cost <= budget, "表达式超出求值预算");
    return { body, type, cost, depth, devices: allowed };
  }

  // Function ids are stable across renaming. Only the AST and signature are
  // authoritative, never the inferred metadata supplied by a save.
  function library(defs = []) {
    check(Array.isArray(defs) && defs.length <= 16, "最多 16 个共享函数");
    const entries = new Map(), names = new Set(), pending = new Set(), compiled = new Map();
    for (const fn of defs) {
      check(typeof fn?.id === "string" && /^f\d{1,6}$/.test(fn.id) && !entries.has(fn.id), "无效的函数编号");
      check(identifier(fn.name) && !names.has(fn.name), "函数名需唯一，限 1 到 16 个汉字、字母、数字或下划线，不能以数字开头或使用保留字");
      parameters(fn.params);
      entries.set(fn.id, fn);
      names.add(fn.name);
    }
    function resolve(ref) {
      if (compiled.has(ref)) return compiled.get(ref);
      const fn = entries.get(ref);
      if (!fn) return;
      check(!pending.has(ref), "函数之间不能递归调用");
      pending.add(ref);
      const result = analyze(null, fn.body, fn.params, resolve);
      check(++result.depth <= 6 && result.cost <= 512, "函数超出深度或求值预算");
      const entry = { id: ref, name: fn.name, params: [...fn.params], ...result };
      compiled.set(ref, entry);
      pending.delete(ref);
      return entry;
    }
    return Array.from(entries.keys(), resolve);
  }

  function expression(id, tree, functions, params = null) {
    const result = analyze(id, tree, params || [], ref => functions.find(f => f.id === ref));
    check(params || result.type === "boolean", "条件需要返回真假，请加上比较符和数值");
    return result;
  }

  function parse(id, source, functions = [], params = null) {
    const { numbers, flags } = schema(id);
    functions = library(functions);
    if (params) parameters(params);
    const names = new Map();
    for (const [key, name] of Object.entries({ ...numbers, ...flags })) {
      names.set(key, key);
      names.set(name, key);
    }
    const calls = new Map(functions.map(fn => [fn.name, fn]));
    const reads = new Map(Object.entries(queries).flatMap(([key, q]) => [[key,key],[q.label,key]]));
    check(typeof source === "string" && source.length <= 2048, "条件文本过长");
    const tokens = [];
    const re = /\s+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-zA-Z_\u4e00-\u9fff][\w\u4e00-\u9fff]*|&&|\|\||>=|<=|==|!=|./gy;
    const words = [...names.keys(), ...calls.keys(), ...reads.keys(), ...(params || []),
      "true", "false", "min", "max", ...Object.keys(aliases)].sort((a,b) => b.length - a.length);
    for (const [word] of source.matchAll(re)) {
      if (!word.trim()) continue;
      if (/^[a-zA-Z_\u4e00-\u9fff]/.test(word)) {
        let rest = word;
        while (rest) {
          const key = words.find(w => rest.startsWith(w));
          check(key, "无法识别「" + rest + "」");
          tokens.push(own(aliases, key) ? aliases[key] : key);
          rest = rest.slice(key.length);
        }
      } else tokens.push(own(aliases, word) ? aliases[word] : word);
    }
    check(tokens.length <= 320, "条件过长");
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
      else if (tokens[i] === "(") {
        i++;
        const args = [];
        if (tokens[i] !== ")") {
          do {
            args.push(read(1));
            if (tokens[i] !== ",") break;
            i++;
          } while (true);
        }
        check(tokens[i++] === ")", "函数调用缺少右括号");
        if (t === "min" || t === "max") {
          check(args.length === 2, t + " 需要两个数值");
          a = { op: t, a: args[0], b: args[1] };
        } else if (reads.has(t)) {
          check(!args.length, "设备查询不需要参数");
          a = { op: "query", name: reads.get(t) };
        } else {
          check(calls.has(t), "未知函数");
          a = { op: "call", ref: calls.get(t).id, args };
        }
      } else if (params?.includes(t)) a = { op: "param", name: t };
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
    return expression(id, tree, functions, params).body;
  }

  function format(tree, labels = {}, functions = []) {
    function print(node, min = 0) {
      const { op, a, b } = node;
      if (op === "signal") return labels[node.name] || node.name;
      if (op === "literal") return String(node.value);
      if (op === "param") return node.name;
      if (op === "query") return queries[node.name].label + "()";
      if (op === "call") return functions.find(f => f.id === node.ref).name +
        "(" + node.args.map(arg => print(arg)).join(", ") + ")";
      if (op === "min" || op === "max") return op + "(" + print(a) + ", " + print(b) + ")";
      if (!b) return (op === "neg" ? "-" : "!") + print(a, 6);
      const rank = precedence[op];
      const line = print(a, rank) + " " + op + " " + print(b, rank + 1);
      return rank < min ? "(" + line + ")" : line;
    }
    return print(tree);
  }

  function validate(id, data, functions = []) {
    functions = library(functions);
    let maxTransitions = 0, maxRules = 0;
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
      let sum = 0;
      function condition(when) {
        const test = expression(id, when, functions);
        sum += test.cost;
        return test.body;
      }
      const checked = transitions.map(({ when, to }) => {
        check(ids.has(to) && to !== key, "请选择另一个目标状态");
        return { when: condition(when), to };
      });
      maxTransitions = Math.max(maxTransitions, sum);
      sum = 0;
      const actionsList = rules.map(({ when, action, drawing }) => {
        check(typeof action === "string" && own(actions, action), "本设备无权执行该动作");
        if (action === "assemble") {
          check(typeof drawing === "string" && own(global.SilidoxData.PRODUCTION.workshop.drawings, drawing), "请选择装配图纸");
          return { when: condition(when), action, drawing };
        }
        return { when: condition(when), action };
      });
      maxRules = Math.max(maxRules, sum);
      return { id: key, name: name.trim(), transitions: checked, rules: actionsList };
    });
    check(maxTransitions + maxRules <= budget, "最坏情况超过单次扫描预算 2048，请拆分规则");
    return { version: 1, device: id, initial: data.initial, states };
  }

  // Both the graph inspector and the device use this interpreter. A scan
  // shares one fuel counter across all evaluated transitions and actions.
  function evaluator(inputs, functions = [], observe) {
    let cost = 0;
    function evaluate(node, args) {
      check(++cost <= budget, "超出求值预算");
      const value = run(node, args);
      check(typeof value === "boolean" || Number.isFinite(value), "计算结果无效");
      observe?.(node, value);
      return value;
    }
    function run(node, args) {
      if (node.op === "literal") return node.value;
      if (node.op === "signal") return inputs[node.name];
      if (node.op === "param") return args.get(node.name);
      if (node.op === "query") return inputs.queries[node.name];
      if (node.op === "call") {
        const fn = functions.find(f => f.id === node.ref);
        const bindings = new Map(fn.params.map((name, i) => [name, evaluate(node.args[i], args)]));
        return evaluate(fn.body, bindings);
      }
      const a = evaluate(node.a, args);
      if (node.op === "!") return !a;
      if (node.op === "neg") return -a;
      if (node.op === "&&" && !a) return false;
      if (node.op === "||" && a) return true;
      const b = evaluate(node.b, args);
      switch (node.op) {
        case "&&": case "||": return b;
        case ">": return a > b;
        case "<": return a < b;
        case ">=": return a >= b;
        case "<=": return a <= b;
        case "==": return a === b;
        case "!=": return a !== b;
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": check(b !== 0, "除数为零"); return a / b;
        case "min": return Math.min(a,b);
        case "max": return Math.max(a,b);
      }
    }
    return { evaluate, steps: () => cost, cost: () => Math.min(1000, cost) };
  }

  function scan(program, current, inputs, functions = [], observe) {
    const { evaluate, cost } = evaluator(inputs, functions, observe);
    const find = key => program.states.find(s => s.id === key);
    const from = find(current) || find(program.initial);
    try {
      const transition = from.transitions.find(t => evaluate(t.when));
      const state = transition ? find(transition.to) : from;
      const hit = state.rules.findIndex(r => evaluate(r.when));
      const action = state.rules[hit]?.action || "stop";
      const order = action === "assemble" ? { drawing: state.rules[hit].drawing } : {};
      return { state: state.id, hit, action, ...order, on: action !== "stop", fault: "",
        prefer: action === "express" || action === "oreFirst", cost: cost() };
    } catch (error) {
      return { state: from.id, hit: -1, action: "stop", on: false, prefer: false,
        cost: cost(), fault: error.message };
    }
  }

  global.SilidoxRules = Object.freeze({ schema, queries, library, parse, format, validate, evaluator, scan });
})(globalThis);
