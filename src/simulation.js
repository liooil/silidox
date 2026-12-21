// Deterministic survival simulation. DOM and localStorage access stay outside this module.
(function defineSilidoxSimulation(global) {
  const {
    CONTROLLERS,
    FOREST_RULES,
    INDUSTRY_RULES,
    INNER_RULES,
    JOBS,
    MINING_RULES,
    OPENING_ORIGINS,
    PROLOGUE_RULES,
    RESEARCH_MODEL,
    RESOURCE_LIMITS,
    STARTING_RESOURCES,
    STEP_MS,
    SURVIVAL_RULES,
    TRACK,
  } = global.SilidoxData;
  const Grove = global.SilidoxGrove;

  function createState(legacyArchive = null) {
    return {
      version: 2,
      origin: createOriginState(false),
      prologue: createPrologue(),
      stage: "recovery",
      clock: {
        elapsedMs: 0,
        paused: false,
        savedAt: 0,
      },
      resources: { ...STARTING_RESOURCES },
      grove: Grove.create(),
      unlocks: {
        body: true,
        environment: false,
        workshop: false,
        mining: false,
        anomaly: false,
        research: false,
        inner: false,
      },
      milestones: {
        manualHeartbeats: 0,
        manualMoves: 0,
        branchPickups: 0,
        chops: 0,
        fuelBurns: 0,
        digs: 0,
        deepestDepth: 0,
        orePickups: 0,
        shutdowns: 0,
      },
      controllers: {
        heart: createControllerState("heart"),
        drive: createControllerState("drive"),
        pickup: createControllerState("pickup"),
        excavator: createControllerState("excavator"),
      },
      structures: {
        mineHead: false,
        bench: false,
        generator: false,
        sensor: false,
        processor: false,
        lingchu: false,
      },
      control: {
        currentLoad: 0,
        lifetimeWork: 0,
      },
      emergency: {
        charge: 3,
        rechargeMs: 0,
        restartPulses: 0,
      },
      world: {
        position: TRACK.start,
        depth: 0,
        direction: 1,
        trees: [],
        treeRespawn: initialTreeRespawn(),
        branches: [...TRACK.branches],
        branchRespawn: {},
        minePath: null,
        mineNodes: [],
        oreSurveyVersion: 1,
        mineProgress: {},
      },
      anomaly: {
        revealed: false,
        samples: 0,
        confirmed: false,
      },
      research: {
        modelVersion: 0,
        completed: false,
        observations: [],
        conclusions: [],
      },
      industry: {
        processorMs: 0,
        batches: 0,
      },
      inner: null,
      job: null,
      shutdown: false,
      legacyArchive,
      logs: [
        createLog("info", "损坏前最后可恢复记录：克尔黑洞取能环。", 0),
        createLog("warn", "核心主电路掉线。隔离电容足以起搏一次，等待操作。", 0),
        createLog("info", "当前只能读取最低限度的机体状态。", 0),
      ],
    };
  }
  function initialTreeRespawn() {
    return Object.fromEntries(
      TRACK.trees.map((position, index) => [
        position,
        FOREST_RULES.initialTreeGrowthMs +
          index * FOREST_RULES.initialTreeGrowthStepMs,
      ]),
    );
  }

  function createOriginState(openingViewed) {
    const origin = OPENING_ORIGINS.kerrBlackHole;
    return {
      id: origin.id,
      name: origin.name,
      memory: origin.memory,
      accident: origin.accident,
      openingViewed: Boolean(openingViewed),
      openingCompletedAtMs: null,
      pausedBeforeOpening: null,
    };
  }

  function createControllerState(id) {
    return {
      id,
      available: false,
      installed: false,
      mode: "manual",
      intervalMs: 0,
      scanMs: 0,
      lastScanCost: 0,
      outputCount: 0,
      energySpent: 0,
    };
  }

  function normalizeState(value, legacyArchive = null) {
    if (!value || typeof value !== "object" || value.version !== 2) {
      return createState(legacyArchive);
    }

    const base = createState(value.legacyArchive ?? legacyArchive);
    base.grove = Grove.normalize(value.grove);
    base.origin = normalizeOriginState(value.origin);
    base.stage = typeof value.stage === "string" ? value.stage : base.stage;
    base.clock.elapsedMs = finite(value.clock?.elapsedMs, 0, Number.MAX_SAFE_INTEGER);
    base.clock.paused = Boolean(value.clock?.paused);
    base.clock.savedAt = finite(value.clock?.savedAt, 0, Number.MAX_SAFE_INTEGER);

    for (const resource of Object.keys(base.resources)) {
      base.resources[resource] = finite(
        value.resources?.[resource],
        0,
        RESOURCE_LIMITS[resource],
      );
    }

    for (const key of Object.keys(base.unlocks)) {
      base.unlocks[key] = Boolean(value.unlocks?.[key]);
    }
    base.unlocks.body = true;

    for (const key of Object.keys(base.milestones)) {
      base.milestones[key] = Math.floor(finite(value.milestones?.[key], 0, 999999));
    }
    if (value.milestones?.chops == null && value.milestones?.pickups != null) {
      base.milestones.chops = Math.floor(finite(value.milestones.pickups, 0, 999999));
    }

    for (const id of Object.keys(base.controllers)) {
      const stored = value.controllers?.[id];
      if (!stored || typeof stored !== "object") continue;
      base.controllers[id] = {
        ...base.controllers[id],
        available: Boolean(stored.available),
        installed: Boolean(stored.installed),
        mode: ["manual", "preset", "ladder"].includes(stored.mode)
          ? stored.mode
          : "manual",
        intervalMs: finite(stored.intervalMs, 0, 600000),
        scanMs: finite(stored.scanMs, 0, 600000),
        lastScanCost: finite(stored.lastScanCost, 0, 999999),
        outputCount: Math.floor(finite(stored.outputCount, 0, 999999999)),
        energySpent: finite(stored.energySpent, 0, 999999999),
      };
      if (!base.controllers[id].installed) base.controllers[id].mode = "manual";
    }

    for (const key of Object.keys(base.structures)) {
      base.structures[key] = Boolean(value.structures?.[key]);
    }

    base.control.currentLoad = finite(value.control?.currentLoad, 0, 999999);
    base.control.lifetimeWork = finite(value.control?.lifetimeWork, 0, 999999999);
    base.emergency.charge = Math.floor(finite(value.emergency?.charge, 0, 3));
    base.emergency.rechargeMs = finite(value.emergency?.rechargeMs, 0, 60000);
    base.emergency.restartPulses = Math.floor(
      finite(value.emergency?.restartPulses, 0, SURVIVAL_RULES.emergencyPulsesRequired),
    );

    base.world.position = Math.floor(finite(value.world?.position, 0, TRACK.length - 1));
    base.world.direction = value.world?.direction === -1 ? -1 : 1;
    base.world.trees = Array.isArray(value.world?.trees)
      ? value.world.trees
          .filter((position) => Number.isInteger(position) && TRACK.trees.includes(position))
          .filter((position, index, list) => list.indexOf(position) === index)
      : [...TRACK.trees];
    base.world.branches = Array.isArray(value.world?.branches)
      ? value.world.branches
          .filter((position) => Number.isInteger(position) && TRACK.branches.includes(position))
          .filter((position, index, list) => list.indexOf(position) === index)
      : [];
    base.world.branchRespawn = {};
    if (value.world?.branchRespawn && typeof value.world.branchRespawn === "object") {
      for (const position of TRACK.branches) {
        const remaining = Number(value.world.branchRespawn[position]);
        if (Number.isFinite(remaining)) {
          base.world.branchRespawn[position] = Math.max(
            0,
            Math.min(remaining, FOREST_RULES.branchRespawnMs),
          );
        }
      }
    }
    for (const position of TRACK.branches) {
      if (
        !base.world.branches.includes(position) &&
        !Object.hasOwn(base.world.branchRespawn, position)
      ) {
        base.world.branchRespawn[position] = FOREST_RULES.branchRespawnMs;
      }
    }
    base.world.treeRespawn = {};
    if (value.world?.treeRespawn && typeof value.world.treeRespawn === "object") {
      const initial = initialTreeRespawn();
      for (const position of TRACK.trees) {
        if (base.world.trees.includes(position)) continue;
        // A missing growth step in older builds serialized NaN as null.
        const timer = value.world.treeRespawn[position];
        const remaining = timer === null || Number.isNaN(timer) ? initial[position] : Number(timer);
        if (Number.isFinite(remaining)) {
          base.world.treeRespawn[position] = Math.max(
            0,
            Math.min(remaining, FOREST_RULES.treeRespawnMs),
          );
        }
      }
    }
    for (const position of TRACK.trees) {
      if (
        !base.world.trees.includes(position) &&
        !Object.hasOwn(base.world.treeRespawn, position)
      ) {
        base.world.treeRespawn[position] = FOREST_RULES.treeRespawnMs;
      }
    }
    const storedMineNodes = Array.isArray(value.world?.mineNodes)
      ? value.world.mineNodes.filter(validMinePath)
      : [];
    base.world.mineNodes = [];
    for (const path of storedMineNodes) {
      addMinePathWithAncestors(base.world.mineNodes, path);
    }
    if (base.world.mineNodes.length === 0 && Array.isArray(value.world?.excavated)) {
      for (const key of value.world.excavated) {
        if (!validLegacyMineCellKey(key)) continue;
        const cell = parseLegacyMineCellKey(key);
        addMinePathWithAncestors(base.world.mineNodes, legacyMinePath(cell.position, cell.depth));
      }
    }
    base.world.mineNodes = [...new Set(base.world.mineNodes)].sort(compareMinePaths);

    const storedPath = validMinePath(value.world?.minePath) ? value.world.minePath : null;
    const legacyDepth = Math.floor(finite(value.world?.depth, 0, MINING_RULES.maxDepth));
    if (storedPath && base.world.mineNodes.includes(storedPath)) {
      base.world.minePath = storedPath;
    } else if (legacyDepth > 0) {
      base.world.minePath = legacyMinePath(base.world.position, legacyDepth);
      addMinePathWithAncestors(base.world.mineNodes, base.world.minePath);
    }
    if (base.world.minePath) base.world.position = TRACK.mineEntrance;
    base.world.depth = base.world.minePath?.length ?? 0;

    base.world.mineProgress = {};
    const storedProgress = value.world?.mineProgress;
    if (storedProgress && typeof storedProgress === "object") {
      for (const [path, progress] of Object.entries(storedProgress)) {
        restoreMineProgress(base.world, path, progress);
      }
    } else if (value.world?.digProgress && typeof value.world.digProgress === "object") {
      for (const [key, progress] of Object.entries(value.world.digProgress)) {
        if (!validLegacyMineCellKey(key)) continue;
        const cell = parseLegacyMineCellKey(key);
        restoreMineProgress(base.world, legacyMinePath(cell.position, cell.depth), progress);
      }
    }

    const excavatedDepths = base.world.mineNodes.map((path) => path.length);
    base.milestones.digs = Math.max(base.milestones.digs, base.world.mineNodes.length);
    base.milestones.deepestDepth = Math.max(
      base.milestones.deepestDepth,
      base.world.depth,
      ...excavatedDepths,
    );

    base.anomaly.revealed = Boolean(value.anomaly?.revealed);
    base.anomaly.samples = Math.floor(finite(value.anomaly?.samples, 0, 3));
    base.anomaly.confirmed = Boolean(value.anomaly?.confirmed);
    base.research.modelVersion = Math.floor(
      finite(value.research?.modelVersion, 0, 1),
    );
    base.research.completed = Boolean(value.research?.completed);
    base.research.observations = normalizeResearchRecords(value.research?.observations);
    base.research.conclusions = normalizeResearchRecords(value.research?.conclusions);
    base.industry.processorMs = finite(value.industry?.processorMs, 0, 600000);
    base.industry.batches = Math.floor(finite(value.industry?.batches, 0, 999999));
    base.inner = normalizeInnerRuntime(value.inner);
    if (base.structures.lingchu && !base.inner) {
      base.inner = createInnerRuntime();
    }
    base.shutdown = Boolean(value.shutdown);
    if (base.shutdown) base.resources.core = 0;

    if (value.job && JOBS[value.job.id]) {
      const definition = JOBS[value.job.id];
      base.job = {
        id: definition.id,
        durationMs: definition.durationMs,
        remainingMs: finite(value.job.remainingMs, 0, definition.durationMs),
      };
    }

    if (Array.isArray(value.logs)) {
      base.logs = value.logs
        .slice(-80)
        .filter((entry) => entry && typeof entry.text === "string")
        .map((entry) =>
          createLog(
            ["info", "good", "warn", "bad"].includes(entry.type) ? entry.type : "info",
            entry.text,
            finite(entry.atMs, 0, Number.MAX_SAFE_INTEGER),
          ),
        );
    }

    // Original maps awarded ore only at depth two and at the anomaly.
    // Reconcile completed digs once. Elapsed wall time plays no role.
    if (value.world?.oreSurveyVersion == null) {
      let recovered = 0;
      for (const path of base.world.mineNodes) {
        if (path.length <= MINING_RULES.guaranteedOreDepth || path === TRACK.anomalyPath) continue;
        const ore = oreAtPath(path);
        if (!ore) continue;
        recovered += ore;
        base.milestones.orePickups++;
      }
      if (recovered) {
        const before = base.resources.ore;
        addResource(base, "ore", recovered);
        log(base, "good", `复核已掘矿路，回收漏计矿石 ${base.resources.ore - before}。`);
      }
    }
    base.prologue = normalizePrologue(value.prologue, base);
    if (base.unlocks.environment && woodGathered(base)) base.grove.active = true;
    applyDerivedUnlocks(base);
    return base;
  }

  function createPrologue(phase = "pulse", route = "core") {
    return { phase, route, sampleMs: 0, samples: 0 };
  }

  function normalizePrologue(value, state) {
    // Old saves that reached the forest keep their progress. Earlier saves
    // carry a prior manual pulse into the new console instead of resetting.
    if (state.unlocks.environment || state.stage !== "recovery") {
      const p = createPrologue("done");
      if (value?.phase === "done" && value.samples === 2) p.samples = 2;
      return p;
    }
    if (!value || typeof value !== "object") {
      return createPrologue(state.milestones.manualHeartbeats > 0 ? "scan" : "pulse");
    }
    const phases = ["pulse", "scan", "noise", "sync", "signal"];
    const phase = phases.includes(value.phase) ? value.phase : "pulse";
    const p = createPrologue(phase, value.route === "sensor" ? "sensor" : "core");
    if (phase === "sync") {
      p.route = "sensor";
      p.sampleMs = finite(value.sampleMs, 0, PROLOGUE_RULES.cycleMs - STEP_MS);
      p.samples = Math.floor(finite(value.samples, 0, 1));
    }
    if (phase === "signal") p.samples = 2;
    return p;
  }

  function inPrologue(state) {
    return !state.unlocks.environment && state.prologue.phase !== "done";
  }

  function prologueAction(state, action, payload) {
    const p = state.prologue;
    if (!inPrologue(state) || state.clock.paused || state.shutdown) return false;
    if (action === "heartbeat" && p.phase === "pulse") {
      // Isolated boot power is independent of the damaged main bus.
      addResource(state, "core", SURVIVAL_RULES.heartbeatRestore);
      state.milestones.manualHeartbeats += 1;
      state.controllers.heart.outputCount += 1;
      p.phase = "scan";
      log(state, "good", "隔离电容完成一次起搏。主电路恢复，检测到林地下方有窄带信号。");
      return true;
    }
    if (action === "prologueRoute" && ["scan", "noise"].includes(p.phase)) {
      p.route = p.route === "core" ? "sensor" : "core";
      return true;
    }
    if (action === "prologueScan" && p.phase === "scan" && p.route === "sensor") {
      p.phase = "noise";
      log(state, "warn", "宽窗扫描被起搏脉冲盖住。改用门控，只在两次起搏之间读数。");
      return true;
    }
    if (action === "prologueSync" && p.phase === "noise" && p.route === "sensor") {
      p.phase = "sync";
      p.sampleMs = 0;
      return true;
    }
    if (action === "prologueExplore" && p.phase === "signal") {
      if (payload != null && ![4, 6, 8].includes(payload)) return false;
      state.grove.receiver = payload ?? 8;
      p.phase = "done";
      p.route = "core";
      state.unlocks.environment = true;
      state.controllers.heart.available = true;
      addResource(state, "core", Math.max(0, 75 - state.resources.core));
      state.stage = "survival";
      log(state, "good", "锁定林地下方的信号，主电路完成自检，地表执行器已解锁。");
      return true;
    }
    return false;
  }

  function advancePrologue(state, deltaMs) {
    const p = state.prologue;
    if (p.phase !== "sync") return;
    const previous = p.sampleMs;
    p.sampleMs += deltaMs;
    if (previous < PROLOGUE_RULES.quietWindowMs && p.sampleMs >= PROLOGUE_RULES.quietWindowMs) {
      p.samples += 1;
      if (p.samples === 2) {
        p.phase = "signal";
        log(state, "good", "停发探测脉冲后，第二次仍收到同样节律。信号源未知。");
        return;
      }
      log(state, "info", "第一次静默采样得到清晰回波。关闭探测发射器，再比对一次。");
    }
    p.sampleMs %= PROLOGUE_RULES.cycleMs;
  }

  function normalizeOriginState(value) {
    if (!value || typeof value !== "object") {
      return createOriginState(true);
    }
    const isKnownOrigin = value.id === OPENING_ORIGINS.kerrBlackHole.id;
    const origin = createOriginState(
      isKnownOrigin ? Boolean(value.openingViewed) : true,
    );
    origin.openingCompletedAtMs =
      value.openingCompletedAtMs == null
        ? null
        : finite(value.openingCompletedAtMs, 0, Number.MAX_SAFE_INTEGER);
    origin.pausedBeforeOpening =
      value.pausedBeforeOpening == null ? null : Boolean(value.pausedBeforeOpening);
    return origin;
  }

  function finite(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.min(max, Math.max(min, number));
  }
  function normalizeResearchRecords(value) {
    if (!Array.isArray(value)) return [];
    return value
      .slice(-12)
      .filter((record) => record && typeof record === "object")
      .map((record) => ({
        id: typeof record.id === "string" ? record.id : "unknown",
        label: typeof record.label === "string" ? record.label : "未命名观测",
        value: typeof record.value === "string" ? record.value : "未记录",
        confidence: typeof record.confidence === "string" ? record.confidence : "unknown",
      }));
  }
  function normalizeInnerObservations(value) {
    if (!Array.isArray(value)) return [];
    return value
      .slice(-12)
      .filter((observation) => observation && typeof observation === "object")
      .map((observation, index) => ({
        id:
          typeof observation.id === "string"
            ? observation.id
            : `pulse-${index + 1}`,
        pulse: Math.floor(
          finite(
            observation.pulse,
            index + 1,
            INNER_RULES.manualPulsesRequired,
          ),
        ),
        atStep: Math.floor(finite(observation.atStep, 0, 999999)),
        touchPressure: finite(observation.touchPressure, 0, 999),
        refinePressure: finite(observation.refinePressure, 0, 999),
        dantianPressure: finite(observation.dantianPressure, 0, 999),
        purity: finite(observation.purity, 0, 1),
        temperature: finite(observation.temperature, 20, 300),
        stability: finite(observation.stability, 0, 100),
        faults: Array.isArray(observation.faults)
          ? observation.faults
              .filter((fault) => typeof fault === "string")
              .slice(0, 12)
          : [],
        eventCount: Math.floor(finite(observation.eventCount, 0, 80)),
      }));
  }


  function createPractice() {
    return {
      buffer: false, feedback: false, mode: "idle",
      elapsedMs: 0, marked: false, status: "", supported: 0,
    };
  }

  function normalizePractice(value) {
    const p = createPractice();
    p.buffer = Boolean(value?.buffer);
    p.feedback = p.buffer && Boolean(value?.feedback);
    p.marked = p.feedback && Boolean(value?.marked);
    p.mode = value?.mode === "trial" && !p.marked
      ? "trial" : value?.mode === "support" && p.marked ? "support" : "idle";
    p.elapsedMs = Math.floor(
      finite(value?.elapsedMs, 0, INNER_RULES.cycleMs * INNER_RULES.stableCyclesRequired) / STEP_MS,
    ) * STEP_MS;
    p.status = typeof value?.status === "string" ? value.status.slice(0, 240) : "";
    p.supported = finite(value?.supported, 0, 999999);
    return p;
  }

  function createInnerRuntime() {
    const kernel = global.SilidoxInnerLandscape;
    if (!kernel?.createInnerState) return null;
    return {
      version: 1,
      active: false,
      pulseMs: 0,
      manualPulses: 0,
      lastEventCount: 0,
      observations: [],
      practice: createPractice(),
      rain: null,
      kernel: kernel.createInnerState(),
    };
  }

  function normalizeInnerRuntime(value) {
    if (!value || typeof value !== "object") return null;
    const kernel = global.SilidoxInnerLandscape;
    if (!kernel?.normalizeInnerState) return null;
    const practice = normalizePractice(value.practice);
    return {
      version: 1,
      active: Boolean(value.active) && finite(value.pulseMs, 0, INNER_RULES.pulseDurationMs) > 0,
      pulseMs: finite(value.pulseMs, 0, INNER_RULES.pulseDurationMs),
      manualPulses: Math.floor(
        finite(value.manualPulses, 0, INNER_RULES.manualPulsesRequired),
      ),
      lastEventCount: Math.floor(finite(value.lastEventCount, 0, 999999)),
      observations: normalizeInnerObservations(value.observations),
      practice,
      rain: practice.marked ? global.SilidoxRain.normalize(value.rain) : null,
      kernel: kernel.normalizeInnerState(value.kernel),
    };
  }

  function createLog(type, text, atMs) {
    return { type, text, atMs };
  }

  function log(state, type, text) {
    state.logs.push(createLog(type, text, state.clock.elapsedMs));
    if (state.logs.length > 80) state.logs.splice(0, state.logs.length - 80);
  }

  function advance(state, deltaMs, evaluateProgram = null) {
    if (state.clock.paused || deltaMs <= 0) return state;

    const boundedDelta = Math.min(deltaMs, 1000);
    state.clock.elapsedMs += boundedDelta;

    if (state.shutdown) {
      advanceEmergencyCharge(state, boundedDelta);
      state.control.currentLoad = 0;
      if (state.inner) {
        stopPractice(state.inner.practice, "机体停机，周天已停止。");
        state.inner.active = false;
        state.inner.pulseMs = 0;
      }
      return state;
    }

    if (inPrologue(state)) {
      advancePrologue(state, boundedDelta);
      return state;
    }

    state.resources.core = clampResource(
      "core",
      state.resources.core -
        (SURVIVAL_RULES.coreDecayPerSecond * boundedDelta) / 1000,
    );

    if (state.resources.core <= 0) {
      enterShutdown(state);
      return state;
    }

    advanceWoodGenerator(state, boundedDelta);

    Grove.advance(state, boundedDelta);
    let jobTime = boundedDelta;
    if (state.job && state.grove.on.gear && state.grove.bank >= 4 * boundedDelta / 1000) {
      state.grove.bank -= 4 * boundedDelta / 1000;
      jobTime *= 4;
    }
    advanceJob(state, jobTime);
    advanceControllers(state, boundedDelta, evaluateProgram);
    advanceBranches(state, boundedDelta);
    advanceTrees(state, boundedDelta);
    advanceProcessor(state, boundedDelta);
    advanceInner(state, boundedDelta);
    applyControlEnergy(state, boundedDelta);
    return state;
  }

  function advanceEmergencyCharge(state, deltaMs) {
    if (state.emergency.charge >= SURVIVAL_RULES.emergencyPulsesRequired) return;
    state.emergency.rechargeMs += deltaMs;
    while (
      state.emergency.rechargeMs >= SURVIVAL_RULES.emergencyRechargeMs &&
      state.emergency.charge < SURVIVAL_RULES.emergencyPulsesRequired
    ) {
      state.emergency.rechargeMs -= SURVIVAL_RULES.emergencyRechargeMs;
      state.emergency.charge += 1;
    }
  }

  function enterShutdown(state) {
    Grove.endTest(state.grove, "机体停机。");
    state.resources.core = 0;
    state.shutdown = true;
    stopPractice(state.inner?.practice, "机体停机，周天已停止。");
    state.milestones.shutdowns += 1;
    state.emergency.charge = 0;
    state.emergency.rechargeMs = 0;
    state.emergency.restartPulses = 0;
    log(state, "bad", "核心归零，机体进入低功耗停机。已有进度保持不变。");
  }

  function applyControlEnergy(state, deltaMs) {
    const load = calculateControlLoad(state);
    state.control.currentLoad = load;
    state.control.lifetimeWork += (load * deltaMs) / 1000;
    const energy =
      load * SURVIVAL_RULES.controlEnergyPerWork * (deltaMs / 1000);
    if (energy > 0) addResource(state, "energy", -energy);
  }

  function advanceWoodGenerator(state, deltaMs) {
    const availableWood = state.resources.wood - FOREST_RULES.generatorWoodReserve;
    if (!state.structures.generator || availableWood <= 0) return;
    const needed = Math.max(
      0,
      FOREST_RULES.generatorReserveTarget - state.resources.energy,
    );
    if (needed <= 0) return;

    const generated = Math.min(
      needed,
      (FOREST_RULES.generatorEnergyPerSecond * deltaMs) / 1000,
      availableWood * FOREST_RULES.energyPerWood,
    );
    if (generated <= 0) return;
    spendResource(state, "wood", generated / FOREST_RULES.energyPerWood);
    addResource(state, "energy", generated);
  }

  function calculateControlLoad(state) {
    return Object.values(state.controllers).reduce((total, controller) => {
      if (!controller.installed || controller.mode === "manual") return total;
      if (controller.mode === "preset") {
        return total + CONTROLLERS[controller.id].presetLoad;
      }
      return total + controller.lastScanCost;
    }, 0);
  }

  function advanceControllers(state, deltaMs, evaluateProgram) {
    for (const controller of Object.values(state.controllers)) {
      if (!controller.installed || controller.mode === "manual") continue;
      if (controller.mode === "preset") {
        advancePresetController(state, controller, deltaMs);
      } else {
        advanceLadderController(state, controller, deltaMs, evaluateProgram);
      }
    }
  }

  function advancePresetController(state, controller, deltaMs) {
    const definition = CONTROLLERS[controller.id];
    controller.intervalMs += deltaMs;
    if (controller.intervalMs < definition.presetIntervalMs) return;
    controller.intervalMs %= definition.presetIntervalMs;

    if (controller.id === "heart") applyHeartbeat(state, "preset");
    if (controller.id === "drive") presetDrive(state);
    if (controller.id === "pickup") pickup(state, "preset");
    if (controller.id === "excavator") presetExcavator(state);
  }

  function advanceLadderController(state, controller, deltaMs, evaluateProgram) {
    controller.scanMs += deltaMs;
    if (
      controller.scanMs < SURVIVAL_RULES.controllerScanMs ||
      typeof evaluateProgram !== "function"
    ) {
      return;
    }
    controller.scanMs %= SURVIVAL_RULES.controllerScanMs;

    const definition = CONTROLLERS[controller.id];
    const result =
      evaluateProgram(definition.programId, controlSignals(state, controller.id)) ?? {};
    const outputs = Array.isArray(result.outputs) ? result.outputs : [];
    controller.lastScanCost = finite(result.scanCost, 0, 999999);
    if (outputs.length === 0) return;

    if (controller.id === "heart" && outputs.includes("Q0")) {
      applyHeartbeat(state, "ladder");
    }
    if (controller.id === "drive") {
      if (outputs.includes("Q2")) ascend(state, "ladder");
      else if (outputs.includes("Q1")) reverse(state, "ladder");
      else if (outputs.includes("Q0")) move(state, "ladder");
    }
    if (controller.id === "pickup" && outputs.includes("Q0")) {
      pickup(state, "ladder");
    }
    if (controller.id === "excavator") {
      if (outputs.includes("Q1")) digBranch(state, "R", "ladder");
      else if (outputs.includes("Q0")) digBranch(state, "L", "ladder");
    }
  }

  function controlSignals(state, controllerId) {
    if (controllerId === "heart") {
      return {
        I0: state.resources.core <= 50,
        I1: state.shutdown,
        0: false,
        1: true,
      };
    }
    if (controllerId === "drive") {
      return {
        I0: atBoundary(state),
        I1: state.world.position === TRACK.start,
        I2: state.world.depth > 0,
        0: false,
        1: true,
      };
    }
    if (controllerId === "excavator") {
      return {
        I0: canDigBranch(state, "L"),
        I1: canDigBranch(state, "R"),
        I2: state.world.depth < MINING_RULES.maxDepth,
        0: false,
        1: true,
      };
    }
    return {
      I0: pickupAvailable(state),
      0: false,
      1: true,
    };
  }

  function performAction(state, action, payload = null) {
    if (action === "togglePause") {
      state.clock.paused = !state.clock.paused;
      return true;
    }
    if (action === "completeOpening") return completeOpening(state);
    if (action === "emergencyPulse") return emergencyPulse(state);
    if (state.shutdown) return false;
    if (inPrologue(state)) return prologueAction(state, action, payload);
    if (action === "grove") return Grove.command(state, payload);

    if (action === "heartbeat") return manualHeartbeat(state);
    if (action === "move") return move(state, "manual");
    if (action === "reverse") return reverse(state, "manual");
    if (action === "pickup") return pickup(state, "manual");
    if (action === "digLeft" || action === "digRight") {
      return manualDig(state, action === "digLeft" ? "L" : "R");
    }
    if (action === "digDown") return digBranch(state, "L", "manual");
    if (action === "ascend") return ascend(state, "manual");
    if (action === "burnWood") return burnWood(state);
    if (action === "innerPulse") return innerPulse(state);
    if (action === "rain") {
      if (state.clock.paused || !state.unlocks.inner || !state.inner?.practice.marked) return false;
      const rain = state.inner.rain;
      if (payload?.type === "cast") return rain?.keeper === "self" && startRain(state);
      if (payload?.type === "stop" && rain?.step) {
        rain.step = 0;
        log(state, "info", `${rain.keeper === "village" ? "乡人" : "维"}鸣锣止雨。本次不催生林木，已用灵力不返还。`);
        return true;
      }
      if (!global.SilidoxRain.act(rain, payload)) return false;
      if (payload.type === "entrust" || payload.type === "changeKeeper") {
        log(state, "good", rain.keeper === "village"
          ? "止雨锣已交给乡人。零式将按林地需要自动行雨。"
          : "止雨锣留在机体上。行雨须由维亲自启动。");
      }
      return true;
    }
    if (action === "buildInnerBuffer" || action === "setInnerFeedback" ||
        action === "startInnerPractice" || action === "stopInnerPractice") {
      return practiceAction(state, action);
    }
    if (action === "installController") return installController(state, payload);
    if (action === "setControllerMode") {
      return setControllerMode(state, payload?.id, payload?.mode);
    }
    if (action === "startJob") return startJob(state, payload);
    return false;
  }

  function completeOpening(state) {
    if (!state.origin) state.origin = createOriginState(false);
    if (state.origin.openingViewed) return false;
    state.origin.openingViewed = true;
    state.origin.openingCompletedAtMs = state.clock.elapsedMs;
    state.origin.pausedBeforeOpening = null;
    log(state, "info", "巨构施工记录已归档：保留引力与时空数据残片。");
    return true;
  }

  function manualHeartbeat(state) {
    const applied = applyHeartbeat(state, "manual");
    if (!applied) return false;

    state.milestones.manualHeartbeats += 1;
    if (state.milestones.manualHeartbeats >= 3) {
      state.controllers.heart.available = true;
    }
    return true;
  }

  function applyHeartbeat(state, source) {
    if (!spendResource(state, "energy", SURVIVAL_RULES.manualHeartbeatEnergy)) {
      if (source === "manual") log(state, "warn", "能源不足，无法释放核心脉冲。");
      return false;
    }

    addResource(state, "core", SURVIVAL_RULES.heartbeatRestore);
    const controller = state.controllers.heart;
    controller.outputCount += 1;
    controller.energySpent += SURVIVAL_RULES.manualHeartbeatEnergy;
    if (source === "manual") {
      log(state, "good", `手动脉冲完成，核心恢复至 ${Math.ceil(state.resources.core)}%。`);
    }
    return true;
  }

  function emergencyPulse(state) {
    if (!state.shutdown || state.emergency.charge < 1) return false;
    state.emergency.charge -= 1;
    state.emergency.restartPulses += 1;
    if (state.emergency.restartPulses < SURVIVAL_RULES.emergencyPulsesRequired) {
      log(
        state,
        "warn",
        `应急起搏 ${state.emergency.restartPulses}/${SURVIVAL_RULES.emergencyPulsesRequired}。`,
      );
      return true;
    }

    state.shutdown = false;
    state.resources.core = 25;
    state.resources.energy = Math.max(state.resources.energy, 3);
    state.emergency.charge = 0;
    state.emergency.restartPulses = 0;
    log(state, "good", "低功耗重启完成。机体恢复响应。");
    return true;
  }

  function move(state, source) {
    if (!state.unlocks.environment || state.world.depth > 0 || atBoundary(state)) return false;
    if (!spendResource(state, "energy", SURVIVAL_RULES.moveEnergy)) return false;
    state.world.position += state.world.direction;
    state.controllers.drive.outputCount += 1;
    state.controllers.drive.energySpent += SURVIVAL_RULES.moveEnergy;
    if (source === "manual") {
      state.milestones.manualMoves += 1;
      if (state.milestones.manualMoves >= 3) state.controllers.drive.available = true;
      log(state, "info", `沿地表移动至横向位置 ${state.world.position}。`);
    }
    return true;
  }

  function reverse(state, source) {
    if (!state.unlocks.environment || state.world.depth > 0) return false;
    if (!spendResource(state, "energy", SURVIVAL_RULES.reverseEnergy)) return false;
    state.world.direction *= -1;
    state.controllers.drive.outputCount += 1;
    state.controllers.drive.energySpent += SURVIVAL_RULES.reverseEnergy;
    if (source === "manual") log(state, "info", "行走方向已切换。");
    return true;
  }

  function presetDrive(state) {
    if (state.world.depth > 0) return;
    if (atBoundary(state)) reverse(state, "preset");
    else move(state, "preset");
  }

  function pickup(state, source) {
    if (!state.unlocks.environment || state.world.depth > 0) return false;
    if (branchAtPosition(state)) return pickupBranch(state, source);
    if (treeAtPosition(state)) return harvestTree(state, source);
    return false;
  }

  function pickupBranch(state, source) {
    if (!spendResource(state, "energy", SURVIVAL_RULES.pickupEnergy)) return false;
    state.world.branches = state.world.branches.filter(
      (position) => position !== state.world.position,
    );
    state.world.branchRespawn[state.world.position] = FOREST_RULES.branchRespawnMs;
    addResource(state, "wood", FOREST_RULES.woodPerBranch);
    state.milestones.branchPickups += 1;
    Grove.disturb(state, state.world.position, false);
    recordPickup(state);
    if (source === "manual") {
      log(
        state,
        "good",
        `拾取树枝完成：木材 +${FOREST_RULES.woodPerBranch}。可用于建设或投入燃烧。`,
      );
    }
    return true;
  }

  function harvestTree(state, source) {
    if (!spendResource(state, "energy", SURVIVAL_RULES.pickupEnergy)) return false;
    state.world.trees = state.world.trees.filter(
      (position) => position !== state.world.position,
    );
    state.world.treeRespawn[state.world.position] = FOREST_RULES.treeRespawnMs;
    addResource(state, "wood", FOREST_RULES.woodPerTree);
    state.milestones.chops += 1;
    Grove.disturb(state, state.world.position, true);
    recordPickup(state);
    if (source === "manual") {
      log(
        state,
        "good",
        `伐木完成：木材 +${FOREST_RULES.woodPerTree}。下一轮林木再生很慢。`,
      );
    }
    return true;
  }

  function recordPickup(state) {
    state.controllers.pickup.outputCount += 1;
    state.controllers.pickup.energySpent += SURVIVAL_RULES.pickupEnergy;
    state.controllers.pickup.available = true;
    state.unlocks.workshop = true;
  }

  function presetExcavator(state) {
    if (state.world.depth >= MINING_RULES.maxDepth) return ascend(state, "preset");
    const left = mineTargetPath(state, "L");
    const right = mineTargetPath(state, "R");
    if (left && !state.world.mineNodes.includes(left)) return digBranch(state, "L", "preset");
    if (right && !state.world.mineNodes.includes(right)) return digBranch(state, "R", "preset");
    if (state.world.depth > 0) return ascend(state, "preset");
    return false;
  }

  function manualDig(state, branch) {
    const progress = mineBranchProgress(state, branch);
    if (!progress.open && progress.required - progress.current > 1 &&
        state.grove.on.drill && state.grove.bank >= 12 && canDigBranch(state, branch)) {
      state.grove.bank -= 12;
      state.world.mineProgress[progress.path] = Math.min(progress.current + 2, progress.required - 1);
    }
    return digBranch(state, branch, "manual");
  }

  function digBranch(state, branch, source) {
    if (!canDigBranch(state, branch)) return false;
    const targetPath = mineTargetPath(state, branch);
    const targetDepth = targetPath.length;
    const excavator = state.controllers.excavator;

    if (state.world.mineNodes.includes(targetPath)) {
      if (!spendResource(state, "energy", MINING_RULES.verticalMoveEnergy)) return false;
      state.world.minePath = targetPath;
      state.world.depth = targetDepth;
      state.world.position = TRACK.mineEntrance;
      excavator.outputCount += 1;
      excavator.energySpent += MINING_RULES.verticalMoveEnergy;
      if (source === "manual") {
        log(state, "info", `进入${branch === "L" ? "左下" : "右下"}支路，当前深度 ${targetDepth}。`);
      }
      return true;
    }

    if (!spendResource(state, "energy", MINING_RULES.digEnergy)) return false;
    const progress = (state.world.mineProgress[targetPath] ?? 0) + 1;
    state.world.mineProgress[targetPath] = progress;
    excavator.outputCount += 1;
    excavator.energySpent += MINING_RULES.digEnergy;

    const required = hardnessAtDepth(targetDepth);
    if (progress < required) {
      if (source === "manual") {
        log(
          state,
          "info",
          `${branch === "L" ? "左下" : "右下"}岩层掘进 ${progress}/${required}。`,
        );
      }
      return true;
    }

    delete state.world.mineProgress[targetPath];
    state.world.mineNodes.push(targetPath);
    state.world.mineNodes.sort(compareMinePaths);
    state.world.minePath = targetPath;
    state.world.depth = targetDepth;
    state.world.position = TRACK.mineEntrance;
    const material = materialAtDepth(targetDepth);
    const ore = oreAtPath(targetPath);
    addResource(state, "material", material);
    if (ore > 0) {
      addResource(state, "ore", ore);
      state.milestones.orePickups += 1;
    }
    state.milestones.digs += 1;
    state.milestones.deepestDepth = Math.max(
      state.milestones.deepestDepth,
      targetDepth,
    );
    excavator.available = true;
    if (source === "manual") {
      const oreText = ore > 0 ? `，矿石 +${ore}` : "";
      log(
        state,
        "good",
        `击穿${branch === "L" ? "左下" : "右下"}支路至深度 ${targetDepth}：结构料 +${material}${oreText}。`,
      );
    }
    return true;
  }

  function ascend(state, source) {
    if (!state.unlocks.mining || state.world.depth <= 0) return false;
    if (!spendResource(state, "energy", MINING_RULES.verticalMoveEnergy)) return false;
    const parentPath = state.world.minePath.slice(0, -1);
    state.world.minePath = parentPath || null;
    state.world.depth = parentPath.length;
    state.world.position = TRACK.mineEntrance;
    state.controllers.drive.outputCount += 1;
    state.controllers.drive.energySpent += MINING_RULES.verticalMoveEnergy;
    if (source === "manual") {
      log(
        state,
        "info",
        state.world.depth === 0 ? "已经向上到矿井入口。" : `向上，当前深度 ${state.world.depth}。`,
      );
    }
    return true;
  }

  function burnWood(state) {
    if (!state.unlocks.environment || state.clock.paused || state.shutdown) return false;
    if (state.resources.wood < FOREST_RULES.manualBurnWood) return false;
    const capacity = RESOURCE_LIMITS.energy - state.resources.energy;
    if (capacity + 0.0001 < FOREST_RULES.energyPerWood) return false;

    spendResource(state, "wood", FOREST_RULES.manualBurnWood);
    const gained = FOREST_RULES.energyPerWood;
    addResource(state, "energy", gained);
    state.milestones.fuelBurns += 1;
    log(state, "good", `投入 ${FOREST_RULES.manualBurnWood} 木材，能源 +${formatAmount(gained)}。`);
    return true;
  }
  function innerPulse(state) {
    const kernel = global.SilidoxInnerLandscape;
    if (
      !state.unlocks.inner ||
      !state.inner ||
      !kernel ||
      state.clock.paused ||
      state.shutdown ||
      state.inner.active ||
      state.inner.manualPulses >= INNER_RULES.manualPulsesRequired
    ) {
      return false;
    }
    if (!spendResource(state, "energy", INNER_RULES.pulseEnergy)) {
      log(state, "warn", "能源不足，无法启动低功率引灵脉冲。");
      return false;
    }
    kernel.applyControl(state.inner.kernel, {
      mode: "quiet",
      reliefOpen: 0,
      purgeOpen: 0,
    });
    state.inner.active = true;
    state.inner.pulseMs = INNER_RULES.pulseDurationMs;
    state.inner.lastEventCount = state.inner.kernel.events.length;
    log(state, "info", "低功率引灵脉冲启动，正在记录灵触响应。");
    return true;
  }

  function installController(state, id) {
    const definition = CONTROLLERS[id];
    const controller = state.controllers[id];
    if (!definition || !controller?.available || controller.installed) return false;
    if (!spendDefinitionCost(state, definition)) return false;

    controller.installed = true;
    controller.mode = "preset";
    controller.intervalMs = 0;
    controller.scanMs = 0;
    if (id === "heart" && ["recovery", "survival"].includes(state.stage)) {
      state.stage = "stabilization";
    }
    log(state, "good", `${definition.name}已安装，当前使用低效预设程序。`);
    return true;
  }

  function setControllerMode(state, id, mode) {
    const controller = state.controllers[id];
    if (!controller?.installed || !["manual", "preset", "ladder"].includes(mode)) {
      return false;
    }
    controller.mode = mode;
    controller.intervalMs = 0;
    controller.scanMs = 0;
    log(
      state,
      "info",
      `${CONTROLLERS[id].name}切换为${
        mode === "manual"
          ? "手动控制，自动化已暂停"
          : mode === "preset"
            ? "预设控制"
            : "梯形图控制"
      }。`,
    );
    return true;
  }

  function startJob(state, id) {
    const definition = JOBS[id];
    if (!definition || state.job || !jobAvailable(state, id)) return false;
    if (!spendDefinitionCost(state, definition)) return false;
    state.job = {
      id,
      durationMs: definition.durationMs,
      remainingMs: definition.durationMs,
    };
    log(state, "info", `${definition.name}开始。`);
    return true;
  }

  function jobAvailable(state, id) {
    if (id === "mineHead") {
      return state.unlocks.workshop && !state.structures.mineHead;
    }
    if (id === "bench") {
      return state.structures.mineHead && state.milestones.digs >= 1 && !state.structures.bench;
    }
    if (id === "generator") {
      return state.structures.bench && !state.structures.generator;
    }
    if (id === "sensor") {
      return state.structures.generator && !state.structures.sensor;
    }
    if (id === "anomalySample") {
      return (
        state.structures.sensor &&
        state.anomaly.revealed &&
        state.anomaly.samples < 3 &&
        state.world.minePath === TRACK.anomalyPath
      );
    }
    if (id === "processor") {
      return (
        state.anomaly.confirmed &&
        state.milestones.orePickups >= 1 &&
        !state.structures.processor
      );
    }
    if (id === "anomalyResearch") {
      return (
        state.anomaly.confirmed &&
        state.structures.processor &&
        state.industry.batches >= 1 &&
        !state.research.completed
      );
    }
    if (id === "lingchu") {
      return state.research.completed && !state.structures.lingchu;
    }
    return false;
  }

  function advanceJob(state, deltaMs) {
    if (!state.job) return;
    state.job.remainingMs = Math.max(0, state.job.remainingMs - deltaMs);
    if (state.job.remainingMs > 0) return;

    const id = state.job.id;
    state.job = null;
    if (id === "mineHead") {
      state.structures.mineHead = true;
      state.unlocks.mining = true;
      state.stage = "mining";
      log(state, "good", "简易掘进头完成。地表末端已经建立二叉矿路入口。");
    }
    if (id === "bench") {
      state.structures.bench = true;
      state.stage = "workshop";
      log(state, "good", "基础维修台投入使用。物理生产体系有了第一个支点。");
    }
    if (id === "generator") {
      state.structures.generator = true;
      log(state, "good", "木气化炉投入使用。能源偏低时会自动消耗木材供能。");
    }
    if (id === "sensor") {
      state.structures.sensor = true;
      state.anomaly.revealed = true;
      state.stage = "observation";
      log(state, "warn", "频谱传感器捕获到无法由物理输入解释的残阵输出。");
    }
    if (id === "anomalySample") {
      state.anomaly.samples += 1;
      if (state.anomaly.samples >= 3) {
        state.anomaly.confirmed = true;
        state.unlocks.anomaly = true;
        state.stage = "anomaly";
        log(state, "good", "三次采样一致：残阵输出持续大于可测物理输入。");
        log(state, "info", "地下矿石可以进入标准化加工，为制造灵气接口准备部件。");
      } else {
        log(state, "warn", `异常样本 ${state.anomaly.samples}/3 已记录。`);
      }
    }
    if (id === "processor") {
      state.structures.processor = true;
      state.stage = "industry";
      log(state, "good", "部件加工台投入使用。矿石可以转化为标准部件。");
    }
    if (id === "anomalyResearch") {
      state.research.modelVersion = RESEARCH_MODEL.version;
      state.research.completed = true;
      state.research.observations = RESEARCH_MODEL.observations.map((record) => ({ ...record }));
      state.research.conclusions = RESEARCH_MODEL.conclusions.map((record) => ({ ...record }));
      state.unlocks.research = true;
      state.stage = "research";
      log(state, "good", "第一版异常响应模型整理完成。");
      log(state, "info", "残阵不是可直接使用的能源；需要主体接口才能验证意念响应。");
    }
    if (id === "lingchu") {
      state.structures.lingchu = true;
      state.inner = createInnerRuntime();
      state.unlocks.inner = Boolean(state.inner);
      state.stage = state.inner ? "awakening" : "research";
      log(
        state,
        state.inner ? "good" : "bad",
        state.inner
          ? "灵触接口装配完成。机体获得了第一次受控接触未知场的可能。"
          : "灵触接口装配完成，但内景内核尚未加载。",
      );
    }
  }


  function jobProgress(state) {
    if (!state.job) return 0;
    return 1 - state.job.remainingMs / state.job.durationMs;
  }

  function applyDerivedUnlocks(state) {
    if (state.milestones.manualHeartbeats >= 3) state.controllers.heart.available = true;
    if (state.milestones.manualMoves >= 3) state.controllers.drive.available = true;
    if (state.milestones.branchPickups >= 1 || state.milestones.chops >= 1) {
      state.controllers.pickup.available = true;
      state.unlocks.workshop = true;
    }
    if (
      state.structures.mineHead ||
      state.milestones.digs >= 1 ||
      state.structures.bench ||
      state.anomaly.revealed
    ) {
      state.structures.mineHead = true;
      state.unlocks.mining = true;
    }
    if (state.milestones.digs >= 1) state.controllers.excavator.available = true;
    if (state.prologue.phase === "done" || state.stage !== "recovery") {
      state.unlocks.environment = true;
    }
    if (state.anomaly.confirmed) {
      state.unlocks.anomaly = true;
    }
    if (state.research.completed) {
      state.unlocks.research = true;
    }
    if (state.structures.lingchu) {
      state.inner ??= createInnerRuntime();
      state.unlocks.inner = Boolean(state.inner);
    }
  }

  function addResource(state, resource, amount) {
    state.resources[resource] = clampResource(resource, state.resources[resource] + amount);
  }

  function spendResource(state, resource, amount) {
    if (state.resources[resource] + 0.0001 < amount) return false;
    state.resources[resource] = clampResource(resource, state.resources[resource] - amount);
    return true;
  }

  function spendDefinitionCost(state, definition) {
    const cost = definition?.cost;
    if (!cost || cost.amount <= 0) return true;
    if (!Object.hasOwn(state.resources, cost.resource)) return false;
    return spendResource(state, cost.resource, cost.amount);
  }

  function clampResource(resource, value) {
    return Math.min(RESOURCE_LIMITS[resource], Math.max(0, value));
  }

  function formatAmount(value) {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  function atBoundary(state) {
    const next = state.world.position + state.world.direction;
    return next < 0 || next >= TRACK.length;
  }

  function branchAtPosition(state) {
    return state.world.depth === 0 && state.world.branches.includes(state.world.position);
  }

  function treeAtPosition(state) {
    return state.world.depth === 0 && state.world.trees.includes(state.world.position);
  }

  function pickupAvailable(state) {
    return branchAtPosition(state) || treeAtPosition(state);
  }

  function woodGathered(state) {
    return state.milestones.branchPickups + state.milestones.chops;
  }

  function parseLegacyMineCellKey(key) {
    const [position, depth] = String(key).split(":").map(Number);
    return { position, depth };
  }

  function validLegacyMineCellKey(key) {
    const { position, depth } = parseLegacyMineCellKey(key);
    return (
      Number.isInteger(position) &&
      Number.isInteger(depth) &&
      position >= 0 &&
      position < TRACK.length &&
      depth >= 1 &&
      depth <= 4 &&
      key === `${position}:${depth}`
    );
  }

  function validMinePath(path) {
    return (
      typeof path === "string" &&
      path.length >= 1 &&
      path.length <= MINING_RULES.maxDepth &&
      /^[LR]+$/.test(path)
    );
  }

  function compareMinePaths(left, right) {
    return left.length - right.length || left.localeCompare(right);
  }

  function addMinePathWithAncestors(paths, path) {
    if (!validMinePath(path)) return;
    for (let depth = 1; depth <= path.length; depth += 1) {
      const ancestor = path.slice(0, depth);
      if (!paths.includes(ancestor)) paths.push(ancestor);
    }
  }

  function legacyMinePath(position, depth) {
    let path = "";
    for (let level = 0; level < depth; level += 1) {
      path += (position >> (level % 4)) & 1 ? "R" : "L";
    }
    return path;
  }

  function restoreMineProgress(world, path, progress) {
    if (!validMinePath(path) || world.mineNodes.includes(path)) return;
    const parent = path.slice(0, -1);
    if (parent && !world.mineNodes.includes(parent)) return;
    world.mineProgress[path] = Math.floor(
      finite(progress, 0, hardnessAtDepth(path.length) - 1),
    );
  }

  function hardnessAtDepth(depth) {
    return Math.min(
      MINING_RULES.maxHardness,
      MINING_RULES.baseHardness +
        Math.floor((Math.max(1, depth) - 1) / MINING_RULES.hardnessDepthStep),
    );
  }

  function materialAtDepth(depth) {
    return (
      MINING_RULES.baseMaterial +
      Math.floor((Math.max(1, depth) - 1) / MINING_RULES.materialDepthStep)
    );
  }

  function pathHash(path) {
    let hash = 2166136261;
    for (const character of path) {
      hash ^= character.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    // L and R are both even. FNV's low bit stays odd on every path, so
    // taking the residue modulo four directly makes all deep ore vanish.
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    return (hash ^ (hash >>> 13)) >>> 0;
  }

  function oreAtPath(path) {
    if (!validMinePath(path) || path.length < MINING_RULES.guaranteedOreDepth) return 0;
    if (path === TRACK.anomalyPath) return 4;
    if (path.length === MINING_RULES.guaranteedOreDepth) return 2;
    return pathHash(path) % MINING_RULES.oreFrequency === 0
      ? 1 + Math.floor(path.length / 4)
      : 0;
  }

  function mineTargetPath(state, branch) {
    if (branch !== "L" && branch !== "R") return null;
    if (state.world.depth >= MINING_RULES.maxDepth) return null;
    if (state.world.depth === 0 && state.world.position !== TRACK.mineEntrance) return null;
    return `${state.world.minePath ?? ""}${branch}`;
  }

  function canDigBranch(state, branch) {
    if (!state.unlocks.mining || !state.structures.mineHead || state.shutdown) return false;
    const target = mineTargetPath(state, branch);
    if (!target) return false;
    const energy = state.world.mineNodes.includes(target)
      ? MINING_RULES.verticalMoveEnergy
      : MINING_RULES.digEnergy;
    return state.resources.energy + 0.0001 >= energy;
  }

  function mineBranchProgress(state, branch) {
    const target = mineTargetPath(state, branch);
    if (!target || state.world.mineNodes.includes(target)) {
      return { current: 0, required: 0, ratio: 0, open: Boolean(target) };
    }
    const current = state.world.mineProgress[target] ?? 0;
    const required = hardnessAtDepth(target.length);
    return { current, required, ratio: current / required, open: false, path: target };
  }

  function visibleMineNodes(state) {
    if (state.world.depth === 0 && state.world.position !== TRACK.mineEntrance) return [];
    const root = state.world.minePath ?? "";
    return state.world.mineNodes.filter((path) => path.startsWith(root));
  }

  function nextBranchRespawnMs(state) {
    const timers = Object.values(state.world.branchRespawn).filter((value) => value > 0);
    return timers.length > 0 ? Math.min(...timers) : 0;
  }

  function advanceBranches(state, deltaMs) {
    for (const position of TRACK.branches) {
      if (state.world.branches.includes(position)) continue;
      const remaining =
        (state.world.branchRespawn[position] ?? FOREST_RULES.branchRespawnMs) - deltaMs;
      if (remaining <= 0) {
        state.world.branches.push(position);
        state.world.branches.sort((left, right) => left - right);
        delete state.world.branchRespawn[position];
      } else {
        state.world.branchRespawn[position] = remaining;
      }
    }
  }


  function nextTreeRespawnMs(state) {
    const timers = Object.values(state.world.treeRespawn).filter((value) => value > 0);
    return timers.length > 0 ? Math.min(...timers) : 0;
  }

  function advanceTrees(state, deltaMs) {
    for (const position of TRACK.trees) {
      if (state.world.trees.includes(position)) continue;
      const remaining =
        (state.world.treeRespawn[position] ?? FOREST_RULES.treeRespawnMs) - deltaMs;
      if (remaining <= 0) {
        state.world.trees.push(position);
        delete state.world.treeRespawn[position];
      } else {
        state.world.treeRespawn[position] = remaining;
      }
    }
  }

  function advanceProcessor(state, deltaMs) {
    if (!state.structures.processor) {
      state.industry.processorMs = 0;
      return;
    }
    state.industry.processorMs += deltaMs;
    while (
      state.industry.processorMs >= INDUSTRY_RULES.processorCycleMs &&
      state.resources.ore >= INDUSTRY_RULES.processorRecipeOre &&
      state.resources.parts < RESOURCE_LIMITS.parts
    ) {
      state.industry.processorMs -= INDUSTRY_RULES.processorCycleMs;
      spendResource(state, "ore", INDUSTRY_RULES.processorRecipeOre);
      addResource(state, "parts", INDUSTRY_RULES.processorRecipeParts);
      state.industry.batches += 1;
      if (state.industry.batches === 1) {
        log(state, "good", "加工台完成第一批标准部件。");
      }
    }
  }
  function stopPractice(practice, reason) {
    if (practice?.mode === "idle" || !practice) return;
    practice.mode = "idle";
    practice.status = reason;
  }

  function practiceAction(state, action) {
    const runtime = state.inner;
    const p = runtime?.practice;
    const kernel = global.SilidoxInnerLandscape;
    if (!p || !state.unlocks.inner || !kernel || state.clock.paused ||
        runtime.active || runtime.manualPulses < INNER_RULES.manualPulsesRequired) return false;
    if (action === "stopInnerPractice") {
      if (p.mode === "idle") return false;
      stopPractice(p, "已手动停止周天。");
      return true;
    }
    if (p.mode !== "idle") return false;
    if (action === "buildInnerBuffer") {
      if (!state.structures.processor || p.buffer ||
          !spendResource(state, "parts", INNER_RULES.bufferParts)) return false;
      p.buffer = true;
      p.status = "缓冲件已安装，可以启用限压反馈。";
      return true;
    }
    if (action === "setInnerFeedback") {
      if (!p.buffer || p.marked) return false;
      p.feedback = !p.feedback;
      return true;
    }
    if (action === "startInnerPractice") {
      // The trial starts from the same cold circuit on every attempt.
      // A marked technique resumes its current reservoir instead.
      if (!p.marked) {
        runtime.kernel = kernel.createInnerState();
        p.elapsedMs = 0;
      }
      p.mode = p.marked ? "support" : "trial";
      p.status = p.marked ? "道痕接管周天，向核心输出少量灵力。" : "周天试运转：观察灵压与故障。";
      return true;
    }
    return false;
  }

  function advancePractice(state, deltaMs, kernel) {
    const runtime = state.inner;
    const p = runtime.practice;
    for (let remaining = deltaMs; p.mode !== "idle" && remaining >= kernel.STEP_MS; remaining -= kernel.STEP_MS) {
      const cycle = p.elapsedMs / INNER_RULES.cycleMs;
      const surge = p.mode === "trial" &&
        cycle >= INNER_RULES.surgeStartCycle && cycle < INNER_RULES.surgeEndCycle;
      if (surge && p.elapsedMs === INNER_RULES.surgeStartCycle * INNER_RULES.cycleMs) {
        log(state, "warn", "外部灵场读数骤升。灵触已记录变化，原因未知。");
        p.status = "观测到外部灵场突升。";
      }
      const fieldPressure = surge ? INNER_RULES.surgePressure : INNER_RULES.baselinePressure;
      kernel.setExternal(runtime.kernel, {
        pressure: p.feedback ? Math.min(fieldPressure, INNER_RULES.regulationLimit) : fieldPressure,
      });
      kernel.applyControl(runtime.kernel, {
        mode: "quiet", reliefOpen: p.feedback ? 0.2 : 0, purgeOpen: p.feedback ? 0.2 : 0,
      });
      kernel.advance(runtime.kernel, kernel.STEP_MS);
      if (runtime.kernel.faults.length) {
        const fault = runtime.kernel.events.at(-1)?.text ?? runtime.kernel.faults[0];
        stopPractice(p, `周天跳闸：${fault}`);
        log(state, "warn", p.status);
        break;
      }
      const decay = SURVIVAL_RULES.coreDecayPerSecond * kernel.STEP_MS / 1000;
      const support = decay * INNER_RULES.supportFraction;
      if (p.mode === "trial") {
        p.elapsedMs += kernel.STEP_MS;
        if (p.elapsedMs < INNER_RULES.stableCyclesRequired * INNER_RULES.cycleMs) continue;
        if (kernel.getMetrics(runtime.kernel, "dantian").pressure < support * INNER_RULES.spiritPerCore) {
          stopPractice(p, "周天未能积蓄足够的炼化灵力。");
          break;
        }
        p.marked = true;
        runtime.rain = global.SilidoxRain.create();
        p.mode = "support";
        p.status = "《无根吐纳法·零式》已形成道痕，转入自主周天。";
        log(state, "good", p.status);
      } else {
        const spirit = kernel.drawRefined(runtime.kernel, support * INNER_RULES.spiritPerCore);
        const restored = spirit / INNER_RULES.spiritPerCore;
        addResource(state, "core", restored);
        p.supported += restored;
        advanceRain(state, kernel);
      }
    }
  }

  function rainBlocker(state) {
    const rain = state.inner?.rain;
    if (rain?.phase !== "sealed") return "雨谱尚未刻录";
    if (state.shutdown || state.clock.paused) return "等待机体运行";
    if (state.inner.practice.mode !== "support") return "请先启用道痕";
    const { stepsPerBeat, cost, durationSteps } = global.SilidoxRain;
    if (rain.step) return `行雨中 · 第 ${Math.ceil(rain.step / stepsPerBeat)} / 8 拍`;
    if (rain.cooldownMs > 0) return `回气还需 ${Math.ceil(rain.cooldownMs / 1000)} 秒`;
    if (state.world.branches.length === TRACK.branches.length &&
        state.world.trees.length === TRACK.trees.length) return "林地已长满";
    const reserve = SURVIVAL_RULES.coreDecayPerSecond * durationSteps * STEP_MS / 1000
      * INNER_RULES.supportFraction * INNER_RULES.spiritPerCore;
    if (state.inner.kernel.nodes.dantian.pressure < cost + reserve) return "丹田蓄灵中";
    return "";
  }

  function startRain(state) {
    if (rainBlocker(state)) return false;
    const rain = state.inner.rain;
    rain.step = 1;
    rain.cooldownMs = global.SilidoxRain.periodMs;
    return true;
  }

  function advanceRain(state, kernel) {
    const rain = state.inner.rain;
    if (rain?.phase !== "sealed") return;
    const { cost, periodMs, weatherCount, forecast, stepsPerBeat, durationSteps } = global.SilidoxRain;
    rain.cooldownMs = Math.max(0, rain.cooldownMs - STEP_MS);
    if (rain.keeper === "village" && !rain.step && !rain.cooldownMs) startRain(state);
    if (!rain.step) return;

    // A single 12-unit draw trips the reservoir's oscillation protection.
    // Instead the original eight pulses meter actual demand, after core support.
    const run = forecast(rain, rain.casts % weatherCount);
    const beat = Math.floor((rain.step - 1) / stepsPerBeat);
    const demand = run.frames[beat].amount / stepsPerBeat;
    if (!run.ok || state.inner.kernel.nodes.dantian.pressure < demand) {
      rain.step = 0;
      log(state, "warn", "行雨中断。检查雨谱和丹田余量。");
      return;
    }
    kernel.drawRefined(state.inner.kernel, demand);
    if (++rain.step <= durationSteps) return;
    rain.step = 0;
    advanceTrees(state, periodMs);
    advanceBranches(state, periodMs);
    rain.casts++;
    log(state, "good", `青溪行雨第 ${rain.casts} 次。丹田消耗 ${cost}，林地再生提前 ${periodMs / 1000} 秒。`);
  }

  function advanceInner(state, deltaMs) {
    const runtime = state.inner;
    const kernel = global.SilidoxInnerLandscape;
    if (!runtime || !kernel) return;
    if (runtime.practice.mode !== "idle") {
      advancePractice(state, deltaMs, kernel);
      return;
    }
    if (!runtime.active || runtime.pulseMs <= 0) return;

    const eventStart = Math.min(runtime.lastEventCount, runtime.kernel.events.length);
    const stepMs = Math.min(deltaMs, runtime.pulseMs);
    kernel.advance(runtime.kernel, stepMs);
    runtime.pulseMs = Math.max(0, runtime.pulseMs - stepMs);
    runtime.lastEventCount = runtime.kernel.events.length;
    if (runtime.pulseMs > 0) return;

    runtime.active = false;
    runtime.manualPulses = Math.min(
      INNER_RULES.manualPulsesRequired,
      runtime.manualPulses + 1,
    );
    const newEvents = runtime.kernel.events.slice(eventStart);
    const touch = kernel.getMetrics(runtime.kernel, "touch");
    const refine = kernel.getMetrics(runtime.kernel, "refine");
    const dantian = kernel.getMetrics(runtime.kernel, "dantian");
    runtime.observations.push({
      id: `pulse-${runtime.manualPulses}`,
      pulse: runtime.manualPulses,
      atStep: runtime.kernel.clock.stepCount,
      touchPressure: touch?.pressure ?? 0,
      refinePressure: refine?.pressure ?? 0,
      dantianPressure: dantian?.pressure ?? 0,
      purity: touch?.purity ?? 1,
      temperature: refine?.temperature ?? 20,
      stability: refine?.stability ?? 100,
      faults: [...runtime.kernel.faults],
      eventCount: newEvents.length,
    });
    if (runtime.observations.length > 12) {
      runtime.observations.splice(0, runtime.observations.length - 12);
    }
    if (newEvents.length > 0) {
      log(state, "warn", `引灵脉冲记录到异常：${newEvents[0].text}`);
    } else {
      log(
        state,
        "good",
        `低功率引灵完成 ${runtime.manualPulses}/${INNER_RULES.manualPulsesRequired} 次，灵触响应已记录。`,
      );
    }
    if (
      runtime.manualPulses >= INNER_RULES.manualPulsesRequired &&
      state.stage === "awakening"
    ) {
      state.stage = "inner";
      log(state, "good", "三次低功率引灵完成。内景已经可以进行持续观测。");
    }
  }

  function objective(state) {
    if (state.shutdown) {
      return state.emergency.charge > 0
        ? "应急电容已经积蓄电荷，完成三次手动起搏。"
        : "机体处于低功耗停机，等待应急热差电容回充。";
    }
    if (inPrologue(state)) {
      const p = state.prologue;
      if (p.phase === "pulse") return "用隔离电容手动起搏一次，把机体唤醒。";
      if (p.phase === "signal") return "发射器已关，但信号没有消失。去林地追查来源。";
      if (p.route === "core") return "传感器功率不足。把辅助供电从核心冗余切到传感器。";
      if (p.phase === "scan") return "监听林地信号，找出干扰来源。";
      if (p.phase === "noise") return "核心起搏盖住了读数。用门控模块在静默窗口采样。";
      return "正在比对两份静默读数，其中一份不发出探测脉冲。";
    }
    if (woodGathered(state) === 0) {
      return state.prologue.samples === 2
        ? "信号在林地下方。先拾取树枝，筹备供能与勘探工具。"
        : "沿森林地表移动，拾取掉落的树枝，收集第一批木材。";
    }
    if (state.milestones.fuelBurns === 0 && !state.structures.bench) {
      return "燃烧一份木材补充能源，再决定多少木材留作建设。";
    }
    if (!state.structures.mineHead) return "继续搜集木材，用木材装配简易掘进头。";
    if (state.milestones.digs === 0) {
      return `抵达横向 ${TRACK.mineEntrance} 的矿井入口，选择左下或右下击穿第一层岩体。`;
    }
    if (!state.structures.bench) return "继续向下挖掘，取得足够结构料搭建基础维修台。";
    if (!state.structures.generator) return "搭建木气化炉，让木材可以自动转化为能源。";
    if (!state.structures.sensor) return "修复频谱传感器，检查环境中的未知输出。";
    if (!state.anomaly.confirmed) {
      if (
        state.world.minePath !== TRACK.anomalyPath
      ) {
        return `频谱信号来自矿路 ${TRACK.anomalyPath}。沿右、左、右、右分支抵达现场。`;
      }
      return "对地下残阵完成三次独立采样，排除传感器误差。";
    }
    if (!state.structures.processor) {
      return "搭建部件加工台，把矿石加工成标准部件。";
    }
    if (state.job) return `工坊正在${JOBS[state.job.id].name}。`;
    const nextCost = !state.research.completed ? JOBS.anomalyResearch.cost.amount
      : !state.structures.lingchu ? JOBS.lingchu.cost.amount
      : !state.inner?.practice.buffer && state.inner?.manualPulses >= INNER_RULES.manualPulsesRequired
        ? INNER_RULES.bufferParts : 0;
    const missingOre = (nextCost - state.resources.parts) * INDUSTRY_RULES.processorRecipeOre -
      state.resources.ore;
    if (missingOre > 0) {
      return `还缺 ${missingOre} 矿石。去环境查看两侧岩层，传感器会标出含矿支路。`;
    }
    if (!state.research.completed) {
      return state.industry.batches < 1
        ? "让加工台完成第一批标准部件，再整理残阵的异常响应模型。"
        : "整理第一版异常响应模型，确认未知场是否具备可控响应。";
    }
    if (!state.structures.lingchu) {
      return "用标准部件装配灵触接口，让机体第一次尝试受控接触未知场。";
    }
    if ((state.inner?.manualPulses ?? 0) < INNER_RULES.manualPulsesRequired) {
      return `释放三次低功率引灵脉冲，记录灵触响应 ${state.inner?.manualPulses ?? 0}/${INNER_RULES.manualPulsesRequired}。`;
    }
    if (state.inner?.practice.marked) {
      if (state.inner.rain?.phase !== "sealed") return "零式已成。前往内景，赴青溪旧坛，与裴照真勘验一场雨。";
      if (state.inner.practice.mode !== "support") return "启用零式道痕，为青溪雨谱供灵。";
      return state.inner.rain.keeper === "village"
        ? "乡人掌锣。林地缺水时，道痕会自动行雨。"
        : "维掌锣。在内景发动雨谱，加快林地再生。";
    }
    return "在内景试运行周天，用工坊部件制作缓冲件，并验证限压反馈。";
  }

  function innerMetrics(state) {
    const runtime = state.inner;
    const kernel = global.SilidoxInnerLandscape;
    if (!runtime?.kernel || !kernel?.getMetrics) return null;
    return {
      active: runtime.active,
      pulseMs: runtime.pulseMs,
      manualPulses: runtime.manualPulses,
      practice: { ...runtime.practice },
      touch: kernel.getMetrics(runtime.kernel, "touch"),
      refine: kernel.getMetrics(runtime.kernel, "refine"),
      dantian: kernel.getMetrics(runtime.kernel, "dantian"),
      faults: [...runtime.kernel.faults],
      events: runtime.kernel.events.slice(-8),
      observations: runtime.observations.slice(-8),
    };
  }

  function stageProgress(state) {
    if (inPrologue(state)) {
      return { pulse: 0, scan: 0.22, noise: 0.5, sync: 0.65 + state.prologue.samples * 0.15, signal: 1 }[state.prologue.phase] ?? 0;
    }
    if (state.stage === "survival") {
      return (
        Math.min(2, woodGathered(state)) + Math.min(1, state.milestones.fuelBurns)
      ) / 3;
    }
    if (state.stage === "stabilization") return state.structures.bench ? 1 : 0.4;
    if (state.stage === "mining") return Math.min(1, state.milestones.digs / 2);
    if (state.stage === "workshop") {
      return (Number(state.structures.generator) + Number(state.structures.sensor)) / 2;
    }
    if (state.stage === "observation") return state.anomaly.samples / 3;
    if (state.stage === "industry") return Math.min(1, state.industry.batches / 8);
    if (state.stage === "research") return state.research.completed ? 1 : 0;
    if (state.stage === "awakening") {
      return (state.inner?.manualPulses ?? 0) / INNER_RULES.manualPulsesRequired;
    }
    if (state.stage === "inner") return 1;
    return 1;
  }

  global.SilidoxSimulation = Object.freeze({
    createState,
    normalizeState,
    advance,
    performAction,
    controlSignals,
    calculateControlLoad,
    jobAvailable,
    jobProgress,
    objective,
    innerMetrics,
    rainBlocker,
    stageProgress,
    inPrologue,
    atBoundary,
    treeAtPosition,
    branchAtPosition,
    pickupAvailable,
    nextBranchRespawnMs,
    nextTreeRespawnMs,
    validMinePath,
    hardnessAtDepth,
    materialAtDepth,
    oreAtPath,
    mineTargetPath,
    canDigBranch,
    mineBranchProgress,
    visibleMineNodes,
  });
})(globalThis);
