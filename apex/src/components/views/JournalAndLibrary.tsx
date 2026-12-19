import React, { useRef, useState } from 'react';
import { Camera, Check, Code2, Copy, Download, FlaskConical, ImagePlus, Lock, Plus, Send, Sparkles, Square, Trash2, Unlock, Upload, X } from 'lucide-react';
import type { ChartSlotConfig, IndicatorEntry, PublishedIdea, StrategyReportEntry } from '../../types/trading';
import { StrategyDetail, StrategyListCard } from './StrategyReport';
import { compressImage, getImage, putImage } from '../../utils/imageStore';
import { formatPrice } from '../../utils/format';
import { StoredImage } from '../ui/StoredImage';

const when = (t: number) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/* ============================================================================
   IDEAS TAB  ->  TRADE JOURNAL
============================================================================ */
interface JournalProps {
  activeSlot: ChartSlotConfig;
  currentPrice: number;
  ideas: PublishedIdea[];
  onSave: (idea: Omit<PublishedIdea, 'id' | 'createdAt' | 'imageId'>, screenshot: string | null) => void;
  onUpdate: (id: string, patch: Partial<PublishedIdea>) => void;
  onDelete: (id: string) => void;
  onLoadSetup: (idea: PublishedIdea) => void;
  onCaptureChart: () => string | null;
  /** Adds entries restored from a backup file (entries already in the journal are skipped). */
  onImport?: (ideas: PublishedIdea[]) => number;
}

const OUTCOMES: { id: NonNullable<PublishedIdea['outcome']>; label: string; cls: string }[] = [
  { id: 'open', label: 'Open', cls: 'bg-accent text-white' },
  { id: 'win', label: 'Win', cls: 'bg-[#089981] text-white' },
  { id: 'loss', label: 'Loss', cls: 'bg-[#F23645] text-white' },
  { id: 'breakeven', label: 'B/E', cls: 'bg-slate-600 text-white' },
];

