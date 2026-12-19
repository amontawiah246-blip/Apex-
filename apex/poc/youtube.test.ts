import assert from 'node:assert/strict';
import { parseYouTubeId, findYouTubeUrl } from '../src/utils/youtube';
import { fetchYouTubeInfo, formatTranscript, parseJson3, parseXml, pickTrack } from '../server/youtube';

// ---- link parsing
const id = 'dQw4w9WgXcQ';
for (const u of [
  `https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?t=42`, `https://m.youtube.com/watch?v=${id}&list=x`,
  `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}?si=a`, `https://www.youtube.com/embed/${id}`, `youtube.com/watch?v=${id}`, id,
]) assert.equal(parseYouTubeId(u), id, u);
for (const u of ['https://example.com/watch?v=' + id, 'https://www.youtube.com/', 'hello', 'https://youtu.be/short']) assert.equal(parseYouTubeId(u), null, u);
assert.equal(findYouTubeUrl(`please test this https://youtu.be/${id} thanks`), `https://youtu.be/${id}`);
assert.equal(findYouTubeUrl('no link here'), null);

// ---- caption parsing
const j3 = JSON.stringify({ events: [{ tStartMs: 0, segs: [{ utf8: 'Buy when' }, { utf8: ' RSI crosses 30' }] }, { tStartMs: 3000 }, { tStartMs: 30000, segs: [{ utf8: 'Stop loss below\nthe swing low' }] }] });
const cues = parseJson3(j3);
assert.equal(cues.length, 2);
assert.equal(formatTranscript(cues), '[0:00] Buy when RSI crosses 30\n[0:30] Stop loss below the swing low');
const xml = '<?xml version="1.0"?><transcript><text start="1.5" dur="2">Don&amp;#39;t chase &amp;amp; wait</text><text start="70" dur="1">second</text></transcript>';
assert.deepEqual(parseXml(xml).map((c) => c.start), [1.5, 70]);
assert.equal(parseXml(xml)[0].text, "Don't chase & wait");
assert.equal(pickTrack([{ baseUrl: 'a', languageCode: 'fr' }, { baseUrl: 'b', languageCode: 'en', kind: 'asr' }, { baseUrl: 'c', languageCode: 'en' }])?.baseUrl, 'c');
assert.equal(pickTrack([{ baseUrl: 'a', languageCode: 'es', kind: 'asr' }, { baseUrl: 'b', languageCode: 'de' }])?.baseUrl, 'b');

// ---- end to end with a mock YouTube
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const player = (tracks: unknown[], extra: object = {}) => ({ videoDetails: { title: 'T', author: 'A', lengthSeconds: '600' }, playabilityStatus: { status: 'OK' }, captions: tracks.length ? { playerCaptionsTracklistRenderer: { captionTracks: tracks } } : undefined, ...extra });
const mk = (opts: { oembed?: number; innertube?: () => Response; page?: string; caption?: () => Response }) => (async (input: any, init?: any) => {
  const u = String(input);
  if (u.includes('/oembed')) return opts.oembed === 404 ? new Response('', { status: 404 }) : json({ title: 'Gold scalping strategy', author_name: 'Trader Joe' });
  if (u.includes('/youtubei/v1/player')) return opts.innertube ? opts.innertube() : new Response('', { status: 403 });
  if (u.includes('/watch?v=')) return new Response(opts.page ?? '', { status: opts.page == null ? 500 : 200 });
  if (u.includes('timedtext')) return opts.caption ? opts.caption() : new Response('', { status: 404 });
  throw new Error('unexpected ' + u);
}) as typeof fetch;

const track = { baseUrl: 'https://www.youtube.com/api/timedtext?v=x&lang=en&fmt=srv3', languageCode: 'en', kind: 'asr' };

// 1) innertube works
let r = await fetchYouTubeInfo(`https://youtu.be/${id}`, mk({ innertube: () => json(player([track])), caption: () => new Response(j3) }));
assert.equal(r.title, 'Gold scalping strategy'); assert.equal(r.durationSec, 600); assert.equal(r.transcriptAuto, true);
assert.match(r.transcript!, /^\[0:00\] Buy when RSI crosses 30/);

// 2) innertube blocked, watch page works, caption comes back as XML
const page = `<script>var ytInitialPlayerResponse = ${JSON.stringify(player([{ ...track, kind: undefined }]))};var meta = 1;</script>`;
r = await fetchYouTubeInfo(id, mk({ page, caption: () => new Response(xml) }));
assert.ok(r.transcript && !r.transcriptError, 'watch-page fallback');

// 3) no captions -> still returns info, with a clear error
r = await fetchYouTubeInfo(id, mk({ innertube: () => json(player([])) }));
assert.equal(r.transcript, undefined); assert.match(r.transcriptError!, /no captions/);

// 4) YouTube unreachable for captions
r = await fetchYouTubeInfo(id, mk({}));
assert.match(r.transcriptError!, /Could not reach YouTube/);

// 5) private video / bad link
await assert.rejects(fetchYouTubeInfo(id, mk({ oembed: 404 })), /private/);
await assert.rejects(fetchYouTubeInfo('nope'), /does not look/);

// 6) long transcripts are capped
const many = JSON.stringify({ events: Array.from({ length: 6000 }, (_, i) => ({ tStartMs: i * 5000, segs: [{ utf8: 'word '.repeat(12) }] })) });
r = await fetchYouTubeInfo(id, mk({ innertube: () => json(player([track])), caption: () => new Response(many) }));
assert.equal(r.truncated, true); assert.ok(r.transcript!.length <= 45_000);

console.log('youtube tests passed');

// ---- how the attachment is shown to the model
import { composeContent, youtubeAttachment, canWatchNatively } from '../src/utils/attachments';
const withT = youtubeAttachment({ id, url: `https://www.youtube.com/watch?v=${id}`, title: 'Gold strat', author: 'Joe', thumb: '', durationSec: 600, transcript: '[0:00] buy the dip', transcriptAuto: true, transcriptLang: 'en' });
const noT = youtubeAttachment({ id, url: `https://www.youtube.com/watch?v=${id}`, title: 'No caps', author: '', thumb: '', durationSec: 7200, transcriptError: 'This video has no captions.' });
assert.match(composeContent('go', [withT]), /caption transcript[\s\S]*buy the dip/);
assert.match(composeContent('go', [withT], new Set([withT.id])), /You are given the video itself/);
assert.ok(!composeContent('go', [withT], new Set([withT.id])).includes('buy the dip'), 'no transcript when watching');
assert.match(composeContent('go', [noT]), /no transcript could be loaded[\s\S]*Do NOT guess/);
assert.equal(canWatchNatively(withT), true);
assert.equal(canWatchNatively({ ...withT, duration: 7200 }), false, 'long video with transcript -> transcript');
assert.equal(canWatchNatively(noT), true, 'long video without transcript -> watch anyway');
console.log('compose tests passed');
