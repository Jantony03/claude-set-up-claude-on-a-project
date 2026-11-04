# THE RAPTURE — IN THE TWINKLING OF AN EYE

A 120-second cinematic animation of **1 Thessalonians 4:16–17** and
**1 Corinthians 15:51–52** (King James Version).

| | |
|---|---|
| Duration | exactly 120.000 s (2,880 frames) |
| Picture | 3840 × 2160 UHD, 16:9, 24 fps, H.264 High, BT.709 |
| Sound | 48 kHz stereo; narration, original score and sound design |
| Source text | KJV, quoted verbatim, with references on screen |

The film is **one composition**, not edited clips. A single program
(`composition.js`) computes every frame as a function of time from one
master cue sheet (`timeline.json`). Picture, scripture text, narration,
score and sound effects all read the same cues, so they stay in sync by
construction.

---

## The eight sequences and how each one hands off to the next

Every scene takes over a visual element from the scene before. That
element sets up the next transition. There are no crossfades between
unrelated shots.

| Time | Sequence | Scripture on screen (KJV) | Inherited element → handoff |
|---|---|---|---|
| 00:00–00:15 | **The world continues.** A city at dusk seen from a churchyard hill: traffic, lit windows, a blinking aircraft. The believer stands on the crest. | “Behold, I shew you a mystery; We shall not all sleep, but we shall all be changed,” — 1 Corinthians 15:51 | A single bright **star** above the city grows brighter, the overcast starts to turn around it, and the camera tilts up to follow it. |
| 00:15–00:30 | **Heaven opens.** The clouds form a vortex around the star and tear open into light. God rays fall on the city, and the radiant figure of the Lord descends. | “For the Lord himself shall descend from heaven with a shout,” — 1 Thessalonians 4:16 | The light **collapses into one point** in the opening and is released as a **shockwave ring**. |
| 00:30–00:45 | **The trump of God.** Three trumpet blasts send golden sound rings across the sky. Traffic stops and windows go dark. The camera tilts back down to the land. | “with the voice of the archangel, and with the trump of God:” — 1 Thessalonians 4:16 | The third **ring sweeps down** onto the hillside and runs along the churchyard as a **line of light on the ground**. |
| 00:45–01:00 | **The dead in Christ shall rise first.** As the line of light passes each grave, the grave opens with light. Particles rise out of it and gather into a risen figure. | “and the dead in Christ shall rise first:” — 1 Thessalonians 4:16 · “and the dead shall be raised incorruptible,” — 1 Corinthians 15:52 | The **risen figures climb**; the camera cranes up with them while the living lift from the city. |
| 01:00–01:15 | **Caught up together in the clouds.** The camera rises through layered, parallax cloud with the risen and the living, including the believer from scene 1. | “Then we which are alive and remain shall be caught up together with them in the clouds,” — 1 Thessalonians 4:17 | The last cloud layer rushes past as a **bright cloud wall** and the camera breaks through above it. |
| 01:15–01:30 | **To meet the Lord in the air.** Above a sea of cloud, the figures spiral towards the Lord in the light first seen in scene 2. | “to meet the Lord in the air:” — 1 Thessalonians 4:17 | The light at the centre narrows into the **four-point star glint** from scene 1 and fills the frame. |
| 01:30–01:45 | **In the twinkling of an eye.** Time freezes. In close-up, the glint rests on the believer’s eye. At “the last trump” a wave of light rises through the body, particle by particle, until the believer is changed. | “In a moment, in the twinkling of an eye, at the last trump:” · “and we shall be changed.” — 1 Corinthians 15:52 | The **particles of the transformed body stream out** and form the horizon line of the next scene. |
| 01:45–02:00 | **Forever with the Lord.** That particle horizon becomes an eternal dawn over the clouds. The glorified believer stands with the multitude before the Lord. | **AND SO SHALL WE EVER BE WITH THE LORD.** — 1 THESSALONIANS 4:17 | The film ends on the declaration. |

### Continuity

