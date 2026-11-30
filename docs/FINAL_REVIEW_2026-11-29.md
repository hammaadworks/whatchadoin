# Final review (Phase 4), 2026-11-29

Fresh-eyes review of the uncommitted tree on `local` (storage safety, Direction A, dead-code removal, WCAG pass, Obsidian plugin). No personal data or money figures here. Nothing was committed or pushed.

## Summary
- The storage-safety work holds: UI vs file conflict, corrupt-file refusal and the dev-bridge guards all pass their tests, and the scratch run confirmed it live (UI edit reached the file, an outside edit reached the UI, cross-origin / text-plain / DNS-rebind style requests got 403).
- Real problems found and fixed: a Gemini key from `.env.local` was inlined into `dist/` and the plugin HTML (now removed); a refused dev-bridge write still advanced the base revision (would later drop an edit); the plugin accepted any string as a state write (an empty string would have blanked the file); idle polling cost; a dead and misleading Gist auto-config path; `data` symlink showing as untracked; stale README and docs.
- Left alone on purpose: Gist keep/remove, merging the two AI tool implementations, the file-wins rule, voice/AI/WebMCP and Plans pane (dependencies listed below).
- Could not verify real Obsidian, iOS, or screen readers.
- Because the key was embedded in an HTML file that iCloud syncs, treat that Gemini key as exposed to your own devices only, but rotate it if you ever shared the vault folder.

