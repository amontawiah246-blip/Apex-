import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle, ArrowLeft, ArrowUp, Camera, Check, ChevronDown, Code2, Compass, Copy, FileText, History as HistoryIcon,
  Image as ImageIcon, Loader2, Paperclip, Pencil, Play, Plus, RefreshCw, RotateCcw, Search, Sparkles, Square, SquarePen,
  Trash2, Video, X, FlaskConical, Youtube, SlidersHorizontal, ChevronUp, Database,
} from 'lucide-react';
import type { PineExecutionResult, StrategyTesterSettings } from '../../types/trading';
import {
  AI_PROVIDERS, PREFERRED_MODELS, fetchModels, fetchProviders, fetchVideoFrames, fetchYouTube, isAiProvider, streamChat,
  type AiModel, type AiMsg, type AiProvider, type ProviderStatus,
} from '../../services/aiClient';
import { PINE_SYSTEM_PROMPT, VIDEO_RULES_BACKTEST, VIDEO_RULES_INDICATOR, describeRun, extractPine } from '../../engine/pineAi';
import { findYouTubeUrl, parseYouTubeId } from '../../utils/youtube';
import { libraryBudget, lookupLibrary, type LibraryScript } from '../../engine/libraryContext';
import { BACKTEST_SYSTEM_PROMPT, STRATEGY_BRIEF_SYSTEM, applyStrategySettings, describeBacktest, extraStats, strategyBriefPrompt } from '../../engine/strategyTools';
import { EquitySpark, StatGrid, fmtNum, fmtSigned } from '../ui/BacktestStats';
import { HistoryDataSheet } from './HistoryDataSheet';
import { TesterTargetPicker, useStoredMarkets, useTesterTarget } from './TesterTargetPicker';
import { marketLabel, marketTicker } from '../../utils/marketCatalog';
import { tfById } from '../../utils/timeframes';
import type { StoredMarket } from '../../services/historyStore';
import { compressImage } from '../../utils/imageStore';
import {
  MAX_ATTACHMENTS, canWatchNatively, composeContent, fmtDuration, frameImages, humanSize, processFile, youtubeAttachment, type Attachment,
} from '../../utils/attachments';
import {
  clearChats, deleteChat, listChats, loadChat, renameChat, saveChat, type ChatMeta, type ChatRecord,
} from '../../services/chatHistory';

interface Props {
  open: boolean;
  onClose: () => void;
  scriptName: string;
  /** Current editor code (read at send time through the ref-backed getter). */
  getCode: () => string;
  getChartContext: () => string;
  capturePng: () => string | null;
  /** Writes code to the editor, puts it on the chart and resolves with the engine's result. */
  applyAndRun: (code: string) => Promise<PineExecutionResult | null>;
  /** Saves the finished indicator to the Explore library. */
  onSendToExplore?: (p: { name: string; code: string; description: string; screenshot: string | null }) => Promise<void>;
  /** 'backtest' turns this chat into the strategy tester. Missing means the indicator builder. */
  mode?: 'indicator' | 'backtest';
  /** Test settings shown and edited in backtest mode. */
  strategySettings?: StrategyTesterSettings;
  onUpdateStrategySettings?: (s: StrategyTesterSettings) => void;
  /** What the chart currently holds, so results can say what they were tested on. */
  getBarInfo?: () => { bars: number; first?: number; last?: number; symbol: string; timeframe: string };
  /** Backtest mode: describes the downloaded data the AI may use (what is being tested and what request.security can read). */
  getTestContext?: () => Promise<string>;
  /** The scripts saved in Explore. The AI builds from these and the chat tells the trader what was and was not found. */
  getLibrary?: () => LibraryScript[];
  /** Saves the tested strategy and its results to Explore. */
  onSaveBacktest?: (p: { name: string; code: string; description: string; screenshot: string | null; result: PineExecutionResult }) => Promise<void>;
}

interface ChatItem {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** Status rows are fed back to the model but shown as small notes. */
  status?: 'ok' | 'error' | 'info';
  attachments?: Attachment[];
}

const LS_SEL = 'apex.ai.selection';
const LS_OPTS = 'apex.ai.options';
const MAX_FIX_ROUNDS = 3;
let uid = Date.now();
const newChatId = () => `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const nameOf = (code: string) => /(?:indicator|strategy)\s*\(\s*(?:title\s*=\s*)?["']([^"']+)["']/.exec(code)?.[1]?.trim() || '';
const isPineCode = (c: string) => /\/\/\s*@version|^\s*(indicator|strategy)\s*\(/m.test(c);

function loadSel(): { provider: AiProvider; model: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LS_SEL) || 'null');
    return v && isAiProvider(v.provider) ? v : null; // drops selections saved for a removed provider (e.g. OpenRouter)
  } catch { return null; }
}

/** Split a message into text and fenced code parts (an unclosed fence counts as code while streaming). */
function splitParts(text: string): { code: boolean; body: string }[] {
  const parts: { code: boolean; body: string }[] = [];
  const re = /```[^\n]*\n?/g;
  let pos = 0;
  let inCode = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const chunk = text.slice(pos, m.index);
    if (chunk) parts.push({ code: inCode, body: chunk });
    inCode = !inCode;
    pos = m.index + m[0].length;
  }
  const rest = text.slice(pos);
  if (rest || !parts.length) parts.push({ code: inCode, body: rest });
  return parts;
}

