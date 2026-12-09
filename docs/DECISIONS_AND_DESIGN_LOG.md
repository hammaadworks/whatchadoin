# whatchadoin decisions (current truth)

**Read me first (agents):** grouped by topic; `Dnn` = decision id (cite it in code comments); "→ Dnn" = replaced by; quotes = Hammaad's words (the why). Full day-by-day wording: `git log -p docs/DECISIONS_AND_DESIGN_LOG.md`, `~/backups/whatchadoin/2026-12-08_DECISIONS_AND_DESIGN_LOG_before-condense_*`. IDs D62, D63, D76 were used twice; second uses = **D62b, D63b, D76b**. Code comments citing "section 33" = Daily Gist build (§7), "section 38" = journal box (§5), "section 39" = journal time + "What got in the way" (§5).

## 0. Quick map (rule → code; paths under `src/` unless they start with another top folder, e.g. `src/tools/timelog.ts` = `tools/timelog.ts`, `src/utils/dailyGist.ts`, `src/utils/journal.ts`)
| Concern | Code (one home) | IDs |
|---|---|---|
| State file, load/save shape | `utils/loadState.ts`, `services/storageManager.ts`, `utils/templateBlocks.ts` (`fillRoutine`, `storedState`), `mcp-server/store.ts` | D1, D70, D79, D81 |
| Tool schemas (MCP + assistant + WebMCP) | `src/features/ai/toolDefinitions.ts`; logic `src/tools/*`; MCP `src/tools/index.ts`; app `services/sharedTools.applyTool` / `runTool` | D76b |
| Is habit planned on a template/day | `utils/dailyGist.ts` `habitOnTemplate`, `habitDays`, `dueOn`, `carriesOver`, `templateFor` | D55, D74 |
| Bundles / other-templates fold | `utils/dailyGist.ts` `bundleOnTemplate`, `placementLabel`; `components/habits/BundlesSection.tsx` `BundleCard` | D88, D90, D92 |
| Tick writes | `utils/dailyGist.ts` `setHabitsDone`, `setHabitDone`, `toggleGistHabit`, `dropDayKey`; tools `toggle_habit_log`, `toggle_habit_bundle` | D69, D71 |
| What a tick says (toast, Log, ✎, Undo) | `services/habitTick.ts` `announceTick`; `components/Toast.tsx`; `utils/toast.ts` (`action`, `input`) | D95, D101 |
| Minutes, auto-tick, streak | `tools/timelog.ts` `isTracked`, `minutesOn`, `tickIfComplete`, `shouldAskHowLong`, `suggestLog`, `streakOf`, `plannedVsActual`; `tools/progress.ts` `log_partial_progress`, `read_lagging` | D96-D103 |
| Time ranges | `utils/timeLog.ts` `rangeEndingAt`, `rangeAt`, `guessRange`, `parseQuickTime`, `minutesOf`, `summarizeTime` | D80, D102 |
| Now / Missed / Next | `utils/nowIsland.ts` `pickIslandItem`, `PICK_LABEL`, `MISSED_WINDOW_MIN` (60) | D86, D93 |
| Daily Gist | `utils/dailyGist.ts` (pure), `components/DailyGist.tsx` | D48, D49 |
| Journal | `utils/journal.ts`, `services/journalStore.ts`, `src/tools/journal.ts` | D62b, D64, D65, D82 |
| Memo scopes | `src/services/memoScope.ts`, `src/services/vaultMemos.ts` ↔ `obsidian-plugin/main.ts` | D37-D42 |
| Coins | `src/utils/coinsModel.ts`, `components/coins/CoinsMonths.tsx` | D76, D77 |
| Life Areas | `utils/lifeAreas`, `src/tools/lifeAreas.ts` | D83 |
| Routines (archive) | `src/tools/routines.ts` | D84 |
| Public Mode, new-item default | `utils/publicItems` (`STARTS_PUBLIC`, `startsPublicIn`, `milestoneIdentity`), `<PublicSwitch>` | D78, D108 |
| Life / routine counters | `utils/counterScope.ts` (`counterActiveOn`, `rolloverScoped`, `counterShowsOn`), `utils/counterModel.ts` (`isActive`), `components/CountersPane.tsx`, `components/TemplatePicker.tsx` | D107 |
| Lookup by name/id | `src/utils/lookup.ts` (`mentionTag`) | D71 |
| Local dates | `utils/localDate.ts` (never UTC) | D71 |

