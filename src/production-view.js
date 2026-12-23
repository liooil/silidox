// Browser adapter for the wood, power and mining simulation.
(function defineProductionView(global) {
  const { PRODUCTION: P, STEP_MS } = global.SilidoxData;
  const Sim = global.SilidoxProduction;
  const Ladder = global.SilidoxLadder;
  const windowSize = 9;
  const destination = (s, id) => id === "out" ? s.position + 8 : Math.max(0, s.position - 4);
  const icons = {
    energy: '<path fill="#fdd16e" d="M19 1 5 19h10l-2 12 14-19H17z"/>',
    wood: '<path fill="#845337" d="m2 18 18-12 8 10-17 13z"/><path fill="#bd8251" d="m3 18 17-12 4 1-17 13z"/><circle cx="8" cy="23" r="6" fill="#f3be78"/><circle cx="8" cy="23" r="3" fill="none" stroke="#af6942" stroke-width="1.7"/><path fill="#cb9157" d="m12 22 17-12 1 3-17 13z"/>',
    stone: '<path fill="#657780" d="M2 23 6 12 16 5l11 5 4 13-11 5-11-1z"/><path fill="#b9c9cc" d="M6 12 16 5l11 5-10 6z"/><path fill="#899ea6" d="m6 12 11 4 3 12-11-1-7-4z"/><path fill="#d2dbdd" d="m3 19 3-7 11 4-9-1z"/>',
    ore: '<path fill="#784637" d="m1 22 5-11 10-7 12 6 3 14-14 5-10-1z"/><path fill="#cc7149" d="m6 11 10-7 12 6-10 6-4 11-7-5z"/><path fill="#feba7f" d="m8 11 8-7 5 3-6 6zm11 9 6-6 3 6-7 5z"/><path fill="#542d2b" d="m1 22 5-6 2 6 8 7-9-1z"/>',
    iron: '<path fill="#738d9a" d="M2 21 6 13l14-8 8 4 3 9-16 10z"/><path fill="#e4f2ff" d="m6 13 14-8 8 4-15 9z"/><path fill="#a2bece" d="m13 18 15-9 3 9-16 10z"/><path fill="#f3feff" d="m13 18 5-3-3 13z"/>',
    tree: '<path fill="#ae7440" d="M14 20h4v10h-4z"/><path fill="#4c9864" d="M16 3 3 25h26z"/><path fill="#83c484" d="M16 0 6 19h20z"/><path fill="#b5dd99" d="m16 0-7 12h7z"/>',
    flame: '<path fill="#f79b50" d="M17 2C20 13 3 13 6 23c4 13 27 7 19-10l-1 6c0-10-3-14-7-17"/><path fill="#ffe4a1" d="M17 15c-1 6-10 10-1 15 9-3 4-9 1-15"/>',
    pick: '<path stroke="#d79758" stroke-linecap="round" stroke-width="4.5" d="M5 28 23 7"/><path fill="currentColor" d="M2 5Q20 0 29 27L17 13z"/><path fill="#f0f3e8" d="M2 5Q16 3 24 15L16 9z"/>',
    machine: '<path fill="#849793" d="M2 26 4 11l11 6V9l7 5 1-10h5l2 22z"/><path fill="#d8ebd6" d="M5 14 14 19H5zm12 1 6 4h-6zm6-12h5v4h-5z"/><path fill="#ffc46a" d="M6 21h5v3H6zm8 0h5v3h-5zm8 0h5v3h-5z"/>',
  };
  const icon = id => '<svg aria-hidden="true" class="p-svg" viewBox="0 0 32 32">' + icons[id] + '</svg>';
  const stamp = ms => [Math.floor(ms/60000), Math.floor(ms/1000)%60].map(x => String(x).padStart(2, "0")).join(":");
  const seconds = ms => +(ms/1000).toFixed(2) + " 秒";
  const labels = {
    threshold: "补电线", stock: "木材目标", priority: "优先矿种", reserve: "留木发电",
    mixed: "轮采", stone: "石材", ore: "铁矿",
  };
  const policies = { generator: "threshold", logger: "stock", drill: "priority", feeder: "reserve" };
  const Control = global.SilidoxControl;

  function start({ trial }) {
    const $ = id => document.getElementById(id);
    const root = $("production");
    const btn = key => root.querySelector('[data-do="' + key + '"]');
    const text = (node, value) => { if (node.textContent !== String(value)) node.textContent = value; };
    const html = (node, value) => {
      if (node._markup === value) return;
      node.innerHTML = value;
      node._markup = value;
    };
    const bar = (node, ratio) => { node.style.width = Math.min(100, Math.max(0, ratio * 100)) + "%"; };
    const key = trial ? P.trial : P.save;
    const saveMessage = trial ? "试玩独立存档" : "本机自动存档";
    let state;
    try { state = Sim.normalizeState(JSON.parse(localStorage.getItem(key))); }
    catch { state = Sim.createState(); }
    let view = state.manual?.path || state.path || state.manual?.route?.path ? "mine" : "forest";
    let history = [];
    let previous = { ...state.r };
    let serial = state.serial;
    let audio;
    let sound = false;
    let opening;
    let saved = true;


    $("pLegacy").href = trial ? "./index.html?legacy&forest" : "./index.html?legacy";
    if (trial) {
      document.title = "林地求生 · 硅基问道";
      $("pTrial").hidden = false;
      $("pSwitch").href = "./index.html";
      text($("pSwitch"), "返回正篇");
    }

    function save() {
      try {
        localStorage.setItem(key, JSON.stringify(Sim.packState(state)));
        saved = true;
      } catch { saved = false; }
    }

    for (const node of root.querySelectorAll("[data-icon]")) node.innerHTML = icon(node.dataset.icon);
    for (const res of ["wood", "stone", "ore", "iron"]) {
      $("pStock").insertAdjacentHTML("beforeend",
        `<div title="库存上限 ${P.capacity[res]}">${icon(res)}<span>${P.names[res]}<b id="p-${res}"></b></span></div>`);
    }
    for (let i = 0; i < windowSize; i++) {
      const node = document.createElement("button");
      node.dataset.do = "site";
      node.dataset.pos = i;
      $("pSites").append(node);
    }
    for (const [id, spec] of Object.entries(P.recipes)) {
      const node = document.createElement("button");
      node.dataset.do = "build";
      node.dataset.id = id;
      node.className = "p-recipe";
      node.innerHTML = `<i>${icon(spec.level ? "pick" : id === "kiln" || id === "generator" ? "flame" : "machine")}</i>
        <span><strong>${spec.name}</strong><small>${spec.effect}</small><span class="p-cost"></span></span><b></b>`;
      $("pRecipes").append(node);
    }
    for (const id of Sim.machines) {
      const key = policies[id];
      const node = document.createElement("div");
      node.dataset.id = id;
      node.className = "p-machine";
      const options = Sim.preferences[key].map(value => `<option value="${value}">${labels[value] || value}</option>`);
      node.innerHTML = `<div><b>${P.recipes[id].name}</b><small></small></div>
        <label>${labels[key]}<select data-key="${key}">${options.join("")}</select></label>
        <button data-do="speed" hidden></button><button data-do="mode"></button>
        <button data-do="program" title="状态与规则" aria-label="编辑${P.recipes[id].name}规则">编程</button>
        <div class="p-state" hidden></div>
        <div class="p-meter"><i></i></div>`;
      $("pMachines").append(node);
    }

    const controls = global.SilidoxProductionEditor.create({
      getState: () => state, storageKey: key + ".ladder",
      commit: (id, program, functions, target) => program ? act("install", { id, program, functions, ...target }) : act("mode", { id, mode: "auto" }),
    });
    const workshop = global.SilidoxWorkshopView.create({
      getState: () => state, act, controls, icon, stamp, html, text, bar, frozen: () => frozen(),
    });

    function tone(from, to, duration, type = "sine") {
      if (!sound || !audio) return;
      const at = audio.currentTime;
      const source = audio.createOscillator(), gain = audio.createGain();
      source.type = type;
      source.frequency.setValueAtTime(from, at);
      source.frequency.exponentialRampToValueAtTime(to, at + duration);
      gain.gain.setValueAtTime(0.055, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      source.connect(gain).connect(audio.destination);
      source.start(at);
      source.stop(at + duration);
    }

    function impact(extra) {
      if (view !== "mine" || global.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const direction = state.manual?.path?.endsWith("L") ? -1 : 1;
      for (let i = 0; i < (extra ? 12 : 6); i++) {
        const dust = document.createElement("i");
        dust.className = "p-chip";
        dust.style.left = "calc(50% + " + (direction * 44) + "px)";
        $("pScene").append(dust);
        const x = direction * (12 + i * 5);
        const flight = dust.animate([
          { transform:"translate(0,0)", opacity:1 },
          { transform:"translate("+x+"px,-"+(10+i%4*8)+"px)", opacity:1, offset:.4 },
          { transform:"translate("+2*x+"px,12px)", opacity:0 },
        ], 340 + 30*i);
        flight.onfinish = () => dust.remove();
      }
    }

    function act(action, value) {
      if (!Sim.command(state, action, value)) return false;
      if (action === "strike") { impact(true); tone(310, 45, 0.26, "triangle"); }
      else if (action === "build") {
        if (value === "pick" && state.level) view = "mine";
        tone(293.7, 880, 0.65);
      } else if (action === "mine") view = "mine";
      else if (action === "burn") tone(90, 225, 0.4, "triangle");
      else tone(210, 80, 0.12);
      save();
      render();
      return true;
    }

    function bind() {
      root.addEventListener("change", event => {
        const { key } = event.target.dataset;
        if (!key) return;
        const option = key === "priority" ? event.target.value : Number(event.target.value);
        if (!act("setting", { key, option })) render();
      });
      root.addEventListener("click", event => {
        const target = event.target.closest("button[data-do]");
        if (!target || target.disabled) return;
        const { do: action, pos } = target.dataset;
        const id = target.closest("[data-id]")?.dataset.id;
        const dialog = target.closest("dialog");
        if (action === "settings") return $("pSettings").showModal();
        if (action === "close") return dialog.close();
        if (action === "audio") {
          if (!audio && global.AudioContext) audio = new global.AudioContext();
          sound = !sound && !!audio;
          if (sound) { void audio.resume(); tone(580, 880, 0.15); }
          text(target, sound ? "音效开" : "音效关");
          return;
        }
        if (action === "reset") {
          if (!global.confirm("重开这局生产进度？设备程序、旧版存档和另一入口的存档都会保留。")) return;
          const next = Sim.createState();
          next.workshop.programs = state.workshop.programs;
          state = { ...next, programs: state.programs, functions: state.functions };
          workshop.reset();
          view = "forest";
          history = [];
          serial = 0;
          previous = { ...state.r };
          dialog.close();
          begin();
          return;
        }
        if (action === "forest" || action === "mineView") {
          view = action === "forest" ? "forest" : "mine";
          return render();
        }
        if (action === "program" || action === "adjust") return controls.open(id);
        if (action === "recall") return $("pBreath").showModal();
        if (action === "visit" || action === "observe" || action === "inhale") {
          view = "mine";
          return action === "visit" ? act("navigate", state.trace.path) : act(action);
        }
        if (action === "mode") {
          const ctrl = state.controllers[id];
          return act("mode", { id, mode: ctrl.mode === "off" ? ctrl.resume : "off" });
        }
        if (action === "speed" || action === "build") return act(action, id);
        if (action === "queue" || action === "clear") return act("queue", action === "queue" ? 5 : 0);
        if (action === "out" || action === "back") return act("move", destination(state, action));
        if (action === "site") return act("wood", Number(pos));
        if (action === "gather") return act("wood", Sim.nextSite(state)?.pos);
        if (action === "frontier") return act("navigate", state.seams.at(-1));
        if (action === "parent" || action === "root") return act("navigate", action === "root" ? "" : state.path.slice(0, -1));
        if (action === "left" || action === "right") {
          const path = state.path + (action === "left" ? "L" : "R");
          return act(state.seams.includes(path) ? "navigate" : "mine", path);
        }
        if (action === "repeatStone" || action === "repeatOre") {
          const vein = Sim.bestVein(state, action === "repeatOre" ? "ore" : "stone");
          return act("mine", vein?.path);
        }
        act(action);
      });
      $("pRecovery").addEventListener("cancel", event => event.preventDefault());
      global.addEventListener("pagehide", save);
      document.addEventListener("visibilitychange", save);
    }

    const frozen = () => state.clock.paused || state.shutdown || !state.origin.openingViewed;
    function inventory(s) {
      const power = Sim.load(s);
      const auto = s.built.generator && s.controllers.generator.mode === "auto";
      const secondsLeft = Math.ceil(s.r.energy / power);
      root.dataset.danger = s.r.energy < 20 ? "true" : "false";
      text($("pTime"), stamp(s.clock.elapsedMs));
      text(btn("pause"), s.clock.paused ? "继续" : "暂停");
      text($("pEnergy"), s.r.energy.toFixed(1));
      bar($("pEnergyBar"), s.r.energy / P.capacity.energy);
      text($("pLoad"), "−" + power.toFixed(2) + " / 秒");
      text($("pLife"), s.shutdown ? "停机" : s.clock.paused ? "已暂停" : "余电约 " + secondsLeft + " 秒");
      text($("pRate"), auto ? (s.r.wood ? "自动补电 ≤ " + s.settings.threshold : "缺柴") : "按当前负载");
      btn("burn").disabled = frozen() || !s.r.wood || s.r.energy > P.capacity.energy - P.burn;
      btn("burn").title = !s.r.wood ? "需要 1 木" : s.r.energy > 80 ? "剩余容量不足 20" : "立即发电";
      for (const res of ["wood", "stone", "ore", "iron"]) {
        const node = $("p-" + res);
        text(node, s.r[res]);
        node.parentElement.parentElement.classList.toggle("p-empty", !s.r[res]);
        node.classList.toggle("p-full", s.r[res] >= P.capacity[res]);
      }
      text($("pGuide"), !saved ? "存档写入失败，请检查本地存储空间。" :
        s.clock.paused ? "已暂停。计时、生产和耗电全部停止。" : Sim.objective(s));
      text($("pSave"), saveMessage + "。设置页内暂停生产，关闭页面后不结算收益。");
    }

    const fare = (trip, work = 0, watts = 0) => {
      const energy = (trip * P.travel.watts + work * watts) / 1000;
      return seconds(trip + work) + " · " + +energy.toFixed(2) + " 电";
    };
    const windowStart = s => Math.max(0, s.position - Math.floor(windowSize / 2));

    function routePanel(s, mining) {
      const route = s.manual?.route;
      const returning = route && (s.path ? !route.path.startsWith(s.path) : route.pos < s.position);
      const home = Sim.travelTime(s) - (returning ? route.step : 0);
      const locked = frozen() || !!s.manual;
      const low = home > 0 && s.r.energy <= home * P.travel.watts / 1000;
      text($("pLocation"), s.path ? "地下 " + s.path.length + " 层" : s.position ? "林地 " + s.position + " 格" : "营地 · 井口");
      text($("pReturn"), home ? (low ? "途中需补电 · " : "回营 ") + fare(home) :
        mining ? "矿道每层 " + seconds(P.travel.tunnelMs) : "林地每格 " + seconds(P.travel.forestMs));
      $("pReturn").classList.toggle("p-low", low);
      $("pReturn").title = "仅计机体移动，设备另计耗电";
      btn("root").disabled = !home || locked;
      text(btn("root"), s.path ? "回井口" : "回营");
      const frontier = s.seams.at(-1);
      const resume = btn("frontier");
      resume.hidden = !mining || !frontier || frontier === s.path;
      if (!resume.hidden) {
        resume.disabled = locked;
        html(resume, "重返 " + frontier.length + " 层<small>" + fare(Sim.travelTime(s, 0, frontier)) + "</small>");
        resume.title = "沿已通矿道前往上次开掘点";
      }
      for (const id of ["back", "out"]) {
        const node = btn(id);
        const pos = destination(s, id);
        node.hidden = mining;
        node.disabled = locked || (id === "back" && !s.position);
        const time = Sim.travelTime(s, pos);
        node.title = "走到第 " + pos + " 格　" + fare(time);
        if (id === "out") html(node, "向外 8 格 →<small>" + fare(time) + "</small>");
      }
    }

    function scene(s) {
      const mining = view === "mine";
      const job = s.manual;
      const route = job?.route;
      const v = job?.path && Sim.vein(job.path);
      const first = windowStart(s);
      const scene = $("pScene");
      scene.dataset.view = view;
      scene.style.setProperty("--pan", (Math.sin(first / 4) * 4).toFixed(2) + "%");
      btn("forest").setAttribute("aria-pressed", !mining);
      btn("mineView").setAttribute("aria-pressed", mining);
      btn("mineView").disabled = !s.level;
      text(btn("mineView"), s.level ? "矿井" : "矿井 · 需木镐");
      $("pSites").hidden = mining;
      $("pMineHud").hidden = !mining;
      $("pWoodActions").hidden = mining;
      $("pMineActions").hidden = !mining;
      routePanel(s, mining);
      const actor = $("pWei");
      actor.hidden = mining ? !!s.position : !!s.path;
      const rig = $("pRig");
      const machine = mining ? "drill" : "logger";
      const logger = s.logger;
      const rigPos = !logger ? 0 : logger.outbound ? logger.pos - logger.outbound / P.travel.forestMs
        : logger.inbound ? logger.inbound / P.travel.forestMs : logger.pos;
      rig.hidden = !s.built[machine] || (!mining && (rigPos < first || rigPos >= first + windowSize || rigPos === s.position));
      const left = pos => (pos - first + 0.5) * 100 / windowSize + "%";
      rig.style.left = mining ? "77%" : left(rigPos);
      rig.classList.toggle("p-running", !frozen() && Sim.running(s, machine));
      btn("strike").hidden = !!route || !v || !mining;
      btn("strike").disabled = frozen() || s.r.energy <= 3 || !!s.cooldown;
      actor.style.left = mining ? "50%" : left(s.position);
      actor.dataset.doing = !job || frozen() ? "" : route ? "walk" : v ? "mine" : "wood";
      actor.style.setProperty("--swing", Sim.tool(s).interval + "ms");
      actor.style.setProperty("--dir", (route ? route.pos < s.position : v && v.path.endsWith("L")) ? -1 : 1);
      let progress = 0, detail = "", task = mining ? "选择一侧开采" : "选择采集地点";
      if (route) {
        const left = Sim.travelTime(s, route.pos, route.path) - route.step;
        task = job.build ? "回营装配 · " + P.recipes[job.build].name :
          route.path ? "前往地下 " + route.path.length + " 层" :
          route.pos ? "前往林地 " + route.pos + " 格" : "返回营地";
        detail = "还需 " + fare(left);
        progress = 1 - left / route.total;
      } else if (job?.assembly) {
        const j = job.assembly;
        task = "维 · 装配" + P.workshop.drawings[j.drawing].name;
        detail = seconds(j.duration - j.ms);
        progress = j.ms / j.duration;
      } else if (v) {
        const hit = s.damage[job.path] || 0;
        task = "开采" + v.name + "　" + hit + " / " + v.hp;
        detail = "剩 " + seconds(Sim.remaining(s, job.path));
        progress = (hit + Sim.tool(s).power * job.ms / Sim.tool(s).interval) / v.hp;
      } else if (job) {
        task = Sim.site(s, job.pos).standing ? "砍伐林木" : "收集落枝";
        detail = seconds(job.duration - job.ms);
        progress = job.ms / job.duration;
      } else if (mining) {
        detail = "每击 " + Sim.tool(s).power + " 点 · " + seconds(Sim.tool(s).interval);
        if (s.position) task = "下井前先回营";
      } else detail = s.path ? "采木前先返回井口" : "点选木材或继续向外走";
      text($("pTask"), task);
      text($("pWait"), detail);
      btn("cancel").hidden = !job || !!job.assembly;
      btn("cancel").disabled = frozen();
      bar($("pWorkBar"), progress);
      if (mining) renderMine(s); else renderForest(s);
    }

    function renderForest(s) {
      const next = Sim.nextSite(s);
      const first = windowStart(s);
      text($("pDepth"), "林地　" + first + " – " + (first + windowSize - 1) + " 格");
      const estimate = a => fare(a.trip, a.duration, P.harvestWatts);
      let pos = first;
      for (const node of $("pSites").children) {
        node.dataset.pos = pos;
        const a = Sim.site(s, pos);
        const busy = s.logger?.pos === pos ? "自动" : s.manual?.pos === pos ? "作业" :
          global.SilidoxWorkshop.reserved(s,pos) ? "木机" : "";
        const status = busy || (!a.amount ? "需石斧" : s.sites[pos] ? Math.ceil(s.sites[pos]/1000) + "s" : "+" + a.amount);
        node.disabled = !a.ready || !!s.manual || frozen();
        node.classList.toggle("p-here", !s.path && pos === s.position);
        const label = (pos ? "第 " + pos + " 格" : "营地") + (a.standing ? " 林木 " : " 树枝 ") + status;
        node.title = label + (a.ready ? "　采集 " + estimate(a) + "　回营 " + fare(pos * P.travel.forestMs) : "");
        node.setAttribute("aria-label", node.title);
        html(node, icon(a.standing ? "tree" : "wood") + "<small>" + status + "</small>");
        pos++;
      }
      btn("gather").disabled = !next || frozen() || !!s.manual;
      html(btn("gather"), next ? (next.standing ? "伐木" : "拾取树枝") + "　+" + next.amount + " 木<small>" +
        "第 " + next.pos + " 格 · " + estimate(next) + "</small>" : "木材已满");
      text($("pHint"), s.level < 2 ? "落枝 65 秒再生。走得越远，收获越多，回营装配也越久。" :
        "越远木材越多。落枝 65 秒再生，林木需 105 秒。");
    }

    function renderMine(s) {
      const suffix = s.path.slice(-8).replaceAll("L","↙").replaceAll("R","↘");
      text($("pDepth"), s.path ? "地下 " + s.path.length + " 层" : "矿井入口");
      text($("pPath"), suffix ? (s.path.length > 8 ? "…" : "") + suffix : "井口");
      $("pPath").title = s.path;
      btn("parent").disabled = frozen() || !s.path || !!s.manual;
      text(btn("parent"), "↑ 上一层 · " + seconds(P.travel.tunnelMs));
      for (const side of ["L", "R"]) {
        const path = s.path + side;
        const node = btn(side === "L" ? "left" : "right");
        const label = side === "L" ? "↙ 左" : "↘ 右";
        const v = Sim.vein(path);
        const open = s.seams.includes(path);
        node.dataset.kind = v.kind;
        const trip = Sim.travelTime(s, 0, open ? path : s.path);
        const work = open ? 0 : Sim.remaining(s, path);
        const full = s.r[v.kind] >= P.capacity[v.kind];
        node.disabled = frozen() || !!s.manual;
        const gains = full ? "继续掘进" : v.stone + " 石" + (v.ore ? " · " + v.ore + " 铁矿" : "");
        const extra = !open && s.damage[path] ? "　" + s.damage[path] + "/" + v.hp : "";
        const estimate = fare(trip, work, P.miningWatts);
        html(node, icon(v.kind) + "<span>" + label + "　" + (open ? "进入" + v.name : gains) +
          "<small>" + estimate + extra + "</small></span>");
        node.title = (full && !open ? P.names[v.kind] + "已满　" : "") + "抵达后回营 " + fare(path.length * P.travel.tunnelMs);
      }
      $("pRepeat").hidden = !s.seams.length;
      for (const kind of ["stone","ore"]) {
        const best = Sim.bestVein(s, kind);
        const node = btn(kind === "stone" ? "repeatStone" : "repeatOre");
        node.hidden = !best;
        if (!best) continue;
        const full = s.r[kind] >= P.capacity[kind];
        node.disabled = frozen() || !!s.manual || full;
        html(node, icon(kind) + (full ? P.names[kind]+"已满" : "+" + best[kind] + " · " + seconds(best.ms)));
        node.title = "地下 " + best.depth + " 层　路程 " + fare(best.trip) + "　开采 " + seconds(best.ms - best.trip);
      }
    }

    function bench(s) {
      text($("pTool"), Sim.tool(s).name);
      for (const node of $("pRecipes").children) {
        const id = node.dataset.id;
        node.hidden = !Sim.canBuild(s, id);
        if (node.hidden) continue;
        const spec = P.recipes[id];
        const ok = Sim.affordable(s, spec.cost);
        const trip = Sim.travelTime(s);
        node.disabled = frozen() || !ok || !!s.manual;
        node.title = trip ? "回营后装配　" + fare(trip) : "在营地装配";
        text(node.lastElementChild, s.manual?.build === id ? "回营中" : !ok ? "缺料" : trip ? "回营装配" : "装配");
        html(node.querySelector(".p-cost"), Object.entries(spec.cost).map(([k, n]) =>
          '<small class="' + (s.r[k] < n ? "p-lack" : "p-met") + '">' + icon(k) + s.r[k] + "/" + n + '</small>').join(""));
      }
      const built = Object.keys(s.built).length;
      text($("pBuilt"), built === 0 ? "木镐 → 石器 → 铁器 → 淬钢工具" :
        built === Object.keys(P.recipes).length ? "全部装配完成　·　淬钢工具已就绪" :
        "已装配 " + built + " / " + Object.keys(P.recipes).length + "　·　" + "每击 " + Sim.tool(s).power + " 点 · " + seconds(Sim.tool(s).interval));
      $("pKiln").hidden = !s.built.kiln;
      if (!s.built.kiln) return;
      const duration = s.built.blast ? P.furnace.duration / 2 : P.furnace.duration;
      const waiting = s.queue && !s.heat ? (s.r.ore < 3 ? "缺铁矿" : s.r.wood <= s.settings.reserve ? "保留木材" : "等待供电") : "";
      text($("pHeat").firstElementChild, (s.heat ? "出炉 " + seconds(s.heat) : waiting || seconds(duration)+"/炉") + (s.queue ? " · 排队 "+s.queue : ""));
      bar($("pHeat").querySelector("i"), s.heat ? 1 - s.heat/duration : 0);
      btn("smelt").disabled = frozen() || !Sim.canSmelt(s) || s.r.energy <= P.furnace.cost.energy;
      btn("queue").disabled = frozen() || s.queue >= 10 || s.r.ore < 3;
      btn("queue").title = "有料时连续冶炼，电量低于 25 或木材不足时等候";
      btn("clear").hidden = !s.queue;
      btn("clear").disabled = frozen();
    }

    function lines(s) {
      const count = Sim.machines.filter(id => s.built[id]).length;
      text($("pCount"), count + " / 4 台");
      const tip = $("pTip");
      tip.hidden = !count;
      if (count) text(tip, s.trace.active ? "点编程，把「测阵时暂停」加到采掘机和上料器。" :
        s.built.feeder ? "试着让上料器留木发电。点编程，对比一分钟的出锭量。" :
        s.built.drill ? "炼铁炉常断料？给采掘机试试「铁矿告急」。" :
        s.built.logger ? "木材见底时，试试给采伐机装上「紧急补给」。" :
        "点编程 → 蓄电周期，试试低电点火、充足就停。");
      // Actual consumption includes smelting and fabrication, not just fuel.
      const t = s.clock.elapsedMs;
      if (!history.length || t - history.at(-1).t >= 1000) {
        history.push({ t, wood: s.stats.wood, stock: s.r.wood, iron: s.stats.iron });
        while (t - history[0].t > 60000) history.shift();
      }
      const then = history[0];
      const made = s.stats.wood - then.wood;
      const spent = made - s.r.wood + then.stock;
      $("pBalance").hidden = !count || t - then.t < 1000;
      text($("pBalance"), "近 " + Math.floor((t - then.t)/1000) + " 秒　采木 +" + made +
        "　用木 −" + spent + "　铁锭 +" + (s.stats.iron - then.iron));
      for (const node of $("pMachines").children) {
        const id = node.dataset.id;
        node.hidden = !s.built[id];
        if (node.hidden) continue;
        const ctrl = s.controllers[id];
        const settings = node.querySelector("select");
        settings.value = s.settings[policies[id]];
        settings.disabled = frozen();
        for (const button of node.querySelectorAll("button")) button.disabled = frozen();
        const speed = node.querySelector('[data-do="speed"]');
        speed.hidden = !s.built.gears || !Object.hasOwn(s.fast,id);
        text(speed, s.fast[id] ? "×2" : "×1");
        const toggle = node.querySelector('[data-do="mode"]');
        const programmed = ctrl.mode === "rules" || ctrl.mode === "ladder";
        text(toggle, ctrl.mode === "off" ? "已关" : programmed ? "程序" : "自动");
        toggle.setAttribute("aria-pressed", ctrl.mode !== "off");
        toggle.title = ctrl.mode !== "off" ? "暂停设备，保留进度" : ctrl.resume !== "auto" ? "恢复程序" : "恢复预设";
        const reason = Control.reason(s, id);
        let status, pct = 0;
        if (ctrl.mode === "off") status = "已停用";
        else if (ctrl.mode === "ladder" && !ctrl.on) status = reason;
        else if (ctrl.mode === "rules" && !ctrl.on && !(id === "feeder" && s.heat)) status = "待机";
        else if (id === "generator") {
          status = s.r.wood ? "已发 " + s.auto.burned * P.generator + " 电" : "缺少木材";
          pct = s.r.energy / 100;
        } else if ((id === "drill" || id === "logger") && (s[id]?.outbound || s[id]?.inbound)) {
          const job = s[id];
          const leg = job.path ? job.path.length * P.travel.tunnelMs : job.pos * P.travel.forestMs;
          const time = job.outbound || job.inbound;
          status = id === "drill" && s.r.energy < 15 ? "低电保护" :
            (job.outbound ? "去程 " : "运回 ") + seconds(time);
          pct = 1 - time / leg;
        } else if (id === "logger") {
          status = s.logger ? "采木 " + seconds(s.logger.duration - s.logger.ms)
            : s.r.wood >= s.settings.stock ? "库存充足" : "等林木再生";
          if (s.logger) pct = s.logger.ms / s.logger.duration;
        } else if (id === "drill") {
          const v = s.drill && Sim.vein(s.drill.path);
          status = s.r.energy < 15 ? "低电保护" :
            v && Sim.fitsBatch(s,v) ? P.names[v.kind] + " " + seconds(Sim.remaining(s,v.path,"drill")) :
            Sim.drillTarget(s) ? "就绪" :
            s.settings.priority !== "mixed" && !Sim.bestVein(s, s.settings.priority) ? "尚未探明矿脉" : "等待空仓位";
          if (v) pct = s.drill.progress / v.hp;
        } else {
          status = s.heat ? "冶炼中" : s.r.iron === P.capacity.iron ? "铁锭已满" :
            s.r.ore < 3 ? "缺铁矿" : s.r.wood <= s.settings.reserve ? "保留木材" : s.r.energy < 25 ? "低电保护" : "就绪";
          pct = s.heat ? 1 - s.heat / (s.built.blast ? P.furnace.duration / 2 : P.furnace.duration) : 0;
        }
        const program = node.querySelector('[data-do="program"]');
        program.title = reason || "编辑状态和规则，对比 60 秒产出";
        program.classList.toggle("installed", programmed);
        const stateLine = node.querySelector(".p-state");
        stateLine.hidden = ctrl.mode !== "rules";
        if (!stateLine.hidden) text(stateLine, "当前 · " + Control.current(s, id).name + "　" + reason);
        if (ctrl.prefer && ctrl.on) status += id === "drill" ? " · 先补矿" : " · 先快送";
        text(node.querySelector("small"), status);
        bar(node.querySelector("i"), pct);
      }
      const a = s.auto;
      text($("pTotals"), !count ? "开采石材后，先造木气化炉接管发电。" :
        "自动产出　木 " + a.wood + "　石 " + a.stone + "　矿 " + a.ore + "　锭 " + a.iron +
        (count === 4 ? "　·　免手动 " + stamp(s.independent) : ""));
    }

    // The three arcs in the stone light up in the same order as the readings.
    const seal = `<svg viewBox="-150 -150 300 300" fill="none" stroke="currentColor">
      <circle r="123" stroke-width="8" stroke-dasharray="1 5.44"/>
      <circle r="131"/><circle r="114"/><circle r="99" stroke-dasharray="48 4"/>
      <g class="pt-wheel">${[7,3,5,1,0,4,2,6].map((sign,i) => `<g transform="rotate(${45*i})">
        ${[0,1,2].map(k=> `<path transform="translate(0 ${-106+k*7})" stroke-width="4"
          d="${sign & (1<<k) ? "M-17 0H17" : "M-17 0H-3M3 0H17"}"/>`).join("")}
        <path d="M0 -136l5 10 -5 6 -5 -6z M0 -87v10 M32 -65l5 -12 8 -5 -1 -8 7 -7"/>
        <circle cy="-77" r="2.2" fill="currentColor"/>
      </g>`).join("")}</g>
      <path d="M-34 -34H34V34H-34Z M-48 0L0 -48 48 0 0 48Z"/>
      <path d="M0 -30a15 15 0 0 1 0 30a15 15 0 0 0 0 30a30 30 0 0 0 0 -60Z" fill="currentColor" fill-opacity=".42"/>
      <circle r="30"/><circle cy="-15" r="4"/><circle cy="15" r="4" fill="currentColor"/>
      <circle r="65" stroke-dasharray="3 5"/><circle r="47"/>
      ${[0,120,240].map(a => `<path class="pt-arc" transform="rotate(${a})" d="M6 -73 A73 73 0 0 1 66 31" stroke-width="4"/>`).join("")}
    </svg>`;
    $("pSeal").innerHTML = seal;
    $("pBreath").querySelector(".pt-vision").insertAdjacentHTML("afterbegin", seal);
    function tracePanel(s) {
      const t = s.trace;
      $("pTrace").hidden = !t.path;
      const here = t.path === s.path;
      $("pSeal").hidden = !here || view !== "mine";
      $("pScene").classList.toggle("pt-active", t.active);
      if (!t.path) return;
      $("pSeal").dataset.phase = t.first ? "done" : t.active ? "reading" : "found";
      $("pSeal").querySelectorAll(".pt-arc").forEach((arc, i) => arc.classList.toggle("lit", i < t.samples));
      const probe = s.built.probe;
      const measured = t.samples === P.trace.pulses.length;
      const blocked = Sim.interference(s);
      const ready = probe && here && !t.first && !s.manual;
      const time = Sim.travelTime(s, 0, t.path);
      text($("ptKicker"), "地下 " + t.path.length + " 层　／　残阵 · 引气诀");
      btn("visit").hidden = !!here || !!t.first;
      text(btn("visit"), "前往 · " + fare(time));
      btn("visit").disabled = frozen() || !!s.manual;
      text($("ptTitle"), t.first ? "第一息" : t.linked ? "以灵触代窍" : measured ? "断电之后，阵纹仍亮着" :
        probe ? "给残阵断一次电" : "矿壁里的一截玉环");
      let info;
      if (t.first) info = "维能感到一缕灵气了。气留在灵触里，机体依然靠木材供电。";
      else if (!probe) info = "维取下一片阵石。等四台机器都能运转，用淬钢工具在装配台做一根刻纹探针。";
      else if (t.active && blocked.length) info = "干扰 · " + blocked.join("、") +
        "。让采掘机与上料器在测量时暂停" + (s.queue ? "，清空手动排炉" : "") + "。已取得的读数保留。";
      else if (t.active) info = (t.linked ? "灵触已开，等待外气入窍" : "第 " + (t.samples + 1) + " 次测量") +
        "　·　还需 " + seconds(P.trace.windowMs - t.ms);
      else if (t.linked) info = "维把阵石接在传感线上。给它五秒安静的时间，让气进来，再合上这一窍。";
      else if (measured) info = "三次都多出 3。阵石能导气，维却没有灵根。把探针接入胸腔，试着给自己造一个窍。" +
        (s.r.iron < P.trace.contactIron ? "还缺 " + (P.trace.contactIron - s.r.iron) + " 铁锭，可以先让上料器恢复生产。" : "");
      else info = "依次输入 8、4、0 电，每次要连续安静 5 秒。井下振动和炉火会打断测量。可编程避让，也可手动停机。";
      text($("ptInfo"), info);
      $("ptInfo").classList.toggle("pt-noise", t.active && !!blocked.length);
      $("ptMeter").hidden = !probe;
      html($("ptSamples"), P.trace.pulses.map((n,i) => `<div class="${i < t.samples ? "read" : ""}">${n} → ${i < t.samples ? n+P.trace.excess : "？"}</div>`).join(""));
      bar($("ptProgress"), t.active ? t.ms / P.trace.windowMs : measured ? 1 : 0);
      btn("observe").hidden = !ready || measured || t.active;
      btn("link").hidden = !ready || !measured || t.linked;
      text(btn("link"), "接入灵触 · " + P.trace.contactIron + " 铁锭");
      btn("inhale").hidden = !ready || !t.linked || t.active;
      btn("withdraw").hidden = !t.active;
      btn("recall").hidden = !t.first;
      for (const node of $("pTrace").querySelectorAll(".pt-actions button")) {
        node.disabled = frozen();
        if (node.dataset.do === "adjust") node.hidden = !ready || (measured && !t.linked);
      }
      btn("link").disabled = frozen() || s.r.iron < P.trace.contactIron;
      if (t.first) text($("ptTime"), "硅基问道　／　序章终　　" + stamp(t.first));
      if (t.active) {
        $("pMineActions").hidden = true;
        $("pWoodActions").hidden = true;
        for (const node of root.querySelectorAll("#pRecipes button, #pSites button, #pRoute button, #pWoodActions button, #pMineActions button, #pMineHud button"))
          node.disabled = true;
        text($("pTask"), t.linked ? "引气入体" : "测量残阵");
        text($("pWait"), blocked.length ? "受扰 · 检查下方读数" : seconds(P.trace.windowMs - t.ms));
        bar($("pWorkBar"), t.ms / P.trace.windowMs);
      }
    }

    function render() {
      const s = state;
      inventory(s);
      scene(s);
      bench(s);
      lines(s);
      workshop.render(s, view, windowStart(s), windowSize);
      tracePanel(s);
      if (s.shutdown && !$("pRecovery").open) {
        if ($("pControl").open) $("pControl").close();
        $("pRecovery").showModal();
      } else if (!s.shutdown && $("pRecovery").open) $("pRecovery").close();
      text($("pLast"), s.last || "机体 32500　·　主电源离线，正在消耗余电。");
      if (s.serial !== serial) {
        const gains = Object.keys(previous).filter(k => s.r[k] > previous[k]).map(k =>
          "+" + Math.round(s.r[k]-previous[k]) + " " + P.names[k]);
        if (gains.length) {
          const pop = $("pGain");
          text(pop, gains.join("　"));
          if (!global.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            pop.animate([{ opacity: 1, transform: "translateY(8px)" }, { opacity: 1, offset: .6 },
              { opacity: 0, transform: "translateY(-22px)" }], 1200);
          }
          tone(450, 690, 0.2);
        }
        serial = s.serial;
      }
      previous = { ...s.r };
    }

    opening = global.SilidoxOpening.create({
      getState: () => state, cinematicLayout: true, autoContinueOnRendererFailure: true,
      onStart() { root.inert = true; },
      onComplete() {
        root.inert = false;
        act("completeOpening");
      },
    });
    function begin() {
      if (trial) Sim.command(state,"completeOpening");
      render();
      save();
      opening.showIfNeeded();
    }
    bind();
    begin();
    global.setInterval(() => {
      if (frozen() || document.hidden || $("pSettings").open || $("pControl").open || $("pBreath").open || opening.active) return;
      const ended = !!state.trace.first;
      const job = state.manual;
      const swing = job?.path && !job.route && job.ms + STEP_MS >= Sim.tool(state).interval;
      Sim.advance(state, STEP_MS, (id, inputs) => Ladder.evaluateProgram(id, inputs));
      if (job?.build === "pick" && state.level) view = "mine";
      if (swing) { impact(false); tone(245, 48, 0.17, "triangle"); }
      if (state.clock.elapsedMs % 1000 === 0 || state.serial !== serial) save();
      render();
      if (!ended && state.trace.first) {
        $("pBreath").showModal();
        tone(220, 660, 2.5);
      }
    }, STEP_MS);
  }

  global.SilidoxProductionView = Object.freeze({ start });
})(globalThis);
