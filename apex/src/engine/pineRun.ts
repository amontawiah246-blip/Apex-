import type { Bar, PineExecutionResult } from '../types/trading';
import { executePineScript } from './pineRuntime';
import { executePineScriptTs, isNativePine } from './pineTsAdapter';

/**
 * One entry point for every script.
 * Native Pine (v5/v6) -> PineTS. If PineTS rejects it, the older built-in interpreter gets a try.
 * JS-flavoured legacy scripts -> the older runtime directly.
 */
export async function runPine(
  scriptId: string, scriptName: string, code: string, bars: Bar[],
  opts: { timeframe?: string; symbol?: string; inputs?: Record<string, unknown>; feed?: unknown; timeoutMs?: number } = {},
): Promise<PineExecutionResult> {
  if (!isNativePine(code)) return executePineScript(scriptId, scriptName, code, bars);
  const ts = await executePineScriptTs(scriptId, scriptName, code, bars, opts);
  if (!ts.error) return ts;
  // Real multi-timeframe data: never hand the script to the older interpreter, which only approximates request.security().
  if (opts.feed && /request\.security/.test(code)) return ts;
  try {
    const legacy = executePineScript(scriptId, scriptName, code, bars);
    if (!legacy.error) return legacy;
  } catch { /* keep the PineTS error */ }
  return ts;
}