**Glossary:** *routine* = the whole plan (dated, has templates). *template* = one day's block plan, mapped to weekdays via `dayMapping`. *block* = a habit (or bundle) placed at a time. *bundle* = habits done together. *extra* = a tick on a habit not planned that day (never lowers the score). *Track time* = habit flag `trackTime` (D96). *bank* = a day's minutes for a habit (D97). *Gist* = Daily Gist screen; *Cloud Sync (Gist)* = GitHub Gist sync (different thing). *island* = Now island. *Safe/Direct* = assistant write modes (D19, R2). *Baby Hazel* = his assistant instance (D18).

## 1. Principles
- Planner first: "this app will act as our planner"; for him first, then others; "think from users' perspective always".
- No stale code: "I do not need any stale code or useless functions in the app." Simplest working thing, so he can "focus on real stuff".
- Local-first now ("for now, can we make a local file"); Supabase + remote MCP later.
- Data care: his real file never mutated by tests; backups before risky steps (`~/backups/whatchadoin/`, `~/backups/INDEX.md`). Git is his (no commit/push/branch switch without his yes; local branches free).
- Reach: "an Obsidian plugin gives us more reach to the already Obsidian users".
- Design: empathetic, intuitive, WCAG 2.2 AA, iPhone + Mac; "no overflowing, blocked, hidden UI ... consistent all across the devices"; "never overwhelm"; "low friction ... We don't need punishments"; "Why do we have different behaviors for different places for the same functionality?"; keep users inside the product; stand on the shoulders of giants.
- One truth: "keep just one source of truth ... without leaking things into the brain, but accessible using AI or humans through the brains". Tools: "MCPs can do what the UI can, so we are in sync".

