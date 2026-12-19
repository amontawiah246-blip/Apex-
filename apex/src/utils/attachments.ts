/**
 * Turns files the user picks in the Pine AI chat into something a model can read.
 *  - image  -> downscaled JPEG data URL (sent to vision models)
 *  - video  -> a few evenly spaced frames as JPEG data URLs (models see the frames, not the audio or motion)
 *  - text   -> file contents as text (Pine, Python, TS, CSV, JSON, logs ...), truncated
 *  - pdf    -> kept as a data URL; only Gemini can read it
 *  - youtube-> a link plus its caption transcript; Gemini can watch the video itself, other models read the transcript
 */
import { compressImage } from './imageStore';
import { MAX_NATIVE_VIDEO_SECONDS } from './youtube';
import type { YouTubeInfo } from '../services/aiClient';

export type AttachmentKind = 'image' | 'video' | 'text' | 'pdf' | 'youtube';

export interface Attachment {
  id: string;
  kind: AttachmentKind;
  name: string;
  mime: string;
  size: number;
  /** Small preview for chips and message bubbles. */
  thumb?: string;
  /** image: one URL. video: sampled frames. */
  images?: string[];
  /** text files: the (possibly truncated) contents. */
  text?: string;
  truncated?: boolean;
  /** pdf: full data URL. */
  data?: string;
  /** video / youtube: duration in seconds. */
  duration?: number;
  /** youtube: link, video id, channel, transcript (with [m:ss] markers) and why a transcript is missing. */
  url?: string;
  videoId?: string;
  author?: string;
  transcript?: string;
  transcriptNote?: string;
  transcriptError?: string;
  /** youtube: screenshots cut from the video on the server (scene changes plus a regular interval), for vision models that cannot watch video. */
  frames?: { t: number; image: string }[];
  framesError?: string;
}

export const fmtDuration = (sec?: number) => {
  if (!sec || sec < 1) return '';
  const s = Math.round(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};

/** True when Gemini should watch this video itself (short enough to be affordable) instead of reading the transcript. */
export const canWatchNatively = (a: Attachment) => a.kind === 'youtube' && (!a.duration || a.duration <= MAX_NATIVE_VIDEO_SECONDS || !a.transcript);

export function youtubeAttachment(info: YouTubeInfo): Attachment {
  const notes: string[] = [];
  if (info.transcript) {
    notes.push(`${info.transcriptAuto ? 'auto-generated' : 'uploaded'} captions${info.transcriptLang ? ` (${info.transcriptLang})` : ''}`);
    if (info.truncated) notes.push('only the first part of a long video is included');
  }
  return {
    id: newId(), kind: 'youtube', name: info.title, mime: 'video/youtube', size: info.transcript?.length || 0,
    thumb: info.thumb, url: info.url, videoId: info.id, author: info.author, duration: info.durationSec,
    transcript: info.transcript, transcriptNote: notes.join('; ') || undefined, truncated: info.truncated, transcriptError: info.transcriptError,
  };
}

export const MAX_FILE_MB = { image: 25, video: 200, text: 2, pdf: 15 } as const;
export const MAX_TEXT_CHARS = 60_000;
export const VIDEO_FRAMES = 6;
export const MAX_ATTACHMENTS = 8;

const TEXT_EXT = /\.(pine|pinescript|txt|md|markdown|csv|tsv|json|jsonl|log|py|ts|tsx|js|jsx|mjs|html|css|xml|yaml|yml|toml|ini|cfg|mq4|mq5|ex4|ps1|sh|sql)$/i;

let n = 0;
const newId = () => `att_${Date.now().toString(36)}_${(n++).toString(36)}`;

function readDataUrl(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(fr.error || new Error('Could not read file'));
    fr.readAsDataURL(file);
  });
}

function readText(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(fr.error || new Error('Could not read file'));
    fr.readAsText(file);
  });
}

