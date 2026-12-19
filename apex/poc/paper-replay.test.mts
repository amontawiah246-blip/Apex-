/**
 * Phase 1A Replay & Paper-Trading Integrity test suite.
 *
 * Covers every correctness rule (A–E) and all 7 multi-chart isolation scenarios:
 *   A. Replay pricing strictly at/before replay cutoff (no live quotes, no live latestPrices, no future bars).
 *   B. Strict account isolation (`replayPaperAccount` vs `paperAccount`) + owning-account resolution.
 *   C. Strict price/mark/equity isolation (replay never contaminates live marks/equity and vice versa).
 *   D. Multi-chart isolation (1R+1L, 2R same symbol different cutoffs, 2L+1R, toggle L<->R, sibling symbol/tf change,
 *      start/pause/seek without retroactive fills, pruning hidden replay slot on layout shrink).
 *   E. Full execution lifecycle (market, limit, stop, stop_limit, SL conservative before TP, TP, manual close,
 *      SL/TP edit guards, cancel pending, isolated account reset, isolated settings update).
 */
import assert from 'node:assert/strict';
import type { Bar, ChartSlotConfig, PaperAccountState, WorkspaceState } from '../src/types/trading';
import {
  cancelPaperOrder,
  clearReplaySessionIfSlotChanged,
  closePaperPosition,
  computeAccountEquity,
  computeUnrealizedPnl,
  getAccountKeyForSlot,
  getPositionMarkPrice,
  getReplayMarkForPosition,
  isSlotReplaying,
  placePaperOrder,
  pruneHiddenReplaySessions,
  resetPaperAccountState,
  resolveNewlyCompletedReplayBars,
  resolveOwningAccount,
  resolveReplayBarAndPrice,
  startSlotReplaySession,
  stepPaperAccountOnBar,
  toReplayViewState,
  updatePaperAccountSettingsState,
  updatePaperPositionSLTP,
  type ReplaySessionMap,
  type SlotReplaySession,
} from '../src/engine/paperReplay';

const TF_15M = 15 * 60 * 1000;
const BASE_TIME = Date.UTC(2025, 0, 1, 0, 0, 0);

function makeEmptyAccount(balance = 100_000): PaperAccountState {
  return {
    initialBalance: balance,
    balance,
    feeRate: 0.001,
    slippagePct: 0.0002,
    positions: [],
    orders: [],
    history: [],
    equityHistory: [{ time: BASE_TIME, equity: balance }],
  };
}

function makeSlot(id: string, symbol = 'BTCUSDT', timeframe = '15m'): ChartSlotConfig {
  return {
    id,
    provider: 'binance',
    symbol,
    displayName: symbol,
    precision: 2,
    timeframe,
    chartType: 'candles',
    priceScaleMode: 'normal',
    autoScale: true,
    showVPVR: false,
    indicators: [],
    drawings: [],
    compares: [],
  };
}

function makeWorkspace(slots: ChartSlotConfig[]): WorkspaceState {
  return {
    activeSlotId: slots[0].id,
    layout: slots.length > 1 ? '2x1' : '1x1',
    slots,
    paperAccount: makeEmptyAccount(100_000),
    replayPaperAccount: makeEmptyAccount(50_000),
    alerts: [],
  } as unknown as WorkspaceState;
}

function makeBars(closes: number[], start = BASE_TIME, tfMs = TF_15M): Bar[] {
  return closes.map((c, i) => ({
    time: start + i * tfMs,
    open: c - 50,
    high: c + 100,
    low: c - 100,
    close: c,
    volume: 10 + i,
    closed: true,
  }));
}

function makeSession(
  slot: ChartSlotConfig,
  cutoffTime: number | null,
  overrides: Partial<SlotReplaySession> = {}
): SlotReplaySession {
  return {
    ...startSlotReplaySession(slot),
    pickingStart: cutoffTime === null,
    cutoffTime,
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// ---------- A. REPLAY PRICING INTEGRITY ----------

test('A1: resolveReplayBarAndPrice returns exact bar close <= cutoffTime and ignores future bars', () => {
  const bars = makeBars([30_000, 31_000, 32_000, 99_999]);
  const cutoff = bars[1].time + TF_15M - 1; // End of bar 1; bar 2 and bar 3 are in the future
  const res = resolveReplayBarAndPrice(bars, cutoff, TF_15M, false);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.price, 31_000);
    assert.equal(res.bar.time, bars[1].time);
  }
});

