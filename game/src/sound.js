// Emberwild v12 sound: a synthesized WebAudio engine with zero external
// files. Every effect is built from oscillators and filtered noise, so the
// repo stays self-contained (no .wav/.mp3 anywhere) and the game has no
// audio downloads. The engine is headless-safe: with no AudioContext
// (Node tests, or a browser that has not had a user gesture yet) every
// play() call still records the event in `log`, so the logic tests can
// assert exactly which sounds fire and in which order. Sound never
// touches the gameplay RNG and never enters the gameplay hash — it is a
// pure side effect of actions that already happened.
export const SFX_NAMES = [
  'chop', 'gather', 'pickup', 'hit', 'dodge', 'bite', 'eat', 'drink',
  'cook', 'build', 'repair', 'trap', 'beacon', 'stoke', 'victory',
  'defeat', 'sleep', 'heal', 'click', 'counter',
];

// The ambient pad: a slow, quiet chord cycle (Am – F – C – G), one chord
// every 8 seconds, triangle waves through a low-pass filter. It is the
// only thing that plays on its own; everything else is event-driven.
export const MUSIC_CHORDS = [
  [110.0, 130.81, 164.81], // Am: A2 C3 E3
  [87.31, 130.81, 174.61], // F:  F2 C3 F3
  [130.81, 164.81, 196.0], // C:  C3 E3 G3
  [98.0, 146.83, 196.0], //   G:  G2 D3 G3
];
export const MUSIC_CHORD_SECONDS = 8;

export function createSound() {
  const engine = {
    log: [],
    muted: false,
    volume: 0.7,
    musicOn: false,
    ctx: null,
    master: null,
    musicBus: null,
    musicTimer: null,
    musicChord: 0,
    // v15: the pickup combo (opengame arcade-2d) — consecutive
    // pickups within 1.5s of game time rise 40Hz a step, capped at
    // +12. Tracked on game time, so it is deterministic in tests.
    pickupCombo: 0,
    lastPickupAt: -99,
    // v15: the music duck level (opengame game-audio) — 1 is full
    // volume, 0.5 is -6dB. Stored even headless; applied to the music
    // bus when a context attaches.
    duckLevel: 1,
    // True when a sound would actually be heard: audio attached, not
    // muted, and the volume above zero. Tests use this to prove the mute
    // and volume settings work without needing an audio device.
    audible() {
      return !!engine.ctx && !engine.muted && engine.volume > 0;
    },
    setVolume(v) {
      engine.volume = Math.max(0, Math.min(1, v));
      if (engine.master) engine.master.gain.value = engine.volume * 0.5;
      return engine.volume;
    },
    toggleMute() {
      engine.muted = !engine.muted;
      if (engine.master) engine.master.gain.value = engine.muted ? 0 : engine.volume * 0.5;
      return engine.muted;
    },
    // Create the AudioContext. Browsers require a user gesture first, so
    // main.js calls this on the first click/keypress; in Node there is no
    // AudioContext at all and this is a no-op that returns false.
    attach() {
      if (engine.ctx) return true;
      const AC = typeof window !== 'undefined'
        ? (window.AudioContext || window.webkitAudioContext) : null;
      if (!AC) return false;
      try {
        engine.ctx = new AC();
        engine.master = engine.ctx.createGain();
        engine.master.gain.value = engine.muted ? 0 : engine.volume * 0.5;
        engine.master.connect(engine.ctx.destination);
        // v15: the music has its own bus under the master, so ducking
        // the ambience never touches the combat effects.
        engine.musicBus = engine.ctx.createGain();
        engine.musicBus.gain.value = engine.duckLevel;
        engine.musicBus.connect(engine.master);
      } catch {
        engine.ctx = null;
        return false;
      }
      return true;
    },
    // v15: duck the ambient music (opengame game-audio: -3 to -6dB on
    // boss warnings / key moments). 0.5 is -6dB. Only the music bus
    // ducks — combat SFX stay at full volume so fight feedback is
    // never muffled. Headless, the level is just stored (testable via
    // duckLevel) and applied when the context attaches.
    setDuck(level) {
      engine.duckLevel = Math.max(0, Math.min(1, level));
      if (engine.musicBus) engine.musicBus.gain.value = engine.duckLevel;
      return engine.duckLevel;
    },
    // Queue one effect. Always logged (the game asked for it); only
    // synthesized when audible. `t` is game time in seconds when the
    // caller passes it, so tests can assert ordering and timing.
    play(name, t) {
      const at = typeof t === 'number' ? t : 0;
      // v15: the pickup combo pitch-up (opengame arcade-2d client.js:
      // 660 + min(combo,12)*40 Hz). 'pickup' is the fish catch and the
      // warehouse move; 'gather' shares the mechanism — rapid
      // berry/herb picks are this game's real rapid pickups — from its
      // own base (520). A pickup more than 1.5s after the last one
      // restarts the combo at 0. The computed frequency rides on the
      // log entry so tests can assert it without an audio device.
      let freq = null;
      if (name === 'pickup' || name === 'gather') {
        if (at - engine.lastPickupAt <= 1.5) engine.pickupCombo += 1;
        else engine.pickupCombo = 0;
        engine.lastPickupAt = at;
        const base = name === 'pickup' ? 660 : 520;
        freq = base + Math.min(engine.pickupCombo, 12) * 40;
      }
      engine.log.push({ name, t: at, ...(freq !== null ? { freq } : {}) });
      if (!engine.audible()) return;
      synth(engine, name, freq);
    },
    clear() {
      engine.log.length = 0;
    },
    startMusic() {
      engine.musicOn = true;
      if (!engine.ctx || engine.musicTimer !== null) return;
      const step = () => {
        if (!engine.musicOn) return;
        playChord(engine, MUSIC_CHORDS[engine.musicChord % MUSIC_CHORDS.length]);
        engine.musicChord += 1;
      };
      step();
      engine.musicTimer = setInterval(step, MUSIC_CHORD_SECONDS * 1000);
    },
    stopMusic() {
      engine.musicOn = false;
      if (engine.musicTimer !== null) {
        clearInterval(engine.musicTimer);
        engine.musicTimer = null;
      }
    },
  };
  return engine;
}

