// Surface instrument. It observes the simulation and sends bounded commands.
(function defineGroveView(global) {
  const G = global.SilidoxGrove;
  const { TRACK, JOBS } = global.SilidoxData;
  const colors = ["#ffd28d", "#81f4db", "#9dc6ff"];
  const bits = [1, 2, 4];
  const columns = Array.from({ length: 8 }, (_, i) => i);
  const number = n => n.toLocaleString("en-US");
  const x = pos => 50 + pos * 100;
  const by = id => document.getElementById(id);
  const txt = (id, value) => {
    const node = by(id);
    if (node.textContent !== String(value)) node.textContent = value;
  };
  const press = (node, value) => node.setAttribute("aria-pressed", String(!!value));
  const key = (type, label, value = "") => `<button data-g="${type}" data-v="${value}">${label}</button>`;
  const options = (values, label) => values.map(n => `<option value="${n}">${label(n)}</option>`).join("");
  const effects = {
    drum: "每圈可多放三枚鼓钉。",
    coil: "每声取功翻倍，每次收振额外升温 2°，单独敲松除外。",
    fins: "每拍额外降温 2°，高温翻倍也会更难维持。",
    winch: "每 5 拍花 10 功，自动收一处落枝。下井照常运作。",
    fire: "两声以上相遇时，燃 1 木让取功变为三倍，额外升温 6°。",
    gear: "工坊有任务时，每秒用 4 功让施工速度变为四倍。",
    relay: "自动鼓谱可根据温度和电量改敲另一棵树。",
  };
  const toggles = { winch: "收枝", gear: "传动", fire: "燃木", charge: "回充", drill: "冲击钻", mirror: "回声壁" };
  const pages = ["鼓谱", "改装", "试机", "笔记"];
  const descriptions = ["西杉独响，输出最强。长成后，同拍总功再加一半。", "中榆独响，回充 1 电。长成后，参与收振就多回 0.25 电。", "东松独响，降温 10°。长成后，参与收振再降 4°。"];

  function create(handlers) {
    const stage = by("groveStage");
    const rack = by("groveRack");
    const panel = stage.closest(".track-console");
    const controls = panel.querySelector(".manual-controls");
    const view = panel.closest(".workspace-view");
    const act = handlers.onAction;
    let audio, lastBeat = -1, lastEvent = -1, previous, lastPage = 0;
    const still = global.matchMedia("(prefers-reduced-motion: reduce)");
    const command = (type, value, index) => act("grove", { type, value, index });
    const taps = G.names.map((name, i) => `
      <button class="grove-tap" data-g="tap" data-i="${i}" style="--tree:${colors[i]};left:${x(TRACK.trees[i])/9}%">
        <b>${name}</b><kbd>${i+1}</kbd><span id="distance${i}"></span><i></i>
      </button>`).join("");
    stage.insertAdjacentHTML("beforeend", `
      <div class="grove-title"><small>山 麓　／　林 地</small><h2>听山</h2></div>
      <button id="groveSound" aria-pressed="false" data-g="audio" title="敲击与和声">♫　开声音</button>
      <div id="groveLandscape" hidden>
        <svg id="undercurrent" viewBox="0 0 900 100" preserveAspectRatio="none" aria-hidden="true">
          <g id="groveLines"></g><g id="groveWaves"></g>
        </svg>
        <div class="grove-aurora"></div>
        ${taps}
        <div id="grovePickup"><i></i></div>
        <div id="groveFlash"></div>
      </div>
      <div id="groveFirst">六处落枝。捡起来能生火，也能做点别的。<br><small>点脚下的落枝拾取，点邻格前进或掉头。</small></div>
      <div id="groveRescue" hidden><b>核心停机</b><span>进度保留。热差电容每两秒充一格。</span><button data-g="rescue" id="rescue"></button></div>`);
    controls.insertAdjacentHTML("beforeend", `
        <button id="groveHeart" data-g="heart"></button>
        <button id="groveAuto" data-g="auto"></button>
        <button id="groveMine" data-g="mine"></button>`);
    stage.insertAdjacentHTML("afterend", `
      <section id="groveMeter" hidden>
        <div class="grove-stock"><span>储功</span><b id="groveBank"></b><small id="groveRate"></small></div>
        <div class="grove-lane">
          <span>沿根传来的声音　<small>每格一秒 · 向左抵达</small></span>
          <div class="grove-incoming" id="arrivals">
            <b id="groveNow">静</b>${columns.slice(0,7).map(i => `<div><span>+${i+1}</span><i></i></div>`).join("")}
          </div>
        </div>
        <div class="grove-thermal"><div><span>拾振器</span><b id="groveHeat"></b></div>
          <meter min="0" max="100" id="heatMeter"></meter><small id="heatNote"></small></div>
      </section>`);
    rack.innerHTML = `
      <div class="grove-head">
        <div class="grove-tabs">${pages.map((name, i) => key("tab", name, i)).join("")}</div>
        <span id="groveFeedback" role="status"></span>
      </div>
      <div class="grove-content">
        <div class="grove-page">
          <section id="groveIntro">
            <div><h3>山里有几道回声？</h3>
              <p>敲一敲画面里的树名，每声耗 0.25 电。树根把声音送到金色的拾振器。<strong>两声一起到，会怎样？</strong></p>
              <p id="groveHint"></p>
            </div>
            <button id="firstDrum" data-g="build" data-v="drum"><strong>装一只步进鼓</strong><span>把手打的节奏留给机器。</span><b>5 功　·　4 木</b></button>
          </section>
          <section id="groveEditor" hidden>
            <div class="grove-edit-head">
              <button data-g="play" id="grovePlay"></button>
              <span id="grovePins"></span>
              <span class="grove-tools">${key("copy","还原合鸣")}${key("capture", "录近八拍")}${key("preset", "平稳谱")}${key("clear", "清空")}${key("store", "暂存")}${key("recall", "取回")}</span>
            </div>
            <div class="grove-score">
              <span>敲击</span>${columns.map(i => `<span data-col="${i}">${i+1}</span>`).join("")}
              ${G.names.map((name, i) => `<span style="color:${colors[i]}" id="row${i}">${name}</span>` +
                columns.map(j => `<button data-col="${j}" data-g="toggle" data-i="${j}" data-v="${i}" aria-label="第${j+1}拍敲${name}" style="--tree:${colors[i]}"></button>`).join("")).join("")}
              <span title="重复一圈后的稳定落点。只计基础收振，不含温度、燃木、手动或反馈。">到达</span>${columns.map(i => `<div data-col="${i}" class="grove-result"></div>`).join("")}
            </div>
            <small id="groveEstimate"></small>
            <div class="grove-rules" id="groveRules" hidden>
              <label>电量 ≤ <select id="lowAt">${options([0,5,10,20], v=>v || "关")}</select> 改敲中榆</label>
              <label>温度 ≥ <select id="hotAt">${options([0,60,70,80,90], v=>v || "关")}</select> 优先敲东松</label>
            </div>
          </section>
        </div>
        <div class="grove-page grove-projects" hidden>
          ${Object.keys(G.projects).map(id => `<button data-g="build" data-v="${id}"><strong></strong><span></span><b></b></button>`).join("")}
        </div>
        <div class="grove-page grove-tests" hidden>
          ${G.challenges.map((c, i) => `<button data-g="test" data-v="${i}">
            <small>0${i+1}　／　${c.beats} 拍</small><strong>${c.name}</strong><span>${c.text}</span><span>奖励 · ${c.prize}</span><b></b></button>`).join("")}
          <small>开始时清空路上的回声。只测量新产生的功，消耗和产出照常结算。成绩可反复刷新。</small>
        </div>
        <div class="grove-page grove-notes" hidden>
          <section><h3>树根的回声</h3><div id="observations"></div>
            <details><summary>想不出下一种实验？</summary><p>把三枚鼓钉都往前挪各自的路程，看看哪一列会出现三种颜色。试试用一记单独的东松，把温度压回翻倍区。</p></details></section>
          <section><h3>实测记录</h3><ol id="groveLog"></ol></section>
        </div>
        <aside class="grove-side">
          <div><span>峰值 <b id="grovePeak"></b></span><span>代敲 <b id="groveAutoCount"></b></span><span>跳闸 <b id="groveTrips"></b></span></div>
          <div id="groveScope" aria-label="最近八拍实测功率">${columns.map(() => "<span></span>").join("")}</div>
          <div id="receiverControl"><label>拾振位置 <select id="receiver" title="移动时在途回声会消散">${options(columns.concat(8), n=>n+" 号")}</select></label><small id="receiverTip"></small></div>
          <div id="groveLoads">${Object.entries(toggles).map(([id, name])=>key("switch",name,id)).join("")}</div>
          <p id="groveSideText"></p>
        </aside>
      </div>`;
    rack.insertAdjacentHTML("beforebegin", `<div id="groveTrial" hidden><strong></strong><progress></progress><span></span>${key("cancel","撤回")}</div>`);
    const all = q => Array.from(panel.querySelectorAll(q));
    const tabButtons = all('[data-g="tab"]');
    const tapButtons = all(".grove-tap");
    const cards = all(".grove-projects button");
    const tests = all(".grove-tests button");
    const notes = all('[data-g="toggle"]');
    const receipts = all(".grove-result");
    const positions = all("[data-col]");
    const toggled = all('[data-g="switch"]');
    const incoming = all("#arrivals i");
    const scope = all("#groveScope span");
    const log = by("groveLog");
    const actions = Object.fromEntries(all("[data-g]").map(btn => [btn.dataset.g, btn]));
    const pageElements = all(".grove-page");
    const strokes = columns.map(() => []);
    positions.forEach(n => strokes[n.dataset.col].push(n));

    function open(index) {
      lastPage = index;
      tabButtons.forEach((btn, i) => {
        press(btn, index === i);
        pageElements[i].hidden = index !== i;
      });
    }
    open(0);

    function sound(pitch, level = 0.06, length = 0.45, wait = 0) {
      if (!audio || audio.state !== "running" || view.hidden || document.hidden) return;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const now = audio.currentTime + wait;
      osc.frequency.value = pitch;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(level, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(now);
      osc.stop(now + length + 0.01);
    }

    function invoke(type, value, index) {
      const state = handlers.getState();
      if (type === "audio") {
        if (!audio) audio = new AudioContext();
        const audible = by("groveSound").getAttribute("aria-pressed") !== "true";
        if (audible) audio.resume().then(() => sound(392));
        else audio.suspend();
        press(by("groveSound"), audible);
        txt("groveSound", audible ? "♫　声音开" : "♫　开声音");
        return;
      }
      if (type === "tab") {
        open(value);
        render(handlers.getState());
        return;
      }
      if (type === "heart") return act("heartbeat");
      if (type === "auto") return act("installController", "heart");
      if (type === "mine") return act("startJob", "mineHead");
      if (type === "rescue") return act("emergencyPulse");
      if (!command(type, value, index)) return;
      if (type === "tap" || type === "toggle") sound([196, 246.94, 293.66][type === "tap" ? index : value]);
      if (type === "build") {
        sound(523);
        if (value === "drum") open(0);
      }
      if (type === "test") open(0);
      if (type === "store") txt("groveFeedback", "这份鼓谱已暂存。随时可以取回。");
    }

    panel.addEventListener("click", e => {
      const button = e.target.closest("[data-g]");
      if (!button || button.disabled) return;
      const { g, v, i } = button.dataset;
      invoke(g, /^\d+$/.test(v) ? Number(v) : v, Number(i));
    });
    for (const id of ["hotAt", "lowAt", "receiver"]) {
      by(id).addEventListener("change", e => invoke(id, Number(e.target.value)));
    }
    document.addEventListener("keydown", e => {
      if (view.hidden || !view.classList.contains("active") || e.repeat || e.altKey || e.ctrlKey ||
          e.metaKey || e.target.closest("input,select,textarea,dialog,#diagnostics") ||
          document.querySelector("dialog[open]")) return;
      const state = handlers.getState();
      if (state.shutdown || state.clock.paused || state.world.depth) return;
      if (["1","2","3"].includes(e.key) && state.grove.active) invoke("tap", null, Number(e.key) - 1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        act(dir === state.world.direction ? "move" : "reverse");
      } else if (e.key.toLowerCase() === "e") act("pickup");
      else return;
      e.preventDefault();
    });
    by("groveSound").hidden = !global.AudioContext;

    function renderLand(g, state, tick) {
      const locked = g.test?.id === 0;
      const moving = G.canMove(g);
      const rx = x(g.receiver);
      const target = by("grovePickup");
      target.style.left = rx/9 + "%";
      const curve = (i, t) => {
        const origin = x(TRACK.trees[i]);
        const y = 84 - (1-t) ** 2 * 60 - 2 * (1-t) * t * (26 - 16 * i);
        return [origin + t * (rx - origin), y];
      };
      if (by("groveLines").dataset.at !== String(rx)) {
        by("groveLines").dataset.at = rx;
        by("groveLines").innerHTML = TRACK.trees.map((pos,i) => `<path d="M${x(pos)} 24 Q${(x(pos)+rx)/2} ${58 + 16*i} ${rx} 84" stroke="${colors[i]}"/>`).join("");
      }
      const waves = [];
      tapButtons.forEach((btn,i) => {
        const d = G.delay(g,i);
        const ready = state.world.trees.includes(TRACK.trees[i]);
        const queued = g.queued & bits[i];
        btn.disabled = !!(locked || state.clock.paused || state.shutdown || g.trip || queued || state.resources.energy < 0.25);
        btn.classList.toggle("queued", !!queued);
        btn.classList.toggle("mature", ready);
        btn.title = g.seen & (1 << bits[i]) ? descriptions[i] : "敲击一次耗 0.25 电";
        txt("distance" + i, queued ? "已敲" : (ready ? "◆ " : "") + (d ? d + " 拍" : "原地"));
        txt("row" + i, G.names[i] + " +" + d);
        for (let j = 0; j < d; j++) {
          if (!(g.flight[j] & bits[i])) continue;
          const fraction = (d - 1 - j + g.ms / 1000) / d;
          const [cx, cy] = curve(i, fraction);
          const [nx, ny] = curve(i, fraction + 0.25 / d);
          const [px, py] = curve(i, Math.max(0, fraction - 0.07));
          const glide = state.clock.paused || still.matches ? "" :
            `<animateTransform attributeName="transform" type="translate" from="0 0" to="${nx-cx} ${ny-cy}" dur=".25s" fill="freeze"/>`;
          waves.push(`<g stroke="${colors[i]}">${glide}<path d="M${px} ${py} L${cx} ${cy}" stroke-width="2"/><circle fill="${colors[i]}" cx="${cx}" cy="${cy}" r="3"/></g>`);
        }
      });
      if (waves.length || by("groveWaves").firstChild) by("groveWaves").innerHTML = waves.join("");
      if (tick) {
        const mask = g.lastHits[7];
        const work = g.lastPower[7];
        if (g.trip === 8) sound(69, 0.09, 1.2);
        if (work) {
          bits.forEach((bit,i) => {
            if (mask & bit) sound([392,493.88,587.33][i], 0.055, 1.7);
          });
          const flash = by("groveFlash");
          flash.style.setProperty("--at", rx/9 + "%");
          txt("groveFlash", (G.count(mask) > 1 ? G.chords[mask] + "  " : "") + "+" + number(work));
          if (!view.hidden && !still.matches) {
            flash.animate([{opacity:1,transform:"translate(-50%, 0)"},{opacity:0,transform:"translate(-50%, -45px)"}], 980);
            target.animate([{filter:"brightness(3)"},{filter:"brightness(1)"}], 650);
            if (G.count(mask) >= 2) {
              for (let i = 0; i < G.count(mask); i++) {
                const ring = document.createElement("i");
                ring.className = "grove-ripple";
                target.appendChild(ring);
                ring.animate([{ transform:"scale(.25)", opacity:.9 },{ transform:"scale(6)", opacity:0 }],
                  {duration:1050, delay:i*145, easing:"ease-out"}).onfinish = () => ring.remove();
              }
            }
          }
        }
      }
      txt("groveBank", number(g.bank));
      txt("groveRate", "近八拍 +" + number(g.lastPower.reduce((a,b) => a+b,0)));
      txt("groveNow", g.trip ? "断" : g.lastPower[7] ? "+" + number(g.lastPower[7]) : "静");
      incoming.forEach((slot, j) => {
        const m = g.flight[j] | g.reflection[j];
        if (slot.dataset.mask === String(m)) return;
        slot.dataset.mask = m;
        slot.innerHTML = bits.map((b,i) => `<b style="background:${b & m ? colors[i] : "#ffffff14"}"></b>`).join("");
        slot.parentElement.classList.toggle("unison", G.count(m) >= 2);
      });
      scope.forEach((bar, i) => {
        const power = g.lastPower[i];
        bar.style.setProperty("--size", Math.max(3, 100*power/Math.max(1,...g.lastPower)) + "%");
        bar.textContent = power || "";
        bar.title = (7 - i) + " 拍前 · " + (G.chords[g.lastHits[i]] || "静") + " · " + power + " 功";
        bar.classList.toggle("chord", G.count(g.lastHits[i]) > 1);
      });
      txt("groveHeat", g.heat + "°");
      by("heatMeter").value = g.heat;
      by("groveMeter").dataset.hot = g.trip ? "trip" : g.heat >= 50 ? "yes" : "no";
      txt("heatNote", g.trip ? "跳闸 · 还需 " + g.trip + " 拍" : "50° 翻倍 · 100° 跳闸 · 每拍 −" + G.cooling(g) + "°");
      txt("grovePeak", number(g.peak));
      txt("groveTrips", g.trips);
      txt("groveAutoCount", number(g.auto));
      by("receiver").disabled = !moving || locked;
      by("receiver").value = String(g.receiver);
      txt("receiverTip", moving ? "移动会清空在途回声" : "两声相遇后可移动");
      if (lastEvent !== g.event) {
        lastEvent = g.event;
        txt("groveFeedback", g.note);
        log.replaceChildren(...g.finds.map(line => {
          const li = document.createElement("li");
          li.textContent = line;
          return li;
        }));
      }
    }

    function renderScore(g, state, locked) {
      const cap = G.capacity(g);
      const used = G.pins(g.score);
      const history = G.pins(g.history);
      by("groveIntro").hidden = cap > 0;
      by("groveEditor").hidden = !cap;
      by("firstDrum").disabled = !G.canBuild(state,"drum") || state.clock.paused;
      if (!cap) {
        by("groveIntro").hidden = !!state.world.depth;
        txt("groveHint", g.imprint ? "已经记住" + G.chords[g.imprint.mask] + "合鸣。装好鼓后可一键还原。" :
          "每拍一秒。树名下的数字是声音走到拾振器要花的时间。");
        return;
      }
      txt("grovePins", "鼓钉 " + used + "/" + cap);
      txt("grovePlay", g.running ? "Ⅱ  停鼓" : "▶  循环");
      actions.play.disabled = !!(locked || !used || state.clock.paused);
      press(actions.play, g.running);
      for (const name of ["capture","preset","clear","recall"]) actions[name].disabled = locked;
      actions.capture.disabled ||= !history || history > cap;
      actions.capture.title = "最近敲了 " + history + " 声，需 " + history + " 枚鼓钉";
      actions.copy.hidden = !g.imprint;
      actions.copy.disabled = locked;
      if (g.imprint) actions.copy.title = "替换鼓谱，在第八拍还原" + G.chords[g.imprint.mask] + "合鸣。取功受温度和设备影响。";
      actions.recall.disabled ||= !g.saved;
      notes.forEach((btn,k) => {
        const selected = g.score[k % 8] & bits[Math.floor(k/8)];
        press(btn, selected);
        btn.disabled = locked || (!selected && used >= cap);
      });
      const result = G.pattern(g);
      let work = 0;
      let heat = -G.cooling(g) * 8;
      let energy = -used / 4;
      receipts.forEach((cell,i) => {
        const m = result[i];
        const hit = G.impact(m,g,state.world.trees);
        work += hit.work;
        heat += hit.heat;
        energy += hit.energy;
        if (cell.dataset.mask !== String(m)) {
          cell.dataset.mask = m;
          cell.innerHTML = bits.filter(b=>m & b).map(bit=>`<b style="background:${colors[bits.indexOf(bit)]}"></b>`).join("");
          cell.classList.toggle("unison", G.count(m)>1);
        }
        cell.title = m ? G.chords[m] + " · " + hit.work + " 功，热量 " + hit.heat : "无回波";
        strokes[i].forEach(node => node.classList.toggle("now", g.beat > 0 && (g.beat - 1) % 8 === i));
      });
      txt("groveEstimate", "每圈基础 " + number(work) + " 功 · 净电 " + (energy > 0 ? "+" : "") + energy +
        " · 净热 " + (heat > 0 ? "+" : "") + heat + "°　未计燃木、反馈和高温");
      by("groveRules").hidden = !g.level.relay;
      for (const id of ["hotAt","lowAt"]) {
        by(id).disabled = locked;
        by(id).value = String(g[id]);
      }
    }

    function renderWorkshop(g, state, locked) {
      const paused = state.clock.paused;
      const exhausted = g.level.drum >= 4;
      cards.forEach(btn => {
        const id = btn.dataset.v;
        const level = g.level[id];
        btn.disabled = paused || locked || !G.canBuild(state,id);
        if (btn.dataset.level === String(level)) return;
        btn.dataset.level = level;
        const cost = G.project(g, id);
        const effectsNow = {
          drum: level ? "鼓钉 " + G.capacity(g) + (exhausted ? " 枚" : " → " + (G.capacity(g) + 3)) : "反复演奏八拍，可放三枚鼓钉。",
          coil: "取功 ×" + 2**level + (cost ? " → ×" + 2**(level+1) + "，收振多升 2°。" : "，东松单响不升温。"),
          fins: "每拍降温 " + G.cooling(g) + "°" + (cost ? " → " + (G.cooling(g)+2) + "°" : ""),
        };
        btn.querySelector("strong").textContent = G.projects[id].name + (level ? "  " + level : "");
        btn.querySelector("span").textContent = effectsNow[id] || effects[id];
        btn.querySelector("b").textContent = cost ? cost[0] + " 功 · " + cost[1] + " 木" + (cost[2] ? " · " + cost[2] + " 料" : "") : "已装配";
        btn.classList.toggle("built", !cost);
      });
      toggled.forEach(b => {
        const id = b.dataset.v;
        b.hidden = !G.enabled(g,id);
        b.disabled = paused || locked;
        b.title = effects[id] || G.challenges[{charge:0, drill:1, mirror:2}[id]].prize;
        press(b,g.on[id]);
      });
      tests.forEach((btn,i) => {
        const c = G.challenges[i];
        btn.disabled = paused || !!g.test || !!g.trip || (!i && !g.running);
        btn.classList.toggle("won",g.won[i]);
        const label = (!i && !g.running) ? "需要先启动循环"
          : (g.won[i] ? "✓ 再试" : "试机") + "　·　最佳 " + number(g.best[i]) + " / " + number(c.target);
        const target = btn.querySelector("b");
        if (target.textContent !== label) target.textContent = label;
      });
      const t = g.test;
      const bar = by("groveTrial");
      bar.hidden = !t;
      if (t) {
        const c = G.challenges[t.id];
        bar.querySelector("strong").textContent = c.name + " · 剩 " + (c.beats - t.beats) + " 拍";
        bar.querySelector("progress").max = c.target;
        bar.querySelector("progress").value = t.value;
        bar.querySelector("span").textContent = number(t.value) + " / " + number(c.target);
        actions.cancel.disabled = paused;
      }
    }

    function render(state) {
      const g = state.grove;
      if (g !== previous) {
        previous = g;
        lastBeat = g.beat;
        lastEvent = -1;
        open(0);
      }
      const surface = !state.world.depth;
      const active = g.active;
      const noInput = state.clock.paused || state.shutdown;
      panel.classList.toggle("below", !surface);
      panel.classList.toggle("awake", active);
      by("groveFirst").hidden = !surface || g.active;
      by("groveLandscape").hidden = !active || !surface;
      by("groveMeter").hidden = !active;
      by("groveRescue").hidden = !state.shutdown;
      by("rescue").disabled = !state.emergency.charge || state.clock.paused;
      txt("rescue", "应急起搏 " + state.emergency.restartPulses + " / 3　·　余电 " + state.emergency.charge);
      rack.hidden = !active || state.shutdown;
      const core = Math.ceil(state.resources.core);
      txt("groveHeart", "起搏 " + core + "%");
      by("groveHeart").title = "耗 1 电，恢复 25% 核心";
      by("groveHeart").disabled = noInput || state.resources.energy < 1;
      by("groveHeart").classList.toggle("critical", core <= 30);
      by("groveAuto").hidden = state.controllers.heart.installed || !g.active;
      txt("groveAuto","自动起搏 · 3 木");
      by("groveAuto").disabled = noInput || state.resources.wood < 3;
      by("groveMine").hidden = state.unlocks.mining || !g.active;
      txt("groveMine", state.job?.id === "mineHead" ? "装配 " + Math.ceil(state.job.remainingMs/1000) + "s" : "掘进头 · 4 木");
      by("groveMine").disabled = noInput || !!state.job || state.resources.wood < JOBS.mineHead.cost.amount;
      const tick = lastBeat !== g.beat;
      const answered = panel.classList.contains("answered");
      panel.classList.toggle("answered",g.won[2]);
      if (tick && !answered && g.won[2]) {
        const echo = global.SilidoxData.PROLOGUE_RULES.ringSignature;
        echo.forEach((high,i) => sound(high ? 587.33 : 392,.055,1.5,i*.24));
        sound(196,.1,3,2.4);
      }
      lastBeat = g.beat;
      if (!active || state.shutdown) {
        by("groveTrial").hidden = true;
        return;
      }
      const locked = g.test?.id === 0;
      renderLand(g,state,tick);
      renderScore(g,state,locked);
      renderWorkshop(g,state,locked);
      if (lastPage === 3 && by("observations").dataset.seen !== String(g.seen)) {
        by("observations").dataset.seen = g.seen;
        by("observations").replaceChildren(...bits.map((bit,i) => {
        const line = document.createElement("p");
        line.textContent = g.seen & (1<<bit) ? descriptions[i] : G.names[i] + " · 尚未听过它单独抵达。";
        return line;
        }));
      }
      const tip = state.resources.energy < 3 ? "电量太低。可以燃木，或让中榆单独抵达。" :
        g.trip ? "回路过热，自动冷却中。单敲东松能降温。" :
        locked ? "长明测的是整套机器。试机期间锁定鼓谱，不接收手动敲击。" :
        !surface ? "地面设备保持运行。井下可以改谱、换挡，手动敲树需回到地面。" :
        lastPage === 1 ? "料指结构料，矿井在林地最右端。安装后的负载可在上方单独开关。" :
        !g.level.drum ? "敲树可按 1、2、3。左右键行走或掉头，E 收集。核心会衰减，自动起搏可以接手。" :
        !g.running ? "鼓钉定下敲击时刻。点亮格取下，再点空格放置。最下行是循环稳定后三路到达的时刻。" :
        !g.won[0] ? "让机器自己敲。想知道它能自己撑多久，可以去试机。" :
        state.job ? JOBS[state.job.id].name + " · 还需 " + Math.ceil(state.job.remainingMs/1000) + " 秒工作量。" :
        "累积取功 " + number(g.total) + "。成熟的树会改变读数。砍倒后还会慢慢长回来。";
      txt("groveSideText", tip);
    }
    return { render };
  }
  global.SilidoxGroveView = Object.freeze({ create });
})(globalThis);