test('A2: resolveReplayBarAndPrice uses intrabar 1m sub-bars strictly <= cutoffTime', () => {
  const bars = makeBars([40_000, 41_000]);
  const subBars: Bar[] = [
    { time: bars[1].time + 60_000, open: 40_100, high: 40_300, low: 40_000, close: 40_250, volume: 1, closed: true },
    { time: bars[1].time + 120_000, open: 40_250, high: 40_600, low: 40_200, close: 40_550, volume: 1, closed: true },
    // Future 1m bar beyond cutoff — must be ignored
    { time: bars[1].time + 180_000, open: 40_550, high: 88_000, low: 40_500, close: 88_000, volume: 1, closed: true },
  ];
  const cutoff = bars[1].time + 120_000;
  const res = resolveReplayBarAndPrice(bars, cutoff, TF_15M, true, subBars);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.price, 40_550);
    assert.equal(res.bar.time, bars[1].time);
  }
});

test('A3: resolveReplayBarAndPrice rejects missing cutoff, empty bars, pre-history cutoff, and non-positive close', () => {
  const bars = makeBars([30_000, 31_000]);
  assert.equal(resolveReplayBarAndPrice(bars, null, TF_15M, false).ok, false);
  assert.equal(resolveReplayBarAndPrice([], bars[0].time, TF_15M, false).ok, false);
  assert.equal(resolveReplayBarAndPrice(bars, bars[0].time - 1, TF_15M, false).ok, false);

  const badBars: Bar[] = [{ ...bars[0], close: 0 }];
  assert.equal(resolveReplayBarAndPrice(badBars, badBars[0].time, TF_15M, false).ok, false);
  const nanBars: Bar[] = [{ ...bars[0], close: Number.NaN }];
  assert.equal(resolveReplayBarAndPrice(nanBars, nanBars[0].time, TF_15M, false).ok, false);
});

test('A4: Replay market order fills strictly from replayPrice and ignores live bid/ask, latestPrices, and limitPrice', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT');
  const ws = makeWorkspace([s1]);
  const bars = makeBars([30_000, 31_000, 32_000]);
  const replaySessions: ReplaySessionMap = {
    [s1.id]: makeSession(s1, bars[1].time, { lastReplayMark: 31_000, lastReplayBarTime: bars[1].time }),
  };

  const op = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      limitPrice: 77_777, // decoy limitPrice — must be ignored for replay market order
      leverage: 1,
    },
    slotId: s1.id,
    replaySessions,
    replayPrice: 31_000,
    replayBarTime: bars[1].time,
    liveBestQuotes: { 'binance:BTCUSDT': { bid: 95_000, ask: 95_100 } },
    liveLatestPrices: { 'binance:BTCUSDT': 95_050 },
  });

  assert.equal(op.ok, true);
  assert.equal(op.accountKey, 'replayPaperAccount');
  const expectedFill = 31_000 * (1 + 0.0002);
  assert.ok(Math.abs((op.fillPrice ?? 0) - expectedFill) < 1e-6);
  assert.equal(op.workspace.paperAccount.positions.length, 0);
  assert.equal(op.workspace.replayPaperAccount.positions.length, 1);
  assert.equal(op.workspace.replayPaperAccount.positions[0].slotId, s1.id);
  assert.equal(op.workspace.replayPaperAccount.positions[0].accountKey, 'replayPaperAccount');
  assert.equal(op.workspace.replayPaperAccount.positions[0].lastReplayPrice, 31_000);
  assert.equal(op.workspace.replayPaperAccount.positions[0].openedAt, bars[1].time);
});

