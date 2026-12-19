import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Camera, Check, FileText, Film, Image as ImageIcon, Paperclip, ChevronDown, ChevronLeft, History, Monitor, Plus, Radio, Search, Square, Trash2, X } from 'lucide-react';
import { AI_PROVIDERS, PREFERRED_MODELS, fetchModels, isAiProvider, fetchProviders, streamChat, type AiModel, type AiMsg, type AiProvider, type ProviderStatus } from '../../services/aiClient';
import { CHART_AI_SYSTEM, loadChartChats, saveChartChats, splitActions, type ChartAction, type ChartAiChat, type ChartAiMsg } from '../../services/chartAi';
import { MAX_ATTACHMENTS, composeContent, humanSize, processFile, type Attachment } from '../../utils/attachments';
import { shrinkImage } from '../../utils/shrinkImage';
import { AiSparkle } from './AiSparkle';
import { libraryOverview, type LibraryScript } from '../../engine/libraryContext';

export interface ChartShare { image: string | null; data: string; label: string }

interface Props {
  getChartShare: () => ChartShare;
  /** Draws what the AI asked for; returns one short line per thing drawn. */
  onApplyActions: (actions: ChartAction[]) => string[];
  onClose: () => void;
  /** The scripts saved in Explore, so this chat knows they exist. */
  getLibrary?: () => LibraryScript[];
}

const LS_SEL = 'apex.ai.selection'; // shared with the Pine AI picker
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const when = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const QUICK = ['Read this chart for me', 'Mark the key support and resistance', 'Draw a long and a short plan', 'Where is liquidity resting?'];
const loadSel = (): { provider: AiProvider; model: string } | null => { try { const v = JSON.parse(localStorage.getItem(LS_SEL) || 'null'); return v && isAiProvider(v.provider) ? v : null; } catch { return null; } };

