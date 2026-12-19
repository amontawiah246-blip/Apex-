/**
 * Pure, React-free replay session & paper-trading integrity engine.
 *
 * Guarantees:
 * 1. Replay orders/closes/marks strictly use historical bars at or before the slot's replay cutoff.
 * 2. Live quotes (`bestQuotes`) and live prices (`latestPrices`) are never consumed by replay paths.
 * 3. Replay prices are never written into live price maps and never fire live alerts or live paper orders.
 * 4. Every chart slot resolves its own account (`replayPaperAccount` vs `paperAccount`).
 * 5. Multiple replay slots can run simultaneously at independent historical timestamps, even on the same symbol.
 * 6. Closing, cancelling, editing SL/TP, and resetting always target the owning account explicitly.
 */
import type {
  Bar,
  ChartSlotConfig,
  PaperAccountState,
  PaperOrder,
  PaperPosition,
  ProviderId,
  ReplayState,
  WorkspaceState,
} from '../types/trading';
import { formatPrice } from '../utils/format';
import { buildReplayBars, lastCompletedBar } from '../utils/replay';

export type PaperAccountKey = 'paperAccount' | 'replayPaperAccount';

export interface SlotReplaySession {
  slotId: string;
  provider: ProviderId;
  symbol: string;
  timeframe: string;
  pickingStart: boolean;
  playing: boolean;
  speed: number;
  cutoffTime: number | null;
  useLowerTimeframe: boolean;
  /** Timestamp of the newest completed bar already evaluated for this replay session. */
  lastEvaluatedBarTime: number | null;
  /** Latest valid historical candle close <= cutoffTime for this slot (isolated from live prices). */
  lastReplayMark: number | null;
  /** Open time of the candle backing `lastReplayMark`. */
  lastReplayBarTime: number | null;
}

export type ReplaySessionMap = Record<string, SlotReplaySession>;

export interface ReplayPriceResult {
  ok: true;
  price: number;
  bar: Bar;
}
export interface ReplayPriceError {
  ok: false;
  reason: string;
}

export interface PaperOpEvent {
  title: string;
  detail: string;
  tone: 'info' | 'success' | 'alert';
  sound?: 'alert' | 'fill';
}

export interface PaperOpResult {
  ok: boolean;
  workspace: WorkspaceState;
  accountKey?: PaperAccountKey;
  error?: string;
  fillPrice?: number;
  events: PaperOpEvent[];
}

export const EMPTY_REPLAY_STATE: ReplayState = {
  active: false,
  pickingStart: false,
  playing: false,
  speed: 1,
  cutoffTime: null,
  slotId: null,
  useLowerTimeframe: false,
};

const isPositivePrice = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Returns the slot's replay session only if it is active for that slot. */
export function getSlotReplaySession(
  sessions: ReplaySessionMap,
  slotId: string | null | undefined
): SlotReplaySession | null {
  if (!slotId) return null;
  return sessions[slotId] ?? null;
}

export function isSlotReplaying(
  sessions: ReplaySessionMap,
  slotId: string | null | undefined
): boolean {
  return getSlotReplaySession(sessions, slotId) !== null;
}

/** True if this slot should route paper trading through `replayPaperAccount`. */
export function getAccountKeyForSlot(
  sessions: ReplaySessionMap,
  slotId: string | null | undefined
): PaperAccountKey {
  return isSlotReplaying(sessions, slotId) ? 'replayPaperAccount' : 'paperAccount';
}

/** Derives the legacy single-slot `ReplayState` view for `ReplayController` from the active slot. */
export function toReplayViewState(
  sessions: ReplaySessionMap,
  activeSlotId: string
): ReplayState {
  const s = sessions[activeSlotId];
  if (!s) return EMPTY_REPLAY_STATE;
  return {
    active: true,
    pickingStart: s.pickingStart,
    playing: s.playing,
    speed: s.speed,
    cutoffTime: s.cutoffTime,
    slotId: s.slotId,
    useLowerTimeframe: s.useLowerTimeframe,
  };
}