## 2. Data, storage, sync
- **D1** Source of truth = `hazel/data/whatchadoin/routine.json` (git, private `hammaadworks/hazel`); `whatchadoin/data` symlinks the FOLDER (atomic writes rename over the target). App, MCP, Hazel read/edit it.
- **D2** Money lives in the data, never in brain `state/`/`wiki/`; on close/delete Hazel asks if it deserves a brain note (`hazel/AGENTS.md` "Planner data and money").
- **D3** Seeded 2026-11-29 from his backup via the app normalizer (2 routines, 13 life goals, 8 money goals, 10 tasks, 220 coin entries, 16 counters).
- **D4** No always-on Mac: plugin uses Obsidian's vault API; iCloud syncs to iPhone (real desktop Obsidian tested since 0.1.0). **D5** Same vault; `data/` outside `wiki/` and `raw/`. **D6** Plugin config only in `.obsidian` (no `.obsidian.mobile`).
- **D9** File wins a collision (`revision` + `lineage`); the losing local edit goes to browser storage `whatchadoin_conflict_backup`. **D10** MCP never replaces an unparseable file with empty state: keeps last good state, refuses to save, copies the bad file aside.
- **D11** Dev bridge same-origin + JSON only; launch-chrome rejects flag URLs; Gist token never returned over HTTP (audit F4). Dev server serves the REAL file: test on a copy via `WHATCHADOIN_STATE_PATH`.
- **D44** Saved key stays `plans`/`lifePlans`; readers already accept `memos`; writer switches once every client runs the reader (an old MCP would lose goals). Brief `tasks/open/2026-12-02_memo-state-key-rename.md`.
- **D52** Goal `noteLink`: one vault note (vault-relative `.md`) holds its why/plan; app keeps status/amounts. Form "Linked note" (Obsidian picker, writes no memo frontmatter; path box on web), "Open" on card; `add_*_goal`/`edit_goal` take `noteLink` (`''` unlinks; `.md` only, no `..`). Rejected: one note per goal (sync conflicts, mobile write cost, money leaving the file).
- **D53** Changing plugin "Planner data file": copy → verify → remove old; existing target used, never overwritten; error reverts the setting. **D54** MCP `--vault` follows it (`.obsidian/plugins/whatchadoin/data.json` → `statePath`; unsafe paths ignored); MCP also takes `--state <file>`, `WHATCHADOIN_STATE_PATH`.
- **D67** Cloud Sync (Gist) stays ("people in the Android ecosystem might just have git sync ... iCloud is not available"); a failed first Save & Sync leaves the device "disconnected", not stuck. Risk: union merge revives deleted items (`tasks/open/2026-12-02_stale-overwrite-lost-trains.md`); Gist pull replaces coins rows.
- **D70** No stale overwrites (3rd incident 2026-12-07): MCP `store.save()` refuses if revision|updatedAt changed since read, reloads on any mtime change; plugin `writeState` refuses inside `vault.process` if the file differs from the app's last read; app guard compares `updatedAt` too and pulls at once after a refused write; MCP Gist pull backs up the replaced file.
- **D71** One write per action (`setHabitsDone`/`setHabitDone`: untick clears "done late" + the day's step progress; `dropDayKey`); one lookup `utils/lookup.ts` (id → exact name → contains) for MCP + assistant; local dates; checklist ticks saved by step text.
- **D79** One loader `utils/loadState.ts` (app storage, Gist pull/import, MCP); new fields added there once; unknown `settings.*` keys survive every reader and the Gist merge.
- **D81** Slim blocks `{id, habitId, startTime, duration}`; name/colour/Public come from the habit (bundle blocks from the bundle); `fillRoutine` on load + every update, `storedState` on every write; block field `routineGoalId` → `habitId`; empty habit defaults not written (295 KB → 240 KB).
- **D83** Life Areas `settings.lifeAreas [{id, name, color}]` ("don't be rigid"); habits/goals may carry `areaId`; colour = area › own `color` › Auto (linked goal); filled in memory, dropped at rest. Tools `read_life_areas`, `set_life_area` (`assign`), `delete_life_area` (items keep the colour). His areas = salah windows (Tahajjud, Fajr, Zuhr, Asr, Maghrib, Isha, Anytime). Also: `App.tsx` never writes a store-sourced value back (a fresh device once replaced the file with defaults).
- Merge rules: new optional fields survive `sanitizeRoutine`, storage validation, `normalizeRemotePayload`, MCP store, Gist merge (union by key, local wins per key; `dailyLogs` true wins, so an undo can return from another device).

## 3. Plugin, release, tool surface
- **D8 / 0.1.0** Plugin = product line on branch `obsidian_apple`, public GitHub releases (bare version tags for BRAT). 0.1.0 (2026-11-30): app inlined into `main.js` (downloaders get only `main.js`, `manifest.json`, `styles.css`); manifest + `versions.json` at repo root; AI calls via plugin `requestUrl` (iframe fetch hits CORS on iOS); AI keys out of `routine.json` (plugin `data.json` / browser localStorage `whatchadoin_ai_local_config`; stripped on every load/write, MCP too); configurable data path. Mac: plugin, plugin + MCP, plugin + `whatchadoin_ai`; iPhone: plugin, sees agent edits via iCloud. 0.2.0 released 2026-12-07.
- **D12** MCP registered in repo `.mcp.json` (approved, in use). **D14** WebMCP = browser app only; plugin build excludes it (no `navigator.modelContext` in Obsidian iOS).
- **D76b** One tool contract: descriptions + schemas from `toolDefinitions.ts` for MCP, assistant, WebMCP; `verify-ai-bridge` fails on a missing tool.

## 4. Assistant ("Baby Hazel")
- **D13 → D16** Old mic button deleted; assistant WANTED: Mac off, phone, "what is my current task?"; reads brain + planner, may change both. Provider-agnostic: Anthropic (default `claude-opus-5-5`), OpenAI, Gemini, OpenRouter, Groq, custom OpenAI-compatible; keys in settings, never `routine.json`. **D15** phone-only use rare for now; cloud later.
- Caveats: per-use billing; vault content goes to the provider; `copilot` (in his vault) overlaps for plain vault chat; `requestUrl` + mic on Obsidian iOS were unproven.
- **D17** Stages: 1) text, any provider; 2) dictation + spoken replies; 3) hands-free talk after an iPhone mic spike.
- **D18** His instance "Baby Hazel": Hazel's prompt files, small toolbox (no shell/git/skills). **R1** Other users: loads THEIR instruction files (auto-detect `AGENTS.md`/`CLAUDE.md`, changeable; name configurable).
- **D19/D20/D21/R2** Safe mode (default): read all, write only `whatchadoin_ai/` at vault root ("evident for the users"; his `hazel/whatchadoin_ai/`, beside immutable `raw/`), enforced in code; brain changes = proposal files there (Hazel ingests on his yes); captures go there too. Direct mode (opt-in): edits vault files with change log + Undo. **D43** same switch covers memos.
- **Rescan for goals (D23-D32):** AI judges which notes are goals + type life/routine/money (**D24**, tokens accepted; scan only changed notes to save); adds automatically, no review (**D25**); skips matches by meaning (**D30**) and goals he deleted ("do not re-add" list, clearable, **D31**); notes never touched; goals live in whatchadoin, not as links (**D29**, "linking file is a bad idea"); a wrong goal = Delete (only Done counts as achievement); manual by default (**D32**). Replaced: D22 (goal = link to note), D26 (skip list of linked notes), D27 (id in note frontmatter), D28 (plugin writes that id).
- **D46** Setting "Agents can read private memos", default ON; OFF = every agent skips private memos (`tasks/open/2026-12-03_agents-private-memo-switch.md`).

