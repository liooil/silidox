// Sound is synthesized locally and scheduled against the same clock as the film.
(function defineKerrScore(global) {
  const k = global.SilidoxKerr;
  k.signatureStart = 14;
  k.signatureInterval = 0.32;

  k.score = function score(context, offset = 0) {
    const start = context.currentTime;
    const master = context.createGain();
    master.gain.value = 0.68;
    master.connect(context.destination);
    const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = noise.getChannelData(0);
    let seed = 32500;
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      samples[i] = seed / 2147483648 - 1;
    }

    // Start in the middle of sustained sounds when audio is enabled mid-flight.
    function voice(at, duration, from, to, level, attack, type = "sine", pan = 0, sweep = pan) {
      const elapsed = Math.max(0, offset - at);
      const remaining = duration - elapsed;
      if (remaining < 0.025) return;
      const when = start + Math.max(0, at - offset);
      const end = when + remaining;
      const u = elapsed / duration;
      const source = type === "wind" ? context.createBufferSource() : context.createOscillator();
      const gain = context.createGain();
      const spatial = context.createStereoPanner();
      let pitch;
      if (type === "wind") {
        source.buffer = noise;
        source.loop = true;
        const filter = context.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = 1.1;
        source.connect(filter).connect(gain);
        pitch = filter.frequency;
      } else {
        source.type = type;
        source.connect(gain);
        pitch = source.frequency;
      }
      pitch.setValueAtTime(from * (to / from) ** u, when);
      pitch.exponentialRampToValueAtTime(to, end);
      spatial.pan.setValueAtTime(pan + (sweep - pan) * u, when);
      spatial.pan.linearRampToValueAtTime(sweep, end);
      const peak = Math.max(0.01, attack - elapsed);
      const sustain = Math.min(1, remaining / (duration - attack));
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(level * sustain, when + peak);
      gain.gain.linearRampToValueAtTime(0, end);
      gain.connect(spatial).connect(master);
      source.start(when);
      source.stop(end);
    }

    voice(0.45, 5.3, 164, 43, 0.23, 1.98, "triangle", -1, 0.9);
    voice(1.11, 3.8, 1900, 80, 0.38, 1.28, "wind", -0.9, 0.96);
    voice(1.65, 2.6, 95, 27, 0.48, 0.9);
    // The first open fifth blooms into a chord as the entire ring is revealed.
    for (const [at, hz, volume, pan] of [
      [3.1, 36.71, 0.29, 0], [3.9, 73.42, 0.21, -0.18], [4.9, 110, 0.15, 0.3],
      [5.3, 146.83, 0.12, -0.67], [6.2, 220.5, 0.068, 0.7], [7.9, 293.66, 0.07, 0.2],
      [10.2, 349.23, 0.047, -0.51], [11.62, 440, 0.05, 0.56],
    ]) {
      voice(at, 19.57 - at, hz * 0.989, hz * 1.008, volume, (16.1 - at) * 0.9, "triangle", pan);
    }
    for (let i = 0; i < 7; i++) {
      const at = 6 + i * 0.92;
      const side = i % 2 ? 0.62 : -0.62;
      voice(at, 0.57, 118, 38, 0.13, 0.022, "sine", side);
      voice(at, 0.31, 1550, 110, 0.18, 0.012, "wind", side);
    }
    voice(10.85, 1.57, 122, 1880, 0.26, 1.49, "wind");
    voice(12.42, 2.32, 93, 24, 0.56, 0.032);
    voice(12.42, 2.88, 4310, 215, 0.4, 0.018, "wind");
    for (const side of [-1, 1]) {
      voice(12.56, 4.2, 300, 1940, 0.19, 2.5, "wind", 0, side);
    }
    global.SilidoxData.PROLOGUE_RULES.ringSignature.forEach((bit, i) => {
      const at = k.signatureStart + k.signatureInterval * i;
      const hz = bit ? 880 : 587.33;
      voice(at, 0.19, hz, hz, 0.093, 0.007);
      voice(at, 0.67, hz * 2, hz * 2.002, 0.025, 0.013, "sine", 0.45, -0.45);
    });
    voice(16.72, 2.86, 1160, 38, 0.29, 2.66, "triangle", 0.68, 0);
    voice(16.76, 2.82, 41, 1320, 0.4, 2.71, "wind", -0.85, 0);
    voice(17.1, 2.48, 87, 29, 0.39, 2.43);
    // Dead air, then the two strikes of one relay.
    for (const [at, amp] of [[20.85, 0.67], [21.07, 0.36]]) {
      voice(at, 0.26, 128, 39, amp, 0.009);
      voice(at, 0.072, 1900, 270, amp * 0.52, 0.004, "wind");
    }
  };
})(globalThis);
