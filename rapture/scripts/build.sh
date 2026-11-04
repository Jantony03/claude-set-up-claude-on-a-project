#!/usr/bin/env bash
# Full build: narration -> cues -> score/mix -> parallel frame render -> master.
#   scripts/build.sh            # UHD 3840x2160 master
#   SCALE=0.5 scripts/build.sh  # quick 960x540 preview
set -euo pipefail
cd "$(dirname "$0")/.."
SCALE="${SCALE:-2}"
JOBS="${JOBS:-3}"
FPS=24; FRAMES=2880
TAG="${TAG:-$( [ "$SCALE" = "2" ] && echo uhd || echo preview )}"
mkdir -p build/chunks-$TAG output

[ -f build/narration.json ] || python3 scripts/tts.py
node scripts/render.js --scale 0.25 --cues-only
[ -f build/audio/mix.wav ] || python3 scripts/audio.py

per=$(( (FRAMES + JOBS - 1) / JOBS ))
pids=()
: > build/chunks-$TAG/list.txt
for ((j=0; j<JOBS; j++)); do
  a=$(( j * per )); b=$(( a + per )); (( b > FRAMES )) && b=$FRAMES
  out="build/chunks-$TAG/c$(printf %02d $j).mp4"
  echo "file '$(basename "$out")'" >> build/chunks-$TAG/list.txt
  if [ -s "$out" ] && [ "$(ffprobe -v error -count_packets -select_streams v:0 -show_entries stream=nb_read_packets -of csv=p=0 "$out")" = "$((b-a))" ]; then
    echo "chunk $j already complete"; continue
  fi
  node scripts/render.js --scale "$SCALE" --from $a --to $b --out "$out" > "build/chunks-$TAG/log$j.txt" 2>&1 &
  pids+=($!)
done
for p in "${pids[@]:-}"; do [ -n "$p" ] && wait "$p"; done

NAME="The_Rapture_In_the_Twinkling_of_an_Eye_${TAG}"
ffmpeg -y -loglevel error -f concat -safe 0 -i build/chunks-$TAG/list.txt -i build/audio/mix.wav \
  -map 0:v -map 1:a -c:v copy -c:a aac -b:a 320k -ar 48000 -t 120 -movflags +faststart \
  -metadata title="The Rapture — In the Twinkling of an Eye" "output/$NAME.mp4"
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,r_frame_rate,nb_frames -of compact "output/$NAME.mp4"
