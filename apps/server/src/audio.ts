/** Tiny audio toolkit: WAV in/out, resampling, the music bed and the final mix. No dependencies. */
import { readFileSync, writeFileSync } from 'node:fs';

export interface Pcm { sr: number; ch: Float32Array[] }

// ---------------------------------------------------------------- WAV

export function readWav(path: string): Pcm {
  const b = readFileSync(path);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Not a WAV file');
  let off = 12, sr = 0, chans = 1, bits = 16, fmt = 1;
  let data: Buffer | null = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      fmt = b.readUInt16LE(body);
      chans = b.readUInt16LE(body + 2);
      sr = b.readUInt32LE(body + 4);
      bits = b.readUInt16LE(body + 14);
    } else if (id === 'data') {
      data = b.subarray(body, Math.min(b.length, body + size));
    }
    off = body + size + (size % 2);
  }
  if (!data || !sr) throw new Error('WAV file has no audio');
  const frames = Math.floor(data.length / ((bits / 8) * chans));
  const ch = Array.from({ length: chans }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < chans; c++) {
      const p = (i * chans + c) * (bits / 8);
      ch[c][i] = fmt === 3 && bits === 32 ? data.readFloatLE(p) : bits === 16 ? data.readInt16LE(p) / 32768 : bits === 24 ? data.readIntLE(p, 3) / 8388608 : bits === 32 ? data.readInt32LE(p) / 2147483648 : (data[p] - 128) / 128;
    }
  }
  return { sr, ch };
}

export function writeWav(path: string, pcm: Pcm) {
  const n = pcm.ch[0].length, chans = pcm.ch.length;
  const buf = Buffer.alloc(44 + n * chans * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * chans * 2, 4);
  buf.write('WAVEfmt ', 8, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(chans, 22);
  buf.writeUInt32LE(pcm.sr, 24);
  buf.writeUInt32LE(pcm.sr * chans * 2, 28);
  buf.writeUInt16LE(chans * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * chans * 2, 40);
  let p = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < chans; c++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm.ch[c][i])) * 32767), p); p += 2; }
  writeFileSync(path, buf);
}

/** Mono, at `sr` (linear interpolation is plenty for speech). */
export function toMono(pcm: Pcm, sr: number): Float32Array {
  const src = pcm.ch.length === 1 ? pcm.ch[0] : pcm.ch[0].map((v, i) => (v + pcm.ch[1][i]) / 2);
  if (pcm.sr === sr) return src;
  const ratio = pcm.sr / sr, out = new Float32Array(Math.floor(src.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio, j = Math.floor(x), f = x - j;
    out[i] = src[j] * (1 - f) + (src[j + 1] ?? src[j]) * f;
  }
  return out;
}

/** Trim leading/trailing near-silence (keeps a little breath room). */
export function trimSilence(x: Float32Array, sr: number, thresh = 0.012): Float32Array {
  let a = 0, b = x.length - 1;
  while (a < b && Math.abs(x[a]) < thresh) a++;
  while (b > a && Math.abs(x[b]) < thresh) b--;
  const pad = Math.round(sr * 0.06);
  return x.subarray(Math.max(0, a - pad), Math.min(x.length, b + pad));
}

// ---------------------------------------------------------------- the voice track

export interface VoicePiece { audio: Float32Array; gapAfter: number }

/** Lay the spoken pieces end to end with pauses; returns the track and where speech is. */
export function assembleVoice(pieces: VoicePiece[], sr: number, lead: number) {
  const total = Math.round(sr * lead) + pieces.reduce((n, p) => n + p.audio.length + Math.round(p.gapAfter * sr), 0);
  const out = new Float32Array(total);
  let at = Math.round(sr * lead);
  for (const p of pieces) {
    out.set(p.audio, at);
    at += p.audio.length + Math.round(p.gapAfter * sr);
  }
  // Even out loudness: normalise to a speech-friendly peak.
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] *= 0.89 / peak;
  return out;
}

// ---------------------------------------------------------------- the music bed

