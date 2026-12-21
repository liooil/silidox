// Browser bootstrap, persistence, fixed-step scheduling, and module orchestration.
(function startSilidox(global) {
  const {
    CONTROLLERS,
    CONTROL_CONTEXTS,
    LADDER_STORAGE_KEY,
    LEGACY_META_STORAGE_KEY,
    SAVE_STORAGE_KEY,
    STEP_MS,
  } = global.SilidoxData;
  const Simulation = global.SilidoxSimulation;
  const Ladder = global.SilidoxLadder;
  const AutomationPlan = global.SilidoxAutomationPlan;
  const Opening = global.SilidoxOpening;
  const trial = new URLSearchParams(global.location.search).has("forest");
  const legacy = document.getElementById("legacyGame");
  if (!new URLSearchParams(global.location.search).has("legacy")) {
    global.SilidoxProductionView.start({ trial, editor: legacy.content.querySelector(".ladder-panel") });
    return;
  }
  document.getElementById("production").replaceWith(legacy.content);
  const saveKey = trial ? "silidox.forest.save.v1" : SAVE_STORAGE_KEY;
  const ladderKey = trial ? "silidox.forest.ladder.v1" : LADDER_STORAGE_KEY;
  document.getElementById("grovePreview").hidden = trial;
  document.getElementById("groveReturn").hidden = !trial;
  document.getElementById("groveReset").hidden = !trial;
  document.getElementById("groveReset").addEventListener("click", restartState);
  if (trial) document.title = "听山 · 独立试玩";

  let state = loadState();
  let saveAccumulator = 0;
  let ui;
  let opening;
  const rainDialog = document.getElementById("rainDialog");
  let rainView;
  rainDialog.addEventListener("close", () => {
    if (rainDialog.open) return;
    rainView?.dispose();
    rainView = null;
  });

  ui = global.SilidoxUI.create({
    onPrimaryAction() {
      act(state.shutdown ? "emergencyPulse" : "heartbeat");
    },
    onAction(action, payload) {
      return act(action, payload);
    },
    onRain() {
      if (!state.inner?.rain || state.shutdown || state.clock.paused) return;
      rainView?.dispose();
      rainDialog.showModal();
      rainView = global.SilidoxRainView.create(rainDialog, {
        rain: state.inner.rain,
        send: (input) => act("rain", input),
        exit: () => rainDialog.close(),
      });
    },
    onProgramSelect(programId) {
      Ladder.selectProgram(programId);
      render();
    },
    onDiagnosticsOpened() {
      Ladder.render();
    },
    onExportPlan: exportAutomationPlan,
    onRestart: restartState,
    onNewGame: clearNewSave,
    getState: () => state,
    getProgramStatus,
  });

  Ladder.init(ui.ladderElements, {
    storageKey: ladderKey,
    programId: "body.heart",
    getSignals: (programId) => signalsForProgram(programId),
    onChange() {
      render();
    },
  });

  opening = Opening?.create({
    autoContinueOnRendererFailure: true,
    cinematicLayout: true,
    getState: () => state,
    onStart({ restorePause }) {
      document.querySelector(".game-shell").inert = true;
      state.origin.pausedBeforeOpening = Boolean(restorePause);
      state.clock.paused = true;
      saveState();
      render();
    },
    onComplete({ restorePause }) {
      const shell = document.querySelector(".game-shell");
      shell.inert = false;
      if (!global.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        shell.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 780, easing: "ease-out" });
      }
      const pausedBeforeOpening =
        state.origin.pausedBeforeOpening == null
          ? Boolean(restorePause)
          : Boolean(state.origin.pausedBeforeOpening);
      Simulation.performAction(state, "completeOpening");
      state.clock.paused = pausedBeforeOpening;
      saveState();
      render();
    },
  });

  saveState();
  render();
  if (state.unlocks.environment) ui.selectWorkspace("environment");
  maybeStartOpening();
  global.setInterval(runStep, STEP_MS);
  global.addEventListener("beforeunload", saveState);

  function runStep() {
    // Deliberation and score playback are turn-based. Do not persist a pause
    // flag or charge the player for reading, even if they reload mid-chapter.
    if (rainDialog.open || opening?.active) return;
    const previousSamples = state.prologue.samples;
    const previousCasts = state.inner?.rain?.casts;
    const previousTrial = state.grove.test;
    Simulation.advance(state, STEP_MS, (programId, signals) =>
      Ladder.evaluateProgram(programId, signals),
    );
    saveAccumulator += STEP_MS;
    if (saveAccumulator >= 1000 || state.prologue.samples !== previousSamples ||
        state.inner?.rain?.casts !== previousCasts || state.grove.test !== previousTrial) {
      saveAccumulator = 0;
      saveState();
    }
    render();
  }

  function act(action, payload = null) {
    const changed = Simulation.performAction(state, action, payload);
    if (!changed) return false;
    saveState();
    render();
    return true;
  }

  function render() {
    ui.render(state, getProgramStatus());
    Ladder.render();
  }

  function signalsForProgram(programId) {
    const controllerId = CONTROL_CONTEXTS[programId]?.controllerId;
    return controllerId
      ? Simulation.controlSignals(state, controllerId)
      : { 0: false, 1: true };
  }

  function getProgramStatus() {
    const readyPrograms = {};
    const scanCosts = {};
    const signals = {};
    const evaluations = {};

    for (const programId of Object.keys(CONTROL_CONTEXTS)) {
      const currentSignals = signalsForProgram(programId);
      const result = Ladder.evaluateProgram(programId, currentSignals);
      readyPrograms[programId] = Ladder.programReady(programId);
      scanCosts[programId] = result.scanCost;
      signals[programId] = currentSignals;
      evaluations[programId] = result;
    }
    return { readyPrograms, scanCosts, signals, evaluations };
  }

  function loadState() {
    const legacyArchive = trial ? null : readLegacyArchive();
    const raw = localStorage.getItem(saveKey);
    if (!raw) return Simulation.createState(legacyArchive);

    try {
      return Simulation.normalizeState(JSON.parse(raw), legacyArchive);
    } catch {
      return Simulation.createState(legacyArchive);
    }
  }

  function readLegacyArchive() {
    const raw = localStorage.getItem(LEGACY_META_STORAGE_KEY);
    if (!raw) return null;
    try {
      return {
        importedAt: new Date().toISOString(),
        metaV1: JSON.parse(raw),
      };
    } catch {
      return {
        importedAt: new Date().toISOString(),
        metaV1Raw: raw,
      };
    }
  }

  function saveState() {
    state.clock.savedAt = Date.now();
    localStorage.setItem(saveKey, JSON.stringify(state));
  }

  function restartState() {
    if (!global.confirm(trial ? "重新开始听山试玩？只重置试玩的机体和鼓谱，保留试玩梯形图。"
      : "保留设备程序和旧纪元档案，重新开始当前机体进度？")) return;
    state = Simulation.createState(state.legacyArchive);
    saveState();
    ui.selectWorkspace("body");
    render();
    maybeStartOpening();
  }

  function clearNewSave() {
    if (
      !global.confirm(
        trial ? "清除听山试玩进度和试玩设备程序？正篇不受影响。" :
          "清除新版生存进度和设备程序？旧版 silidox.meta.v1 与 silidox.ladder.v2 不会删除。",
      )
    ) {
      return;
    }
    localStorage.removeItem(saveKey);
    localStorage.removeItem(ladderKey);
    global.location.reload();
  }

  function maybeStartOpening() {
    if (trial) {
      if (!state.origin.openingViewed) act("completeOpening");
      return;
    }
    opening?.showIfNeeded();
  }

  function exportAutomationPlan() {
    const plan = AutomationPlan.createPlan(state, Ladder.exportPrograms());
    const blob = new Blob([JSON.stringify(plan, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "silidox-automation-plan.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }
})(globalThis);
