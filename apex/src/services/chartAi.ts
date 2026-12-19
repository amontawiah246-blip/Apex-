import { idbGet, idbSet } from '../utils/indexedDb';

export interface ChartAiMsg {
  id: string;
  role: 'user' | 'assistant';
  /** What was typed (user) or the reply without the action block (assistant). */
  text: string;
  /** What the model actually received for a user message: text plus chart numbers. */
  full?: string;
  image?: string;
  /** Files the user attached (previews only; the full data is sent once and not kept). */
  attachments?: { id: string; kind: string; name: string; thumb?: string; size: number }[];
  chartLabel?: string;
  /** Things the assistant drew with this reply. */
  drew?: string[];
  createdAt: number;
}
export interface ChartAiChat { id: string; title: string; createdAt: number; updatedAt: number; model?: string; messages: ChartAiMsg[] }

const KEY = 'chart_ai_chats_v1';
export const loadChartChats = async (): Promise<ChartAiChat[]> => (await idbGet<ChartAiChat[]>(KEY)) ?? [];
let chartChatsListener: ((c: ChartAiChat[]) => void) | null = null;
export const setChartChatsListener = (fn: ((c: ChartAiChat[]) => void) | null) => { chartChatsListener = fn; };
export const saveChartChats = (c: ChartAiChat[], opts?: { silent?: boolean }) => {
  if (!opts?.silent) chartChatsListener?.(c);
  return idbSet(KEY, c);
};

export type ChartAction =
  | { tool: 'hline'; price: number; label?: string; color?: string }
  | { tool: 'trendline'; time1: string; price1: number; time2: string; price2: number; label?: string; color?: string }
  | { tool: 'zone'; top: number; bottom: number; time_from?: string; time_to?: string; label?: string; color?: string }
  | { tool: 'position'; side: 'long' | 'short'; entry: number; stop: number; target: number; time?: string }
  | { tool: 'fib'; time1: string; price1: number; time2: string; price2: number }
  | { tool: 'text'; price: number; time?: string; text: string; color?: string }
  | { tool: 'clear' };

export const CHART_AI_SYSTEM = `You are the analyst built into a trading chart app. The user trades mainly gold (XAUUSD) and other markets.
You are given the user's live chart: a snapshot picture (when the model can see it) plus exact numbers (symbol, timeframe, recent candles, indicators, drawings, trades). Read them directly. Be concise and concrete, use only prices and times from the data, say what would invalidate each idea. This is analysis, not financial advice.

You can draw on the user's chart. When they ask you to mark, draw, show or plot something (or a drawing clearly helps), end your reply with ONE fenced block:
\`\`\`chart-actions
[ {"tool":"hline","price":2650.5,"label":"Resistance"},
  {"tool":"zone","top":2640,"bottom":2635,"time_from":"2026-12-01T10:00","label":"Demand"},
  {"tool":"trendline","time1":"2026-12-01T08:00","price1":2630,"time2":"2026-12-02T08:00","price2":2648},
  {"tool":"position","side":"long","entry":2641,"stop":2634,"target":2660},
  {"tool":"fib","time1":"...","price1":0,"time2":"...","price2":0},
  {"tool":"text","price":2655,"time":"2026-12-02T10:00","text":"Sweep"},
  {"tool":"clear"} ]
\`\`\`
Times are UTC ISO text copied from the candle list. "clear" removes drawings you added earlier. Colours are optional hex. Write the explanation first, then the block. Never put anything else inside the block.`;

/** Pulls the action block out of a reply. */
export function splitActions(reply: string): { text: string; actions: ChartAction[] } {
  const m = /```chart-actions\s*([\s\S]*?)(```|$)/.exec(reply);
  if (!m) return { text: reply, actions: [] };
  const text = (reply.slice(0, m.index) + reply.slice(m.index + m[0].length)).trim();
  let actions: ChartAction[] = [];
  try { const j = JSON.parse(m[1]); if (Array.isArray(j)) actions = j; } catch { /* still streaming or malformed */ }
  return { text, actions };
}