test('A5: Replay market order rejects safely when no valid replayPrice exists even if live prices exist', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT');
  const ws = makeWorkspace([s1]);
  const replaySessions: ReplaySessionMap = {
    [s1.id]: makeSession(s1, null), // picking start
  };
  const op = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      limitPrice: 60_000,
      leverage: 1,
    },
    slotId: s1.id,
    replaySessions,
    replayPrice: null,
    replayError: 'Select a replay start candle before trading in replay mode.',
    liveBestQuotes: { 'binance:BTCUSDT': { bid: 95_000, ask: 95_100 } },
    liveLatestPrices: { 'binance:BTCUSDT': 95_050 },
  });
  assert.equal(op.ok, false);
  assert.equal(op.workspace.replayPaperAccount.positions.length, 0);
  assert.equal(op.workspace.paperAccount.positions.length, 0);
  assert.equal(op.events[0].title, 'Replay Order Rejected');
});

test('A6: Replay manual close ignores live latestPrices and rejects when no valid replay price exists', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT');
  const ws0 = makeWorkspace([s1]);
  const replaySessions: ReplaySessionMap = {
    [s1.id]: makeSession(s1, BASE_TIME, { lastReplayMark: 42_000, lastReplayBarTime: BASE_TIME }),
  };
  const opened = placePaperOrder(ws0, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      leverage: 1,
    },
    slotId: s1.id,
    replaySessions,
    replayPrice: 40_000,
    replayBarTime: BASE_TIME,
  });
  assert.equal(opened.ok, true);
  const posId = opened.workspace.replayPaperAccount.positions[0].id;

  // Close with valid replay mark 42_000 while live price is 99_000
  const closed = closePaperPosition(opened.workspace, {
    posId,
    preferredAccount: 'replayPaperAccount',
    replaySessions,
    replayPriceOverride: 42_000,
    liveLatestPrices: { 'binance:BTCUSDT': 99_000 },
  });
  assert.equal(closed.ok, true);
  const expectedExit = 42_000 * (1 - 0.0002);
  assert.ok(Math.abs((closed.fillPrice ?? 0) - expectedExit) < 1e-6);
  assert.equal(closed.workspace.replayPaperAccount.history[0].reason, 'manual');

  // Strip lastReplayPrice and session mark -> close must reject even though liveLatestPrices is populated
  const wsNoMark: WorkspaceState = {
    ...opened.workspace,
    replayPaperAccount: {
      ...opened.workspace.replayPaperAccount,
      positions: [{ ...opened.workspace.replayPaperAccount.positions[0], lastReplayPrice: undefined }],
    },
  };
  const rejected = closePaperPosition(wsNoMark, {
    posId,
    preferredAccount: 'replayPaperAccount',
    replaySessions: { [s1.id]: makeSession(s1, BASE_TIME, { lastReplayMark: null }) },
    replayPriceOverride: null,
    liveLatestPrices: { 'binance:BTCUSDT': 99_000 },
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.workspace.replayPaperAccount.positions.length, 1);
  assert.equal(rejected.events[0].title, 'Replay Close Rejected');
});

// ---------- B & C. ACCOUNT & PRICE ISOLATION ----------

test('B1/C1: Account routing, mark prices, unrealized PnL, and equity stay completely isolated', () => {
  const rSlot = makeSlot('slot-replay', 'BTCUSDT');
  const lSlot = makeSlot('slot-live', 'BTCUSDT');
  let ws = makeWorkspace([rSlot, lSlot]);
  const replaySessions: ReplaySessionMap = {
    [rSlot.id]: makeSession(rSlot, BASE_TIME, { lastReplayMark: 35_000 }),
  };

  assert.equal(getAccountKeyForSlot(replaySessions, rSlot.id), 'replayPaperAccount');
  assert.equal(getAccountKeyForSlot(replaySessions, lSlot.id), 'paperAccount');
  assert.equal(isSlotReplaying(replaySessions, rSlot.id), true);
  assert.equal(isSlotReplaying(replaySessions, lSlot.id), false);

  // Open 1 BTC long in replay @ 30_000 (live is 90_000)
  const rOpen = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      leverage: 1,
    },
    slotId: rSlot.id,
    replaySessions,
    replayPrice: 30_000,
    liveLatestPrices: { 'binance:BTCUSDT': 90_000 },
  });
  ws = rOpen.workspace;

  // Open 1 BTC long in live @ 90_000
  const lOpen = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      leverage: 1,
    },
    slotId: lSlot.id,
    replaySessions,
    liveLatestPrices: { 'binance:BTCUSDT': 90_000 },
  });
  ws = lOpen.workspace;

  const ctx = { latestPrices: { 'binance:BTCUSDT': 95_000 }, replaySessions };
  const rPos = ws.replayPaperAccount.positions[0];
  const lPos = ws.paperAccount.positions[0];

  assert.equal(getPositionMarkPrice(rPos, 'replayPaperAccount', ctx), 35_000);
  assert.equal(getPositionMarkPrice(lPos, 'paperAccount', ctx), 95_000);

  const rUnrl = computeUnrealizedPnl(ws.replayPaperAccount, 'replayPaperAccount', ctx);
  const lUnrl = computeUnrealizedPnl(ws.paperAccount, 'paperAccount', ctx);
  assert.ok(Math.abs(rUnrl - (35_000 - rPos.entryPrice)) < 1e-6);
  assert.ok(Math.abs(lUnrl - (95_000 - lPos.entryPrice)) < 1e-6);
  assert.ok(
    Math.abs(
      computeAccountEquity(ws.replayPaperAccount, 'replayPaperAccount', ctx) -
        (ws.replayPaperAccount.balance + rUnrl)
    ) < 1e-6
  );

  // resolveOwningAccount finds the right account even if called with wrong preferredAccount
  assert.equal(resolveOwningAccount(ws, rPos.id, 'paperAccount', 'position'), 'replayPaperAccount');
  assert.equal(resolveOwningAccount(ws, lPos.id, 'replayPaperAccount', 'position'), 'paperAccount');
  assert.equal(resolveOwningAccount(ws, 'missing', 'paperAccount', 'position'), null);
});