/** Small seeded random, so each day's bed is different but repeatable. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);

// Dreamy, uplifting progressions (MIDI note voicings), one bar each.
const PROGRESSIONS: number[][][] = [
  // Dmaj9 – Bm11 – Gmaj7#11 – Asus2
  [[50, 57, 61, 64, 66], [47, 54, 57, 62, 64], [43, 50, 54, 57, 61], [45, 52, 57, 59, 64]],
  // Fmaj7 – Am7 – Dm9 – Bbmaj9
  [[41, 48, 52, 57, 64], [45, 52, 55, 60, 64], [38, 45, 50, 53, 57], [46, 53, 57, 60, 62]],
  // Ebmaj9 – Cm9 – Abmaj7 – Bbsus4
  [[51, 58, 62, 65, 67], [48, 55, 58, 62, 63], [44, 51, 55, 60, 63], [46, 53, 56, 58, 63]],
];

/**
 * A quiet, futuristic, uplifting bed: warm detuned pads, soft electric piano chords,
 * a sparkly FM-bell arpeggio, a sub bass and a gentle downtempo beat, through a reverb.
 */
export function musicBed(seconds: number, sr: number, seed: number): [Float32Array, Float32Array] {
  const rand = rng(seed);
  const prog = PROGRESSIONS[Math.floor(rand() * PROGRESSIONS.length)];
  const bpm = 88 + Math.floor(rand() * 8);
  const beat = 60 / bpm, bar = beat * 4;
  const n = Math.ceil(seconds * sr);
  const L = new Float32Array(n), R = new Float32Array(n);
  const wetL = new Float32Array(n), wetR = new Float32Array(n);
  const arpPattern = [0, 2, 4, 3, 1, 4, 2, 3].map((v) => (rand() < 0.25 ? (v + 1) % 5 : v));
  const bars = Math.ceil(seconds / bar);

  // Section plan per 8-bar block: which layers play (keeps 5 minutes from feeling like a loop).
  const plan = (b: number) => {
    const block = Math.floor(b / 8);
    return { arp: block % 3 !== 2, beat: block >= 1 && block % 4 !== 3, keys: block % 2 === 0 || block % 5 === 3 };
  };

  // --- pads: three detuned saws per note, slow swell, filtered (written per bar with crossfades)
  const padState = { lp1: 0, lp2: 0 };
  const lfoRate = 0.05 + rand() * 0.04;
  for (let b = 0; b < bars; b++) {
    const chord = prog[b % prog.length];
    const t0 = Math.round(b * bar * sr), t1 = Math.min(n, Math.round((b + 1) * bar * sr + 1.2 * sr));
    for (const note of chord.slice(1)) {
      const f = mtof(note + 12);
      const ph = [rand(), rand(), rand()];
      const det = [1, 1.0042, 0.9961];
      for (let i = t0; i < t1; i++) {
        const t = (i - t0) / sr;
        const env = Math.min(1, t / 1.1) * (i > t0 + bar * sr ? Math.max(0, 1 - (i - t0 - bar * sr) / (1.2 * sr)) : 1);
        let s = 0;
        for (let k = 0; k < 3; k++) {
          const p = (ph[k] + f * det[k] * t) % 1;
          s += 2 * p - 1;
        }
        const v = s * env * 0.018;
        L[i] += v * (0.8 + 0.2 * (note % 2));
        R[i] += v * (0.8 + 0.2 * ((note + 1) % 2));
      }
    }
  }
  // Filter the pad layer (two one-pole lowpasses, cutoff breathing with a slow LFO).
  for (let i = 0; i < n; i++) {
    const cut = 900 + 700 * Math.sin(2 * Math.PI * lfoRate * (i / sr));
    const a = 1 - Math.exp((-2 * Math.PI * cut) / sr);
    padState.lp1 += a * ((L[i] + R[i]) / 2 - padState.lp1);
    padState.lp2 += a * (padState.lp1 - padState.lp2);
    const side = (L[i] - R[i]) * 0.3;
    L[i] = padState.lp2 + side;
    R[i] = padState.lp2 - side;
    wetL[i] += L[i] * 0.6;
    wetR[i] += R[i] * 0.6;
  }

  const addNote = (start: number, dur: number, gen: (t: number) => number, gainL: number, gainR: number, wet: number) => {
    const i0 = Math.round(start * sr), i1 = Math.min(n, i0 + Math.round(dur * sr));
    for (let i = i0; i < i1; i++) {
      const v = gen((i - i0) / sr);
      L[i] += v * gainL; R[i] += v * gainR;
      wetL[i] += v * gainL * wet; wetR[i] += v * gainR * wet;
    }
  };

  for (let b = 0; b < bars; b++) {
    const chord = prog[b % prog.length];
    const t = b * bar;
    const p = plan(b);
    // --- sub bass: root, beats 1 and 3
    for (const beatAt of [0, 2]) {
      const f = mtof(chord[0] - 12 + (chord[0] < 45 ? 12 : 0));
      addNote(t + beatAt * beat, beat * 1.9, (x) => Math.sin(2 * Math.PI * f * x) * Math.min(1, x * 40) * Math.exp(-x * 1.4) * 0.16, 1, 1, 0);
    }
    // --- electric piano: soft chord on 1, and on the "and" of 2 every other bar
    if (p.keys) {
      for (const at of b % 2 ? [0] : [0, 1.5]) {
        for (const note of chord.slice(1, 4)) {
          const f = mtof(note + 12);
          addNote(t + at * beat, 2.6, (x) => (Math.sin(2 * Math.PI * f * x + 0.6 * Math.sin(2 * Math.PI * f * x) * Math.exp(-x * 6)) * Math.exp(-x * 1.6)) * Math.min(1, x * 300) * 0.035, 0.9, 1.1, 0.5);
        }
      }
    }
    // --- FM bell arpeggio in eighths, two octaves up: the Y2K sparkle
    if (p.arp) {
      for (let k = 0; k < 8; k++) {
        const note = chord[1 + (arpPattern[k] % (chord.length - 1))] + 24;
        const f = mtof(note);
        const pan = 0.5 + 0.4 * Math.sin(k * 0.9 + b);
        addNote(t + k * beat * 0.5, 1.4, (x) => Math.sin(2 * Math.PI * f * x + 1.8 * Math.exp(-x * 4) * Math.sin(2 * Math.PI * f * 3.5 * x)) * Math.exp(-x * 3.2) * Math.min(1, x * 400) * 0.022, 1.4 * (1 - pan), 1.4 * pan, 0.9);
      }
    }
    // --- beat: soft kick on 1 and 3, brushed hats in eighths, a faint clap on 2 and 4
    if (p.beat) {
      for (const at of [0, 2]) addNote(t + at * beat, 0.45, (x) => Math.sin(2 * Math.PI * (48 + 90 * Math.exp(-x * 28)) * x) * Math.exp(-x * 9) * 0.22, 1, 1, 0.05);
      for (let k = 0; k < 8; k++) {
        const amp = k % 2 ? 0.012 : 0.02;
        let hp = 0, prev = 0;
        addNote(t + k * beat * 0.5, 0.09, (x) => { const w = rand() * 2 - 1; hp = 0.92 * (hp + w - prev); prev = w; return hp * Math.exp(-x * 55) * amp; }, k % 2 ? 0.7 : 1, k % 2 ? 1 : 0.7, 0.2);
      }
      for (const at of [1, 3]) {
        let lp = 0;
        addNote(t + at * beat, 0.25, (x) => { lp += 0.35 * (rand() * 2 - 1 - lp); return lp * Math.exp(-x * 22) * 0.05; }, 1, 1, 0.6);
      }
    }
  }

  // --- reverb: a small Schroeder network per side (four combs, two allpasses)
  const reverb = (input: Float32Array, offset: number) => {
    const out = new Float32Array(n);
    const combs = [1557, 1617, 1491, 1422].map((d) => ({ buf: new Float32Array(Math.round((d + offset) * sr / 44100)), i: 0, lp: 0 }));
    const aps = [225, 556].map((d) => ({ buf: new Float32Array(Math.round((d + offset / 4) * sr / 44100)), i: 0 }));
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (const c of combs) {
        const y = c.buf[c.i];
        c.lp = y * 0.7 + c.lp * 0.3;
        c.buf[c.i] = input[i] * 0.3 + c.lp * 0.84;
        c.i = (c.i + 1) % c.buf.length;
        s += y;
      }
      for (const a of aps) {
        const y = a.buf[a.i];
        a.buf[a.i] = s + y * 0.5;
        a.i = (a.i + 1) % a.buf.length;
        s = y - s * 0.5;
      }
      out[i] = s;
    }
    return out;
  };
  const rl = reverb(wetL, 0), rr = reverb(wetR, 23);
  for (let i = 0; i < n; i++) { L[i] += rl[i] * 0.35; R[i] += rr[i] * 0.35; }

  // Normalise the bed itself.
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  if (peak > 0) for (let i = 0; i < n; i++) { L[i] /= peak; R[i] /= peak; }
  return [L, R];
}

