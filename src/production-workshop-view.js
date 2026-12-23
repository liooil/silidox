(function workshopView(global) {
  const W = global.SilidoxWorkshop, C = global.SilidoxControl;
  const { workshop: spec } = global.SilidoxData.PRODUCTION;
  const esc = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const option = (key, label) => `<option value="${key}">${esc(label)}</option>`;
  const botArt = `<svg viewBox="0 0 100 86" aria-hidden="true">
    <ellipse cx="49" cy="78" rx="45" ry="6" fill="#090f0dc9"/>
    <g stroke="#291d19" stroke-width="3.2" stroke-linejoin="round">
      <path fill="#88502e" d="M7 60V26l7-4h34v41z"/><path d="M10 34h35m-35 9h35M10 51h35" stroke="#d19355"/>
      <path fill="#a46738" d="M20 25V7h11v18M17 7h17v6H17"/>
      <path fill="#bf8245" d="M31 26h36l11 16v25H31z"/>
      <path fill="#6b4532" d="M38 32h24v26H38z"/><path d="M42 39h16m-16 6h16m-16 6h16" stroke="#eebd80"/>
      <g class="pw-head">
        <path fill="#e2a75e" d="M48 11h34l7 12-6 14H48l-6-10z"/>
        <path fill="#1a302d" d="M60 18h27v12H60z"/><path d="M67 24h13" stroke="#9effcf" stroke-width="5"/>
        <path d="M48 12h31" stroke="#ffe1aa"/>
      </g>
      <path fill="#d39955" d="m70 38 20 9 5 15-7 2-4-11-17-6z"/>
      <circle cx="68" cy="43" r="6" fill="#ecd2a4"/>
      <path fill="#553d2c" d="M15 57h56l7 12-8 8H14L7 68z"/>
      <g fill="#cf904f"><circle cx="22" cy="67" r="10"/><circle cx="61" cy="67" r="10"/></g>
      <path d="M17 67h10m-5-5v10m34-5h10m-5-5v10" stroke="#714426"/>
    </g></svg>`;

  function create({ getState, act, controls, icon, stamp, html, text, bar, frozen }) {
    const $ = id => document.getElementById("pw" + id);
    let unit = 1;
    const drawing = () => $("Drawing").value;
    const builder = () => Number($("Builder").value);
    const reset = () => { unit = 1; $("Drawing").value = "bot"; $("Builder").value = "0"; };
    $("Portrait").innerHTML = botArt;
    $("Drawing").innerHTML = ["bot","frame","stone"].map(k => option(k,spec.drawings[k].name)).join("");
    $("Load").innerHTML = [0,1,2,3,4].map(n => option(n,n + " 木")).join("");
    $("Drawing").onchange = () => bench(getState());
    $("Builder").onchange = () => {
      if (builder()) {
        unit = builder();
        detail(getState());
      }
      bench(getState());
    };
    $("Focus").onclick = () => {
      $("Desk").scrollIntoView({ block:"center" });
      $("Fleet").querySelector('[aria-pressed="true"]')?.focus({ preventScroll:true });
    };
    $("Load").onchange = $("Plan").onchange = () => {
      if (!act("plan", { load: Number($("Load").value), program: $("Plan").value })) bench(getState());
    };
    $("Build").onclick = () => act("order", { unit: builder(), action: "assemble", drawing: drawing() });
    $("Program").onchange = () => act("assign", { unit, ref: $("Program").value });
    $("Edit").onclick = () => controls.open("woodbot",unit);
    $("New").onclick = () => controls.open("woodbot",unit,true);
    $("Toggle").onclick = () => act("toggleBot", { unit });
    $("Supply").onclick = () => act("supply", { unit });
    $("Orders").addEventListener("click", e => {
      if (e.target.dataset.order) act("order", { unit, action:e.target.dataset.order });
    });
    $("Fleet").addEventListener("click", e => {
      const el = e.target.closest("[data-unit]");
      if (!el) return;
      unit = Number(el.dataset.unit);
      detail(getState());
      bench(getState());
    });
    function bench(s) {
      const w = s.workshop;
      const previous = builder();
      html($("Builder"), option(0, "维") + w.bots.map(b => option(b.unit,W.name(b.unit))).join(""));
      $("Builder").value = W.botAt(s,previous) ? previous : 0;
      const programs = w.programs.map(p => option(p.id,p.name)).join("");
      html($("Plan"), option("", "未安装") + programs);
      html($("Program"), option("", "手动") + programs);
      $("Plan").value = w.plan.program;
      $("Load").value = w.plan.load;
      const b = W.botAt(s,builder()), key = drawing();
      const { cost, reason, job } = W.quote(s, b, "assemble", key);
      $("Options").hidden = key !== "bot";
      text($("Desc"), key === "bot" ? "木石机身 · 烧木供能，可采集、施工。图纸设置用于之后开工的订单。" :
        key === "frame" ? "预制部件。装配木机时自动抵扣 2 木、2 石、2 电和 5 秒。" :
        "交付维使用 · 每击 2 点，可伐木。");
      for (const el of $("Bench").querySelectorAll("select")) el.disabled = frozen();
      html($("Cost"), Object.entries(cost).map(([k,n]) => {
        const have = b && k === "energy" ? W.charge(b) : (b ? b.r : k === "frame" ? w : s.r)[k];
        return `<small class="${have < n ? "p-lack" : "p-met"}">${k === "frame" ? "机架 " : icon(k)}${Math.floor(have)}/${n}</small>`;
      }).join("") + `<small>${job.duration ? job.duration/1000+" 秒" : "即时"}</small>`);
      text($("Reason"), reason || W.name(builder()) + " · 使用自身库存");
      $("Build").disabled = !!reason || frozen();
      text($("Build"), "装配" + spec.drawings[key].name);
      const active = W.botAt(s,unit);
      $("Focus").hidden = !active;
      if (active) text($("Focus"), W.name(unit) + "　" + W.status(active) + "　› 查看");
    }
    function detail(s) {
      const w = s.workshop, b = W.botAt(s,unit);
      $("Detail").hidden = !b;
      if (!b) return;
      const working = w.bots.filter(x => x.job).length;
      text($("Count"), working + " 作业中　/　" + w.bots.length + " 台");
      html($("Fleet"),w.bots.map(x => `<button data-unit="${x.unit}" aria-pressed="${x === b}"
        class="${x.job ? "busy" : x.enabled && x.wait ? "wait" : ""}">${W.name(x.unit)}</button>`).join(""));
      const loc = W.location(b);
      text($("Name"),W.name(unit));
      text($("Location"),loc.path ? "矿井 · " + loc.path + " 线" : loc.pos ? "林地 · " + loc.pos + " 格" : "营地");
      text($("Status"),W.status(b));
      $("Status").classList.toggle("pw-low", !!(b.wait && b.enabled && !b.job));
      $("Portrait").classList.toggle("busy",!!b.job && !frozen());
      bar($("Progress"), b.job ? b.job.ms / b.job.duration : 0);
      const readings = W.inputs(s,b);
      html($("Stock"), ["energy","wood","stone","frame"].map(k =>
        `<span>${k === "frame" ? "机架" : icon(k)} <b>${readings[k]}</b> / ${spec.capacity[k]}</span>`).join(""));
      $("Program").value = b.program;
      $("Toggle").hidden = $("New").hidden = !b.program;
      text($("Toggle"),b.enabled ? "暂停接单" : "继续接单");
      $("Program").disabled = $("Toggle").disabled = frozen();
      $("Edit").disabled = frozen() || (!b.program && w.programs.length >= W.limit);
      $("New").disabled = frozen() || w.programs.length >= W.limit;
      $("Supply").disabled = frozen() || !!b.job || !s.r.wood || b.r.wood >= spec.capacity.wood;
      const st = C.current(s,"woodbot",unit);
      text($("Rule"), st ? st.name + " · " + (b.fault || C.describe("woodbot",st,b.hit)) : "");
      for (const el of $("Orders").querySelectorAll("[data-order]")) {
        const { reason, job } = W.quote(s,b,el.dataset.order);
        el.disabled = frozen() || !!reason;
        el.title = reason || job.duration/1000 + " 秒";
      }
      const cost = readings.woodCost;
      text($("Rates"), "每趟 4 份　·　" + (cost ? "采木需 " + cost + " 电" : "附近木材再生中") +
        "　·　采石需 8 电　·　1 木补 12 电　·　交付至营地，每次最多 4 份");
    }

    // Co-located machines share a marker. Keep the resource buttons clear.
    function scene(s, view, first, size) {
      const groups = new Map();
      for (const b of s.workshop.bots) {
        const loc = W.location(b);
        if (loc.path ? view !== "mine" : view !== "forest" || loc.pos < first || loc.pos >= first + size) continue;
        let x = loc.path ? 36 - 16 * loc.depth : 100 * (loc.pos - first + .5) / size;
        // Put the cart alongside Wei when both occupy the same patch.
        if (!loc.path && !s.path && Math.abs(loc.pos - s.position) < 1) {
          const wei = 100 * (s.position - first + .5) / size;
          x = wei + (loc.pos < s.position && wei > 16 ? -11 : 11);
        }
        const key = Math.round(x / 8);
        const group = groups.get(key) || { x, n:0, busy:false };
        group.n++;
        group.busy ||= !!b.job;
        groups.set(key, group);
      }
      html($("Scene"), [...groups.values()].map(g =>
        `<span class="${g.busy && !frozen() ? "busy" : ""}" style="left:${g.x}%">${botArt}${g.n > 1 ? "<b>×"+g.n+"</b>" : ""}</span>`).join(""));
    }
    function render(s, view, first, size) {
      const w = s.workshop;
      $("Bench").hidden = !W.available(s);
      $("Desk").hidden = !w.bots.length && !s.manual?.assembly && !w.frame;
      scene(s, view, first, size);
      if ($("Bench").hidden) return;
      bench(s);
      if ($("Desk").hidden) return;
      detail(s);
      html($("Log"), w.log.map(row => `<div><time>${stamp(row.time)}</time><b>${W.name(row.unit)}</b><span>${esc(row.text)}</span></div>`).join(""));
    }
    return { render, reset };
  }
  global.SilidoxWorkshopView = Object.freeze({ create });
})(globalThis);
