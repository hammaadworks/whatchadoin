# Feature inventory (read-only code analysis)

Date: 2026-11-29. Method: opened the files named below; no code edited, no build run, no server started. The real data file was read for **key names and value types only** (no values, no figures). Line counts come from `wc -l`; bundle sizes come from the existing `dist/assets` listing (a previous build) and are marked "est." when inferred from imports.

Scenario key used in section 4: **S1** standalone, **S2** agent + standalone, **S3** Obsidian plugin, **S4** agent + plugin.

---

## 0. Shape of the codebase

| Part | Size | What it is |
|---|---|---|
| `src/` (app) | ~37k lines TS/TSX + ~3.4k CSS | React 19 + Vite 8, single-page, lazy-loaded panes |
| `mcp-server/` | `handlers.ts` 1529, `store.ts` 468, `sync.ts` 206, `index.ts` 200, `types.ts` 272 | Hand-rolled JSON-RPC stdio server, 61 tools |
| `obsidian-plugin/` | `main.ts` 201 + `build.mjs` 60 | iframe host around the single-file app build |
| `scripts/` | 3 files | `verify-data-safety.ts` (in-memory host), `verify-sync-and-schema.ts` (reads the real `data/routine.json`), `verify-layout.mjs` (Playwright, needs a running server) |
| `vite.config.ts` | 160 | dev bridge middleware (`/api/state`, `/api/sync-config`, `/api/health`, `/api/launch-chrome`) |

Largest files (lines): `CoinsPane` 3475, `useWebMCPIntegration` 3147, `HabitsPane` 3016, `PlansPane` 2033, `CountersPane` 1807, `MyDay` 1779, `HabitWeeklyPieView` 1754, `shell.css` 1741, `index.css` 1709, `handlers.ts` 1529, `App.tsx` 1179, `HabitList` 1083, `sync.ts` 1030.

Layout (desktop): three columns. Left = goals (Life / Routine / Money tabs). Centre = Tasks, My Day, Calendar, Coins, Plans, Counters, plus Dispatch (header only). Right = Habits pane (calendar/habit tools). Mobile: bottom tab bar (My Day, Goals, Tasks, Calendar, More = Counters, Coins, Plans) with a context-aware add button (FAB); Habits is a slide-over drawer; Dispatch is reachable only from the header menu.

---

## 1. Feature inventory by area

Storage column: `S.x` = field of `WhatchadoinState`, `R.x` = field of the active routine (`routines[i].x`), `LS` = browser localStorage key outside the state.

### 1.1 Goals: Life (`LifePane.tsx`, `GoalCard.tsx`, `GoalForm.tsx`, `GoalInfoModal.tsx`, `utils/goalTransfer.ts`)
| Feature | Notes | Storage |
|---|---|---|
| Add / edit / delete life goal | form: name, description, cost, colour (9 presets + custom), public toggle | `S.goals.life[]` |
| Tick a goal done | sets `completed`, `completedAt`; card shows elapsed time via `formatCompactDuration` | same |
| Move goal between categories (life / routine / money), duplicate ("(Copy)") | `moveOrSaveGoal` in `goalTransfer.ts` rewrites the goal into the target list | life, `R.routineGoals`, `S.goals.money` |
| Search, sort, up/down reorder, drag reorder | `SearchSortBar`, `OrderControls` (header "Reorder lists" switch), `useDragReorder` | UI only; order = array order |
| "Linked items" drawer and info modal | lists habits whose `lifeGoalIds` contain this goal; amount-in-words (`numberToWords`) | derived, nothing stored on the goal |
| Add via mobile FAB | `fab:add-life-goal` event | n/a |

### 1.2 Goals: Routine (`RoutineGoalPane.tsx`)
Same card/form as life goals, scoped to the **active routine**. Extra: linking habits to the goal from the form (writes `routineGoalIds` on the **habits**, not on the goal). Storage `R.routineGoals[]`.

### 1.3 Goals: Money (`MoneyPane.tsx`, `WalletModal.tsx`)
Money goals with a cost; "wallet goal" view (sum of unfinished costs across life + routine + money goals that have a cost, computed in `App.tsx`: `walletTotal`); shortcut to the Coins ledger; linked-items drawer (habits linked through `moneyGoalIds`). Storage `S.goals.money[]`. The header "Wallet goal" button opens `WalletModal` (list of all cost goals). Public mode filters by `isPublic` (D78).

### 1.4 Tasks (`TasksPane.tsx`)
Quick-add input, tick, delete, "Clear finished" with undo toast, private/public toggle on add, elapsed time chip. Storage `S.tasks.quick[]` `{id, name, completed, createdAt, completedAt?, isPublic}`. Sort/search/reorder arrows. No due date, priority, tags, sub-tasks or recurrence.

### 1.5 My Day timeline (`MyDay.tsx`, `MyDayMaker.tsx`, `features/timeline/timeUtils.ts`)
This is a **weekly template editor**, not a dated calendar of events.
- Templates (named day shapes) with blocks `{startTime minutes-from-midnight, duration, habitId (was routineGoalId until 2026-12-07; name/colour now come from the habit), isBundle, bundleId, subBlocks[]}`.
- Drag habits or bundles from the Habits pane onto the timeline; 15-minute snapping; zoom 0.5x-3x; "now" line; edit start/end by typing ("11pm", "23:00"); mobile "goals" sheet.
- `MyDayMaker`: create, rename, duplicate, delete templates; map a template to each weekday (`R.dayMapping`).
- Ticking a block completes the habit for today (`R.dailyLogs`).
Storage: `R.templates[]`, `R.activeTemplateId`, `R.dayMapping`, `R.dailyLogs`, `R.habitBundles`.

