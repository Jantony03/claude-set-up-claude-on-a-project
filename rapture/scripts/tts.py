#!/usr/bin/env python3
"""Synthesise the KJV narration phrase by phrase and record exact timings.

Every phrase is rendered separately so its start/end time on the master
timeline is known to the millisecond. Those timings drive the on-screen
scripture reveal and several sound/visual events, which keeps text,
voice and picture locked together.

Output:
  build/narration.json   phrase timings (seconds on the 120 s timeline)
  build/narration.wav    mono 48 kHz narration stem, exactly 120 s long

Requires: kokoro-onnx, soundfile, scipy, and the Kokoro v1.0 model files
(kokoro-v1.0.onnx, voices-v1.0.bin) - see rapture/README.md.
"""
import json, os, sys
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, "build")
SR = 48000
VOICE = os.environ.get("RAPTURE_VOICE", "bm_george")
SPEED = float(os.environ.get("RAPTURE_SPEED", "0.82"))
MODEL_DIR = os.environ.get("KOKORO_DIR", os.path.join(ROOT, "models"))


def trim(x, thr=0.004):
    idx = np.where(np.abs(x) > thr)[0]
    if len(idx) == 0:
        return x
    a = max(0, idx[0] - int(0.015 * SR))
    b = min(len(x), idx[-1] + int(0.06 * SR))
    return x[a:b]


def gap_after(text):
    t = text.rstrip()
    if t.endswith((";", ":")):
        return 0.42
    if t.endswith("."):
        return 0.5
    return 0.26


def main():
    from kokoro_onnx import Kokoro
    tl = json.load(open(os.path.join(ROOT, "timeline.json")))
    dur = tl["duration"]
    k = Kokoro(os.path.join(MODEL_DIR, "kokoro-v1.0.onnx"),
               os.path.join(MODEL_DIR, "voices-v1.0.bin"))
    out = np.zeros(int(dur * SR), dtype=np.float32)
    result = []
    for line in tl["narration"]:
        t = float(line["start"])
        phrases = []
        for ph in line["phrases"]:
            samples, sr = k.create(ph["tts"], voice=VOICE, speed=SPEED, lang="en-gb")
            x = resample_poly(samples.astype(np.float64), SR, sr).astype(np.float32)
            x = trim(x)
            x = x / (np.max(np.abs(x)) + 1e-9) * 0.89
            # short fades so phrase joins never click
            f = int(0.01 * SR)
            x[:f] *= np.linspace(0, 1, f)
            x[-f:] *= np.linspace(1, 0, f)
            i0 = int(round(t * SR))
            i1 = min(len(out), i0 + len(x))
            out[i0:i1] += x[: i1 - i0]
            d = len(x) / SR
            phrases.append({"text": ph["text"], "start": round(t, 3), "end": round(t + d, 3)})
            t += d + gap_after(ph["text"])
        end = phrases[-1]["end"]
        result.append({"id": line["id"], "ref": line["ref"], "scene": line["scene"],
                       "final": bool(line.get("final")), "start": phrases[0]["start"],
                       "end": end, "phrases": phrases})
        print(f'{line["id"]:4s} {phrases[0]["start"]:7.2f} -> {end:7.2f}  {line["ref"]}')
    # sanity: no line may run into the next one or past its scene
    scenes = {s["id"]: s for s in tl["scenes"]}
    for a, b in zip(result, result[1:]):
        if a["end"] > b["start"] - 0.3:
            sys.exit(f"narration overlap: {a['id']} ends {a['end']} / {b['id']} starts {b['start']}")
    for r in result:
        if not r["final"] and r["end"] > scenes[r["scene"]]["end"] - 0.4:
            sys.exit(f"narration {r['id']} overruns scene {r['scene']}")
    if result[-1]["end"] > dur - 3:
        sys.exit("final declaration ends too late")
    os.makedirs(BUILD, exist_ok=True)
    json.dump({"voice": VOICE, "speed": SPEED, "lines": result},
              open(os.path.join(BUILD, "narration.json"), "w"), indent=2)
    sf.write(os.path.join(BUILD, "narration.wav"), out, SR, subtype="PCM_24")
    print("narration written:", len(out) / SR, "s")


if __name__ == "__main__":
    main()
