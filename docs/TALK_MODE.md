# Talk mode (D123): provider facts and how it works

I want to open whatchadoin, tap Talk, and run my day by voice: tick habits and steps, hear my plan and goals, count along. Talk lives inside whatchadoin_ai (the chat panel) and runs on the user's own key (BYOK): no server of mine, the key stays on the device.

Code: `src/features/talk/` (TalkView, geminiLive, openaiRealtime, audio, schema, countBatcher, yesGate, talkProfile). The tools are the chat's tools, run by the same runner (`src/features/ai/aiToolRunner.ts`), so Public Mode, Safe/Direct mode, the private-memo switch and Undo behave exactly like chat.

## Provider facts (official docs, fetched 2026-12-22)

Facts drift: re-check these pages before changing a model id or a message shape. Google moved its Gemini docs on this date: `ai.google.dev/gemini-api/docs/*` redirects (301) to `aistudio.google.com/docs/*`, still Google's official docs.

### Gemini Live (Gemini Developer API, not Vertex): used first

| Fact | Value | Source |
|---|---|---|
| Model | `gemini-live-1` (stable, Google's recommendation for production voice agents; native audio, 128k context). Older: `gemini-4-live`, `gemini-3.8-live` | https://aistudio.google.com/docs/live-api, https://aistudio.google.com/docs/models |
| Function calling | supported on `gemini-live-1`; calls default to NON_BLOCKING, `"behavior": "BLOCKING"` on a declaration pauses until the result returns (I set BLOCKING so it says "done" after it is done) | https://aistudio.google.com/docs/live-api/tools |
| Endpoint | `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=<API key>` (v1beta) | https://aistudio.google.com/docs/live-api/get-started-websocket, https://aistudio.google.com/api-reference/live |
| Auth | plain API key in `key=`; Google recommends ephemeral tokens (`POST /v1beta/auth_tokens`, then `BidiGenerateContentConstrained?access_token=`) minted by a backend. Whether the browser may mint them (CORS) is **unverified** | https://aistudio.google.com/docs/live-api/ephemeral-tokens |
| Messages | first `setup` (model `models/…`, `generationConfig.responseModalities: ["AUDIO"]`, `speechConfig`, `systemInstruction`, `tools[{functionDeclarations}]`, `inputAudioTranscription`, `outputAudioTranscription`, `contextWindowCompression`), wait for `setupComplete`; `realtimeInput.audio {data, mimeType: "audio/pcm;rate=16000"}` (`mediaChunks` is deprecated); server `serverContent` (`modelTurn.parts[].inlineData`, `inputTranscription`, `outputTranscription`, `interrupted`, `turnComplete`), `toolCall.functionCalls[{id,name,args}]`, `goAway`; client `toolResponse.functionResponses[{id,name,response}]` | https://aistudio.google.com/api-reference/live |
| Frames | JSON, but `event.data` may be a Blob in the browser (`await data.text()`) | get-started-websocket page |
| Audio | in: 16-bit PCM, 16 kHz, little-endian; out: 16-bit PCM, 24 kHz | https://aistudio.google.com/docs/live-api |
| Limits | audio-only session 15 min without compression (I turn on `slidingWindow` compression); connection ~60 min on `gemini-live-1` (`goAway` ~57 min); 120 s with no client message closes the socket (1008) | https://aistudio.google.com/docs/live-api/session-management |
| Price (paid tier) | `gemini-live-1`: audio in $3.00 / 1M tokens (Google states ≈ $0.005/min), audio out $12.00 / 1M (≈ $0.018/min), text in $0.75, text out $4.50. So about **$0.02-0.03 per minute** of talking | https://aistudio.google.com/docs/pricing |

**Live test 2026-12-22** (my Gemini key, from Node, the exact `geminiSetup()` + all 81 tool declarations): setup accepted; a typed "Mark my habit Fajr done for today" came back as `toolCall toggle_habit_log {name: "Fajr", habitId: "h-fajr", completed: true}`, then spoken audio and the transcript "Got it, I've marked Fajr as done for today." In the browser (Playwright, fake microphone) the session reached "Listening".

The key in the WebSocket URL: Google documents API keys that way, and the URL goes only to Google. It is never logged, never in routine.json, never in a URL of mine.

### OpenAI Realtime (GA): second

| Fact | Value | Source |
|---|---|---|
| Model | `gpt-realtime-2.1` (also `gpt-realtime-2.1-mini`); function calling, 128k context | https://developers.openai.com/api/docs/models/gpt-realtime-2.1 |
| Browser flow | `POST https://api.openai.com/v1/realtime/client_secrets` with the user's key, body `{session: {type: "realtime", model, instructions, tools, audio.output.voice}}` → `value` (ephemeral, default 600 s); then `POST https://api.openai.com/v1/realtime/calls` with `Authorization: Bearer <value>`, `Content-Type: application/sdp`, body = SDP offer → SDP answer; events on data channel `oai-events` | https://developers.openai.com/api/docs/guides/realtime-webrtc, https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create |
| Events used | `response.function_call_arguments.done` (`call_id`, `name`, `arguments`) → `conversation.item.create {type: "function_call_output", call_id, output}` + `response.create`; `conversation.item.input_audio_transcription.completed`; `response.output_audio_transcript.delta/done`; `response.done`; `error` (mostly recoverable); interrupt = `response.cancel` then `output_audio_buffer.clear` | https://developers.openai.com/api/reference/resources/realtime/client-events, https://developers.openai.com/api/reference/resources/realtime/server-events |
| Input transcription | config shape **unverified**: I send `session.audio.input.transcription {model: "gpt-live-transcribe"}` in its own `session.update`, so a refusal is a recoverable error and Talk still works (the spoken-yes check then falls back to the model asking first) | client-events reference (fragment only) |
| Session | max 60 minutes | https://developers.openai.com/api/docs/guides/realtime-conversations |
| Price | `gpt-realtime-2.1`: audio in $32 / 1M tokens, audio out $64 / 1M; `-mini`: $10 / $20. No per-minute figure stated (**unverified**) | model pages above |
| CORS from a plain browser | **unverified** (in Obsidian the calls go through the plugin's `requestUrl`, no CORS) | — |

**Not tested live:** I have no OpenAI key on this device. The adapter is built to the docs above; the first real call needs Hammaad's OpenAI key.

### Claude

No realtime speech API (models overview, fetched 2026-12-22: text and image in, text out): https://platform.claude.com/docs/en/about-claude/models/overview. A Claude-only setup shows "Talk needs a Gemini or OpenAI key".

## How Talk behaves

- **Which key:** the active profile if it is Gemini or OpenAI, else the first keyed Gemini/OpenAI profile (`talkProfile.ts`). Models: `TALK_MODELS` there.
- **Prompt:** the chat's system prompt (name, instruction files, custom instructions, Safe/Direct, private memos, Public Mode, compact planner summary) plus spoken rules: short answers, steps one at a time ("done, next" ticks them in order via `toggle_habit_step`), count-along, spoken yes before deletes. The summary is from when the talk started; the model calls read tools for anything newer.
- **Count-along:** the prompt asks for one `update_counter` per pause. When the model sends several in one message (Gemini `toolCall`; OpenAI: the calls of one response, run together at `response.done`), `countBatcher.ts` merges those for the same sum counter, item and note into one write and answers every one of them with the new total, at once. Best/latest counters are never merged (each delta is an entry). There is no timer: tools are BLOCKING, so a timer only delayed answers.
- **Tool calls run one at a time**, in order (`talkSession.makeToolHandler`), and each Undo holds only that tool's own write.
- **Deletes:** `delete_*`, `clear_*`, `reset_counter`, `archive_routine` first answer "ask the user" and show the question on screen with Yes / No. They run only after a yes from a user turn that began after the question (Gemini: the first user transcript after the model's `turnComplete`, never a late piece of the request that arrives after the tool call; OpenAI: `input_audio_buffer.speech_started`), or a tap on Yes (sent to the model as "Yes, go ahead."). A re-ask keeps the first question's turn, and the check waits up to 1.5 s for an answer still being transcribed. The request itself, "delete it", and the model's `confirm: true` alone never pass.
- **OpenAI responses:** the function calls of one response are run together at its `response.done`, their outputs added, then one `response.create`. Any `response.create` (also the on-screen Yes/No) waits while a response is active (`response.created` … `response.done`), since OpenAI refuses it then.
- **Public Mode switched during a talk:** ON ends the talk with one line (the model's start-up prompt may name private items), so you tap Try again; OFF keeps it going (the runner reads Public Mode at every call).
- **On-screen Yes/No to the model:** Gemini `realtimeInput.text` (documented); OpenAI `conversation.item.create` with a user message `{type: "input_text"}` then `response.create` (the content type name is **unverified** from the pages fetched).
- **Screen:** level ring (tap to stop the voice; speaking over it also interrupts), the running transcript of both sides, one row per action ("Ticked Fajr"), Mute and End at the bottom for one hand. Every change has Undo in the toast. Wake Lock keeps the screen on.
- **Clean stop:** a failed start (mic, socket, SDP) closes the mic, the connection, the meters and the audio context; the context is made in the Talk tap (and in each Try again tap) and is always closed.
- **Plain errors:** no key, Claude-only, mic denied, no microphone, offline, key rejected, quota, session closed: one sentence each, and Try again.
- **Obsidian:** the plugin's iframe has `allow="microphone; autoplay"`. Settings → AI → "Test microphone" opens the mic for 5 s and shows its level (the iPhone spike).

## Open

- Obsidian iPhone: does WKWebView give the mic inside the plugin's srcdoc iframe? Needs a run on Hammaad's iPhone (steps in the batch brief log). If it does not, the fallback is recording in the plugin host and streaming chunks over the postMessage bridge.
- Ephemeral Gemini tokens from the browser (would keep the long-lived key out of the WebSocket URL): CORS unverified.
