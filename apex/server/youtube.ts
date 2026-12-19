/**
 * Server-side YouTube helpers: video info (oEmbed) and caption transcript.
 * YouTube has no official transcript API, so this reads the caption tracks the player itself uses.
 * It is best effort: videos without captions, and some datacenter IPs, can fail. Callers must handle that.
 */
import { parseYouTubeId, youTubeThumb, youTubeWatchUrl } from '../src/utils/youtube';

export interface YtInfo {
  id: string;
  url: string;
  title: string;
  author: string;
  thumb: string;
  durationSec?: number;
  transcript?: string;
  transcriptLang?: string;
  transcriptAuto?: boolean;
  truncated?: boolean;
  transcriptError?: string;
}

export const MAX_TRANSCRIPT_CHARS = 45_000;
const UA_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const ANDROID_VER = '20.10.38';

type Fetch = typeof fetch;
interface Track { baseUrl: string; languageCode?: string; kind?: string; name?: { simpleText?: string } }

const decodeEntities = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

interface Cue { start: number; text: string }

/** YouTube "json3" caption format. */
export function parseJson3(body: string): Cue[] {
  const j = JSON.parse(body);
  const cues: Cue[] = [];
  for (const ev of j.events || []) {
    if (!ev.segs) continue;
    const text = ev.segs.map((s: any) => s.utf8 || '').join('').replace(/\s*\n\s*/g, ' ').trim();
    if (text) cues.push({ start: (ev.tStartMs || 0) / 1000, text });
  }
  return cues;
}

/** Older XML caption formats: <text start="1.2" dur="3">..</text> and <p t="1200" d="3000">..</p>. */
export function parseXml(body: string): Cue[] {
  const cues: Cue[] = [];
  const re = /<(?:text|p)\b([^>]*)>([\s\S]*?)<\/(?:text|p)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const attrs = m[1];
    const startAttr = /\bstart="([\d.]+)"/.exec(attrs);
    const tAttr = /\bt="(\d+)"/.exec(attrs);
    const start = startAttr ? Number(startAttr[1]) : tAttr ? Number(tAttr[1]) / 1000 : 0;
    const text = decodeEntities(decodeEntities(m[2].replace(/<[^>]+>/g, ''))).replace(/\s+/g, ' ').trim();
    if (text) cues.push({ start, text });
  }
  return cues;
}

const stamp = (sec: number) => {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};

/** Joins cues into paragraphs of roughly `span` seconds, each starting with a [m:ss] marker the AI can cite. */
export function formatTranscript(cues: Cue[], span = 25): string {
  const out: string[] = [];
  let cur = '';
  let curStart = 0;
  for (const c of cues) {
    if (!cur) { curStart = c.start; cur = c.text; continue; }
    if (c.start - curStart >= span) { out.push(`[${stamp(curStart)}] ${cur}`); curStart = c.start; cur = c.text; }
    else cur += ` ${c.text}`;
  }
  if (cur) out.push(`[${stamp(curStart)}] ${cur}`);
  return out.join('\n');
}

export function pickTrack(tracks: Track[]): Track | undefined {
  const isEn = (t: Track) => /^en/i.test(t.languageCode || '');
  const manual = (t: Track) => t.kind !== 'asr';
  return tracks.find((t) => isEn(t) && manual(t)) || tracks.find(isEn) || tracks.find(manual) || tracks[0];
}

interface Player { tracks: Track[]; title?: string; author?: string; durationSec?: number; status?: string; reason?: string }

const readPlayer = (j: any): Player => ({
  tracks: j?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [],
  title: j?.videoDetails?.title,
  author: j?.videoDetails?.author,
  durationSec: j?.videoDetails?.lengthSeconds ? Number(j.videoDetails.lengthSeconds) : undefined,
  status: j?.playabilityStatus?.status,
  reason: j?.playabilityStatus?.reason,
});