/** Create a new replay session pinned to a slot's current market & timeframe. */
export function startSlotReplaySession(
  slot: Pick<ChartSlotConfig, 'id' | 'provider' | 'symbol' | 'timeframe'>
): SlotReplaySession {
  return {
    slotId: slot.id,
    provider: slot.provider,
    symbol: slot.symbol,
    timeframe: slot.timeframe,
    pickingStart: true,
    playing: false,
    speed: 1,
    cutoffTime: null,
    useLowerTimeframe: false,
    lastEvaluatedBarTime: null,
    lastReplayMark: null,
    lastReplayBarTime: null,
  };
}

/**
 * Strictly resolve a replay chart's current historical bar & close price at or before `cutoffTime`.
 * Never inspects live quotes, live price maps, or any candle whose open time is after `cutoffTime`.
 */
export function resolveReplayBarAndPrice(
  bars: Bar[],
  cutoffTime: number | null,
  tfMs: number,
  intrabar: boolean,
  subBars: Bar[] = []
): ReplayPriceResult | ReplayPriceError {
  if (cutoffTime === null || !Number.isFinite(cutoffTime)) {
    return { ok: false, reason: 'Select a replay start candle before trading in replay mode.' };
  }
  if (!Array.isArray(bars) || bars.length === 0) {
    return { ok: false, reason: 'Replay historical candles are not loaded yet.' };
  }
  const shown = buildReplayBars(bars, cutoffTime, tfMs, intrabar, subBars);
  if (shown.length === 0) {
    return { ok: false, reason: 'Replay cutoff is earlier than the loaded historical data.' };
  }
  const last = shown[shown.length - 1];
  if (last.time > cutoffTime) {
    return { ok: false, reason: 'Replay price resolution refused a future candle.' };
  }
  if (!isPositivePrice(last.close)) {
    return { ok: false, reason: 'Replay candle does not have a valid positive close price.' };
  }
  return { ok: true, price: last.close, bar: last };
}

/**
 * Returns completed replay candles that newly finished since `lastEvaluatedBarTime`,
 * strictly with `time <= cutoffTime`, ordered chronologically.
 * Returns `[]` if no new bar completed (prevents duplicate SL/TP evaluations and lookahead).
 */
export function resolveNewlyCompletedReplayBars(
  bars: Bar[],
  lastEvaluatedBarTime: number | null,
  cutoffTime: number | null,
  tfMs: number,
  intrabar: boolean
): Bar[] {
  if (cutoffTime === null || !Number.isFinite(cutoffTime) || bars.length === 0) return [];
  const latestDone = lastCompletedBar(bars, cutoffTime, tfMs, intrabar);
  if (!latestDone) return [];
  if (lastEvaluatedBarTime === null) {
    // Baseline anchor not set yet: caller should initialize lastEvaluatedBarTime without firing retroactive fills.
    return [];
  }
  if (latestDone.time <= lastEvaluatedBarTime) return [];
  return bars.filter((b) => b.time > lastEvaluatedBarTime && b.time <= latestDone.time);
}

/**
 * Remove replay session for a slot if its provider, symbol, or timeframe changed,
 * preventing stale historical cutoffs/prices from leaking onto a different market.
 */
export function clearReplaySessionIfSlotChanged(
  sessions: ReplaySessionMap,
  slot: Pick<ChartSlotConfig, 'id' | 'provider' | 'symbol' | 'timeframe'>
): ReplaySessionMap {
  const s = sessions[slot.id];
  if (!s) return sessions;
  if (s.provider === slot.provider && s.symbol === slot.symbol && s.timeframe === slot.timeframe) {
    return sessions;
  }
  const next = { ...sessions };
  delete next[slot.id];
  return next;
}

/**
 * Remove/stop replay sessions for slots that are no longer visible (e.g. layout shrunk from 2x2 to 1x1).
 * Leaves remaining visible replay and live slots completely untouched.
 */
export function pruneHiddenReplaySessions(
  sessions: ReplaySessionMap,
  visibleSlotIds: Set<string>
): ReplaySessionMap {
  let changed = false;
  const next: ReplaySessionMap = {};
  for (const [sid, session] of Object.entries(sessions)) {
    if (visibleSlotIds.has(sid)) {
      next[sid] = session;
    } else {
      changed = true;
    }
  }
  return changed ? next : sessions;
}

