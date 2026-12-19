// Everything that touches video files: checks, fingerprints, the two layouts, long videos. ffmpeg only, on the normal processor.
import { execFile, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { LONG_MAX_SEC, LONG_MIN_SEC } from './rules.mjs';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The normal encoder works everywhere. Faster ones are a setting, never a need: VIDEO_ENCODER=h264_qsv (Intel),
// h264_nvenc (NVIDIA), h264_videotoolbox (Mac). Decoding picks a chip by itself and falls back to the processor.
const QUALITY = { h264_qsv: ['-preset', 'medium', '-global_quality', '22'], h264_nvenc: ['-cq', '22'], h264_videotoolbox: ['-q:v', '65'] };
export const encoder = (name = process.env.VIDEO_ENCODER) => (Object.hasOwn(QUALITY, name ?? '') ? ['-c:v', name, ...QUALITY[name]] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21']);
const ff = (args, opts = {}) => run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { maxBuffer: 64e6, ...opts });

// ------------------------------------------------------------------ looking at a file
export async function probe(file) {
  const j = JSON.parse((await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file])).stdout);
  const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
  return { seconds: Number(j.format.duration), bytes: Number(j.format.size), width: v?.width ?? 0, height: v?.height ?? 0, hasVideo: !!v, hasAudio: !!a };
}

/** One pass over the whole file: loudness, clipping, silence, black picture. */
export async function check(file, { captions }) {
  const p = await probe(file);
  if (!p.hasVideo || !p.hasAudio) return { ...p, captions };
  const log = (await ff(['-hwaccel', 'auto', '-i', file, '-filter_complex', '[0:v]scale=180:-2,blackdetect=d=0.5:pix_th=0.03[v];[0:a]silencedetect=n=-45dB:d=1,ebur128=peak=true[a]', '-map', '[v]', '-map', '[a]', '-f', 'null', '-'])).stderr;
  const tail = log.slice(log.lastIndexOf('Summary:')), num = (re, t, d) => Number(re.exec(t)?.[1] ?? d), sum = (re) => [...log.matchAll(re)].map((m) => Number(m[1]));
  return { ...p, captions, loudness: num(/I:\s+(-?[\d.]+) LUFS/, tail, -99), peak: num(/Peak:\s+(-?[\d.]+) dBFS/, tail, -99), longestSilence: Math.max(0, ...sum(/silence_duration: ([\d.]+)/g)), black: sum(/black_duration:([\d.]+)/g).reduce((a, b) => a + b, 0) };
}

/** Five 64 bit picture hashes, at 10, 30, 50, 70 and 90 percent. `top` looks only at the upper part, above any captions. */
export async function framePrints(file, seconds) {
  const one = async (t) => {
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'crop=iw:ih*0.6:0:0,scale=9:8:flags=area,format=gray', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
    let h = 0n;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) h = (h << 1n) | (stdout[y * 9 + x] > stdout[y * 9 + x + 1] ? 1n : 0n);
    return h.toString(16).padStart(16, '0');
  };
  const out = [];
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) out.push(await one((seconds * f).toFixed(2)));
  return out;
}

// ------------------------------------------------------------------ the voice
export function python() {
  if (process.env.VOICE_PYTHON) return process.env.VOICE_PYTHON;
  return [join(ROOT, '.venv', 'Scripts', 'python.exe'), join(ROOT, '.venv', 'bin', 'python')].find(existsSync) ?? 'python3';
}
/** Starts the voice once and keeps it warm: loading the model takes longer than a sentence. */
export async function narrator() {
  const p = spawn(python(), [join(ROOT, 'voice', 'speak.py')], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  const waiting = new Map();
  let id = 0, err = '', up;
  const ready = new Promise((ok, no) => { up = ok; p.on('exit', (c) => { const e = new Error(`the voice stopped (${c}): ${err.slice(-300)}`); no(e); for (const w of waiting.values()) w.no(e); waiting.clear(); }); });
  p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  createInterface({ input: p.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l); } catch { return; } if (m.ready) return up(); const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.no(new Error(m.error)); else w?.ok(m); });
  await ready;
  return { say: (job) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); p.stdin.write(`${JSON.stringify({ id, engine: 'kokoro', lang: 'en-us', ...job })}\n`); }), stop: () => p.stdin.end() };
}

// ------------------------------------------------------------------ captions and cards (ASS files drawn by ffmpeg)
const ts = (t) => `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${(Math.max(0, t) % 60).toFixed(2).padStart(5, '0')}`;
const safe = (s) => String(s).replace(/[{}\\]/g, '').replace(/\n/g, ' ');
const HEAD = (styles) => `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 0\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n${styles.join('\n')}\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n`;
const INK = '&H00241C16', RED = '&H002A2AB8';

