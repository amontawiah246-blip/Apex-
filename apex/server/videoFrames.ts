/**
 * Server-side "let any vision model watch a video".
 *
 * Pipeline (same idea as Ga0512/video-analysis, MIT, but done with the plain tools instead of Python):
 *   1. yt-dlp downloads a small (<=720p) copy of the video.
 *   2. ffmpeg picks frames where the picture changes (a new chart, a new indicator, a new setup) and never
 *      leaves a long gap, so every few seconds of a static screen still produce a frame.
 *   3. Each frame comes back as a JPEG data URL with its timestamp, so the chat can say "[3:41]".
 *
 * Needs the `yt-dlp` and `ffmpeg` programs. If they are not installed:
 *   - ffmpeg: the `ffmpeg-static` package ships one (listed in package.json), or set FFMPEG_PATH.
 *   - yt-dlp: it is downloaded once from GitHub into the temp folder, or set YTDLP_PATH.
 * Optional secrets for YouTube blocking cloud IPs: YTDLP_COOKIES (cookies.txt contents) and YTDLP_PROXY.
 */
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseYouTubeId, youTubeWatchUrl } from '../src/utils/youtube';

export interface VideoFrame { t: number; image: string }
export interface FramesResult { id: string; durationSec?: number; frames: VideoFrame[]; note?: string }
export interface FrameOptions { maxFrames?: number; width?: number; signal?: AbortSignal }

export const DEFAULT_FRAMES = 18;
export const MAX_FRAMES = 30;
const MAX_VIDEO_SECONDS = 2 * 60 * 60;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const EXTRACT_TIMEOUT_MS = 90_000;

interface RunResult { code: number | null; stdout: string; stderr: string }

function run(cmd: string, args: string[], opts: { timeoutMs: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv }): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env: opts.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    // ffmpeg's showinfo is chatty; keep memory bounded but keep the tail, which holds the errors.
    const cap = (s: string, add: string) => (s + add).slice(-400_000);
    p.stdout.on('data', (d) => { stdout = cap(stdout, d.toString()); });
    p.stderr.on('data', (d) => { stderr = cap(stderr, d.toString()); });
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${path.basename(cmd)} took longer than ${Math.round(opts.timeoutMs / 1000)}s and was stopped.`)); }, opts.timeoutMs);
    const onAbort = () => { p.kill('SIGKILL'); reject(new Error('Cancelled.')); };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    p.on('error', (e: any) => { clearTimeout(timer); reject(e?.code === 'ENOENT' ? new Error(`${cmd} is not installed.`) : e); });
    p.on('close', (code) => { clearTimeout(timer); opts.signal?.removeEventListener('abort', onAbort); resolve({ code, stdout, stderr }); });
  });
}

// ---------- locating the tools ----------
let ffmpegPath: Promise<string> | undefined;
export function getFfmpeg(): Promise<string> {
  return (ffmpegPath ||= (async () => {
    if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
    try {
      const mod = 'ffmpeg-static'; // a variable keeps bundlers and tsc from requiring it at build time
      const p = (await import(/* @vite-ignore */ mod)).default as string | null;
      if (p) { await stat(p); return p; } // the package can be installed without its binary (install scripts skipped)
    } catch { /* not installed or binary missing, fall back to PATH */ }
    return 'ffmpeg';
  })());
}

const YTDLP_ASSET: Record<string, string> = {
  'linux:x64': 'yt-dlp_linux', 'linux:arm64': 'yt-dlp_linux_aarch64', 'darwin:x64': 'yt-dlp_macos', 'darwin:arm64': 'yt-dlp_macos', 'win32:x64': 'yt-dlp.exe',
};
let ytdlpPath: Promise<string> | undefined;
export function getYtDlp(): Promise<string> {
  return (ytdlpPath ||= (async () => {
    if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
    try { if ((await run('yt-dlp', ['--version'], { timeoutMs: 10_000 })).code === 0) return 'yt-dlp'; } catch { /* not on PATH */ }
    const asset = YTDLP_ASSET[`${process.platform}:${process.arch}`];
    if (!asset) throw new Error('yt-dlp is not installed and there is no download for this system. Install it or set YTDLP_PATH.');
    const dir = path.join(os.tmpdir(), 'apexchart-bin');
    const file = path.join(dir, asset);
    try { await stat(file); return file; } catch { /* download below */ }
    await mkdir(dir, { recursive: true });
    const r = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`);
    if (!r.ok) throw new Error(`Could not download yt-dlp (${r.status}). Install it or set YTDLP_PATH.`);
    await writeFile(file, Buffer.from(await r.arrayBuffer()));
    await chmod(file, 0o755);
    return file;
  })().catch((e) => { ytdlpPath = undefined; throw e; })); // retry next time instead of caching a failure
}