/** Resolve which account actually owns a position or order ID (never blindly uses global replay state). */
export function resolveOwningAccount(
  workspace: WorkspaceState,
  id: string,
  preferredAccount: PaperAccountKey,
  kind: 'position' | 'order'
): PaperAccountKey | null {
  const other: PaperAccountKey =
    preferredAccount === 'replayPaperAccount' ? 'paperAccount' : 'replayPaperAccount';
  const has = (acctKey: PaperAccountKey) =>
    kind === 'position'
      ? workspace[acctKey].positions.some((p) => p.id === id)
      : workspace[acctKey].orders.some((o) => o.id === id);
  if (has(preferredAccount)) return preferredAccount;
  if (has(other)) return other;
  return null;
}

/**
 * Find the isolated replay mark price for a replay position/symbol.
 * Priority:
 * - If `pos.slotId` is set: owning slot's replay mark -> position's stored `lastReplayPrice` -> `null`.
 *   (Never borrows a sibling replay slot's price from a different historical timestamp.)
 * - For legacy unscoped positions (`!pos.slotId`): any active replay session matching provider:symbol ->
 *   position's stored `lastReplayPrice` -> `null`.
 */
export function getReplayMarkForPosition(
  pos: Pick<PaperPosition, 'provider' | 'symbol' | 'slotId' | 'lastReplayPrice'>,
  sessions: ReplaySessionMap
): number | null {
  if (pos.slotId) {
    const owned = sessions[pos.slotId];
    if (
      owned &&
      owned.provider === pos.provider &&
      owned.symbol === pos.symbol &&
      isPositivePrice(owned.lastReplayMark)
    ) {
      return owned.lastReplayMark;
    }
    return isPositivePrice(pos.lastReplayPrice) ? pos.lastReplayPrice : null;
  }
  for (const s of Object.values(sessions)) {
    if (s.provider === pos.provider && s.symbol === pos.symbol && isPositivePrice(s.lastReplayMark)) {
      return s.lastReplayMark;
    }
  }
  return isPositivePrice(pos.lastReplayPrice) ? pos.lastReplayPrice : null;
}

/**
 * Return mark price for displaying P/L without cross-contaminating live and replay contexts.
 */
export function getPositionMarkPrice(
  pos: PaperPosition,
  accountKey: PaperAccountKey,
  ctx: {
    latestPrices: Record<string, number>;
    replaySessions: ReplaySessionMap;
  }
): number {
  if (accountKey === 'replayPaperAccount') {
    return getReplayMarkForPosition(pos, ctx.replaySessions) ?? pos.entryPrice;
  }
  const key = `${pos.provider}:${pos.symbol}`;
  const live = ctx.latestPrices[key];
  return isPositivePrice(live) ? live : pos.entryPrice;
}

export function computeUnrealizedPnl(
  account: PaperAccountState,
  accountKey: PaperAccountKey,
  ctx: {
    latestPrices: Record<string, number>;
    replaySessions: ReplaySessionMap;
  }
): number {
  return account.positions.reduce((acc, pos) => {
    const mark = getPositionMarkPrice(pos, accountKey, ctx);
    const diff = pos.side === 'long' ? mark - pos.entryPrice : pos.entryPrice - mark;
    return acc + diff * pos.qty;
  }, 0);
}

export function computeAccountEquity(
  account: PaperAccountState,
  accountKey: PaperAccountKey,
  ctx: {
    latestPrices: Record<string, number>;
    replaySessions: ReplaySessionMap;
  }
): number {
  return account.balance + computeUnrealizedPnl(account, accountKey, ctx);
}