## 5. Memo, Journal
- **D36** "Plans" → **"Memo"** everywhere ("things you need to bookmark for yourself so that you remember to do it"); tools `read_memos`, `create_memo`, `edit_memo`, `delete_memo`.
- **D37/D39/D42** Plugin: a memo IS a vault note, any note anywhere ("putting a condition where memos can't write to a folder is a very bad design choice"); Memo tab edits it in-app (frontmatter untouched, `[[` autocomplete, links open in-app; setting "Edit memos in: whatchadoin / Obsidian"; "Open in Obsidian", "Show in graph"). Web app keeps JSON memos.
- **D38** Key `whatchadoin-memo: [life, public, <Routine>...]`; `life`/`public` reserved routine names; private default; a note may serve several routines. **D40** routine rename never rewrites notes ("Needs a routine" + one-tap fix). **D41** "+ Life memo", "+ Routine memo" (memo folder, default `whatchadoin_memo/`), "Link a note", command "Link this note as a memo".
- **D45** No `public` = private (hidden in Public Mode). **D47** Voice memos: audio in the vault, embedded in a memo (`tasks/open/2026-12-03_voice-memos.md`).
- **D62b/D65** Journal: one box, **Add to journal** any number of times/day; appends `### Mon 7 Dec · 9:14 pm · Trains` to ONE month note for all routines `Journal — <Month> <YYYY>` (life memo; plugin: Journal folder, his `raw/whatchadoin`; web: JSON memo `journal-YYYY-MM`). Never rewrites; new note starts `> [!info] Raw log`; adding ticks `journalHabitId`; title above the box opens it.
- **D63b** Plugin setting "Save journal insights to"; assistant writes insights there, never rewrites the journal.
- **D64** "What got in the way" (in Journal, collapsed): ended, undone, unnoted planned habits; Late/Skipped → reasons tired, phone, people, forgot, plan didn't fit, other; one entry `- Boxing 30m (5:10 pm): skipped, tired`; read back so never asked twice.
- **D66** `@` tags habits/goals (`@Name-With-Hyphens`), habit tags (`#tag`). **D82** `read_journal` (`month` or `from`/`to` ≤24 months) → entries {date, 24 h time, routine, text, mentions with ids by current name, missed}; writer `add_journal_entry`.