// ---------- pieces ----------
const hms = (sec: number) => {
  const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};
export const frameStamp = hms;

function friendlyYtDlpError(stderr: string): string {
  const line = stderr.split('\n').map((l) => l.trim()).filter((l) => /^ERROR/i.test(l)).pop() || stderr.trim().split('\n').pop() || 'unknown error';
  if (/sign in to confirm|not a bot|cookies/i.test(line)) {
    return 'YouTube is blocking this server (it does that to many cloud IPs). Add a YTDLP_COOKIES secret (a cookies.txt export from a logged-in browser) or a YTDLP_PROXY, or use a Gemini model, which watches the video on Google\'s side.';
  }
  if (/private|unavailable|removed|members-only|age/i.test(line)) return `YouTube will not let the server download this video (${line.replace(/^ERROR:\s*/i, '').slice(0, 160)}).`;
  if (/does not pass filter|duration/i.test(line)) return `This video is longer than ${MAX_VIDEO_SECONDS / 3600} hours, which is too long to take frames from.`;
  return `Download failed: ${line.replace(/^ERROR:\s*/i, '').slice(0, 200)}`;
}

async function download(id: string, dir: string, signal?: AbortSignal): Promise<string> {
  const bin = await getYtDlp();
  const args = [
    '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '20', '--retries', '2',
    '--match-filter', `duration<=${MAX_VIDEO_SECONDS}`,
    '--max-filesize', '500M',
    '-f', 'bv*[height<=720][ext=mp4]/bv*[height<=720]/b[height<=720]/worst', // video only is enough, and much smaller
    '--ffmpeg-location', await getFfmpeg(),
    '-o', path.join(dir, 'video.%(ext)s'),
  ];
  if (process.env.YTDLP_PROXY) args.push('--proxy', process.env.YTDLP_PROXY);
  if (process.env.YTDLP_COOKIES?.trim()) {
    const c = path.join(dir, 'cookies.txt');
    await writeFile(c, process.env.YTDLP_COOKIES, { mode: 0o600 });
    args.push('--cookies', c);
  }
  args.push(youTubeWatchUrl(id));
  const r = await run(bin, args, { timeoutMs: DOWNLOAD_TIMEOUT_MS, signal });
  const file = (await readdir(dir)).find((f) => f.startsWith('video.') && !f.endsWith('.part'));
  if (r.code !== 0 || !file) {
    if (r.code === 0 && !file) throw new Error(`This video is longer than ${MAX_VIDEO_SECONDS / 3600} hours, which is too long to take frames from.`);
    throw new Error(friendlyYtDlpError(r.stderr));
  }
  return path.join(dir, file);
}

async function probeDuration(file: string, signal?: AbortSignal): Promise<number | undefined> {
  const r = await run(await getFfmpeg(), ['-hide_banner', '-i', file], { timeoutMs: 20_000, signal }); // exits non-zero with no output file, that is fine
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : undefined;
}