/** Pure, deterministic bar-step executor for pending orders & SL/TP. */
export function stepPaperAccountOnBar(
  account: PaperAccountState,
  provider: ProviderId,
  symbol: string,
  price: number,
  barHigh: number,
  barLow: number,
  precision: number,
  onEvent?: (title: string, detail: string, tone: 'info' | 'success' | 'alert', sound: 'fill') => void,
  options?: {
    /** When provided (e.g. replay mode), only evaluate orders/positions owned by this slot (or unscoped legacy items). */
    slotId?: string;
    /** Explicit account label for metadata stamped onto newly opened positions. */
    accountKey?: PaperAccountKey;
    /** Timestamp recorded on fills/closes (defaults to `Date.now()`). */
    timestamp?: number;
  }
): { next: PaperAccountState; changed: boolean } {
  if (!isPositivePrice(price) || !Number.isFinite(barHigh) || !Number.isFinite(barLow)) {
    return { next: account, changed: false };
  }

  let changed = false;
  const slip = account.slippagePct ?? 0.0002;
  const feeRate = account.feeRate ?? 0.001;
  const now = options?.timestamp ?? Date.now();
  const scopeSlotId = options?.slotId;
  const accountKey = options?.accountKey;
  let balance = account.balance;
  let positions = [...account.positions];
  const history = [...account.history];

  const matchesScope = (item: { provider: ProviderId; symbol: string; slotId?: string }) => {
    if (item.provider !== provider || item.symbol !== symbol) return false;
    if (scopeSlotId && item.slotId && item.slotId !== scopeSlotId) return false;
    return true;
  };

  const orders = account.orders.map((ord) => {
    if (ord.status !== 'pending' || !matchesScope(ord)) {
      return ord;
    }

    // Check stop_limit trigger first
    if (ord.type === 'stop_limit' && ord.stopPrice) {
      const triggered =
        (ord.side === 'buy' && barHigh >= ord.stopPrice) ||
        (ord.side === 'sell' && barLow <= ord.stopPrice);
      if (!triggered) return ord;
      const lim = ord.limitPrice || ord.stopPrice;
      const limHit =
        (ord.side === 'buy' && barLow <= lim) || (ord.side === 'sell' && barHigh >= lim);
      if (!limHit) {
        changed = true;
        return { ...ord, type: 'limit' as const };
      }
      changed = true;
      const fillP = ord.side === 'buy' ? lim * (1 + slip) : lim * (1 - slip);
      const entryFee = fillP * ord.qty * feeRate;
      balance -= entryFee;
      positions.push({
        id: `pos_${now}_${Math.random().toString(36).slice(2, 5)}`,
        provider: ord.provider,
        symbol: ord.symbol,
        displayName: ord.displayName,
        side: ord.side === 'buy' ? 'long' : 'short',
        qty: ord.qty,
        entryPrice: fillP,
        stopLoss: ord.stopLoss,
        takeProfit: ord.takeProfit,
        drawingId: ord.drawingId,
        leverage: ord.leverage,
        openedAt: now,
        entryFee,
        slotId: ord.slotId ?? scopeSlotId,
        accountKey: ord.accountKey ?? accountKey,
        lastReplayPrice: accountKey === 'replayPaperAccount' ? price : undefined,
      });
      onEvent?.(
        `Stop-Limit Filled · ${ord.displayName}`,
        `${ord.side.toUpperCase()} ${ord.qty} @ ${formatPrice(fillP, precision)}`,
        'success',
        'fill'
      );
      return { ...ord, status: 'filled' as const, filledAt: now, filledPrice: fillP };
    }

    if (!ord.limitPrice) return ord;
    const shouldFill =
      (ord.type === 'limit' && ord.side === 'buy' && barLow <= ord.limitPrice) ||
      (ord.type === 'limit' && ord.side === 'sell' && barHigh >= ord.limitPrice) ||
      (ord.type === 'stop' && ord.side === 'buy' && barHigh >= ord.limitPrice) ||
      (ord.type === 'stop' && ord.side === 'sell' && barLow <= ord.limitPrice);

    if (!shouldFill) return ord;
    changed = true;
    const fillP =
      ord.type === 'stop'
        ? ord.side === 'buy'
          ? ord.limitPrice * (1 + slip)
          : ord.limitPrice * (1 - slip)
        : ord.limitPrice;
    const entryFee = fillP * ord.qty * feeRate;
    balance -= entryFee;
    positions.push({
      id: `pos_${now}_${Math.random().toString(36).slice(2, 5)}`,
      provider: ord.provider,
      symbol: ord.symbol,
      displayName: ord.displayName,
      side: ord.side === 'buy' ? 'long' : 'short',
      qty: ord.qty,
      entryPrice: fillP,
      stopLoss: ord.stopLoss,
      takeProfit: ord.takeProfit,
      drawingId: ord.drawingId,
      leverage: ord.leverage,
      openedAt: now,
      entryFee,
      slotId: ord.slotId ?? scopeSlotId,
      accountKey: ord.accountKey ?? accountKey,
      lastReplayPrice: accountKey === 'replayPaperAccount' ? price : undefined,
    });
    onEvent?.(
      `Order Filled · ${ord.displayName}`,
      `${ord.side.toUpperCase()} ${ord.qty} @ ${formatPrice(fillP, precision)}`,
      'success',
      'fill'
    );
    return { ...ord, status: 'filled' as const, filledAt: now, filledPrice: fillP };
  });

  // Evaluate Stop-Loss / Take-Profit (Stop evaluated conservatively before TP)
  const remaining: PaperPosition[] = [];
  for (const pos of positions) {
    if (!matchesScope(pos)) {
      remaining.push(pos);
      continue;
    }
    let hitReason: 'stop_loss' | 'take_profit' | null = null;
    let exitPrice = price;
    if (pos.side === 'long') {
      if (pos.stopLoss && barLow <= pos.stopLoss) {
        hitReason = 'stop_loss';
        exitPrice = pos.stopLoss * (1 - slip);
      } else if (pos.takeProfit && barHigh >= pos.takeProfit) {
        hitReason = 'take_profit';
        exitPrice = pos.takeProfit;
      }
    } else {
      if (pos.stopLoss && barHigh >= pos.stopLoss) {
        hitReason = 'stop_loss';
        exitPrice = pos.stopLoss * (1 + slip);
      } else if (pos.takeProfit && barLow <= pos.takeProfit) {
        hitReason = 'take_profit';
        exitPrice = pos.takeProfit;
      }
    }

    if (!hitReason) {
      if (accountKey === 'replayPaperAccount' && pos.lastReplayPrice !== price) {
        changed = true;
        remaining.push({ ...pos, lastReplayPrice: price });
      } else {
        remaining.push(pos);
      }
      continue;
    }
    changed = true;
    const rawPnl =
      (pos.side === 'long' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.qty;
    const exitFee = exitPrice * pos.qty * feeRate;
    const pnl = rawPnl - exitFee;
    const cost = pos.entryPrice * pos.qty;
    balance += pnl;
    history.unshift({
      id: `tr_${now}_${Math.random().toString(36).slice(2, 5)}`,
      provider: pos.provider,
      symbol: pos.symbol,
      displayName: pos.displayName,
      side: pos.side,
      qty: pos.qty,
      entryPrice: pos.entryPrice,
      exitPrice,
      feePaid: (pos.entryFee || 0) + exitFee,
      realizedPnl: pnl,
      realizedPnlPercent: cost > 0 ? (pnl / cost) * 100 * pos.leverage : 0,
      openedAt: pos.openedAt,
      closedAt: now,
      reason: hitReason,
    });
    onEvent?.(
      `${hitReason === 'take_profit' ? 'Take Profit' : 'Stop Loss'} Hit`,
      `${pos.displayName} closed @ ${formatPrice(exitPrice, precision)} (${
        pnl >= 0 ? '+' : ''
      }$${pnl.toFixed(2)})`,
      pnl >= 0 ? 'success' : 'alert',
      'fill'
    );
  }

  let equityHistory = account.equityHistory || [];
  if (changed) {
    equityHistory = [...equityHistory.slice(-199), { time: now, equity: balance }];
  }

  return {
    changed,
    next: {
      ...account,
      balance,
      positions: remaining,
      orders,
      history,
      equityHistory,
    },
  };
}

/** Place a live or replay order with strict price-source and account isolation. */
export function placePaperOrder(
  workspace: WorkspaceState,
  params: {
    orderInput: Omit<PaperOrder, 'id' | 'status' | 'createdAt'>;
    slotId: string;
    replaySessions: ReplaySessionMap;
    /** Strictly required for replay market orders — resolved from the replay slot's historical bars <= cutoffTime. */
    replayPrice?: number | null;
    replayBarTime?: number | null;
    replayError?: string;
    /** Live-only quotes/prices — never read when the slot is replaying. */
    liveBestQuotes?: Record<string, { bid: number; ask: number }>;
    liveLatestPrices?: Record<string, number>;
    timestamp?: number;
  }
): PaperOpResult {
  const { orderInput, slotId, replaySessions } = params;
  if (!Number.isFinite(orderInput.qty) || orderInput.qty <= 0) {
    return { ok: false, workspace, error: 'Order quantity must be greater than zero.', events: [] };
  }
  const accountKey = getAccountKeyForSlot(replaySessions, slotId);
  const now = params.timestamp ?? Date.now();
  const id = `ord_${now}_${Math.random().toString(36).slice(2, 5)}`;

  if (orderInput.type === 'market') {
    let basePrice = 0;
    if (accountKey === 'replayPaperAccount') {
      // STRICT REPLAY RULE: never fall back to live quotes, live latestPrices, or arbitrary limitPrice.
      if (!isPositivePrice(params.replayPrice)) {
        return {
          ok: false,
          workspace,
          accountKey,
          error: params.replayError || 'No valid historical replay price is available at the current cutoff.',
          events: [
            {
              title: 'Replay Order Rejected',
              detail: params.replayError || 'No valid historical replay price is available at the current cutoff.',
              tone: 'alert',
            },
          ],
        };
      }
      basePrice = params.replayPrice;
    } else {
      const key = `${orderInput.provider}:${orderInput.symbol}`;
      const q = params.liveBestQuotes?.[key];
      const livePx =
        orderInput.side === 'buy'
          ? q?.ask || params.liveLatestPrices?.[key] || orderInput.limitPrice || 0
          : q?.bid || params.liveLatestPrices?.[key] || orderInput.limitPrice || 0;
      if (!isPositivePrice(livePx)) {
        return {
          ok: false,
          workspace,
          accountKey,
          error: 'No valid live market price is available yet.',
          events: [
            {
              title: 'Order Rejected',
              detail: 'No valid live market price is available yet.',
              tone: 'alert',
            },
          ],
        };
      }
      basePrice = livePx;
    }

    const acct = workspace[accountKey];
    const slip = acct.slippagePct ?? 0.0002;
    const feeRate = acct.feeRate ?? 0.001;
    const fillPrice =
      orderInput.side === 'buy' ? basePrice * (1 + slip) : basePrice * (1 - slip);
    const entryFee = fillPrice * orderInput.qty * feeRate;
    const pos: PaperPosition = {
      id: `pos_${now}_${Math.random().toString(36).slice(2, 5)}`,
      provider: orderInput.provider,
      symbol: orderInput.symbol,
      displayName: orderInput.displayName,
      side: orderInput.side === 'buy' ? 'long' : 'short',
      qty: orderInput.qty,
      entryPrice: fillPrice,
      stopLoss: orderInput.stopLoss,
      takeProfit: orderInput.takeProfit,
      drawingId: orderInput.drawingId,
      leverage: orderInput.leverage,
      openedAt: accountKey === 'replayPaperAccount' && params.replayBarTime ? params.replayBarTime : now,
      entryFee,
      slotId,
      accountKey,
      lastReplayPrice: accountKey === 'replayPaperAccount' ? basePrice : undefined,
    };
    const nextBal = acct.balance - entryFee;
    const filledOrder: PaperOrder = {
      ...orderInput,
      id,
      status: 'filled',
      createdAt: accountKey === 'replayPaperAccount' && params.replayBarTime ? params.replayBarTime : now,
      filledAt: accountKey === 'replayPaperAccount' && params.replayBarTime ? params.replayBarTime : now,
      filledPrice: fillPrice,
      slotId,
      accountKey,
    };

    return {
      ok: true,
      accountKey,
      fillPrice,
      workspace: {
        ...workspace,
        [accountKey]: {
          ...acct,
          balance: nextBal,
          positions: [pos, ...acct.positions],
          orders: [filledOrder, ...acct.orders],
          equityHistory: [
            ...(acct.equityHistory || []).slice(-199),
            { time: now, equity: nextBal },
          ],
        },
      },
      events: [
        {
          title: `${accountKey === 'replayPaperAccount' ? 'Replay ' : ''}Position Opened · ${orderInput.displayName}`,
          detail: `${orderInput.side.toUpperCase()} ${orderInput.qty} @ ${formatPrice(fillPrice, 2)}`,
          tone: 'success',
          sound: 'fill',
        },
      ],
    };
  }

  // Pending order (limit / stop / stop_limit)
  if (!isPositivePrice(orderInput.limitPrice)) {
    return {
      ok: false,
      workspace,
      accountKey,
      error: 'Pending orders require a valid positive price.',
      events: [{ title: 'Order Rejected', detail: 'Enter a valid positive price.', tone: 'alert' }],
    };
  }
  if (orderInput.type === 'stop_limit' && !isPositivePrice(orderInput.stopPrice)) {
    return {
      ok: false,
      workspace,
      accountKey,
      error: 'Stop-limit orders require a valid positive trigger price.',
      events: [{ title: 'Order Rejected', detail: 'Enter a valid positive stop trigger price.', tone: 'alert' }],
    };
  }

  const acct = workspace[accountKey];
  const createdOrder: PaperOrder = {
    ...orderInput,
    id,
    status: 'pending',
    createdAt: accountKey === 'replayPaperAccount' && params.replayBarTime ? params.replayBarTime : now,
    slotId,
    accountKey,
  };
  return {
    ok: true,
    accountKey,
    workspace: {
      ...workspace,
      [accountKey]: {
        ...acct,
        orders: [createdOrder, ...acct.orders],
      },
    },
    events: [
      {
        title: `${accountKey === 'replayPaperAccount' ? 'Replay ' : ''}Order Placed · ${orderInput.displayName}`,
        detail: `${orderInput.type.toUpperCase()} ${orderInput.side.toUpperCase()} @ ${orderInput.limitPrice}`,
        tone: 'info',
      },
    ],
  };
}

/** Close a position strictly in its owning account with the correct market price source. */
export function closePaperPosition(
  workspace: WorkspaceState,
  params: {
    posId: string;
    preferredAccount: PaperAccountKey;
    replaySessions: ReplaySessionMap;
    /** Optional explicit replay price (resolved from the owning slot's bars <= cutoff). */
    replayPriceOverride?: number | null;
    /** Live-only price map — never used when closing a replay position. */
    liveLatestPrices: Record<string, number>;
    timestamp?: number;
  }
): PaperOpResult {
  const owningKey = resolveOwningAccount(workspace, params.posId, params.preferredAccount, 'position');
  if (!owningKey) {
    return {
      ok: false,
      workspace,
      error: 'Position not found.',
      events: [],
    };
  }
  const acct = workspace[owningKey];
  const pos = acct.positions.find((p) => p.id === params.posId);
  if (!pos) return { ok: false, workspace, error: 'Position not found.', events: [] };

  let mark = 0;
  if (owningKey === 'replayPaperAccount') {
    const replayPx = isPositivePrice(params.replayPriceOverride)
      ? params.replayPriceOverride
      : getReplayMarkForPosition(pos, params.replaySessions);
    if (!isPositivePrice(replayPx)) {
      return {
        ok: false,
        workspace,
        accountKey: owningKey,
        error: 'Cannot close replay position without a valid historical replay price.',
        events: [
          {
            title: 'Replay Close Rejected',
            detail: 'No valid historical replay price is available for this position.',
            tone: 'alert',
          },
        ],
      };
    }
    mark = replayPx;
  } else {
    const key = `${pos.provider}:${pos.symbol}`;
    const livePx = params.liveLatestPrices[key];
    if (!isPositivePrice(livePx)) {
      return {
        ok: false,
        workspace,
        accountKey: owningKey,
        error: 'Cannot close live position without a valid live market price.',
        events: [
          {
            title: 'Close Rejected',
            detail: 'No valid live market price is available yet.',
            tone: 'alert',
          },
        ],
      };
    }
    mark = livePx;
  }

  const now = params.timestamp ?? Date.now();
  const slip = acct.slippagePct ?? 0.0002;
  const feeRate = acct.feeRate ?? 0.001;
  const exitPrice = pos.side === 'long' ? mark * (1 - slip) : mark * (1 + slip);
  const exitFee = exitPrice * pos.qty * feeRate;
  const rawPnl =
    (pos.side === 'long' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.qty;
  const pnl = rawPnl - exitFee;
  const cost = pos.entryPrice * pos.qty;
  const nextBal = acct.balance + pnl;

  return {
    ok: true,
    accountKey: owningKey,
    fillPrice: exitPrice,
    workspace: {
      ...workspace,
      [owningKey]: {
        ...acct,
        balance: nextBal,
        positions: acct.positions.filter((p) => p.id !== pos.id),
        history: [
          {
            id: `tr_${now}_${Math.random().toString(36).slice(2, 5)}`,
            provider: pos.provider,
            symbol: pos.symbol,
            displayName: pos.displayName,
            side: pos.side,
            qty: pos.qty,
            entryPrice: pos.entryPrice,
            exitPrice,
            feePaid: (pos.entryFee || 0) + exitFee,
            realizedPnl: pnl,
            realizedPnlPercent: cost > 0 ? (pnl / cost) * 100 * pos.leverage : 0,
            openedAt: pos.openedAt,
            closedAt: now,
            reason: 'manual',
          },
          ...acct.history,
        ],
        equityHistory: [
          ...(acct.equityHistory || []).slice(-199),
          { time: now, equity: nextBal },
        ],
      },
    },
    events: [
      {
        title: `${owningKey === 'replayPaperAccount' ? 'Replay ' : ''}Position Closed · ${pos.displayName}`,
        detail: `Closed @ ${formatPrice(exitPrice, 2)} (${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)})`,
        tone: pnl >= 0 ? 'success' : 'alert',
        sound: 'fill',
      },
    ],
  };
}

/** Cancel a pending order strictly in its owning account. */
export function cancelPaperOrder(
  workspace: WorkspaceState,
  params: { orderId: string; preferredAccount: PaperAccountKey }
): PaperOpResult {
  const owningKey = resolveOwningAccount(workspace, params.orderId, params.preferredAccount, 'order');
  if (!owningKey) {
    return { ok: false, workspace, error: 'Order not found.', events: [] };
  }
  const acct = workspace[owningKey];
  return {
    ok: true,
    accountKey: owningKey,
    workspace: {
      ...workspace,
      [owningKey]: {
        ...acct,
        orders: acct.orders.map((o) =>
          o.id === params.orderId && o.status === 'pending' ? { ...o, status: 'canceled' } : o
        ),
      },
    },
    events: [],
  };
}

/** Update SL/TP strictly on the position's owning account. */
export function updatePaperPositionSLTP(
  workspace: WorkspaceState,
  params: {
    posId: string;
    preferredAccount: PaperAccountKey;
    stopLoss?: number;
    takeProfit?: number;
  }
): PaperOpResult {
  const owningKey = resolveOwningAccount(workspace, params.posId, params.preferredAccount, 'position');
  if (!owningKey) {
    return { ok: false, workspace, error: 'Position not found.', events: [] };
  }
  const clean = (v?: number) => (v !== undefined && Number.isFinite(v) && v > 0 ? v : undefined);
  const sl = clean(params.stopLoss);
  const tp = clean(params.takeProfit);
  const acct = workspace[owningKey];
  return {
    ok: true,
    accountKey: owningKey,
    workspace: {
      ...workspace,
      [owningKey]: {
        ...acct,
        positions: acct.positions.map((p) =>
          p.id === params.posId ? { ...p, stopLoss: sl, takeProfit: tp } : p
        ),
      },
    },
    events: [],
  };
}

/** Reset only the specified account (`paperAccount` or `replayPaperAccount`). */
export function resetPaperAccountState(
  workspace: WorkspaceState,
  params: {
    accountKey: PaperAccountKey;
    startingBalance: number;
    feeRate?: number;
    slippagePct?: number;
    createEmpty: (balance: number) => PaperAccountState;
  }
): WorkspaceState {
  const acct = workspace[params.accountKey];
  const fresh = params.createEmpty(Math.max(100, Number.isFinite(params.startingBalance) ? params.startingBalance : 100000));
  return {
    ...workspace,
    [params.accountKey]: {
      ...fresh,
      feeRate: params.feeRate ?? acct.feeRate,
      slippagePct: params.slippagePct ?? acct.slippagePct,
    },
  };
}

/** Update fee/slippage settings only on the specified account. */
export function updatePaperAccountSettingsState(
  workspace: WorkspaceState,
  params: { accountKey: PaperAccountKey; feeRate: number; slippagePct: number }
): WorkspaceState {
  const acct = workspace[params.accountKey];
  return {
    ...workspace,
    [params.accountKey]: {
      ...acct,
      feeRate: Math.max(0, Number.isFinite(params.feeRate) ? params.feeRate : acct.feeRate),
      slippagePct: Math.max(0, Number.isFinite(params.slippagePct) ? params.slippagePct : acct.slippagePct),
    },
  };
}