/** Whole phrases on the paper, the spoken word in red. Breaks at full stops and commas, never more than 6 words. */
export function caseCaptions(words, { number, name, seconds }) {
  const groups = [];
  let cur = [];
  for (const w of words) { cur.push(w); if (/[.!?]["”]?$/.test(w[0]) || cur.length >= 6 || (cur.length >= 4 && /[,;:]$/.test(w[0]))) { groups.push(cur); cur = []; } }
  if (cur.length) groups.push(cur);
  const lines = [`Dialogue: 0,${ts(0)},${ts(seconds)},Tab,,0,0,0,,{\\pos(540,1290)}CASE ${number}  /  ${safe(name).toUpperCase()}`];
  groups.forEach((g, gi) => g.forEach((w, i) => {
    const end = g[i + 1]?.[1] ?? Math.min(groups[gi + 1]?.[0][1] ?? seconds, w[2] + 0.6);
    lines.push(`Dialogue: 1,${ts(w[1])},${ts(Math.max(end, w[1] + 0.04))},Say,,0,0,0,,{\\pos(540,1350)}${g.map((x, k) => (k === i ? `{\\c${RED}}${safe(x[0])}{\\c${INK}}` : safe(x[0]))).join(' ')}`);
  }));
  return HEAD([`Style: Say,Courier Prime,78,${INK},${INK},${INK},${INK},1,0,0,0,100,100,0,0,1,0,0,8,90,90,0,1`, `Style: Tab,Courier Prime,38,${RED},${RED},${RED},${RED},1,0,0,0,100,100,2,0,1,0,0,8,60,60,0,1`]) + lines.join('\n');
}

const NOISE = 'anoisesrc=color=brown:sample_rate=48000:seed=7';
/** Home made sounds: no library, no licence. */
const SOUNDS = {
  stamp: `aevalsrc='0.9*sin(2*PI*70*t)*exp(-18*t)+0.35*(random(1)-0.5)*exp(-45*t)':s=48000:d=0.5`,
  whoosh: `aevalsrc='0.5*(random(2)-0.5)*exp(-((t-0.25)*(t-0.25))/0.012)':s=48000:d=0.6,bandpass=f=1400:w=1200`,
};

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'finish-'));
  for (const f of ['Anton-Regular.ttf', 'CourierPrime-Bold.ttf']) copyFileSync(join(ROOT, 'fonts', f), join(dir, f));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Two steps so the level is right: measure, then correct with the measured numbers. */
async function level(input, filter) {
  const log = (await ff([...input, '-filter_complex', `${filter},loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json[a]`, '-map', '[a]', '-f', 'null', '-'])).stderr;
  const m = JSON.parse(log.slice(log.lastIndexOf('{'), log.lastIndexOf('}') + 1));
  return `${filter},loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000[a]`;
}

/**
 * Makes one finished short from one original. Copies, never changes the original.
 *   full      keeps the picture, the narrator and the word captions it was made with; adds an opening sound and the right level
 *   casefile  keeps the upper picture, puts a paper strip over the old captions, a new narrator and new captions
 */
export async function finish({ file, out, layout, voice, voiceEngine, story, number, name }) {
  const w = workspace(), src = resolve(file), part = `${resolve(out)}.part.mp4`, p = await probe(src);
  try {
    if (layout === 'full') {
      const input = ['-i', src, '-f', 'lavfi', '-i', SOUNDS.whoosh];
      const audio = await level(input, '[1:a]volume=0.35[s];[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0[n];[s]pan=stereo|c0=c0|c1=c0[t];[n][t]amix=inputs=2:duration=first:normalize=0');
      await ff([...input, '-filter_complex', audio, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', part]);
    } else if (layout === 'casefile') {
      const wav = join(w.dir, 'voice.wav'), said = await voiceEngine.say({ voice: voice.name, speed: voice.speed, sentences: story, out: wav });
      // The new narrator is a little slower or faster than the old one: stretch the voice to the picture, never more than 15%.
      const tempo = Math.min(1.15, Math.max(0.87, said.seconds / p.seconds)), total = Math.max(p.seconds, said.seconds / tempo);
      writeFileSync(join(w.dir, 'c.ass'), caseCaptions(said.words.map(([t, a, b]) => [t, a / tempo, b / tempo]), { number, name, seconds: total }));
      const input = ['-i', src, '-i', wav, '-f', 'lavfi', '-i', SOUNDS.stamp, '-f', 'lavfi', '-t', String(total), '-i', NOISE];
      const audio = await level(input, `[1:a]aresample=48000,atempo=${tempo.toFixed(4)},apad=whole_dur=${total.toFixed(2)},pan=stereo|c0=c0|c1=c0[n];[2:a]volume=0.5,pan=stereo|c0=c0|c1=c0[s];[3:a]lowpass=f=240,volume=0.05,pan=stereo|c0=c0|c1=c0[r];[n][s][r]amix=inputs=3:duration=first:normalize=0`);
      const video = `[0:v]crop=1080:1230:0:0,tpad=stop_mode=clone:stop_duration=${(total - p.seconds + 0.1).toFixed(2)},pad=1080:1920:0:0:color=0xF1E7D0,drawbox=x=0:y=1230:w=1080:h=10:color=0x161C24:t=fill,ass=c.ass:fontsdir=.,format=yuv420p[v]`;
      await ff([...input, '-filter_complex', `${video};${audio}`, '-map', '[v]', '-map', '[a]', '-t', total.toFixed(2), ...encoder(), '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', part], { cwd: w.dir });
    } else throw new Error(`no layout called ${layout}`);
    renameSync(part, resolve(out)); // the real name only appears when the file is whole
  } finally { w.done(); rmSync(part, { force: true }); }
}

/** A thumbnail per look: big yellow words for one baby, a paper case file for the other. 1080x1920 for shorts, 1280x720 for long videos. */
export async function thumbnail({ file, out, look, number, name, seconds, wide = false }) {
  const w = workspace(), W = wide ? 1280 : 1080, H = wide ? 720 : 1920;
  try {
    const t = safe(name).toUpperCase(), style = look === 'casefile'
      ? [`Style: A,Courier Prime,${wide ? 74 : 104},${INK},${INK},${INK},${INK},1,0,0,0,100,100,0,-2,1,0,0,5,60,60,0,1`]
      : [`Style: A,Anton,${wide ? 120 : 190},&H0000E6FF,&H0000E6FF,&H00000000,&H00000000,0,0,0,0,100,100,1,0,1,${wide ? 8 : 14},4,5,50,50,0,1`];
    const ass = HEAD(style).replace('PlayResX: 1080', `PlayResX: ${W}`).replace('PlayResY: 1920', `PlayResY: ${H}`);
    const y = look === 'casefile' ? Math.round(H * (wide ? 0.84 : 0.8)) : Math.round(H * (wide ? 0.78 : 0.2));
    writeFileSync(join(w.dir, 't.ass'), `${ass}Dialogue: 0,0:00:00.00,9:00:00.00,A,,0,0,0,,{\\pos(${W / 2},${y})}${look === 'casefile' ? `CASE ${number}\\N${t}` : t}`);
    const shape = wide ? `crop=iw:iw*9/16:0:ih*${look === 'casefile' ? 0.22 : 0.16},scale=${W}:${H}` : look === 'casefile' ? 'scale=1080:1920' : 'crop=iw:ih*0.6:0:0,scale=-2:1920,crop=1080:1920';
    const paper = look === 'casefile' ? `,drawbox=x=0:y=${Math.round(H * (wide ? 0.68 : 0.66))}:w=iw:h=ih:color=0xF1E7D0:t=fill,drawbox=x=0:y=${Math.round(H * (wide ? 0.68 : 0.66))}:w=iw:h=10:color=0x161C24:t=fill` : '';
    await ff(['-ss', (seconds * 0.3).toFixed(2), '-i', resolve(file), '-frames:v', '1', '-vf', `${shape}${paper},ass=t.ass:fontsdir=.`, '-q:v', '3', resolve(out)], { cwd: w.dir });
  } finally { w.done(); }
}

// ------------------------------------------------------------------ long videos
/** Best shorts first, never one twice, until 8:10 to 10:00. Null when there isn't enough yet. */
export function pickLong(shorts) {
  const pick = [];
  let t = 0;
  for (const s of shorts) { if (t >= LONG_MIN_SEC) break; if (t + s.seconds > LONG_MAX_SEC) continue; pick.push(s); t += s.seconds; }
  return t >= LONG_MIN_SEC ? pick : null;
}
export async function stitch(files, out) {
  const part = `${resolve(out)}.part.mp4`;
  const each = files.map((_, i) => `[${i}:v]scale=1080:1920,setsar=1,fps=30,format=yuv420p[v${i}];[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`).join(';');
  await ff([...files.flatMap((f) => ['-i', resolve(f)]), '-filter_complex', `${each};${files.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${files.length}:v=1:a=1[v][a]`, '-map', '[v]', '-map', '[a]', ...encoder(), '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', part]);
  renameSync(part, resolve(out));
}