async function playerViaInnertube(id: string, f: Fetch): Promise<Player> {
  const r = await f('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': `com.google.android.youtube/${ANDROID_VER} (Linux; U; Android 14) gzip`,
      'X-YouTube-Client-Name': '3',
      'X-YouTube-Client-Version': ANDROID_VER,
    },
    body: JSON.stringify({
      context: { client: { clientName: 'ANDROID', clientVersion: ANDROID_VER, androidSdkVersion: 34, hl: 'en', gl: 'US' } },
      videoId: id, contentCheckOk: true, racyCheckOk: true,
    }),
  });
  if (!r.ok) throw new Error(`player ${r.status}`);
  return readPlayer(await r.json());
}

async function playerViaWatchPage(id: string, f: Fetch): Promise<Player> {
  const r = await f(`${youTubeWatchUrl(id)}&hl=en`, { headers: { 'User-Agent': UA_WEB, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' } });
  if (!r.ok) throw new Error(`watch page ${r.status}`);
  const html = await r.text();
  const m = /ytInitialPlayerResponse\s*=\s*(\{[\s\S]+?\})\s*;\s*(?:var\s|<\/script>)/.exec(html);
  if (!m) throw new Error('player data not found on the watch page');
  return readPlayer(JSON.parse(m[1]));
}

async function downloadTrack(t: Track, f: Fetch): Promise<Cue[]> {
  const base = t.baseUrl.replace(/&fmt=\w+/, '');
  for (const url of [`${base}&fmt=json3`, base]) {
    const r = await f(url, { headers: { 'User-Agent': UA_WEB, 'Accept-Language': 'en-US,en;q=0.9' } });
    if (!r.ok) continue;
    const body = await r.text();
    if (!body.trim()) continue;
    try {
      const cues = body.trimStart().startsWith('{') ? parseJson3(body) : parseXml(body);
      if (cues.length) return cues;
    } catch { /* try the next format */ }
  }
  throw new Error('the caption track was empty or could not be downloaded');
}

async function oEmbed(id: string, f: Fetch) {
  const r = await f(`https://www.youtube.com/oembed?url=${encodeURIComponent(youTubeWatchUrl(id))}&format=json`, { headers: { 'User-Agent': UA_WEB } });
  if (r.status === 401 || r.status === 403 || r.status === 404) return { missing: true as const };
  if (!r.ok) throw new Error(`oEmbed ${r.status}`);
  const j: any = await r.json();
  return { missing: false as const, title: String(j.title || ''), author: String(j.author_name || '') };
}

export async function fetchYouTubeInfo(input: string, f: Fetch = fetch): Promise<YtInfo> {
  const id = parseYouTubeId(input);
  if (!id) throw new Error('That does not look like a YouTube link.');
  const info: YtInfo = { id, url: youTubeWatchUrl(id), title: 'YouTube video', author: '', thumb: youTubeThumb(id) };

  const meta = await oEmbed(id, f);
  if (meta.missing) throw new Error('YouTube says this video is private, removed or not embeddable, so it cannot be read.');
  info.title = meta.title || info.title;
  info.author = meta.author;

  let player: Player | undefined;
  const errs: string[] = [];
  for (const get of [playerViaInnertube, playerViaWatchPage]) {
    try {
      const p = await get(id, f);
      player ||= p;
      if (p.durationSec) info.durationSec ??= p.durationSec;
      if (p.tracks.length) { player = p; break; }
    } catch (e: any) { errs.push(e?.message || String(e)); }
  }

  if (!player) { info.transcriptError = `Could not reach YouTube for captions (${errs.join('; ')}).`; return info; }
  info.durationSec = player.durationSec ?? info.durationSec;
  const track = pickTrack(player.tracks);
  if (!track) {
    info.transcriptError = player.status && player.status !== 'OK' ? `YouTube returned "${player.reason || player.status}".` : 'This video has no captions.';
    return info;
  }
  try {
    let text = formatTranscript(await downloadTrack(track, f));
    if (text.length > MAX_TRANSCRIPT_CHARS) { text = text.slice(0, MAX_TRANSCRIPT_CHARS); info.truncated = true; }
    info.transcript = text;
    info.transcriptLang = track.languageCode;
    info.transcriptAuto = track.kind === 'asr';
  } catch (e: any) {
    info.transcriptError = e?.message || String(e);
  }
  return info;
}
