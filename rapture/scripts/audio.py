#!/usr/bin/env python3
"""Score, sound design and final mix for The Rapture (exactly 120.000 s).

Everything is synthesised from code: no sample libraries. All event times
come from build/cues.json (exported by the composition itself) and
build/narration.json, so every hit lands on the visual event it belongs to.

Output:
  build/audio/music.wav, sfx.wav, narration_fx.wav   (stems)
  build/audio/mix.wav                                 (48 kHz / 24-bit stereo)
"""
import json, os
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, "build")
OUT = os.path.join(BUILD, "audio")
SR = 48000
DUR = 120.0
N = int(SR * DUR)
rs = np.random.default_rng(1234)
t_all = np.arange(N) / SR


def ss(a, b, x):
    y = np.clip((x - a) / (b - a), 0, 1)
    return y * y * (3 - 2 * y)


def env_keys(keys, t):
    """piecewise-smooth envelope from [(time, value), ...]"""
    k = np.array(keys, dtype=float)
    out = np.full_like(t, k[0, 1])
    for (t0, v0), (t1, v1) in zip(k[:-1], k[1:]):
        m = (t >= t0) & (t <= t1)
        out[m] = v0 + (v1 - v0) * ss(t0, t1, t[m])
    out[t > k[-1, 0]] = k[-1, 1]
    return out


def place(buf, x, t0, gain=1.0):
    i0 = int(round(t0 * SR))
    if i0 >= len(buf):
        return
    if i0 < 0:
        x = x[-i0:]; i0 = 0
    n = min(len(x), len(buf) - i0)
    buf[i0:i0 + n] += gain * x[:n]


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype="band", fs=SR, output="sos"), x, axis=0)


def lp(x, f, order=2):
    return sosfilt(butter(order, f, btype="low", fs=SR, output="sos"), x, axis=0)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, btype="high", fs=SR, output="sos"), x, axis=0)


def stereo(x, width=0.0, pan=0.0):
    """mono -> stereo with optional Haas width and constant-power pan"""
    d = int(0.011 * SR * width)
    l = x.copy(); r = x.copy()
    if d > 0:
        r = np.concatenate([np.zeros(d), x[:-d]]) * 0.92 + x * 0.08
    a = (pan + 1) * np.pi / 4
    return np.stack([l * np.cos(a) * 1.414, r * np.sin(a) * 1.414], axis=1)


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def note_names(s):
    names = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
    out = []
    for tok in s.split():
        n = names[tok[0]]; i = 1
        if tok[i] in "#b":
            n += 1 if tok[i] == "#" else -1; i += 1
        out.append(12 * (int(tok[i:]) + 1) + n)
    return out


# ------------------------------------------------------------ instruments
def pad_voice(f, dur, bright=0.5, detune=0.004, voices=4, att=2.0, rel=2.5, seed=0):
    """warm string/synth pad: additive band-limited saw, detuned unison"""
    n = int(dur * SR); t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    out = np.zeros(n)
    nh = max(1, min(14, int(9000 / f)))
    for v in range(voices):
        fv = f * (1 + detune * (v - (voices - 1) / 2)) * (1 + 0.0015 * np.sin(2 * np.pi * (0.13 + 0.07 * v) * t + r.uniform(0, 6)))
        ph = 2 * np.pi * np.cumsum(fv) / SR + r.uniform(0, 6.28)
        for h in range(1, nh + 1):
            amp = (1.0 / h) * np.exp(-(h - 1) * (1.2 - bright) * 0.55)
            out += amp * np.sin(h * ph)
    e = ss(0, att, t) * (1 - ss(dur - rel, dur, t))
    return out * e / voices


def choir_voice(f, dur, vowel="ah", att=1.5, rel=2.5, seed=0, voices=5):
    """formant-filtered harmonic series: an 'ah' / 'oh' choral tone"""
    forms = {"ah": [(800, 80, 1.0), (1150, 90, 0.5), (2900, 120, 0.25), (3900, 130, 0.12)],
             "oh": [(450, 70, 1.0), (800, 80, 0.45), (2830, 100, 0.12), (3800, 120, 0.06)]}[vowel]
    n = int(dur * SR); t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    out = np.zeros(n)
    for v in range(voices):
        vib = 1 + 0.0055 * np.sin(2 * np.pi * r.uniform(4.6, 5.6) * t + r.uniform(0, 6)) * ss(0, 1.2, t)
        fv = f * (1 + r.uniform(-0.006, 0.006)) * vib
        ph = 2 * np.pi * np.cumsum(fv) / SR + r.uniform(0, 6.28)
        nh = int(5200 / f)
        for h in range(1, nh + 1):
            fh = h * f
            g = sum(a * np.exp(-((fh - F) / (B * 1.6)) ** 2) for F, B, a in forms) + 0.02 / h
            out += g * np.sin(h * ph)
    e = ss(0, att, t) * (1 - ss(dur - rel, dur, t))
    # breath
    br = bp(r.standard_normal(n), 900, 4000) * 0.02
    return (out + br) * e / voices


