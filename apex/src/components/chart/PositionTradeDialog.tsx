import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { DrawingObject, PaperOrder, PaperPosition } from '../../types/trading';

interface Props {
  drawing: DrawingObject;
  provider: PaperOrder['provider'];
  symbol: string;
  displayName: string;
  lastPrice: number;
  precision: number;
  positions: PaperPosition[];
  orders: PaperOrder[];
  replay: boolean;
  onUpdateDrawing: (d: DrawingObject) => void;
  onPlace: (order: Omit<PaperOrder, 'id' | 'status' | 'createdAt'>) => void;
  onClosePosition: (id: string) => void;
  onCancelOrder: (id: string) => void;
  onUpdateSLTP: (id: string, sl?: number, tp?: number) => void;
  onOpenStyle: () => void;
  onClose: () => void;
}

const field =
  'h-10 w-full rounded-xl border border-transparent bg-fill px-3 text-[16px] outline-none focus:border-accent';

/** Double tap on a Long / Short position box: set entry, stop, target and size, then paper trade it. */
export const PositionTradeDialog: React.FC<Props> = ({
  drawing, provider, symbol, displayName, lastPrice, precision, positions, orders, replay,
  onUpdateDrawing, onPlace, onClosePosition, onCancelOrder, onUpdateSLTP, onOpenStyle, onClose,
}) => {
  const long = drawing.type === 'long_position';
  const fmt = (n: number) => n.toFixed(precision);
  const [entry, setEntry] = useState(fmt(drawing.points[0].price));
  const [tp, setTp] = useState(fmt(drawing.points[1].price));
  const [sl, setSl] = useState(fmt(drawing.points[2].price));
  const [qty, setQty] = useState('0.1');
  const [mode, setMode] = useState<'market' | 'entry'>('market');
  const [error, setError] = useState('');

  const linked = positions.filter((p) => p.drawingId === drawing.id);
  const pending = orders.filter((o) => o.drawingId === drawing.id && o.status === 'pending');

  const n = (v: string) => Number(v);
  const entryN = n(entry), tpN = n(tp), slN = n(sl), qtyN = n(qty);
  const sign = long ? 1 : -1;
  const reward = (tpN - entryN) * sign;
  const risk = (entryN - slN) * sign;
  const ratio = risk > 0 && reward > 0 ? reward / risk : null;

  const levelsOk = useMemo(
    () => Number.isFinite(entryN) && Number.isFinite(tpN) && Number.isFinite(slN) && reward > 0 && risk > 0,
    [entryN, tpN, slN, reward, risk]
  );

  /** Writes the typed levels back onto the box so chart and trade always agree. */
  const syncDrawing = () => {
    const pts = drawing.points.map((p) => ({ ...p }));
    pts[0].price = entryN; pts[1].price = tpN; pts[2].price = slN;
    onUpdateDrawing({ ...drawing, points: pts });
  };

  const place = () => {
    if (!levelsOk) { setError(long ? 'Needs stop below entry and target above entry.' : 'Needs stop above entry and target below entry.'); return; }
    if (!(qtyN > 0)) { setError('Enter a size above zero.'); return; }
    syncDrawing();
    const side = long ? 'buy' : 'sell';
    if (mode === 'market') {
      if (!(lastPrice > 0) || !Number.isFinite(lastPrice)) {
        setError(replay ? 'No valid historical replay price is available at the current cutoff.' : 'Waiting for a valid live market price.');
        return;
      }
      onPlace({ provider, symbol, displayName, side, type: 'market', qty: qtyN, limitPrice: lastPrice, stopLoss: slN, takeProfit: tpN, leverage: 1, drawingId: drawing.id });
    } else {
      // Below the price a buy waits as a limit, above it as a stop (mirrored for a sell).
      const refPrice = lastPrice > 0 ? lastPrice : entryN;
      const type: PaperOrder['type'] = (entryN < refPrice) === long ? 'limit' : 'stop';
      onPlace({ provider, symbol, displayName, side, type, qty: qtyN, limitPrice: entryN, stopLoss: slN, takeProfit: tpN, leverage: 1, drawingId: drawing.id });
    }
    onClose();
  };

  const pnl = (p: PaperPosition) => {
    const mark = lastPrice > 0 ? lastPrice : p.lastReplayPrice ?? p.entryPrice;
    return (p.side === 'long' ? mark - p.entryPrice : p.entryPrice - mark) * p.qty;
  };

  return createPortal(
    <div className="ui-scrim fixed inset-0 z-[200] flex items-end justify-center sm:items-center" data-chart-ui onClick={onClose}>
      <div
        className="ui-sheet max-h-[88vh] w-full overflow-y-auto rounded-t-[28px] bg-sheet p-4 pb-8 sm:max-w-[420px] sm:rounded-[28px]"
        role="dialog"
        aria-label="Trade setup"
        onClick={(e) => e.stopPropagation()}
      >
        <div data-sheet-handle className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-fill-strong sm:hidden" />
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="ui-title text-[19px] font-bold">{long ? 'Long' : 'Short'} · {displayName}</div>
            <div className="text-[13px] text-ink-3">{replay ? 'Replay paper account' : 'Paper account'} · last {lastPrice ? fmt(lastPrice) : '—'}</div>
          </div>
          <button type="button" data-sheet-close aria-label="Close" onClick={onClose} className="ui-close"><X className="h-5 w-5" /></button>
        </div>

        {(linked.length > 0 || pending.length > 0) && (
          <div className="ui-group mb-3 divide-y divide-line rounded-2xl bg-surface">
            {linked.map((p) => (
              <div key={p.id} className="p-3">
                <div className="flex items-center justify-between text-[15px] font-semibold">
                  <span>Open {p.side} · {p.qty} @ {fmt(p.entryPrice)}</span>
                  <span className={pnl(p) >= 0 ? 'text-emerald-500' : 'text-rose-500'}>{pnl(p) >= 0 ? '+' : ''}{pnl(p).toFixed(2)}</span>
                </div>
                <div className="mt-1 text-[13px] text-ink-3">SL {p.stopLoss ? fmt(p.stopLoss) : '—'} · TP {p.takeProfit ? fmt(p.takeProfit) : '—'}</div>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="h-10 flex-1 rounded-xl bg-rose-500 text-[15px] font-semibold text-white" onClick={() => { onClosePosition(p.id); onClose(); }}>Close now</button>
                  <button type="button" className="h-10 flex-1 rounded-xl bg-fill text-[15px] font-semibold" onClick={() => onUpdateSLTP(p.id, p.entryPrice, p.takeProfit)}>SL to entry</button>
                  <button type="button" className="h-10 flex-1 rounded-xl bg-fill text-[15px] font-semibold" onClick={() => { const sv = window.prompt('Stop loss price', p.stopLoss ? fmt(p.stopLoss) : ''); const tv = window.prompt('Take profit price', p.takeProfit ? fmt(p.takeProfit) : ''); const slNext = sv === null ? p.stopLoss : Number(sv); const tpNext = tv === null ? p.takeProfit : Number(tv); onUpdateSLTP(p.id, slNext && Number.isFinite(slNext) && slNext > 0 ? slNext : p.stopLoss, tpNext && Number.isFinite(tpNext) && tpNext > 0 ? tpNext : p.takeProfit); }}>Edit</button>
                </div>
              </div>
            ))}
            {pending.map((o) => (
              <div key={o.id} className="flex items-center justify-between p-3 text-[15px]">
                <span>Pending {o.type} @ {o.limitPrice ? fmt(o.limitPrice) : '—'}</span>
                <button type="button" className="h-9 rounded-xl bg-fill px-3 font-semibold" onClick={() => onCancelOrder(o.id)}>Cancel</button>
              </div>
            ))}
          </div>
        )}

        <div className="ui-seg mb-3">
          <button type="button" aria-pressed={mode === 'market'} onClick={() => setMode('market')}>Market now</button>
          <button type="button" aria-pressed={mode === 'entry'} onClick={() => setMode('entry')}>At entry price</button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-[13px] text-ink-3">Entry<input aria-label="Entry" inputMode="decimal" className={field} value={entry} onChange={(e) => setEntry(e.target.value)} disabled={mode === 'market'} /></label>
          <label className="text-[13px] text-ink-3">Size<input aria-label="Size" inputMode="decimal" className={field} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
          <label className="text-[13px] text-ink-3">Take profit<input aria-label="Take profit" inputMode="decimal" className={field} value={tp} onChange={(e) => setTp(e.target.value)} /></label>
          <label className="text-[13px] text-ink-3">Stop loss<input aria-label="Stop loss" inputMode="decimal" className={field} value={sl} onChange={(e) => setSl(e.target.value)} /></label>
        </div>
        <div className="mt-2 text-[13px] text-ink-3">
          {ratio ? `Risk : reward 1 : ${ratio.toFixed(2)}` : 'Set a valid stop and target'}
          {levelsOk && qtyN > 0 ? ` · risk ${(risk * qtyN).toFixed(2)} · reward ${(reward * qtyN).toFixed(2)}` : ''}
        </div>
        {error && <div className="mt-2 text-[13px] text-rose-500">{error}</div>}

        <button type="button" onClick={place} className={`mt-4 h-12 w-full rounded-2xl text-[17px] font-semibold text-white ${long ? 'bg-emerald-500' : 'bg-rose-500'}`}>
          {mode === 'market' ? `${long ? 'Buy' : 'Sell'} at market` : `Place ${long ? 'buy' : 'sell'} order`}
        </button>
        <div className="mt-2 flex gap-2">
          <button type="button" className="h-10 flex-1 rounded-xl bg-fill text-[15px] font-semibold" onClick={() => { if (levelsOk) syncDrawing(); onClose(); }}>Save levels only</button>
          <button type="button" className="h-10 flex-1 rounded-xl bg-fill text-[15px] font-semibold" onClick={onOpenStyle}>Style…</button>
        </div>
      </div>
    </div>,
    document.body
  );
};
