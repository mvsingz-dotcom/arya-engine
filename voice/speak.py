"""The voice engine. Reads one JSON job per line, writes a WAV and answers with one JSON line (word times included).

  {"id": 1, "engine": "kokoro", "voice": "af_bella", "speed": 1.2, "lang": "en-us", "sentences": ["..."], "out": "voice.wav"}

Runs on the normal processor everywhere. Never goes online: the model files are pinned by SHA-256 (voice/models.json).
Preset voices only. There is no cloning here, and no door to add one.
"""
import hashlib
import json
import os
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
MODELS = Path(os.environ.get("VOICE_MODELS", HERE / "models"))
GAP = 0.18
ALLOWED = {"af_heart", "af_bella", "af_nicole", "am_adam", "am_michael", "am_fenrir", "am_puck", "bf_emma", "bm_george", "ff_siwis"}


def load():
    import onnxruntime
    from kokoro_onnx import Kokoro

    for name, want in json.loads((HERE / "models.json").read_text("utf8"))["sha256"].items():
        with open(MODELS / name, "rb") as f:
            got = hashlib.file_digest(f, "sha256").hexdigest()
        if got != want:
            raise SystemExit(f"{name} is not the file we checked. Stopping.")
    o = onnxruntime.SessionOptions()
    o.intra_op_num_threads = int(os.environ.get("VOICE_THREADS", "0"))  # 0 = every core
    s = onnxruntime.InferenceSession(str(MODELS / "kokoro-v1.0.onnx"), o, providers=["CPUExecutionProvider"])
    return Kokoro.from_session(s, str(MODELS / "voices-v1.0.bin"))


def words_of(sentence, timings, offset):
    """Phoneme times grouped at spaces. If the engine merged or split a word, spread the sentence evenly by letters."""
    spoken = [w for w in sentence.split() if any(c.isalnum() for c in w)]
    groups, cur = [], []
    for t in timings:
        if t.phoneme.isspace():
            if cur:
                groups.append(cur)
            cur = []
        elif t.phoneme not in ".,!?;:—…\"()“”":
            cur.append(t)
    if cur:
        groups.append(cur)
    if len(groups) == len(spoken):
        return [[w, round(offset + g[0].start, 3), round(offset + g[-1].end, 3)] for w, g in zip(spoken, groups)]
    if not timings or not spoken:
        return []
    a, b = timings[0].start, timings[-1].end
    total, at, out = sum(len(w) for w in spoken), a, []
    for w in spoken:
        end = at + (b - a) * len(w) / total
        out.append([w, round(offset + at, 3), round(offset + end, 3)])
        at = end
    return out


def speak(k, job):
    if job["voice"] not in ALLOWED:
        raise ValueError("this voice is not on the allowed list")
    if not 0.7 <= job["speed"] <= 1.6:
        raise ValueError("speed out of range")
    audio, words, bounds, t = [], [], [], 0.0
    for s in job["sentences"]:
        if not any(c.isalnum() for c in s):
            continue
        a, rate, timing = k.create_timed(s, voice=job["voice"], speed=job["speed"], lang=job["lang"], trim=False, sentence_pause=0, clause_pause=0)
        words += words_of(s, timing, t)
        audio += [a, np.zeros(int(GAP * rate), dtype="float32")]
        t += len(a) / rate + GAP
        bounds.append(round(t, 3))
    if not audio:
        raise ValueError("nothing to say")
    sf.write(job["out"], np.concatenate(audio), 24000)
    return {"seconds": round(t, 3), "words": words, "bounds": bounds}


def main():
    k = load()
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        if not line.strip():
            continue
        job = json.loads(line)
        started = time.time()
        try:
            r = speak(k, job)
            print(json.dumps({"id": job["id"], **r, "took": round(time.time() - started, 1)}), flush=True)
        except Exception as e:  # say it and keep going: one bad story must not stop the night
            print(json.dumps({"id": job["id"], "error": f"{type(e).__name__}: {e}"}), flush=True)


if __name__ == "__main__":
    main()