// One effect, synthesized from primitives. Each case is a few lines:
// an oscillator (type/frequency slide) and/or a noise burst through a
// band-pass filter, with a short exponential gain envelope. Nothing here
// reads the game RNG — the sounds are fixed recipes. `freq` is the
// combo-adjusted base frequency for pickup/gather (v15); other sounds
// ignore it.
function synth(engine, name, freq) {
  const ctx = engine.ctx;
  if (!ctx) return;
  const now = ctx.currentTime;
  const out = engine.master;
  const tone = (type, freq, dur, gain, slideTo) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  };
  const noise = (dur, gain, filterFreq, slideTo) => {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    if (slideTo) filter.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(g).connect(out);
    src.start(now);
    src.stop(now + dur + 0.02);
  };
  switch (name) {
    case 'chop': tone('triangle', 180, 0.09, 0.5, 70); noise(0.06, 0.25, 900); break;
    case 'gather': tone('sine', freq || 520, 0.08, 0.25, (freq || 520) * 1.46); break;
    case 'pickup': tone('sine', freq || 660, 0.07, 0.3, (freq || 660) * 1.5); break;
    case 'hit': tone('square', 220, 0.08, 0.35, 90); noise(0.05, 0.2, 1400); break;
    // v13: the counter thud — a low, heavy hit under the regular 'hit':
    // a square wave falling 160 -> 50 Hz plus a short low rumble.
    case 'counter': tone('square', 160, 0.16, 0.5, 50); noise(0.09, 0.35, 500); break;
    case 'dodge': noise(0.18, 0.3, 2400, 300); break;
    case 'bite': tone('sawtooth', 140, 0.16, 0.5, 55); noise(0.1, 0.3, 500); break;
    case 'eat': tone('sine', 300, 0.06, 0.3, 180); tone('sine', 380, 0.06, 0.25, 220); break;
    case 'drink': tone('sine', 420, 0.12, 0.3, 160); tone('sine', 360, 0.12, 0.25, 140); break;
    case 'cook': noise(0.25, 0.22, 3200); tone('sine', 240, 0.1, 0.15, 180); break;
    case 'build': tone('triangle', 160, 0.08, 0.5, 80); tone('triangle', 200, 0.08, 0.4, 90); break;
    case 'repair': tone('triangle', 240, 0.07, 0.4, 120); tone('triangle', 300, 0.07, 0.35, 150); break;
    case 'trap': noise(0.07, 0.5, 2000); tone('square', 900, 0.05, 0.3, 200); break;
    case 'beacon': noise(0.5, 0.25, 800, 2400); tone('sine', 180, 0.4, 0.2, 360); break;
    case 'stoke': noise(0.3, 0.2, 1200, 600); break;
    case 'victory': [523, 659, 784, 1047].forEach((f, i) => {
      setTimeout(() => tone('triangle', f, 0.22, 0.35), i * 110);
    }); break;
    case 'defeat': [392, 330, 262, 196].forEach((f, i) => {
      setTimeout(() => tone('triangle', f, 0.3, 0.3), i * 140);
    }); break;
    case 'sleep': tone('sine', 440, 0.3, 0.2, 220); break;
    case 'heal': tone('sine', 620, 0.1, 0.25, 880); break;
    case 'click': tone('sine', 800, 0.04, 0.2, 700); break;
    default: break;
  }
}

// One ambient chord: three quiet triangle voices, slow attack, long
// release — a pad, not a melody, so it never fights the effects.
function playChord(engine, freqs) {
  const ctx = engine.ctx;
  if (!ctx || engine.muted) return;
  const now = ctx.currentTime;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  filter.connect(engine.musicBus || engine.master);
  for (const freq of freqs) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.05, now + 2);
    g.gain.setValueAtTime(0.05, now + MUSIC_CHORD_SECONDS - 2);
    g.gain.linearRampToValueAtTime(0.0001, now + MUSIC_CHORD_SECONDS);
    osc.connect(g).connect(filter);
    osc.start(now);
    osc.stop(now + MUSIC_CHORD_SECONDS + 0.1);
  }
}
