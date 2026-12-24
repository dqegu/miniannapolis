import { execFile } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { NewsEngine } from '@ma/shared';
import { assembleVoice, mix, readWav, toMono, trimSilence, writeWav, type VoicePiece } from './audio.ts';
import { cloneSpeak } from './voice.ts';

const run = promisify(execFile);

/** Speakable text: strip anything `say` would treat as a command, links and markdown. */
export const clean = (t: string) => t.replace(/\[\[|\]\]/g, ' ').replace(/https?:\/\/\S+/g, '').replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();

/** Split long text at sentence ends into pieces the voice model handles well. */
export function sentences(text: string, max = 320): string[] {
  const parts = text.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const p of parts) {
    if (cur && (cur + p).length > max) { out.push(cur.trim()); cur = ''; }
    cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export interface Line { text: string; gapAfter: number }

export interface RenderOptions {
  lines: Line[];
  engine: NewsEngine;
  /** Resolved macOS voice name and words per minute (for engine 'mac'). */
  macVoice: string;
  rate: number;
  music: boolean;
  /** 'news': upbeat bed, voice up front. 'sleep': ambient bed, slow fade, voice grows softer. */
  style: 'news' | 'sleep';
  seed: number;
  dir: string;
  file: string;
  onProgress: (done: number, of: number) => void;
  onMixing?: () => void;
}

/** Record the lines, mix them over music and write an m4a into `dir`; returns its length in seconds. */
export async function renderSpeech(o: RenderOptions): Promise<number> {
  const sleep = o.style === 'sleep';
  // Sleep audio is long and soft: 24 kHz (the cloned voice's own rate) keeps it light on memory.
  const sr = sleep ? 24000 : 44100;
  mkdirSync(o.dir, { recursive: true });
  const work = join(o.dir, `.work-${process.pid}-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  try {
    let files: string[];
    if (o.engine === 'anna') {
      files = await cloneSpeak(o.lines.map((l) => l.text), work, o.onProgress);
    } else {
      files = [];
      for (let i = 0; i < o.lines.length; i++) {
        const f = join(work, `${String(i).padStart(3, '0')}.wav`);
        writeFileSync(`${f}.txt`, o.lines[i].text);
        await run('/usr/bin/say', ['-v', o.macVoice, '-r', String(o.rate), '--file-format=WAVE', '--data-format=LEI16@24000', '-f', `${f}.txt`, '-o', f], { timeout: 5 * 60_000 });
        files.push(f);
        o.onProgress(i + 1, o.lines.length);
      }
    }
    const pieces: VoicePiece[] = files.map((f, i) => ({ audio: trimSilence(toMono(readWav(f), sr), sr), gapAfter: o.lines[i].gapAfter }));
    o.onMixing?.();
    const intro = !o.music ? 0.3 : sleep ? 12 : 4.5;
    const voice = assembleVoice(pieces, sr, intro);
    if (sleep) softenVoice(voice, sr, intro);
    const outro = !o.music ? 0.5 : sleep ? 150 : 7;
    const out = mix(voice, sr, { music: o.music, seed: o.seed, intro, outro, style: o.style });
    writeWav(join(work, 'mix.wav'), out);
    await run('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', '-b', o.music ? (sleep ? '96000' : '128000') : '64000', join(work, 'mix.wav'), join(o.dir, o.file)], { timeout: 10 * 60_000 });
    return out.ch[0].length / sr;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Sleep audio: the voice starts gently and grows softer through the second half, as if drifting away. */
function softenVoice(voice: Float32Array, sr: number, intro: number) {
  const start = Math.round(intro * sr);
  const len = voice.length - start;
  for (let i = start; i < voice.length; i++) {
    const p = (i - start) / len;
    voice[i] *= 0.85 * (p < 0.4 ? 1 : 1 - 0.5 * ((p - 0.4) / 0.6));
  }
}
