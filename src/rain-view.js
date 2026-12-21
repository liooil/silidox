// The same encounter is mounted in a modal in the game and in rain.html.
(function defineRainView(global) {
  const Rain = global.SilidoxRain;
  const sites = { old: "旧城", bridge: "石桥", new: "新邑" };
  const names = { old: "旧田", hold: "蓄云", new: "新田" };
  const chapters = ["辨名", "排雨", "应变", "托付"];
  const weatherNames = ["初风", "变风", "连风"];
  const chaptersByPhase = { predict: 0, compare: 0, score: 1, rules: 2, pledge: 3, sealed: 3 };
  const descriptions = {
    old: "石坛还在西岸。碑脚的刻线，正对着旧城外的田。",
    bridge: "两岸只通这一座桥。今夜有人在桥上晒刚收的谷种。",
    new: "三十里外，东岸灯火下。迁过去的县城，仍叫青溪。",
  };
  const arrow = '<svg viewBox="0 0 32 12" width="32" height="12" aria-hidden="true"><path d="M0 6h30L23 1m7 5-7 5" fill="none" stroke="currentColor"/></svg>';

  function create(root, { rain, send, exit, preview = false }) {
    const abort = new AbortController();
    let prediction = "old";
    let weather = rain.phase === "rules" ? 1 : 0;
    let timer = null;
    let hint = false;
    let result = "";
    root.innerHTML = `
      <div class="rain-book">
        <header class="rain-head">
          <div class="rain-brand">
            <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true">
              <g fill="none" stroke="currentColor">
                <circle cx="20" cy="20" r="16"/><ellipse cx="20" cy="20" rx="19" ry="6" transform="rotate(-25 20 20)"/>
                <path d="M20 0v40M6 13l28 14"/><circle cx="20" cy="20" r="4" fill="currentColor"/>
              </g>
            </svg>
            <span>SILIDOX</span><small>${preview ? "卷一试演" : "卷一"}</small>
          </div>
          <ol class="rain-path">${chapters.map(c => `<li>${c}</li>`).join("")}</ol>
          <div class="rain-tools">
            <button type="button" data-do="sound" aria-pressed="false" title="开启或关闭雨声与琴音">
              <svg width="19" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 8v4m4-8v12m4-15v18m4-13v8m4-6v4" stroke="currentColor" stroke-width="1.5"/></svg>
              <span>音景</span>
            </button>
            <button type="button" data-do="exit">${preview ? "进入正篇" : "返回内景"}</button>
          </div>
        </header>
        <div class="rain-map">
          <img class="rain-art" src="./assets/qingxi.png" alt="月下青溪。维与裴照真俯瞰西岸旧城、河上石桥和东岸的新县城。">
          <canvas aria-hidden="true"></canvas>
          ${Object.entries(sites).map(([id, name]) => `
          <button class="rain-pin" type="button" data-site="${id}">
            <span>${name}<b></b></span><i></i>
          </button>`).join("")}
          <div class="rain-title">
            <span>衡朝　⁄　青溪旧坛</span>
            <h1>雨落何处<em>卷<br>一</em></h1>
          </div>
        </div>
        <div class="rain-desk"></div>
      </div>`;
    const find = selector => root.querySelector(selector);
    const book = find(".rain-book");
    const desk = find(".rain-desk");
    const scene = global.SilidoxRainScene.create(find("canvas"));
    const pins = Array.from(root.querySelectorAll(".rain-pin"));
    const steps = Array.from(root.querySelectorAll(".rain-path li"));
    if (!global.AudioContext) find('[data-do="sound"]').hidden = true;

    function pinsAt(totals = null, flow = {}) {
      for (const pin of pins) {
        const id = pin.dataset.site;
        const choose = rain.phase === "predict";
        pin.disabled = !choose;
        pin.classList.toggle("chosen", choose && id === prediction);
        pin.classList.toggle("wet", !!flow[id]);
        pin.classList.toggle("danger", id === "bridge" && totals?.bridge > 0);
        if (choose) pin.setAttribute("aria-pressed", String(id === prediction));
        else pin.removeAttribute("aria-pressed");
        pin.querySelector("b").textContent = totals
          ? rain.phase === "compare" ? `${totals[id]} 分` : `${totals[id]} / ${Rain.quota[id] ?? 0}`
          : "";
      }
      scene.setFlow(flow);
    }

    function button(action, label, value = "", primary = true) {
      return `<button type="button" data-do="${action}" data-value="${value}" class="${primary ? "rain-gold" : "rain-plain"}">${label}${primary ? arrow : ""}</button>`;
    }

    function speech(who, text, detail) {
      return `<div class="rain-speech"><div class="rain-speaker">${who}</div>
        <p>${text}</p><div class="rain-detail">${detail}</div></div>`;
    }

    function opening() {
      if (rain.phase === "predict") {
        pinsAt();
        return `${speech("裴照真　·　巡界使",
          "“青溪县往东迁了三十里。坛没搬，碑也没换。你说，今夜这场雨，会落在哪儿？”",
          "石碑残文　<span class='rain-inscription'>泽 被 青 溪</span>")}
          <div class="rain-choice">
            <div class="rain-speaker">维　⁄　MCSU–32500</div>
            <strong>推定落点　${sites[prediction]}</strong>
            <div class="rain-detail">${descriptions[prediction]}</div>
            ${button("predict", "照碑行雨")}
            <small>点选图中地名可更改预测</small>
          </div>`;
      }
      const pulse = Rain.probe(true);
      pinsAt(pulse, pulse);
      return `${speech("维　⁄　MCSU–32500",
        "“雨落在了新邑。石坛的坐标没变，变的是‘青溪’。”",
        `预测 · ${sites[rain.guess]}　/　实测 · 新邑一分　/　${rain.guess === "new" ? "落点吻合，原因未知。" : "落点偏离预测。"}`)}
        <div class="rain-choice">
          <div class="rain-speaker">裴照真</div>
          <p>“那就遮住这四个字。只照碑脚的刻线，再试一回。”</p>
          ${button("compare", "循址试雨")}
        </div>`;
    }

    function trouble(run) {
      const i = run.frames.findIndex(f => f.flow.bridge);
      if (i >= 0) return run.frames[i].action === "hold"
        ? `第 ${i + 1} 拍云满溢出。至多蓄四分，提前一拍放雨。`
        : `第 ${i + 1} 拍有横风，雨被卷上桥。试着在风起时蓄云。`;
      const t = run.totals;
      if (t.held) return `云中还剩 ${t.held} 分，最后一拍要把雨放完。`;
      if (t.old !== Rain.quota.old) return t.old > Rain.quota.old
        ? `旧田多 ${t.old - Rain.quota.old} 分，把余雨送往东岸。`
        : `旧田还缺 ${Rain.quota.old - t.old} 分，从新田分些雨来。`;
      if (rain.phase === "rules") {
        return weatherNames.every((_, i) => Rain.forecast(rain, i).ok)
          ? "三场风都能护住桥上的谷种。可以验谱了。"
          : "这一场过了。点选标 × 的风场，看看哪一拍出了差错。";
      }
      return "两岸水足，桥面无雨。可以验谱了。";
    }

    function grid(run, editable) {
      const head = run.frames.map((f, i) => `<div data-beat="${i}" class="${f.wind ? "crosswind" : ""}">
        <small>${i + 1}</small><strong>${f.wind ? "风" : "静"} ${f.amount}</strong></div>`).join("");
      const rows = Object.entries(names).map(([id, label]) => `
        <span>${label}</span>${run.frames.map((f, i) => {
          const selected = editable ? f.planned === id : f.action === id;
          const title = `第 ${i + 1} 拍，${f.wind ? "横风" : "无风"}，来水 ${f.amount} 分，${label}`;
          return `<button type="button" data-beat="${i}" data-note="${id}" aria-pressed="${selected}" aria-label="${title}" title="${title}" ${editable ? "" : "disabled"}>${selected ? "◆" : "·"}</button>`;
        }).join("")}`).join("");
      const receipt = run.frames.map((f, i) => {
        const v = f.flow;
        const fell = [v.old && `旧${v.old}`, v.new && `新${v.new}`, v.bridge && `桥${v.bridge}`].filter(Boolean);
        const parts = fell.map(item => `<span>${item}</span>`).join("");
        return `<div data-beat="${i}" class="receipt ${v.bridge ? "spill" : ""}">${parts || `蓄${f.totals.held}`}</div>`;
      }).join("");
      return `<div class="rain-score"><span>来水</span>${head}${rows}<span>落点</span>${receipt}</div>`;
    }

    function editor() {
      const manual = rain.phase === "score";
      const run = Rain.forecast(rain, weather);
      pinsAt(run.totals);
      const rules = [
        ["shelter", "听风", "遇风蓄云，风停即往谱中下一处田放雨"],
        ["divert", "分水", "一岸水足，余雨转送另一岸"],
      ].map(([id, title, text]) =>
        `<button class="rain-rule" type="button" data-rule="${id}" aria-pressed="${rain[id]}"><b>${rain[id] ? "◆" : "◇"} ${title}</b><span>${text}</span></button>`
      ).join("");
      const explanation = manual
        ? `<p>循址，雨落旧城。循名，雨落新邑。桥上还晾着两岸的谷种。</p>
          <p class="rain-detail">维把取能环的八拍接进雨坛，0 引一分水，1 引两分。每拍点选一行。横风会卷走一分到桥上。蓄云可留四分，下次放雨一起落下。</p>
          ${hint ? '<p class="rain-tip">先把三个风拍都改成蓄云。再找能凑成五分的两拍给旧田，其余送新田。</p>' : ""}`
        : `<p>“明日风向变了，难道你还在这儿守着？”</p>
          <div class="rain-rules">${rules}</div>`;
      const tabs = weatherNames.map((label, i) =>
        `<button type="button" data-weather="${i}" aria-pressed="${weather === i}">${label} ${Rain.forecast(rain, i).ok ? "✓" : "×"}</button>`
      ).join("");
      return `<div class="rain-instructions">
          <div class="rain-speaker">${manual ? "手排雨谱　⁄　八拍" : "刻入道痕　⁄　三场风"}</div>
          <h2>旧田五分，新田七分，桥上无雨。</h2>
          ${explanation}
        </div>
        <div class="rain-program">
          <div class="rain-score-head">
            ${manual ? '<span>巨构档案　·　' + global.SilidoxData.PROLOGUE_RULES.ringSignature.join(" ") + '</span>' : '<div class="rain-weathers">' + tabs + '</div>'}
            ${manual ? button("hint", hint ? "收起提示" : "求提示", "", false) : button("edit", "重排八拍", "", false)}
          </div>
          ${grid(run, manual)}
          <div class="rain-run"><div role="status" class="rain-result">${result || trouble(run)}</div>
          ${button("verify", manual ? "试演八拍" : "验三场风")}</div>
        </div>`;
    }

    function finish() {
      pinsAt(Rain.forecast(rain).totals, { old: 1, new: 1 });
      const shared = rain.keeper === "village";
      if (rain.phase === "pledge") {
        return `${speech("裴照真　·　巡界使",
          "“三场风，桥上的谷子一粒也没湿。可要是哪天田里不想要雨了，谁能叫它停？”",
          "她把一面小铜锣搁在石头上，锣槌横在你和她之间。")}
          <div class="rain-choice">
            <div class="rain-speaker">雨谱已成　·　择掌锣之人</div>
            ${button("entrust", "交给乡人 · 按需自动行雨", "village")}
            ${button("entrust", "留给维 · 每次亲自启雨", "self", false)}
            <small>每次耗丹田灵力 12，林地再生提前 30 秒。可改托。</small>
          </div>`;
      }
      return `${speech("青溪勘录　·　已结",
        shared ? "“要记我的名字？”她把锣递给桥头晒谷的妇人。“你记她的。以后得听她的。”"
          : "“我收着。”维把锣挂在胸前。裴照真在纸上添了一行。<br>“若它不在，须先寻它。”",
        `${rain.guess === "new" ? "首测吻合" : "首测修正"}　·　${rain.score.map(k => names[k][0]).join(" ")}　·　听风、分水`)}
        <div class="rain-choice">
          <div class="rain-speaker">道痕　⁄　青溪行雨</div>
          <strong>${shared ? "乡人掌锣　·　自动" : "维掌锣　·　手动"}</strong>
          <div class="rain-detail">${preview ? "试演到此封卷，不写入正式存档。正篇凝成零式道痕后可赴旧坛。" : "零式运行时，每次耗灵力 12，林地再生提前 30 秒。林地长满即止。"}</div>
          ${button("exit", preview ? "进入正篇" : "返回内景")}
          <div class="rain-links">${button("changeKeeper", "改托掌锣人", "", false)}
          ${preview ? button("again", "再演一次", "", false) : ""}</div>
        </div>`;
    }

    function render() {
      const focus = document.activeElement;
      const selector = focus && desk.contains(focus) ? ["note", "rule", "weather", "do"]
        .filter(key => focus.dataset[key]).map(key => `[data-${key}="${focus.dataset[key]}"]`).join("") : "";
      const beat = focus?.dataset.beat;
      const stage = chaptersByPhase[rain.phase];
      const editing = stage === 1 || stage === 2;
      book.classList.toggle("is-editing", editing);
      steps.forEach((step, i) => {
        step.classList.toggle("past", i < stage);
        if (i === stage) step.setAttribute("aria-current", "step");
        else step.removeAttribute("aria-current");
      });
      desk.innerHTML = editing ? editor() : stage === 0 ? opening() : finish();
      if (selector) find(".rain-desk " + selector + (beat ? `[data-beat="${beat}"]` : ""))?.focus({ preventScroll: true });
    }

    function play() {
      const manual = rain.phase === "score";
      const sequence = manual ? [0] : [0, 1, 2];
      let beat = 0;
      let windIndex = 0;
      let run;
      const duration = global.matchMedia("(prefers-reduced-motion: reduce)").matches ? 160 : manual ? 600 : 310;
      function tick() {
        if (beat === 0) {
          weather = sequence[windIndex];
          run = Rain.forecast(rain, weather);
          render();
          desk.querySelectorAll("button").forEach(btn => { btn.disabled = true; });
          const skip = find('[data-do="verify"]');
          skip.disabled = false;
          skip.dataset.do = "skip";
          skip.textContent = "跳至结果";
        }
        const step = run.frames[beat];
        pinsAt(step.totals, step.flow);
        scene.chime(beat);
        desk.querySelectorAll("[data-beat]").forEach(el => {
          el.classList.toggle("playing", Number(el.dataset.beat) === beat);
        });
        find(".rain-result").textContent = `${weatherNames[weather]} · 第 ${beat + 1} 拍　${names[step.action]}　云中 ${step.totals.held} 分`;
        beat++;
        timer = setTimeout(() => {
          if (beat === run.frames.length) {
            if (!run.ok || ++windIndex === sequence.length) return resolveRun();
            beat = 0;
          }
          tick();
        }, duration);
      }
      tick();
    }

    function resolveRun() {
      clearTimeout(timer);
      timer = null;
      if (send({ type: "verify" })) {
        weather = rain.phase === "rules" ? 1 : 0;
        result = "";
        hint = false;
        scene.chime(4);
      } else {
        weather = weatherNames.findIndex((_, i) => !Rain.forecast(rain, i).ok);
        result = `${weatherNames[weather]}未过。${trouble(Rain.forecast(rain, weather))}`;
      }
      render();
    }

    root.addEventListener("click", event => {
      const btn = event.target.closest("button");
      if (!btn || btn.disabled) return;
      const { do: action, value, note, beat, rule, site, weather: nextWeather } = btn.dataset;
      if (action === "exit") return exit();
      if (action === "sound") {
        btn.setAttribute("aria-pressed", String(scene.toggleSound()));
        return;
      }
      if (action === "skip") return resolveRun();
      if (timer !== null) return;
      result = "";
      if (site) {
        prediction = site;
        scene.chime(Object.keys(sites).indexOf(site) * 2);
      } else if (note) {
        send({ type: "note", index: Number(beat), value: note });
        scene.chime(Number(beat));
      } else if (rule) {
        send({ type: "toggle", value: rule });
      } else if (nextWeather != null) {
        weather = Number(nextWeather);
      } else if (action === "hint") {
        hint = !hint;
      } else if (action === "again" && preview) {
        Object.assign(rain, Rain.create());
        prediction = "old";
        weather = 0;
      } else if (action === "verify") {
        return play();
      } else if (action === "compare") {
        const pulse = Rain.probe(false);
        pinsAt(pulse, pulse);
        scene.chime(0);
        btn.disabled = true;
        btn.textContent = "旧城收到一分雨";
        timer = setTimeout(() => {
          timer = null;
          send({ type: "compare" });
          render();
        }, 1600);
        return;
      } else {
        if (!send({ type: action, value: action === "predict" ? prediction : value })) return;
        if (action === "edit") weather = 0;
        scene.chime(4);
      }
      render();
    }, { signal: abort.signal });

    render();
    return {
      dispose() {
        clearTimeout(timer);
        abort.abort();
        scene.dispose();
        root.replaceChildren();
      },
    };
  }

  global.SilidoxRainView = Object.freeze({ create });
})(globalThis);