### 1.6 Calendar (`CalendarPane.tsx`, `HabitsPane.tsx` sub-tabs, `habits/MilestonesView.tsx`, `LinkedMilestonesSection.tsx`)
- `CalendarPane` is a read-only month grid: per-day habit completion dots and milestone text; click selects the date (`selectedTargetDate`) and flips the Habits pane to its sub-tab.
- The editing happens in the **Habits pane sub-tabs** `mark_goals` (tick habits for the selected date), `timelog` (`TimelogView`: per-day time entries tagged to goals/habits), `milestones` (per-date markdown blocks, with repeat rules: every N days/weeks until an end date, "apply to all matching").
- Milestone text format (parsed by `utils/milestoneHelpers.ts::parseMilestoneBlock`): `**@tag** - **[x] Name**\ndescription`. Stored as one markdown string per date.
- Storage: `S.milestones[date]` **and** `R.milestones[date]` (written together; identical in the live file), `R.dailyLogs[date][habitId]`, `R.timeLogs[date][]`.
- Hidden: the `CalendarSubTab` type also lists `journal` and `target_dates`; no UI renders them.

### 1.7 Habits pane (`HabitsPane.tsx` 3016, `habits/*` 5361 lines)
| Feature | Component | Storage |
|---|---|---|
| Habit bank: add/edit/duplicate/delete; name, description, duration (`1:15`, `45m`, `1.5h` via `parseDuration`), colour, public, which templates it appears on (`templateIds`, `all`) | `HabitsPane`, `HabitList` | `R.habits[]` |
| Link a habit to goals (multi-select, three arrays) | form | `habit.routineGoalIds / lifeGoalIds / moneyGoalIds` |
| Tick habit for a date | `HabitList` | `R.dailyLogs[date][habitId]=bool` |
| "+5 min / +15 min" partial progress | `HabitList` | `R.habitProgress[date][habitId]={current,target,unit}`, also writes `R.timeLogs` |
| Per-habit "experience": note, media URL (type auto-detected video/image/link/social), 1-5 rating | `HabitExperienceModal` | `R.habitExperiences[date][habitId]` |
| Habit bundles (groups with per-item duration), drag onto timeline | `BundlesSection`, `BundleModal` | `R.habitBundles[]` |
| Weekly pie / allocation view of where template time goes | `HabitWeeklyPieView` (1754 lines, recharts) | derived from templates |
| List/pie toggle, goal-category filter, search, sort by name, "@" mention menu to reference goals while typing | `HabitsPane` | UI only |
| Timelog tab: Log time (what; from–to; Billing folded), list, edit, delete, CSV (2026-12-07) | `TimelogView` | `S.timeLogs[]` (see Data) |
| Life Areas (D83): Settings → Life Areas (name, any colour, add, remove); area chips in habit + goal forms (Auto · Custom colour · areas; Custom colour moved first with a palette icon 2026-12-21) (2026-12-07) | `LifeAreasSetting`, `AreaPicker` | `S.settings.lifeAreas[]`, `areaId` on habits/goals |
| Milestones list with search and repeating generator | `MilestonesView` | see 1.6 |

### 1.8 Counters (`CountersPane.tsx` 1807, `utils/counterStore.ts` 527)
Tap counters with cadence daily/weekly/total, target with **target history** (effective-dated), unit, quick-step buttons, negative (vice) counters, "add with reason (when and why)", backlog editing, focus fullscreen clicker, duplicate, reorder, per-day reset, stats (`calculateCounterStats`). Rollover (`rolloverCounterIfNeeded`) folds yesterday into `pastDaysCount/pastTotalDid` and **discards the per-event list**: only today's events are kept (`todayEvents`), so there is no per-day history. Storage `S.counters[]`; read/written through the legacy key `whatchadoin_counters` (bridge, see 3.1). `loadCounterLogs()` and `CounterLogsMap` are leftovers (returns an empty map).

### 1.9 Coins (`CoinsPane.tsx` 3475, `CurrencyAmountInput.tsx`)
Earnings ledger: monthly entry or date-range entry with multiple streams (source, amount, notes), "log a zero month", edit/delete, filters (source, year range, min/max, search), CSV export (the only non-JSON export), overview metrics and revenue mix (pie, stacked bar by year), targets command centre with three tabs (yearly targets, wallet-goal selection with deadline calculator, career timeline), "reveal" checkbox that hides amounts in public mode. Storage `S.coins.entries[] {id, year, month, amount, source, notes}`, `S.coins.targets {year: number}`; selected wallet goals kept in UI state. Heaviest recharts consumer.

### 1.10 Plans / notes (`PlansPane.tsx` 2033)
Markdown notes with folder tree (`parentId`, `isExpanded`), two scopes: **routine plans** (`plans.byRoutine[routineId]`) and **life plans** (`plans.lifePlans`), search, category filter, duplicate, block-level editor (`activeBlockIdx`), rendered with `react-markdown` + `remark-gfm`. Already handles: GFM task checkboxes (click toggles `- [ ]`/`- [x]` in the source, Enter continues the list), `[[wikilinks]]` (rendered as bold text, **not navigable**), `> [!callout]` blocks, "@" mention of goals/habits/tasks (`textarea-caret`). Storage `S.plans.*`; note `{id, name, content, folderId, isLife, createdAt}`; folders `{id, name, parentId, isExpanded, isLife}`.

### 1.11 Dispatch / content (`dispatch/DispatchPane.tsx` 897, `ChannelModal`, `PersonaModal`, `WeeklyScheduleModal`, `utils/dispatchStore.ts`, `types/dispatch.ts`)
Daily checklist for posting content: personas (handle, Chrome profile) each with platforms (Instagram, YouTube, X, Threads, Facebook, LinkedIn, TikTok, custom) and a weekly schedule of slot templates; per-day completion ids, ad-hoc slots, day navigation (limited window via `getMinAllowedDateStr`, `pruneOldDays`), header counter "done/total". "Open" buttons launch a Chrome profile through the **dev-server-only** `/api/launch-chrome` (macOS `open -a`), falling back to `window.open`. Storage `S.contentDispatch {personas[], days{date:{completedSlotIds, adHocSlots}}, selectedPersonaId}`. When it is `null`, `loadDispatchData` returns `DEFAULT_PERSONAS`: **three author-specific personas** (handles, names, Chrome profile names, URLs) compiled into the source. Not in the mobile tab bar.

