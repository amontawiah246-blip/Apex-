/** Browser side of the AI proxy in server.ts. No keys ever live here. */
export type AiProvider = 'gemini' | 'nvidia' | 'groq' | 'bazaarlink';
export const AI_PROVIDERS: { id: AiProvider; label: string; secret: string }[] = [
  { id: 'gemini', label: 'Gemini', secret: 'GEMINI_API_KEY' },
  { id: 'nvidia', label: 'NVIDIA', secret: 'NVIDIA_API_KEY' },
  { id: 'groq', label: 'Groq', secret: 'GROQ_API_KEY' },
  { id: 'bazaarlink', label: 'BazaarLink', secret: 'BAZAARLINK_API_KEY' },
];

/** Models worth selecting first (known to work); falls back to the first model in the list. */
export const PREFERRED_MODELS: Partial<Record<AiProvider, RegExp>> = {
  groq: /^openai\/gpt-oss-120b$/,
  bazaarlink: /^deepseek-flash-free$/,
};
export const isAiProvider = (p: unknown): p is AiProvider => AI_PROVIDERS.some((x) => x.id === p);

export interface AiModel { id: string; name: string; free?: boolean; vision?: boolean; context?: number }
export interface AiFile { name: string; mime: string; data: string }
/** `videos` = YouTube URLs. Only the Gemini provider can watch them; the server ignores them for the others. */
export interface AiMsg { role: 'system' | 'user' | 'assistant'; content: string; images?: string[]; files?: AiFile[]; videos?: string[] }
export interface YouTubeInfo {
  id: string; url: string; title: string; author: string; thumb: string; durationSec?: number;
  transcript?: string; transcriptLang?: string; transcriptAuto?: boolean; truncated?: boolean; transcriptError?: string;
}

export async function fetchYouTube(url: string): Promise<YouTubeInfo> {
  const r = await fetch(`/api/ai/youtube?url=${encodeURIComponent(url)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Could not load that YouTube video (${r.status})`);
  return j as YouTubeInfo;
}
export interface VideoFrame { t: number; image: string }
/** Timestamped screenshots of a YouTube video, cut on the server, for models that cannot watch video. */
export async function fetchVideoFrames(url: string, signal?: AbortSignal): Promise<{ frames: VideoFrame[]; durationSec?: number }> {
  const r = await fetch(`/api/ai/youtube/frames?url=${encodeURIComponent(url)}`, { signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Could not capture frames (${r.status})`);
  return j as { frames: VideoFrame[]; durationSec?: number };
}
export type ProviderStatus = Record<AiProvider, boolean>;

export async function fetchProviders(): Promise<ProviderStatus> {
  const r = await fetch('/api/ai/providers');
  if (!r.ok) throw new Error('AI server not reachable. Run the app with `npm run dev` (server.ts).');
  return r.json();
}

export async function fetchModels(provider: AiProvider): Promise<AiModel[]> {
  const r = await fetch(`/api/ai/models?provider=${provider}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Could not load ${provider} models (${r.status})`);
  return j.models as AiModel[];
}

export async function streamChat(opts: {
  provider: AiProvider; model: string; messages: AiMsg[]; signal?: AbortSignal; onDelta: (t: string) => void;
}): Promise<void> {
  const r = await fetch('/api/ai/chat', {
    method: 'POST',
    signal: opts.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: opts.provider, model: opts.model, messages: opts.messages }),
  });
  if (!r.ok || !r.body) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `AI request failed (${r.status})`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 2);
      if (!line.startsWith('data:')) continue;
      const p = line.slice(5).trim();
      if (p === '[DONE]') return;
      const j = JSON.parse(p);
      if (j.error) throw new Error(j.error);
      if (j.t) opts.onDelta(j.t);
    }
  }
}