export const AiPanel: React.FC<Props> = ({ getChartShare, onApplyActions, onClose, getLibrary }) => {
  const [chats, setChats] = useState<ChartAiChat[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [screen, setScreen] = useState<string | null>(null);
  const [shareChart, setShareChart] = useState(true);
  const [sel, setSel] = useState(loadSel());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [providers, setProviders] = useState<ProviderStatus | null>(null);
  const [tab, setTab] = useState<AiProvider>(sel?.provider ?? 'gemini');
  const [models, setModels] = useState<Record<string, AiModel[]>>({});
  const [modelErr, setModelErr] = useState('');
  const [q, setQ] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [pending, setPending] = useState<Attachment[]>([]);
  const [plus, setPlus] = useState(false);
  const [attachErr, setAttachErr] = useState('');
  const [processing, setProcessing] = useState(0);
  const photoRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const vidRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const chatsRef = useRef<ChartAiChat[]>([]);
  chatsRef.current = chats;

  useEffect(() => { loadChartChats().then((c) => { setChats(c); setLoaded(true); }); }, []);
  useEffect(() => { fetchProviders().then(setProviders).catch((e) => setModelErr(e.message)); }, []);
  useEffect(() => {
    if (!pickerOpen || models[tab]) return;
    setModelErr('');
    fetchModels(tab).then((m) => setModels((all) => ({ ...all, [tab]: m }))).catch((e) => setModelErr(e.message));
  }, [pickerOpen, tab, models]);
  // Pick a sensible first model once providers are known.
  useEffect(() => {
    if (sel || !providers) return;
    const p = AI_PROVIDERS.find((x) => providers[x.id]);
    if (!p) return;
    fetchModels(p.id).then((m) => {
      const pick = m.find((x) => PREFERRED_MODELS[p.id]?.test(x.id)) ?? m.find((x) => x.vision && /flash|gemini/i.test(x.id)) ?? m.find((x) => x.vision) ?? m[0];
      if (pick) choose(p.id, pick.id);
    }).catch(() => undefined);
  }, [providers]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (provider: AiProvider, model: string) => {
    const s = { provider, model };
    setSel(s);
    try { localStorage.setItem(LS_SEL, JSON.stringify(s)); } catch { /* private mode */ }
  };

  const current = chats.find((c) => c.id === currentId) ?? null;
  const lastText = current?.messages[current.messages.length - 1]?.text;
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [current?.messages.length, lastText]);
  const persist = useCallback((next: ChartAiChat[]) => { setChats(next); void saveChartChats(next); }, []);

  const canShareScreen = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
  const shareScreen = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const v = document.createElement('video');
      v.srcObject = stream; await v.play(); await new Promise((r) => setTimeout(r, 300));
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d')?.drawImage(v, 0, 0);
      stream.getTracks().forEach((t) => t.stop());
      setScreen(await shrinkImage(c.toDataURL('image/png')));
    } catch { setError('Screen sharing was cancelled or is not allowed here.'); }
  };

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    setAttachErr(''); setPlus(false);
    for (const f of Array.from(list)) {
      if (pending.length + processing >= MAX_ATTACHMENTS) { setAttachErr(`Up to ${MAX_ATTACHMENTS} attachments per message.`); break; }
      setProcessing((n) => n + 1);
      try { const a = await processFile(f); setPending((p) => [...p, a]); } catch (e) { setAttachErr(e instanceof Error ? e.message : String(e)); }
      setProcessing((n) => n - 1);
    }
  };

  const send = async (raw: string) => {
    const typed = raw.trim();
    const question = typed || (pending.length ? 'Look at the attached files.' : '');
    if (!question || busy || processing) return;
    if (!sel) { setPickerOpen(true); setError('Pick a model first.'); return; }
    setError('');
    let image: string | undefined, data = '', label: string | undefined;
    if (screen) { image = screen; label = 'Shared screen'; }
    if (shareChart || live) {
      const s = getChartShare();
      if (!image && s.image) image = await shrinkImage(s.image);
      data = s.data; label = label ?? s.label;
    }
    const atts = pending;
    const body = composeContent(question, atts.length ? atts : undefined);
    const full = data ? `${body}\n\n[Live chart data]\n${data}` : body;
    const extraImages = atts.flatMap((a) => a.images || []);
    const files = atts.filter((a) => a.kind === 'pdf' && a.data).map((a) => ({ name: a.name, mime: a.mime, data: a.data! }));
    const userMsg: ChartAiMsg = { id: uid(), role: 'user', text: typed, full, image, chartLabel: label, createdAt: Date.now(),
      attachments: atts.length ? atts.map((a) => ({ id: a.id, kind: a.kind, name: a.name, thumb: a.thumb, size: a.size })) : undefined };
    const botMsg: ChartAiMsg = { id: uid(), role: 'assistant', text: '', createdAt: Date.now() };
    let chat = current;
    let base = chatsRef.current;
    if (!chat) { chat = { id: uid(), title: question.slice(0, 48), createdAt: Date.now(), updatedAt: Date.now(), model: sel.model, messages: [] }; base = [chat, ...base]; setCurrentId(chat.id); }
    const id = chat.id;
    const prior = chat.messages;
    const withMsgs = (msgs: ChartAiMsg[]) => base.map((c) => (c.id === id ? { ...c, messages: msgs, updatedAt: Date.now(), model: sel.model } : c));
    persist(withMsgs([...prior, userMsg, botMsg]));
    setText(''); setScreen(null); setPending([]); setPlus(false); setBusy(true);
    const ctl = new AbortController(); abortRef.current = ctl;
    const overview = (() => { try { return libraryOverview(getLibrary?.() ?? []); } catch { return ''; } })();
    const msgs: AiMsg[] = [{ role: 'system', content: overview ? `${CHART_AI_SYSTEM}\n\n${overview}` : CHART_AI_SYSTEM }];
    // Only the newest picture is sent, older turns keep their numbers as text.
    [...prior, userMsg].forEach((m, i, arr) => {
      const isLast = i === arr.length - 1;
      msgs.push({ role: m.role, content: m.role === 'user' ? (m.full ?? m.text) : m.text, images: isLast && m.role === 'user' ? [...(m.image ? [m.image] : []), ...extraImages] : undefined, files: isLast && m.role === 'user' && files.length ? files : undefined });
    });
    let reply = '';
    try {
      await streamChat({ provider: sel.provider, model: sel.model, messages: msgs, signal: ctl.signal, onDelta: (d) => {
        reply += d;
        const { text: shown } = splitActions(reply);
        setChats((all) => all.map((c) => (c.id === id ? { ...c, messages: [...prior, userMsg, { ...botMsg, text: shown }] } : c)));
      } });
    } catch (e) {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'The AI request failed.');
    }
    const { text: shown, actions } = splitActions(reply);
    const drew = actions.length ? onApplyActions(actions) : [];
    setBusy(false);
    const done: ChartAiMsg[] = reply ? [...prior, userMsg, { ...botMsg, text: shown || (drew.length ? 'Done.' : ''), drew }] : [...prior, userMsg];
    setChats((all) => { const next = all.map((c) => (c.id === id ? { ...c, messages: done, updatedAt: Date.now() } : c)); void saveChartChats(next); return next; });
  };

  const modelName = useMemo(() => {
    if (!sel) return 'Choose model';
    return models[sel.provider]?.find((m) => m.id === sel.model)?.name ?? sel.model.split('/').pop() ?? sel.model;
  }, [sel, models]);

  const shown = useMemo(() => (models[tab] ?? []).filter((m) => (!freeOnly || m.free) && (!q || (m.name + m.id).toLowerCase().includes(q.toLowerCase()))), [models, tab, q, freeOnly]);

  const topBtn = 'ui-round h-9 w-9';
  const head = (
    <div className="flex items-center gap-1.5 px-3 pb-2 pt-3">
      {view === 'history' ? (
        <button type="button" aria-label="Back" onClick={() => setView('chat')} className={topBtn}><ChevronLeft className="h-5 w-5" /></button>
      ) : <AiSparkle onClick={() => undefined} size={30} />}
      <div className="min-w-0 flex-1 truncate text-[17px] font-bold text-ink">{view === 'history' ? 'Chat history' : current?.title ?? 'AI analyst'}</div>
      {view === 'chat' && (
        <>
          <button type="button" aria-label="New chat" onClick={() => setCurrentId(null)} className={topBtn}><Plus className="h-5 w-5" /></button>
          <button type="button" aria-label="Chat history" onClick={() => setView('history')} className={topBtn}><History className="h-5 w-5" /></button>
        </>
      )}
      <button type="button" data-sheet-close aria-label="Close AI" onClick={onClose} className="ui-close"><X className="h-5 w-5" /></button>
    </div>
  );

  const chatBody = (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
        {!current && (
          <div className="space-y-2 pt-1">
            <div className="px-1 text-[22px] font-bold leading-tight text-ink">Hi! How can I help<br />with your chart?</div>
            {QUICK.map((x) => <button key={x} type="button" onClick={() => void send(x)} className="ui-card block w-full p-3 text-left text-[15px] text-ink">{x}</button>)}
          </div>
        )}
        {current?.messages.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'flex flex-col items-end' : 'flex flex-col items-start'}>
            {m.image && <img src={m.image} alt="Shared chart" className="mb-1 max-h-36 rounded-xl border border-line" />}
            {m.attachments && <div className="mb-1 flex flex-wrap justify-end gap-1.5">{m.attachments.map((a) => a.thumb ? <img key={a.id} src={a.thumb} alt={a.name} className="h-20 w-20 rounded-xl object-cover" /> : <div key={a.id} className="flex max-w-[180px] items-center gap-2 rounded-xl bg-fill px-2.5 py-2 text-ink"><FileText className="h-5 w-5 shrink-0 text-accent" /><span className="min-w-0"><span className="block truncate text-[12.5px] font-semibold">{a.name}</span><span className="block text-[11px] text-ink-3">{humanSize(a.size)}</span></span></div>)}</div>}
            {m.chartLabel && <div className="mb-1 text-[11px] text-ink-3">{m.chartLabel}</div>}
            {(m.text || (busy && m.role === 'assistant')) && (
              <div className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[15px] leading-snug ${m.role === 'user' ? 'bg-accent text-white' : 'bg-fill text-ink'}`}>{m.text || '…'}</div>
            )}
            {m.drew?.map((d, i) => <div key={i} className="mt-1 flex items-center gap-1.5 rounded-full bg-accent/12 px-2.5 py-1 text-[12px] font-semibold text-accent"><Check className="h-3 w-3" />{d}</div>)}
          </div>
        ))}
        {error && <div className="rounded-xl bg-rose-500/10 p-3 text-[14px] text-rose-500">{error}</div>}
        <div ref={endRef} />
      </div>
      <div className="border-t border-line p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setPickerOpen(true)} className="flex h-8 max-w-[58%] items-center gap-1 rounded-full bg-fill px-3 text-[13px] font-semibold text-ink"><span className="truncate">{modelName}</span><ChevronDown className="h-3.5 w-3.5 shrink-0" /></button>
          <button type="button" aria-pressed={live} onClick={() => setLive((v) => !v)} className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${live ? 'bg-rose-500 text-white' : 'bg-fill text-ink-2'}`}><Radio className="h-3.5 w-3.5" />{live ? 'Live on' : 'Share screen'}</button>
          {!live && <button type="button" aria-pressed={shareChart} onClick={() => setShareChart((v) => !v)} className={`h-8 rounded-full px-3 text-[13px] font-semibold ${shareChart ? 'bg-accent text-white' : 'bg-fill text-ink-2'}`}>Chart {shareChart ? 'on' : 'off'}</button>}
          {canShareScreen && <button type="button" onClick={() => void shareScreen()} className={`flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-semibold ${screen ? 'bg-accent text-white' : 'bg-fill text-ink-2'}`}><Monitor className="h-3.5 w-3.5" />{screen ? 'Screen ready' : 'Window'}</button>}
        </div>
        {(pending.length > 0 || processing > 0 || attachErr) && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {pending.map((a) => (
              <div key={a.id} className="relative">
                {a.thumb ? <img src={a.thumb} alt={a.name} className="h-14 w-14 rounded-xl object-cover" /> : <div className="flex h-14 max-w-[150px] items-center gap-1.5 rounded-xl bg-fill px-2 text-[12px] font-semibold text-ink"><FileText className="h-4 w-4 shrink-0 text-accent" /><span className="truncate">{a.name}</span></div>}
                <button type="button" aria-label="Remove attachment" onClick={() => setPending((p) => p.filter((x) => x.id !== a.id))} className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink text-sheet"><X className="h-3 w-3" /></button>
              </div>
            ))}
            {processing > 0 && <div className="grid h-14 w-14 place-items-center rounded-xl bg-fill text-[11px] text-ink-3">…</div>}
            {attachErr && <div className="w-full text-[12px] text-rose-500">{attachErr}</div>}
          </div>
        )}
        {plus && (
          <div className="ui-card mb-2 grid grid-cols-4 gap-1 p-2">
            {([['Camera', Camera, photoRef], ['Photos', ImageIcon, imgRef], ['Video', Film, vidRef], ['Files', Paperclip, fileRef]] as const).map(([label, Icon, ref]) => (
              <button key={label} type="button" onClick={() => ref.current?.click()} className="flex flex-col items-center gap-1 rounded-xl py-2 text-[12px] font-semibold text-ink active:bg-fill"><Icon className="h-5 w-5 text-accent" />{label}</button>
            ))}
          </div>
        )}
        <input ref={photoRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={imgRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={vidRef} type="file" accept="video/*" hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={fileRef} type="file" multiple hidden accept=".pdf,.txt,.csv,.json,.md,.log,.pine,.py,.ts,.js,.mq5,.mq4,text/*,application/pdf" onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <button type="button" aria-label="Add attachment" onClick={() => setPlus((v) => !v)} className={`grid h-11 w-11 shrink-0 place-items-center rounded-full bg-fill text-ink transition-transform ${plus ? 'rotate-45' : ''}`}><Plus className="h-5 w-5" /></button>
          <textarea aria-label="Message" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={live ? 'Ask while you chart…' : 'Ask about your chart…'} className="max-h-28 min-h-11 flex-1 resize-none rounded-2xl bg-fill px-3.5 py-2.5 text-[16px] outline-none" />
          {busy ? <button type="button" aria-label="Stop" onClick={() => abortRef.current?.abort()} className="grid h-11 w-11 place-items-center rounded-full bg-fill-strong text-ink"><Square className="h-4 w-4 fill-current" /></button>
            : <button type="submit" aria-label="Send" disabled={!text.trim() && !pending.length} className="grid h-11 w-11 place-items-center rounded-full bg-accent text-white disabled:opacity-40"><ArrowUp className="h-5 w-5" /></button>}
        </form>
      </div>
    </>
  );

  const historyBody = (
    <div className="space-y-2 overflow-y-auto px-4 pb-6">
      {loaded && chats.length === 0 ? <div className="ui-card px-6 py-10 text-center text-[14px] text-ink-3">No chats yet. Ask something about your chart.</div> : chats.map((c) => (
        <div key={c.id} className="ui-card flex items-center gap-2 p-3">
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setCurrentId(c.id); setView('chat'); }}>
            <div className="truncate text-[15px] font-semibold text-ink">{c.title}</div>
            <div className="text-[12px] text-ink-3">{when(c.updatedAt)} · {c.messages.length} messages</div>
          </button>
          <button type="button" aria-label="Delete chat" className="ui-round h-9 w-9 text-rose-500" onClick={() => { if (window.confirm('Delete this chat?')) { persist(chats.filter((x) => x.id !== c.id)); if (currentId === c.id) setCurrentId(null); } }}><Trash2 className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );

  const picker = pickerOpen && (
    <div className="absolute inset-0 z-10 flex flex-col bg-sheet">
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <button type="button" aria-label="Back" onClick={() => setPickerOpen(false)} className={topBtn}><ChevronLeft className="h-5 w-5" /></button>
        <div className="flex-1 text-[17px] font-bold text-ink">Choose a model</div>
      </div>
      <div className="ui-seg mx-3 mb-2">
        {AI_PROVIDERS.map((p) => <button key={p.id} type="button" aria-pressed={tab === p.id} onClick={() => setTab(p.id)}>{p.label}</button>)}
      </div>
      <div className="mx-3 mb-2 flex items-center gap-2">
        <div className="flex h-10 flex-1 items-center gap-2 rounded-xl bg-fill px-3"><Search className="h-4 w-4 text-ink-3" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models" className="w-full bg-transparent text-[16px] outline-none" /></div>
        {tab === 'bazaarlink' && <button type="button" aria-pressed={freeOnly} onClick={() => setFreeOnly((v) => !v)} className={`h-10 rounded-xl px-3 text-[13px] font-semibold ${freeOnly ? 'bg-accent text-white' : 'bg-fill text-ink-2'}`}>Free</button>}
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-6">
        {providers && !providers[tab] && <div className="ui-card p-4 text-[14px] text-ink-2">No key for {AI_PROVIDERS.find((p) => p.id === tab)?.label}. Add <b>{AI_PROVIDERS.find((p) => p.id === tab)?.secret}</b> in AI Studio Secrets.</div>}
        {modelErr && <div className="rounded-xl bg-rose-500/10 p-3 text-[14px] text-rose-500">{modelErr}</div>}
        {!models[tab] && !modelErr && providers?.[tab] && <div className="p-4 text-center text-[14px] text-ink-3">Loading models…</div>}
        {shown.map((m) => (
          <button key={m.id} type="button" onClick={() => { choose(tab, m.id); setPickerOpen(false); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left active:bg-fill">
            <div className="min-w-0 flex-1"><div className="truncate text-[15px] font-semibold text-ink">{m.name}</div><div className="truncate text-[12px] text-ink-3">{m.id}</div></div>
            {m.vision && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-bold text-accent">IMG</span>}
            {m.free && <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] font-bold text-emerald-500">FREE</span>}
            {sel?.model === m.id && <Check className="h-4 w-4 text-accent" />}
          </button>
        ))}
      </div>
    </div>
  );

  // Live mode: a dock at the bottom so the chart above stays visible and usable.
  const shell = live ? 'pointer-events-none fixed inset-0 z-[210] flex items-end justify-center sm:justify-end sm:p-4' : 'ui-scrim fixed inset-0 z-[210] flex items-end justify-center sm:items-center sm:justify-end sm:p-4';
  const box = live ? 'h-[46vh] sm:h-[min(560px,80vh)]' : 'h-[86vh] sm:h-[min(720px,90vh)]';
  return createPortal(
    <div className={shell} data-chart-ui onClick={live ? undefined : onClose}>
      <div className={`ui-sheet pointer-events-auto relative flex w-full flex-col overflow-hidden rounded-t-[28px] bg-sheet shadow-2xl sm:max-w-[420px] sm:rounded-[28px] ${box}`} role="dialog" aria-label="AI assistant" onClick={(e) => e.stopPropagation()}>
        <div data-sheet-handle className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-fill-strong sm:hidden" />
        {live && <div className="mx-4 mt-1 flex items-center gap-2 rounded-full bg-rose-500/12 px-3 py-1 text-[12px] font-semibold text-rose-500"><span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />Live: the AI sees your chart on every message</div>}
        {head}
        {view === 'history' ? historyBody : chatBody}
        {picker}
      </div>
    </div>,
    document.body
  );
};
