/**
 * ApexChart server.
 *  - Serves the Vite app (dev: middleware mode, prod: ./dist).
 *  - Proxies AI calls so API keys never reach the browser.
 *
 * Keys come from environment variables. In AI Studio, add them in the Secrets panel:
 *   GEMINI_API_KEY      (injected by AI Studio)
 *   NVIDIA_API_KEY      (your NVIDIA build.nvidia.com key, starts with nvapi-)
 *   GROQ_API_KEY        (your Groq key from console.groq.com, starts with gsk_)
 *   BAZAARLINK_API_KEY  (your BazaarLink key, starts with sk-bl-)
 * Optional: BAZAARLINK_BASE_URL (default https://api.bazaarlink.ai/v1)
 */
import express from 'express';
import { mountSync } from './serverSync';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { fetchYouTubeInfo } from './server/youtube';
import { fetchYouTubeFrames } from './server/videoFrames';
import { dukascopyCandles } from './server/dukascopy';
import { mountBrokers } from './server/brokers';
import { mountBybit } from './server/bybit';
import { parseYouTubeId, youTubeWatchUrl } from './src/utils/youtube';

dotenv.config();

type Provider = 'gemini' | 'nvidia' | 'groq' | 'bazaarlink';
type CompatProvider = Exclude<Provider, 'gemini'>;
const PROVIDERS: Provider[] = ['gemini', 'nvidia', 'groq', 'bazaarlink'];
interface ChatFile { name: string; mime: string; data: string }
interface ChatMsg { role: 'system' | 'user' | 'assistant'; content: string; images?: string[]; files?: ChatFile[]; videos?: string[] }
interface ModelInfo { id: string; name: string; free?: boolean; vision?: boolean; context?: number }

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const KEY_ENV: Record<Provider, string> = {
  gemini: 'GEMINI_API_KEY',
  nvidia: 'NVIDIA_API_KEY',
  groq: 'GROQ_API_KEY',
  bazaarlink: 'BAZAARLINK_API_KEY',
};
const key = (p: Provider) => process.env[KEY_ENV[p]]?.trim() || '';
const isReal = (k: string) => !!k && !/^MY_|^YOUR_|^TODO/i.test(k);
const configured = (p: Provider) => isReal(key(p));

const BASE: Record<CompatProvider, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  bazaarlink: (process.env.BAZAARLINK_BASE_URL || 'https://api.bazaarlink.ai/v1').trim().replace(/\/+$/, ''),
};

const app = express();
app.use(express.json({ limit: '60mb' })); // chat requests can carry images, video frames and PDFs
mountSync(app); // /api/sync/*: saves workspace, screenshots and chats in the database

app.get('/api/dukascopy/candles', dukascopyCandles); // backtesting history only
mountBybit(app); // /api/bybit/*: public Bybit market data fallback (no key)
mountBrokers(app); // /api/broker/*: live Pepperstone, IC Markets and FXCM feeds (credentials stay here)
app.get('/api/ai/providers', (_req, res) => {
  res.json({ gemini: configured('gemini'), nvidia: configured('nvidia'), groq: configured('groq'), bazaarlink: configured('bazaarlink') });
});

// ---------- YouTube: title + transcript (the browser cannot read YouTube directly) ----------
app.get('/api/ai/youtube', async (req, res) => {
  try {
    res.json(await fetchYouTubeInfo(String(req.query.url || '')));
  } catch (e: any) {
    res.status(e?.message?.includes('does not look') ? 400 : 502).json({ error: e?.cause?.message ? `${e.message} (${e.cause.message})` : e?.message || String(e) });
  }
});

// ---------- YouTube: frames, so models that cannot watch video can still see the screen ----------
// Downloads a small copy with yt-dlp and cuts timestamped JPEG frames with ffmpeg (see server/videoFrames.ts).
app.get('/api/ai/youtube/frames', async (req, res) => {
  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  try {
    const max = Number(req.query.max);
    res.json(await fetchYouTubeFrames(String(req.query.url || ''), { maxFrames: Number.isFinite(max) && max > 0 ? max : undefined, signal: ctrl.signal }));
  } catch (e: any) {
    if (ctrl.signal.aborted) return;
    const msg: string = e?.message || String(e);
    res.status(/does not look/.test(msg) ? 400 : /already capturing/.test(msg) ? 429 : 502).json({ error: msg });
  }
});