// ---------------------------------------------------------------- the sleep bed

/**
 * Ambient music for falling asleep: slow, soft sine pads that change chord every ~9 seconds,
 * a low drone, a breath of filtered "ocean" noise and the odd far-off bell, in a big reverb.
 * It grows darker (lower cutoff) as it goes. Written to use little memory: two buffers only.
 */
export function sleepBed(seconds: number, sr: number, seed: number): [Float32Array, Float32Array] {
  const rand = rng(seed * 7 + 3);
  const prog = PROGRESSIONS[Math.floor(rand() * PROGRESSIONS.length)].map((c) => c.map((m) => m - 12));
  const chordLen = 8 + rand() * 2; // seconds per chord
  const n = Math.ceil(seconds * sr);
  const L = new Float32Array(n), R = new Float32Array(n);
  const fade = 3.5; // attack and release of each chord, seconds
  const chords = Math.ceil(seconds / chordLen) + 1;

  for (let c = 0; c < chords; c++) {
    const chord = prog[c % prog.length];
    const t0 = c * chordLen;
    const i0 = Math.round(t0 * sr), i1 = Math.min(n, Math.round((t0 + chordLen + fade) * sr));
    if (i0 >= n) break;
    // pads: two slowly beating sines per note, one octave up from the voicing
    chord.slice(1).forEach((note, k) => {
      const f = mtof(note + 12);
      const beat = 0.15 + rand() * 0.25; // Hz between the pair
      const pan = k % 2 ? 0.35 : 0.65;
      const amp = 0.05 / (1 + k * 0.25);
      for (let i = i0; i < i1; i++) {
        const t = (i - i0) / sr;
        const env = Math.min(1, t / fade) * Math.min(1, Math.max(0, (chordLen + fade - t) / fade));
        const v = (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * (f + beat) * t) * 0.8) * env * env * amp;
        L[i] += v * (1 - pan) * 1.6;
        R[i] += v * pan * 1.6;
      }
    });
    // a far-off bell, now and then
    if (rand() < 0.55) {
      const note = chord[1 + Math.floor(rand() * (chord.length - 1))] + 36;
      const f = mtof(note);
      const at = Math.round((t0 + 1 + rand() * (chordLen - 2)) * sr);
      const pan = 0.2 + rand() * 0.6;
      const end = Math.min(n, at + Math.round(6 * sr));
      for (let i = at; i < end; i++) {
        const x = (i - at) / sr;
        const v = Math.sin(2 * Math.PI * f * x + 0.8 * Math.exp(-x * 2) * Math.sin(2 * Math.PI * f * 2.01 * x)) * Math.exp(-x * 0.9) * Math.min(1, x * 200) * 0.018;
        L[i] += v * (1 - pan); R[i] += v * pan;
      }
    }
  }

  // drone on the progression's first root, breathing slowly
  const droneF = mtof(prog[0][0]);
  // "ocean": brown-ish noise through a lowpass, swelling every ~11 seconds
  let brown = 0, oc = 0;
  const ocA = 1 - Math.exp((-2 * Math.PI * 350) / sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const d = Math.sin(2 * Math.PI * droneF * t) * (0.035 + 0.01 * Math.sin(2 * Math.PI * 0.03 * t));
    brown = brown * 0.995 + (rand() * 2 - 1) * 0.05;
    oc += ocA * (brown - oc);
    const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * (1 / 11) * t - Math.PI / 2);
    const w = oc * 0.25 * (0.3 + 0.7 * swell);
    L[i] += d + w; R[i] += d + w * 0.9;
  }

  // darken over time, then a big streaming reverb (in place)
  const lp = [0, 0, 0, 0];
  const mk = (ds: number[], off: number) => ds.map((d) => ({ buf: new Float32Array(Math.round(((d + off) * sr) / 44100 * 1.6)), i: 0, lp: 0 }));
  const sides = [0, 31].map((off) => ({ combs: mk([1557, 1617, 1491, 1422], off), aps: mk([225, 556], off / 4) }));
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const cut = 2400 - 1700 * p;
    const a = 1 - Math.exp((-2 * Math.PI * cut) / sr);
    lp[0] += a * (L[i] - lp[0]); lp[1] += a * (lp[0] - lp[1]);
    lp[2] += a * (R[i] - lp[2]); lp[3] += a * (lp[2] - lp[3]);
    const dry = [lp[1], lp[3]];
    for (let ch = 0; ch < 2; ch++) {
      const { combs, aps } = sides[ch];
      let s = 0;
      for (const c of combs) {
        const y = c.buf[c.i];
        c.lp = y * 0.6 + c.lp * 0.4;
        c.buf[c.i] = dry[ch] * 0.3 + c.lp * 0.88;
        c.i = (c.i + 1) % c.buf.length;
        s += y;
      }
      for (const ap of aps) {
        const y = ap.buf[ap.i];
        ap.buf[ap.i] = s + y * 0.5;
        ap.i = (ap.i + 1) % ap.buf.length;
        s = y - s * 0.5;
      }
      const out = dry[ch] * 0.75 + s * 0.45;
      if (ch === 0) L[i] = out; else R[i] = out;
    }
  }

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  if (peak > 0) for (let i = 0; i < n; i++) { L[i] /= peak; R[i] /= peak; }
  return [L, R];
}