/** Grab evenly spaced frames from a video file in the browser. */
export async function extractVideoFrames(file: File, count = VIDEO_FRAMES, maxW = 768): Promise<{ frames: string[]; duration: number }> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('This browser could not open that video format.')), 20000);
      video.onloadedmetadata = () => { clearTimeout(t); res(); };
      video.onerror = () => { clearTimeout(t); rej(new Error('This browser could not open that video format.')); };
    });
    const duration = isFinite(video.duration) ? video.duration : 0;
    if (!video.videoWidth) throw new Error('Could not read video size.');
    const k = Math.min(1, maxW / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * k);
    canvas.height = Math.round(video.videoHeight * k);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    const frames: string[] = [];
    const total = duration > 0 ? count : 1;
    for (let i = 0; i < total; i++) {
      const t = duration > 0 ? Math.min(duration - 0.05, ((i + 0.5) / total) * duration) : 0;
      await new Promise<void>((res) => {
        const done = () => { video.removeEventListener('seeked', done); clearTimeout(guard); res(); };
        const guard = setTimeout(done, 6000);
        video.addEventListener('seeked', done);
        video.currentTime = Math.max(0, t);
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.72));
    }
    return { frames, duration };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function processFile(file: File): Promise<Attachment> {
  const mb = file.size / 1048576;
  const base = { id: newId(), name: file.name || 'file', mime: file.type || 'application/octet-stream', size: file.size };

  if (file.type.startsWith('image/')) {
    if (mb > MAX_FILE_MB.image) throw new Error(`${file.name}: image is over ${MAX_FILE_MB.image} MB.`);
    const img = await compressImage(file, 1568, 0.85);
    const thumb = await compressImage(img, 240, 0.7);
    return { ...base, kind: 'image', mime: 'image/jpeg', images: [img], thumb };
  }

  if (file.type.startsWith('video/')) {
    if (mb > MAX_FILE_MB.video) throw new Error(`${file.name}: video is over ${MAX_FILE_MB.video} MB.`);
    const { frames, duration } = await extractVideoFrames(file);
    const thumb = await compressImage(frames[0], 240, 0.7);
    return { ...base, kind: 'video', images: frames, thumb, duration };
  }

  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    if (mb > MAX_FILE_MB.pdf) throw new Error(`${file.name}: PDF is over ${MAX_FILE_MB.pdf} MB.`);
    return { ...base, kind: 'pdf', mime: 'application/pdf', data: await readDataUrl(file) };
  }

  if (file.type.startsWith('text/') || /json|xml|javascript|yaml/.test(file.type) || TEXT_EXT.test(file.name)) {
    if (mb > MAX_FILE_MB.text) throw new Error(`${file.name}: text file is over ${MAX_FILE_MB.text} MB.`);
    let text = await readText(file);
    const truncated = text.length > MAX_TEXT_CHARS;
    if (truncated) text = text.slice(0, MAX_TEXT_CHARS);
    return { ...base, kind: 'text', text, truncated };
  }

  throw new Error(`${file.name}: this file type is not supported. Use images, video, PDF or text/code files.`);
}

/** Frames of the YouTube attachments in `ids`, in attachment order. They are sent as images right after the message text. */
export const frameImages = (atts: Attachment[] | undefined, ids?: Set<string>) =>
  (atts || []).filter((a) => a.kind === 'youtube' && a.frames?.length && ids?.has(a.id)).flatMap((a) => a.frames!.map((f) => f.image));

/**
 * The text a model gets for a message: what the user typed plus any text files.
 * `watch` lists the YouTube attachments the model will watch itself (Gemini).
 * `seeFrames` lists the ones it is given screenshots of (vision models without video input); the rest are sent as transcripts only.
 */
export function composeContent(text: string, atts?: Attachment[], watch?: Set<string>, seeFrames?: Set<string>): string {
  const parts = [text];
  for (const a of atts || []) {
    if (a.kind === 'text') {
      parts.push(`\n\n[Attached file: ${a.name}${a.truncated ? ' (truncated)' : ''}]\n\`\`\`\n${a.text}\n\`\`\``);
    } else if (a.kind === 'video') {
      parts.push(`\n\n[Attached video: ${a.name}, ${a.duration ? `${Math.round(a.duration)}s, ` : ''}${a.images?.length || 0} frames in order]`);
    } else if (a.kind === 'youtube') {
      const head = `"${a.name}"${a.author ? ` by ${a.author}` : ''}${a.duration ? `, ${fmtDuration(a.duration)} long` : ''}, ${a.url}`;
      if (watch?.has(a.id)) {
        parts.push(`\n\n[Attached YouTube video: ${head}. You are given the video itself, with its audio. Use what the presenter SAYS and what is SHOWN on screen. Cite moments as [m:ss].]`);
      } else if (seeFrames?.has(a.id) && a.frames?.length) {
        const stamps = a.frames.map((f) => `[${fmtDuration(f.t) || '0:00'}]`).join(' ');
        parts.push(`\n\n[Attached YouTube video: ${head}. You cannot play it, but you are given ${a.frames.length} screenshots from it, attached as images in this order, taken at: ${stamps}. They are cut where the picture changes plus at regular intervals, so something can happen between two of them. Read indicator names, lengths, timeframes, levels and entry candles off the screenshots and cite them as [m:ss].${a.transcript ? ` Below is the caption transcript with [m:ss] markers${a.transcriptNote ? ` (${a.transcriptNote})` : ''}. Captions can mis-hear numbers, so when a screenshot shows the real value, trust the screenshot.]\n\`\`\`\n${a.transcript}\n\`\`\`` : ' No transcript could be loaded, so you only have the pictures: do not claim to know what the presenter said.]'}`);
      } else if (a.transcript) {
        parts.push(`\n\n[Attached YouTube video: ${head}. You cannot watch it. Below is its caption transcript with [m:ss] markers${a.transcriptNote ? ` (${a.transcriptNote})` : ''}. Captions can mis-hear numbers, indicator names and settings; flag anything that looks wrong. Anything shown only on screen is NOT in the transcript.]\n\`\`\`\n${a.transcript}\n\`\`\``);
      } else {
        parts.push(`\n\n[Attached YouTube video: ${head}. You cannot watch it and no transcript could be loaded${a.transcriptError ? ` (${a.transcriptError})` : ''}. Do NOT guess what the video says. If you already analysed it earlier in this chat, rely on your earlier "Rules from the video" list. Otherwise tell the trader, and ask them to pick a Gemini model (it can watch the video) or paste the transcript / describe the rules.]`);
      }
    } else if (a.kind === 'image') {
      parts.push(`\n\n[Attached image: ${a.name}]`);
    }
  }
  return parts.join('');
}

export const humanSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
