import type {
  ChartSettings,
  ChartSlotConfig,
  CustomScript,
  PaperAccountState,
  StrategyTesterSettings,
  WorkspaceState,
} from '../types/trading';
import { idbGet, idbSet } from './indexedDb';

const STORAGE_KEY = 'apexchart_terminal_workspace_v2';
const IDB_KEY = 'workspace_state_v2';

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  bullBody: '#089981',
  bearBody: '#F23645',
  bullBorder: '#089981',
  bearBorder: '#F23645',
  bullWick: '#089981',
  bearWick: '#F23645',
  colorBarsBasedOnPrevClose: false,
  closeGaps: true,
  showBody: true,
  showBorders: true,
  showWicks: true,
  precisionMode: 'auto',
  timezone: 'local',
  statusLine: {
    showSymbol: true,
    showLogo: true,
    showTitleMode: 'description',
    showMarketStatus: true,
    showOHLC: true,
    showChange: true,
    showVolume: true,
    numbersRev: 2,
    showIndicators: true,
  },
  scales: {
    side: 'right',
    invert: false,
    showLastPriceLine: true,
    showLastPriceLabel: true,
    showCountdown: true,
    showHighLow: false,
    showIndicatorLabels: true,
    showSymbolNameLabel: false,
    showPlusButton: true,
    textSize: 12,
  },
  canvas: {
    gridStyle: 'both',
    crosshairStyle: 'dashed',
    showWatermark: true,
    watermarkMode: 'always',
    watermarkOpacity: 0.08,
    topMarginPct: 5,
    bottomMarginPct: 6,
    rightOffsetBars: 8,
    navButtonsMode: 'hover',
    paneButtonsMode: 'hover',
  },
  trading: {
    showBuySellButtons: true,
    instantOrderPlacement: false,
    showPositions: true,
    showOrders: true,
    showExecutions: true,
    extendOrderLines: true,
  },
  alertsSettings: {
    showAlertLines: true,
    onlyActiveAlerts: true,
    alertLineColor: '#D97706',
  },
  events: {
    showSessionBreaks: false,
    showEconomicSessions: true,
  },
};

export const DEFAULT_STRATEGY_SETTINGS: StrategyTesterSettings = {
  initialCapital: 10000,
  orderSizeType: 'percent_equity',
  orderSizeValue: 95,
  leverage: 1,
  commissionType: 'percent',
  commissionValue: 0.1,
  slippageTicks: 1,
  limitFillMode: 'touch',
  decideOnBarClose: true,
};

/** Old built-in sample scripts that never ran properly. They are no longer shipped and are removed from saved workspaces while still unedited. */
const REMOVED_SAMPLES: Record<string, string> = {
  script_rsi_reversion: 'strategy("RSI Mean Reversion"',
  script_atr_breakout: 'strategy("ATR Breakout"',
  script_ema_cross: '// ApexChart Strategy Script',
};

/** The app starts with no scripts: everything in the lists is yours (written, imported or built with the AI). */
export const DEFAULT_SCRIPTS: CustomScript[] = [];

export function createEmptyPaperAccount(initialBalance = 100000): PaperAccountState {
  return {
    initialBalance,
    balance: initialBalance,
    feeRate: 0.001,
    slippagePct: 0.0002,
    positions: [],
    orders: [],
    history: [],
    equityHistory: [{ time: Date.now(), equity: initialBalance }],
  };
}

export function createDefaultSlot(id: string, overrides?: Partial<ChartSlotConfig>): ChartSlotConfig {
  return {
    id,
    provider: 'binance',
    symbol: 'BTCUSDT',
    displayName: 'BTC/USDT',
    precision: 2,
    timeframe: '15m',
    chartType: 'candles',
    priceScaleMode: 'normal',
    autoScale: true,
    showVPVR: false,
    indicators: [
      {
        id: `${id}_vol`,
        indicatorId: 'volume',
        name: 'Volume',
        pane: 'sub',
        visible: true,
        params: { maLength: 20 },
        color: '#2962FF',
        source: 'close',
        visibleTimeframes: 'all',
        heightRatio: 0.18,
      },
      {
        id: `${id}_ema20`,
        indicatorId: 'ema',
        name: 'EMA',
        pane: 'main',
        visible: true,
        params: { length: 20 },
        color: '#F59E0B',
        source: 'close',
        visibleTimeframes: 'all',
      },
    ],
    drawings: [],
    drawingGroups: [],
    compares: [],
    ...overrides,
  };
}