- **One geography.** The city, the highway, the churchyard (chapel, bare
  tree, headstones) and the believer’s crest are one connected world.
  Scene 3 reaches the churchyard by tilting and trucking the camera across
  that world, not by cutting.
- **One light source.** The star (scene 1), the opening of heaven (scene 2),
  the centre of the sound rings (scene 3), the glory (scenes 6 and 8) and
  the glint (scene 7) are all the same light.
- **One character.** The believer is seen on the crest (scene 1), in the
  ascent and the meeting (scenes 5–6), in close-up at the change (scene 7)
  and glorified at the dawn (scene 8). The silhouette is the same
  throughout. Scene 7’s particles are sampled from that silhouette.
- **One grade.** Teal–indigo shadows and amber–gold highlights, one
  tone-mapping curve, one vignette and the same film grain on every frame.

### Sync

The narration is synthesized one phrase at a time, so the timeline knows
exactly when each phrase starts and ends. Those times drive:

- the phrase-by-phrase reveal of the on-screen scripture
- the word-by-word reveal of the final declaration
- the shout (right after “with a shout,”)
- the eye glint (on “eye”)
- the last trumpet (right after “at the last trump:”)
- the start of the transformation

The trumpet blasts and the camera’s return to the land are placed around
the narration, so they never mask it. The composition writes every event
time, including when each grave lights and when each figure rises, to
`build/cues.json`. The score and sound design read their timing from that
file.

---

## Build

Requirements: Node 18+ with Playwright and Chromium, ffmpeg, and Python 3.10+
with `numpy scipy soundfile kokoro-onnx`.

```bash
cd rapture
# 1. Narration voice model (Kokoro v1.0, Apache-2.0), placed in rapture/models/
mkdir -p models
curl -L -o models/kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
curl -L -o models/voices-v1.0.bin  https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
pip install kokoro-onnx soundfile scipy numpy

# 2. Everything else: narration, cues, score and mix, parallel render, master
scripts/build.sh                     # UHD master  -> output/..._uhd.mp4
SCALE=0.5 scripts/build.sh           # 960x540 preview
JOBS=6 scripts/build.sh              # more parallel render workers
```

Individual steps:

```bash
python3 scripts/tts.py                                  # build/narration.{wav,json}
node scripts/render.js --cues-only --scale 0.25         # build/data.js + build/cues.json
python3 scripts/audio.py                                # build/audio/{mix,music,sfx,narration_fx}.wav
node scripts/render.js --stills 20,95.3,119.9 --scale 1 # review stills -> build/stills/
node scripts/render.js --from 0 --to 2880 --out build/full.mp4
```

Open `composition.html?play=1&scale=0.5` in a browser (after `render.js
--cues-only`) for a real-time preview. Use `?t=95.3` to view a single
moment.

## Files

| Path | Purpose |
|---|---|
| `timeline.json` | Master cue sheet: scenes, handoffs, KJV narration phrases, key events |
| `composition.html`, `composition.js` | The film: a WebGL sky, cloud and light shader plus a Canvas2D world, figures, particles and typography |
| `scripts/tts.py` | Phrase-timed KJV narration (Kokoro `bm_george`; “shew” is voiced with its KJV pronunciation, “show”) |
| `scripts/audio.py` | Synthesized score (pads, choir, brass), sound design and final mix with ducking |
| `scripts/render.js` | Deterministic frame renderer (headless Chromium → ffmpeg) |
| `scripts/build.sh` | End-to-end build with parallel chunked rendering |
| `assets/fonts/` | Cinzel and Cormorant Garamond (SIL Open Font License) |

## Honest notes on the look

The picture is **procedural and stylized**: shader-rendered volumetric sky,
clouds and light, with silhouetted figures and figures made of light. It
does not use photographed or AI-generated footage. That is what lets it run
as one continuous, frame-accurate composition. It reads as a cinematic
illustration, not photorealism. For a photoreal pass, use this timeline,
its framing and its handoffs as the animatic and layout reference. Then
replace layers (sky plates, a scanned or 3D-rendered believer, cloud
simulations) in a compositor, keeping the same cue sheet.
