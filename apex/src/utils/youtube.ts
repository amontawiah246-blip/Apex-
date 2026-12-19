/** Shared (browser + server) helpers for YouTube links. */
const ID = /^[\w-]{11}$/;

/** Returns the 11-character video id from any common YouTube link shape, or null. */
export function parseYouTubeId(input: string): string | null {
  const s = (input || '').trim();
  if (ID.test(s)) return s;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./i, '').toLowerCase();
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] || null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname);
      id = m ? m[1] : null;
    }
  }
  return id && ID.test(id) ? id : null;
}

/** First YouTube link found inside free text (e.g. a pasted message), or null. */
export function findYouTubeUrl(text: string): string | null {
  const m = /https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/[^\s<>"')]+/i.exec(text || '');
  return m && parseYouTubeId(m[0]) ? m[0] : null;
}

export const youTubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const youTubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Above this length Gemini watching the video gets very expensive, so the transcript is used instead. */
export const MAX_NATIVE_VIDEO_SECONDS = 45 * 60;
