// Kerr black-hole extraction-ring opening lifecycle. Browser-only; no simulation logic here.
(function defineSilidoxOpening(global) {
  const INTRO_SECONDS = global.SilidoxKerr?.duration ?? 22;
  const RENDERER_TIMEOUT_MS = 6000;
  const FALLBACK_CONTINUE_MS = 5000;
  const DEBUG_TIMELINE_SECONDS = 30;
  const OPENING_SHELL_HTML = `
      <div class="opening-stage" aria-hidden="true">
        <canvas class="opening-canvas opening-canvas-webgpu" id="kerrOpeningGpuCanvas"></canvas>
        <div class="opening-scrim"></div>
      </div>

      <div class="opening-hud">
        <div class="opening-titleblock">
          <span>地球人类　／　巨构工程档案</span>
          <h2 id="kerrOpeningTitle">克尔黑洞取能环</h2>
          <p id="kerrOpeningSubtitle">
            施工阵列正在闭合。最后一组校准脉冲已经写入机体档案。
          </p>
        </div>

        <dl class="opening-telemetry" aria-label="开场建设遥测">
          <div>
            <dt>自旋参数</dt>
            <dd>a/M <span id="kerrSpinReadout">0.91</span></dd>
          </div>
          <div>
            <dt>安全轨道</dt>
            <dd>8.4-10.2 r<sub>g</sub></dd>
          </div>
          <div>
            <dt>施工状态</dt>
            <dd id="kerrBeamReadout">待同步</dd>
          </div>
          <div>
            <dt>环体闭合</dt>
            <dd id="kerrPhaseReadout">00%</dd>
          </div>
          <div>
            <dt>记忆残片</dt>
            <dd>引力与时空数据</dd>
          </div>
        </dl>
      </div>

      <div class="opening-control">
        <ol class="opening-sequence" aria-label="建设阶段">
          <li data-opening-step="0">引力测绘</li>
          <li data-opening-step="1">锚点展开</li>
          <li data-opening-step="2">取能环闭合</li>
        </ol>
        <div class="opening-progress" aria-hidden="true"><i id="kerrOpeningProgress"></i></div>
        <button class="opening-sound" id="kerrSound" type="button" aria-pressed="false">开启声音</button>
        <button class="opening-enter" id="kerrOpeningEnter">确认施工记忆</button>
        <p id="kerrRendererStatus" role="status">等待渲染管线。</p>
      </div>
`;

  function createOpening(options = {}) {
    ensureOpeningShell(options.mountTarget);
    const els = cacheElements();
    if (!els.root) {
      return {
        showIfNeeded: () => false,
        play: () => false,
        setDebugPlayback: () => null,
        getDebugPlayback: () => null,
        readDiagnosticPixels: () => Promise.reject(new Error("opening shell unavailable")),
        dispose: () => {},
      };
    }

    if (options.cinematicLayout) {
      els.root.dataset.layout = "cinema";
    }

    let renderer = null;
    let active = false;
    let frameId = 0;
    let initializationTimer = null;
    let fallbackTimer = null;
    let renderRun = 0;
    let startedAt = 0;
    let debugLastFrameAt = 0;
    let restorePause = false;
    const debugPlayback = {
      enabled: false,
      paused: false,
      timeSeconds: 0,
      progress: 1,
      speed: 1,
      tracer: false,
      sourceMode: "stars",
    };
    const reducedMotion = Boolean(
      global.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
    );
    let audio = null;
    let hiddenAt = null;
    const renderStyle = { cinematic: true, reducedMotion };
    const soundAvailable = Boolean(global.AudioContext && global.SilidoxKerr?.score);
    els.soundBtn.addEventListener("click", toggleSound);
    document.addEventListener?.("visibilitychange", visibilityChanged);

    function visibilityChanged() {
      if (!active || !renderer) return;
      const now = performance.now();
      if (document.hidden) {
        hiddenAt ??= now;
        const current = audio;
        if (current) void current.suspend().catch(() => { if (audio === current) stopAudio(); });
      } else if (hiddenAt != null) {
        startedAt += now - hiddenAt;
        hiddenAt = null;
        debugLastFrameAt = now;
        const current = audio;
        if (current) void current.resume().catch(() => { if (audio === current) stopAudio(); });
      }
    }

    function stopAudio() {
      if (audio) void audio.close().catch(() => {});
      audio = null;
      els.soundBtn.textContent = "开启声音";
      els.soundBtn.setAttribute?.("aria-pressed", "false");
    }

    function startScore() {
      try {
        const offset = Math.max(0, (performance.now() - startedAt) / 1000);
        global.SilidoxKerr.score(audio, offset);
      } catch {
        stopAudio();
      }
    }

    function toggleSound() {
      if (!active || debugPlayback.enabled || !soundAvailable || audio) return stopAudio();
      try {
        const context = audio = new global.AudioContext();
        void context.resume().catch(() => { if (audio === context) stopAudio(); });
        els.soundBtn.textContent = "静音";
        els.soundBtn.setAttribute?.("aria-pressed", "true");
        if (renderer) startScore();
      } catch {
        stopAudio();
      }
    }


    els.enterBtn.addEventListener("click", completeOpening);

    function showIfNeeded() {
      const state = options.getState?.();
      if (!openingRequired(state) || active) return false;
      const nextRestorePause =
        state.origin.pausedBeforeOpening == null
          ? Boolean(state.clock?.paused)
          : Boolean(state.origin.pausedBeforeOpening);
      return beginOpening(nextRestorePause);
    }

    function play({ sound = false } = {}) {
      const began = beginOpening(false, { restart: true });
      if (began && sound) toggleSound();
      return began;
    }

    function beginOpening(nextRestorePause, { restart = false } = {}) {
      if (active && !restart) return false;
      if (active) stopOpening();
      active = true;
      restorePause = Boolean(nextRestorePause);
      const runToken = ++renderRun;
      startedAt = performance.now();
      debugLastFrameAt = startedAt;
      els.root.hidden = false;
      els.root.dataset.renderer = "pending";
      delete els.root.dataset.webgpuFailure;
      delete els.root.dataset.webgpuFailureDetail;
      els.gpuCanvas.hidden = false;
      els.subtitle.hidden = Boolean(options.cinematicLayout);
      document.body.classList.add("opening-active");
      options.onStart?.({ restorePause });
      updateHud(0, "pending");
      initializationTimer = global.setTimeout(() => {
        showRendererFallback({ code: "timeout" }, runToken);
      }, RENDERER_TIMEOUT_MS);
      void startRenderer(runToken);
      return true;
    }

    async function startRenderer(runToken) {
      try {
        if (!global.SilidoxKerr?.createScene) {
          const error = new Error("SilidoxKerr.createScene is unavailable");
          error.code = "missing_renderer";
          throw error;
        }
        const nextRenderer = await global.SilidoxKerr.createScene(els.gpuCanvas);
        if (!active || runToken !== renderRun) {
          disposeRenderer(nextRenderer);
          return;
        }
        clearInitializationTimer();
        renderer = nextRenderer;
        els.root.dataset.renderer = "webgpu";
        els.gpuCanvas.hidden = false;
        const initialTime = debugPlayback.enabled ? debugPlayback.timeSeconds : reducedMotion ? 12 : 0;
        const initialProgress = debugPlayback.enabled ? debugPlayback.progress : 0;
        updateHud(initialProgress, "webgpu");
        const initialSourceMode = debugPlayback.enabled ? debugPlayback.sourceMode : "stars";
        els.root.dataset.sourceMode = initialSourceMode;
        renderer.render(initialTime, initialProgress, {
          ...renderStyle,
          tracer: debugPlayback.tracer,
          sourceMode: initialSourceMode,
        });
        // The first draw also uploads the sky. Start the clock after that work.
        startedAt = debugLastFrameAt = performance.now();
        if (audio) startScore();
        if (document.hidden) visibilityChanged();
        void renderer.device?.lost?.then(() => {
          showRendererFallback({ code: "device_lost" }, runToken);
        });
        frameId = global.requestAnimationFrame(renderFrame);
      } catch (error) {
        showRendererFallback(error, runToken);
      }
    }

    function clearInitializationTimer() {
      if (initializationTimer !== null) global.clearTimeout(initializationTimer);
      initializationTimer = null;
    }

    function disposeRenderer(instance) {
      try {
        instance?.dispose();
      } catch (error) {
        console.warn("Kerr opening renderer cleanup failed", error);
      }
    }

    function showRendererFallback(error, runToken) {
      if (!active || runToken !== renderRun) return;
      const fallbackRun = ++renderRun;
      stopAudio();
      clearInitializationTimer();
      if (frameId) global.cancelAnimationFrame(frameId);
      frameId = 0;
      const previousRenderer = renderer;
      renderer = null;
      disposeRenderer(previousRenderer);

      const failure = describeWebGpuFailure(error);
      console.warn("Kerr opening WebGPU renderer unavailable", failure, error);
      els.root.dataset.renderer = "unsupported";
      els.root.dataset.webgpuFailure = failure.code;
      els.root.dataset.webgpuFailureDetail = failure.text;
      els.gpuCanvas.hidden = true;
      const signature = global.SilidoxData?.PROLOGUE_RULES?.ringSignature?.join("") || "";
      els.subtitle.hidden = false;
      els.subtitle.textContent = [
        "取能环闭合。第一次取能开始。",
        "校准脉冲　" + signature,
        "接收到未知回波。随后，舰队失联。",
      ].join("\n");
      updateHud(0, "unsupported", failure.text);
      if (options.autoContinueOnRendererFailure) {
        fallbackTimer = global.setTimeout(() => {
          if (active && fallbackRun === renderRun) completeOpening();
        }, FALLBACK_CONTINUE_MS);
      }
    }

    function renderFrame(now) {
      if (!active || !renderer) return;
      if (hiddenAt != null) {
        frameId = global.requestAnimationFrame(renderFrame);
        return;
      }
      let displayTime;
      let progress;
      if (debugPlayback.enabled) {
        const deltaSeconds = Math.min(0.1, Math.max(0, (now - debugLastFrameAt) / 1000));
        if (!debugPlayback.paused) {
          debugPlayback.timeSeconds = positiveTime(
            debugPlayback.timeSeconds + deltaSeconds * debugPlayback.speed,
          );
        }
        displayTime = debugPlayback.timeSeconds;
        progress = debugPlayback.progress;
      } else {
        const elapsed = Math.max(0, (now - startedAt) / 1000);
        if (elapsed >= INTRO_SECONDS) return completeOpening();
        displayTime = reducedMotion ? 12 : elapsed;
        progress = elapsed / INTRO_SECONDS;
      }
      debugLastFrameAt = now;
      updateHud(progress, renderer.backend);
      const sourceMode = debugPlayback.enabled ? debugPlayback.sourceMode : "stars";
      els.root.dataset.sourceMode = sourceMode;
      try {
        renderer.render(displayTime, progress, {
          ...renderStyle,
          tracer: debugPlayback.enabled && debugPlayback.tracer,
          sourceMode,
        });
        frameId = global.requestAnimationFrame(renderFrame);
      } catch (error) {
        showRendererFallback(error, renderRun);
      }
    }

    function setDebugPlayback(patch = {}) {
      if (Object.hasOwn(patch, "enabled")) debugPlayback.enabled = Boolean(patch.enabled);
      if (Object.hasOwn(patch, "paused")) debugPlayback.paused = Boolean(patch.paused);
      if (Number.isFinite(patch.timeSeconds)) debugPlayback.timeSeconds = positiveTime(patch.timeSeconds);
      if (Number.isFinite(patch.progress)) {
        debugPlayback.progress = Math.max(0, Math.min(1, patch.progress));
      }
      if (Number.isFinite(patch.speed)) {
        debugPlayback.speed = Math.max(0.05, Math.min(8, patch.speed));
      }
      if (Object.hasOwn(patch, "tracer")) debugPlayback.tracer = Boolean(patch.tracer);
      if (Object.hasOwn(patch, "sourceMode")) {
        debugPlayback.sourceMode = patch.sourceMode === "grid" ? "grid" : "stars";
      }
      renderStyle.cinematic = !debugPlayback.enabled;
      if (debugPlayback.enabled && audio) stopAudio();
      debugLastFrameAt = performance.now();
      if (active && renderer && debugPlayback.enabled) {
        updateHud(debugPlayback.progress, renderer.backend);
        els.root.dataset.sourceMode = debugPlayback.sourceMode;
        try {
          renderer.render(debugPlayback.timeSeconds, debugPlayback.progress, {
            ...renderStyle,
            tracer: debugPlayback.tracer,
            sourceMode: debugPlayback.sourceMode,
          });
        } catch (error) {
          showRendererFallback(error, renderRun);
        }
      }
      return getDebugPlayback();
    }

    function getDebugPlayback() {
      return {
        ...debugPlayback,
        active,
        rendererReady: Boolean(renderer),
      };
    }

    function readDiagnosticPixels() {
      if (!active || !renderer) {
        return Promise.reject(new Error("WebGPU renderer is not ready"));
      }
      return renderer.readPixels();
    }

    function completeOpening() {
      if (!active) return;
      const nextRestorePause = restorePause;
      stopOpening();
      options.onComplete?.({ restorePause: nextRestorePause });
    }

    function dispose() {
      stopOpening();
      document.removeEventListener?.("visibilitychange", visibilityChanged);
      els.soundBtn.removeEventListener("click", toggleSound);
      els.enterBtn.removeEventListener("click", completeOpening);
    }

    function updateHud(progress, backend, statusDetail = "") {
      const backendKey = String(backend).toLowerCase();
      const film = !debugPlayback.enabled;
      const k = global.SilidoxKerr;
      const t = progress * INTRO_SECONDS;
      const closure = film && k?.closure ? k.closure(progress) : constructionClosure(progress);
      const unsupported = backendKey === "unsupported";
      const lost = film && t >= 19.56 && !unsupported;
      const signal = global.SilidoxData?.PROLOGUE_RULES?.ringSignature;
      const bits = signal && t >= k?.signatureStart
        ? signal.slice(0, 1 + Math.floor((t - k.signatureStart) / k.signatureInterval)).join("") : "";
      const output = 484 * Math.min(1, Math.max(0, (t - 12.4) / 3.3));
      const stage = t < 5.1 ? "编队抵达" : t < 12.4 ? "双向合拢" : t < 16.7
        ? output.toFixed(1) + " PW" : t < 18.3 ? "异常回波" : "失联";
      const caption = t < 5.1 ? "工程舰队进入引力井" : t < 12.4 ? "取能环合拢中"
        : t < 14 ? "环体闭合　·　开始取能" : t < 16.7 ? "校准脉冲　" + bits.padEnd(8, "·")
        : t < 18.3 ? "收到回波　·　来源未知" : "轨道遥测中断";
      els.root.dataset.signal = lost ? "lost" : film && t >= 16.7 ? "fault" : "normal";
      els.soundBtn.hidden = !soundAvailable || !film || unsupported;
      setText(els.enterBtn, unsupported ? (options.returnLabel || "进入游戏") : "跳过开场");
      els.progress.style.width = Math.round(progress * 1000) / 10 + "%";
      setText(els.phaseReadout, t >= 18.3 && film ? "—" : Math.round(closure * 100) + "%");
      setText(els.beamReadout, film ? stage : "工程检查");
      setText(els.status, backendKey === "webgpu"
        ? lost ? "" : film ? caption : "取能环施工记录 · 校准脉冲已归档"
        : unsupported
          ? options.autoContinueOnRendererFailure
            ? "当前设备无法播放巨构画面，5 秒后自动进入游戏。"
            : statusDetail || "WEBGPU 不可用 / 建设记录文本"
          : "正在准备巨构画面，可随时跳过。");
      const currentStep = progress < 0.34 ? 0 : progress < 0.72 ? 1 : 2;
      els.steps.forEach((step, index) => {
        step.classList.toggle("active", index <= currentStep);
      });
    }

    function stopOpening() {
      renderRun += 1;
      active = false;
      hiddenAt = null;
      stopAudio();
      if (frameId) global.cancelAnimationFrame(frameId);
      frameId = 0;
      clearInitializationTimer();
      if (fallbackTimer !== null) global.clearTimeout(fallbackTimer);
      fallbackTimer = null;
      const previousRenderer = renderer;
      renderer = null;
      disposeRenderer(previousRenderer);
      els.root.hidden = true;
      document.body.classList.remove("opening-active");
    }

    return {
      showIfNeeded,
      play,
      setDebugPlayback,
      getDebugPlayback,
      get active() { return active; },
      readDiagnosticPixels,
      dispose,
    };
  }

  function ensureOpeningShell(mountTarget = document.body) {
    const existing = document.getElementById("kerrOpening");
    if (existing) return existing;
    if (!mountTarget) return null;
    const root = document.createElement("section");
    root.className = "opening-shell";
    root.id = "kerrOpening";
    root.setAttribute("aria-labelledby", "kerrOpeningTitle");
    root.hidden = true;
    root.innerHTML = OPENING_SHELL_HTML;
    mountTarget.prepend(root);
    return root;
  }

  function openingRequired(state) {
    return (
      state &&
      state.origin?.id === global.SilidoxData.OPENING_ORIGINS.kerrBlackHole.id &&
      !state.origin.openingViewed
    );
  }

  function setText(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function constructionClosure(progress) {
    return Math.max(0, Math.min(1, (progress - 0.58) / 0.34));
  }

  function positiveTime(value) {
    const wrapped = value % DEBUG_TIMELINE_SECONDS;
    return wrapped < 0 ? wrapped + DEBUG_TIMELINE_SECONDS : wrapped;
  }

  function cacheElements() {
    const byId = (id) => document.getElementById(id);
    const root = byId("kerrOpening");
    if (!root) return { root: null };
    return {
      root,
      gpuCanvas: byId("kerrOpeningGpuCanvas"),
      enterBtn: byId("kerrOpeningEnter"),
      soundBtn: byId("kerrSound"),
      subtitle: byId("kerrOpeningSubtitle"),
      progress: byId("kerrOpeningProgress"),
      spinReadout: byId("kerrSpinReadout"),
      beamReadout: byId("kerrBeamReadout"),
      phaseReadout: byId("kerrPhaseReadout"),
      status: byId("kerrRendererStatus"),
      steps: Array.from(root.querySelectorAll("[data-opening-step]")),
    };
  }

  function describeWebGpuFailure(error) {
    const code = String(error?.code || "unknown");
    const detail = String(error?.message || "").trim();
    const labels = {
      timeout: "WEBGPU 初始化超时",
      device_lost: "WEBGPU 设备连接丢失",
      no_api: "WEBGPU 未启用：navigator.gpu 不存在",
      no_adapter: "WEBGPU 未启用：未取得 GPUAdapter",
      no_device: "WEBGPU 设备创建失败",
      no_context: "WEBGPU 画布上下文创建失败",
      missing_renderer: "WEBGPU 多管线模块未加载",
      validation: "WEBGPU 管线验证失败",
      unknown: "WEBGPU 不可用",
    };
    const prefix = labels[code] || labels.unknown;
    return {
      code,
      text: detail && code !== "no_api" && code !== "no_adapter" ? `${prefix} / ${detail}` : prefix,
    };
  }

  global.SilidoxOpening = Object.freeze({
    create: createOpening,
    mountShell: ensureOpeningShell,
    openingRequired,
    shaderSource: global.SilidoxKerr?.lensShader || "",
  });
})(globalThis);