def brass(f0, dur, glide=0.25, bright=1.0, seed=0, shofar=False):
    """trumpet of God: brassy horn with lip-glide onset, growing brightness"""
    n = int(dur * SR); t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    if shofar:
        f = f0 * (0.75 + 0.25 * ss(0, glide, t)) * (1 + 0.5 * ss(dur * 0.45, dur * 0.55, t))
    else:
        f = f0 * (0.84 + 0.16 * ss(0, glide, t))
    f = f * (1 + 0.006 * np.sin(2 * np.pi * 5.2 * t) * ss(0.4, 1.0, t))
    ph = 2 * np.pi * np.cumsum(f) / SR
    a = ss(0, 0.08, t) * (1 - ss(dur - 0.5, dur, t))
    brt = (0.35 + 0.65 * ss(0, 0.6, t)) * bright
    out = np.zeros(n)
    for h in range(1, int(8000 / f0)):
        g = (1.0 / h ** (1.6 - brt * 0.9)) * np.exp(-((h * f0 - 1300) / 2600) ** 2 * 0.5)
        out += g * np.sin(h * ph + r.uniform(0, 0.3))
    out = np.tanh(out * 1.4)
    return out * a


def bell(f, dur=4.0, seed=0):
    n = int(dur * SR); t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    out = np.zeros(n)
    for ratio, amp, dec in [(1, 1, 1.8), (2.756, 0.45, 1.1), (5.404, 0.25, 0.6), (8.933, 0.12, 0.35), (0.5, 0.2, 2.5)]:
        out += amp * np.sin(2 * np.pi * f * ratio * (1 + r.uniform(-1e-3, 1e-3)) * t) * np.exp(-t / dec)
    return out * ss(0, 0.004, t)


def boom(dur=4.0, f0=55, f1=32, seed=0):
    n = int(dur * SR); t = np.arange(n) / SR
    f = f1 + (f0 - f1) * np.exp(-t / 0.35)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / (dur * 0.35))
    r = np.random.default_rng(seed)
    thump = lp(r.standard_normal(n), 180) * np.exp(-t / 0.18) * 0.8
    return (body + thump) * ss(0, 0.006, t)


def noise_riser(dur, lo=300, hi=6000, seed=0, rev=False):
    n = int(dur * SR); t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    x = r.standard_normal(n)
    out = np.zeros(n)
    bands = np.geomspace(lo, hi, 9)
    prog = ss(0, dur, t) if not rev else 1 - ss(0, dur, t)
    for i in range(len(bands) - 1):
        b = bp(x, bands[i], bands[i + 1])
        centre = i / (len(bands) - 2)
        out += b * np.exp(-((prog - centre) / 0.22) ** 2)
    e = prog ** 2 if not rev else (1 - ss(0, dur, t)) ** 1.5 * ss(0, 0.05, t)
    return out * e


def shimmer(dur, f=1760, seed=0, density=26):
    """cluster of tiny glassy grains"""
    n = int(dur * SR)
    r = np.random.default_rng(seed)
    out = np.zeros((n, 2))
    for _ in range(int(density * dur)):
        t0 = r.uniform(0, dur - 0.3)
        g = bell(f * r.choice([1, 1.25, 1.5, 2, 2.5, 3]), 0.9, seed=r.integers(1e6)) * r.uniform(0.2, 1)
        g = stereo(g, 0.3, r.uniform(-0.8, 0.8))
        i0 = int(t0 * SR); m = min(len(g), n - i0)
        out[i0:i0 + m] += g[:m]
    return out * 0.15


