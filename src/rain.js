// 青溪旧坛。A score is a bounded data sequence. The same evaluator drives
// the preview, each test run and the validated technique in the world.
(function defineRain(global) {
  const drops = global.SilidoxData.PROLOGUE_RULES.ringSignature.map(bit => bit + 1);
  const winds = [[0, 3, 5], [1, 6], [1, 2, 6]];
  const commands = ["old", "hold", "new"];
  const quota = { old: 5, new: 7 };
  const cost = drops.reduce((sum, value) => sum + value, 0);
  const periodMs = 30000;
  const stepsPerBeat = global.SilidoxData.INNER_RULES.cycleMs / global.SilidoxData.STEP_MS;
  const durationSteps = drops.length * stepsPerBeat;

  function create() {
    return {
      phase: "predict", guess: null,
      score: ["old", "old", "old", "new", "new", "new", "new", "new"],
      shelter: false, divert: false, keeper: null,
      casts: 0, cooldownMs: 0, step: 0,
    };
  }

  // The inscription and a survey coordinate address different places. Only
  // these observations are known to the machine, not the reason for them.
  function probe(byName) {
    return { old: byName ? 0 : 1, bridge: 0, new: byName ? 1 : 0, held: 0 };
  }

  function forecast(rain, weather = 0) {
    const totals = { old: 0, bridge: 0, new: 0, held: 0 };
    const frames = drops.map((amount, i) => {
      const wind = winds[weather].includes(i);
      const planned = rain.score[i];
      // With feedback, the next destination in the score still owns the
      // buffered cloud. Only the timing of the release follows the wind.
      const action = rain.shelter
        ? wind ? "hold" : rain.score.slice(i).find(cmd => cmd !== "hold") ?? "new"
        : planned;
      const flow = { old: 0, new: 0, bridge: 0 };
      let load = totals.held + amount;
      if (action === "hold") {
        totals.held = Math.min(4, load);
        flow.bridge = load - totals.held;
      } else {
        totals.held = 0;
        if (wind) {
          flow.bridge = 1;
          load--;
        }
        const room = Math.max(0, quota[action] - totals[action]);
        flow[action] = rain.divert ? Math.min(load, room) : load;
        flow[action === "old" ? "new" : "old"] = load - flow[action];
      }
      for (const site of ["old", "bridge", "new"]) totals[site] += flow[site];
      return { amount, wind, planned, action, flow, totals: { ...totals } };
    });
    const ok = totals.old === quota.old && totals.new === quota.new && !totals.bridge && !totals.held;
    return { frames, totals, ok };
  }

  function validScore(rain) {
    return forecast({ ...rain, shelter: false, divert: false }).ok;
  }

  function verified(rain) {
    return winds.every((_, i) => forecast(rain, i).ok);
  }

  // No arbitrary strings from a save or UI are evaluated, including rule names.
  function act(rain, input) {
    if (!rain || !input) return false;
    const { type, value, index } = input;
    switch (rain.phase) {
      case "predict":
        if (type !== "predict" || !["old", "bridge", "new"].includes(value)) return false;
        rain.guess = value;
        rain.phase = "compare";
        return true;
      case "compare":
        if (type !== "compare") return false;
        rain.phase = "score";
        return true;
      case "score":
        if (type === "note" && commands.includes(value) &&
            Number.isInteger(index) && index >= 0 && index < drops.length) {
          rain.score[index] = value;
          return true;
        }
        if (type !== "verify" || !validScore(rain)) return false;
        rain.phase = "rules";
        return true;
      case "rules":
        if (type === "edit") {
          rain.shelter = rain.divert = false;
          rain.phase = "score";
          return true;
        }
        if (type === "toggle" && ["shelter", "divert"].includes(value)) {
          rain[value] = !rain[value];
          return true;
        }
        if (type !== "verify" || !verified(rain)) return false;
        rain.phase = "pledge";
        return true;
      case "pledge":
        if (type !== "entrust" || !["village", "self"].includes(value)) return false;
        rain.keeper = value;
        rain.phase = "sealed";
        return true;
      case "sealed":
        if (type !== "changeKeeper") return false;
        rain.keeper = rain.keeper === "self" ? "village" : "self";
        return true;
      default:
        return false;
    }
  }

  function normalize(raw) {
    const rain = create();
    const phases = ["predict", "compare", "score", "rules", "pledge", "sealed"];
    const stage = phases.indexOf(raw?.phase);
    if (stage < 1 || !act(rain, { type: "predict", value: raw.guess })) return rain;
    if (stage < 2) return rain;
    act(rain, { type: "compare" });
    if (Array.isArray(raw.score)) {
      raw.score.slice(0, drops.length).forEach((value, index) => act(rain, { type: "note", index, value }));
    }
    if (stage < 3 || !act(rain, { type: "verify" })) return rain;
    rain.shelter = raw.shelter === true;
    rain.divert = raw.divert === true;
    if (stage < 4 || !act(rain, { type: "verify" })) return rain;
    if (stage < 5 || !act(rain, { type: "entrust", value: raw.keeper })) return rain;
    rain.casts = Number.isSafeInteger(raw.casts) && raw.casts >= 0 ? raw.casts : 0;
    rain.cooldownMs = Number.isFinite(raw.cooldownMs)
      ? Math.max(0, Math.min(periodMs, raw.cooldownMs)) : 0;
    // A manual start precedes the first tick. An automatic start occurs in it.
    const elapsedSteps = (periodMs - rain.cooldownMs) / global.SilidoxData.STEP_MS;
    if (Number.isInteger(raw.step) && raw.step > 0 && raw.step <= durationSteps &&
        (raw.step === elapsedSteps + 1 || raw.step === elapsedSteps + 2)) {
      rain.step = raw.step;
    }
    return rain;
  }

  global.SilidoxRain = Object.freeze({
    create, act, normalize, forecast, probe, quota: Object.freeze(quota),
    cost, periodMs, stepsPerBeat, durationSteps, weatherCount: winds.length,
  });
})(globalThis);