export function createDefaultWorkspace(): WorkspaceState {
  const defaultWatchlist = [
    { provider: 'binance' as const, symbol: 'BTCUSDT', displayName: 'BTC/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: 'blue' as const },
    { provider: 'binance' as const, symbol: 'ETHUSDT', displayName: 'ETH/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: null },
    { provider: 'binance' as const, symbol: 'SOLUSDT', displayName: 'SOL/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: null },
    { provider: 'binance' as const, symbol: 'BNBUSDT', displayName: 'BNB/USDT', category: 'crypto' as const, precision: 2, section: 'Crypto Spot', flag: null },
    { provider: 'binance' as const, symbol: 'XRPUSDT', displayName: 'XRP/USDT', category: 'crypto' as const, precision: 4, section: 'Crypto Spot', flag: null },
    { provider: 'deriv' as const, symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', category: 'indices' as const, precision: 2, section: 'Indices & NQ', flag: 'red' as const },
    { provider: 'deriv' as const, symbol: 'OTC_SPC', displayName: 'US 500 (S&P)', category: 'indices' as const, precision: 2, section: 'Indices & NQ', flag: null },
    { provider: 'deriv' as const, symbol: 'OTC_DJI', displayName: 'Wall Street 30 (US30)', category: 'indices' as const, precision: 2, section: 'Indices & NQ', flag: null },
    { provider: 'deriv' as const, symbol: 'frxEURUSD', displayName: 'EUR/USD', category: 'forex' as const, precision: 5, section: 'Forex & Commodities', flag: 'red' as const },
    { provider: 'deriv' as const, symbol: 'frxGBPUSD', displayName: 'GBP/USD', category: 'forex' as const, precision: 5, section: 'Forex & Commodities', flag: null },
    { provider: 'deriv' as const, symbol: 'frxUSDJPY', displayName: 'USD/JPY', category: 'forex' as const, precision: 3, section: 'Forex & Commodities', flag: null },
    { provider: 'deriv' as const, symbol: 'frxXAUUSD', displayName: 'Gold / USD (XAU)', category: 'commodities' as const, precision: 2, section: 'Forex & Commodities', flag: 'green' as const },
    { provider: 'deriv' as const, symbol: 'frxXAGUSD', displayName: 'Silver / USD (XAG)', category: 'commodities' as const, precision: 3, section: 'Forex & Commodities', flag: null },
    { provider: 'deriv' as const, symbol: 'R_100', displayName: 'Volatility 100', category: 'synthetics' as const, precision: 2, section: 'Deriv Synthetics', flag: 'amber' as const },
    { provider: 'deriv' as const, symbol: 'R_75', displayName: 'Volatility 75', category: 'synthetics' as const, precision: 4, section: 'Deriv Synthetics', flag: null },
    { provider: 'deriv' as const, symbol: '1HZ100V', displayName: 'Volatility 100 (1s)', category: 'synthetics' as const, precision: 2, section: 'Deriv Synthetics', flag: null },
    { provider: 'deriv' as const, symbol: 'BOOM1000', displayName: 'Boom 1000 Index', category: 'synthetics' as const, precision: 4, section: 'Deriv Synthetics', flag: null },
    { provider: 'deriv' as const, symbol: 'CRASH1000', displayName: 'Crash 1000 Index', category: 'synthetics' as const, precision: 4, section: 'Deriv Synthetics', flag: null },
  ];

  return {
    theme: 'dark',
    layout: '1x1',
    activeSlotId: 'slot_1',
    sync: {
      symbol: false,
      interval: false,
      crosshair: true,
      time: false,
      drawings: false,
    },
    slots: [
      createDefaultSlot('slot_1', { provider: 'binance', symbol: 'BTCUSDT', displayName: 'BTC/USDT', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_2', { provider: 'deriv', symbol: 'R_100', displayName: 'Volatility 100 Index', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_3', { provider: 'binance', symbol: 'ETHUSDT', displayName: 'ETH/USDT', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_4', { provider: 'deriv', symbol: 'frxEURUSD', displayName: 'EUR/USD', precision: 5, timeframe: '15m' }),
      createDefaultSlot('slot_5', { provider: 'deriv', symbol: 'OTC_NDX', displayName: 'US Tech 100 (NQ)', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_6', { provider: 'deriv', symbol: 'R_75', displayName: 'Volatility 75 Index', precision: 4, timeframe: '15m' }),
      createDefaultSlot('slot_7', { provider: 'binance', symbol: 'SOLUSDT', displayName: 'SOL/USDT', precision: 2, timeframe: '15m' }),
      createDefaultSlot('slot_8', { provider: 'deriv', symbol: 'frxXAUUSD', displayName: 'Gold / USD', precision: 2, timeframe: '15m' }),
    ],
    watchlist: defaultWatchlist,
    watchlists: [
      { id: 'wl_main', name: 'Watchlist', items: defaultWatchlist },
      { id: 'wl_crypto', name: 'Crypto Spot', items: defaultWatchlist.filter((w) => w.provider === 'binance') },
      { id: 'wl_fx_nq', name: 'Forex, Gold & NQ', items: defaultWatchlist.filter((w) => w.category === 'forex' || w.category === 'commodities' || w.category === 'indices') },
    ],
    activeWatchlistId: 'wl_main',
    alerts: [],
    alertHistory: [],
    paperAccount: createEmptyPaperAccount(100000),
    replayPaperAccount: createEmptyPaperAccount(100000),
    customScripts: DEFAULT_SCRIPTS,
    favoriteTimeframes: ['1m', '5m', '15m', '1h', '4h', '1d'],
    favoriteTools: ['trendline', 'hline', 'rect', 'fib_retracement', 'long_position', 'short_position'],
    recentTools: [],
    favoriteIndicators: ['ema', 'rsi', 'macd', 'bollinger', 'volume'],
    showFavoritesFloatingBar: typeof window !== 'undefined' ? window.innerWidth >= 600 : true,
    favoriteBarPos: { x: 16, y: 120 },
    showFavoriteTimeframesBar: false,
    favoriteTfBarPos: { x: 72, y: 206 },
    publishedIdeas: [],
    indicatorLibrary: [],
    strategyReports: [],
    chartSettings: DEFAULT_CHART_SETTINGS,
    indicatorTemplates: [
      {
        id: 'tpl_ema_ribbon',
        name: 'EMA Triple Ribbon (20/50/200)',
        indicators: [
          { id: 'tpl_vol', indicatorId: 'volume', name: 'Volume', pane: 'sub', visible: true, params: { maLength: 20 }, color: '#2962FF' },
          { id: 'tpl_e20', indicatorId: 'ema', name: 'EMA', pane: 'main', visible: true, params: { length: 20 }, color: '#F59E0B' },
          { id: 'tpl_e50', indicatorId: 'ema', name: 'EMA', pane: 'main', visible: true, params: { length: 50 }, color: '#2962FF' },
          { id: 'tpl_e200', indicatorId: 'ema', name: 'EMA', pane: 'main', visible: true, params: { length: 200 }, color: '#EC4899' },
        ],
      },
      {
        id: 'tpl_momentum',
        name: 'BB + RSI + MACD',
        indicators: [
          { id: 'tpl_bb', indicatorId: 'bollinger', name: 'BB', pane: 'main', visible: true, params: { length: 20, mult: 2 }, color: '#2962FF', secondaryColor: '#60A5FA' },
          { id: 'tpl_rsi', indicatorId: 'rsi', name: 'RSI', pane: 'sub', visible: true, params: { length: 14 }, color: '#A855F7' },
          { id: 'tpl_macd', indicatorId: 'macd', name: 'MACD', pane: 'sub', visible: true, params: { fast: 12, slow: 26, signal: 9 }, color: '#2962FF', secondaryColor: '#F59E0B' },
        ],
      },
    ],
    namedLayouts: [],
    savedScreens: [
      { id: 'scr_gainers', name: 'USDT High-Vol Movers', quoteAsset: 'USDT', minChangePct: 2, minVolume: 5_000_000, timeframe: '1h' },
      { id: 'scr_oversold', name: 'RSI Oversold (<35)', quoteAsset: 'USDT', minVolume: 10_000_000, rsiFilter: 'oversold', timeframe: '4h' },
    ],
    strategySettings: DEFAULT_STRATEGY_SETTINGS,
  };
}

/**
 * The price numbers at the top of the chart are off unless switched on in Chart Settings >
 * Status line. Settings saved before `numbersRev` existed had them on by default, so they are
 * switched off once; whatever is chosen afterwards is kept.
 */
function hydrateStatusLine(
  def: ChartSettings['statusLine'],
  saved: Partial<ChartSettings['statusLine']> | undefined
): ChartSettings['statusLine'] {
  if (!saved) return def;
  const merged = { ...def, ...saved };
  // Preserve explicit choices saved by the user; upgrade only legacy pre-numbersRev records.
  if (!saved.numbersRev) {
    return { ...merged, showOHLC: true, showChange: true, showVolume: true, numbersRev: 2 };
  }
  return merged;
}

export function hydrateWorkspace(parsed: Partial<WorkspaceState> | null | undefined): WorkspaceState {
  const def = createDefaultWorkspace();
  if (!parsed) return def;
  const slots = (parsed.slots && parsed.slots.length >= 8 ? parsed.slots : def.slots).map((s) => ({
    ...createDefaultSlot(s.id),
    ...s,
    drawings: Array.isArray(s.drawings)
      ? s.drawings.map((d) => ({
          ...d,
          points: Array.isArray(d.points)
            ? d.points.map((pt) => ({
                ...pt,
                time: pt.time < 100_000_000_000 ? pt.time * 1000 : pt.time,
              }))
            : [],
        }))
      : [],
    drawingGroups: Array.isArray(s.drawingGroups) ? s.drawingGroups : [],
  }));

  return {
    ...def,
    ...parsed,
    sync: { ...def.sync, ...(parsed.sync || {}) },
    chartSettings: {
      ...def.chartSettings,
      ...(parsed.chartSettings || {}),
      statusLine: hydrateStatusLine(def.chartSettings.statusLine, parsed.chartSettings?.statusLine),
      scales: { ...def.chartSettings.scales, ...(parsed.chartSettings?.scales || {}) },
      canvas: {
        ...def.chartSettings.canvas,
        ...(parsed.chartSettings?.canvas || {}),
        // Old factory margins (16% / 8%) left a large empty band above the candles.
        ...(parsed.chartSettings?.canvas?.topMarginPct === 16 ? { topMarginPct: def.chartSettings.canvas.topMarginPct } : {}),
        ...(parsed.chartSettings?.canvas?.bottomMarginPct === 8 ? { bottomMarginPct: def.chartSettings.canvas.bottomMarginPct } : {}),
      },
      trading: { ...def.chartSettings.trading!, ...(parsed.chartSettings?.trading || {}) },
      alertsSettings: { ...def.chartSettings.alertsSettings!, ...(parsed.chartSettings?.alertsSettings || {}) },
      events: { ...def.chartSettings.events!, ...(parsed.chartSettings?.events || {}) },
    },
    strategySettings: { ...def.strategySettings, ...(parsed.strategySettings || {}) },
    slots,
    drawingsBySymbol: parsed.drawingsBySymbol && typeof parsed.drawingsBySymbol === 'object' ? parsed.drawingsBySymbol : {},
    drawingGroupsBySymbol:
      parsed.drawingGroupsBySymbol && typeof parsed.drawingGroupsBySymbol === 'object'
        ? parsed.drawingGroupsBySymbol
        : {},
    watchlist: parsed.watchlist && parsed.watchlist.length > 0 ? parsed.watchlist : def.watchlist,
    watchlists: parsed.watchlists && parsed.watchlists.length > 0 ? parsed.watchlists : def.watchlists,
    alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
    alertHistory: Array.isArray(parsed.alertHistory) ? parsed.alertHistory : [],
    paperAccount: parsed.paperAccount
      ? { ...def.paperAccount, ...parsed.paperAccount, equityHistory: parsed.paperAccount.equityHistory || def.paperAccount.equityHistory }
      : def.paperAccount,
    replayPaperAccount: parsed.replayPaperAccount
      ? { ...def.replayPaperAccount, ...parsed.replayPaperAccount, equityHistory: parsed.replayPaperAccount.equityHistory || def.replayPaperAccount.equityHistory }
      : def.replayPaperAccount,
    customScripts: (() => {
      const kept = (parsed.customScripts ?? []).filter((c) => !(REMOVED_SAMPLES[c.id] && c.code.includes(REMOVED_SAMPLES[c.id])));
      return kept.length > 0 ? kept : def.customScripts;
    })(),
    favoriteTimeframes: parsed.favoriteTimeframes && parsed.favoriteTimeframes.length > 0 ? parsed.favoriteTimeframes : def.favoriteTimeframes,
    favoriteTools: Array.isArray(parsed.favoriteTools) ? parsed.favoriteTools : def.favoriteTools,
    recentTools: Array.isArray(parsed.recentTools) ? parsed.recentTools : [],
    favoriteIndicators: Array.isArray(parsed.favoriteIndicators) ? parsed.favoriteIndicators : def.favoriteIndicators,
    showFavoritesFloatingBar: parsed.showFavoritesFloatingBar ?? def.showFavoritesFloatingBar,
    // The old default spot covers the indicator list, so move it down once.
      favoriteBarPos:
        !parsed.favoriteBarPos || (parsed.favoriteBarPos.x === 14 && (parsed.favoriteBarPos.y === 54 || parsed.favoriteBarPos.y === 240))
          ? def.favoriteBarPos
          : parsed.favoriteBarPos,
    showFavoriteTimeframesBar: parsed.showFavoriteTimeframesBar ?? def.showFavoriteTimeframesBar,
    favoriteTfBarPos: parsed.favoriteTfBarPos ?? def.favoriteTfBarPos,
    publishedIdeas: Array.isArray(parsed.publishedIdeas) ? parsed.publishedIdeas : [],
    indicatorLibrary: Array.isArray(parsed.indicatorLibrary) ? parsed.indicatorLibrary : [],
    strategyReports: Array.isArray(parsed.strategyReports) ? parsed.strategyReports : [],
    indicatorTemplates: parsed.indicatorTemplates && parsed.indicatorTemplates.length > 0 ? parsed.indicatorTemplates : def.indicatorTemplates,
    namedLayouts: Array.isArray(parsed.namedLayouts) ? parsed.namedLayouts : [],
    savedScreens: parsed.savedScreens && parsed.savedScreens.length > 0 ? parsed.savedScreens : def.savedScreens,
  };
}

export function loadWorkspace(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('apexchart_terminal_workspace_v1');
    if (!raw) return createDefaultWorkspace();
    return hydrateWorkspace(JSON.parse(raw) as Partial<WorkspaceState>);
  } catch {
    return createDefaultWorkspace();
  }
}

const SAVED_AT_KEY = 'apexchart_terminal_workspace_saved_at';
let lastStamp = 0;
/** A save stamp that always increases, even if the clock stands still or goes back. */
function nextStamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

/** When the localStorage copy was last written (0 = unknown / older app version). */
export function getLocalSavedAt(): number {
  try { return Number(localStorage.getItem(SAVED_AT_KEY)) || 0; } catch { return 0; }
}

/**
 * The IndexedDB copy, but only when it is NEWER than the localStorage copy this device already loaded.
 * localStorage is written instantly while IndexedDB is written asynchronously and can be cut off when
 * the app is closed or sent to the background (common on phones); restoring blindly from IndexedDB
 * could therefore bring back an old workspace and wipe the newest journal entries and drawings.
 */
export async function loadWorkspaceFromIDB(localSavedAt = 0): Promise<WorkspaceState | null> {
  const data = await idbGet<Partial<WorkspaceState> & { _savedAt?: number }>(IDB_KEY);
  if (!data) return null;
  const at = Number(data._savedAt) || 0;
  if (localSavedAt > 0 && at < localSavedAt) return null;
  return hydrateWorkspace(data);
}

/** Tells the app that something could not be saved anywhere (shown once as a warning). */
let lastFailureNotice = 0;
export function reportStorageFailure(what: string): void {
  const now = Date.now();
  if (now - lastFailureNotice < 60_000 || typeof window === 'undefined') return;
  lastFailureNotice = now;
  window.dispatchEvent(new CustomEvent('apex-storage-failed', { detail: what }));
}

let pendingSave: WorkspaceState | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Writes any queued workspace immediately. */
export function flushWorkspaceSave(): void {
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = null;
  const state = pendingSave;
  pendingSave = null;
  if (state) saveWorkspace(state);
}

/**
 * Saving serialises the whole workspace, which is slow enough to stutter drawing and
 * scrolling. Changes are therefore written at most once every 700 ms.
 */
export function queueWorkspaceSave(state: WorkspaceState): void {
  pendingSave = state;
  if (saveTimer === null) saveTimer = setTimeout(flushWorkspaceSave, 700);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushWorkspaceSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushWorkspaceSave();
  });
}

/** Called with the saved JSON after every local save (used by the database sync). */
let workspaceSaveListener: ((json: string) => void) | null = null;
export function setWorkspaceSaveListener(fn: ((json: string) => void) | null): void { workspaceSaveListener = fn; }

export function saveWorkspace(state: WorkspaceState): void {
  const at = nextStamp();
  let json = '';
  let localOk = false;
  try {
    json = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, json);
    localStorage.setItem(SAVED_AT_KEY, String(at));
    localOk = true;
  } catch {
    // localStorage is full or blocked: IndexedDB below still holds the newest copy (and its stamp is newer).
  }
  void idbSet(IDB_KEY, { ...state, _savedAt: at }).then((ok) => {
    if (!ok && !localOk) reportStorageFailure('workspace');
  });
  if (json) workspaceSaveListener?.(json);
}