def reverb_ir(sec=3.6, seed=0, damp=4500, pre=0.02):
    n = int(sec * SR); t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    ir = np.stack([r.standard_normal(n), r.standard_normal(n)], 1)
    ir *= np.exp(-t / (sec / 6.9))[:, None]
    ir = lp(ir, damp)
    ir[: int(pre * SR)] = 0
    return ir / np.sqrt(np.sum(ir ** 2) / 2)


def convolve(x, ir):
    y = np.stack([fftconvolve(x[:, 0], ir[:, 0])[: len(x)], fftconvolve(x[:, 1], ir[:, 1])[: len(x)]], 1)
    return y


# ------------------------------------------------------------------ build
def main():
    cues = json.load(open(os.path.join(BUILD, "cues.json")))
    nar = json.load(open(os.path.join(BUILD, "narration.json")))
    E = cues["events"]
    os.makedirs(OUT, exist_ok=True)
    music = np.zeros((N, 2)); sfx = np.zeros((N, 2)); amb = np.zeros((N, 2))

    # ---------------- score: chord plan (start, dur, notes, kind, gain)
    plan = [
        (0.0, 16.5, "D2 A2 D3 F3 E4", "pad", 0.55, 0.25),     # anticipation, D minor add9
        (8.5, 8.5, "A4 D5", "pad", 0.18, 0.5),
        (15.0, 9.0, "Bb1 F2 Bb2 D3 F3 C4", "pad", 0.7, 0.45),   # heaven opens
        (17.0, 8.0, "D4 F4 Bb4", "choir_oh", 0.35, 0),
        (23.2, 7.5, "G1 D2 G2 Bb2 D3 G3 Bb3 D4", "pad", 0.85, 0.7),  # the shout
        (23.4, 6.8, "G3 Bb3 D4 G4", "choir_ah", 0.55, 0),
        (30.0, 15.5, "D1 D2 A2 D3", "pad", 0.75, 0.35),       # trumpet: pedal
        (33.0, 12.0, "A3 D4 E4", "choir_oh", 0.25, 0),
        (44.5, 8.5, "F2 C3 F3 A3 C4", "pad", 0.6, 0.4),       # resurrection
        (46.0, 8.0, "F3 A3 C4 F4", "choir_ah", 0.45, 0),
        (52.5, 8.5, "Bb1 F2 Bb2 D3 F3 Bb3", "pad", 0.65, 0.45),
        (53.0, 8.0, "Bb3 D4 F4", "choir_ah", 0.45, 0),
        (60.5, 7.5, "G1 D2 G2 Bb2 D3 A3", "pad", 0.7, 0.5),  # caught up
        (61.0, 7.0, "G3 Bb3 D4 A4", "choir_ah", 0.45, 0),
        (67.5, 7.5, "A1 E2 A2 C#3 E3 A3", "pad", 0.8, 0.6),
        (68.0, 7.0, "A3 C#4 E4 A4", "choir_ah", 0.55, 0),
        (74.6, 15.6, "D1 D2 A2 D3 F#3 A3 E4", "pad", 0.85, 0.65),  # meet the Lord
        (75.0, 15.0, "D4 F#4 A4 D5", "choir_ah", 0.6, 0),
        (90.2, 7.6, "A1 A2 E3", "pad", 0.35, 0.15),           # frozen instant
        (90.4, 7.4, "E5 A5", "pad", 0.12, 0.7),
        (97.7, 7.6, "D1 D2 A2 D3 F#3 A3 D4", "pad", 0.85, 0.7),  # changed
        (98.0, 7.4, "A3 D4 F#4 A4 D5", "choir_ah", 0.6, 0),
        (105.0, 15.0, "D1 D2 A2 D3 F#3 A3 E4", "pad", 0.7, 0.55),  # forever
        (106.0, 14.0, "D4 F#4 A4 D5", "choir_oh", 0.45, 0),
        (109.4, 10.6, "G3 B3 D4 G4", "choir_ah", 0.0, 0),   # placeholder (overwritten below)
    ]
    plan[-1] = (109.4, 10.6, "F#4 A4 D5 F#5", "choir_ah", 0.32, 0)
    for k, (t0, d, notes, kind, g, bright) in enumerate(plan):
        if g <= 0:
            continue
        for j, m in enumerate(note_names(notes)):
            f = midi(m)
            end_rel = 3.0 if t0 + d >= 119 else 2.4
            if kind == "pad":
                x = pad_voice(f, d, bright=bright, att=min(2.5, d / 3), rel=end_rel, seed=k * 31 + j)
                lvl = g * (0.55 if m < 40 else 0.35)
            else:
                x = choir_voice(f, d, vowel=kind.split("_")[1], att=min(2.0, d / 3), rel=end_rel, seed=k * 17 + j)
                lvl = g * 0.5
            music[: 0] = 0
            place(music, stereo(x, 0.6, ((j % 5) - 2) * 0.22), t0, lvl * 0.16)
    # sub pedal and pulse building to the trumpet
    sub = np.sin(2 * np.pi * midi(26) * t_all) * env_keys([(0, 0), (3, 0.25), (14, 0.35), (15.5, 0.6), (29.5, 0.85), (30.2, 0.4), (45, 0.3), (56, 0.4), (60, 0.2), (88, 0.55), (90, 0), (97.6, 0), (98, 0.5), (120, 0.35)], t_all)
    music += stereo(sub * 0.12)
    # heartbeat inside the frozen instant
    for i, tb in enumerate(np.cumsum([91.0, 1.05, 1.1, 1.2, 1.3, 1.45])):
        if tb < E["twinkle"] - 0.1 or i < 3:
            for off, g in [(0, 1.0), (0.24, 0.6)]:
                place(sfx, stereo(boom(1.2, 70, 40, seed=i)), tb + off, 0.22 * g)
    # final fade (only the last 1.2 s, the declaration stays on screen)
    fade_tail = 1 - ss(118.6, 120.0, t_all)

    # ---------------- ambience: the world continues
    city = rs.standard_normal(N)
    city = lp(city, 700) * 0.5 + bp(rs.standard_normal(N), 90, 160) * 0.6
    traffic = bp(rs.standard_normal(N), 250, 1800) * (0.5 + 0.5 * np.sin(2 * np.pi * 0.07 * t_all) ** 2)
    city_env = env_keys([(0, 0), (2.5, 0.8), (14, 0.8), (17, 0.45), (29.8, 0.45), (30.1, 0.15), (33, 0.0)], t_all)
    amb += stereo((city + traffic * 0.35) * city_env * 0.11, 0.8)
    for th, pan in [(4.2, -0.6), (7.9, 0.5), (12.6, 0.2)]:   # distant horns/sirens
        n = int(1.4 * SR); tt = np.arange(n) / SR
        hn = np.sin(2 * np.pi * 330 * tt) + 0.5 * np.sin(2 * np.pi * 415 * tt)
        place(amb, stereo(lp(hn, 1200) * ss(0, 0.1, tt) * (1 - ss(0.9, 1.4, tt)), 0.2, pan), th, 0.006)
    # aircraft hum crossing (scene 1)
    ac = lp(rs.standard_normal(N), 400) * env_keys([(0, 0), (2, 0.4), (10, 0.5), (14, 0)], t_all)
    amb += stereo(ac * 0.06, 0.5, 0.0)
    # wind: heaven opens, ascent, above the clouds
    wind = rs.standard_normal(N)
    wl = bp(wind, 200, 900) * (0.7 + 0.3 * np.sin(2 * np.pi * 0.11 * t_all))
    wh = bp(wind, 1500, 6000) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.17 * t_all + 1))
    wenv = env_keys([(14, 0), (17, 0.6), (29, 0.8), (31, 0.5), (44, 0.4), (58, 0.6), (62, 1.0), (72.5, 1.4), (74.5, 0.5), (89.8, 0.6), (90.1, 0.0), (102, 0.0), (104, 0.4), (110, 0.25), (120, 0.2)], t_all)
    amb += stereo((wl * 0.8 + wh * 0.25) * wenv * 0.07, 1.0)

    # ---------------- sound effects (aligned to picture events)
    place(sfx, stereo(bell(midi(81), 5, 1)), E["starPulse"], 0.05)
    place(sfx, stereo(bell(midi(88), 5, 2), 0.4, 0.2), E["vortexStart"] + 1.0, 0.035)
    place(sfx, stereo(noise_riser(3.0, 200, 4000, 3), 1.0), E["vortexStart"], 0.08)
    place(sfx, stereo(boom(7, 45, 26, 4)), E["heavenRumble"], 0.5)                 # heaven tears open
    place(sfx, stereo(lp(noise_riser(6.0, 60, 900, 5), 1200), 1.0), E["heavenRumble"] - 0.5, 0.35)
    place(sfx, stereo(noise_riser(2.5, 400, 9000, 6, rev=True), 1.0), E["heavenTear"], 0.12)
    # the shout: brass + choir stab + boom
    place(sfx, stereo(boom(5, 60, 30, 7)), E["shout"], 0.55)
    for j, m in enumerate(note_names("G2 D3 G3 Bb3 D4")):
        place(sfx, stereo(brass(midi(m), 2.6, 0.12, 0.9, seed=j), 0.5, (j - 2) * 0.25), E["shout"], 0.035)
    # collapse into a point: reverse swell
    place(sfx, stereo(noise_riser(E["trumpet1"] - E["collapse"], 300, 8000, 8), 1.0), E["collapse"], 0.16)
    # the trump of God: three soundings (+ booms for each ring)
    trumpets = [(E["trumpet1"], 2.9, 1.0, "D4"), (E["trumpet2"], 2.4, 0.85, "A4"), (E["trumpet3"], 3.1, 1.0, "D5")]
    for i, (tt0, d, g, nm) in enumerate(trumpets):
        f = midi(note_names(nm)[0])
        horn = brass(f, d, 0.22, 1.0, seed=10 + i, shofar=True) + 0.5 * brass(f / 2, d, 0.25, 0.8, seed=20 + i, shofar=True)
        place(sfx, stereo(horn, 0.7), tt0, 0.16 * g)
        place(sfx, stereo(boom(6, 50, 28, 30 + i)), tt0, 0.55 * g)
        place(sfx, stereo(noise_riser(3.5, 3000, 9000, 40 + i, rev=True), 1.0), tt0, 0.05 * g)
    # ground sweep: a running hiss of light
    place(sfx, stereo(noise_riser(3.4, 1000, 9000, 50, rev=True), 1.0, -0.3), E["groundSweep"], 0.09)
    # each grave: an ignition tick and a rising shimmer
    for i, tg in enumerate(cues["graveIgnites"]):
        pan = -0.7 + 1.4 * i / max(1, len(cues["graveIgnites"]) - 1)
        place(sfx, stereo(bell(midi(84 + (i % 4) * 2), 1.5, 60 + i), 0.2, pan), tg, 0.025)
    for i, tr in enumerate(cues["graveRises"]):
        pan = -0.6 + 1.2 * ((i * 7) % 23) / 22
        place(sfx, stereo(bell(midi(76 + [0, 3, 7, 10, 12][i % 5]), 3.5, 90 + i), 0.5, pan), tr + 0.8, 0.03)
    place(sfx, shimmer(12, 1760, 70, 18), E["riseStart"], 0.9)
    # the living rise
    place(sfx, shimmer(4.5, 2349, 71, 20), E["livingRise"], 0.8)
    place(sfx, stereo(noise_riser(4.0, 150, 5000, 72), 1.0), 57.0, 0.12)
    # cloud break
    place(sfx, stereo(noise_riser(E["cloudBreak"] - 70.0 + 0.4, 200, 8000, 80), 1.0), 70.0, 0.22)
    place(sfx, stereo(boom(5, 70, 35, 81)), 74.0, 0.25)
    place(sfx, stereo(noise_riser(3.0, 500, 9000, 82, rev=True), 1.0), 74.0, 0.12)
    # glint floods the frame
    place(sfx, stereo(noise_riser(89.85 - E["glintFlood"], 400, 11000, 90), 1.0), E["glintFlood"], 0.2)
    place(sfx, shimmer(2.2, 3136, 91, 30), 87.8, 1.0)
    # time freezes: hard cut to near-silence, sub drop, airy suspension
    place(sfx, stereo(boom(4, 90, 30, 92)), 90.0, 0.35)
    tf = np.arange(int(7.4 * SR)) / SR
    hold = bp(rs.standard_normal(len(tf)), 2500, 7000) * ss(0, 2, tf) * (1 - ss(6.5, 7.4, tf))
    place(sfx, stereo(hold, 1.0), 90.2, 0.02)
    # in the twinkling of an eye
    place(sfx, stereo(bell(midi(96), 4, 93), 0.6), E["twinkle"], 0.12)
    place(sfx, stereo(bell(midi(103), 3, 94), 0.6, 0.2), E["twinkle"] + 0.02, 0.07)
    place(sfx, shimmer(1.6, 4186, 95, 40), E["twinkle"], 0.9)
    # at the last trump
    f = midi(74)
    lt = brass(f, 1.7, 0.15, 1.0, seed=96, shofar=True) + 0.5 * brass(f * 1.5, 1.7, 0.15, 0.9, seed=97, shofar=True)
    place(sfx, stereo(lt, 0.7), E["lastTrump"] - 0.05, 0.14)
    place(sfx, stereo(boom(5, 55, 28, 98)), E["lastTrump"], 0.45)
    # the change: a rising wave of light
    place(sfx, stereo(noise_riser(1.8, 300, 10000, 99), 1.0), E["change"], 0.12)
    place(sfx, shimmer(4.5, 1760, 100, 50), E["change"], 1.1)
    for i, m in enumerate(note_names("D5 F#5 A5 D6 F#6 A6 D7")):
        place(sfx, stereo(bell(midi(m), 3, 110 + i), 0.4, -0.6 + i * 0.2), E["change"] + i * 0.2, 0.04)
    place(sfx, stereo(boom(6, 60, 30, 120)), E["glorified"], 0.35)
    # particles stream into the dawn
    place(sfx, stereo(noise_riser(3.5, 800, 10000, 130, rev=True), 1.0), E["particlesStream"], 0.12)
    place(sfx, shimmer(3.6, 2637, 131, 34), E["particlesStream"], 0.9)
    # final declaration: a single bell and a low bloom
    place(sfx, stereo(bell(midi(62), 8, 140), 0.6), E["finalTitle"] - 0.05, 0.08)
    place(sfx, stereo(bell(midi(74), 8, 141), 0.6), E["finalTitle"] + 0.02, 0.05)
    place(sfx, stereo(boom(8, 45, 28, 142)), E["finalTitle"] - 0.05, 0.25)

    # ---------------- narration chain
    voice, vsr = sf.read(os.path.join(BUILD, "narration.wav"))
    assert vsr == SR and len(voice) == N
    v = hp(voice, 70)
    v = v + 0.35 * lp(v, 250)                          # warmth
    vst = stereo(v)
    v_ir = reverb_ir(2.2, 7, 6000, 0.015)
    vwet = convolve(vst, v_ir)
    narr = vst * 0.92 + vwet * 0.14

    # ducking key from narration level
    lvl = np.abs(voice)
    k = int(0.25 * SR)
    lvl = np.convolve(lvl, np.ones(k) / k, mode="same")
    duck = 1 - 0.55 * np.clip(lvl / 0.05, 0, 1)
    duck = np.convolve(duck, np.ones(k) / k, mode="same")

    # ---------------- reverb on music + sfx
    big = reverb_ir(4.2, 3, 5200, 0.03)
    music_w = music + convolve(music, big) * 0.35
    sfx_w = sfx + convolve(sfx, big) * 0.45
    amb_w = amb

    mix = (music_w * 1.0 + sfx_w * 1.0) * duck[:, None] + amb_w * (0.6 + 0.4 * duck[:, None]) + narr * 1.0
    mix *= fade_tail[:, None]
    # gentle master: soft-knee limiting and peak normalise to -1 dBFS
    pk = np.max(np.abs(mix))
    mix = mix / pk * 1.25
    mix = np.tanh(mix) / np.tanh(1.25)
    mix *= 10 ** (-1 / 20) / np.max(np.abs(mix))
    assert mix.shape == (N, 2)
    sf.write(os.path.join(OUT, "mix.wav"), mix.astype(np.float32), SR, subtype="PCM_24")
    sf.write(os.path.join(OUT, "music.wav"), (music_w / (np.max(np.abs(music_w)) + 1e-9) * 0.9).astype(np.float32), SR, subtype="PCM_24")
    sf.write(os.path.join(OUT, "sfx.wav"), (sfx_w / (np.max(np.abs(sfx_w)) + 1e-9) * 0.9).astype(np.float32), SR, subtype="PCM_24")
    sf.write(os.path.join(OUT, "narration_fx.wav"), (narr / (np.max(np.abs(narr)) + 1e-9) * 0.9).astype(np.float32), SR, subtype="PCM_24")
    rms = 20 * np.log10(np.sqrt(np.mean(mix ** 2)))
    print(f"mix written: {N / SR:.3f} s, {N} samples, RMS {rms:.1f} dBFS")


if __name__ == "__main__":
    main()
