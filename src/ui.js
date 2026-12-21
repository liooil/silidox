// DOM rendering and interaction wiring for the progressive workspace interface.
(function defineSilidoxUI(global) {
  const {
    CONTROLLERS,
    CONTROL_CONTEXTS,
    FOREST_RULES,
    INNER_RULES,
    PROLOGUE_RULES,
    JOBS,
    MINING_RULES,
    RESOURCE_LIMITS,
    STAGE_LABELS,
    SURVIVAL_RULES,
    TRACK,
  } = global.SilidoxData;
  const Simulation = global.SilidoxSimulation;

  function createUI(handlers) {
    const els = cacheElements();
    let selectedWorkspace = "body";
    let selectedProgramId = "body.heart";
    let listenAt = 8;
    const renderSignatures = new WeakMap();
    const grove = global.SilidoxGroveView.create(handlers);

    wireStaticEvents();

    function wireStaticEvents() {
      for (const tab of els.workspaceTabs) {
        tab.addEventListener("click", () => selectWorkspace(tab.dataset.workspace));
      }

      // pointerdown: action fires at press, so a 250ms re-render cannot swallow the
      // click between mousedown and mouseup by replacing the button element.
      els.pauseBtn.addEventListener("pointerdown", () => handlers.onAction("togglePause"));
      els.heartbeatBtn.addEventListener("pointerdown", () => handlers.onPrimaryAction());
      els.prologueRoute.addEventListener("click", () => handlers.onAction("prologueRoute"));
      els.landingSites.addEventListener("click", e => {
        const choice = e.target.closest("[data-listen]");
        if (!choice) return;
        listenAt = Number(choice.dataset.listen);
        for (const btn of els.landingSites.querySelectorAll("button")) {
          btn.setAttribute("aria-pressed", String(choice === btn));
        }
      });
      els.prologueAction.addEventListener("click", () => {
        const action = els.prologueAction.dataset.action;
        if (!action) return;
        handlers.onAction(action, action === "prologueExplore" ? listenAt : null);
        if (action === "prologueExplore" && handlers.getState().unlocks.environment) {
          selectWorkspace("environment");
        }
      });
      els.track.addEventListener("click", event => {
        const cell = event.target.closest("[data-surface-action]");
        if (cell && !cell.disabled) handlers.onAction(cell.dataset.surfaceAction);
      });
      els.moveBtn.addEventListener("pointerdown", () => handlers.onAction("move"));
      els.reverseBtn.addEventListener("pointerdown", () => handlers.onAction("reverse"));
      els.pickupBtn.addEventListener("pointerdown", () => handlers.onAction("pickup"));
      els.burnWoodBtn.addEventListener("pointerdown", () => handlers.onAction("burnWood"));
      els.digLeftBtn.addEventListener("pointerdown", () => handlers.onAction("digLeft"));
      els.digRightBtn.addEventListener("pointerdown", () => handlers.onAction("digRight"));
      els.ascendBtn.addEventListener("pointerdown", () => handlers.onAction("ascend"));
      els.innerPulseBtn.addEventListener("pointerdown", () => handlers.onAction("innerPulse"));
      els.buildInnerBuffer.addEventListener("click", () => handlers.onAction("buildInnerBuffer"));
      els.openRain.addEventListener("click", handlers.onRain);
      els.castRain.addEventListener("click", () => handlers.onAction("rain", { type: "cast" }));
      els.stopRain.addEventListener("click", () => handlers.onAction("rain", { type: "stop" }));
      els.setInnerFeedback.addEventListener("click", () => handlers.onAction("setInnerFeedback"));
      els.toggleInnerPractice.addEventListener("click", () => handlers.onAction(
        els.toggleInnerPractice.dataset.action,
      ));
      els.mineTree.addEventListener("pointerdown", (event) => {
        const branch = event.target.closest("[data-enter-branch]")?.dataset.enterBranch;
        if (branch === "L") handlers.onAction("digLeft");
        if (branch === "R") handlers.onAction("digRight");
      });
      els.exportPlanBtn.addEventListener("click", handlers.onExportPlan);
      els.restartBtn.addEventListener("click", handlers.onRestart);
      els.newGameBtn.addEventListener("click", handlers.onNewGame);

      const controllerHandler = (event) => {
        const install = event.target.closest("[data-install-controller]");
        if (install) {
          handlers.onAction("installController", install.dataset.installController);
          return;
        }

        const mode = event.target.closest("[data-controller-mode]");
        if (mode) {
          handlers.onAction("setControllerMode", {
            id: mode.dataset.controllerId,
            mode: mode.dataset.controllerMode,
          });
          return;
        }

        const open = event.target.closest("[data-open-program]");
        if (open) openProgram(open.dataset.openProgram);
      };
      els.bodyControllerList.addEventListener("pointerdown", controllerHandler);
      els.environmentControllerList.addEventListener("pointerdown", controllerHandler);

      els.buildList.addEventListener("pointerdown", (event) => {
        const button = event.target.closest("[data-start-job]");
        if (button) handlers.onAction("startJob", button.dataset.startJob);
      });

      els.programTabs.addEventListener("pointerdown", (event) => {
        const button = event.target.closest("[data-program-id]");
        if (button) openProgram(button.dataset.programId);
      });

      els.diagnostics.addEventListener("toggle", () => {
        if (els.diagnostics.open) handlers.onDiagnosticsOpened?.();
      });
    }

    function selectWorkspace(workspace) {
      const tab = els.workspaceTabs.find(
        (candidate) => candidate.dataset.workspace === workspace && !candidate.hidden,
      );
      if (!tab) return;
      selectedWorkspace = workspace;
      for (const candidate of els.workspaceTabs) {
        const active = candidate === tab;
        candidate.classList.toggle("active", active);
        if (active) candidate.setAttribute("aria-current", "page");
        else candidate.removeAttribute("aria-current");
      }
      for (const view of els.workspaceViews) {
        const active = view.dataset.workspaceView === workspace;
        view.classList.toggle("active", active);
        view.hidden = !active;
      }
    }

    function openProgram(programId) {
      if (!CONTROL_CONTEXTS[programId]) return;
      selectedProgramId = programId;
      els.diagnostics.open = true;
      handlers.onProgramSelect(programId);
      renderProgramTabs(handlers.getState(), handlers.getProgramStatus());
      renderDiagnostics(handlers.getState(), handlers.getProgramStatus());
      window.requestAnimationFrame(() => {
        els.diagnostics.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }

    function render(state, status) {
      renderHeader(state);
      renderWorkspaceAvailability(state);
      renderBody(state, status);
      renderEnvironment(state, status);
      renderWorkshop(state);
      renderResearch(state);
      renderInner(state);
      renderProgramTabs(state, status);
      renderDiagnostics(state, status);
      renderLogs(state);
      renderArchive(state);
    }

    function renderHeader(state) {
      els.stageReadout.textContent = STAGE_LABELS[state.stage] ?? state.stage;
      els.elapsedReadout.textContent = formatTime(state.clock.elapsedMs);
      els.coreReadout.textContent = String(Math.ceil(state.resources.core));
      els.energyReadout.textContent = state.resources.energy.toFixed(1);
      els.woodReadout.textContent = formatNumber(state.resources.wood);
      els.materialReadout.textContent = String(Math.floor(state.resources.material));
      els.oreReadout.textContent = String(Math.floor(state.resources.ore));
      els.partsReadout.textContent = String(Math.floor(state.resources.parts));
      els.controlLoadReadout.textContent = state.control.currentLoad.toFixed(1);
      els.objectiveText.textContent = Simulation.objective(state);

      const progress = Math.max(0, Math.min(1, Simulation.stageProgress(state)));
      els.stageProgress.style.width = `${progress * 100}%`;
      els.stageProgress.parentElement.setAttribute(
        "aria-valuenow",
        String(Math.round(progress * 100)),
      );

      els.pauseBtn.querySelector("span").textContent = state.clock.paused ? "▶" : "Ⅱ";
      els.pauseBtn.title = state.clock.paused ? "继续时间" : "暂停时间";
      els.pauseBtn.setAttribute("aria-label", els.pauseBtn.title);
      document.body.classList.toggle("shutdown", state.shutdown);
    }

    function renderWorkspaceAvailability(state) {
      els.environmentTab.hidden = !state.unlocks.environment;
      els.workshopTab.hidden = !state.unlocks.workshop;
      els.anomalyTab.hidden = !state.unlocks.anomaly;
      els.innerTab.hidden = !state.unlocks.inner;

      const unlocked =
        selectedWorkspace === "body" ||
        (selectedWorkspace === "environment" && state.unlocks.environment) ||
        (selectedWorkspace === "workshop" && state.unlocks.workshop) ||
        (selectedWorkspace === "anomaly" && state.unlocks.anomaly) ||
        (selectedWorkspace === "inner" && state.unlocks.inner);
      if (!unlocked) selectWorkspace("body");
    }

    function renderWaveform(element, pulses, reference) {
      const bits = pulses.join("");
      if (renderSignatures.get(element) === bits) return;
      renderSignatures.set(element, bits);
      element.replaceChildren(...pulses.map((pulse, i) => {
        const cell = document.createElement("span");
        cell.textContent = String(pulse);
        cell.classList.toggle("high", Boolean(pulse));
        cell.classList.toggle("mismatch", pulse !== reference[i]);
        return cell;
      }));
    }

    function renderPrologue(state) {
      const visible = Simulation.inPrologue(state) && !state.shutdown;
      els.prologueConsole.hidden = !visible;
      els.regularBodyGrid.hidden = visible;
      if (!visible) return;
      const { phase, route, samples } = state.prologue;
      els.prologueTitle.textContent = {
        pulse: "林间复苏", scan: "微弱回波", noise: "起搏干扰",
        sync: "静默采样", signal: "同一段节律",
      }[phase];
      els.prologueBoot.textContent = phase === "pulse"
        ? "取能环失联。最后一组校准脉冲，仍在机体里回响。"
        : "单元编号 32500　/　U+7EF4　/　维";
      els.prologueConsole.dataset.phase = phase;
      els.landingSites.hidden = phase !== "signal";
      const sensorPath = route === "sensor";
      const { powerUnits, scanPower, ringSignature, noisyTrace } = PROLOGUE_RULES;
      const sensorPower = sensorPath ? scanPower : powerUnits - scanPower;

      els.prologuePower.hidden = phase === "pulse" || phase === "signal";
      els.prologueCorePower.textContent = `${powerUnits - sensorPower} / ${powerUnits}`;
      els.prologueSensorPower.textContent = `${sensorPower} / ${scanPower} 所需`;
      els.prologueRoute.hidden = !["scan", "noise"].includes(phase);
      els.prologueRoute.disabled = state.clock.paused;
      els.prologueRoute.textContent = sensorPath ? "恢复核心冗余" : "把辅助供电切给传感器";

      const hasTrace = phase === "noise" || phase === "sync" || phase === "signal";
      els.prologueTraces.hidden = !hasTrace;
      renderWaveform(els.prologueArchiveTrace, ringSignature, ringSignature);
      els.prologueTraceLabel.textContent = phase === "signal" ? "停发后 · 同一节律" :
        samples ? "静默读数 1 / 2" : "当前接收 · 起搏干扰";
      renderWaveform(els.prologueLiveTrace, samples ? ringSignature : noisyTrace, ringSignature);

      const views = {
        pulse: ["核心掉线。隔离电容还够起搏一次。", "释放一次起搏", "由隔离电容供电", "heartbeat"],
        scan: ["低功率监听有信号，但分不清来源。母线只有 3 格供电，核心冗余与主动扫描不能同时全开。", "扫描未知信号", "传感器需要 2 格供电", "prologueScan"],
        noise: ["每次起搏都会盖住读数。门控模块可以等起搏过去再采样。", "启用静默门控", "自动比对两次读数", "prologueSync"],
        sync: [
          samples ? "第一份读数已记录。已关闭探测发射器，等下一次静默窗口。" : "等待起搏过去，取第一份干净读数。",
          "正在采样", `${samples} / 2 份读数`, "",
        ],
        signal: ["我停了发射器。山还在回答。三道回声走的路不同，敲树时也会这样吗？", "带上拾振器，进山", "听到两声合鸣后可以换位置", "prologueExplore"],
      };
      const [message, title, detail, action] = views[phase];
      if (els.prologueReadout.textContent !== message) els.prologueReadout.textContent = message;
      els.prologueAction.dataset.action = action;
      els.prologueAction.querySelector("strong").textContent = title;
      els.prologueAction.querySelector("span").textContent = detail;
      els.prologueAction.disabled =
        state.clock.paused || !action || (["scan", "noise"].includes(phase) && !sensorPath);
    }

    function renderBody(state, status) {
      renderPrologue(state);
      const core = state.resources.core;
      els.coreGauge.style.width = `${core}%`;
      els.coreGauge.style.background =
        core <= 25 ? "var(--red)" : core <= 50 ? "var(--amber)" : "var(--green)";
      els.coreState.textContent = state.shutdown
        ? "停机"
        : core <= 25
          ? "临界"
          : core <= 50
            ? "偏低"
            : "稳定";

      els.emergencyStatus.hidden = !state.shutdown;
      els.emergencyCharge.textContent =
        `${state.emergency.charge}/${SURVIVAL_RULES.emergencyPulsesRequired}`;

      if (state.shutdown) {
        els.heartbeatBtn.querySelector("strong").textContent = "手动应急起搏";
        els.heartbeatBtn.querySelector("span").textContent =
          `已完成 ${state.emergency.restartPulses}/${SURVIVAL_RULES.emergencyPulsesRequired} 次`;
        els.heartbeatBtn.disabled = state.emergency.charge < 1 || state.clock.paused;
        els.heartbeatHint.textContent =
          state.emergency.charge > 0
            ? "应急电容已有电荷。起搏不会清除任何资源或建设进度。"
            : "热差电容正在低功耗回充，每 2 秒恢复一格。";
      } else {
        els.heartbeatBtn.querySelector("strong").textContent = "释放核心脉冲";
        els.heartbeatBtn.querySelector("span").textContent = "消耗 1 能源，恢复 25% 核心";
        els.heartbeatBtn.disabled =
          state.resources.energy < SURVIVAL_RULES.manualHeartbeatEnergy ||
          state.clock.paused;
        els.heartbeatHint.textContent = state.controllers.heart.available
          ? "可以手动起搏，也可以安装控制器接管。"
          : "必要时释放一次核心脉冲。";
      }

      renderControllerCards(els.bodyControllerList, state, status, ["heart"]);
    }

    function renderEnvironment(state, status) {
      const miningUnlocked = state.unlocks.mining;
      const atMineEntrance =
        state.world.depth > 0 || state.world.position === TRACK.mineEntrance;
      els.environmentTitle.textContent = miningUnlocked ? "森林与分支矿井" : "森林地表";
      els.environmentDescription.textContent = miningUnlocked
        ? "抵达固定矿井入口后，从每个节点选择左下或右下支路。矿路、产出与掘进进度永久保留。"
        : "初期沿森林地表拾取掉落树枝。成熟树木再生很慢，后续伐木只能作为长期补给。";
      els.trackTitle.textContent = miningUnlocked ? "林道与矿井入口" : "林间小径";
      els.trackPosition.textContent =
        state.world.depth === 0
          ? `位置 ${state.world.position} · 朝${state.world.direction === 1 ? "右 →" : "左 ←"}`
          : `矿路 ${formatMinePath(state.world.minePath)} · 深度 ${state.world.depth}`;
      els.moveBtn.disabled =
        state.shutdown ||
        state.clock.paused ||
        state.world.depth > 0 ||
        Simulation.atBoundary(state) ||
        state.resources.energy < SURVIVAL_RULES.moveEnergy;
      els.reverseBtn.disabled =
        state.shutdown ||
        state.clock.paused ||
        state.world.depth > 0 ||
        state.resources.energy < SURVIVAL_RULES.reverseEnergy;
      const branchHere = Simulation.branchAtPosition(state);
      const treeHere = Simulation.treeAtPosition(state);
      els.pickupBtn.disabled =
        state.shutdown ||
        state.clock.paused ||
        !Simulation.pickupAvailable(state) ||
        state.resources.energy < SURVIVAL_RULES.pickupEnergy;
      els.pickupBtn.textContent = branchHere ? "拾取树枝" : treeHere ? "伐木" : "搜集";
      renderSurfaceTrack(state);
      els.burnWoodBtn.disabled =
        state.shutdown ||
        state.clock.paused ||
        state.resources.wood < FOREST_RULES.manualBurnWood ||
        state.resources.energy > RESOURCE_LIMITS.energy - FOREST_RULES.energyPerWood + 0.0001;
      els.burnWoodBtn.textContent =
        `燃烧 ${FOREST_RULES.manualBurnWood} 木材 · +${FOREST_RULES.energyPerWood} 能源`;
      const showMine = miningUnlocked && atMineEntrance;
      els.digLeftBtn.hidden = !showMine;
      els.digRightBtn.hidden = !showMine;
      els.ascendBtn.hidden = !showMine;
      const leftProgress = Simulation.mineBranchProgress(state, "L");
      const rightProgress = Simulation.mineBranchProgress(state, "R");
      els.digLeftBtn.disabled =
        state.shutdown || state.clock.paused || !Simulation.canDigBranch(state, "L");
      els.digRightBtn.disabled =
        state.shutdown || state.clock.paused || !Simulation.canDigBranch(state, "R");
      els.digLeftBtn.textContent = leftProgress.open ? "进入左下支路" : "向左下掘进";
      els.digRightBtn.textContent = rightProgress.open ? "进入右下支路" : "向右下掘进";
      els.ascendBtn.disabled =
        state.shutdown ||
        state.clock.paused ||
        state.world.depth <= 0 ||
        state.resources.energy < MINING_RULES.verticalMoveEnergy;

      els.mineViewport.hidden = !showMine;
      if (showMine) {
        const treeKey = mineTreeKey(state);
        if (renderSignatures.get(els.mineTree) !== treeKey) {
          renderSignatures.set(els.mineTree, treeKey);
          rebuildMineTree(state);
        }
        els.minePathReadout.textContent = formatMinePath(state.world.minePath);
        els.mineDepthReadout.textContent = `深度 ${state.world.depth} / ${MINING_RULES.maxDepth}`;
        const unavailableReason = state.world.depth >= MINING_RULES.maxDepth ? "深度限制" : null;
        renderBranchProgress("左下", leftProgress, els.leftMiningTarget, els.leftMiningProgressText, els.leftMiningProgressBar, unavailableReason, state.structures.sensor);
        renderBranchProgress("右下", rightProgress, els.rightMiningTarget, els.rightMiningProgressText, els.rightMiningProgressBar, unavailableReason, state.structures.sensor);
      }

      const atAnomaly =
        state.anomaly.revealed &&
        state.world.minePath === TRACK.anomalyPath;
      const nextBranchRespawnMs = Simulation.nextBranchRespawnMs(state);
      if (atAnomaly) {
        els.environmentHint.textContent = "频谱传感器确认异常源就在当前地下空腔。可在工坊开始采样。";
      } else if (state.world.depth >= MINING_RULES.maxDepth) {
        els.environmentHint.textContent = "已经到达掘进头的极限深度。向上后开辟另一条支路。";
      } else if (state.world.depth > 0) {
        els.environmentHint.textContent = "当前节点可向左下或右下继续开掘；向上可以改走已有支路。";
      } else if (branchHere) {
        els.environmentHint.textContent =
          `地面有掉落树枝：拾取可得 ${FOREST_RULES.woodPerBranch} 木材，约 ${Math.ceil(FOREST_RULES.branchRespawnMs / 1000)} 秒后再生。`;
      } else if (treeHere) {
        els.environmentHint.textContent =
          `当前位置有成熟树木：伐木可得 ${FOREST_RULES.woodPerTree} 木材，但下一轮再生很慢。`;
      } else if (Simulation.atBoundary(state) && !(miningUnlocked && atMineEntrance)) {
        els.environmentHint.textContent = "前方是森林边界，需要先掉头。";
      } else if (miningUnlocked && !atMineEntrance) {
        els.environmentHint.textContent = `矿井入口位于横向 ${TRACK.mineEntrance}。先沿地表抵达入口。`;
      } else if (miningUnlocked) {
        els.environmentHint.textContent = "矿井入口已就位。选择左下或右下，开辟第一条矿路。";
      } else if (state.world.branches.length > 0) {
        els.environmentHint.textContent = "继续沿森林地表移动，寻找掉落的树枝；已拾取的树枝会较快再生。";
      } else {
        const treeRespawnMs = Simulation.nextTreeRespawnMs(state);
        els.environmentHint.textContent =
          nextBranchRespawnMs > 0
            ? `树枝会在约 ${Math.ceil(nextBranchRespawnMs / 1000)} 秒后重新掉落；成熟树木仍需更久再生。`
            : treeRespawnMs > 0
              ? `掉落树枝已经收集完。下一株树木约 ${Math.ceil(treeRespawnMs / 1000)} 秒后再生。`
              : "当前没有可拾取木材。";
      }

      const controllerIds = ["drive", "pickup"];
      if (miningUnlocked) controllerIds.push("excavator");
      renderControllerCards(els.environmentControllerList, state, status, controllerIds);
      grove.render(state);
    }
    function renderResearch(state) {
      const research = state.research ?? {
        modelVersion: 0,
        completed: false,
        observations: [],
        conclusions: [],
      };
      els.researchModelStatus.textContent = research.completed
        ? `模型 v${research.modelVersion}`
        : "尚未整理";
      els.researchDescription.textContent = research.completed
        ? "模型只描述可重复观测与未知边界，不把未知场伪装成已经掌握的资源。"
        : "先用标准部件整理观测数据，再决定是否能制造主体接口。模型不会把未知场直接显示成可用资源。";

      const records = research.completed
        ? [...research.observations, ...research.conclusions]
        : [];
      const signature = JSON.stringify({
        completed: research.completed,
        modelVersion: research.modelVersion,
        records,
      });
      if (renderSignatures.get(els.researchObservationList) === signature) return;
      renderSignatures.set(els.researchObservationList, signature);
      if (records.length === 0) {
        const empty = document.createElement("p");
        empty.className = "observation-empty";
        empty.textContent = "尚无第一版模型。加工台完成标准部件后，可以整理残阵响应。";
        els.researchObservationList.replaceChildren(empty);
        return;
      }
      els.researchObservationList.replaceChildren(
        ...records.map((record) => {
          const item = document.createElement("div");
          item.className = "observation-item";
          const label = document.createElement("span");
          label.textContent = record.label;
          const value = document.createElement("strong");
          value.textContent = record.value;
          const confidence = document.createElement("small");
          confidence.textContent =
            record.confidence === "confirmed"
              ? "已确认"
              : record.confidence === "provisional"
                ? "暂定"
                : "未知";
          item.append(label, value, confidence);
          return item;
        }),
      );
    }

    function renderInner(state) {
      const metrics = Simulation.innerMetrics(state);
      const available = Boolean(metrics);
      const pulseCount = metrics?.manualPulses ?? 0;
      els.innerPulseCount.textContent = `${pulseCount} / ${INNER_RULES.manualPulsesRequired}`;
      els.innerPulseBtn.disabled =
        !available ||
        state.clock.paused ||
        state.shutdown ||
        metrics.active ||
        pulseCount >= INNER_RULES.manualPulsesRequired ||
        state.resources.energy < INNER_RULES.pulseEnergy;
      els.innerPulseBtn.querySelector("strong").textContent = metrics?.active
        ? "引灵脉冲运行中"
        : "低功率引灵脉冲";
      els.innerPulseBtn.querySelector("span").textContent = metrics?.active
        ? `剩余 ${formatTime(metrics.pulseMs)}，请等待本次观测完成`
        : `消耗 ${formatNumber(INNER_RULES.pulseEnergy)} 能源，运行 ${formatTime(INNER_RULES.pulseDurationMs)}`;
      els.innerHint.textContent = !available
        ? "灵触接口尚未接入内景内核。"
        : metrics.active
          ? "脉冲运行中：只读取响应，不追加新的控制命令。"
          : pulseCount < INNER_RULES.manualPulsesRequired
            ? "完成三次脉冲，记录灵触响应。"
            : "三次低功率引灵已经完成，可以开始周天试运转。";

      const practice = metrics?.practice;
      const practicing = practice?.mode !== "idle";
      const canAct = available && !state.clock.paused && !state.shutdown;
      const rain = state.inner?.rain;
      els.rainPreviewLink.hidden = Boolean(rain);
      els.rainInvite.hidden = !rain;
      if (rain) {
        const sealed = rain.phase === "sealed";
        const blocker = Simulation.rainBlocker(state);
        els.rainCount.textContent = sealed ? `行雨 ${rain.casts} 次` : "巡界使 · 裴照真";
        els.openRain.disabled = !canAct;
        els.openRain.textContent = sealed ? "查看雨谱与掌锣人" : rain.phase === "predict" ? "赴青溪旧坛" : "继续勘验";
        els.rainBrief.textContent = sealed
          ? `${rain.keeper === "self" ? "维掌锣，手动行雨" : "乡人掌锣，自动行雨"}。每次消耗 ${global.SilidoxRain.cost} 丹田灵力，林木与树枝再生提前 30 秒。${blocker || "可行雨"}。`
          : "县城东迁了三十里，祈雨的石坛却留在了原地。碑上只刻着四个字。";
        els.castRain.hidden = rain.keeper !== "self" || Boolean(rain.step);
        els.castRain.disabled = Boolean(blocker);
        els.stopRain.hidden = !rain.step;
        els.stopRain.disabled = !canAct;
      }
      els.innerPractice.hidden = !practice || pulseCount < INNER_RULES.manualPulsesRequired;
      if (practice) {
        els.innerPracticeProgress.textContent = practice.marked ? "已凝结道痕" :
          `${Math.floor(practice.elapsedMs / INNER_RULES.cycleMs)} / ${INNER_RULES.stableCyclesRequired} 周天`;
        els.buildInnerBuffer.textContent = practice.buffer ? "缓冲件已安装" :
          `制作缓冲件 · ${INNER_RULES.bufferParts} 部件`;
        els.buildInnerBuffer.disabled = !canAct || practicing || practice.buffer ||
          !state.structures.processor || state.resources.parts < INNER_RULES.bufferParts;
        els.setInnerFeedback.textContent = `限压反馈：${practice.feedback ? "开" : "关"}`;
        els.setInnerFeedback.setAttribute("aria-pressed", String(practice.feedback));
        els.setInnerFeedback.disabled = !canAct || practicing || !practice.buffer || practice.marked;
        els.toggleInnerPractice.disabled = !canAct;
        els.toggleInnerPractice.dataset.action = practicing ? "stopInnerPractice" : "startInnerPractice";
        els.toggleInnerPractice.textContent = practicing ? "停止周天" :
          practice.marked ? "启用道痕" : "启动试运转";
        els.innerPracticeStatus.textContent = practice.status || "先试运转，再按观测结果调整。";
        els.innerCoreSupport.hidden = !practice.marked;
        els.innerCoreSupport.textContent = `以炼化灵力抵消部分核心衰减（至多 ${100 * INNER_RULES.supportFraction}%）。累计抵消 ${formatNumber(practice.supported)} 点；不替代能源与维修。`;
      }

      const touch = metrics?.touch;
      const refine = metrics?.refine;
      const dantian = metrics?.dantian;
      els.innerTouchPressure.textContent = touch ? formatNumber(touch.pressure) : "—";
      els.innerRefinePressure.textContent = refine ? formatNumber(refine.pressure) : "—";
      els.innerDantianPressure.textContent = dantian ? formatNumber(dantian.pressure) : "—";
      els.innerPurity.textContent = touch ? `${formatNumber(touch.purity * 100)}%` : "—";
      els.innerTemperature.textContent = refine ? formatNumber(refine.temperature) : "—";
      els.innerStability.textContent = refine ? `${formatNumber(refine.stability)}%` : "—";
      els.innerFaultText.textContent = !metrics
        ? "尚未运行引灵脉冲。"
        : metrics.faults.length > 0
          ? `当前故障：${metrics.faults.join("、")}`
          : "当前没有可解释故障。继续记录脉冲后的变化。";
      els.innerEventList.replaceChildren(
        ...(metrics?.events ?? []).slice(-5).map((event) => {
          const item = document.createElement("div");
          item.className = "inner-event-item";
          item.textContent = event.text || `${event.kind} @ ${event.node}`;
          return item;
        }),
      );

      const observations = metrics?.observations ?? [];
      els.innerObservationStatus.textContent = `${observations.length} / ${INNER_RULES.manualPulsesRequired}`;
      if (observations.length === 0) {
        const empty = document.createElement("p");
        empty.className = "observation-empty";
        empty.textContent = "完成一次低功率脉冲后，这里会保存可复查的读数。";
        els.innerObservationList.replaceChildren(empty);
      } else {
        els.innerObservationList.replaceChildren(
          ...observations.map((observation) => {
            const item = document.createElement("article");
            item.className = "inner-observation-item";

            const heading = document.createElement("div");
            heading.className = "inner-observation-heading";
            const title = document.createElement("strong");
            title.textContent = `第 ${observation.pulse} 次脉冲`;
            const status = document.createElement("span");
            status.textContent =
              observation.faults.length > 0
                ? `故障 ${observation.faults.length}`
                : "未见故障";
            heading.append(title, status);

            const pressure = document.createElement("p");
            pressure.textContent =
              `灵触 ${formatNumber(observation.touchPressure)} · ` +
              `炼化 ${formatNumber(observation.refinePressure)} · ` +
              `丹田 ${formatNumber(observation.dantianPressure)}`;

            const condition = document.createElement("small");
            condition.textContent =
              `纯度 ${formatNumber(observation.purity * 100)}% · ` +
              `温度 ${formatNumber(observation.temperature)} · ` +
              `稳定 ${formatNumber(observation.stability)}%`;

            item.append(heading, pressure, condition);
            return item;
          }),
        );
      }
    }


    function renderBranchProgress(label, progress, target, text, bar, unavailableReason, sensor) {
      if (unavailableReason || stateAtDepthLimit(progress)) {
        target.textContent = `${label} · ${unavailableReason ?? "不可用"}`;
        text.textContent = "已封锁";
        bar.style.width = "100%";
      } else if (progress.open) {
        target.textContent = `${label} · 已开通`;
        text.textContent = "可进入";
        bar.style.width = "100%";
      } else {
        const ore = sensor ? Simulation.oreAtPath(progress.path) : 0;
        target.textContent = `${label} · ${ore ? `矿石 +${ore}` : "目标岩层"}`;
        text.textContent = `${progress.current} / ${progress.required}`;
        bar.style.width = `${progress.ratio * 100}%`;
      }
    }

    function stateAtDepthLimit(progress) {
      return !progress.open && progress.required === 0;
    }

    function renderSurfaceTrack(state) {
      const { world } = state;
      const track = els.track;
      const rain = state.inner?.rain;
      const flowing = Boolean(rain?.step && state.inner.practice.mode === "support");
      track.classList.toggle("underground", world.depth > 0);
      track.classList.toggle("raining", flowing);
      track.classList.toggle("still", state.shutdown || state.clock.paused);
      track.style.setProperty("--position", `${(world.position + 0.5) / TRACK.length * 100}%`);
      track.style.setProperty("--direction", world.direction);
      if (flowing) {
        const { stepsPerBeat, forecast, weatherCount } = global.SilidoxRain;
        const beat = Math.floor((rain.step - 1) / stepsPerBeat);
        const frame = forecast(rain, rain.casts % weatherCount).frames[beat];
        track.classList.toggle("holding", frame.action === "hold");
        const water = frame.action === "hold" ? `蓄云 ${frame.totals.held}`
          : `旧田 +${frame.flow.old} · 新田 +${frame.flow.new}`;
        els.trackEyebrow.textContent = `青溪 · 第 ${beat + 1} 拍 · ${water}`;
      } else {
        els.trackEyebrow.textContent = world.depth > 0 ? "地表观测" : "点脚下采集 · 点邻格前进或掉头";
      }

      for (let pos = 0; pos < TRACK.length; pos++) {
        let cell = track.children[pos];
        if (!cell) {
          cell = document.createElement("button");
          cell.className = "track-cell";
          cell.innerHTML = `<small>${pos}</small><span></span>`;
          track.appendChild(cell);
        }
        const tree = TRACK.trees.includes(pos);
        const seconds = Math.ceil(((tree ? world.treeRespawn : world.branchRespawn)[pos] ?? 0) / 1000);
        const resource = tree ? "成木" : "落枝";
        const label = seconds ? `${seconds}s` : resource;
        const delta = pos - world.position;
        const current = !delta && !world.depth;
        const mine = state.unlocks.mining && pos === TRACK.mineEntrance;
        const action = current ? "pickup" : delta === world.direction ? "move" : "reverse";
        const control = els[action + "Btn"];
        cell.disabled = world.depth > 0 || Math.abs(delta) > 1 || control.disabled;
        cell.dataset.surfaceAction = action;
        cell.classList.toggle("here", current);
        cell.classList.toggle("growing", seconds > 0);
        cell.classList.toggle("timber", tree);
        cell.classList.toggle("entrance", mine);
        if (cell.lastChild.textContent !== label) cell.lastChild.textContent = label;
        const location = `${pos} · ${resource}${seconds ? `还需 ${seconds} 秒` : ""}${mine ? " · 矿井入口" : ""}`;
        cell.title = cell.disabled ? location : `${location} · ${control.textContent}`;
        cell.setAttribute("aria-label", cell.title);
      }
    }

    function rebuildMineTree(state) {
      els.mineTree.replaceChildren();
      const rootPath = state.world.minePath ?? "";
      const visible = new Set(Simulation.visibleMineNodes(state));
      els.mineTree.style.setProperty(
        "--mine-zoom",
        String(Math.min(MINING_RULES.maxViewZoom, 1 + state.world.depth * 0.06)),
      );
      els.mineTree.appendChild(buildMineBranch(state, rootPath, visible, true));
    }

    function buildMineBranch(state, path, visible, isRoot) {
      const item = document.createElement("div");
      item.className = "mine-branch";
      const node = document.createElement(isRoot ? "div" : "button");
      node.className = "mine-node";
      node.classList.toggle("current", isRoot);
      node.classList.toggle("anomaly", state.anomaly.revealed && path === TRACK.anomalyPath);
      node.textContent = isRoot ? (path ? path.slice(-1) : "入口") : path.slice(-1);
      node.title = `${formatMinePath(path)} · 深度 ${path.length}`;
      if (!isRoot && path.length === (state.world.minePath?.length ?? 0) + 1) {
        node.dataset.enterBranch = path.slice(-1);
      } else if (!isRoot) {
        node.disabled = true;
      }
      if (Simulation.oreAtPath(path) > 0) node.classList.add("ore-bearing");
      item.appendChild(node);

      const children = ["L", "R"]
        .map((branch) => `${path}${branch}`)
        .filter((child) => visible.has(child));
      if (children.length > 0) {
        const childRow = document.createElement("div");
        childRow.className = "mine-children";
        for (const child of children) {
          childRow.appendChild(buildMineBranch(state, child, visible, false));
        }
        item.appendChild(childRow);
      }
      return item;
    }

    function formatMinePath(path) {
      if (!path) return "入口";
      return `入口 / ${path.split("").map((branch) => (branch === "L" ? "左" : "右")).join(" / ")}`;
    }

    function mineTreeKey(state) {
      return [
        state.world.minePath ?? "surface",
        state.world.mineNodes.join(","),
        state.anomaly.revealed,
      ].join("|");
    }

    function renderControllerCards(container, state, status, ids) {
      const signature = JSON.stringify(
        ids.map((id) => {
          const controller = state.controllers[id];
          return {
            id,
            available: controller.available,
            installed: controller.installed,
            mode: controller.mode,
            lastScanCost: controller.lastScanCost,
            outputCount: controller.outputCount,
            energySpent: controller.energySpent,
            affordable: canAfford(state, CONTROLLERS[id]),
            ready: status.readyPrograms[CONTROLLERS[id].programId],
            scanCost: status.scanCosts[CONTROLLERS[id].programId],
          };
        }),
      );
      if (renderSignatures.get(container) === signature) return;
      renderSignatures.set(container, signature);
      container.replaceChildren(...ids.map((id) => createControllerCard(state, id, status)));
    }

    function createControllerCard(state, id, status) {
      const definition = CONTROLLERS[id];
      const controller = state.controllers[id];
      const card = document.createElement("article");
      card.className = "controller-card";
      card.dataset.controllerId = id;
      card.classList.toggle("locked", !controller.available);

      const head = document.createElement("div");
      head.className = "controller-head";
      const title = document.createElement("h4");
      title.textContent = definition.name;
      const stateLabel = document.createElement("span");
      stateLabel.textContent = !controller.available
        ? "未解锁"
        : !controller.installed
          ? "可安装"
          : controller.mode === "preset"
            ? "预设"
            : controller.mode === "manual"
              ? "手动"
              : "梯形图";
      head.append(title, stateLabel);
      card.appendChild(head);

      const description = document.createElement("p");
      description.textContent = !controller.available
        ? definition.unlockHint
        : !controller.installed
          ? `安装消耗 ${costLabel(definition)}。预设程序可靠，但会浪费能源和扫描预算。`
          : controller.mode === "manual"
            ? "自动化已暂停，设备由手动操作控制。再次切换即可恢复程序。"
            : controller.mode === "preset"
              ? "固定频率扫描，设备可自行运行。切换梯形图可以按状态执行。"
              : "当前由设备专用梯形图接管。无有效输出时设备保持空闲。";
      card.appendChild(description);

      if (controller.available) {
        const actions = document.createElement("div");
        actions.className = "controller-actions";
        if (!controller.installed) {
          const install = document.createElement("button");
          install.dataset.installController = id;
          install.textContent = `安装 · ${costLabel(definition)}`;
          install.disabled = !canAfford(state, definition);
          actions.appendChild(install);
        } else {
          const segmented = document.createElement("div");
          segmented.className = "segmented";
          const manual = modeButton(id, "manual", "手动", controller.mode === "manual");
          const preset = modeButton(id, "preset", "预设", controller.mode === "preset");
          const ladder = modeButton(id, "ladder", "梯形图", controller.mode === "ladder");
          ladder.disabled = !status.readyPrograms[definition.programId];
          segmented.append(manual, preset, ladder);

          const edit = document.createElement("button");
          edit.dataset.openProgram = definition.programId;
          edit.textContent = status.readyPrograms[definition.programId]
            ? "编辑程序"
            : "编写程序";
          actions.append(segmented, edit);
        }
        card.appendChild(actions);
      }

      if (controller.installed) {
        const metrics = document.createElement("div");
        metrics.className = "controller-metrics";
        const load =
          controller.mode === "preset"
            ? definition.presetLoad
            : controller.mode === "manual"
              ? 0
              : controller.lastScanCost;
        metrics.innerHTML =
          `<span>负载 ${formatNumber(load)}</span>` +
          `<span>动作 ${controller.outputCount}</span>` +
          `<span>耗能 ${formatNumber(controller.energySpent)}</span>`;
        card.appendChild(metrics);
      }
      return card;
    }

    function modeButton(id, mode, label, active) {
      const button = document.createElement("button");
      button.dataset.controllerId = id;
      button.dataset.controllerMode = mode;
      button.classList.toggle("active", active);
      button.textContent = label;
      return button;
    }

    function renderWorkshop(state) {
      els.activeJob.hidden = !state.job;
      if (state.job) {
        els.activeJobName.textContent = JOBS[state.job.id].name;
        els.activeJobTime.textContent = formatTime(state.job.remainingMs);
        const progress = Simulation.jobProgress(state);
        els.jobProgress.style.width = `${progress * 100}%`;
      }

      const ids = ["mineHead", "bench", "generator", "sensor"];
      if (state.anomaly.revealed && !state.anomaly.confirmed) ids.push("anomalySample");
      if (state.anomaly.confirmed) ids.push("processor");
      if (state.anomaly.confirmed && state.structures.processor) ids.push("anomalyResearch");
      if (state.research.completed) ids.push("lingchu");
      const signature = JSON.stringify({
        ids,
        structures: state.structures,
        research: state.research,
        jobId: state.job?.id ?? null,
        anomaly: state.anomaly,
        industry: state.industry,
        atAnomaly: state.world.minePath === TRACK.anomalyPath,
      });
      if (renderSignatures.get(els.buildList) !== signature) {
        renderSignatures.set(els.buildList, signature);
        els.buildList.replaceChildren(...ids.map((id) => createBuildItem(state, id)));
      }
      updateBuildItemsLive(state);
    }

    function updateBuildItemsLive(state) {
      for (const button of els.buildList.querySelectorAll("[data-start-job]")) {
        const id = button.dataset.startJob;
        const definition = JOBS[id];
        const available = Simulation.jobAvailable(state, id);
        button.disabled =
          !available ||
          Boolean(state.job) ||
          !canAfford(state, definition) ||
          state.clock.paused ||
          state.shutdown;
      }
    }

    function createBuildItem(state, id) {
      const definition = JOBS[id];
      const completed =
        (id === "mineHead" && state.structures.mineHead) ||
        (id === "bench" && state.structures.bench) ||
        (id === "generator" && state.structures.generator) ||
        (id === "sensor" && state.structures.sensor) ||
        (id === "anomalySample" && state.anomaly.confirmed) ||
        (id === "processor" && state.structures.processor) ||
        (id === "anomalyResearch" && state.research.completed) ||
        (id === "lingchu" && state.structures.lingchu);
      const available = Simulation.jobAvailable(state, id);
      const item = document.createElement("article");
      item.className = "build-item";
      item.classList.toggle("completed", completed);
      item.classList.toggle("unavailable", !completed && !available);

      const head = document.createElement("div");
      head.className = "build-head";
      const title = document.createElement("h3");
      title.textContent =
        id === "anomalySample"
          ? `${definition.name} · ${state.anomaly.samples}/3`
          : definition.name;
      const duration = document.createElement("span");
      duration.textContent = completed ? "已完成" : formatTime(definition.durationMs);
      head.append(title, duration);
      item.appendChild(head);

      const copy = document.createElement("p");
      copy.textContent = buildDescription(state, id);
      item.appendChild(copy);

      if (!completed) {
        const actions = document.createElement("div");
        actions.className = "build-actions";
        const button = document.createElement("button");
        button.dataset.startJob = id;
        button.textContent = definition.cost ? `开始 · ${costLabel(definition)}` : "开始采样";
        button.disabled =
          !available ||
          Boolean(state.job) ||
          !canAfford(state, definition) ||
          state.clock.paused ||
          state.shutdown;
        actions.appendChild(button);
        item.appendChild(actions);
      }
      return item;
    }

    function buildDescription(state, id) {
      if (id === "mineHead") return "在地表末端建立矿井入口，并把环境模型扩展为可分支开掘的二叉矿路。";
      if (id === "bench") return "使用地下结构料建立稳定设备基座，是后续工坊设施的基础。";
      if (id === "generator") {
        return `能源低于 ${FOREST_RULES.generatorReserveTarget} 时自动消耗木材供能，并保留 ${FOREST_RULES.generatorWoodReserve} 木材作为应急燃料。`;
      }
      if (id === "sensor") return "扩展观测频段，用于检查无法解释的环境输出。";
      if (id === "processor") {
        return "把矿石加工成标准部件。部件是灵性接口与内景部件的基础材料。";
      }
      if (id === "anomalyResearch") {
        return "整理三次采样、频谱变化与输入边界，建立只读的第一版异常响应模型。";
      }
      if (id === "lingchu") {
        return "用标准部件装配灵触接口。接口只允许低功率观测，不能把未知场直接当作能源。";
      }
      if (state.world.minePath !== TRACK.anomalyPath) {
        return `残阵位于矿路 ${TRACK.anomalyPath}。需要沿右、左、右、右开掘到现场。`;
      }
      return "记录完整输入与输出。三次一致结果才能排除传感器误差。";
    }

    function renderProgramTabs(state, status) {
      const installed = Object.values(state.controllers).filter(
        (controller) => controller.installed,
      );
      const ready = Object.keys(status.readyPrograms)
        .filter((programId) => status.readyPrograms[programId])
        .sort()
        .join(",");
      const key = `${installed
        .map((controller) => controller.id)
        .sort()
        .join(",")}|${ready}|${selectedProgramId}`;
      if (renderSignatures.get(els.programTabs) === key) return;
      renderSignatures.set(els.programTabs, key);

      els.diagnostics.hidden = installed.length === 0;
      if (installed.length === 0) return;

      if (!installed.some((controller) => CONTROLLERS[controller.id].programId === selectedProgramId)) {
        selectedProgramId = CONTROLLERS[installed[0].id].programId;
        handlers.onProgramSelect(selectedProgramId);
      }

      els.programTabs.replaceChildren();
      for (const controller of installed) {
        const definition = CONTROLLERS[controller.id];
        const button = document.createElement("button");
        button.className = "program-tab";
        button.classList.toggle("active", definition.programId === selectedProgramId);
        button.dataset.programId = definition.programId;
        button.textContent = definition.name;
        if (!status.readyPrograms[definition.programId]) button.textContent += " · 空";
        els.programTabs.appendChild(button);
      }
    }

    function renderDiagnostics(state, status) {
      const context = CONTROL_CONTEXTS[selectedProgramId];
      if (!context) return;
      const signals = status.signals[selectedProgramId] ?? {};
      const evaluation = status.evaluations[selectedProgramId] ?? { outputs: [] };
      const controllerId = context.controllerId;
      const controllerMode = controllerId
        ? state.controllers[controllerId]?.mode
        : null;
      els.ladderTitle.textContent = context.name;
      els.ladderDescription.textContent = context.description;
      els.ladderCost.textContent = formatNumber(status.scanCosts[selectedProgramId] ?? 0);
      els.ioState.textContent = state.clock.paused
        ? "已暂停"
        : controllerMode === "manual"
          ? "手动暂停"
          : "实时扫描";

      const key = `${selectedProgramId}|${state.clock.paused}|${controllerMode}|${JSON.stringify(signals)}|${evaluation.outputs.join(",")}`;
      if (renderSignatures.get(els.inputBank) === key) return;
      renderSignatures.set(els.inputBank, key);
      els.inputBank.replaceChildren(
        ...context.inputs.map((input) =>
          createIoNode(input.id, input.name, Boolean(signals[input.id])),
        ),
      );
      els.outputBank.replaceChildren(
        ...context.outputs.map((output) =>
          createIoNode(
            output.id,
            output.name,
            evaluation.outputs.includes(output.id),
          ),
        ),
      );
    }

    function createIoNode(pin, name, value) {
      const node = document.createElement("div");
      node.className = "io-node";
      node.classList.toggle("hot", value);
      const id = document.createElement("span");
      id.textContent = pin;
      const label = document.createElement("em");
      label.textContent = name;
      const level = document.createElement("strong");
      level.textContent = value ? "1" : "0";
      node.append(id, label, level);
      return node;
    }

    function renderLogs(state) {
      const key = String(state.logs.length);
      if (renderSignatures.get(els.logWindow) === key) return;
      renderSignatures.set(els.logWindow, key);
      els.logWindow.replaceChildren(
        ...state.logs.map((entry) => {
          const row = document.createElement("div");
          row.className = `log-line ${entry.type}`;
          const time = document.createElement("time");
          time.textContent = formatTime(entry.atMs);
          const text = document.createElement("span");
          text.textContent = entry.text;
          row.append(time, text);
          return row;
        }),
      );
      els.logWindow.scrollTop = els.logWindow.scrollHeight;
    }

    function renderArchive(state) {
      const key = String(Boolean(state.legacyArchive));
      if (renderSignatures.get(els.archiveStatus) === key) return;
      renderSignatures.set(els.archiveStatus, key);
      els.archiveStatus.textContent = state.legacyArchive
        ? "旧版进度已复制到只读纪元档案；原 localStorage 键保持不变。"
        : "未发现旧纪元档案。";
    }

    return {
      els,
      ladderElements: {
        addRungBtn: els.addRungBtn,
        addOpenContactBtn: els.addOpenContactBtn,
        addClosedContactBtn: els.addClosedContactBtn,
        deleteNodeBtn: els.deleteNodeBtn,
        moveLeftBtn: els.moveLeftBtn,
        moveRightBtn: els.moveRightBtn,
        contactOpSelect: els.contactOpSelect,
        pinSelect: els.pinSelect,
        coilSelect: els.coilSelect,
        rungList: els.rungList,
      },
      render,
      selectWorkspace,
      openProgram,
      getSelectedProgramId: () => selectedProgramId,
    };
  }

  function cacheElements() {
    const byId = (id) => document.getElementById(id);
    return {
      stageReadout: byId("stageReadout"),
      elapsedReadout: byId("elapsedReadout"),
      coreReadout: byId("coreReadout"),
      energyReadout: byId("energyReadout"),
      woodReadout: byId("woodReadout"),
      materialReadout: byId("materialReadout"),
      oreReadout: byId("oreReadout"),
      partsReadout: byId("partsReadout"),
      controlLoadReadout: byId("controlLoadReadout"),
      objectiveText: byId("objectiveText"),
      stageProgress: byId("stageProgress"),
      pauseBtn: byId("pauseBtn"),
      workspaceTabs: Array.from(document.querySelectorAll(".workspace-tab")),
      workspaceViews: Array.from(document.querySelectorAll(".workspace-view")),
      environmentTab: byId("environmentTab"),
      workshopTab: byId("workshopTab"),
      anomalyTab: byId("anomalyTab"),
      innerTab: byId("innerTab"),
      coreGauge: byId("coreGauge"),
      coreState: byId("coreState"),
      heartbeatBtn: byId("heartbeatBtn"),
      heartbeatHint: byId("heartbeatHint"),
      emergencyStatus: byId("emergencyStatus"),
      emergencyCharge: byId("emergencyCharge"),
      bodyControllerList: byId("bodyControllerList"),
      regularBodyGrid: byId("regularBodyGrid"),
      prologueConsole: byId("prologueConsole"),
      prologueTitle: byId("prologueTitle"),
      prologueBoot: byId("prologueBoot"),
      prologueReadout: byId("prologueReadout"),
      prologuePower: byId("prologuePower"),
      prologueCorePower: byId("prologueCorePower"),
      prologueSensorPower: byId("prologueSensorPower"),
      prologueTraces: byId("prologueTraces"),
      landingSites: byId("landingSites"),
      prologueArchiveTrace: byId("prologueArchiveTrace"),
      prologueTraceLabel: byId("prologueTraceLabel"),
      prologueLiveTrace: byId("prologueLiveTrace"),
      prologueAction: byId("prologueAction"),
      prologueRoute: byId("prologueRoute"),
      track: byId("track"),
      environmentTitle: byId("environmentTitle"),
      environmentDescription: byId("environmentDescription"),
      trackEyebrow: byId("trackEyebrow"),
      trackTitle: byId("trackTitle"),
      trackPosition: byId("trackPosition"),
      moveBtn: byId("moveBtn"),
      reverseBtn: byId("reverseBtn"),
      pickupBtn: byId("pickupBtn"),
      burnWoodBtn: byId("burnWoodBtn"),
      digLeftBtn: byId("digLeftBtn"),
      digRightBtn: byId("digRightBtn"),
      ascendBtn: byId("ascendBtn"),
      mineViewport: byId("mineViewport"),
      mineTree: byId("mineTree"),
      minePathReadout: byId("minePathReadout"),
      mineDepthReadout: byId("mineDepthReadout"),
      leftMiningTarget: byId("leftMiningTarget"),
      leftMiningProgressText: byId("leftMiningProgressText"),
      leftMiningProgressBar: byId("leftMiningProgressBar"),
      rightMiningTarget: byId("rightMiningTarget"),
      rightMiningProgressText: byId("rightMiningProgressText"),
      rightMiningProgressBar: byId("rightMiningProgressBar"),
      environmentHint: byId("environmentHint"),
      environmentControllerList: byId("environmentControllerList"),
      activeJob: byId("activeJob"),
      activeJobName: byId("activeJobName"),
      activeJobTime: byId("activeJobTime"),
      jobProgress: byId("jobProgress"),
      buildList: byId("buildList"),
      researchModelStatus: byId("researchModelStatus"),
      researchDescription: byId("researchDescription"),
      researchObservationList: byId("researchObservationList"),
      innerPulseBtn: byId("innerPulseBtn"),
      innerPractice: byId("innerPractice"),
      rainInvite: byId("rainInvite"),
      rainPreviewLink: byId("rainPreviewLink"),
      rainCount: byId("rainCount"),
      rainBrief: byId("rainBrief"),
      openRain: byId("openRain"),
      castRain: byId("castRain"),
      stopRain: byId("stopRain"),
      innerPracticeProgress: byId("innerPracticeProgress"),
      buildInnerBuffer: byId("buildInnerBuffer"),
      setInnerFeedback: byId("setInnerFeedback"),
      toggleInnerPractice: byId("toggleInnerPractice"),
      innerPracticeStatus: byId("innerPracticeStatus"),
      innerCoreSupport: byId("innerCoreSupport"),
      innerPulseCount: byId("innerPulseCount"),
      innerHint: byId("innerHint"),
      innerTouchPressure: byId("innerTouchPressure"),
      innerRefinePressure: byId("innerRefinePressure"),
      innerDantianPressure: byId("innerDantianPressure"),
      innerPurity: byId("innerPurity"),
      innerTemperature: byId("innerTemperature"),
      innerStability: byId("innerStability"),
      innerFaultText: byId("innerFaultText"),
      innerEventList: byId("innerEventList"),
      innerObservationStatus: byId("innerObservationStatus"),
      innerObservationList: byId("innerObservationList"),
      diagnostics: byId("diagnostics"),
      programTabs: byId("programTabs"),
      ladderTitle: byId("ladderTitle"),
      ladderDescription: byId("ladderDescription"),
      ladderCost: byId("ladderCost"),
      addRungBtn: byId("addRungBtn"),
      addOpenContactBtn: byId("addOpenContactBtn"),
      addClosedContactBtn: byId("addClosedContactBtn"),
      deleteNodeBtn: byId("deleteNodeBtn"),
      moveLeftBtn: byId("moveLeftBtn"),
      moveRightBtn: byId("moveRightBtn"),
      contactOpSelect: byId("contactOpSelect"),
      pinSelect: byId("pinSelect"),
      coilSelect: byId("coilSelect"),
      rungList: byId("rungList"),
      ioState: byId("ioState"),
      inputBank: byId("inputBank"),
      outputBank: byId("outputBank"),
      logWindow: byId("logWindow"),
      exportPlanBtn: byId("exportPlanBtn"),
      restartBtn: byId("restartBtn"),
      newGameBtn: byId("newGameBtn"),
      archiveStatus: byId("archiveStatus"),
    };
  }

  function formatTime(milliseconds) {
    const totalSeconds = Math.ceil(Math.max(0, milliseconds) / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  function formatNumber(value) {
    if (Math.abs(value) >= 100) return String(Math.round(value));
    return Number(value).toFixed(1).replace(/\.0$/, "");
  }

  function costLabel(definition) {
    const cost = definition.cost;
    if (!cost) return "无资源";
    const names = {
      wood: "木材",
      material: "结构料",
      ore: "矿石",
      parts: "部件",
    };
    return `${cost.amount} ${names[cost.resource] ?? cost.resource}`;
  }

  function canAfford(state, definition) {
    const cost = definition.cost;
    return !cost || (state.resources[cost.resource] ?? 0) >= cost.amount;
  }

  global.SilidoxUI = Object.freeze({ create: createUI });
})(globalThis);