## 6. Habits, templates, minutes
- **D50** Atomic habits ("explicit atomic task which I can confidently tick mark once done"): planned at a time, tickable later.
- **D55** Scheduling rule: chosen templates; else weekdays (targetDays, days whose template schedules it, day words in name) → templates; else every day. List, calendar, Gist agree.
- **D57** Bundle edits refresh their blocks; delete leaves plain habit blocks; habit rename/resize updates bundle items. **D58** Every block is a scheduled habit (`schedule_myday_block` refuses unknown names). **D59** `tags` (lowercase; `#asr` = tags only).
- **D63** Habit desc renders Markdown; `- [ ]`/`1. [ ]` = daily checklists (`routine.descChecks[date][habitId]`, reset daily; 21 of his habits).
- **D74** Habit counts from `startDate` (day added; "Starts on" field). **D75** Search finds ALL habits; unplanned = "extra" (never lowers score; calendar "+N extra").
- **D88/D90/D91/D92** List = today's template: untimed first, then by time; closed **"Other templates · N"** fold at bottom (habits + bundles, template chip, "· on no day" if no weekday uses it); bundle is today's only if itself placed on today's template; fold tick = extra; no "Unscheduled" section (no template = every day).
- **D95** Every tick (list, Calendar "Mark Habits", Gist, island, bundle ✓, timer ■, per-block) → "done"/"not done" toast with Undo via `announceTick`.
- **D96/D100** Track time: per habit, opt-in, off for all existing habits; only tracked habits ask "How long?"; ▶/■ is their main path; +5m/+15m only on them.
- **D101/D102** "How long?" in the toast: "LLD done · **Log 15m** · ✎ · Undo". Log = what's left of the plan, ending now if ticked within the slot or ≤60 min after, else at the planned slot (7:30-8:00 push-ups ticked 4 pm → 7:30-8:00). ✎ accepts `10`, `1h30`, `7:30-8`, `7:30 20m`, am/pm; never future. Today only; not once the plan is met.
- **D97** Bank: day minutes = time entries + step progress (+5m/+15m and `log_partial_progress` add steps, never entries: no double count); "30 / 45m" on row, Gist, island; auto-tick at planned length (manual tick still works); ■ after a short session doesn't tick a tracked habit (untracked still ticks); planned vs actual per DAY. Planned splits keep per-block ticks (toast, no How long). A step never unticks a done habit; a tracked habit with no planned length ticks on ■; ■ Undo removes the entry and only a tick ■ itself made; bundle Undo restores each habit as it was.
- **D98/D99/D103** Showing up ≠ keeping your word ("some days I might just do a little bit, but that doesn't mean I have stuck to my word"): any minutes/tick keep the streak; only full plan = ✓ + score; rest carries over (D49). Streak = planned days in a row with a tick, block tick or minutes; today waits; a planned day with nothing resets; "12 days" (hidden <2) on row + habit info.
- **D104** (2026-12-09) Counter links in a habit description: a step carries `+N @Counter` or `+N @Counter/Item`; tick adds, untick takes back; written by hand or `edit_habit`, never inferred by name (keeps 12-07 "no hidden link"); `@` in the habit description lists counters and items; unknown names show a red chip. Score = habits + the Gist's counters (today only). Rules (steps, note links, counter links): `docs/HABIT_DESCRIPTION.md`.
- **D105** (2026-12-09) The steps decide: a habit with description steps is done when all steps are; ticking the habit anywhere ticks its steps and moves their counter links once (`tickHabits` in tools/habits, used by toggle_habit_log, bundles, timer); new tool `toggle_habit_step`; a missed day carries over only its open steps (`GistCarry.stepsLeft`). Habits without steps unchanged.
- **D106** (2026-12-09) Track time no longer finishes a habit by itself: a separate habit switch `autoDone` ("Done when time is reached") makes the day's minutes tick it at its planned length (Focused Work); off = minutes are logged, only he ticks it (push-ups: the count is the goal). His push-ups example.

