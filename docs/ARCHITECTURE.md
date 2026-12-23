# Routine OS Architecture

> **Status 2026-11-29 (final review):** historical. Since the file-first redesign the single source of truth is the planner state file (`data/routine.json`, guarded by `revision` + `lineage`; see `PLAN_file-first-planner.md` and `src/services/storageManager.ts`). `localStorage` is only an offline cache and conflict-backup store; Gist sync is a legacy second path (keep/remove is an open decision). Statements below about localStorage as the database, `sync.js`, or Gist as the only sync are out of date.

> **Quotes and the journal (2026-12-23):** quotes live in the planner file with collections (`quotes`, `quoteCollections`) and show only at the top of the Daily Gist, with a Quotes sheet to manage them (D134, `src/utils/quotes.ts`, `src/components/quotes/`); the old footer quote widget is gone. The Daily Gist journal goes, per user, to one note per month (default), one note per day, or Obsidian's daily notes (under `## whatchadoin`), per the "Journal goes to" setting, and is read from every place (D135, D145, `docs/JOURNAL.md`). whatchadoin's own vault folders default to `whatchadoin/ai`, `whatchadoin/memo`, `whatchadoin/journal`, each set per user (D146, `src/utils/vaultFolders.ts`).

Routine OS is built on a unified, lifted-state React architecture. The goal of this architecture is to ensure deep interconnectedness between the three primary spaces (Routine Pane, Timeline, and Routine Pane) while maintaining high performance and precise drag-and-drop physics.

## State Management

State is centrally managed in `App.jsx` and distributed down to the panes via props.

### Core State Trees

- **`routineGoals`**: Array of broad objective objects for the defined period.
- **`habits`**: Object mapping `{ daily: [], weekly: [] }` containing recurring atomic habits or tasks.
- **`templates`**: The most complex data structure. An array of day-template objects. Each template has an `id`, `name`, and `blocks` array. `blocks` contain all scheduled timeline events.
- **`activeTemplateId`**: Pointer to the currently viewed template in the Timeline.
- **`dayMapping`**: Dictates which template is assigned to which day of the week.
- **Per-day habit records** (each routine, keyed `date -> habitId`; written only by THE tick rule `setHabitsDone` in `utils/dailyGist.ts`, which `tickHabits`, every tick button, the MCP and whatchadoin_ai go through):
  - `dailyLogs` = done (`true`/`false`); a habit planned in several blocks also has `instance_<blockId>` keys.
  - `doneAt` = the ISO time it was ticked (D150, from 2026-12-24): every tick stamps it (list, Gist, island, bundle, last step, ■, auto-tick, +5m/+15m, journal, MCP, AI), an untick removes it, a repeated tick keeps the first time, a backfill for another day stores when it was marked, an Undo puts the original time back (`toggle_habit_log` `at`). Block keys get their own time. About 40 bytes a tick. Sync keeps the earlier time per day and habit, only for what is still ticked; `loadState` drops bad values and keeps unknown keys. Read tools report it as `{time: "HH:MM" (24 h local), iso, markedOn?}` (`markedOn` when marked on another day); `read_state` only for today; Public Mode keeps public habits' records only.
  - `lateDone` = when a missed day was marked done late (its slot had passed); `habitProgress` = the day's step minutes; `descChecks` = the description steps ticked.
  - Time ranges (▶/■, Log time) live in the shared `state.timeLogs`, not here.

### Persistence

The entire state tree is cached into the browser's `localStorage` via isolated `useEffect` hooks in `App.jsx`. Every mutation automatically syncs to disk to ensure robust persistence across sessions and hard reloads.

## The Timeline Engine

The timeline is a custom-built 24-hour vertical grid.

### Coordinate Mathematics

- The grid is fundamentally mathematically scaled: `1 minute = 1 pixel`. 
- 1 Hour = `60px`. 24 Hours = `1440px` total height.
- The `handleDrop` calculation translates `clientX/Y` pixel coordinates relative to the grid bounding box into a minute offset from `12:00 AM`.

### Drag & Drop Physics

When a habit is dragged into the timeline:
1. `onDragStart` intercepts the event, attaching the source (`routine` or `timeline`) and the item `id`.
2. A ghost preview follows the cursor, snapping in 15-minute (`15px`) intervals.
3. On `drop`, the engine parses the `id`, looks up the source block, calculates the exact mathematical Y offset, and constructs a new block inside `templates`.

### Overlap Packing Algorithm (GCal Style)