/**
 * Thins a time-sorted list down to `n` items. It repeatedly drops the item whose neighbours are closest together,
 * so the first and last stay, coverage stays even, and an isolated scene change survives over a crowded stretch.
 */
export function thin<T>(items: T[], n: number, time: (x: T) => number = (x) => x as unknown as number): T[] {
  const out = items.slice();
  while (out.length > Math.max(n, 2)) {
    let best = 1, bestSpan = Infinity;
    for (let i = 1; i < out.length - 1; i++) {
      const span = time(out[i + 1]) - time(out[i - 1]);
      if (span < bestSpan) { bestSpan = span; best = i; }
    }
    out.splice(best, 1);
  }
  return out.length > n ? out.slice(0, Math.max(n, 1)) : out;
}

/**
 * Frames at picture changes, with a ceiling on the gap between frames. Works on any local video file.
 *  - a frame is kept when the picture changes a lot AND at least `minGap` seconds passed since the last one
 *  - or when `maxGap` seconds passed without any frame (static chart, someone talking)
 */
export async function extractFramesFromFile(file: string, opts: FrameOptions = {}): Promise<{ frames: VideoFrame[]; durationSec?: number }> {
  const maxFrames = Math.min(Math.max(opts.maxFrames || DEFAULT_FRAMES, 4), MAX_FRAMES);
  const width = Math.min(Math.max(opts.width || 1024, 480), 1600);
  const durationSec = await probeDuration(file, opts.signal);
  const maxGap = durationSec ? Math.max(4, Math.ceil(durationSec / maxFrames)) : 20;
  // scene frames may come up to 4x as often as the regular ones, so the total stays near 4 x maxFrames before thinning
  const minGap = Math.max(1, Math.round((maxGap / 4) * 10) / 10);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'apex-frames-'));
  try {
    const sel = `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${maxGap})+gt(scene\\,0.08)*gte(t-prev_selected_t\\,${minGap})'`;
    const r = await run(await getFfmpeg(), [
      '-hide_banner', '-nostdin', '-i', file, '-an', '-sn',
      '-vf', `${sel},showinfo,scale=${width}:-2:flags=bilinear`,
      '-fps_mode', 'vfr', '-q:v', '4', '-frames:v', '150', path.join(dir, 'f_%04d.jpg'),
    ], { timeoutMs: EXTRACT_TIMEOUT_MS, signal: opts.signal });
    const files = (await readdir(dir)).filter((f) => f.endsWith('.jpg')).sort();
    if (!files.length) throw new Error(`ffmpeg could not read frames from this video${r.code ? ` (exit ${r.code})` : ''}.`);
    // showinfo prints one line per selected frame, in the same order as the files.
    const times = [...r.stderr.matchAll(/Parsed_showinfo[^\n]*pts_time:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    const all = files.map((f, i) => ({ f, t: Number.isFinite(times[i]) ? times[i] : (i * (durationSec || 0)) / files.length }));
    const kept = thin(all, maxFrames, (x) => x.t);
    const frames: VideoFrame[] = [];
    for (const k of kept) frames.push({ t: Math.round(k.t * 10) / 10, image: `data:image/jpeg;base64,${(await readFile(path.join(dir, k.f))).toString('base64')}` });
    return { frames, durationSec };
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// One download at a time per server instance keeps a small host from falling over.
let active = 0;
const MAX_ACTIVE = 2;

export async function fetchYouTubeFrames(input: string, opts: FrameOptions = {}): Promise<FramesResult> {
  const id = parseYouTubeId(input); // only real YouTube ids reach yt-dlp, never arbitrary URLs
  if (!id) throw new Error('That does not look like a YouTube link.');
  if (active >= MAX_ACTIVE) throw new Error('The server is already capturing other videos. Try again in a minute.');
  active++;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'apex-video-'));
  try {
    const file = await download(id, dir, opts.signal);
    const { frames, durationSec } = await extractFramesFromFile(file, opts);
    return { id, durationSec, frames };
  } finally {
    active--;
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