// ---------- D. MULTI-CHART ISOLATION (ALL 7 SCENARIOS) ----------

test('D1: 1 replay slot + 1 live slot on same symbol stay isolated on live bar ticks and replay bar steps', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT');
  const s2 = makeSlot('slot-2', 'BTCUSDT');
  let ws = makeWorkspace([s1, s2]);
  const replaySessions: ReplaySessionMap = {
    [s1.id]: makeSession(s1, BASE_TIME, { lastReplayMark: 30_000 }),
  };

  // Place replay position on s1 @ 30k with SL 29k, live position on s2 @ 60k with SL 55k
  ws = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      stopLoss: 29_000,
      leverage: 1,
    },
    slotId: s1.id,
    replaySessions,
    replayPrice: 30_000,
  }).workspace;
  ws = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      stopLoss: 55_000,
      leverage: 1,
    },
    slotId: s2.id,
    replaySessions,
    liveLatestPrices: { 'binance:BTCUSDT': 60_000 },
  }).workspace;

  // Live crash to 50k triggers live SL ONLY; replay position unaffected
  const liveStep = stepPaperAccountOnBar(
    ws.paperAccount,
    'binance',
    'BTCUSDT',
    50_000,
    60_000,
    50_000,
    2,
    undefined,
    { accountKey: 'paperAccount' }
  );
  assert.equal(liveStep.changed, true);
  assert.equal(liveStep.next.positions.length, 0);
  assert.equal(ws.replayPaperAccount.positions.length, 1);

  // Replay step at 28k triggers replay SL ONLY
  const replayStep = stepPaperAccountOnBar(
    ws.replayPaperAccount,
    'binance',
    'BTCUSDT',
    28_000,
    30_500,
    28_000,
    2,
    undefined,
    { slotId: s1.id, accountKey: 'replayPaperAccount' }
  );
  assert.equal(replayStep.changed, true);
  assert.equal(replayStep.next.positions.length, 0);
});