const CodeCard: React.FC<{ body: string; live: boolean; onApply?: (code: string) => void }> = ({ body, live, onApply }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const lines = body.trimEnd().split('\n').length;
  return (
    <div className="my-2 overflow-hidden rounded-xl border border-line bg-fill">
      <div className="flex items-center gap-2 px-3 py-2 text-[12.5px] font-semibold text-ink-2">
        <Code2 className="h-4 w-4" />
        <button type="button" className="flex-1 text-left" onClick={() => setOpen((v) => !v)}>
          Pine script · {lines} lines {live && <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />}
        </button>
        {onApply && !live && isPineCode(body) && (
          <button type="button" aria-label="Apply to chart" className="flex items-center gap-1 rounded-lg bg-accent/10 px-2 py-1 text-[12px] font-semibold text-accent active:scale-95" onClick={() => onApply(body.trim() + '\n')}>
            <Play className="h-3.5 w-3.5" fill="currentColor" /> Apply
          </button>
        )}
        <button
          type="button"
          aria-label="Copy code"
          className="rounded-lg p-1.5 active:scale-90"
          onClick={() => { navigator.clipboard?.writeText(body.trim() + '\n'); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
        >
          {copied ? <Check className="h-4 w-4 text-[#089981]" /> : <Copy className="h-4 w-4" />}
        </button>
        <button type="button" aria-label="Toggle code" className="rounded-lg p-1.5" onClick={() => setOpen((v) => !v)}>
          <ChevronDown className={`h-4 w-4 transition-transform ${open || live ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {(open || live) && (
        <pre className="max-h-64 overflow-auto border-t border-line px-3 py-2 font-mono text-[12px] leading-5 text-ink">{body}</pre>
      )}
    </div>
  );
};

const YoutubeChip: React.FC<{ a: Attachment; onRemove?: () => void }> = ({ a, onRemove }) => (
  <div className="relative">
    <div className="flex h-16 w-[230px] max-w-full items-center gap-2 overflow-hidden rounded-xl bg-surface pr-2.5 text-ink">
      <div className="relative h-16 w-24 shrink-0 bg-fill">
        {a.thumb && <img src={a.thumb} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />}
        <span className="absolute inset-0 flex items-center justify-center bg-black/25"><Youtube className="h-6 w-6 text-white" /></span>
      </div>
      <span className="min-w-0">
        <span className="block truncate text-[12px] font-semibold">{a.name}</span>
        <span className="block truncate text-[10.5px] text-ink-3">{a.duration ? `${fmtDuration(a.duration)} · ` : ''}{a.transcript ? 'transcript ✓' : 'no transcript'}</span>
      </span>
    </div>
    {onRemove && <button type="button" aria-label={`Remove ${a.name}`} onClick={onRemove} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-surface shadow"><X className="h-3 w-3" /></button>}
  </div>
);

const AttachmentStrip: React.FC<{ items: Attachment[] }> = ({ items }) => (
  <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
    {items.map((a) =>
      a.kind === 'youtube' ? (
        <YoutubeChip key={a.id} a={a} />
      ) : a.thumb ? (
        <div key={a.id} className="relative h-24 w-24 overflow-hidden rounded-xl bg-fill">
          <img src={a.thumb} alt={a.name} className="h-full w-full object-cover" />
          {a.kind === 'video' && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/25"><Play className="h-6 w-6 text-white" fill="currentColor" /></span>
          )}
        </div>
      ) : (
        <div key={a.id} className="flex max-w-[200px] items-center gap-2 rounded-xl bg-fill px-2.5 py-2 text-ink">
          <FileText className="h-5 w-5 shrink-0 text-accent" />
          <span className="min-w-0"><span className="block truncate text-[12.5px] font-semibold">{a.name}</span><span className="block text-[11px] text-ink-3">{humanSize(a.size)}</span></span>
        </div>
      ),
    )}
  </div>
);

const Bubble: React.FC<{ item: ChatItem; live: boolean; onApply?: (code: string) => void }> = ({ item, live, onApply }) => {
  if (item.role === 'user' && item.status) {
    const color = item.status === 'error' ? 'text-[#F23645]' : item.status === 'ok' ? 'text-[#089981]' : 'text-ink-2';
    return (
      <div className={`mx-auto my-1 flex max-w-[92%] items-start gap-1.5 rounded-xl bg-fill px-3 py-2 text-[12px] leading-5 ${color}`}>
        {item.status === 'error' ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : item.status === 'ok' ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : null}
        <span className="whitespace-pre-wrap break-words">{item.text}</span>
      </div>
    );
  }
  if (item.role === 'user') {
    return (
      <div className="my-2 flex flex-col items-end">
        {!!item.attachments?.length && <AttachmentStrip items={item.attachments} />}
        {item.text && <div className="max-w-[86%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5 text-[15px] leading-6 text-white">{item.text}</div>}
      </div>
    );
  }
  const parts = splitParts(item.text);
  return (
    <div className="my-2 max-w-[94%] text-[15px] leading-6 text-ink">
      {parts.map((p, i) =>
        p.code ? (
          <CodeCard key={i} body={p.body} live={live && i === parts.length - 1} onApply={onApply} />
        ) : (
          <div key={i} className="whitespace-pre-wrap break-words">{p.body.trim() ? p.body : ''}</div>
        ),
      )}
      {!item.text && live && <Loader2 className="h-4 w-4 animate-spin text-ink-3" />}
    </div>
  );
};

function groupLabel(ts: number): string {
  const d = new Date(ts);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const day = 86400000;
  if (ts >= start.getTime()) return 'Today';
  if (ts >= start.getTime() - day) return 'Yesterday';
  if (ts >= start.getTime() - 6 * day) return 'Previous 7 days';
  if (d.getFullYear() === new Date().getFullYear()) return d.toLocaleDateString(undefined, { month: 'long' });
  return String(d.getFullYear());
}

const shortModelName = (name: string) => name.replace(/\s*\(free\)\s*$/i, '').replace(/^[^:]{2,24}:\s*/, '');

const DEFAULT_TEST: StrategyTesterSettings = {
  initialCapital: 10000, orderSizeType: 'percent_equity', orderSizeValue: 10, leverage: 1,
  commissionType: 'percent', commissionValue: 0.05, slippageTicks: 1, limitFillMode: 'touch', decideOnBarClose: true,
};

const SettingField: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="flex min-w-0 flex-col gap-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-3">
    {label}
    {children}
  </label>
);
const fieldCls = 'w-full rounded-lg bg-fill px-2.5 py-2 text-[14px] font-medium normal-case tracking-normal text-ink outline-none focus:ring-2 focus:ring-accent/50';

export const PineAiChat: React.FC<Props> = ({
  open, onClose, scriptName, getCode, getChartContext, capturePng, applyAndRun, onSendToExplore,
  mode = 'indicator', strategySettings, onUpdateStrategySettings, getBarInfo, getTestContext, onSaveBacktest, getLibrary,
}) => {
  const isBt = mode === 'backtest';
  const testCtxRef = useRef('');
  /** Explore library block for the current turn (see engine/libraryContext.ts) and the last notice shown, so repeats stay quiet. */
  const libBlockRef = useRef('');
  const libNoticeRef = useRef('');
  const [dataOpen, setDataOpen] = useState(false);
  const [histOpen, setHistOpen] = useState(false);
  const [histMarket, setHistMarket] = useState<StoredMarket | undefined>(undefined);
  const markets = useStoredMarkets();
  const [target, setTarget] = useTesterTarget(markets);
  const testSettings = strategySettings ?? DEFAULT_TEST;
  const [lastResult, setLastResult] = useState<PineExecutionResult | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<ProviderStatus | null>(null);
  const [provErr, setProvErr] = useState<string | null>(null);
  const [models, setModels] = useState<Partial<Record<AiProvider, AiModel[]>>>({});
  const [modelErr, setModelErr] = useState<Partial<Record<AiProvider, string>>>({});
  const [loadingModels, setLoadingModels] = useState<Partial<Record<AiProvider, boolean>>>({});
  const [sel, setSel] = useState<{ provider: AiProvider; model: string } | null>(loadSel);
  const [menu, setMenu] = useState<null | 'plus' | 'model'>(null);
  const [tab, setTab] = useState<AiProvider>(sel?.provider || 'gemini');
  const [query, setQuery] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [opts, setOpts] = useState<{ autoFix: boolean; screenshot: boolean }>(() => {
    try { return { autoFix: true, screenshot: false, ...JSON.parse(localStorage.getItem(LS_OPTS) || '{}') }; } catch { return { autoFix: true, screenshot: false }; }
  });
  const [canPublish, setCanPublish] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // attachments waiting to be sent
  const [pending, setPending] = useState<Attachment[]>([]);
  const [ytOpen, setYtOpen] = useState(false);
  const [ytUrl, setYtUrl] = useState('');
  const [processing, setProcessing] = useState(0);
  const [attachErr, setAttachErr] = useState<string | null>(null);

  // history
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<ChatMeta[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [chatTitle, setChatTitle] = useState('');
  const [lastGoodCode, setLastGoodCode] = useState('');

  const chatIdRef = useRef<string | null>(null);
  const createdRef = useRef(0);
  const titleRef = useRef('');
  const lastGoodRef = useRef<{ code: string; name: string; thumb?: string }>({ code: '', name: '' });
  const lastSummaryRef = useRef('');
  const abortRef = useRef<AbortController | null>(null);
  const itemsRef = useRef<ChatItem[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const imgInput = useRef<HTMLInputElement>(null);
  const camInput = useRef<HTMLInputElement>(null);
  const vidInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** YouTube attachments Gemini should watch right now: only in the turn they were attached, first round, to keep token use sane. */
  const watchRef = useRef<Set<string>>(new Set());
  const framesRef = useRef<Set<string>>(new Set()); // YouTube attachments whose screenshots go to the model this turn
  const countRef = useRef(0); // attachments pending or being processed
  const modelRef = useRef(sel);
  itemsRef.current = items;
  modelRef.current = sel;

  useEffect(() => { try { localStorage.setItem(LS_OPTS, JSON.stringify(opts)); } catch { /* ignore */ } }, [opts]);
  useEffect(() => { if (sel) try { localStorage.setItem(LS_SEL, JSON.stringify(sel)); } catch { /* ignore */ } }, [sel]);

  const loadModels = useCallback(async (p: AiProvider) => {
    setLoadingModels((s) => ({ ...s, [p]: true }));
    setModelErr((s) => ({ ...s, [p]: undefined }));
    try {
      const list = await fetchModels(p);
      setModels((s) => ({ ...s, [p]: list }));
    } catch (e: any) {
      setModelErr((s) => ({ ...s, [p]: e?.message || String(e) }));
    } finally {
      setLoadingModels((s) => ({ ...s, [p]: false }));
    }
  }, []);

  // On open: ask the server which keys exist, then list the models of every connected provider automatically.
  useEffect(() => {
    if (!open) return;
    let dead = false;
    setProvErr(null);
    fetchProviders()
      .then((st) => {
        if (dead) return;
        setProviders(st);
        (Object.keys(st) as AiProvider[]).forEach((p) => { if (st[p]) loadModels(p); });
        setSel((cur) => {
          if (cur && st[cur.provider]) return cur;
          const first = (['groq', 'bazaarlink', 'nvidia', 'gemini'] as AiProvider[]).find((p) => st[p]);
          return first ? { provider: first, model: '' } : null;
        });
      })
      .catch((e) => !dead && setProvErr(e?.message || String(e)));
    return () => { dead = true; };
  }, [open, loadModels]);

  // Pick a sensible default model once a provider's list arrives.
  useEffect(() => {
    if (!sel || sel.model) return;
    const list = models[sel.provider];
    if (!list?.length) return;
    const pref = (PREFERRED_MODELS[sel.provider] && list.find((m) => PREFERRED_MODELS[sel.provider]!.test(m.id))) || list.find((m) => m.free) || list.find((m) => /gemini-(2\.5|3).*flash|llama-3\.3|qwen.*coder/i.test(m.id)) || list[0];
    setSel({ provider: sel.provider, model: pref.id });
  }, [models, sel]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }); }, [items]);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { if (!open) { setMenu(null); setHistoryOpen(false); } }, [open]);

  const refreshHistory = useCallback(async () => setHistory(await listChats()), []);
  useEffect(() => { if (historyOpen) refreshHistory(); }, [historyOpen, refreshHistory]);

  const currentModel = useMemo(() => (sel ? models[sel.provider]?.find((m) => m.id === sel.model) : undefined), [sel, models]);
  const anyConnected = !!providers && Object.values(providers).some(Boolean);

  // ---------- persistence ----------
  const persist = useCallback(() => {
    const its = itemsRef.current;
    if (!its.length) return;
    if (!chatIdRef.current) { chatIdRef.current = newChatId(); createdRef.current = Date.now(); }
    if (!titleRef.current) {
      const first = its.find((i) => i.role === 'user' && !i.status);
      const t = (first?.text || first?.attachments?.[0]?.name || 'New chat').replace(/\s+/g, ' ').trim();
      titleRef.current = t.length > 52 ? `${t.slice(0, 50)}…` : t;
      setChatTitle(titleRef.current);
    }
    const lg = lastGoodRef.current;
    const rec: ChatRecord = {
      id: chatIdRef.current,
      title: titleRef.current,
      createdAt: createdRef.current,
      updatedAt: Date.now(),
      items: its.map((i) => ({ id: i.id, role: i.role, text: i.text, status: i.status, attachments: i.attachments })),
      scriptName: lg.name || undefined,
      code: lg.code || undefined,
      thumb: lg.thumb,
      model: modelRef.current?.model ? modelRef.current : undefined,
      mode,
    };
    void saveChat(rec);
  }, [mode]);

  const resetChat = () => {
    abortRef.current?.abort();
    chatIdRef.current = null;
    titleRef.current = '';
    createdRef.current = 0;
    lastGoodRef.current = { code: '', name: '' };
    lastSummaryRef.current = '';
    itemsRef.current = [];
    setItems([]);
    setPending([]);
    countRef.current = 0;
    setAttachErr(null);
    setCanPublish(false);
    setLastResult(null);
    setSaved(false);
    setStatsOpen(false);
    setChatTitle('');
    setLastGoodCode('');
    setInput('');
  };

  const newChat = () => { if (busy) return; resetChat(); setHistoryOpen(false); setMenu(null); };

  const openChat = async (id: string) => {
    if (busy) return;
    const rec = await loadChat(id);
    if (!rec) return;
    resetChat();
    chatIdRef.current = rec.id;
    createdRef.current = rec.createdAt;
    titleRef.current = rec.title;
    lastGoodRef.current = { code: rec.code || '', name: rec.scriptName || '', thumb: rec.thumb };
    uid = Math.max(uid, ...rec.items.map((i) => i.id), 0) + 1;
    const its: ChatItem[] = rec.items.map((i) => ({ ...i }));
    itemsRef.current = its;
    setItems(its);
    setChatTitle(rec.title);
    setLastGoodCode(rec.code || '');
    setCanPublish(!!rec.code);
    setHistoryOpen(false);
  };

  const removeChat = async (id: string) => {
    if (confirmDel !== id) { setConfirmDel(id); setTimeout(() => setConfirmDel((c) => (c === id ? null : c)), 2500); return; }
    await deleteChat(id);
    setConfirmDel(null);
    if (chatIdRef.current === id) resetChat();
    refreshHistory();
  };

  const renameItem = async (m: ChatMeta) => {
    const t = window.prompt('Rename chat', m.title);
    if (t == null) return;
    await renameChat(m.id, t);
    if (chatIdRef.current === m.id) { titleRef.current = t.trim() || titleRef.current; setChatTitle(titleRef.current); }
    refreshHistory();
  };

  const clearAll = async () => {
    if (!window.confirm('Delete all Pine AI chats on this device?')) return;
    await clearChats();
    resetChat();
    refreshHistory();
  };

  // ---------- attachments ----------
  const addFiles = async (files: FileList | File[] | null | undefined) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    setAttachErr(null);
    setMenu(null);
    for (const f of list) {
      if (countRef.current >= MAX_ATTACHMENTS) { setAttachErr(`Up to ${MAX_ATTACHMENTS} attachments per message.`); break; }
      countRef.current++;
      setProcessing((n) => n + 1);
      try {
        const att = await processFile(f);
        setPending((p) => [...p, att]);
      } catch (e: any) {
        countRef.current--;
        setAttachErr(e?.message || String(e));
      } finally {
        setProcessing((n) => n - 1);
      }
    }
  };
  /** Loads a YouTube link (title + captions, via the server) and adds it as an attachment. Returns true on success. */
  const addYoutube = async (url: string): Promise<boolean> => {
    const id = parseYouTubeId(url);
    if (!id) { setAttachErr('That does not look like a YouTube link.'); return false; }
    if (pending.some((a) => a.videoId === id)) { setYtOpen(false); setYtUrl(''); return true; }
    if (countRef.current >= MAX_ATTACHMENTS) { setAttachErr(`Up to ${MAX_ATTACHMENTS} attachments per message.`); return false; }
    setAttachErr(null);
    setMenu(null);
    countRef.current++;
    setProcessing((n) => n + 1);
    try {
      const att = youtubeAttachment(await fetchYouTube(url));
      setPending((p) => [...p, att]);
      setYtOpen(false);
      setYtUrl('');
      return true;
    } catch (e: any) {
      countRef.current--;
      setAttachErr(e?.message || String(e));
      return false;
    } finally {
      setProcessing((n) => n - 1);
    }
  };
  const removePending = (id: string) => { setPending((p) => p.filter((a) => a.id !== id)); countRef.current = Math.max(0, countRef.current - 1); };

  // ---------- model calls ----------
  const buildMessages = (extraImages?: string[]): AiMsg[] => {
    const testBlock = isBt
      ? `\n\nTEST SETTINGS (write these into strategy(...)): initial_capital=${testSettings.initialCapital}, default_qty_type=${testSettings.orderSizeType === 'cash' ? 'strategy.cash' : testSettings.orderSizeType === 'qty' ? 'strategy.fixed' : 'strategy.percent_of_equity'}, default_qty_value=${testSettings.orderSizeValue}, commission_type=${testSettings.commissionType === 'percent' ? 'strategy.commission.percent' : testSettings.commissionType === 'fixed' ? 'strategy.commission.cash_per_order' : 'strategy.commission.cash_per_contract'}, commission_value=${testSettings.commissionValue}, slippage=${testSettings.slippageTicks}.`
      : '';
    const system = `${isBt ? BACKTEST_SYSTEM_PROMPT : PINE_SYSTEM_PROMPT}${itemsRef.current.some((i) => i.attachments?.some((a) => a.kind === 'youtube')) ? (isBt ? VIDEO_RULES_BACKTEST : VIDEO_RULES_INDICATOR) : ''}${testBlock}\n\nCURRENT SCRIPT IN EDITOR ("${scriptName}"):\n\`\`\`pine\n${getCode()}\n\`\`\`\n\n${isBt ? `TEST DATA:\n${testCtxRef.current || 'No market data is downloaded yet.'}` : `CHART STATE:\n${getChartContext()}`}${libBlockRef.current ? `\n\n${libBlockRef.current}` : ''}\n\nThe user may attach images, video frames, PDFs and text files. Use them as the reference for what to build (screenshots of an indicator to copy, a strategy description, example code, logs).`;
    const recent = itemsRef.current.slice(-16);
    // Only the newest messages carry their pictures / PDFs, so long chats stay cheap.
    const withImages = recent.map((i, k) => (i.attachments?.some((a) => a.images?.length) ? k : -1)).filter((k) => k >= 0).slice(-2);
    const withPdf = recent.map((i, k) => (i.attachments?.some((a) => a.kind === 'pdf') ? k : -1)).filter((k) => k >= 0).slice(-1);
    // Gemini watches a video only in the turn it was attached (see watchRef); otherwise models read the transcript.
    const hist = recent.map((i, k): AiMsg => {
      const watch = sel?.provider === 'gemini' && i.attachments ? new Set(i.attachments.filter((a) => watchRef.current.has(a.id)).map((a) => a.id)) : undefined;
      // Other vision models get screenshots of the video, also only in the turn it was attached.
      const frameIds = sel?.provider !== 'gemini' && i.attachments ? new Set(i.attachments.filter((a) => framesRef.current.has(a.id)).map((a) => a.id)) : undefined;
      const msg: AiMsg = { role: i.role, content: composeContent(i.text, i.attachments, watch, frameIds) };
      if (watch?.size) msg.videos = i.attachments!.filter((a) => watch.has(a.id) && a.url).map((a) => a.url!);
      if (i.role === 'user' && i.attachments?.length) {
        if (withImages.includes(k)) msg.images = i.attachments.flatMap((a) => a.images || []);
        if (frameIds?.size) msg.images = [...(msg.images || []), ...frameImages(i.attachments, frameIds)];
        if (withPdf.includes(k)) msg.files = i.attachments.filter((a) => a.kind === 'pdf' && a.data).map((a) => ({ name: a.name, mime: a.mime, data: a.data! }));
      }
      return msg;
    });
    if (extraImages?.length) {
      for (let k = hist.length - 1; k >= 0; k--) if (hist[k].role === 'user') { hist[k] = { ...hist[k], images: [...(hist[k].images || []), ...extraImages] }; break; }
    }
    return [{ role: 'system', content: system }, ...hist];
  };

  const push = (it: Omit<ChatItem, 'id'>) => {
    const item = { ...it, id: uid++ };
    itemsRef.current = [...itemsRef.current, item];
    setItems(itemsRef.current);
    return item.id;
  };
  const patch = (id: number, text: string) => {
    itemsRef.current = itemsRef.current.map((i) => (i.id === id ? { ...i, text } : i));
    setItems(itemsRef.current);
  };

  const runRound = async (ctrl: AbortController, images?: string[]): Promise<string> => {
    if (!sel?.model) throw new Error('Pick a model first.');
    const messages = buildMessages(images);
    const id = push({ role: 'assistant', text: '' });
    let acc = '';
    await streamChat({
      provider: sel.provider, model: sel.model, messages, signal: ctrl.signal,
      onDelta: (t) => { acc += t; patch(id, acc); },
    });
    if (!acc.trim()) patch(id, '(The model returned an empty reply. Try again or pick another model.)');
    return acc;
  };

  const describe = (r: PineExecutionResult | null) => {
    if (!isBt) return describeRun(r);
    const info = getBarInfo?.() ?? { bars: 0, symbol: '', timeframe: '' };
    return describeBacktest(r, info);
  };

  const noteGood = (code: string) => {
    lastGoodRef.current = { ...lastGoodRef.current, code, name: nameOf(code) || scriptName };
    setLastGoodCode(code);
  };

  const snapThumb = async () => {
    try {
      const png = capturePng();
      if (png) lastGoodRef.current.thumb = await compressImage(png, 320, 0.7);
    } catch { /* thumbnail is optional */ }
  };

  const send = async (raw?: string) => {
    const typed = (raw ?? input).trim();
    let atts = raw == null ? pending : [];
    const link = raw == null ? findYouTubeUrl(typed) : null; // a link typed into the message is loaded too
    if ((!typed && !atts.length) || busy || processing) return;
    if (!sel?.model) { setMenu('model'); return; }
    const text = typed || 'Use the attached files to build or improve the script.';
    setInput('');
    setPending([]);
    countRef.current = 0;
    setAttachErr(null);
    setMenu(null);
    if (taRef.current) taRef.current.style.height = 'auto';
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    if (link && !atts.some((a) => a.videoId === parseYouTubeId(link))) {
      try { atts = [...atts, youtubeAttachment(await fetchYouTube(link))]; }
      catch (e: any) { push({ role: 'user', status: 'info', text: `Could not load the YouTube link: ${e?.message || String(e)}` }); }
    }
    // Vision models that cannot watch video: cut screenshots on the server so they can still read the chart on screen.
    const seesPictures = !!currentModel?.vision;
    if (sel.provider !== 'gemini' && seesPictures) {
      const todo = atts.filter((a) => a.kind === 'youtube' && !a.frames?.length && a.url);
      if (todo.length) push({ role: 'user', status: 'info', text: `Capturing screenshots from the video${todo.length > 1 ? 's' : ''}. This can take up to a minute or two...` });
      atts = await Promise.all(atts.map(async (a) => {
        if (a.kind !== 'youtube' || a.frames?.length || !a.url) return a;
        try {
          const r = await fetchVideoFrames(a.url, ctrl.signal);
          return { ...a, frames: r.frames, framesError: undefined, duration: a.duration ?? r.durationSec };
        } catch (e: any) {
          if (e?.name === 'AbortError') return a; // stopped by the user: the chat request below ends the turn cleanly
          return { ...a, framesError: e?.message || String(e) };
        }
      }));
    }
    const hasYt = atts.some((a) => a.kind === 'youtube');
    const shown = typed || (hasYt ? (isBt ? 'Backtest the strategy taught in this video.' : 'Build the indicator from the strategy in this video.') : '');
    push({ role: 'user', text: shown, attachments: atts.length ? atts : undefined });
    if (!shown && atts.length) itemsRef.current = itemsRef.current.map((i, k, a) => (k === a.length - 1 ? { ...i, text: '' } : i));
    persist();
    try {
      // Search the Explore library for what was asked. The AI gets the real code; the trader gets told what was and was not found.
      try {
        const asked = itemsRef.current.filter((i) => i.role === 'user' && !i.status).slice(-4).map((i) => i.text).join('\n');
        const look = lookupLibrary(asked, getLibrary?.() ?? [], { budgetChars: libraryBudget(currentModel?.context), currentCode: getCode() });
        libBlockRef.current = look.block;
        if (look.notice && look.notice !== libNoticeRef.current) push({ role: 'user', status: 'info', text: look.notice });
        libNoticeRef.current = look.notice;
      } catch { libBlockRef.current = ''; }
      if (atts.some((a) => a.images?.length) && currentModel && !currentModel.vision) {
        push({ role: 'user', status: 'info', text: `${currentModel.name} may not see pictures. Pick a model marked IMG to use your images or video frames.` });
      }
      for (const y of atts.filter((a) => a.kind === 'youtube')) {
        if (sel.provider !== 'gemini' && y.framesError) {
          push({ role: 'user', status: 'info', text: `Could not take screenshots of “${y.name}”: ${y.framesError}${y.transcript ? ' Using the transcript only, which cannot show what is on screen.' : ''}` });
        }
        if (sel.provider !== 'gemini' && !seesPictures) {
          push({ role: 'user', status: 'info', text: `${currentModel?.name || 'This model'} cannot see pictures, so it only gets the transcript of “${y.name}” and misses whatever is shown on screen. Pick a model marked IMG to let it look at the video.` });
        }
        if (sel.provider === 'gemini') {
          if (!canWatchNatively(y)) push({ role: 'user', status: 'info', text: `“${y.name}” is ${fmtDuration(y.duration)} long, so Gemini reads its transcript instead of watching it (an hour of video is very expensive).` });
        } else if (!y.transcript) {
          push({ role: 'user', status: 'info', text: `No transcript could be loaded for “${y.name}”${y.transcriptError ? `: ${y.transcriptError}` : ''} Pick a Gemini model so it can watch the video, or paste the transcript into the chat.` });
        }
      }
      if (atts.some((a) => a.kind === 'pdf') && sel.provider !== 'gemini') {
        push({ role: 'user', status: 'info', text: 'Only Gemini models can read PDFs. Switch to a Gemini model to use PDF files.' });
      }
      const shot = () => (opts.screenshot ? ([capturePng()].filter(Boolean) as string[]) : undefined);
      if (isBt) { try { testCtxRef.current = (await getTestContext?.()) ?? ''; } catch { testCtxRef.current = ''; } }
      let images = shot();
      let fixes = 0;
      let verified = false;
      let sawGood = false;
      watchRef.current = sel.provider === 'gemini' ? new Set(atts.filter(canWatchNatively).map((a) => a.id)) : new Set();
      framesRef.current = sel.provider !== 'gemini' ? new Set(atts.filter((a) => a.frames?.length).map((a) => a.id)) : new Set();
      for (let round = 0; round < 8; round++) {
        const reply = await runRound(ctrl, images);
        images = undefined;
        watchRef.current = new Set(); // later rounds and turns use the transcript, not the whole video again
        framesRef.current = new Set(); // same for the screenshots
        const code = extractPine(reply);
        if (!code) break; // plain answer, or the verification said "all good"
        const result = await applyAndRun(code);
        if (isBt && result?.dataMissing) {
          // The script compiled but there is nothing downloaded to test it on: say so, do not rewrite the script.
          setDataOpen(true);
          push({ role: 'user', status: 'error', text: result.dataMissing });
          break;
        }
        const summary = describe(result);
        const failed = !result || !!result.error || (isBt && !result?.strategy);
        setCanPublish(!failed);
        if (!failed) { lastSummaryRef.current = summary; noteGood(code); sawGood = true; if (isBt) { setLastResult(result); setSaved(false); } }
        if (!opts.autoFix) {
          push({ role: 'user', status: failed ? 'error' : 'ok', text: summary });
          break;
        }
        if (failed) {
          push({ role: 'user', status: 'error', text: `Auto-check failed:\n${summary}\nFix the script and return the complete corrected version.` });
          if (++fixes > MAX_FIX_ROUNDS) break;
          continue;
        }
        if (verified) {
          push({ role: 'user', status: 'ok', text: summary });
          break;
        }
        verified = true;
        push({
          role: 'user',
          status: 'ok',
          text: isBt
            ? `${summary}\nBacktest check: compare the entries and exits with the rules I asked for. If the rules are implemented as asked and there are trades, reply with your short plain-English reading of these results (under 120 words, no code block). If there are zero trades or the logic does not match the rules, return the full corrected script.`
            : `${summary}\nChart check: compare the CHART STATE with my request. If the script already does what I asked, reply with one short sentence and NO code block. If something is wrong (all-NA plots, no signals, wrong scale or placement), return the full corrected script.`,
        });
        images = shot();
      }
      if (sawGood) await snapThumb();
    } catch (e: any) {
      if (e?.name !== 'AbortError') push({ role: 'assistant', text: `⚠ ${e?.message || String(e)}${sel.provider === 'gemini' && hasYt ? '\n\nIf Gemini could not open the video (private, age-restricted, or over its daily YouTube limit), switch to another model to use the video’s transcript instead.' : ''}` });
    } finally {
      // The screenshots were only needed for this turn; dropping them keeps saved chats small.
      if (itemsRef.current.some((i) => i.attachments?.some((a) => a.frames))) {
        itemsRef.current = itemsRef.current.map((i) => (i.attachments?.some((a) => a.frames) ? { ...i, attachments: i.attachments.map((a) => (a.frames ? { ...a, frames: undefined } : a)) } : i));
        setItems(itemsRef.current);
      }
      setBusy(false);
      abortRef.current = null;
      persist();
    }
  };
  const stop = () => abortRef.current?.abort();

  /** Put a script from a past message (or the chat's last working version) back on the chart. */
  const applyCode = async (code: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await applyAndRun(code);
      const failed = !result || !!result.error || (isBt && !result?.strategy);
      if (isBt && result?.dataMissing) setDataOpen(true);
      push({ role: 'user', status: failed ? 'error' : 'ok', text: failed ? describe(result) : `${isBt ? 'Backtest run.' : 'Applied to the chart.'} ${describe(result)}` });
      if (!failed) { lastSummaryRef.current = describe(result); noteGood(code); setCanPublish(true); if (isBt) { setLastResult(result); setSaved(false); } await snapThumb(); }
    } catch (e: any) {
      push({ role: 'user', status: 'error', text: e?.message || String(e) });
    } finally {
      setBusy(false);
      persist();
    }
  };

  /** Screenshot the chart, have the model explain the indicator, and hand both to Explore. */
  const sendToExplore = async () => {
    if (!onSendToExplore || !sel?.model || publishing || busy) return;
    setPublishing(true);
    const code = getCode();
    const name = nameOf(code) || scriptName;
    try {
      const screenshot = capturePng();
      push({ role: 'user', status: 'info', text: `Sending “${name}” to Explore… writing the explanation.` });
      let description = '';
      await streamChat({
        provider: sel.provider,
        model: sel.model,
        onDelta: (t) => { description += t; },
        messages: [
          { role: 'system', content: 'You write short documentation for a trader\'s personal indicator library. Plain text only: no markdown symbols, no asterisks, no code. Maximum 140 words. Base every statement on the Pine source and the engine result; do not invent features.' },
          {
            role: 'user',
            content: `Indicator "${name}".\n\nPine source:\n${code}\n\nEngine result:\n${lastSummaryRef.current}\n\nChart state:\n${getChartContext()}\n\nWrite exactly this format:\n<one sentence: what it is and what it is for>\nHow to read it:\n- <point>\n- <point>\n- <point>\nBest for: <markets, timeframes, trading style>\nWatch out: <main limitation>`,
          },
        ],
      });
      description = description.replace(/\*\*|__|^#+\s*/gm, '').trim();
      await onSendToExplore({ name, code, description, screenshot });
      push({
        role: 'user',
        status: 'ok',
        text: screenshot ? `Saved “${name}” to Explore with a chart screenshot.` : `Saved “${name}” to Explore, but the chart screenshot could not be captured.`,
      });
    } catch (e: any) {
      push({ role: 'assistant', text: `⚠ Could not send to Explore: ${e?.message || String(e)}` });
    } finally {
      setPublishing(false);
      persist();
    }
  };

  const isStrategyCode = (c: string) => /(^|[^.\w])strategy\s*\(/.test(c);

  /** Runs the script that is in the editor with the current test settings. */
  const testCurrent = async () => {
    if (busy) return;
    const code = getCode();
    if (!isStrategyCode(code)) {
      push({ role: 'user', status: 'info', text: 'The script in the editor is an indicator, not a strategy. Describe a strategy below, or open a strategy script in the editor.' });
      persist();
      return;
    }
    await applyCode(applyStrategySettings(code, testSettings));
  };

  /** Explains the strategy and its results with the AI, then saves everything to Explore. */
  const saveBacktest = async () => {
    if (!onSaveBacktest || !sel?.model || publishing || busy) return;
    setPublishing(true);
    try {
      let code = getCode();
      let result = lastResult;
      // The editor changed since the last run: test the exact script that will be saved.
      if (!result?.strategy || lastGoodCode.trim() !== code.trim()) {
        push({ role: 'user', status: 'info', text: 'Re-running the current script so the saved results match it…' });
        result = await applyAndRun(code);
        if (!result || result.error || !result.strategy) {
          push({ role: 'user', status: 'error', text: describe(result) });
          return;
        }
        setLastResult(result);
        lastSummaryRef.current = describe(result);
        noteGood(code);
        code = getCode();
      }
      const name = nameOf(code) || scriptName;
      const screenshot = capturePng();
      push({ role: 'user', status: 'info', text: `Saving “${name}” with its results to Explore… writing the summary.` });
      let description = '';
      await streamChat({
        provider: sel.provider,
        model: sel.model,
        onDelta: (t) => { description += t; },
        messages: [
          { role: 'system', content: STRATEGY_BRIEF_SYSTEM },
          { role: 'user', content: strategyBriefPrompt(name, code, describe(result)) },
        ],
      });
      description = description.replace(/\*\*|__|^#+\s*/gm, '').trim();
      await onSaveBacktest({ name, code, description, screenshot, result });
      setSaved(true);
      push({ role: 'user', status: 'ok', text: `Saved “${name}” and its results to Explore → Strategies.` });
    } catch (e: any) {
      push({ role: 'assistant', text: `⚠ Could not save to Explore: ${e?.message || String(e)}` });
    } finally {
      setPublishing(false);
      persist();
    }
  };

  const list = useMemo(() => {
    const all = models[tab] || [];
    const q = query.trim().toLowerCase();
    return all.filter((m) => (!freeOnly || m.free) && (!q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)));
  }, [models, tab, query, freeOnly]);

  const historyGroups = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    const rows = history.filter((h) => (h.mode ?? 'indicator') === mode && (!q || `${h.title} ${h.scriptName || ''} ${h.preview}`.toLowerCase().includes(q)));
    const groups: { label: string; rows: ChatMeta[] }[] = [];
    for (const r of rows) {
      const label = groupLabel(r.updatedAt);
      const g = groups[groups.length - 1];
      if (g && g.label === label) g.rows.push(r); else groups.push({ label, rows: [r] });
    }
    return groups;
  }, [history, historyQuery, mode]);

  const suggestions = isBt
    ? [
        'Backtest an EMA 9/21 cross with a 2x ATR stop and 1:2 take profit',
        'Buy when RSI(14) drops below 30 and closes back above it, exit at RSI 60',
        'Test the strategy in my screenshot or video',
      ]
    : [
        'Build an RSI divergence indicator with alerts',
        'Make a strategy: EMA 9/21 cross with ATR stop',
        'Mark swing highs/lows and break of structure',
      ];

  const canRestore = !!lastGoodCode && !busy && lastGoodCode.trim() !== getCode().trim();
  const canSend = (!!input.trim() || pending.length > 0) && !!anyConnected && !processing;

  return (
    <>
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex flex-col bg-surface"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'spring', damping: 30, stiffness: 320 }}
        >
          {/* Header */}
          <div className="flex items-center gap-1 border-b border-line px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <button type="button" onClick={onClose} aria-label="Close AI" className="rounded-full p-2.5 text-ink active:scale-90"><X className="h-6 w-6" /></button>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-1.5 text-[16px] font-bold text-ink">{isBt ? <FlaskConical className="h-4 w-4 text-accent" /> : <Sparkles className="h-4 w-4 text-accent" />} {isBt ? 'Strategy Backtester' : 'Pine AI'}</span>
              <span className="truncate text-[12.5px] text-ink-2">{chatTitle || (isBt ? 'New backtest' : 'New chat')}</span>
            </div>
            <button type="button" aria-label="History" onClick={() => { setMenu(null); setHistoryOpen(true); }} className="rounded-full p-2.5 text-ink active:scale-90"><HistoryIcon className="h-5 w-5" /></button>
            <button type="button" aria-label="New chat" disabled={busy} onClick={newChat} className="rounded-full p-2.5 text-ink active:scale-90 disabled:opacity-30"><SquarePen className="h-5 w-5" /></button>
          </div>

          {/* Conversation */}
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-2" onClick={() => menu && setMenu(null)}>
            {provErr && <div className="my-2 rounded-xl bg-[#F23645]/10 p-3 text-[13px] text-[#F23645]">{provErr}</div>}
            {providers && !anyConnected && (
              <div className="my-2 rounded-xl bg-fill p-3 text-[13.5px] leading-5 text-ink-2">
                No AI key found. In AI Studio open <b>Secrets</b> and add <code className="rounded bg-surface px-1">GROQ_API_KEY</code>, <code className="rounded bg-surface px-1">BAZAARLINK_API_KEY</code> and/or <code className="rounded bg-surface px-1">NVIDIA_API_KEY</code> (Gemini is added by AI Studio). Then reopen this panel.
              </div>
            )}
            {!items.length && anyConnected && (
              <div className="mt-6 flex flex-col items-center gap-3 text-center">
                {isBt ? <FlaskConical className="h-8 w-8 text-accent" /> : <Sparkles className="h-8 w-8 text-accent" />}
                <div className="text-[17px] font-bold text-ink">{isBt ? 'What strategy should we test?' : 'What should we build?'}</div>
                <div className="max-w-[300px] text-[13.5px] text-ink-2">{isBt ? 'Explain the strategy in words, paste a YouTube link, or attach a screenshot or video with the + button. I turn it into a Pine strategy, backtest it on the market data you downloaded (pick the market, timeframe and period under “Test data”; your chart is never used) and tell you honestly how it did.' : 'I write the script, run it on your chart, fix errors and check the result. Attach screenshots, files or a YouTube link with the + button.'}</div>
                <div className="mt-1 flex w-full flex-col gap-2">
                  <button type="button" onClick={() => setYtOpen(true)} className="flex items-center gap-2 rounded-xl border border-[#F23645]/40 bg-[#F23645]/5 px-3 py-2.5 text-left text-[14px] font-medium text-ink active:bg-fill">
                    <Youtube className="h-4 w-4 shrink-0 text-[#F23645]" />{isBt ? 'Backtest a strategy from a YouTube video' : 'Build an indicator from a YouTube video'}
                  </button>
                  {suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} className="rounded-xl border border-line px-3 py-2.5 text-left text-[14px] text-ink active:bg-fill">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {items.map((it, i) => (
              <Bubble key={it.id} item={it} live={busy && i === items.length - 1} onApply={busy ? undefined : applyCode} />
            ))}
          </div>

          {/* Composer */}
          <div className="relative border-t border-line bg-surface px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2">
            {menu && <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />}

            {isBt && anyConnected && (
              <div className="mb-2">
                {!!lastResult?.strategy && !busy && (
                  <div className="mb-2 rounded-2xl border border-line bg-surface p-2.5">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-bold text-ink">{lastResult.scriptName}</div>
                        <div className="truncate text-[11.5px] text-ink-3">
                          {(() => { const i = getBarInfo?.(); return i ? `${i.symbol} ${i.timeframe} · ${i.bars} candles tested` : 'Results'; })()}
                        </div>
                      </div>
                      <button type="button" onClick={() => setStatsOpen((v) => !v)} aria-label="More statistics" className="flex items-center gap-1 rounded-lg bg-fill px-2 py-1.5 text-[12px] font-semibold text-ink-2 active:scale-95">
                        {statsOpen ? 'Less' : 'More'} <ChevronUp className={`h-3.5 w-3.5 transition-transform ${statsOpen ? '' : 'rotate-180'}`} />
                      </button>
                    </div>
                    <EquitySpark
                      points={lastResult.strategy.equityCurve}
                      start={lastResult.strategy.equityCurve.length && lastResult.strategy.trades.length ? lastResult.strategy.equityCurve[0].equity - lastResult.strategy.trades[0].pnl : undefined}
                      height={statsOpen ? 84 : 52}
                      className="mb-1.5 text-ink"
                    />
                    <StatGrid m={lastResult.strategy} full={statsOpen} />
                    {statsOpen && (() => {
                      const x = extraStats(lastResult.strategy!.trades);
                      const rows: [string, string][] = [
                        ['Average win / loss', `${fmtSigned(x.avgWin)} / ${fmtSigned(x.avgLoss)}`],
                        ['Largest win / loss', `${fmtSigned(x.largestWin)} / ${fmtSigned(x.largestLoss)}`],
                        ['Win / loss streak', `${x.maxWinStreak} / ${x.maxLossStreak}`],
                        ['Long trades', `${x.longTrades} (${fmtSigned(x.longNet)})`],
                        ['Short trades', `${x.shortTrades} (${fmtSigned(x.shortNet)})`],
                        ['Commissions paid', fmtNum(lastResult.strategy!.commissionsPaid)],
                      ];
                      return (
                        <div className="mt-1.5 divide-y divide-line rounded-xl bg-fill px-3 text-[13px]">
                          {rows.map(([k, v]) => (<div key={k} className="flex justify-between py-1.5"><span className="text-ink-2">{k}</span><span className="font-semibold text-ink">{v}</span></div>))}
                        </div>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={saveBacktest}
                      disabled={publishing || !onSaveBacktest}
                      className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#089981] py-2.5 text-[14px] font-semibold text-white active:scale-[0.98] disabled:opacity-60"
                    >
                      {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Compass className="h-4 w-4" />}
                      {publishing ? 'Saving to Explore…' : saved ? 'Saved · tap to update in Explore' : 'Save results to Explore'}
                    </button>
                  </div>
                )}

                <div className="mb-2 truncate text-[12px] text-ink-3" data-testid="testing-on">
                  {target ? <>Testing on <b className="text-ink-2">{marketTicker(target.symbol)}</b> · {tfById(target.tf)?.label ?? target.tf} · {target.period.kind === 'all' ? 'all downloaded data' : target.period.kind === 'last' ? `last ${target.period.months >= 12 ? `${target.period.months / 12} yr` : `${target.period.months} mo`}` : 'custom dates'}</> : <span className="text-[#F23645]">No downloaded market data yet: tests need it.</span>}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setDataOpen((v) => !v)} data-testid="test-data-toggle" className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold active:scale-95 ${dataOpen ? 'bg-accent text-white' : 'bg-fill text-ink'}`}>
                    <Database className="h-4 w-4" /> Test data
                  </button>
                  <button type="button" onClick={() => setSettingsOpen((v) => !v)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold active:scale-95 ${settingsOpen ? 'bg-accent text-white' : 'bg-fill text-ink'}`}>
                    <SlidersHorizontal className="h-4 w-4" /> Test settings
                  </button>
                  <button type="button" onClick={testCurrent} disabled={busy} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-fill px-3 py-2 text-[13px] font-semibold text-ink active:scale-95 disabled:opacity-40">
                    <Play className="h-4 w-4" fill="currentColor" /> Test editor script
                  </button>
                </div>

                {dataOpen && (
                  <div className="mt-2 rounded-2xl border border-line p-2.5" data-testid="test-data-panel">
                    <TesterTargetPicker markets={markets} target={target} onChange={setTarget} onDownload={(m) => { setHistMarket(m); setHistOpen(true); }} />
                  </div>
                )}

                {settingsOpen && (
                  <div className="mt-2 grid grid-cols-2 gap-2 rounded-2xl border border-line p-2.5">
                    <SettingField label="Starting capital">
                      <input type="number" inputMode="decimal" min={1} value={testSettings.initialCapital} onChange={(e) => onUpdateStrategySettings?.({ ...testSettings, initialCapital: Math.max(1, Number(e.target.value) || 0) })} className={fieldCls} />
                    </SettingField>
                    <SettingField label="Order size">
                      <div className="flex gap-1">
                        <input type="number" inputMode="decimal" min={0} value={testSettings.orderSizeValue} onChange={(e) => onUpdateStrategySettings?.({ ...testSettings, orderSizeValue: Math.max(0, Number(e.target.value) || 0) })} className={fieldCls} />
                        <select value={testSettings.orderSizeType} onChange={(e) => onUpdateStrategySettings?.({ ...testSettings, orderSizeType: e.target.value as StrategyTesterSettings['orderSizeType'] })} className={`${fieldCls} !w-auto`}>
                          <option value="percent_equity">% equity</option>
                          <option value="cash">cash</option>
                          <option value="qty">units</option>
                        </select>
                      </div>
                    </SettingField>
                    <SettingField label="Commission">
                      <div className="flex gap-1">
                        <input type="number" inputMode="decimal" min={0} step="any" value={testSettings.commissionValue} onChange={(e) => onUpdateStrategySettings?.({ ...testSettings, commissionValue: Math.max(0, Number(e.target.value) || 0) })} className={fieldCls} />
                        <select value={testSettings.commissionType} onChange={(e) => onUpdateStrategySettings?.({ ...testSettings, commissionType: e.target.value as StrategyTesterSettings['commissionType'] })} className={`${fieldCls} !w-auto`}>
                          <option value="percent">%</option>
                          <option value="fixed">per order</option>
                          <option value="per_unit">per unit</option>
                        </select>
                      </div>
                    </SettingField>
                    <SettingField label="Slippage (ticks)">
                      <input type="number" inputMode="numeric" min={0} value={testSettings.slippageTicks} onChange={(e) => onUpdateStrategySettings?.({ ...testSettings, slippageTicks: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className={fieldCls} />
                    </SettingField>
                    <button type="button" onClick={testCurrent} disabled={busy} className="col-span-2 rounded-xl bg-accent py-2.5 text-[14px] font-semibold text-white active:scale-[0.98] disabled:opacity-40">
                      Apply to script and re-run
                    </button>
                    <p className="col-span-2 text-[11.5px] leading-4 text-ink-3">Fees and slippage at zero make a backtest look better than real trading. These values are written into the script&apos;s strategy(...) line.</p>
                  </div>
                )}
              </div>
            )}

            {canRestore && (
              <button
                type="button"
                onClick={() => applyCode(lastGoodCode)}
                className="mb-2 flex w-full items-center gap-2 rounded-xl border border-line bg-fill px-3 py-2 text-left active:scale-[0.99]"
              >
                {lastGoodRef.current.thumb ? <img src={lastGoodRef.current.thumb} alt="" className="h-9 w-12 rounded-md object-cover" /> : <RotateCcw className="h-4 w-4 text-ink-2" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-ink">Restore “{lastGoodRef.current.name || 'last version'}”</span>
                  <span className="block text-[11.5px] text-ink-2">Put this chat’s last working script back on the chart</span>
                </span>
                <RotateCcw className="h-4 w-4 text-accent" />
              </button>
            )}

            {!isBt && onSendToExplore && canPublish && !busy && (
              <button
                type="button"
                onClick={sendToExplore}
                disabled={publishing}
                className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#089981] py-2.5 text-[14px] font-semibold text-white active:scale-[0.98] disabled:opacity-60"
              >
                {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Compass className="h-4 w-4" />}
                {publishing ? 'Sending to Explore…' : 'Send to Explore'}
              </button>
            )}

            {/* + menu */}
            <AnimatePresence>
              {menu === 'plus' && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.14 }} className="absolute bottom-full left-3 z-20 mb-2 w-[270px] overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
                  {[
                    { icon: <Camera className="h-5 w-5" />, label: 'Take photo', run: () => camInput.current?.click() },
                    { icon: <ImageIcon className="h-5 w-5" />, label: 'Photos', run: () => imgInput.current?.click() },
                    { icon: <Video className="h-5 w-5" />, label: 'Video', run: () => vidInput.current?.click() },
                    { icon: <Youtube className="h-5 w-5" />, label: 'YouTube link', run: () => { setMenu(null); setYtOpen(true); } },
                    { icon: <Paperclip className="h-5 w-5" />, label: 'Files (code, PDF, CSV, text)', run: () => fileInput.current?.click() },
                  ].map((r) => (
                    <button key={r.label} type="button" onClick={r.run} className="flex w-full items-center gap-3 px-4 py-3 text-left text-[14.5px] text-ink active:bg-fill">{r.icon}{r.label}</button>
                  ))}
                  <div className="border-t border-line px-4 py-2.5 text-[13px] text-ink-2">
                    <label className="flex items-center gap-2 py-1"><input type="checkbox" checked={opts.autoFix} onChange={(e) => setOpts((o) => ({ ...o, autoFix: e.target.checked }))} /> Auto-fix and verify</label>
                    <label className="flex items-center gap-2 py-1"><input type="checkbox" checked={opts.screenshot} onChange={(e) => setOpts((o) => ({ ...o, screenshot: e.target.checked }))} /> Send chart screenshot{sel?.model && currentModel && !currentModel.vision ? ' (model may not see images)' : ''}</label>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Model picker */}
            <AnimatePresence>
              {menu === 'model' && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.14 }} className="absolute bottom-full left-3 right-3 z-20 mb-2 flex max-h-[62vh] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
                  <div className="flex gap-1 border-b border-line p-2">
                    {AI_PROVIDERS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setTab(p.id)}
                        className={`flex-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold ${tab === p.id ? 'bg-accent text-white' : 'bg-fill text-ink-2'}`}
                      >
                        {p.label}
                        <span className={`ml-1 inline-block h-1.5 w-1.5 rounded-full ${providers?.[p.id] ? 'bg-[#089981]' : 'bg-ink-3/50'}`} />
                      </button>
                    ))}
                  </div>
                  {providers && !providers[tab] ? (
                    <div className="p-4 text-[13.5px] leading-5 text-ink-2">
                      No key connected for {AI_PROVIDERS.find((p) => p.id === tab)?.label}. In AI Studio open <b>Secrets</b>, add <code className="rounded bg-fill px-1">{AI_PROVIDERS.find((p) => p.id === tab)?.secret}</code>, then reopen this panel. Models will list themselves.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 p-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-fill px-2.5 py-1.5">
                          <Search className="h-4 w-4 text-ink-3" />
                          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search models" className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none" />
                        </div>
                        {tab === 'bazaarlink' && (
                          <button type="button" onClick={() => setFreeOnly((v) => !v)} className={`rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold ${freeOnly ? 'bg-[#089981] text-white' : 'bg-fill text-ink-2'}`}>Free</button>
                        )}
                        <button type="button" aria-label="Refresh models" onClick={() => loadModels(tab)} className="rounded-lg bg-fill p-2 text-ink-2 active:scale-90">
                          <RefreshCw className={`h-4 w-4 ${loadingModels[tab] ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                      <div className="min-h-0 flex-1 overflow-y-auto pb-1">
                        {modelErr[tab] && <div className="px-4 py-2 text-[13px] text-[#F23645]">{modelErr[tab]}</div>}
                        {loadingModels[tab] && !models[tab] && <div className="px-4 py-3 text-[13px] text-ink-2">Loading models…</div>}
                        {tab === 'nvidia' && !!models[tab]?.length && <div className="px-4 pb-1 text-[11.5px] text-ink-3">NVIDIA does not mark free models; all chat models on your key are listed.</div>}
                        {list.map((m) => {
                          const active = sel?.provider === tab && sel.model === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => { setSel({ provider: tab, model: m.id }); setMenu(null); }}
                              className={`flex w-full items-center gap-2 px-4 py-2.5 text-left active:bg-fill ${active ? 'bg-accent/10' : ''}`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[14px] font-medium text-ink">{m.name}</span>
                                {m.name !== m.id && <span className="block truncate text-[11.5px] text-ink-3">{m.id}</span>}
                              </span>
                              {m.free && <span className="rounded bg-[#089981]/15 px-1.5 py-0.5 text-[10.5px] font-bold text-[#089981]">FREE</span>}
                              {m.vision && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-bold text-accent">IMG</span>}
                              {active && <Check className="h-4 w-4 text-accent" />}
                            </button>
                          );
                        })}
                        {!loadingModels[tab] && !!models[tab] && !list.length && <div className="px-4 py-3 text-[13px] text-ink-2">No models match.</div>}
                      </div>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* hidden pickers */}
            <input ref={camInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <input ref={imgInput} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <input ref={vidInput} type="file" accept="video/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <input ref={fileInput} type="file" multiple hidden accept=".pine,.pinescript,.txt,.md,.csv,.tsv,.json,.log,.py,.ts,.tsx,.js,.jsx,.html,.css,.xml,.yaml,.yml,.mq4,.mq5,.pdf,text/*,application/pdf,application/json" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />

            {/* Composer card: attachments, text, then [+] [model] ... [send] */}
            <div className="rounded-3xl border border-line bg-fill px-2.5 pb-2 pt-2">
              {ytOpen && (
                <div className="mb-2 flex items-center gap-2 rounded-xl bg-surface px-2.5 py-1.5">
                  <Youtube className="h-4 w-4 shrink-0 text-[#F23645]" />
                  <input
                    autoFocus
                    value={ytUrl}
                    onChange={(e) => setYtUrl(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addYoutube(ytUrl.trim()); } }}
                    placeholder="Paste a YouTube link"
                    inputMode="url"
                    className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3"
                  />
                  <button type="button" onClick={() => addYoutube(ytUrl.trim())} disabled={!ytUrl.trim() || processing > 0} className="rounded-lg bg-accent px-3 py-1 text-[13px] font-semibold text-white disabled:opacity-40">Add</button>
                  <button type="button" aria-label="Close" onClick={() => { setYtOpen(false); setYtUrl(''); setAttachErr(null); }} className="text-ink-3"><X className="h-4 w-4" /></button>
                </div>
              )}
              {(pending.length > 0 || processing > 0 || attachErr) && (
                <div className="mb-2 flex flex-wrap gap-2 px-0.5">
                  {pending.map((a) => a.kind === 'youtube' ? (
                    <YoutubeChip key={a.id} a={a} onRemove={() => removePending(a.id)} />
                  ) : (
                    <div key={a.id} className="relative">
                      {a.thumb ? (
                        <div className="relative h-16 w-16 overflow-hidden rounded-xl bg-surface">
                          <img src={a.thumb} alt={a.name} className="h-full w-full object-cover" />
                          {a.kind === 'video' && <span className="absolute inset-0 flex items-center justify-center bg-black/25"><Play className="h-5 w-5 text-white" fill="currentColor" /></span>}
                        </div>
                      ) : (
                        <div className="flex h-16 max-w-[170px] items-center gap-2 rounded-xl bg-surface px-2.5">
                          <FileText className="h-5 w-5 shrink-0 text-accent" />
                          <span className="min-w-0"><span className="block truncate text-[12px] font-semibold text-ink">{a.name}</span><span className="block text-[10.5px] text-ink-3">{a.kind === 'pdf' ? 'PDF' : 'Text'} · {humanSize(a.size)}</span></span>
                        </div>
                      )}
                      <button type="button" aria-label={`Remove ${a.name}`} onClick={() => removePending(a.id)} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-surface shadow"><X className="h-3 w-3" /></button>
                    </div>
                  ))}
                  {processing > 0 && <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-surface"><Loader2 className="h-5 w-5 animate-spin text-ink-3" /></div>}
                  {attachErr && <div className="w-full text-[12px] text-[#F23645]">{attachErr}</div>}
                </div>
              )}
              <textarea
                ref={taRef}
                value={input}
                rows={1}
                onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`; }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 700px)').matches) { e.preventDefault(); send(); } }}
                onPaste={(e) => { const fs = Array.from(e.clipboardData?.files || []); if (fs.length) { e.preventDefault(); addFiles(fs); return; } const t = e.clipboardData?.getData('text')?.trim() || ''; if (t && !/\s/.test(t) && parseYouTubeId(t)) { e.preventDefault(); addYoutube(t); } }}
                placeholder={isBt ? 'Describe the strategy to test…' : 'Describe the indicator or strategy…'}
                className="block max-h-[140px] min-h-[40px] w-full resize-none bg-transparent px-2 py-1.5 text-[16px] leading-6 text-ink outline-none placeholder:text-ink-3"
              />
              <div className="mt-1 flex items-center gap-2">
                <button type="button" aria-label="Add attachment or options" onClick={() => setMenu((m) => (m === 'plus' ? null : 'plus'))} className={`flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-ink active:scale-90 ${menu === 'plus' ? 'rotate-45' : ''} transition-transform`}>
                  <Plus className="h-5 w-5" />
                </button>
                <button type="button" onClick={() => setMenu((m) => (m === 'model' ? null : 'model'))} className="flex h-9 min-w-0 max-w-[62%] items-center gap-1 rounded-full bg-surface px-3 text-[13.5px] font-medium text-ink-2 active:scale-95">
                  <span className="truncate">{sel?.model ? shortModelName(currentModel?.name || sel.model) : 'Choose model'}</span>
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${menu === 'model' ? 'rotate-180' : ''}`} />
                </button>
                <span className="flex-1" />
                {busy ? (
                  <button type="button" onClick={stop} aria-label="Stop" className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F23645] text-white active:scale-90"><Square className="h-4 w-4" fill="currentColor" /></button>
                ) : (
                  <button type="button" onClick={() => send()} disabled={!canSend} aria-label="Send" className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-white active:scale-90 disabled:opacity-40"><ArrowUp className="h-5 w-5" /></button>
                )}
              </div>
            </div>
          </div>

          {/* History */}
          <AnimatePresence>
            {historyOpen && (
              <motion.div
                className="absolute inset-0 z-30 flex flex-col bg-surface"
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 32, stiffness: 340 }}
              >
                <div className="flex items-center gap-1 border-b border-line px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                  <button type="button" aria-label="Back" onClick={() => setHistoryOpen(false)} className="rounded-full p-2.5 text-ink active:scale-90"><ArrowLeft className="h-6 w-6" /></button>
                  <span className="flex-1 text-[17px] font-bold text-ink">History</span>
                  <button type="button" aria-label="New chat" disabled={busy} onClick={newChat} className="rounded-full p-2.5 text-ink active:scale-90 disabled:opacity-30"><SquarePen className="h-5 w-5" /></button>
                  <button type="button" aria-label="Delete all chats" disabled={!history.length} onClick={clearAll} className="rounded-full p-2.5 text-ink-2 active:scale-90 disabled:opacity-30"><Trash2 className="h-5 w-5" /></button>
                </div>
                <div className="px-3 py-2">
                  <div className="flex items-center gap-2 rounded-xl bg-fill px-3 py-2">
                    <Search className="h-4 w-4 text-ink-3" />
                    <input value={historyQuery} onChange={(e) => setHistoryQuery(e.target.value)} placeholder="Search chats and indicators" className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none" />
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
                  {!history.length && <div className="px-6 py-12 text-center text-[14px] text-ink-2">No chats yet. Your conversations, with the indicators they built, are saved here automatically.</div>}
                  {!!history.length && !historyGroups.length && <div className="px-6 py-10 text-center text-[14px] text-ink-2">Nothing matches “{historyQuery}”.</div>}
                  {historyGroups.map((g) => (
                    <div key={g.label}>
                      <div className="px-4 pb-1 pt-3 text-[12px] font-semibold uppercase tracking-wide text-ink-3">{g.label}</div>
                      {g.rows.map((h) => {
                        const current = h.id === chatIdRef.current;
                        return (
                          <div key={h.id} className={`flex items-center gap-1 pr-2 ${current ? 'bg-accent/10' : ''}`}>
                            <button type="button" onClick={() => openChat(h.id)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left active:bg-fill">
                              {h.thumb ? (
                                <img src={h.thumb} alt="" className="h-12 w-16 shrink-0 rounded-lg border border-line object-cover" />
                              ) : (
                                <span className="flex h-12 w-16 shrink-0 items-center justify-center rounded-lg bg-fill text-ink-3"><Sparkles className="h-5 w-5" /></span>
                              )}
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[14.5px] font-semibold text-ink">{h.title}</span>
                                <span className="block truncate text-[12.5px] text-ink-2">{h.scriptName ? `${h.scriptName} · ` : ''}{h.preview || 'No reply yet'}</span>
                                <span className="block text-[11.5px] text-ink-3">
                                  {new Date(h.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {h.messages} messages{h.attachments ? ` · ${h.attachments} files` : ''}{h.hasCode ? ' · has script' : ''}
                                </span>
                              </span>
                            </button>
                            <button type="button" aria-label="Rename chat" onClick={() => renameItem(h)} className="rounded-full p-2 text-ink-3 active:scale-90"><Pencil className="h-4 w-4" /></button>
                            <button type="button" aria-label="Delete chat" onClick={() => removeChat(h.id)} className={`rounded-full p-2 active:scale-90 ${confirmDel === h.id ? 'bg-[#F23645] text-white' : 'text-ink-3'}`}>
                              {confirmDel === h.id ? <Check className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
    {isBt && (
      <HistoryDataSheet
        open={histOpen} onClose={() => setHistOpen(false)}
        provider={histMarket?.provider ?? target?.provider ?? 'deriv'} symbol={histMarket?.symbol ?? target?.symbol ?? 'frxXAUUSD'}
        displayName={histMarket ? marketLabel(histMarket.provider, histMarket.symbol) : target ? marketLabel(target.provider, target.symbol) : 'XAU/USD · Gold vs US Dollar'}
        startWithGiven={!!(histMarket ?? target)}
      />
    )}
    </>
  );
};
