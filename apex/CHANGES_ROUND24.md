# Round 24: the AI builders build from your Explore library

* **Both AI chats (indicator builder and strategy backtester) now search Explore first.** Before every build request the app looks for the concepts you asked for (CHoCH, BOS, order blocks, fair value gaps, liquidity, support/resistance, supply/demand, premium/discount, market structure, trend lines, Fibonacci, sessions, candle patterns, divergence, retest, previous-day levels ...) in the name, description and code of your saved scripts, and puts the real code of the best matching scripts into the AI's instructions. The AI must copy and merge that code instead of writing it from scratch.
* **You are told what was and was not found.** A "Library check" note appears in the chat: which saved scripts were used for what, and which asked-for parts are not in Explore (the AI then writes only those parts itself and says so). If Explore is empty or nothing matches, it says that too. This check is plain code in the app (`src/engine/libraryContext.ts`), so it does not depend on how smart the model is.
* Naming a script works too ("use the LuxAlgo one"). Plain maths such as EMA, RSI, ATR is never reported as missing. Questions ("why is the plot NA?") do not trigger the lookup.
* Big scripts are trimmed to the header, the blocks that mention the requested concept and the functions those blocks call (marked "trimmed"). The amount of library code sent follows the selected model's context window.
* **Explore: "Add script to library".** Paste any Pine script. It is stored as pasted and is not compiled, so a large script the chart engine cannot draw yet is still kept for the AI to read.
* **Lock.** Library entries are locked by default: no delete button until you unlock the entry. (Existing entries are locked too.)

Changed: engine/libraryContext.ts (new), modals/PineAiChat.tsx, modals/PineEditorSheet.tsx, views/JournalAndLibrary.tsx, App.tsx, types/trading.ts, package.json. Test: `npm run test:library` (23 checks). Also passed: `tsc --noEmit`, `vite build`.
NOT tested: a real AI reply (no keys here), a real phone, real LuxAlgo source. The lookup finds scripts by keywords; if a script uses unusual names, add a one-line description when you add it (e.g. "BOS, CHoCH, order blocks, FVG").

## Upload + description (follow-up)
* Explore > Add script to library: **Upload Pine file** (the file name becomes the name, e.g. "SMC"), then paste TradingView's description in the big box. The app searches name + description + code, so a file called SMC with the TradingView text under it is found for "draw CHoCH and BOS" even if the code itself is unusual.
* Every card has **Edit name and description**, so existing scripts can get a description later. The full description (up to 1,500 characters) is sent to the AI with the script.
