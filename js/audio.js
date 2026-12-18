/**
 * All sound is synthesized. Nothing is fetched.
 * The palette is a short brass tilt, bone ticks, and a three-note win.
 */

const NOTES = {
  tiltL: 196,
  tiltR: 164,
  tick: 720,
  land: 98,
  chime: 620,
  win: [392, 494, 587],
  nope: 130,
  ui: 540,
};

export function createAudio() {
  let ctx = null;
  let noise = null;
  let muted = false;
  let started = false;

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      const n = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
      const data = n.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      noise = n;
    }
    if (ctx.state === "suspended") ctx.resume();
    started = true;
    return ctx;
  }

  function env(audio, peak, dur, attack = 0.012) {
    const g = audio.createGain();
    const t = audio.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }

  function tone(freq, dur, type, peak, slide) {
    const audio = ac();
    if (!audio || muted) return;
    const o = audio.createOscillator();
    o.type = type;
    const t = audio.currentTime;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
    const g = env(audio, peak, dur);
    o.connect(g);
    g.connect(audio.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noiseBurst(dur, peak, freq) {
    const audio = ac();
    if (!audio || muted || !noise) return;
    const src = audio.createBufferSource();
    src.buffer = noise;
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = freq;
    const g = env(audio, peak, dur, 0.005);
    src.connect(filter);
    filter.connect(g);
    g.connect(audio.destination);
    const t = audio.currentTime;
    src.start(t);
    src.stop(t + dur);
  }

  return {
    get muted() {
      return muted;
    },
    setMuted(next) {
      muted = !!next;
    },
    unlock() {
      ac();
    },
    ui() {
      tone(NOTES.ui, 0.05, "sine", 0.03, 0.7);
    },
    tilt(action) {
      const f = action === "L" ? NOTES.tiltL : NOTES.tiltR;
      tone(f, 0.2, "triangle", 0.05, 0.55);
      tone(f * 2.01, 0.16, "sine", 0.02, 0.5);
      noiseBurst(0.1, 0.03, 900);
    },
    tick() {
      tone(NOTES.tick, 0.045, "sine", 0.025, 0.6);
    },
    land(heavy) {
      noiseBurst(heavy ? 0.14 : 0.08, heavy ? 0.07 : 0.04, heavy ? 280 : 420);
      tone(NOTES.land, heavy ? 0.16 : 0.1, "sine", heavy ? 0.06 : 0.035, 0.6);
    },
    chime() {
      tone(NOTES.chime, 0.18, "sine", 0.04, 1.05);
      tone(NOTES.chime * 1.5, 0.22, "triangle", 0.02, 1);
    },
    win() {
      NOTES.win.forEach((f, i) => {
        const audio = ac();
        if (!audio || muted) return;
        const o = audio.createOscillator();
        o.type = "triangle";
        const t = audio.currentTime + i * 0.11;
        o.frequency.setValueAtTime(f, t);
        const g = audio.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
        o.connect(g);
        g.connect(audio.destination);
        o.start(t);
        o.stop(t + 0.4);
      });
    },
    undo() {
      tone(240, 0.12, "sine", 0.03, 1.4);
    },
    nope() {
      tone(NOTES.nope, 0.16, "triangle", 0.04, 0.7);
    },
    get started() {
      return started;
    },
  };
}