## Findings
| # | Sev | Where | Issue | Fixed | Evidence |
|---|---|---|---|---|---|
| 1 | High | `src/App.tsx:352` | `import.meta.env.VITE_GEMINI_API_KEY` inlined at build: key was in `dist/assets/*.js`, `obsidian-plugin/dist/whatchadoin-app.html` and the installed plugin html; would also ship in a `.vercel` deploy and be persisted into `routine.json` via aiConfig | Yes (fallback removed, default `''`) | grep of the key in `dist/` and installed html: found before, 0 after rebuild |
| 2 | High | `obsidian-plugin/main.ts` `writeState` | Any payload was written to the state file, including `''` (`req.json ?? ''`) or truncated JSON | Yes: `isStateJson` (revision number + routines array) refuses the write | typecheck + build; payload check is in installed `main.js` |
| 3 | High | `storageManager.ts` `writeDisk` | `fetch` POST result not checked: a 403/400 (guard, invalid) still advanced `baseRevision`, so the next pull treated the file as moved and dropped the edit into backup | Yes (`!res.ok` throws, base not advanced) | `test:safety` 12/12; scratch run: UI edit rev 101 to 102 written |
| 4 | Med | `storageManager.ts` live refresh | 3 s poll ran always (also with the plugin pushing change events, also while hidden) on top of the plugin's 5 s poll | Yes: no interval when the host has `onChange`; none while hidden | scratch: outside edit still arrived in under 4 s on the dev bridge |
| 5 | Med | `obsidian-plugin/main.ts` `checkExternal` | Read the full 200 KB file every 5 s, no error handling (unhandled rejection), overlapping runs possible | Yes: stat key (mtime:size) gate, `checking` guard, try/catch | typecheck, build |
| 6 | Med | plugin shim | Shim accepted `message` events from any window | Yes: `e.source!==window.parent` | present in installed `main.js` |
| 7 | Med | `src/sync.ts` `initSync` | Block fetched `/api/sync-config` expecting `gistToken`, but the bridge no longer returns the token (audit F4c): dead path, lying comment, and the source of the console 404 | Yes (removed) | no 404 on page load in scratch run |
| 8 | Low | `.gitignore` | `data/` does not match the `data` symlink, so it showed as untracked and could be added | Yes (`/data`) | `git status` no longer lists `data` |
| 9 | Low | `vite.config.ts` | manualChunks rule for `animejs`, a package no longer installed | Yes (removed) | build passes |
| 10 | Low | docs | See Contradictions | Yes | |
| 11 | Med | `storageManager.ts` `installLegacyKeyBridge` | Overwrites `localStorage.getItem/setItem/removeItem` per instance. Works in Chromium (verified: 220 coin entries read through it). 37+ legacy-key reads remain in `useWebMCPIntegration.ts`, 12 in `utils.ts`, plus `RoutineModal`, `HabitList`, `HabitsPane`, `App`. If WebKit (iOS Obsidian) treats the assignment as a named-property write, core panes would read empty data | No (cannot verify iOS) | see Question 3 |
| 12 | Med | plugin iframe | `srcdoc` iframe has no `sandbox`; it inherits Obsidian's origin, so any script bug in the app (or a future markdown XSS) can reach `window.parent.app` and the whole vault. Today: no `dangerouslySetInnerHTML`/`rehype-raw`/`eval` in `src` (checked), links use `rel=noopener` | No (judgement) | see Question 2 |
| 13 | Low | plugin | `postMessage(..., '*')` both ways (srcdoc origin is not addressable reliably); source of messages is checked on the plugin side | No | gap for public phase |
| 14 | Low | `storageManager.ts` queueLocalApiWrite | `readDisk()` returns `null` for both "missing" and "unreadable (half-synced/corrupt)"; the UI then writes over an unreadable file. The MCP side refuses; the UI does not | No (needs a decision on UI behaviour) | see Question 4 |
| 15 | Low | `mcp-server/store.ts` | Each distinct bad mtime copies `routine.json.corrupt-<time>` into the data folder (iCloud/git clutter if a sync flaps). `save()` still has no stat re-check before writing and the `.tmp` name is fixed (audit F7 not done) | No | note |
| 16 | Low | `App.tsx:470-480` | `broadcastState` for the AI dock reads legacy localStorage keys (works only through finding 11's bridge) | No (slated for removal) | |
| 17 | Low | lint | 6 warnings (`only-export-components` x2, `exhaustive-deps` x4); same count before and after my changes | No (not new) | `pnpm lint` |
| 18 | Info | code | ~580 `any`/`as any` in `src`, 197 `!important` (166 `index.css`, 28 `shell.css`), `useWebMCPIntegration.ts` 3,147 lines, `sync.ts` 1,030 lines. Unreferenced modules: none (import-graph check; `timeUtils` is used via the `@/` alias) | No | |
| 19 | Info | tests | No tests for: plugin bridge (`isStateJson`, conflict listing), `writeDisk` non-OK path, stat gate, plugin build output, Gist merge (existing test checks a copy of the function, per audit) | No | see gaps |

Security checks that came back clean: no secrets tracked in git (`.env.local`, `.sync_config.json` are ignored; the only `ghp_` strings are input placeholders); dev bridge rejects cross-site (`Sec-Fetch-Site`), foreign Origin/Referer, wrong Host (rebinding), non-JSON POST, invalid state and unsafe launch args (`--renderer-cmd-prefix=` gets 400); `GET /api/sync-config` no longer returns the token; vault path in the plugin is a constant (the iframe cannot choose a path), so no traversal; no `innerHTML` use in the plugin (uses `createDiv`/`setText`).

## Questions for Hammaad (ranked)
1. **Rotate or accept the exposed Gemini key?** It sat inside `dist/` and the installed plugin html (iCloud-synced, git-ignored). Recommend: rotate it, and enter the key in Settings only when voice is wanted. Options: rotate / keep.
2. **Sandbox the plugin iframe?** Without `sandbox`, app code runs with Obsidian's origin. Recommend: before any public release, load with `sandbox="allow-scripts allow-forms allow-modals"` (no `allow-same-origin`) and move the app's `localStorage` use behind the host (the app then needs no storage of its own). For private use today: keep as is. Options: now / at public phase / never.
3. **Retire the `localStorage` monkey-patch bridge?** Recommend: yes, migrate `utils.ts`, `RoutineModal`, `HabitList`, `HabitsPane`, `App` to `storageManager` and delete the legacy keys and bridge once voice/AI is gone (most remaining callers are in the code you are removing). Test on iPhone first if you keep it. Options: migrate now / after voice removal / leave.
4. **UI writing over an unreadable file:** if the file exists but fails to parse (half-synced), the UI currently overwrites it (the MCP refuses). Recommend: UI refuses and shows the conflict banner, keeping edits in the local backup. Options: refuse / overwrite (today).
5. **Gist sync:** keep or remove (already yours to decide). Recommend: remove when Supabase lands; until then skip `initSync` and `pullFromGistOnStartup` when a file host exists (audit F5(i)).
6. **API keys inside `routine.json`:** AI profile keys are stored in the state file (tracked in the hazel repo and pushed to Gist). Recommend: moot if voice/AI is removed; otherwise move to `localStorage` only.

## Removal dependencies (voice / AI / WebMCP and Plans), for your decision
Voice/AI/WebMCP removal touches: `src/main.tsx` (polyfill import, `/ai` route, lazy `AIAgentApp`), `src/App.tsx` (`useWebMCPIntegration`, `aiConfig` state, `window.open('/ai')`, BroadcastChannel dock, `broadcastState`), `Header.tsx` (`WebMCPVoiceMic`), `SettingsModal.tsx` (`AIConfigEditor` tab), `src/utils/webmcpPolyfill.ts`, `aiProviders.ts`, `index.html` (`webmcp-declarative-registry` div, CSP `connect-src` hosts), `settings.aiConfig` in `schema.ts`, `mcp-server/types.ts`, `mcp-server/store.ts`, `use-webmcp-tool` dependency.
**Do not delete `src/features/ai/toolDefinitions.ts`**: `mcp-server/index.ts` imports it as the MCP tool list (60 tools). It is the shared contract; move it to a neutral path when the in-app agent goes.
Plans pane removal touches: `plans` in `schema.ts` and `mcp-server`, `storageManager` plan helpers and legacy-key bridge, MCP handlers for notes, Gist merge (`sync.ts`), `utils.ts` migration, `PlansPane.tsx`, tab bar "More" entry, the `lifePlans` fields, and `useWebMCPIntegration` plan tools.

## Plugin conformance (obsidian-suite checks)
Already good: `registerView`, `registerEvent` for vault events, `registerInterval`, view cleanup in `onClose` (message listener, change/conflict subscriptions), no `innerHTML`, uses `normalizePath` and `vault.adapter` through a single constant path, `Notice` and DOM helpers, `isDesktopOnly:false`, CSS uses Obsidian variables, no globals leaked, no `console.log` noise.
Gaps for the public phase (not needed now):
- Hardcoded install path and vault-specific data path in `build.mjs` / `STATE_PATH`; needs a settings tab and a neutral default, plus first-run onboarding.
- Prefer `Vault` API (`getAbstractFileByPath`, `modify`, `process`) over `adapter` where the file is indexed; `adapter` writes are used because the data folder may be outside the indexed set, so keep for atomic temp+rename but reconsider.
- iframe sandbox (Q2); `'*'` target origin for `postMessage`.
- `manifest.json`: add `authorUrl`, `minAppVersion` check against the APIs used, `versions.json`, release workflow, LICENSE, README screenshots; description should follow the "Opens..." style rule and not mention a file path.
- Command id/name and ribbon text use sentence case; keep, add `plugin` name rule check (`whatchadoin` fine).
- Lazy-load: the 1.5 MB single html is read on every view open; consider caching the string or loading via resource path. Mobile memory is untested.
- Accessibility inside Obsidian (focus, keyboard shortcuts clashing with Obsidian hotkeys) untested; dropdown popovers still portal to `body` of the iframe document (fine) but toast/live region untested in Obsidian.
- No `data.json` settings, so no `loadData/saveData` use yet.
- Submission: no minified-source concerns (bundle is esbuild output of `main.ts` only), but the community store requires the build artifact `main.js` per release, not committed html of that size; plan a release asset.

## Contradictions found and how resolved
| Contradiction | Resolution |
|---|---|
| `README.md`: anime.js animations, React 18, "saved to local browser storage", npm commands; code has none of these (anime.js not installed) | README corrected (React 19, state file, pnpm) |
| `context.md`, `ARCHITECTURE.md`, `cloud-sync.md`, `data_flow.md`, `DEVELOPER_IMPLEMENTATION_GUIDE.md`, `REFACTOR_PLAN.md` describe `localStorage` as the database, `sync.js`, Gist as the only sync, deleted `storage.ts`/`dataStore.ts` | Status banner at the top of each pointing to `PLAN_file-first-planner.md` and `storageManager.ts`. Bodies left as history; rewrite later |
| `cloud-sync.md` says credentials live only in browser storage; `saveGistConfig` also POSTs them to `.sync_config.json` on the dev server (needed by the MCP) | Noted here; behaviour kept (Gist decision is yours) |
| Roadmap and decisions log said 61 tools; the shared definitions list has 60 | Corrected to 60 (`AUDIT` is a dated record and keeps its figure) |
| `sync.ts` comment/code expected the token from `/api/sync-config` after phase 1 stopped returning it | Dead block removed |
| `.mcp.json` uses a relative script path; guide says "absolute path works from any CWD" | Not changed (Claude Code starts it from the repo); flagged |
| Plan says config for the plugin is "plain `.obsidian`", plugin README says edit `community-plugins.json` | Already enabled; no change |
| Two sources of truth: `localStorage` legacy keys vs `whatchadoin_state` | Documented (Q3); bridge kept |

## Not verified
Real Obsidian (desktop or iOS) loading the plugin, WKWebView behaviour of the `localStorage` override, safe areas and keyboard on iPhone, VoiceOver/TalkBack, a long-running memory profile, iCloud conflict behaviour with real sync, and the plugin's `vault.on('modify')` firing for adapter writes (the 5 s poll covers it). The new plugin checks (`isStateJson`, stat gate, source check) were typechecked and built but not executed in Obsidian.

## Verification results
`npx tsc -b --noEmit` clean; `pnpm lint` 6 warnings (unchanged); `pnpm test:sync` pass; `pnpm test:safety` 12/12; `pnpm build` pass; plugin `npm run typecheck` and `npm run build` pass, installed files in the hazel plugin folder are fresh (20:47) and contain the latest app, with no key; `pnpm verify:layout` on scratch server at 320/390/1280: 30 checks, 0 failing; real data file md5 unchanged (884be1f2...).
