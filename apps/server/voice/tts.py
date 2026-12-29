"""MiniAnnapolis voice worker: speaks text in Anna's cloned voice, on her Mac.

Reads one JSON job on stdin:
  {"model": "...", "ref_audio": "/path/ref.wav", "ref_text": "...", "chunks": ["...", ...], "out_dir": "/path"}
Writes out_dir/000.wav, 001.wav, ... (16-bit mono) and prints one JSON line per chunk as it finishes:
  {"done": i, "of": n, "sample_rate": sr}
"""
import json
import os
import sys

import numpy as np


def main():
    job = json.load(sys.stdin)
    import mlx.core as mx
    from mlx_audio.tts.utils import load_model

    # MLX keeps freed GPU buffers for reuse, and over a long broadcast that grew past 25 GB,
    # big enough for macOS to kill the worker. Cap the cache and empty it after each chunk.
    mx.set_cache_limit(1 << 30)

    model = load_model(job["model"])
    os.makedirs(job["out_dir"], exist_ok=True)
    chunks = job["chunks"]
    for i, text in enumerate(chunks):
        parts = []
        sr = 24000
        for r in model.generate(text=text, ref_audio=job["ref_audio"], ref_text=job["ref_text"]):
            parts.append(np.array(r.audio, dtype=np.float32).reshape(-1))
            sr = int(getattr(r, "sample_rate", None) or getattr(model, "sample_rate", 24000))
        audio = np.concatenate(parts) if parts else np.zeros(1, dtype=np.float32)
        pcm = (np.clip(audio, -1.0, 1.0) * 32767).astype("<i2")
        write_wav(os.path.join(job["out_dir"], f"{i:03d}.wav"), pcm, sr)
        del parts, audio
        mx.clear_cache()
        print(json.dumps({"done": i + 1, "of": len(chunks), "sample_rate": sr}), flush=True)


def write_wav(path, pcm, sr):
    import struct

    data = pcm.tobytes()
    with open(path, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 36 + len(data)) + b"WAVE")
        f.write(b"fmt " + struct.pack("<IHHIIHH", 16, 1, 1, sr, sr * 2, 2, 16))
        f.write(b"data" + struct.pack("<I", len(data)) + data)


if __name__ == "__main__":
    main()
