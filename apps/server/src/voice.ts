/** Anna's own voice: the voice booth sample, and speaking text with it (Qwen3-TTS on her Mac). */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWav, toMono, trimSilence, writeWav } from './audio.ts';
import { DB_PATH } from './db.ts';
import { getDoc, setDoc } from './townhall.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PY = join(HERE, '..', 'voice', '.venv', 'bin', 'python');
const WORKER = join(HERE, '..', 'voice', 'tts.py');
export const CLONE_MODEL = 'mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16';
const PROFILE_DIR = join(dirname(DB_PATH), 'voice-profile');
export const SAMPLE = join(PROFILE_DIR, 'sample.wav');

export interface VoiceProfile { refText: string; recordedAt: string; durationSec: number }

export const cloneInstalled = () => process.platform === 'darwin' && existsSync(PY) && existsSync(WORKER);
export const getProfile = (): VoiceProfile | null => (existsSync(SAMPLE) ? getDoc<VoiceProfile | null>('voice_profile', null) : null);
export const cloneReady = () => cloneInstalled() && !!getProfile();

/** Save a recording from the voice booth: mono 24 kHz, trimmed and normalised. */
export function saveSample(wav: Uint8Array, refText: string): VoiceProfile {
  const text = refText.replace(/\s+/g, ' ').trim().slice(0, 1200);
  if (text.length < 20) throw new Error('Add the words you read, so the model knows what you said');
  mkdirSync(PROFILE_DIR, { recursive: true });
  const tmp = join(PROFILE_DIR, `.upload-${Date.now()}.wav`);
  writeFileSync(tmp, wav);
  try {
    let pcm;
    try { pcm = readWav(tmp); } catch { throw new Error('That recording couldn’t be read. Try recording again'); }
    let x = trimSilence(toMono(pcm, 24000), 24000);
    const secs = x.length / 24000;
    if (secs < 6) throw new Error('That was a bit short: read the whole passage (at least 6 seconds)');
    if (secs > 40) x = x.subarray(0, 40 * 24000);
    let peak = 0;
    for (const v of x) peak = Math.max(peak, Math.abs(v));
    if (peak < 0.02) throw new Error('That recording was almost silent. Check the microphone and try again');
    const out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = (x[i] / peak) * 0.9;
    writeWav(SAMPLE, { sr: 24000, ch: [out] });
    const profile = { refText: text, recordedAt: new Date().toISOString(), durationSec: Math.round((out.length / 24000) * 10) / 10 };
    setDoc('voice_profile', profile);
    return profile;
  } finally {
    try { unlinkSync(tmp); } catch { /* gone */ }
  }
}

export function deleteSample() {
  try { unlinkSync(SAMPLE); } catch { /* gone */ }
  setDoc('voice_profile', null);
}

/** Speak each chunk in Anna's voice into outDir/000.wav, 001.wav… */
export function cloneSpeak(chunks: string[], outDir: string, onProgress?: (done: number, of: number) => void): Promise<string[]> {
  const profile = getProfile();
  if (!cloneInstalled()) return Promise.reject(new Error('The voice engine isn’t installed on this Mac'));
  if (!profile) return Promise.reject(new Error('Record your voice in the voice booth first'));
  mkdirSync(outDir, { recursive: true });
  return new Promise((resolve, reject) => {
    // -I keeps Python from importing anything from the working directory.
    const p = spawn(PY, ['-I', WORKER], { env: { ...process.env, TOKENIZERS_PARALLELISM: 'false' } });
    let err = '', buf = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), 45 * 60_000);
    p.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        try {
          const m = JSON.parse(line) as { done?: number; of?: number };
          if (m.done && m.of) onProgress?.(m.done, m.of);
        } catch { /* not ours */ }
      }
    });
    p.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-4000); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) return resolve(chunks.map((_, i) => join(outDir, `${String(i).padStart(3, '0')}.wav`)));
      // Skip progress bars and harmless library notices, so the real error shows.
      const last = err.trim().split('\n')
        .filter((l) => l.trim() && !/it\/s\]|Fetching|Warning|\[transformers\]|Initialized|Loaded speech/.test(l))
        .slice(-2).join(' ');
      const how = signal ? `it was stopped (${signal})` : `exit ${code}`;
      console.warn(`[voice] engine ended: ${how}\n${err.slice(-2000)}`);
      reject(new Error(`Your voice engine stopped, ${how}${last ? `: ${last.slice(0, 200)}` : ''}`));
    });
    p.stdin.end(JSON.stringify({ model: CLONE_MODEL, ref_audio: SAMPLE, ref_text: profile.refText, chunks, out_dir: outDir }));
  });
}
