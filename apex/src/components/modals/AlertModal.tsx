import React, { useEffect, useState } from 'react';
import { Bell, Info, X } from 'lucide-react';
import type { AlertCondition, ChartSlotConfig, PriceAlert } from '../../types/trading';
import { tvTicker } from '../../utils/symbolNames';

interface AlertModalProps {
  open: boolean;
  activeSlot: ChartSlotConfig;
  currentPrice: number;
  prefillPrice?: number;
  editingAlert?: PriceAlert | null;
  onClose: () => void;
  onSaveAlert: (
    alert: Omit<PriceAlert, 'id' | 'createdAt' | 'active'>,
    editingId?: string
  ) => void;
}

export const AlertModal: React.FC<AlertModalProps> = ({
  open,
  activeSlot,
  currentPrice,
  prefillPrice,
  editingAlert,
  onClose,
  onSaveAlert,
}) => {
  const [name, setName] = useState('');
  const [source, setSource] = useState<'price' | 'indicator' | 'drawing' | 'strategy'>('price');
  const [sourceId, setSourceId] = useState('');
  const [condition, setCondition] = useState<AlertCondition>('crossing');
  const [targetPrice, setTargetPrice] = useState('');
  const [upperTarget, setUpperTarget] = useState('');
  const [lowerTarget, setLowerTarget] = useState('');
  const [threshold, setThreshold] = useState('2');
  const [frequency, setFrequency] = useState<PriceAlert['frequency']>('once');
  const [expiresInput, setExpiresInput] = useState('');
  const [sound, setSound] = useState(true);
  const [popup, setPopup] = useState(true);
  const [notification, setNotification] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [note, setNote] = useState('');

  const lineDrawings = activeSlot.drawings.filter((d) =>
    ['hline', 'hray', 'trendline', 'ray', 'extended', 'channel'].includes(d.type)
  );

  useEffect(() => {
    if (!open) return;
    if (editingAlert) {
      setName(editingAlert.name || '');
      setSource(editingAlert.source || 'price');
      setSourceId(editingAlert.sourceId || '');
      setCondition(editingAlert.condition);
      setTargetPrice(
        editingAlert.targetPrice > 0 ? editingAlert.targetPrice.toFixed(activeSlot.precision) : ''
      );
      setUpperTarget(
        editingAlert.upperTarget ? editingAlert.upperTarget.toFixed(activeSlot.precision) : ''
      );
      setLowerTarget(
        editingAlert.lowerTarget ? editingAlert.lowerTarget.toFixed(activeSlot.precision) : ''
      );
      setThreshold(String(editingAlert.threshold ?? 2));
      setFrequency(editingAlert.frequency);
      setExpiresInput(
        editingAlert.expiresAt
          ? new Date(editingAlert.expiresAt - new Date().getTimezoneOffset() * 60000)
              .toISOString()
              .slice(0, 16)
          : ''
      );
      setSound(editingAlert.sound);
      setPopup(editingAlert.popup ?? true);
      setNotification(editingAlert.notification ?? false);
      setWebhookUrl(editingAlert.webhookUrl || '');
      setNote(editingAlert.note || '');
    } else {
      const p = prefillPrice ?? currentPrice;
      setName('');
      setSource('price');
      setSourceId('');
      setCondition('crossing');
      setTargetPrice(p > 0 ? p.toFixed(activeSlot.precision) : '');
      setUpperTarget(p > 0 ? (p * 1.01).toFixed(activeSlot.precision) : '');
      setLowerTarget(p > 0 ? (p * 0.99).toFixed(activeSlot.precision) : '');
      setThreshold('2');
      setFrequency('once');
      setExpiresInput('');
      setSound(true);
      setPopup(true);
      setNotification(false);
      setWebhookUrl('');
      setNote('{{symbol}} crossed target @ {{price}} ({{time}})');
    }
  }, [open, editingAlert, prefillPrice, currentPrice, activeSlot.precision]);

  if (!open) return null;

  const isChannel = condition === 'enter_channel' || condition === 'exit_channel';
  const isDelta =
    condition === 'percent_up' ||
    condition === 'percent_down' ||
    condition === 'amount_up' ||
    condition === 'amount_down';
  const isRsiPreset = condition === 'rsi_overbought' || condition === 'rsi_oversold';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numPrice = parseFloat(targetPrice);
    const numUpper = parseFloat(upperTarget);
    const numLower = parseFloat(lowerTarget);
    const numThresh = parseFloat(threshold);

    let sourceLabel = 'Price';
    if (source === 'indicator') {
      const ind = activeSlot.indicators.find((i) => i.id === sourceId) || activeSlot.indicators[0];
      sourceLabel = ind ? `${ind.name}(${Object.values(ind.params).join(',')})` : 'Indicator';
    } else if (source === 'drawing') {
      const drw = lineDrawings.find((d) => d.id === sourceId) || lineDrawings[0];
      sourceLabel = drw ? drw.text || drw.type.replace('_', ' ') : 'Drawing';
    } else if (source === 'strategy') {
      sourceLabel = 'Strategy Signal';
    }

    onSaveAlert(
      {
        name: name.trim() || `${activeSlot.displayName} ${condition.replace('_', ' ')}`,
        provider: activeSlot.provider,
        symbol: activeSlot.symbol,
        displayName: activeSlot.displayName,
        timeframe: activeSlot.timeframe,
        source,
        sourceId: source === 'price' ? undefined : sourceId,
        sourceLabel,
        condition,
        targetPrice: Number.isFinite(numPrice) ? numPrice : currentPrice,
        upperTarget: isChannel && Number.isFinite(numUpper) ? numUpper : undefined,
        lowerTarget: isChannel && Number.isFinite(numLower) ? numLower : undefined,
        basePrice: currentPrice,
        threshold: Number.isFinite(numThresh) ? numThresh : undefined,
        frequency,
        expiresAt: expiresInput ? new Date(expiresInput).getTime() : undefined,
        sound,
        popup,
        notification,
        webhookUrl: webhookUrl.trim() || undefined,
        note: note.trim(),
      },
      editingAlert?.id
    );
    onClose();
  };

  return (
    <div
      className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-3"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="ui-sheet ui-sheet-auto ui-sheet-in ui-form w-full max-w-lg bg-sheet overflow-hidden flex flex-col max-h-[88vh]"
      >
        <div data-sheet-handle className="flex shrink-0 items-center justify-between px-5 pt-4 pb-3">
          <div className="flex items-center gap-2">
            <span className="ui-tile" style={{ '--tile': '#ff9500' } as React.CSSProperties}>
              <Bell className="w-4 h-4" />
            </span>
            <span className="font-display font-bold text-[16px] leading-tight text-ink">
              {editingAlert ? 'Edit Alert' : 'Create Alert'} · {activeSlot.displayName} ({activeSlot.timeframe})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-sheet-close
            aria-label="Close"
            className="ui-close"
          >
            <X className="w-4 h-4" strokeWidth={2.6} />
          </button>
        </div>

        <div className="ui-card mx-4 min-h-0 flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-ink-2">
              Alert Name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={`${tvTicker(activeSlot.symbol)} Alert`}
                className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
              />
            </label>

            <label className="text-ink-2">
              Target Source
              <select
                value={source}
                onChange={(e) => {
                  const s = e.target.value as typeof source;
                  setSource(s);
                  if (s === 'indicator' && activeSlot.indicators[0]) setSourceId(activeSlot.indicators[0].id);
                  else if (s === 'drawing' && lineDrawings[0]) setSourceId(lineDrawings[0].id);
                  else setSourceId('');
                }}
                className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
              >
                <option value="price">Market Price ({tvTicker(activeSlot.symbol)})</option>
                {activeSlot.indicators.length > 0 && <option value="indicator">Chart Indicator</option>}
                {lineDrawings.length > 0 && <option value="drawing">Drawing Level / Line</option>}
                <option value="strategy">Active Strategy Signal</option>
              </select>
            </label>
          </div>

          {source === 'indicator' && activeSlot.indicators.length > 0 && (
            <label className="block text-ink-2">
              Select Indicator
              <select
                value={sourceId || activeSlot.indicators[0].id}
                onChange={(e) => setSourceId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
              >
                {activeSlot.indicators.map((ind) => (
                  <option key={ind.id} value={ind.id}>
                    {ind.name} ({Object.values(ind.params).join(', ') || 'series'})
                  </option>
                ))}
              </select>
            </label>
          )}

          {source === 'drawing' && lineDrawings.length > 0 && (
            <label className="block text-ink-2">
              Select Drawing Object
              <select
                value={sourceId || lineDrawings[0].id}
                onChange={(e) => setSourceId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
              >
                {lineDrawings.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.text || d.type.replace('_', ' ')} ({d.points[0]?.price.toFixed(activeSlot.precision)})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-ink-2">
            Condition
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as AlertCondition)}
              className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
            >
              <option value="crossing">Crossing</option>
              <option value="crossing_up">Crossing Up</option>
              <option value="crossing_down">Crossing Down</option>
              <option value="greater">Greater Than (&gt;)</option>
              <option value="less">Less Than (&lt;)</option>
              <option value="enter_channel">Entering Channel</option>
              <option value="exit_channel">Exiting Channel</option>
              <option value="percent_up">Moving Up %</option>
              <option value="percent_down">Moving Down %</option>
              <option value="amount_up">Moving Up $ Amount</option>
              <option value="amount_down">Moving Down $ Amount</option>
              <option value="rsi_overbought">RSI(14) Overbought (&gt;= 70)</option>
              <option value="rsi_oversold">RSI(14) Oversold (&lt;= 30)</option>
            </select>
          </label>

          {!isRsiPreset && !isDelta && !isChannel && source !== 'drawing' && source !== 'strategy' && (
            <label className="block text-ink-2">
              Target Value
              <input
                type="number"
                step="any"
                required
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink font-mono-tabular"
              />
            </label>
          )}

          {isChannel && (
            <div className="grid grid-cols-2 gap-3">
              <label className="text-ink-2">
                Upper Bound
                <input
                  type="number"
                  step="any"
                  required
                  value={upperTarget}
                  onChange={(e) => setUpperTarget(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink font-mono-tabular"
                />
              </label>
              <label className="text-ink-2">
                Lower Bound
                <input
                  type="number"
                  step="any"
                  required
                  value={lowerTarget}
                  onChange={(e) => setLowerTarget(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink font-mono-tabular"
                />
              </label>
            </div>
          )}

          {isDelta && (
            <label className="block text-ink-2">
              {condition.startsWith('percent_') ? 'Percentage Move (%)' : 'Price Delta Amount'}
              <input
                type="number"
                step="any"
                min="0.0001"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink font-mono-tabular"
              />
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="text-ink-2">
              Trigger Frequency
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as PriceAlert['frequency'])}
                className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
              >
                <option value="once">Only Once</option>
                <option value="every_bar">Once Per Bar (Mid-candle)</option>
                <option value="every_bar_close">Once Per Bar Close</option>
                <option value="every_minute">Once Per Minute</option>
              </select>
            </label>

            <label className="text-ink-2">
              Expiration (Optional)
              <input
                type="datetime-local"
                value={expiresInput}
                onChange={(e) => setExpiresInput(e.target.value)}
                className="mt-1 w-full px-2 py-1.5 rounded border border-line bg-fill text-ink font-mono-tabular"
              />
            </label>
          </div>

          <label className="block text-ink-2">
            Message Template
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="{{symbol}} crossed target @ {{price}}"
              className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
            />
            <div className="flex gap-1.5 mt-1">
              {['{{symbol}}', '{{price}}', '{{time}}'].map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() => setNote((n) => `${n} ${tok}`.trim())}
                  className="px-1.5 py-0.5 rounded bg-fill text-[10px] font-mono-tabular text-accent"
                >
                  +{tok}
                </button>
              ))}
            </div>
          </label>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <label className="flex items-center gap-1.5 text-ink cursor-pointer">
              <input type="checkbox" checked={popup} onChange={(e) => setPopup(e.target.checked)} className="accent-accent" />
              Toast Popup
            </label>
            <label className="flex items-center gap-1.5 text-ink cursor-pointer">
              <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} className="accent-accent" />
              Audio Chime
            </label>
            <label className="flex items-center gap-1.5 text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={notification}
                onChange={(e) => setNotification(e.target.checked)}
                className="accent-accent"
              />
              Browser Alert
            </label>
          </div>

          <label className="block text-ink-2">
            Webhook POST URL (Optional)
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://example.com/webhook"
              className="mt-1.5 w-full rounded-xl border border-transparent bg-fill px-3 py-2 text-ink"
            />
          </label>

          <div className="flex items-start gap-2 p-2 rounded bg-accent/10 text-[11px] text-ink">
            <Info className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
            <span>
              Alerts monitor real-time WebSocket ticks while this app tab remains open. Select &ldquo;Once Per Bar Close&rdquo; to avoid mid-candle re-triggers.
            </span>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-line flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs text-slate-500">
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 rounded bg-accent text-white text-xs font-semibold hover:bg-accent-strong"
          >
            {editingAlert ? 'Save Changes' : 'Create Alert'}
          </button>
        </div>
      </form>
    </div>
  );
};