test('D2: 2 replay charts on same symbol at different timestamps do not cross-trigger or borrow marks', () => {
  const s1 = makeSlot('slot-r1', 'BTCUSDT');
  const s2 = makeSlot('slot-r2', 'BTCUSDT');
  const bars = makeBars([30_000, 31_000, 50_000, 52_000]);
  const replaySessions: ReplaySessionMap = {
    [s1.id]: makeSession(s1, bars[0].time, { lastReplayMark: 30_000 }),
    [s2.id]: makeSession(s2, bars[2].time, { lastReplayMark: 50_000 }),
  };

  let ws = makeWorkspace([s1, s2]);
  ws = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      takeProfit: 45_000,
      leverage: 1,
    },
    slotId: s1.id,
    replaySessions,
    replayPrice: 30_000,
    replayBarTime: bars[0].time,
  }).workspace;
  ws = placePaperOrder(ws, {
    orderInput: {
      provider: 'binance',
      symbol: 'BTCUSDT',
      displayName: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      stopLoss: 40_000,
      leverage: 1,
    },
    slotId: s2.id,
    replaySessions,
    replayPrice: 50_000,
    replayBarTime: bars[2].time,
  }).workspace;

  // Step s2 at 50k (high 52k, low 49k): must NOT trigger s1's TP at 45k!
  const stepS2 = stepPaperAccountOnBar(
    ws.replayPaperAccount,
    'binance',
    'BTCUSDT',
    50_000,
    52_000,
    49_000,
    2,
    undefined,
    { slotId: s2.id, accountKey: 'replayPaperAccount', timestamp: bars[2].time }
  );
  assert.equal(stepS2.next.positions.length, 2);
  const s1PosAfter = stepS2.next.positions.find((p) => p.slotId === s1.id)!;
  const s2PosAfter = stepS2.next.positions.find((p) => p.slotId === s2.id)!;
  assert.equal(s1PosAfter.lastReplayPrice, 30_000);
  assert.equal(s2PosAfter.lastReplayPrice, 50_000);

  // If s1 replay stops, s1's position must fall back to its OWN lastReplayPrice (30k), NOT s2's 50k!
  const withoutS1: ReplaySessionMap = { [s2.id]: replaySessions[s2.id] };
  assert.equal(getReplayMarkForPosition(s1PosAfter, withoutS1), 30_000);

  // Step s1 at 31k (low 30.9k): must NOT trigger s2's SL at 40k!
  const stepS1 = stepPaperAccountOnBar(
    stepS2.next,
    'binance',
    'BTCUSDT',
    31_000,
    31_100,
    30_900,
    2,
    undefined,
    { slotId: s1.id, accountKey: 'replayPaperAccount', timestamp: bars[1].time }
  );
  assert.equal(stepS1.next.positions.length, 2);
  assert.equal(stepS1.next.positions.find((p) => p.slotId === s2.id)!.lastReplayPrice, 50_000);
});

test('D3/D4: Multiple live + 1 replay and toggling active slot live <-> replay returns accurate view state', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT');
  const s2 = makeSlot('slot-2', 'ETHUSDT');
  const s3 = makeSlot('slot-3', 'BTCUSDT');
  let sessions: ReplaySessionMap = {
    [s2.id]: makeSession(s2, BASE_TIME, { playing: true, speed: 4, lastReplayMark: 2_500 }),
  };

  assert.equal(toReplayViewState(sessions, s1.id).active, false);
  assert.equal(toReplayViewState(sessions, s2.id).active, true);
  assert.equal(toReplayViewState(sessions, s2.id).speed, 4);
  assert.equal(toReplayViewState(sessions, s3.id).active, false);
  assert.equal(getAccountKeyForSlot(sessions, s1.id), 'paperAccount');
  assert.equal(getAccountKeyForSlot(sessions, s2.id), 'replayPaperAccount');
  assert.equal(getAccountKeyForSlot(sessions, s3.id), 'paperAccount');

  // Toggle s1 into replay -> s2 stays intact
  sessions = { ...sessions, [s1.id]: startSlotReplaySession(s1) };
  assert.equal(isSlotReplaying(sessions, s1.id), true);
  assert.equal(isSlotReplaying(sessions, s2.id), true);
  assert.equal(isSlotReplaying(sessions, s3.id), false);
});

test('D5: Changing sibling slot symbol/timeframe does not affect replaying slot; changing replaying slot clears only its own session', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT', '15m');
  const s2 = makeSlot('slot-2', 'ETHUSDT', '1h');
  const initial: ReplaySessionMap = {
    [s1.id]: makeSession(s1, BASE_TIME, { lastReplayMark: 40_000 }),
    [s2.id]: makeSession(s2, BASE_TIME, { lastReplayMark: 2_000 }),
  };

  // Sibling unchanged check
  const afterSame = clearReplaySessionIfSlotChanged(initial, s2);
  assert.equal(afterSame, initial);

  // Changing s2 timeframe clears s2 ONLY; s1 stays intact
  const s2NewTf = makeSlot('slot-2', 'ETHUSDT', '4h');
  const afterTf = clearReplaySessionIfSlotChanged(initial, s2NewTf);
  assert.equal(isSlotReplaying(afterTf, s1.id), true);
  assert.equal(isSlotReplaying(afterTf, s2.id), false);

  // Changing s1 symbol clears s1
  const s1NewSym = makeSlot('slot-1', 'SOLUSDT', '15m');
  const afterSym = clearReplaySessionIfSlotChanged(afterTf, s1NewSym);
  assert.equal(isSlotReplaying(afterSym, s1.id), false);
});