## 7. My Day, Calendar, Daily Gist, island
- **D48** Daily Gist (his name): score → habits (Morning/Afternoon/Evening/Anytime, folding) → counters (routine's pinned `gistCounterIds`, else daily) → tasks (hidden when none) → milestones (due + next 7 days; done in `milestonesDone` keyed `date#hash(text)`; a block starting `[x] ` counts done) → content dispatch → carried over → journal + "What got in the way" → tomorrow (first block + habits planned only on tomorrow's weekday: fast day, Jumu'ah). Data via `read_daily_gist`. Money left the Gist (Coins keeps it; data keeps `money` for agents); no time logger there.
- **D49** Carry-over until done ("It carries over until and unless I complete it"): no window/reset; late tick = "done late" (`lateDone`). Never for weekly habits or `carryOver: false` (time-bound: Tahajjud, Fajr in jama'ah).
- **D51** `reset_counter` `clearBacklog` (today kept). Risk: old backup import restores backlogs (`max(backlog)` merge).
- **D56** My Day opens on today's template, follows the date; others = preview. **D60 → D61/D62** Elastic timeline (blocks ≥32 px, columns only for real overlap); solid habit-colour blocks, readable ink (D61); past blocks on today grey a little, hover restores (D62).
- **D68** No "Close the day" ("we already know 12am new day starts"); `closedDays`, `close_day` gone.
- **D69** Calendar ticks = Gist write. **D72** Date click keeps the panel tab; day panel: score, milestones, "Check habits"/"Check milestones"; wide panes show a real month; phones scroll once.
- **D73** Top bar: two balanced clusters (logo + routine pill | actions); Wallet + Private mode in bar ≥1180 px, else ⋯.
- **D86** Island (top bar centre): running timer › current unticked habit › skipped in last 60 min › next with countdown; soft accent after 10 min, never red ("one next step, no pile of misses"); tap = Daily Gist (its only entry); rest "Today · 12 / 41". **D93** Gist highlights the island's pick.

## 8. Counters, Coins
- **Step counters (2026-12-04):** ordered `steps` with own counts (Face Zikr: 10 dhikr) or any order (Workout, `stepOrder: 'any'`, own count + tap size); one counter, not a group type; `edit_counter` renames; MCP-only `merge_counters`; any-order items get ⋯ (quick steps, any Amount, Full screen with ‹ ›).
- **D76** Coins: This month + year × 12 grid (paid / ₹0 grey / missing dashed +); month sheet ("Nothing earned", "Mark as ₹0", "Save, next empty", "same for the empty months after"); corrected insights below.
- **D107** (2026-12-09) **Life and routine counters**, same rules as habits and memos ("the app design is always consistent"): counter `routineIds` (absent = life: every day, every routine; several routines allowed, like memos D38), `templateIds` (absent = every day of the routine), `isPublic`. A routine counter shows only while one of its routines is active, and adds its target only on active days: inside the routine's start..end (as habit carry-over counts days) and before it is archived, on its chosen templates; a weekly one when any day of the week is. Switching routines does not pause it, only archiving does (his words: "unless and until routine is archived, the counters and other things keep being active"). On another template it sits in the closed "Other templates · N" fold with its template chip (D88), target 0 that day, a count there is an extra. Row icons as habit rows, lit when on: routine (CalendarRange), Public (Globe). "+ Life counter" / "+ Routine counter"; the form has Belongs to (Life / routines) + the habit form's template picker. Gist: pinned or daily counters that show today (a pinned one off its day hides, no fallback); score counts only those; Public Mode: public counters only. MCP: `add_counter`/`edit_counter` take `routines`, `templates`, `isPublic`; `read_counters` shows scope. His example: Surah al-Kahf on the Jumuah template. Counter links on a past day (calendar, late Gist tap) change what is owed (backlog), never today's count; this week counts as this week for a weekly counter (his pick; `tools/counters.ts` `inCurrentPeriod`, `recordPastDelta`).
- **D77** Rows `{id, year, month, amount, source, notes}`; nothing earned = one ₹0 "No earnings" row (dupes merged after backup: 220 → 141 rows, analysis identical); tidy never writes other names into notes; `read_coins` returns computed analysis (series, totals, gaps, streaks, targets), never stored.

## 9. Timelog
- **D80** `state.timeLogs` `{id, date, start, end, overnight?, note?, habitId?, goalId?, counterId?, client?, project?, billable?, rate?, isPublic?}` for billing + AI ("crucial not for me but for my end users"); minutes derived. Tools `read_timelogs` (totals by client/day/week; amount only with a rate), `add/edit/delete_timelog`, `start_timer`/`stop_timer`. Guards: end < start refused unless overnight; warnings for overlap, >8 h; duplicates = one entry.
- **D80b** One ▶/■ timer (`state.timer`, survives reload; <1 min or >1 day saves nothing; Undo on stop); Timelog tab = Log time (2 fields) + Billing folded, monthly CSV; "actual avg" after 3 timed days, tinted when off >20%; setting `askHowLong` turns the toast's Log off. → D96-D102 replaced the "How long?" row and asking for every habit >5 min.

## 10. UI
- **D7** Direction A: paper look, hairlines, one green accent, dark twin, Auto/Light/Dark (in Obsidian "System" follows Obsidian).
- **D78** Public Mode = one boolean `isPublic` ("the boolean is just O(1)"), one `<PublicSwitch>`; milestones' switch in `state.milestonesPublic` (date → `tag|name`). **D108** (2026-12-09) every new item starts **private** (habit, task, goal, memo, counter, coins, milestone, time entry; "default, private on create everywhere"); a form opened in Public Mode starts Public so the item stays in view. Replaces 2026-12-07's public tasks and habits.
- **D84** Archive routines ("archiving actually hides the complexity"): `archivedAt`; "Archived · N" fold with Restore/Delete; delete only from Archived; last live routine can't be archived.
- **D85** Goals/Habits panes resize by drag (wide only; snap to rail, double-click resets, keyboard); widths per device. **D87** Goal rows: name on 2 lines; age ("2 mo"), linked count, description on one quiet line.
- **D89/D94** Pane = "Habits" everywhere ("Habits · Mon 8 Dec" with a date); phone drawer has one heading ("Habits ✕"); "Routine" = the whole plan only.
- UI pass 2026-12-06: timeline names end "…", ranges "4:30 – 5:00 PM"; 3 px habit colour bar (none if no colour); memo header buttons ellipsize; assistant docked right is a row, centre tabs icon-only when narrow; assistant box grows to ~6 lines (Enter sends, Shift+Enter newline, IME-safe).
- Rules learned: spill audit at phone width before calling UI done (rows in scroll lists never shrink; 2026-12-04 squeezed rows); toasts render on `<body>` above modals; lists scroll clear of the + button.

## 11. Open questions, known gaps
1. **D32**: only manual rescan, or also "Baby Hazel/Hazel runs it" as user options?
2. Assistant stages 2-3 wait on an iPhone mic spike; "anti-gravity" key support unverified.
3. Security before going wider: sandbox the plugin iframe; retire the `localStorage` monkey-patch bridge (~60 callers, untested on iOS WebKit); rotate the old Gemini key (his to-do, status unknown).
4. Onboarding existing Obsidian users (one point at a time): truth per kind of thing; import vs link (D29: goals live here); dedupe (`add_*` now dedupe by name); who onboards; mapping (`- [ ]`, project notes, daily notes, Dataview/Tasks); round trip; first-run win.
5. Leftovers: collapse empty night hours (My Day); Tasks "Today" group; Undo for single deletes; non-drag way to place a habit; small fonts in Coins/Habits; ".00" on whole rupees; uneven start/end pills on long blocks; `toggle_habit_log` on a past date doesn't mark late; header CSS debt (`.header.hv2` overrides); `dayMapping` typed numeric vs names in data (check).
6. Not verified on a real iPhone: habits round 2026-12-08 (toast ✎ vs keyboard), voice, iCloud conflict copies, VoiceOver/TalkBack, 200% text.
7. Limits: editing a milestone's text resets its done mark; offline edits of one journal month on two devices keep one side; tiny read-then-write race in the storage guard.
8. Roadmap: who is the first user outside him; public plugin phase; Supabase + remote MCP; optional native app.

## 12. Architecture
```
iPhone / Mac Obsidian ─ plugin view (iframe, single-file app build) ─┐
Claude Code / Hazel ─ MCP server (mcp-server/, shared src/tools) ────├─▶ hazel/data/whatchadoin/routine.json (git + iCloud)
Standalone dev app ─ Vite /api/state bridge (same-origin only) ──────┘
```
- Host contract (`src/services/storageManager.ts`): `window.__WHATCHADOIN_HOST__ = { read(), write(json), onChange?(cb) }`; no host → `/api/state`. Refresh: poll 3 s, focus, visibility, host events; guarded writes (D9, D70).
- Plugin bridge: `srcdoc` iframe + shim over `postMessage`; plugin uses `vault.adapter`, temp-then-rename writes, ignores own echoes, polls 5 s (iCloud fallback), warns on conflict copies / missing file; memo, journal, pick, AI-config ops. Debug in real Obsidian: launch with `--remote-debugging-port=9222`; the app lives in the view's iframe (use the child frame).
- Later: Supabase (login, row per user, RLS) + remote MCP (HTTPS, OAuth); storage layer is pluggable.

## 13. History, index
- 2026-11-29: P0 file-first + seed; P1 plugin, audit (20 findings), design critique; P2 data safety, Direction A, dead code (~1,520 lines); P3 responsive + WCAG (axe 0 serious/critical at 320/390/1280); P4 review + feature inventory; their findings (`toggle_habit_bundle` no-op, `add_habit` links ignored, keys in file, `text` vs `name`, dayMapping) fixed in 0.1.0 MCP work. 11-30 0.1.0 · 12-02 Memo A+B · 12-04 step counters · 12-05 Daily Gist · 12-06 journal, scheduling, UI pass · 12-07 Coins, data model, Timelog, Life Areas, 0.2.0 · 12-08 archive, panes, island, goal rows, habits round (D88-D103) · 12-09 steps decide, counter links, autoDone, life/routine counters, private by default (D104-D108).
- Docs: `PLAN_file-first-planner.md`, `PRODUCT_ROADMAP.md`, `ARCHITECTURE.md`, `HABIT_BUNDLES.md`, dated reports 2026-11-29 (`AUDIT_`, `DESIGN_CRITIQUE_`, `DESIGN_CHANGELOG_`, `A11Y_RESPONSIVE_REPORT_`, `FINAL_REVIEW_`, `FEATURE_INVENTORY_`; old names kept as history), `design-shots/`.
- Tests: `pnpm test` (sync, safety, ai bridge, mcp, memos, gist, coins, memo tools, helpers, timelog, life areas, tools); `pnpm verify:layout`. Briefs: `tasks/` (gitignored: `open/`, `pending/`, `blocked/`, `done/`). Brain: `hazel/state/decisions.md`, `hazel/AGENTS.md`, `hazel/wiki/projects/whatchadoin.md`.