export const TradeJournalView: React.FC<JournalProps> = ({
  activeSlot, currentPrice, ideas, onSave, onUpdate, onDelete, onLoadSetup, onCaptureChart, onImport,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [bias, setBias] = useState<'long' | 'short' | 'neutral'>('long');
  const [shot, setShot] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  /** Saves every entry and its screenshot into one file the user keeps outside the browser. */
  const exportJournal = async () => {
    setBackupMsg(null);
    try {
      const images: Record<string, string> = {};
      for (const idea of ideas) {
        if (idea.imageId) { const img = await getImage(idea.imageId); if (img) images[idea.imageId] = img; }
      }
      const blob = new Blob([JSON.stringify({ app: 'apexchart-journal', version: 1, exportedAt: Date.now(), ideas, images })], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `apexchart-journal-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setBackupMsg(`Saved ${ideas.length} ${ideas.length === 1 ? 'entry' : 'entries'} to a backup file.`);
    } catch { setBackupMsg('Could not create the backup file.'); }
  };

  const importJournal = async (f?: File) => {
    if (!f || !onImport) return;
    setBackupMsg(null);
    try {
      const data = JSON.parse(await f.text());
      if (data?.app !== 'apexchart-journal' || !Array.isArray(data.ideas)) throw new Error('bad file');
      for (const [id, url] of Object.entries<string>(data.images || {})) await putImage(id, url);
      const added = onImport(data.ideas as PublishedIdea[]);
      setBackupMsg(added > 0 ? `Restored ${added} ${added === 1 ? 'entry' : 'entries'}.` : 'Nothing new: every entry in that file is already here.');
    } catch { setBackupMsg('That is not a journal backup file.'); }
  };

  const pickFile = async (f?: File) => {
    if (!f) return;
    setErr(null);
    try { setShot(await compressImage(f)); } catch (e: any) { setErr(e?.message || 'Could not load that image'); }
  };
  const useChart = async () => {
    setErr(null);
    const png = onCaptureChart();
    if (!png) return setErr('Could not capture the chart. Open the Chart tab once, then try again.');
    setShot(await compressImage(png));
  };

  const canSave = !!title.trim() && (!!shot || !!notes.trim());
  const save = () => {
    if (!canSave) return;
    onSave(
      {
        title: title.trim(), notes: notes.trim(), bias,
        provider: activeSlot.provider, symbol: activeSlot.symbol, displayName: activeSlot.displayName,
        timeframe: activeSlot.timeframe, entryPrice: currentPrice,
        indicators: activeSlot.indicators.map((i) => i.name), drawingsCount: activeSlot.drawings.length,
        snapshotSlot: JSON.parse(JSON.stringify(activeSlot)), outcome: 'open',
      },
      shot,
    );
    setTitle(''); setNotes(''); setShot(null);
  };

  return (
    <div className="ui-screen flex-1 flex flex-col overflow-hidden bg-page">
      <header className="px-5 pb-2 pt-[max(0.875rem,env(safe-area-inset-top))] shrink-0">
        <h1 className="ui-title">Trade Journal</h1>
        <p className="text-[12px] text-ink-3">Your chart screenshot and the reason you took each trade</p>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-2 space-y-6">
        <div className="ui-card p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-ink">New entry · {activeSlot.displayName} · {activeSlot.timeframe}</span>
            <span className="font-mono-tabular text-slate-500">{currentPrice > 0 ? formatPrice(currentPrice, activeSlot.precision) : ''}</span>
          </div>

          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
          {shot ? (
            <div className="relative overflow-hidden rounded-xl border border-line">
              <img src={shot} alt="Chart screenshot" className="w-full" />
              <button type="button" aria-label="Remove screenshot" onClick={() => setShot(null)} className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white"><X className="h-4 w-4" /></button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button type="button" onClick={() => fileRef.current?.click()} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-line py-6 text-[13px] font-semibold text-ink-2 active:bg-fill">
                <ImagePlus className="h-5 w-5" /> Upload screenshot
              </button>
              <button type="button" onClick={useChart} className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-line px-4 text-[13px] font-semibold text-ink-2 active:bg-fill">
                <Camera className="h-5 w-5" /> Current chart
              </button>
            </div>
          )}
          {err && <div className="text-[12px] text-[#F23645]">{err}</div>}

          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Trade title (e.g. XAU London sweep long)" className="w-full rounded-xl border border-transparent bg-fill px-3.5 py-2.5 text-xs text-ink" />
          <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why did you take this trade? Setup, confirmation, invalidation, key levels…" className="w-full resize-none rounded-xl border border-transparent bg-fill px-3.5 py-2.5 text-xs text-ink" />

          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1 rounded-xl bg-fill p-1">
              {(['long', 'short', 'neutral'] as const).map((b) => (
                <button key={b} type="button" onClick={() => setBias(b)} className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold capitalize ${bias === b ? (b === 'long' ? 'bg-[#089981] text-white' : b === 'short' ? 'bg-[#F23645] text-white' : 'bg-slate-600 text-white') : 'text-ink-2'}`}>{b}</button>
              ))}
            </div>
            <button type="button" onClick={save} disabled={!canSave} className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-white text-xs font-semibold disabled:opacity-40">
              <Send className="w-3.5 h-3.5" /> Save trade
            </button>
          </div>
        </div>

        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="ui-section">Journal ({ideas.length})</div>
            <div className="flex gap-1.5">
              <input ref={importRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { void importJournal(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" onClick={() => void exportJournal()} disabled={ideas.length === 0} title="Save a backup file of your whole journal" className="flex items-center gap-1 rounded-lg bg-fill px-2.5 py-1.5 text-[11px] font-semibold text-ink-2 disabled:opacity-40"><Download className="h-3.5 w-3.5" /> Backup</button>
              {onImport && <button type="button" onClick={() => importRef.current?.click()} title="Restore entries from a backup file" className="flex items-center gap-1 rounded-lg bg-fill px-2.5 py-1.5 text-[11px] font-semibold text-ink-2"><Upload className="h-3.5 w-3.5" /> Restore</button>}
            </div>
          </div>
          {backupMsg && <div className="text-[12px] text-ink-2">{backupMsg}</div>}
          {ideas.length === 0 ? (
            <div className="ui-card px-6 py-8 text-center text-xs text-ink-3">Add a screenshot and your reason above. Every trade you log shows up here.</div>
          ) : (
            ideas.map((idea) => (
              <div key={idea.id} className="ui-card overflow-hidden">
                {idea.imageId && (
                  <StoredImage id={idea.imageId} alt={idea.title} className="w-full" onClick={() => setViewer(idea.imageId!)} />
                )}
                <div className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${idea.bias === 'long' ? 'bg-[#089981]/15 text-[#089981]' : idea.bias === 'short' ? 'bg-[#F23645]/15 text-[#F23645]' : 'bg-slate-500/15 text-ink-3'}`}>{idea.bias}</span>
                        <span className="text-[14px] font-bold text-ink">{idea.title}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-ink-3">{idea.displayName} · {idea.timeframe} · {when(idea.createdAt)}</div>
                    </div>
                    <button type="button" aria-label="Delete entry" onClick={() => { if (window.confirm(`Delete "${idea.title}" from your journal? This cannot be undone.`)) onDelete(idea.id); }} className="p-1 text-ink-3 active:text-[#F23645]"><Trash2 className="w-4 h-4" /></button>
                  </div>
                  {idea.notes && <p className="whitespace-pre-wrap text-[13px] leading-5 text-ink">{idea.notes}</p>}
                  <div className="flex items-center gap-1 pt-1">
                    {OUTCOMES.map((o) => (
                      <button key={o.id} type="button" onClick={() => onUpdate(idea.id, { outcome: o.id })} className={`rounded-lg px-2.5 py-1 text-[11.5px] font-semibold ${(idea.outcome || 'open') === o.id ? o.cls : 'bg-fill text-ink-2'}`}>{o.label}</button>
                    ))}
                    <button type="button" onClick={() => onLoadSetup(idea)} className="ml-auto rounded-lg bg-accent/10 px-2.5 py-1 text-[11.5px] font-semibold text-accent">Load on chart</button>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      {viewer && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90" onClick={() => setViewer(null)}>
          <button type="button" aria-label="Close" className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] rounded-full bg-white/15 p-2 text-white"><X className="h-6 w-6" /></button>
          <StoredImage id={viewer} alt="Screenshot" className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   EXPLORE TAB  ->  INDICATOR LIBRARY
============================================================================ */
interface LibraryProps {
  entries: IndicatorEntry[];
  onOpenPine: (entry: IndicatorEntry, withAi: boolean, backtest?: boolean) => void;
  onDelete: (id: string) => void;
  /** Puts the saved script on the active chart, or takes it off. */
  onToggleOnChart?: (entry: IndicatorEntry) => void;
  isOnChart?: (entry: IndicatorEntry) => boolean;
  /** Pastes a script straight into the library (no editor, no compile). The AI builders search these scripts. */
  onAddScript?: (p: { name: string; code: string; description: string }) => void;
  /** Locks / unlocks an entry. A locked entry cannot be deleted. */
  onToggleLock?: (id: string) => void;
  /** Changes the name or description of a saved script (the AI finds scripts through these). */
  onUpdateEntry?: (id: string, patch: { name: string; description: string }) => void;
}

const nameFromCode = (code: string) => /(?:indicator|strategy)\s*\(\s*(?:title\s*=\s*)?["']([^"']+)["']/.exec(code)?.[1]?.trim() || '';

/** Paste a Pine script into Explore. It is stored as it is: the AI builders read it as their reference. */
const AddScriptForm: React.FC<{ onSave: NonNullable<LibraryProps['onAddScript']>; onClose: () => void }> = ({ onSave, onClose }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const auto = nameFromCode(code);
  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const text = await f.text();
      setCode(text);
      if (!name.trim()) setName(f.name.replace(/\.(pine|pinescript|txt|ps)$/i, '').trim());
      setErr('');
    } catch { setErr('Could not read that file.'); }
  };
  const save = () => {
    const c = code.trim();
    if (!c) { setErr('Paste the Pine script first.'); return; }
    if (!/\/\/\s*@version|(indicator|strategy|library)\s*\(/.test(c)) { setErr('This does not look like Pine Script (no //@version or indicator(...) line).'); return; }
    onSave({ name: name.trim() || auto || 'Saved script', code: c.endsWith('\n') ? c : c + '\n', description: desc.trim() });
    onClose();
  };
  return (
    <div className="ui-card space-y-3 px-4 py-4">
      <div className="flex items-center justify-between">
        <div className="text-[15px] font-bold text-ink">Add a script to the library</div>
        <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-1.5 text-ink-3"><X className="h-4 w-4" /></button>
      </div>
      <p className="text-[12.5px] leading-5 text-ink-3">Upload the Pine file (or paste it), name it like it is on TradingView, and paste TradingView’s description of the indicator below it. When you ask the AI to build something, the app reads the names and descriptions here, picks the matching script and gives its code to the AI. The script is stored as is and is not compiled.</p>
      <input ref={fileRef} type="file" accept=".pine,.pinescript,.txt,.ps,text/plain" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-fill py-2.5 text-[13.5px] font-semibold text-ink active:scale-[0.98]"><Upload className="h-4 w-4" /> Upload Pine file</button>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={auto ? `Name (default: ${auto})` : 'Name, for example SMC'} className="w-full rounded-xl bg-fill px-3 py-2.5 text-[14px] text-ink outline-none" />
      <textarea value={code} onChange={(e) => { setCode(e.target.value); setErr(''); }} placeholder="Pine script (filled in when you upload a file)" spellCheck={false} className="h-32 w-full resize-y rounded-xl bg-fill px-3 py-2.5 font-mono text-[12px] leading-5 text-ink outline-none" />
      <textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Paste the description from TradingView here. The app reads it to know what this indicator does (BOS, CHoCH, order blocks, ...)." className="h-40 w-full resize-y rounded-xl bg-fill px-3 py-2.5 text-[13px] leading-5 text-ink outline-none" />
      {err && <div className="text-[12.5px] font-semibold text-[#F23645]">{err}</div>}
      <div className="flex gap-2">
        <button type="button" onClick={save} className="flex-1 rounded-xl bg-accent py-3 text-[14px] font-bold text-white active:scale-[0.98]">Save to library</button>
        <button type="button" onClick={onClose} className="rounded-xl bg-fill px-4 py-3 text-[14px] font-semibold text-ink-2">Cancel</button>
      </div>
    </div>
  );
};

const LibraryCard: React.FC<{ entry: IndicatorEntry; onOpenPine: LibraryProps['onOpenPine']; onDelete: LibraryProps['onDelete']; onToggleOnChart?: LibraryProps['onToggleOnChart']; on?: boolean; onToggleLock?: LibraryProps['onToggleLock']; onUpdateEntry?: LibraryProps['onUpdateEntry'] }> = ({ entry, onOpenPine, onDelete, onToggleOnChart, on, onToggleLock, onUpdateEntry }) => {
  const locked = entry.locked !== false;
  const [editing, setEditing] = useState(false);
  const [eName, setEName] = useState(entry.name);
  const [eDesc, setEDesc] = useState(entry.description);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  return (
    <article className="ui-card overflow-hidden">
      <div className="px-4 pt-4">
        <h2 className="text-[26px] font-extrabold leading-tight tracking-tight text-ink break-words">{entry.name}</h2>
        {entry.kind === 'strategy' && <span className="mt-1 inline-block rounded-md bg-[#089981]/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#089981]">Strategy</span>}
        <div className="mt-1 text-[11.5px] text-ink-3">{entry.symbol} · {entry.timeframe} · {when(entry.updatedAt)}</div>
      </div>
      {entry.imageId && <StoredImage id={entry.imageId} alt={entry.name} className="mt-3 w-full" />}

      {onToggleOnChart && (
        <div className="flex gap-2 px-4 pt-3">
          <button
            type="button"
            onClick={() => onToggleOnChart(entry)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-3 text-[14px] font-bold active:scale-[0.98] ${on ? 'bg-[#F23645]/10 text-[#F23645]' : 'bg-accent text-white shadow-[0_6px_16px_-6px_rgba(41,98,255,0.8)]'}`}
          >
            {on ? <><Square className="h-3.5 w-3.5" fill="currentColor" /> Remove from chart</> : <><Plus className="h-4 w-4" /> Add to chart</>}
          </button>
          {entry.kind === 'strategy' && (
            <button type="button" onClick={() => onOpenPine(entry, false, true)} className="flex items-center justify-center gap-1.5 rounded-xl bg-[#089981]/10 px-4 py-3 text-[14px] font-bold text-[#089981] active:scale-[0.98]">
              <FlaskConical className="h-4 w-4" /> Backtest
            </button>
          )}
        </div>
      )}
      <div className="flex gap-2 px-4 pt-3">
        <button type="button" onClick={() => setShowCode((v) => !v)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-fill py-2.5 text-[13px] font-semibold text-ink active:scale-[0.98]">
          <Code2 className="h-4 w-4" /> {showCode ? 'Hide Pine' : 'Open Pine'}
        </button>
        <button type="button" onClick={() => onOpenPine(entry, true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent/10 py-2.5 text-[13px] font-semibold text-accent active:scale-[0.98]">
          <Sparkles className="h-4 w-4" /> Edit with AI
        </button>
      </div>

      {showCode && (
        <div className="mx-4 mt-3 overflow-hidden rounded-xl border border-line bg-fill">
          <div className="flex items-center justify-between px-3 py-2 text-[12px] font-semibold text-ink-2">
            <span>Pine script · {entry.code.trimEnd().split('\n').length} lines</span>
            <div className="flex items-center gap-1">
              <button type="button" className="rounded-lg px-2 py-1 text-accent" onClick={() => onOpenPine(entry, false)}>Open in editor</button>
              <button type="button" aria-label="Copy" className="rounded-lg p-1.5" onClick={() => { navigator.clipboard?.writeText(entry.code); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
                {copied ? <Check className="h-4 w-4 text-[#089981]" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <pre className="max-h-72 overflow-auto border-t border-line px-3 py-2 font-mono text-[12px] leading-5 text-ink">{entry.code}</pre>
        </div>
      )}

      <div className="px-4 pb-3 pt-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-3">Description (the AI reads this)</div>
        {editing ? (
          <div className="space-y-2">
            <input value={eName} onChange={(e) => setEName(e.target.value)} className="w-full rounded-xl bg-fill px-3 py-2.5 text-[14px] text-ink outline-none" />
            <textarea value={eDesc} onChange={(e) => setEDesc(e.target.value)} placeholder="Paste the TradingView description here" className="h-40 w-full resize-y rounded-xl bg-fill px-3 py-2.5 text-[13px] leading-5 text-ink outline-none" />
            <div className="flex gap-2">
              <button type="button" onClick={() => { onUpdateEntry?.(entry.id, { name: eName.trim() || entry.name, description: eDesc.trim() }); setEditing(false); }} className="flex-1 rounded-xl bg-accent py-2.5 text-[13.5px] font-bold text-white">Save</button>
              <button type="button" onClick={() => { setEName(entry.name); setEDesc(entry.description); setEditing(false); }} className="rounded-xl bg-fill px-4 py-2.5 text-[13.5px] font-semibold text-ink-2">Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <p className="whitespace-pre-wrap text-[14px] leading-6 text-ink">{entry.description || 'No description yet. Add one so the AI knows what this script does.'}</p>
            {onUpdateEntry && <button type="button" onClick={() => { setEName(entry.name); setEDesc(entry.description); setEditing(true); }} className="mt-2 text-[12.5px] font-semibold text-accent">Edit name and description</button>}
          </>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line px-3 py-2">
        <button type="button" onClick={() => { setConfirmDel(false); onToggleLock?.(entry.id); }} className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-semibold ${locked ? 'text-[#089981]' : 'text-ink-3'}`}>
          {locked ? <><Lock className="h-3.5 w-3.5" /> Locked · the AI builds from this</> : <><Unlock className="h-3.5 w-3.5" /> Unlocked</>}
        </button>
        {locked ? null : confirmDel ? (
          <div className="flex items-center gap-2 text-[12.5px]">
            <span className="text-ink-2">Remove from library?</span>
            <button type="button" className="rounded-lg bg-[#F23645] px-2.5 py-1 font-semibold text-white" onClick={() => onDelete(entry.id)}>Remove</button>
            <button type="button" className="rounded-lg bg-fill px-2.5 py-1 font-semibold text-ink-2" onClick={() => setConfirmDel(false)}>Cancel</button>
          </div>
        ) : (
          <button type="button" aria-label="Delete" onClick={() => setConfirmDel(true)} className="p-1.5 text-ink-3 active:text-[#F23645]"><Trash2 className="h-4 w-4" /></button>
        )}
      </div>
    </article>
  );
};

/* ============================================================================
   EXPLORE TAB  ->  STRATEGIES (backtests saved from the Strategy Backtester)
============================================================================ */
interface StrategyProps {
  strategies: StrategyReportEntry[];
  onOpenStrategy: (entry: StrategyReportEntry, test: boolean) => void;
  onDeleteStrategy: (id: string) => void;
}

export const IndicatorLibraryView: React.FC<LibraryProps & Partial<StrategyProps>> = ({
  entries, onOpenPine, onDelete, onToggleOnChart, isOnChart, strategies = [], onOpenStrategy, onDeleteStrategy, onAddScript, onToggleLock, onUpdateEntry,
}) => {
  const [tab, setTab] = useState<'indicators' | 'strategies'>('indicators');
  const [adding, setAdding] = useState(false);
  const showStrategies = tab === 'strategies';
  const [openId, setOpenId] = useState<string | null>(null);
  const openEntry = openId ? strategies.find((e) => e.id === openId) : undefined;
  if (showStrategies && openEntry) {
    return (
      <StrategyDetail
        entry={openEntry}
        onBack={() => setOpenId(null)}
        onOpenStrategy={onOpenStrategy ?? (() => {})}
        onDelete={(id) => { setOpenId(null); (onDeleteStrategy ?? (() => {}))(id); }}
      />
    );
  }
  return (
    <div className="ui-screen flex-1 flex flex-col overflow-hidden bg-page">
      <header className="px-5 pb-2 pt-[max(0.875rem,env(safe-area-inset-top))] shrink-0">
        <h1 className="ui-title">Explore</h1>
        <p className="text-[12px] text-ink-3">
          {showStrategies ? `Strategies you backtested (${strategies.length})` : `Indicators and strategies you saved (${entries.length})`}
        </p>
        <div className="mt-2 flex gap-1 rounded-xl bg-fill p-1">
          {([['indicators', `Indicators · ${entries.length}`], ['strategies', `Strategies · ${strategies.length}`]] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`flex-1 rounded-lg py-2 text-[13.5px] font-semibold transition-colors ${tab === id ? 'bg-surface text-ink shadow-sm' : 'text-ink-2'}`}>{label}</button>
          ))}
        </div>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-2 space-y-4">
        {!showStrategies && onAddScript && (adding
          ? <AddScriptForm onSave={onAddScript} onClose={() => setAdding(false)} />
          : <button type="button" onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent/10 py-3 text-[14px] font-bold text-accent active:scale-[0.98]"><Plus className="h-4 w-4" /> Add script to library</button>)}
        {showStrategies ? (
          strategies.length === 0 ? (
            <div className="ui-card px-6 py-10 text-center">
              <FlaskConical className="mx-auto mb-3 h-8 w-8 text-[#089981]" />
              <div className="text-[15px] font-bold text-ink">No backtests yet</div>
              <p className="mx-auto mt-1 max-w-[280px] text-[12.5px] leading-5 text-ink-3">
                Open the Pine editor, tap Backtest to open the Strategy Tester, pick a strategy, market and dates and tap Start. When you like the result, tap “Save to Explore” and it appears here as a full report: equity and drawdown charts, statistics, monthly returns and the trade list.
              </p>
            </div>
          ) : (
            strategies.map((e) => <StrategyListCard key={e.id} entry={e} onOpen={() => setOpenId(e.id)} />)
          )
        ) : entries.length === 0 && !adding ? (
          <div className="ui-card px-6 py-10 text-center">
            <Sparkles className="mx-auto mb-3 h-8 w-8 text-accent" />
            <div className="text-[15px] font-bold text-ink">No indicators yet</div>
            <p className="mx-auto mt-1 max-w-[280px] text-[12.5px] leading-5 text-ink-3">
              Tap “Add script to library” and paste a Pine script (for example LuxAlgo SMC). The AI indicator builder and the backtester search these scripts and build from their code. You can also save from the Pine editor (cloud icon).
            </p>
          </div>
        ) : (
          entries.map((e) => <LibraryCard key={e.id} entry={e} onOpenPine={onOpenPine} onDelete={onDelete} onToggleOnChart={onToggleOnChart} on={isOnChart?.(e)} onToggleLock={onToggleLock} onUpdateEntry={onUpdateEntry} />)
        )}
      </div>
    </div>
  );
};