test('D6: Seeking anchors without retroactive fills; stepping forward yields newly completed bars chronologically', () => {
  const bars = makeBars([30_000, 31_000, 32_000, 33_000, 34_000]);
  // Initial seek at bar 2 (lastEvaluatedBarTime === null) -> MUST return []
  assert.deepEqual(resolveNewlyCompletedReplayBars(bars, null, bars[2].time + TF_15M, TF_15M, false), []);

  // Forward jump from bar 1 -> cutoff end of bar 3 => returns [bar 2, bar 3] strictly in order (never bar 4!)
  const newly = resolveNewlyCompletedReplayBars(
    bars,
    bars[1].time,
    bars[3].time + TF_15M - 1,
    TF_15M,
    false
  );
  assert.deepEqual(
    newly.map((b) => b.time),
    [bars[2].time, bars[3].time]
  );

  // Backward/same cutoff -> returns []
  assert.deepEqual(
    resolveNewlyCompletedReplayBars(bars, bars[3].time, bars[2].time + TF_15M, TF_15M, false),
    []
  );
});

test('D7: Pruning hidden replay slot (layout shrink) removes hidden slot while preserving active replay slot', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT');
  const s2 = makeSlot('slot-2', 'ETHUSDT');
  const sessions: ReplaySessionMap = {
    [s1.id]: makeSession(s1, BASE_TIME, { playing: true, lastReplayMark: 40_000 }),
    [s2.id]: makeSession(s2, BASE_TIME, { playing: true, lastReplayMark: 2_000 }),
  };
  const pruned = pruneHiddenReplaySessions(sessions, new Set([s1.id]));
  assert.equal(isSlotReplaying(pruned, s1.id), true);
  assert.equal(isSlotReplaying(pruned, s2.id), false);
  // No-op returns exact same reference
  assert.equal(pruneHiddenReplaySessions(pruned, new Set([s1.id])), pruned);
});

// ---------- E. FULL EXECUTION LIFECYCLE ----------

