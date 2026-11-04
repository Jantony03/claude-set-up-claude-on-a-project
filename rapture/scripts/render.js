#!/usr/bin/env node
/* Deterministic frame renderer for composition.html.
 *
 *   node scripts/render.js --data-only
 *   node scripts/render.js --stills 5,20,33 [--scale 1]            -> build/stills/*.png
 *   node scripts/render.js --from 0 --to 720 --out build/chunks/c0.mp4 [--scale 2]
 *
 * Frames are rendered in headless Chromium (SwiftShader WebGL for the sky,
 * CPU raster for the 2D layer) and piped as q97 JPEG straight into ffmpeg
 * (x264 CRF 17 chunks, concatenated losslessly).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const flag = k => args.includes('--' + k);

function writeData() {
  const tl = JSON.parse(fs.readFileSync(path.join(ROOT, 'timeline.json'), 'utf8'));
  const nr = JSON.parse(fs.readFileSync(path.join(BUILD, 'narration.json'), 'utf8'));
  const js = `window.TIMELINE=${JSON.stringify(tl)};\nwindow.NARRATION=${JSON.stringify(nr)};\n`;
  fs.writeFileSync(path.join(BUILD, 'data.js'), js);
  return { tl, nr };
}

(async () => {
  const { tl } = writeData();
  if (flag('data-only')) return;
  const scale = parseFloat(opt('scale', '2'));
  const W = Math.round(1920 * scale), H = Math.round(1080 * scale);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files', '--disable-accelerated-2d-canvas', '--disable-gpu-rasterization'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', e => { console.error('PAGE ERROR', e); process.exit(2); });
  page.on('console', m => { if (m.type() === 'error') console.error('console:', m.text()); });
  await page.goto('file://' + path.join(ROOT, 'composition.html') + `?scale=${scale}`);
  await page.waitForFunction(() => window.renderFrame && window.compositionReady);
  await page.evaluate(() => window.compositionReady);
  fs.writeFileSync(path.join(BUILD, 'cues.json'), JSON.stringify(await page.evaluate(() => window.AUDIO_CUES), null, 1));
  if (flag('cues-only')) { await browser.close(); return; }
  const canvas = await page.$('#frame');
  const shot = (png) => png ? page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: W, height: H } })
    : page.screenshot({ type: 'jpeg', quality: parseInt(opt('jpeg', '97'), 10), clip: { x: 0, y: 0, width: W, height: H } });

  if (opt('stills')) {
    const dir = path.join(BUILD, opt('stills-dir', 'stills')); fs.mkdirSync(dir, { recursive: true });
    for (const s of opt('stills').split(',')) {
      const t = parseFloat(s);
      await page.evaluate(t => window.renderTime(t), t);
      fs.writeFileSync(path.join(dir, `t${t.toFixed(2).padStart(6, '0')}.png`), await shot(true));
      process.stdout.write(`still ${t}\n`);
    }
    await browser.close(); return;
  }

  const from = parseInt(opt('from', '0'), 10), to = parseInt(opt('to', String(tl.fps * tl.duration)), 10);
  const out = opt('out', path.join(BUILD, 'chunks', `c${from}.mp4`));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const crf = opt('crf', '17');
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(tl.fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', opt('preset', 'medium'), '-crf', crf, '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-x264-params', `keyint=${tl.fps * 2}:min-keyint=${tl.fps}`, '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-r', String(tl.fps), out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = from; f < to; f++) {
    await page.evaluate(f => window.renderFrame(f), f);
    const buf = await shot();
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if ((f - from) % 24 === 0) { const el = (Date.now() - t0) / 1000, done = f - from + 1; process.stdout.write(`[${from}-${to}] frame ${f} ${(el / done).toFixed(2)} s/frame, eta ${((to - f) * el / done / 60).toFixed(1)} min\n`); }
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg exit ' + c))));
  await browser.close();
  console.log('wrote', out, 'frames', to - from);
})().catch(e => { console.error(e); process.exit(1); });