### 1.12 Quotes widget (`QuotesWidget.tsx`)
Footer quote with shuffle, manage list, add, edit, delete, pin one as active. Storage `S.quotes[] {id, text, author?}`. Also surfaced by the MCP daily summary.

### 1.13 Settings (`SettingsModal.tsx`, opened from the logo button / sync chip)
| Tab | Features |
|---|---|
| Sync | GitHub Gist: token, gist id, filename (paste `PAT=`/`GID=`/`FILE=` lines), live status banner, "Save and sync", "Sync now", "Force push local data", disconnect. Writes token to `LS whatchadoin_gist_*` and, on localhost, to `.sync_config.json` via `/api/sync-config` |
| AI | `AIConfigEditor`: profiles (provider openai / groq / gemini / custom endpoint, model, API key), active profile; stored in `S.settings.aiConfig` **inside the state file** |
| General | currency (20 codes), "Export all data" (full JSON), "Import data backup" (merge) |

### 1.14 Header, menu, More sheet, routines
- `Header.tsx`: logo (= sync settings; tooltip shows sync state), sync chip (Saving / Syncing / Not saved), **routine selector**, "..." menu holding Dispatch (with today's count), Public/Private mode switch (presentation filter only), Reorder lists, Wallet goal, voice mic, theme switch (Auto/Light/Dark).
- `RoutineSelector` + `RoutineModal`: list, create, rename, start/end date, duplicate ("(Copy)"), delete. Routines own habits, templates, routine goals, logs, plans.
- `MobileTabBar.tsx`: 4 primary tabs + More sheet (Counters, Coins, Plans) + FAB (fires `fab:add-*` events) + Habits drawer toggle.
- Themes: `useTheme` (`LS whatchadoin_theme`, not in the state, so it is per device), tokens in `styles/tokens.css`, `shell.css` 1741 lines, `index.css` 1709 lines (large overlap risk).
- `Toast`, `ConfirmModal` (undo toasts), `BaseModal`, `Dropdown` (429-line custom fuzzy select), `CopyBanner` (only used by the AI config editor), `PaneSkeleton`, `useA11yEnhancer`.

### 1.15 In-app AI and voice (see 3.3)
Voice mic in the header menu (`WebMCPVoiceMic`), chat window at the URL `/ai` (`AIAgentApp`), WebMCP tool registration (`useWebMCPIntegration`).

### 1.16 Hidden, half-built or unreachable
| Item | Evidence |
|---|---|
| Docked / popped-out AI chat | `aiDockState` is only set from a `DOCK_COMMAND` message sent **by the `/ai` page itself**; the header receives `setAiDockState` but ignores it (`_setAiDockState`). Reachable only by typing `/ai` in the address bar. |
| `journal`, `target_dates` calendar sub-tabs | in `types/ui.ts`, no render branch |
| `AppEventType` members `toggle-ai-dock`, `open-settings`, `myday-add-habit-mobile` | declared, no listener found; `fab:add-plan` is fired but is not in the union |
| Counter history API (`loadCounterLogs`, `CounterLogsMap`, `CounterDayLog`) | returns empty; data model keeps only today |
| Habits as `{daily[], weekly[]}` object | legacy shape, normalised on load (`sanitizeRoutine`, `App.tsx`) |
| `Goal.notes`, `Goal.targetDate`, `Goal.addressed`, `Habit.linkedGoals`, `RoutineGoal.cost/targetDate` | typed but UI uses `desc`; `addressed` appears only in CSS |
| vite `manualChunks` for `@uiw`, `react-md-editor`, `animejs` | packages are not dependencies |
| PWA manifest | `public/manifest.json` exists, **no service worker** (not offline-installable) |
| `.cursorrules`, `.windsurfrules`, `.agents/skills`, `.vercel` | tool config left in repo root |
| `docs/` has 17 files, several describing earlier phases (`REFACTOR_PLAN`, `mobileuiv2`, `WEBMCP_VOICE_AND_HABIT_ENGINE_SPEC`) | not verified against code |

---

## 2. Data model (`src/types/schema.ts`, `types/*.ts`; one loader `src/utils/loadState.ts` used by app storage, Gist/import and MCP)

### 2.1 Top level
`WhatchadoinState = { version, updatedAt, revision?, lineage?, activeRoutineId, routines[], plans, goals, tasks, counters[], milestones{}, coins, quotes[], settings, contentDispatch|null }` (live file has all keys except `lineage`).

| Collection | Item fields | Id strategy | Created by | Updated / deleted by |
|---|---|---|---|---|
| `routines[]` | `id,name,desc,start,end,habits[],templates[],activeTemplateId,dayMapping,routineGoals[],habitBundles[],dailyLogs,habitProgress,habitExperiences,timeLogs,milestones` | UI: uuid or `Date.now()` string; MCP: prefixed | `RoutineModal`; MCP `create_routine` | `RoutineModal`; MCP `edit_routine/delete_routine` |
| `routines[].habits[]` | `id,name,desc,duration(min),time(str),color,isPublic,completed,templateId(s),routineGoalIds[],lifeGoalIds[],moneyGoalIds[]` (+ MCP adds `type`) | uuid (UI), `h-<ts>` (MCP) | `HabitsPane` | `HabitsPane`, `HabitList`; MCP `add/edit/delete_habit` |
| `routines[].templates[]` | `id,name,blocks[]` ; block at rest `{id,habitId,startTime,duration}` (bundle: `isBundle,bundleId,subBlocks[{id,habitId,duration,startTimeOffset}]`; a block with no habit keeps `name,color`); name, colour, isPublic filled from the habit in memory (`utils/templateBlocks.ts`, 2026-12-07; was `routineGoalId` + copies) | | MyDay, MCP schedule tools | same |
| `routines[].dayMapping` | **keys are weekday names** (`Monday`...) -> template id | n/a | `MyDayMaker` | same; MCP `map_template_to_day` |
| `routines[].routineGoals[]` | goal fields (below) | uuid / `rg-<ts>` | `RoutineGoalPane` | same |
| `routines[].dailyLogs` | `{date:{habitId:bool}}` | by habit id | tick in `HabitList`, `MyDay`, `CalendarPane`, `BundlesSection` | same; MCP `toggle_habit_log`, `toggle_habit_bundle` |
| `routines[].habitProgress` | `{date:{habitId:{current,target,unit,updatedAt}}}` | | `HabitList` | MCP `log_partial_progress`, `auto_fill_habit` |
| `routines[].habitExperiences` | `{date:{habitId:{note,mediaUrl,mediaType,rating,recordedAt}}}` | | `HabitExperienceModal` | UI only (no MCP tool) |
| `timeLogs[]` (shared, top level since 2026-12-07; was `routines[].timeLogs`) | `{id,date,start,end,overnight?,note?,habitId?,goalId?,counterId?,client?,project?,billable?,rate?,isPublic?}` | `tl-<ts>-<rand>` | `TimelogView`, habit timer, "How long?" row, MCP `add_timelog` | `edit_timelog`, `delete_timelog`, `stop_timer` |
| `settings.lifeAreas[]` (2026-12-07) | `{id,name,color}`; items carry `areaId` (colour filled in memory, not stored) | `area-<ts>` | Settings → Life Areas, `AreaPicker`, MCP `set_life_area` | `set_life_area`, `delete_life_area` |
| `routines[].habitBundles[]` | `{id,name,desc,color,items[{id,habitId,name,duration}]}` | | `BundleModal` | UI; MCP read/toggle only |
| `goals.life[]`, `goals.money[]` | `id,name,desc,color,cost,completed,completedAt,createdAt,isPublic,type` | uuid / `lg-`, `mg-` | `LifePane`, `MoneyPane`, MCP | same |
| `tasks.quick[]` | `id,name,completed,createdAt,completedAt,isPublic` | uuid / `task-<ts>` | `TasksPane`, MCP | same; MCP `clear_completed_tasks` |
| `counters[]` | see 1.8 | `c-<ts>` / uuid | `CountersPane`, MCP `add_counter` | same |
| `milestones{}` | `date -> markdown block string` (+ duplicate in `routine.milestones`) | date key | `HabitsPane` | MCP `set/delete_milestone` |
| `coins.entries[]` | `id,year,month,amount,source,notes,createdAt` | `coin-<ts>` / base36 | `CoinsPane`, MCP | same |
| `coins.targets{}` | `year -> number` | | `CoinsPane` | MCP `set_coins_target` |
| `plans.byRoutine{rid:[note]}`, `plans.lifePlans[]`, `plans.foldersByRoutine`, `plans.lifeFolders[]` | note `{id,name,content,folderId,isLife,createdAt}` | `Date.now()`, `folder_<ts>`, MCP `plan-<ts>` | `PlansPane` | MCP can only touch routine plans (no life plans, no folders) |
| `quotes[]` | `id,text,author?` | `Date.now()` / `q-<ts>` | `QuotesWidget`, MCP | same |
| `settings` | `currency`, `aiConfig {activeProfileId, profiles[{id,name,provider,model,apiKey,customEndpoint}]}` | | Settings | MCP `set_currency` only |
| `contentDispatch` | see 1.11 | `slot-<ts>`, `<platform>_adhoc_<ts>` | `DispatchPane` | MCP `toggle_dispatch_slot`, `add_dispatch_slot` |

### 2.2 Relationships (all by id string, no foreign-key enforcement)
```
habit --routineGoalIds--> routineGoal   (per routine)
habit --lifeGoalIds-----> life goal
habit --moneyGoalIds----> money goal
goal "linked habits" = computed by scanning habits (nothing stored on the goal)
template.block.routineGoalId = HABIT id (misnamed)  ;  block.bundleId -> habitBundle
habitBundle.items[].habitId -> habit
dayMapping[weekdayName] -> template.id
dailyLogs / habitProgress / habitExperiences [date][habitId] -> habit
timeLog.tagGoalId -> any goal/habit id (+ copy of its name in tagName)
plans.byRoutine[routineId] -> routine ; note.folderId -> folder.id
milestone text may mention @tag (free text, no id link)
```
Deleting a habit/goal does not cascade (dangling ids stay in logs and links).

### 2.3 Free text vs structured
- **User-authored free text:** plan `content` (markdown), milestone blocks (markdown per date), goal/habit `desc`, counter `notes`, counter event `why`, coin `notes`, timelog `desc`, habit experience `note`, quote `text`, dispatch slot `notes`.
- **Structured:** everything else (ids, numbers, booleans, dates, colours, minute offsets).
- Persisted but not state: theme (`LS whatchadoin_theme`), voice mute, Gist token/id/filename, conflict backup, base revision.

### 2.4 Schema drift to know about
| Type says | Real data / code does |
|---|---|
| `QuickTask.text`, `Habit.routineGoalId`, `Habit.linkedGoals`, `Goal.notes` | files use `name`, `routineGoalIds[]`, `desc` (`sanitizeEntity` renames `text/task/title` to `name` and **deletes** the originals) |
| `DayMapping` numeric 0-6, and `createDefaultState()` writes numeric keys | every consumer reads weekday names, so a fresh default mapping never matches (falls back to the first template) |
| milestones global only | also copied into each routine |
| `contentDispatch: any`, `timeLogs: any`, `aiConfig` loose | no validation |

---

## 3. Integration surfaces

### 3.1 Storage layer and host bridge (`services/storageManager.ts` 862)
- Single in-memory state + `localStorage['whatchadoin_state']` mirror + listeners (`subscribe`) + `whatchadoin_state_updated` DOM event.
- **File bridge**: `window.__WHATCHADOIN_HOST__ {read, write, onChange?}` (plugin) else, on `localhost/127.0.0.1/*.local`, `fetch('/api/state')` (Vite middleware). Writes debounced 200 ms; **revision-guarded**: before writing it re-reads the file and, if the revision or `lineage` moved, adopts the file and stashes the local copy in `LS whatchadoin_conflict_backup(_prev)`. Live refresh: every 3 s, on focus, on visibility, on host `onChange`.
- **Legacy key bridge**: `installLegacyKeyBridge()` monkey-patches `localStorage.getItem/setItem/removeItem` so old code that reads `whatchadoin_routines`, `whatchadoin_quick_tasks`, `whatchadoin_counters`, `whatchadoin_coins_*`, etc. is redirected into the state object (~16 keys). `migrateLegacyStorage()` packs those keys into the state on first run and deletes them. Many call sites still use the old keys (counter store, quotes, tasks: 90+ `localStorage.getItem('whatchadoin_*')` calls).
- Plugin side (`obsidian-plugin/main.ts`): view with iframe `srcdoc`, shim injects the host and relays `read/write` by `postMessage('*')` to `vault.adapter` (temp file + rename, direct write fallback); change detection by `vault.on('modify'|'create')` + 5 s poll against `lastSeen`; banner if a conflict copy (`routine 2.json`, `*conflict*`) appears. **Hard-coded** `STATE_PATH = 'data/whatchadoin/routine.json'` and install dir `/Users/<user>/codespace/hazel/.obsidian/plugins/whatchadoin` in `build.mjs`. No settings tab, no vault-note access (`listNotes/openNote/createNote` do not exist), `isDesktopOnly:false`, app built to one 1.55 MB HTML. Not tested in real Obsidian (per roadmap).

### 3.2 Dev bridge routes (`vite.config.ts`; dev server only, absent from a production build)
| Route | Method | Purpose | Guard |
|---|---|---|---|
| `/api/state` | GET/POST | read / atomically write the state file (`WHATCHADOIN_STATE_PATH` or `data/routine.json`); POST needs `revision:number` and `routines[]` | same-origin + JSON content-type |
| `/api/sync-config` | GET/POST | GET returns only `{configured,gistId,gistFilename}`; POST **writes the Gist token to `.sync_config.json`** (gitignored) | same-origin |
| `/api/health` | GET | file path and existence | same-origin |
| `/api/launch-chrome` | GET | `open -n -a "Google Chrome" --profile-directory=...` | same-origin, regex on profile, http(s) URL only |
`allowedHosts`: this Mac's LocalHostName (`<name>.local`, phone testing on the same Wi-Fi) plus any hosts in `WHATCHADOIN_ALLOWED_HOSTS` (comma separated); never `true`, since the dev server serves the real data file.

### 3.3 In-app AI and voice
| Piece | Size | Depends on | Depended on by |
|---|---|---|---|
| `hooks/useWebMCPIntegration.ts` | 3147 lines, 60 `useWebMCP({...})` tool registrations + its own copies of `parseTimeStringToMinutes`, `formatMinutesToTime`, `normalizeDayName`, `formatDate` | `use-webmcp-tool`, `toolDefinitions`, `counterStore`, `dispatchStore`, `utils` | `App.tsx` (statically imported: lands in the **main chunk**); `executeTool` also serves the `/ai` BroadcastChannel |
| `features/ai/toolDefinitions.ts` | 941 lines, 60 OpenAI-style function schemas + `STRICT_PROMPT` | none | **the MCP server imports it** (`mcp-server/index.ts`), plus the hook, `AIAgentApp`, `WebMCPVoiceMic` |
| `components/WebMCPVoiceMic.tsx` | 724 | Web Speech API (`SpeechRecognition`, `speechSynthesis`), `aiProviders` | `Header` (static) |
| `components/AIAgentApp.tsx` + `AIConfigEditor.tsx` | 327 + 249 | `aiProviders`, BroadcastChannel `whatchadoin_ai_channel` | lazy; reachable by URL `/ai` |
| `utils/aiProviders.ts` | 58 | `fetch` to OpenAI / Groq / Gemini(OpenAI-compat) / custom endpoint with the user's key | the two above |
| `utils/webmcpPolyfill.ts` | 239 | creates `navigator.modelContext` + a hidden DOM registry | `main.tsx` (first import) |
Behaviour facts: the whole app state (`appState`, including goals, money-related fields and counters) is serialised into the system prompt sent to the third-party model; the API key sits in `S.settings.aiConfig`, i.e. in the synced/git-tracked state file and in the Gist. App-side default profile reads `import.meta.env.VITE_GEMINI_API_KEY` (a `.env.local` with that variable name exists; no key literal was found in `dist` or the plugin HTML, so no current leak, but a build with a value would inline it). Total directly AI-specific code: ~4,700 lines; in the old `dist`, the AI chat chunk is 7 KB and the config editor 6 KB, but the hook, tool schemas, mic and polyfill ship in `index-*.js` (249 KB; est. 60-90 KB of it is AI-related).

### 3.4 MCP server (`mcp-server/`)
Transport: stdio JSON-RPC (`initialize`, `ping`, `tools/list`, `tools/call`), no SDK. Tool list = `AI_TOOL_DEFINITIONS` (60, imported from `src/`) + `get_daily_summary` (61). State: `store.ts` reloads on file mtime change, writes atomically (tmp + rename), bumps `revision`, sets `lineage`, refuses to overwrite an unreadable file (copies it to `.corrupt-<ts>`). It **does not compare revisions with the file before writing** (relies on mtime reload just before each call). Own Gist sync (`sync.ts`, 2-minute batch, startup pull) enabled when `.sync_config.json` or `WHATCHADOIN_GIST_*` exist: a third writer next to the app and the plugin.

| Purpose | Tools | Mutates? |
|---|---|---|
| Read / briefing (13) | `read_state`, `read_schedule`, `read_quick_tasks`, `read_plans`, `read_quotes`, `read_coins`, `read_counters`, `read_milestones`, `read_timelogs`, `read_habit_bundles`, `read_dispatch`, `read_lagging`, `get_daily_summary` | no |
| Routines and templates (11) | `create_routine`, `switch_routine`, `edit_routine`, `delete_routine`, `create_template`, `edit_template`, `delete_template`, `map_template_to_day`, `schedule_myday_block`, `move_block`, `delete_myday_block` | yes |
| Habits and logs (8) | `add_habit`, `edit_habit`, `delete_habit`, `toggle_habit_log`, `toggle_habit_bundle`, `add_timelog`, `edit_timelog`, `delete_timelog`, `start_timer`, `stop_timer`, `log_partial_progress`, `auto_fill_habit` | yes |
| Goals (6) | `add_life_goal`, `add_routine_goal`, `add_money_goal`, `edit_goal`, `delete_goal`, `toggle_goal` | yes |
| Tasks (5) | `add_quick_task`, `toggle_quick_task`, `delete_quick_task`, `clear_completed_tasks` (+ read above) | yes |
| Counters and milestones (7) | `update_counter`, `reset_counter`, `add_counter`, `delete_counter`, `set_milestone`, `delete_milestone` | yes |
| Plans, quotes, coins, dispatch, misc (12) | `create_plan`, `edit_plan`, `delete_plan`, `add_quote`, `delete_quote`, `add_coins_entry`, `delete_coins_entry`, `set_coins_target`, `toggle_dispatch_slot`, `add_dispatch_slot`, `set_currency`, `navigate_app` | yes (`navigate_app` is a no-op that only echoes) |

**Duplicated UI logic.** Every mutating tool exists twice: `useWebMCPIntegration.ts` (60 handlers on React state) and `handlers.ts` (60 handlers on the file store), plus `store.ts` copies of time/day helpers. They have already diverged (see section 7). The MCP imports `parseDuration` from `src/utils.ts`.

**Gaps.** No tools for: habit experiences, bundle create/edit, life plans and folders, counter target history, dispatch personas/platforms, settings other than currency, import/export, vault notes.

### 3.5 Gist sync (`src/sync.ts` 1030; `mcp-server/sync.ts` 206)
Pull on load, merge with `granularUnionMerge`, push after a 2-minute batch (`SYNC_TIMINGS.BATCH_INTERVAL_MS`), flush on `visibilitychange/pagehide` with `keepalive`, idempotency by comparing a canonical JSON string, error classification (`auth/scope/notFound/network/parse/unknown`), `forcePush`. Pushes the **entire** state, including `settings.aiConfig` (API keys) and all money data. Credentials in `LS`. Runs in addition to the file bridge, so a user can have file + Gist + MCP-Gist writers at once.

### 3.6 Import / export (backup formats)
| Direction | Format | Code |
|---|---|---|
| Export | canonical `WhatchadoinState` JSON (`whatchadoin_os_full_backup_<ts>.json`) | `App.tsx::exportAllData` |
| Export | Coins ledger CSV | `CoinsPane.tsx::exportCSV` |
| Import / Gist pull | **(1) canonical** (has `plans.byRoutine`) | `utils/loadState.ts::loadState` (current, flat and `whatchadoin_*` shapes) |
| | **(2) legacy dictionary**: object whose keys are `whatchadoin_*`, values JSON strings | case 2 |
| | **(3) legacy flat**: `allPlans, allFolders, lifeGoals, moneyGoals, quickTasks, coinsEntries, coinsTargets, currency, aiConfig...` | case 3 |
| First run | legacy individual localStorage keys | `storageManager.migrateLegacyStorage()` |
| Nothing else | no Markdown, no CSV, no ICS, no Obsidian, no Todoist/Notion | n/a |

---

## 4. Per-feature scenario fit

Legend: **N** needed, **-** not needed, **D** different implementation needed. Recommendation: keep / remove / host / simplify.

| Feature | S1 | S2 | S3 | S4 | Recommendation and reason |
|---|---|---|---|---|---|
| Goals life/routine/money, linking via habits | N | N | N | N | **keep**; core domain. Simplify: three lists with three card variants share one component already. |
| Tasks (quick list) | N | N | D | D | **keep**; in S3/S4 consider host tasks (markdown `- [ ]`), but the pane is tiny (241 lines). |
| My Day weekly templates + timeline | N | N | N | N | **keep**; it is the differentiator (not a notes feature). |
| Calendar grid + milestones | N | N | N | N | **keep**; **simplify** the dual `S.milestones` / `R.milestones`, and the unused sub-tab types. |
| Habits: bank, logs, progress, bundles, pie view | N | N | N | N | **keep core**; `HabitWeeklyPieView` (1754 lines + recharts) is a candidate to **simplify**; experiences/media notes keep only if used. |
| Timelog | N | N | N | N | **keep**; MCP covers it. |
| Counters | N | N | N | N | **keep**; fix history loss (only today kept) before promoting it. |
| Coins ledger + charts | N | N | N | N | **keep but isolate**: recharts (408 KB) is only here and in the pie view; make it optional/lazy-only; CSV export stays. |
| Plans (built-in notes) | N | N | - | - | **make host-provided**: S3/S4 use vault notes; S1/S2 keep a minimal editor. Notes inside the state file are the main reason JSON grows. |
| Dispatch | N (author) | N | N | N | **remove from core / move to a module**: author-specific defaults, macOS Chrome launcher that only exists in the dev server, not in mobile tabs. |
| Quotes widget | N | N | N | N | **keep**, tiny; or **remove** if not loved (242 lines + footer clutter). |
| Public/Private mode | N | N | N | N | **keep**, but it is a view filter, not security (data stays in file/Gist). Name it so. |
| Reorder lists toggle, drag reorder, FAB | N | N | N | N | **keep**; two reorder mechanisms (arrows + HTML5 DnD with polyfill) could be one. |
| Themes (system/light/dark) | N | N | D | D | **host**: in the plugin follow Obsidian theme/CSS variables instead of a second switch; state is per-device `LS` today. |
| Routine selector (multi-routine) | N | N | N | N | **keep**; check whether anyone uses more than one (routine-scoped plans, goals, logs multiply the model). |
| Settings: Gist sync | N | N | - | - | **remove for S3/S4** (Obsidian sync/git carry the file); keep for S1 only until Supabase replaces it. |
| Settings: AI profiles/keys | - | - | - | - | **remove** (with in-app AI); key currently ends up in the state file and Gist. |
| Settings: currency, export/import | N | N | N | N | **keep**; make import idempotent (section 6). |
| In-app voice mic | N? | - | D | - | **remove** (roadmap Q1); WebMCP does not exist inside Obsidian iOS iframes. |
| In-app chat (`/ai`), dock, BroadcastChannel tool bridge | - | - | - | - | **remove**: unreachable from the UI. |
| WebMCP hook + polyfill + `use-webmcp-tool` | - | - | - | - | **remove**; first extract `toolDefinitions.ts` (the MCP needs it). |
| MCP server | - | N | - | N | **keep**; make it the single tool surface, add a revision check on save, fix drift. |
| Gist sync in MCP | - | - | - | - | **remove** (third writer; file/git is the sync). |
| Dev bridge (`/api/state`, sync-config, launch-chrome) | N | N | - | - | **keep state route** for S1/S2 local; drop `sync-config` and `launch-chrome` with Gist/Dispatch. |
| Host bridge (`__WHATCHADOIN_HOST__`) | - | - | N | N | **keep**; extend with `listNotes/openNote/createNote` per roadmap. |
| Legacy localStorage bridge + migrations | - | - | - | - | **remove** once call sites use `storageManager`; 3 legacy import shapes -> 1 documented converter. |
| PWA manifest | N | - | - | - | keep; add service worker only if S1 goes public. |

---

## 5. Redundancy and dead weight

### 5.1 Duplicated logic
| What | Copies |
|---|---|
| Tool implementations | `useWebMCPIntegration.ts` (60) vs `mcp-server/handlers.ts` (60); schemas shared |
| State normaliser | `utils/loadState.ts::loadState` (one loader, 3 shapes; app/Gist/MCP wrap it) |
| State types | `src/types/*` vs `mcp-server/types.ts` (272 lines, hand-copied "byte-for-byte") |
| Helpers `parseTimeStringToMinutes`, `formatMinutesToTime`, `normalizeDayName`, `formatDate`, `getTodayDateStr`, `addDays`, `formatDisplayDate` | hook, `mcp-server/store.ts`, `counterStore.ts`, `dispatchStore.ts` (the last two duplicate each other), `utils.ts` |
| Gist client | `src/sync.ts` and `mcp-server/sync.ts` |
| Merge/union rules | `granularUnionMerge` only in the app; MCP has none |
| Milestones | global + per routine, written together |
| Goal link storage | legacy singular `routineGoalId/lifeGoalId/moneyGoalId` and plural arrays both read (`utils.ts::getGoalColor`, MoneyPane, RoutineGoalPane) |
| Sanitising | `sanitizeAllStorage` (reads legacy keys), `sanitizeRoutine`, `sanitizeEntity(ies)` |
| Reorder | `OrderControls` arrows and `useDragReorder` + `mobile-drag-drop` |
| CSS | `index.css` 1709 + `shell.css` 1741 + `tokens.css`; many inline `style={{}}` blocks (Settings, Coins) |

### 5.2 Overlapping features
Calendar pane vs Habits pane sub-tabs (one view split over two components); Timelog vs habit progress (both write `timeLogs`); Plans vs milestones (both free markdown, milestones are per-date notes); wallet goal (header, `WalletModal`, Money pane toggle, Coins "wallet" tab) shows the same sum four ways; counters vs habit progress (both count things; MCP `log_partial_progress` updates both); Dispatch checklist vs Tasks.

### 5.3 Dependencies and what they serve
| Package | Used by | Weight (old `dist`) |
|---|---|---|
| `react`, `react-dom` | everything | in `vendor` 233 KB |
| `recharts` | `CoinsPane`, `HabitWeeklyPieView` | **408 KB chunk, the biggest** |
| `react-markdown` + `remark-gfm` | `PlansPane`, `MilestonesView` | `markdown-editor` chunk 116 KB (name is stale) |
| `lucide-react` | icons, ~every file | 30 KB chunk |
| `mobile-drag-drop` | `main.tsx` touch DnD polyfill | small, loaded eagerly |
| `textarea-caret` | `@`-mention popups (Plans, Habits) | tiny |
| `use-webmcp-tool` | only `useWebMCPIntegration` | removable with it |
| dev: `vite`, `@vitejs/plugin-react`, `typescript` 7.0.2, `oxlint`, `tsx`, `@types/*` | build/test | n/a |
| plugin: `esbuild`, `obsidian`, `vite-plugin-singlefile`, `typescript` 5 | `obsidian-plugin/` | n/a |
Largest chunks in the existing build: recharts 408, main `index` 249 (includes the AI hook and schemas), vendor 233, HabitsPane 154, markdown 116, CoinsPane 86, CSS 58, PlansPane 40, Counters 38, Dispatch 33 KB. Plugin HTML: 1.55 MB.

### 5.4 Leftovers
See 1.16. Also: `docs/` older plans; `scripts/verify-sync-and-schema.ts` asserts the real `data/routine.json` exists (a test that reads personal data); `.env.local`, `.vercel`, `.cursorrules`, `.windsurfrules`; `README` in `mcp-server` says "60 tools" and "61" in different lines.

---

## 6. Onboarding view (facts only): an existing Obsidian user's data

### 6.1 Mapping candidates
| Obsidian source | Natural target | Fit and limits |
|---|---|---|
| Notes with frontmatter | `plans.*` (`name`=title, `content`=body, `folderId` from folder path, `createdAt`) | works for content; frontmatter has no field (would sit inside `content`); `sanitizeEntity` deletes a `title` field and keeps `name`; wikilinks render as plain bold |
| `- [ ] task` in any note | `tasks.quick` `{name, completed}` | no due/priority/tags/source-path field; completion is by id so toggling in the app does **not** write back to the note |
| Tasks plugin (`📅 due`, `⏳`, `🛫`, `🔁`, `✅ date`, `⏫`) | `tasks.quick` (+`completedAt`), due date could become `milestones[date]` text | recurrence has no home except habits; priority has no home |
| Daily notes `YYYY-MM-DD.md` | `milestones[date]` (markdown per date, fits best), `R.habitExperiences[date][habitId].note`, `R.timeLogs[date]` | `**@tag** - **[x] name**\ndesc` is the display format; plain prose in a milestone block displays as a name-less block |
| Habit trackers (checkbox per day, `habit:: true`, Habit Tracker plugin) | `R.habits[]` + `R.dailyLogs[date][habitId]=true` | boolean per day fits; numeric values -> `R.habitProgress[date][habitId]`; counters cannot hold history (today only) |
| Dataview inline fields (`mood:: 7`, `run:: 5`) | `habitProgress` (number + unit) or `timeLogs` | no generic metrics collection |
| Goal / project notes | `goals.life` (`name`, `desc`=note text, `completed`, `createdAt`), routine goals for time-boxed ones | no link back to the note path; `cost` is optional; linking to habits is on the habit side |
| Money notes / ledgers | `coins.entries` (year, month, amount, source) | monthly granularity only; budget/expense categories have no model (earnings only) |
| Folders / tags | `folders[]` (`parentId`), none for tags | tags are not modelled anywhere |

### 6.2 Importers that exist
| Importer | Idempotent? | Id strategy | Dedupe | Notes |
|---|---|---|---|---|
| JSON backup import (`App.tsx::importRoutine` -> `normalizeRemotePayload` -> `granularUnionMerge`) | **Yes for identical ids** (re-import of the same file adds nothing) | keeps ids from the file | union **by id only**; same id: local wins for scalars | different ids for the same real thing = duplicates; no content hash |
| Gist pull (`importLocalData`) | same merge | same | same | no tombstones: items deleted locally return on the next pull/import |
| First-run localStorage migration | one-shot, deletes sources | existing | none | |
| MCP `create_*`/`add_*` tools | **No**: new `<prefix>-<Date.now()>` id each call | | none (by-name match only on edit/delete) | an agent-driven import would duplicate on every run |

Merge caveats found in code: `timeLogs` and `habitProgress` merge at **day level** (a local day replaces the remote day, despite the comment "union by id"); `lifeFolders` from the remote side are dropped; `contentDispatch` is `local || remote`; the merge result drops `lineage` (re-created on the next write); milestone text per date is replaced, not appended.

### 6.3 What an idempotent import would need (facts about the current model)
- Every collection item already tolerates extra fields at runtime (arrays are stored as given; only `sanitizeEntity` strips `text/task/title`), so a `source` / `externalId` / `hash` field could ride along without schema breakage; most TS interfaces also allow `[key: string]: unknown`.
- Stable ids: today ids are random (uuid) or time-based; there is no derivation from a path or content. A deterministic id (hash of vault path + block id or line) is not used anywhere yet.
- A mapping file does not exist; the closest is the `lineage`/`revision` pair, which identifies the whole file, not items.
- No deletion tracking, so "item removed in Obsidian" cannot be mirrored.
- The host interface exposes only `read/write/onChange` of one JSON string; reading vault notes needs new host calls.

---

## 7. Surprises and risks

1. **`toggle_habit_bundle` is a silent no-op.** `handlers.ts` reads `bundle.habitIds`, but bundles store `items[].habitId` (both type files and UI). It reports success with 0 habits updated.
2. **`add_habit` drops the goal links the schema advertises.** The shared schema offers `linkedRoutineGoalId/linkedLifeGoalId/linkedMoneyGoalId`; the MCP handler reads `routineGoalId`, `lifeGoalIds`, `moneyGoalIds`, so an agent following the schema creates unlinked habits. `add_routine_goal` stores `linkedLifeGoalId`, the app stores `lifeGoalId`. MCP ids (`h-<ts>`) differ from app ids (uuid).
3. **The MCP depends on the code the roadmap wants to delete.** `mcp-server/index.ts` imports `src/features/ai/toolDefinitions.ts` (and `parseDuration` from `src/utils.ts`). Removing the in-app AI must first move the schemas to a shared module.
4. **Secrets and personal data in the synced file.** `settings.aiConfig.profiles[].apiKey` lives in the state file (git-tracked in the hazel repo, pushed to the Gist, and sent with every model call); the AI prompt includes the whole app state. Author-specific dispatch personas are compiled into `dispatchStore.ts`, the vite `allowedHosts`, and the plugin build path. A `.env.local` defines `VITE_GEMINI_API_KEY`, which a build would inline.
5. **Weekday mapping type mismatch.** `DayMapping` is typed numeric and `createDefaultState()` writes numeric keys, but all code and the real data use weekday names.
6. **AI chat window is unreachable from the UI** (only `/ai` by URL), while its code and the BroadcastChannel tool bridge ship in the main bundle path.
7. **Three possible writers of the state** (app/plugin via host, MCP file store, MCP Gist sync) plus the app's own Gist client; the MCP save has no revision check.
8. **Sync merge never deletes** (resurrection), merges `timeLogs` per day, and drops remote `lifeFolders`.
9. **Counters lose history**: only today's events and aggregate totals survive rollover, which limits both charts and any import of past counts.
10. **Legacy localStorage monkey-patch** changes `localStorage` globally inside the host page; in the plugin the app runs in a `srcdoc` iframe, so theme and Gist credentials are per-iframe-origin and may not persist.
11. **Public mode is cosmetic**: it filters the view by `isPublic` (D78); the data (and money ledger) is still in the file, Gist and AI prompt.
12. **Tests**: `test:sync` reads the real data file; `verify:layout` needs a live server; no unit tests for the MCP handlers, which is where the drift above hides.