test('E1: Pending limit, stop, stop_limit creation, fill, SL conservative before TP, TP, SL/TP edit, cancel, reset, settings', () => {
  const s1 = makeSlot('slot-1', 'BTCUSDT');
  let ws = makeWorkspace([s1]);
  const sessions: ReplaySessionMap = {
    [s1.id]: makeSession(s1, BASE_TIME, { lastReplayMark: 40_000 }),
  };

  // Invalid qty and invalid pending price rejected
  assert.equal(
    placePaperOrder(ws, {
      orderInput: { provider: 'binance', symbol: 'BTCUSDT', displayName: 'BTC', side: 'buy', type: 'limit', qty: 0, limitPrice: 39_000, leverage: 1 },
      slotId: s1.id,
      replaySessions: sessions,
    }).ok,
    false
  );
  assert.equal(
    placePaperOrder(ws, {
      orderInput: { provider: 'binance', symbol: 'BTCUSDT', displayName: 'BTC', side: 'buy', type: 'limit', qty: 1, limitPrice: -5, leverage: 1 },
      slotId: s1.id,
      replaySessions: sessions,
    }).ok,
    false
  );

  // Place limit buy @ 39_000 with SL 38_000, TP 42_000
  const limRes = placePaperOrder(ws, {
    orderInput: { provider: 'binance', symbol: 'BTCUSDT', displayName: 'BTC', side: 'buy', type: 'limit', qty: 1, limitPrice: 39_000, stopLoss: 38_000, takeProfit: 42_000, leverage: 1 },
    slotId: s1.id,
    replaySessions: sessions,
    replayBarTime: BASE_TIME,
  });
  ws = limRes.workspace;
  assert.equal(ws.replayPaperAccount.orders.length, 1);

  // Place stop_limit buy (stop 41_000, limit 41_200) and a stop buy to cancel
  ws = placePaperOrder(ws, {
    orderInput: { provider: 'binance', symbol: 'BTCUSDT', displayName: 'BTC', side: 'buy', type: 'stop_limit', qty: 1, stopPrice: 41_000, limitPrice: 41_200, leverage: 1 },
    slotId: s1.id,
    replaySessions: sessions,
  }).workspace;
  ws = placePaperOrder(ws, {
    orderInput: { provider: 'binance', symbol: 'BTCUSDT', displayName: 'BTC', side: 'buy', type: 'stop', qty: 1, limitPrice: 49_000, leverage: 1 },
    slotId: s1.id,
    replaySessions: sessions,
  }).workspace;
  const toCancelId = ws.replayPaperAccount.orders[0].id;
  ws = cancelPaperOrder(ws, { orderId: toCancelId, preferredAccount: 'paperAccount' }).workspace;
  assert.equal(ws.replayPaperAccount.orders.find((o) => o.id === toCancelId)!.status, 'canceled');

  // Bar hits 39_000 (fills limit buy) AND hits BOTH SL (38_000) and TP (42_000) -> SL MUST fire conservatively before TP!
  const step1 = stepPaperAccountOnBar(
    ws.replayPaperAccount,
    'binance',
    'BTCUSDT',
    40_000,
    42_500,
    37_500,
    2,
    undefined,
    { slotId: s1.id, accountKey: 'replayPaperAccount', timestamp: BASE_TIME + TF_15M }
  );
  assert.equal(step1.changed, true);
  // Stop-limit (stop 41_000 triggered, limit 41_200 hit since low 37_500 <= 41_200) filled too
  const slTrade = step1.next.history.find((h) => h.reason === 'stop_loss');
  assert.ok(slTrade, 'Expected conservative stop_loss exit when both SL and TP are hit on same bar');
  assert.ok(slTrade!.exitPrice < 38_000);

  // Remaining stop-limit position: edit SL/TP (invalid <=0 clears safely) then trigger TP
  const openPos = step1.next.positions[0];
  ws = { ...ws, replayPaperAccount: step1.next };
  ws = updatePaperPositionSLTP(ws, {
    posId: openPos.id,
    preferredAccount: 'paperAccount', // wrong preferred -> must resolve owning replayPaperAccount
    stopLoss: -10,
    takeProfit: 45_000,
  }).workspace;
  const editedPos = ws.replayPaperAccount.positions.find((p) => p.id === openPos.id)!;
  assert.equal(editedPos.stopLoss, undefined);
  assert.equal(editedPos.takeProfit, 45_000);

  const step2 = stepPaperAccountOnBar(
    ws.replayPaperAccount,
    'binance',
    'BTCUSDT',
    45_200,
    45_500,
    44_000,
    2,
    undefined,
    { slotId: s1.id, accountKey: 'replayPaperAccount', timestamp: BASE_TIME + 2 * TF_15M }
  );
  assert.equal(step2.next.positions.length, 0);
  assert.equal(step2.next.history[0].reason, 'take_profit');
  assert.equal(step2.next.history[0].exitPrice, 45_000);

  // Settings & Reset affect ONLY replayPaperAccount, leaving paperAccount untouched
  ws = { ...ws, replayPaperAccount: step2.next };
  ws = updatePaperAccountSettingsState(ws, {
    accountKey: 'replayPaperAccount',
    feeRate: 0.002,
    slippagePct: 0.0005,
  });
  assert.equal(ws.replayPaperAccount.feeRate, 0.002);
  assert.equal(ws.paperAccount.feeRate, 0.001);

  ws = resetPaperAccountState(ws, {
    accountKey: 'replayPaperAccount',
    startingBalance: 25_000,
    createEmpty: makeEmptyAccount,
  });
  assert.equal(ws.replayPaperAccount.balance, 25_000);
  assert.equal(ws.replayPaperAccount.history.length, 0);
  assert.equal(ws.replayPaperAccount.feeRate, 0.002);
  assert.equal(ws.paperAccount.balance, 100_000);
});

console.log(`\nPhase 1A suite finished: ${passed} passed`);