To handle concurrent events cleanly:
1. The engine sorts blocks chronologically by start time.
2. It assigns blocks to "columns" recursively by checking if the block overlaps with the last item in the current column.
3. If an overlap occurs, it shifts the block into a new column.
4. Finally, it calculates width percentages (`width = 100% / columns.length`) to neatly pack overlapping elements without obscuring them.

## Bidirectional Reactivity & Cascade Updates

### The "Addressed" Badge Check
The UI uses string-matching checks to figure out if a goal in the side panes has been scheduled in the timeline.
If `block.task` exactly matches `goal.task`, the item-card in the side pane lights up with a green checkmark badge.

### Cascade Deletion
When a user deletes an overarching goal from the side pane (e.g., deleting "Workout" from Daily Routine), a `cascadeDelete` function scans the entire `templates` tree and purges every scheduled block that matches that task name, keeping the system deeply synchronized.

## Styling & Animations

- **Animations**: The app utilizes `anime.js` for staggered, physics-based entry animations. Layouts and blocks elegantly float into place on mount.
- **Progressive Disclosure**: Adding goals is hidden behind interactive expanding toggles to reduce cognitive load and preserve negative space.

## whatchadoin_ai (the in-app AI: chat + Talk), 2026-12-22 batch (D123, D124)

I want one AI inside the planner, the same on the web app and in the Obsidian plugin, on the user's own key.

```
WhatchadoinAI.tsx (docked right/bottom; phone = full sheet)          TalkView.tsx (Talk, over the chat)
   │ runTurn (features/ai/agentLoop): ≤10 tool rounds, then words      │ Gemini Live (WebSocket) / OpenAI Realtime (WebRTC)
   │ systemPrompt + plannerSummary, rebuilt at EVERY model call        │ same prompt (+ spoken rules), countBatcher, yesGate
   └──────────────┬────────────────────────────────────────────────────┘
                  ▼
   createToolRunner (features/ai/aiToolRunner): one runner for both
     planner tools ──▶ useAppTools.executeTool (this tab only; no BroadcastChannel) ──▶ src/tools/* (same code as the MCP)
     memo + note tools ──▶ services/agentVault: plugin bridge (rules enforced in obsidian-plugin/agentVault.ts) | JSON memos (web)
     Public Mode: reads on utils/publicState; a write must find its item in the public view first
     every planner write: Undo in the toast (features/ai/stateUndo: leaf-level, never overwrites a later edit)
```

- **Settings** (`services/agentSettings.ts`): name, Safe/Direct, private-memo switch, custom instructions; plugin: data.json via bridge `agentGet/agentSet` (+ instruction files, read-only folders), web: localStorage. Keys stay in `aiConfigStore` (never routine.json).
- **Instruction files** (D18/R1): plugin op `vaultInstructions`: auto AGENTS.md, else CLAUDE.md at the vault root, or the listed files; 5 files × 20,000 characters, cut with a note.
- **Safe / Direct** (D19-D21, D43): `obsidian-plugin/agentVault.ts` NoteWriteEngine. Safe: writes only inside the AI folder; elsewhere → proposal file `<aiFolder>/Proposals/…`. Direct: change record `<aiFolder>/changes/<id>.json` + line in `<aiFolder>/Change log.md`, Undo refused when the note changed since. Read-only folders refused in both. Web: the same on JSON memos (snapshots on the device).
- **Private memos** (D46): every vault read op filters private memos when the plugin setting is off (the app may only add hiding, e.g. in Public Mode); embeds become "[private memo]".
- **Goal rescan** (D23-D32): `features/ai/goalRescan.ts`; state `settings.goalRescan`.
- **Talk**: `docs/TALK_MODE.md` (provider facts with links and dates).

### WebMCP: web only (D14, D124)
The browser tool registry (`features/ai/SharedToolRegistry.tsx`, descriptions and schemas from the one contract, D76b) loads as a lazy chunk only when the browser really has `navigator.modelContext` and the app is not inside Obsidian (`features/ai/webmcpSupport.ts`). The old polyfill (a fake `navigator.modelContext` plus ~70 hidden forms that no outside agent could see) is deleted.

Chrome status, checked 2026-12-22 on Chrome Platform Status (https://chromestatus.com/feature/5117755740913664, read through its JSON API https://chromestatus.com/api/v0/features/5117755740913664): status "Proposed"; origin trial M149-M156 (blink-dev "Intent to Experiment: WebMCP", LGTM 2026-05-18, https://groups.google.com/a/chromium.org/g/blink-dev/c/gmYffo5WOE8, which estimated shipping at M157); the trial was extended twice for desktop, to M162 (2026-09-28) and to M166 (2026-12-11, "for the old API" while a new API shape ships before 166); no shipping milestone is set. So WebMCP stays behind feature detection and its API may change.