// ---------------------------------------------------------------- the mix

/**
 * Put the voice over the bed. The music sits quietly under speech, lifts a little in the pauses,
 * plays up front for the intro, and swells then fades at the end.
 */
export function mix(voice: Float32Array, sr: number, opts: { music: boolean; seed: number; intro: number; outro: number; style?: 'news' | 'sleep' }): Pcm {
  const n = voice.length + Math.round(opts.outro * sr);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < voice.length; i++) { L[i] = voice[i]; R[i] = voice[i]; }
  if (!opts.music) return { sr, ch: [L, R] };

  const sleep = opts.style === 'sleep';
  const [mL, mR] = sleep ? sleepBed(n / sr, sr, opts.seed) : musicBed(n / sr, sr, opts.seed);
  // Speech envelope (10 ms frames) for ducking. The sleep bed is soft already, so it ducks less.
  const frame = Math.round(sr / 100);
  const [UNDER, GAP, OPEN] = sleep ? [0.15, 0.22, 0.3] : [0.075, 0.16, 0.32];
  const fadeOut = sleep ? Math.min(90, opts.outro * 0.7) : 4;
  let g = OPEN, quiet = 0;
  let speechEnd = 0;
  for (let i = voice.length - 1; i >= 0; i--) if (Math.abs(voice[i]) > 0.02) { speechEnd = i; break; }
  const attack = 1 - Math.exp(-1 / (0.04 * sr)), release = 1 - Math.exp(-1 / (0.9 * sr));
  for (let f0 = 0; f0 < n; f0 += frame) {
    const f1 = Math.min(n, f0 + frame);
    let e = 0;
    for (let i = f0; i < Math.min(f1, voice.length); i++) e = Math.max(e, Math.abs(voice[i]));
    // Only lift the music after a real pause (0.45 s), not between words.
    quiet = e > 0.03 ? 0 : quiet + frame / sr;
    const intro = f0 < opts.intro * sr * 0.85;
    const outro = f0 > speechEnd + 0.4 * sr;
    const target = intro || outro ? OPEN : quiet > 0.45 ? GAP : UNDER;
    for (let i = f0; i < f1; i++) {
      g += (target - g) * (target < g ? attack : release);
      const m = g * Math.min(1, i / ((sleep ? 6 : 1.5) * sr)) * Math.min(1, (n - i) / (fadeOut * sr));
      L[i] += mL[i] * m;
      R[i] += mR[i] * m;
    }
  }
  // Gentle safety limit.
  for (let i = 0; i < n; i++) {
    L[i] = Math.tanh(L[i] * 1.05) / Math.tanh(1.05);
    R[i] = Math.tanh(R[i] * 1.05) / Math.tanh(1.05);
  }
  return { sr, ch: [L, R] };
}
