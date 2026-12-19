# Pine AI setup (AI Studio)

1. In AI Studio open **Secrets** and add:
   - `NVIDIA_API_KEY` (build.nvidia.com key, `nvapi-...`)
   - `GROQ_API_KEY` (console.groq.com key, `gsk_...`)
   - `BAZAARLINK_API_KEY` (`sk-bl-...`)
   - `GEMINI_API_KEY` is injected by AI Studio.
2. Run the app (`npm run dev` starts `server.ts`, which serves the app and proxies AI calls; keys never reach the browser).
3. Pine editor -> **AI** button -> tap the model name. Every provider with a key lists its models automatically.
   BazaarLink has a **Free** filter. Groq and NVIDIA do not label free models, so all chat models on your key are listed.
   Default picks: Groq `openai/gpt-oss-120b`, BazaarLink `deepseek-flash-free`. Free BazaarLink models share a pool and can return 429 when it is full; just pick another.
4. Ask for an indicator/strategy. The AI writes it, applies it to the editor, runs it on the chart, reads compile
   errors and fixes them (up to 3 times), then checks the chart state once more. Turn **Auto-fix and verify** off to
   stop after the first run. **Send chart screenshot** works only with vision models (marked IMG).

## Journal and Explore

- **Ideas tab = Trade Journal.** Upload a chart screenshot (or tap "Current chart"), write why you took the trade, pick
  Long/Short/Neutral, save. Mark each entry Open/Win/Loss/B-E later.
- **Explore tab = Indicator library.** In the Pine AI chat, once a script compiles, tap **Send to Explore**. It saves a
  chart screenshot, the indicator name (large), the Pine code, and an AI-written "what it is used for". On each card:
  **Open Pine** shows the code, **Edit with AI** opens the editor with the AI chat ready. Sending the same script again
  updates its card.
- Screenshots are stored in the browser (IndexedDB), not in the workspace JSON, so workspace export does not include them.

## Round 7: chat history, model picker, attachments (Pine AI)

- **History** (clock icon, top right): every chat is saved automatically in the browser (IndexedDB) with its
  attachments, the last script that compiled and a small chart thumbnail. Open, search, rename, delete. The pencil/new-chat
  icon starts a blank chat. If the editor no longer holds the chat's last working script, a **Restore** bar appears
  above the composer; every script in a reply also has an **Apply** button.
- **Model picker** is now a pill next to **+** in the composer (like the Claude app). Tap it for Gemini / NVIDIA / Groq / BazaarLink tabs,
  search, Free filter (BazaarLink) and IMG badges for models that can see pictures.
- **+ menu**: Take photo, Photos, Video, Files, plus the Auto-fix and chart-screenshot switches. Pasting an image also works.
  - Images are downscaled and sent to vision models (IMG).
  - Video: 6 evenly spaced frames are extracted in the browser and sent as images (the model does not hear audio or see motion).
  - Text/code files (.pine, .py, .ts, .csv, .json, .log ...) are inserted into the prompt (first 60,000 characters).
  - PDF: read by Gemini models only.
  - Limits: 8 attachments per message; image 25 MB, video 200 MB, PDF 15 MB, text 2 MB.


## Round 9: Strategy Backtester

- Pine editor -> **Backtest** (green button next to AI). Explain the strategy in words or attach a screenshot / video / PDF / code.
  The AI states its reading of the rules, writes a Pine strategy, runs it on the candles loaded on your chart and tells you how it did.
- **Test settings** (starting capital, order size, commission, slippage) are written into the script. Leave fees at zero and results look better than reality.
- **Test editor script** runs the strategy that is already in the editor. **Save results to Explore** stores the script, equity curve,
  statistics, trade list, a chart screenshot and an AI summary under Explore -> Strategies.


## Round 13: YouTube videos in the builder and the backtester

- Pine AI chat (indicator builder) and the Strategy Backtester both take a **YouTube link**: tap **+ -> YouTube link**, paste a link
  straight into the box, or just include the link in your message. Shorts, youtu.be, embed and live links all work.
- **Builder** reads the video and writes the indicator(s) it uses (zones, structure, signals) with alerts.
  **Backtester** writes the video's entry/exit/stop/target rules as a strategy and runs it on your chart.
  In both, the AI first lists "Rules from the video", each tagged (stated) or (assumed), with [m:ss] timestamps.
- **Gemini models watch the video itself** (picture and audio, public videos only), but only in the turn you attach it.
  Follow-up messages and auto-fix rounds use the transcript, so one video is not re-sent many times.
  Videos longer than 45 minutes use the transcript when one exists.
- **Every other model (Groq, BazaarLink, NVIDIA) reads the caption transcript.** The server fetches it; transcripts are cut at 45,000
  characters. It cannot see anything shown only on screen, and auto-captions can mis-hear numbers.
- No captions, or YouTube refuses the server (this happens on some cloud IPs)? The chip shows "no transcript". Pick a Gemini model,
  or open the video -> ... -> Show transcript, copy it and paste it into the chat.
- Private or removed videos cannot be read. Always check the rules the AI lists against the video before trusting the backtest.


## Round 13: database sync (Cloud SQL)
- The app keeps working from this device's storage and mirrors everything to the database: the whole workspace (scripts, Explore
  strategy reports, journal, watchlists, drawings, settings), screenshots, Pine AI chats and chart AI chats.
- Server code: `serverSync.ts` (routes `/api/sync/*`, one table `app_store`). Browser code: `src/services/cloudSync.ts`.
  Menu -> Database shows when it last saved. No key or password is ever typed in the app.
- Secrets (AI Studio Secrets): `DATABASE_URL`, or `DB_TYPE` + `DB_HOST` (or `DB_SOCKET`) + `DB_USER` + `DB_PASSWORD` + `DB_NAME`.
  Add `OWNER_EMAIL` so only your Google account (Firebase Auth) can read or write. Without it the card warns that the data is open.
- A newer database copy is never overwritten by an older local one. First run uploads what this browser already has.
  A new phone restores the workspace, chats and screenshots when you open the app.


## Round 20: screenshots of YouTube videos for any vision model

- Before: only Gemini could see a YouTube video; Groq, NVIDIA and BazaarLink models got the caption transcript, which misses whatever is only on screen (indicator lengths, timeframes, entry candles).
- Now: when the chosen model is marked **IMG** and is not Gemini, the server downloads a small copy of the video (`yt-dlp`, 720p max) and cuts screenshots with `ffmpeg`
  (`server/videoFrames.ts`, route `GET /api/ai/youtube/frames?url=...&max=18`). Frames are taken where the picture changes, plus at regular intervals so a static
  chart still gets covered. Each one is sent with its timestamp, together with the caption transcript when there is one. Like Gemini's video, the screenshots go only in
  the turn the video is attached; follow-up turns use the transcript.
- Needs `ffmpeg` (the `ffmpeg-static` package provides it; run `npm install`) and `yt-dlp` (downloaded once into the temp folder if it is not installed).
  Overrides: `FFMPEG_PATH`, `YTDLP_PATH`.
- YouTube often refuses cloud IPs. If the chat says the server is blocked, add an AI Studio secret `YTDLP_COOKIES` (contents of a cookies.txt exported from a logged-in
  browser) or `YTDLP_PROXY`. Gemini models are not affected, since Google fetches the video itself.
- Limits: videos up to 2 hours, 18 frames by default (30 max), 2 captures at a time. Audio is not transcribed: no captions means pictures only.
- Only YouTube links are accepted (the server never downloads arbitrary URLs).
