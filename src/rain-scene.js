// Visual and acoustic response only. No world state or simulation time here.
(function defineRainScene(global) {
  const sites = ["old", "bridge", "new"];
  const centers = [[0.165, 0.51], [0.51, 0.56], [0.825, 0.54]];
  const notes = [293.66, 329.63, 392, 440, 587.33, 493.88, 440, 392];

  function create(canvas) {
    const ctx = canvas.getContext("2d");
    const reduced = global.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let width, height;
    let flow = {};
    let audio, hiss;
    let audible = false;

    function size() {
      const ratio = Math.min(global.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(performance.now());
    }

    function glow(x, y, radius, rgb, strength) {
      const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
      light.addColorStop(0, `rgba(${rgb},${strength})`);
      light.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = light;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    function shower(site, strength, t) {
      const [cx, cy] = centers[site];
      const x = width * cx;
      const y = height * cy;
      const span = width * (site === 1 ? 0.11 : 0.15);
      const color = site === 1 ? "255,155,105" : "154,232,255";
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, 1.8);
      glow(0, -y * 0.22, span, color, 0.25);
      ctx.restore();
      ctx.lineWidth = Math.max(0.7, width / 1550);
      const count = Math.min(540, Math.ceil(span * (1.8 + strength * 0.3)));
      ctx.beginPath();
      for (let i = 1; i <= count; i++) {
        const dx = (i * 0.618034 % 1 - 0.5) * 2;
        const speed = 0.8 + i % 13 / 16;
        const limit = y + height * 0.12 * (1 - dx * dx) * (i % 17 / 17);
        const phase = (i * 0.137 + t * speed) % 1;
        const px = x + dx * span + (0.5 - phase) * 0.06 * height;
        const py = phase * limit;
        const len = (6 + strength * 2) * speed;
        ctx.moveTo(px, py);
        ctx.lineTo(px - len * 0.09, py + len);
      }
      const streaks = ctx.createLinearGradient(0, 0, 0, y * 1.3);
      streaks.addColorStop(0, `rgba(${color},0)`);
      streaks.addColorStop(0.65, `rgba(${color},0.9)`);
      streaks.addColorStop(1, `rgba(${color},0)`);
      ctx.strokeStyle = streaks;
      ctx.stroke();
      // Rings expand on the same patch of ground as the incoming droplets.
      for (let i = 0; i < 28; i++) {
        const age = (i * 0.31 + t * 1.3) % 1;
        const px = x + (i * 0.618 % 1 - 0.5) * span * 1.8;
        const py = y + (i * 0.275 % 1) * height * 0.14;
        ctx.beginPath();
        ctx.ellipse(px, py, 16 * age, 4 * age, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${color},${0.85 * (1 - age)})`;
        ctx.stroke();
      }
    }

    function draw(now) {
      const t = reduced.matches ? 0 : now / 1000;
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 1; i <= 54; i++) {
        const x = width * (i * 0.618034 % 1) + 12 * Math.sin(i + t * 0.45);
        const y = height * (0.68 + 0.32 * Math.sin(i * 47)) + 8 * Math.sin(i + t);
        const alpha = 0.38 + 0.34 * Math.sin(i * 2.7 + t);
        glow(x, y, 3.5, "255,179,74", alpha);
      }
      sites.forEach((site, i) => {
        if (flow[site]) shower(i, flow[site], t);
      });
    }

    function animate(now) {
      if (now - last >= 32) {
        draw(now);
        last = now;
      }
      if (!reduced.matches) frame = requestAnimationFrame(animate);
    }

    function motion() {
      cancelAnimationFrame(frame);
      draw(performance.now());
      if (!reduced.matches) frame = requestAnimationFrame(animate);
    }

    // A quiet filtered rain bed and short plucked partials. Audio is entirely
    // opt-in and created only inside a user gesture.
    function toggleSound() {
      if (!audio) {
        audio = new AudioContext();
        const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const filter = audio.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 1350;
        hiss = audio.createGain();
        hiss.gain.value = 0;
        source.connect(filter).connect(hiss).connect(audio.destination);
        source.start();
      }
      audible = !audible;
      if (audible) {
        audio.resume();
        setFlow(flow);
        chime(0);
      } else {
        audio.suspend();
      }
      return audible;
    }

    function chime(i) {
      if (!audible) return;
      const now = audio.currentTime;
      for (const multiple of [1, 2, 3.01]) {
        const voice = audio.createOscillator();
        const gain = audio.createGain();
        voice.frequency.value = notes[i % notes.length] * multiple;
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(0.056 / (multiple * multiple), now + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.7 / multiple);
        voice.connect(gain).connect(audio.destination);
        voice.start();
        voice.stop(now + 2.8);
      }
    }

    function setFlow(value) {
      flow = value;
      if (audible) {
        const raining = sites.some(site => flow[site]);
        hiss.gain.setTargetAtTime(raining ? 0.13 : 0.012, audio.currentTime, 0.18);
      }
      if (reduced.matches) draw(0);
    }

    const observer = new ResizeObserver(size);
    observer.observe(canvas);
    size();
    motion();
    reduced.addEventListener("change", motion);
    return {
      setFlow, chime, toggleSound,
      dispose() {
        cancelAnimationFrame(frame);
        observer.disconnect();
        reduced.removeEventListener("change", motion);
        audio?.close();
      },
    };
  }

  global.SilidoxRainScene = Object.freeze({ create });
})(globalThis);
