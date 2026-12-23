import { useEffect, useRef, useState } from 'react';
import * as api from './api';

/** Passages to read: warm, varied sounds, and in the tone MA will use. */
const SCRIPTS = [
  "Good morning, MiniAnnapolis! I'm Anchor Anna, and this is your morning broadcast. The sky over the city is soft and pink, the coffee is hot, and the headlines are full of surprises. Let's find out what's happening in your world.",
  "Here's something I believe completely: every single day, my life gets bigger, brighter and more adventurous. I'm curious, I'm brave, and I'm exactly where I need to be. So take a deep breath, smile, and let's go.",
  "From thinking machines to the quiet mysteries of the brain, science never sleeps. Researchers in London and Nairobi shared fascinating new results this week, and honestly, I can't wait to tell you all about them.",
];

type Sample = { refText: string; recordedAt: string; durationSec: number } | null;

/** Encode mono float samples as a 16-bit WAV. */
function wavBlob(samples: Float32Array, sr: number) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new Blob([buf], { type: 'audio/wav' });
}

export function VoiceBooth({ installed, sample, onChange, onTest, testing }: { installed: boolean; sample: Sample; onChange: () => Promise<void>; onTest: () => void; testing: boolean }) {
  const [script, setScript] = useState(0);
  const [text, setText] = useState(SCRIPTS[0]);
  const [rec, setRec] = useState<{ started: number } | null>(null);
  const [level, setLevel] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [take, setTake] = useState<{ blob: Blob; url: string; secs: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [redo, setRedo] = useState(!sample);
  const box = useRef<{ ctx: AudioContext; stream: MediaStream; chunks: Float32Array[]; node: ScriptProcessorNode; timer: ReturnType<typeof setTimeout> } | null>(null);

  useEffect(() => setRedo(!sample), [sample]);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [rec]);
  useEffect(() => () => { stopAll(); }, []);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const stopAll = () => {
    const b = box.current;
    if (!b) return;
    clearTimeout(b.timer);
    b.node.disconnect();
    b.stream.getTracks().forEach((t) => t.stop());
    b.ctx.close().catch(() => undefined);
    box.current = null;
  };

  const start = async () => {
    setErr(null);
    setTake(null);
    try {
      // Turn off the browser's voice "improvements": the model wants your natural sound.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 } });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const node = ctx.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];
      node.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(d));
        let peak = 0;
        for (let i = 0; i < d.length; i += 8) peak = Math.max(peak, Math.abs(d[i]));
        setLevel(peak);
      };
      src.connect(node);
      node.connect(ctx.destination);
      const timer = setTimeout(() => stop(), 45_000);
      box.current = { ctx, stream, chunks, node, timer };
      setRec({ started: Date.now() });
    } catch {
      setErr('MiniAnnapolis needs microphone access to record your voice');
    }
  };

  const stop = () => {
    const b = box.current;
    setRec(null);
    setLevel(0);
    if (!b) return;
    const sr = b.ctx.sampleRate;
    const total = b.chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let at = 0;
    for (const c of b.chunks) { all.set(c, at); at += c.length; }
    stopAll();
    const blob = wavBlob(all, sr);
    setTake({ blob, url: URL.createObjectURL(blob), secs: total / sr });
  };

  const save = async () => {
    if (!take) return;
    setSaving(true);
    setErr(null);
    try {
      await api.saveVoiceSample(take.blob, text);
      setTake(null);
      await onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save your recording');
    }
    setSaving(false);
  };

  if (!installed) {
    return <p className="ct-muted"><small>The voice engine isn't installed on this Mac yet, so the news is read by a Mac voice for now.</small></p>;
  }

  if (sample && !redo) {
    return (
      <div className="vb">
        <div className="vb-have">
          <span className="vb-check">✓</span>
          <div>
            <strong>Your voice is ready</strong>
            <small>{sample.durationSec}s sample · recorded {new Date(sample.recordedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small>
          </div>
        </div>
        <audio controls preload="none" src={api.voiceSampleUrl()} className="news-audio" />
        <div className="ct-row">
          <button className="ct-btn" disabled={testing} onClick={onTest}>{testing ? 'Recording a test… (about 20s)' : '▶ Hear Anchor Anna in your voice'}</button>
          <button className="ct-chipbtn" onClick={() => setRedo(true)}>Re-record</button>
        </div>
      </div>
    );
  }

  const secs = rec ? (now - rec.started) / 1000 : 0;
  return (
    <div className="vb">
      <p className="vb-intro">Read one passage out loud, the way you'd present the news: warm, clear and not rushed. MA learns your voice from it, and nothing leaves your Mac.</p>
      <ul className="vb-tips">
        <li>Find a quiet room with soft furnishings (no echo, no music or TV).</li>
        <li>Sit about a hand's width from your Mac's microphone, or use earbuds with a mic.</li>
        <li>Aim for 10–20 seconds. A smile in your voice comes through!</li>
      </ul>
      <div className="news-seg-btns">
        {SCRIPTS.map((_, i) => (
          <button key={i} className={`ct-chipbtn ${script === i ? 'is-on' : ''}`} disabled={!!rec} onClick={() => { setScript(i); setText(SCRIPTS[i]); setTake(null); }}>Passage {i + 1}</button>
        ))}
      </div>
      <p className="vb-script">{SCRIPTS[script]}</p>

      {rec ? (
        <div className="vb-rec">
          <span className="hq-dot" aria-hidden /> Recording {secs.toFixed(0)}s
          <div className="vb-meter" aria-hidden><div style={{ width: `${Math.min(100, level * 140)}%`, background: level > 0.9 ? '#ff2d6f' : undefined }} /></div>
          <button className="ct-btn" onClick={stop}>■ Done</button>
        </div>
      ) : take ? (
        <div className="vb-take">
          <audio controls src={take.url} className="news-audio" />
          <label className="vb-fix">
            <small>If you changed any words while reading, fix them here so they match exactly:</small>
            <textarea className="ct-input th-area" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="ct-row">
            <button className="ct-btn" disabled={saving} onClick={save}>{saving ? 'Saving…' : '✓ Use this take'}</button>
            <button className="ct-chipbtn" onClick={start}>Try again</button>
          </div>
        </div>
      ) : (
        <div className="ct-row">
          <button className="ct-btn vb-start" onClick={start}>🎙️ Start recording</button>
          {sample && <button className="ct-link" onClick={() => setRedo(false)}>Keep my current voice</button>}
        </div>
      )}
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}