// ---------- model listing ----------
const NVIDIA_SKIP = /embed|rerank|retriev|guard|reward|safety|parse|ocr|clip|tts|asr|whisper|riva|stable|sdxl|flux|cosmos|molmim|diffusion|segment|nvclip|audio|speech|translate|fuyu|kosmos|deplot|bge|arctic-embed|snowflake/i;
const NVIDIA_VISION = /vision|-vl|vl-|neva|paligemma|pixtral|llama-3\.2-(11|90)b|phi-3(\.5)?-vision|phi-4-multimodal|gemma-3-(4|12|27)b|llama-4/i;

// Groq also hosts speech/safety models that cannot chat.
const GROQ_SKIP = /whisper|tts|playai|guard|embed|orpheus/i;
const GROQ_VISION = /llama-4|vision|-vl\b/i;
const num = (v: unknown) => (v === undefined || v === null || v === '' ? NaN : Number(v));

async function listModels(p: Provider): Promise<ModelInfo[]> {
  if (!configured(p)) throw new Error(`${KEY_ENV[p]} is not set. Add it in AI Studio → Secrets, then reload.`);
  if (p === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: key(p) });
    const out: ModelInfo[] = [];
    const pager: any = await ai.models.list();
    for await (const m of pager) {
      const actions: string[] = m.supportedActions || [];
      if (actions.length && !actions.includes('generateContent')) continue;
      const id = String(m.name || '').replace(/^models\//, '');
      if (!id || /embed|imagen|veo|tts|aqa|image-generation|live|native-audio/i.test(id)) continue;
      out.push({ id, name: m.displayName || id, vision: true, context: m.inputTokenLimit });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  const r = await fetch(`${BASE[p]}/models`, { headers: { Authorization: `Bearer ${key(p)}` } });
  if (!r.ok) throw new Error(`${p} model list failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const j: any = await r.json();
  const data: any[] = Array.isArray(j) ? j : j.data || [];
  if (p === 'groq') {
    return data
      .filter((m) => m.active !== false && !GROQ_SKIP.test(String(m.id)))
      .map((m): ModelInfo => ({
        id: String(m.id),
        name: String(m.id),
        vision: GROQ_VISION.test(String(m.id)),
        context: m.context_window,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }
  if (p === 'bazaarlink') {
    // The catalog is OpenAI-shaped plus pricing/capability fields whose exact names are not documented,
    // so every field is read defensively and anything unknown is simply left unset.
    const isFree = (m: any) => {
      const id = String(m.id);
      if (/free/i.test(id)) return true;
      const pr = num(m.pricing?.prompt ?? m.pricing?.input), co = num(m.pricing?.completion ?? m.pricing?.output);
      return pr === 0 && co === 0;
    };
    const hasImage = (m: any) => {
      const mods = m.architecture?.input_modalities ?? m.input_modalities ?? m.modalities?.input ?? m.capabilities?.input;
      if (Array.isArray(mods)) return mods.some((x: string) => /image|vision/i.test(x));
      return !!(m.supports_vision ?? m.vision ?? m.capabilities?.vision);
    };
    return data
      .filter((m) => m?.id)
      .filter((m) => {
        const out = m.architecture?.output_modalities ?? m.output_modalities;
        return !Array.isArray(out) || out.includes('text');
      })
      .map((m): ModelInfo => ({
        id: String(m.id),
        name: m.name || String(m.id),
        free: isFree(m),
        vision: hasImage(m),
        context: m.context_length ?? m.context_window,
      }))
      .sort((a, b) => Number(!!b.free) - Number(!!a.free) || a.name.localeCompare(b.name));
  }
  // NVIDIA: the API does not say which models are free, so everything chat-capable is listed.
  return data
    .map((m) => String(m.id))
    .filter((id) => !NVIDIA_SKIP.test(id))
    .map((id): ModelInfo => ({ id, name: id, vision: NVIDIA_VISION.test(id) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

app.get('/api/ai/models', async (req, res) => {
  const p = String(req.query.provider || '') as Provider;
  if (!PROVIDERS.includes(p)) return res.status(400).json({ error: 'Unknown provider' });
  try {
    res.json({ models: await listModels(p) });
  } catch (e: any) {
    res.status(502).json({ error: e?.message || String(e) });
  }
});

// ---------- streaming chat (normalised to SSE: {"t":"text"} ... [DONE]) ----------
function toOpenAi(messages: ChatMsg[]) {
  return messages.map((m) => {
    const imgs = m.role === 'user' ? m.images || [] : [];
    // PDFs are only read by Gemini (handled in its own branch); the OpenAI-style providers get text and images.
    if (imgs.length) {
      return {
        role: m.role,
        content: [
          { type: 'text', text: m.content },
          ...imgs.map((url) => ({ type: 'image_url', image_url: { url } })),
        ],
      };
    }
    return { role: m.role, content: m.content };
  });
}

function dataUrlParts(url: string) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(url);
  return m ? { mimeType: m[1], data: m[2] } : null;
}

app.post('/api/ai/chat', async (req, res) => {
  const { provider, model, messages } = req.body as { provider: Provider; model: string; messages: ChatMsg[] };
  if (!provider || !model || !Array.isArray(messages)) return res.status(400).json({ error: 'provider, model and messages are required' });
  if (!PROVIDERS.includes(provider)) return res.status(400).json({ error: 'Unknown provider' });
  if (!configured(provider)) return res.status(400).json({ error: `${KEY_ENV[provider]} is not set in AI Studio Secrets.` });

  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);

  try {
    if (provider === 'gemini') {
      const ai = new GoogleGenAI({ apiKey: key(provider) });
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const contents = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [
            // Gemini can watch public YouTube videos natively (picture and audio). Video goes before the text.
            ...(m.role === 'user' ? (m.videos || []).map(parseYouTubeId).filter(Boolean).map((id) => ({ fileData: { fileUri: youTubeWatchUrl(id!) } })) : []),
            { text: m.content },
            ...(m.images || []).map(dataUrlParts).filter(Boolean).map((p) => ({ inlineData: p! })),
            ...(m.files || []).map((f) => dataUrlParts(f.data)).filter(Boolean).map((p) => ({ inlineData: p! })),
          ],
        }));
      const stream: any = await ai.models.generateContentStream({
        model,
        contents,
        config: { systemInstruction: system || undefined, abortSignal: ctrl.signal },
      });
      for await (const chunk of stream) {
        const t = chunk.text;
        if (t) send({ t });
      }
    } else {
      const r = await fetch(`${BASE[provider as CompatProvider]}/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          Authorization: `Bearer ${key(provider)}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({ model, messages: toOpenAi(messages), stream: true, temperature: 0.3, max_tokens: 6000 }),
      });
      if (!r.ok || !r.body) {
        let detail = (await r.text()).slice(0, 400);
        try { detail = JSON.parse(detail)?.error?.message || JSON.parse(detail)?.detail || detail; } catch { /* keep raw */ }
        throw new Error(`${provider} ${r.status}: ${detail}`);
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const j = JSON.parse(payload);
            if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
            const t = j.choices?.[0]?.delta?.content;
            if (t) send({ t });
          } catch (e: any) {
            if (e?.message && !(e instanceof SyntaxError)) throw e;
          }
        }
      }
    }
    res.write('data: [DONE]\n\n');
  } catch (e: any) {
    if (!ctrl.signal.aborted) send({ error: e?.cause?.message ? `${e.message} (${e.cause.message})` : e?.message || String(e) });
  } finally {
    res.end();
  }
});

// ---------- static / vite ----------
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.join(__dirname, 'dist');
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.listen(PORT, '0.0.0.0', () => console.log(`ApexChart on http://0.0.0.0:${PORT}`));
}
start();
