# Round 20
- server/videoFrames.ts (new): yt-dlp download + ffmpeg scene-change/interval frame extraction, friendly errors (YouTube blocking, private video, too long), temp files always cleaned up.
- server.ts: `GET /api/ai/youtube/frames`.
- src/services/aiClient.ts: `fetchVideoFrames`.
- src/utils/attachments.ts: `Attachment.frames`, `frameImages`, `composeContent(..., seeFrames)` tells the model the timestamp of every screenshot.
- src/components/modals/PineAiChat.tsx: non-Gemini vision models get frames in the turn a YouTube video is attached (builder and backtester); non-vision models get a hint to pick an IMG model; screenshots are dropped from the saved chat after the turn.
- src/engine/pineAi.ts: video rules now cover screenshots.
- package.json: `ffmpeg-static`.
- Not changed: Gemini still watches the video itself; uploaded video files still use the 6 browser frames.
