# whatchadoin: decisions, design and open questions (living log)

Started 2026-11-29. Append, never delete: a superseded item gets a "superseded by" note, so nothing is lost. Reports from the agents live beside this file (see Index).

## 1. Principles Hammaad set (his words where quoted)
- Planner first: "this app will act as our planner." Make it work for him first, then for others.
- No stale code: "I do not need any stale code or useless functions in the app."
- Local-first now, Supabase later: "we know that we need to implement Supabase, but for now, can we make a local file."
- Simplest thing that works, so he can "focus on real stuff".
- Careful with data: his real planner data is in the file; never mutated by test agents; backups kept.
- Git is his: agents and Hazel never commit, push or switch branches without his yes; local branches are free.
- Plugin: "having an Obsidian plugin gives us more reach to the already Obsidian users"; private while testing, public in a later phase.
- Design must be empathetic and intuitive; accessible (WCAG); good on iPhone and Mac.

## 2. Decisions
| # | Decision | Why | Status |
|---|---|---|---|
| D1 | The state file is the single source of truth: `hazel/data/whatchadoin/routine.json`, git-tracked in the private `hammaadworks/hazel` repo. `whatchadoin/data` is a symlink to its folder (link the folder, not the file, because atomic writes rename over the target). | One file the app, the MCP and Hazel all read and edit; synced by iCloud and git; no server, no token. | Done |
| D2 | Money lives inside the whatchadoin data, not in the brain's `state/` or `wiki/`. When an item closes or is about to be deleted, Hazel asks him first whether it deserves a brain note; trivial items are never archived. Rule is in `hazel/AGENTS.md` ("Planner data and money"). | Avoid stale copies; the brain keeps only meaningful history. | Done |
| D3 | Seeded the file from his full backup (2 routines, 13 life goals, 8 money goals, 10 tasks, 220 coin entries, 16 counters) using the app's own normalizer. | His real data was not on disk (Gist/browser only). | Done. Backup copy in `~/backups/whatchadoin/` (delete after 2026-12-29) |
| D4 | UI never needs an always-on Mac: the Obsidian plugin reads/writes the file through Obsidian's vault API; iCloud syncs the vault to the iPhone. | His objection: "Mac must be always awake" is a bad idea. | Plugin built, enabled in the hazel vault, **untested in real Obsidian** |
| D5 | Same vault, not a separate vault, for the data (a gitignored/separate vault was rejected as over-complication). Data folder `data/` is outside `wiki/` and `raw/`. | Simpler. | Done |
| D6 | Plugin config lives only in `.obsidian` (there is no `.obsidian.mobile`; an earlier assumption was wrong). | Verified on disk. | Done |
| D7 | Design Direction A: clean paper look, hairlines, one green accent, dark twin; Auto/Light/Dark switch. Direction B (dark, rich, bold) stays possible behind a token switch. | Chosen by him on the design critique's recommendation (subtraction fits more per screen). | Done |
| D8 | The Obsidian plugin is a product line: code in `obsidian-plugin/`, developed on branch `obsidian_apple` (local branch created from `local`). Private now; public community-plugin phase later. | Reach existing Obsidian users. | Branch exists, nothing committed |
| D9 | Conflict rule: the file is authoritative by `revision` + `lineage`; a local edit that loses a collision is saved as a backup in browser storage (`whatchadoin_conflict_backup`), the file wins. | Prevents silent overwrite of real data. | Done; **open question Q5** |
| D10 | MCP never replaces a file that fails to parse with an empty state: it keeps the last good state, refuses to save, and copies the bad file aside. | iCloud/git conflicts could otherwise wipe the planner. | Done |
| D11 | Dev bridge is same-origin + JSON only; launch-chrome rejects flag URLs; Gist token never returned over HTTP. | Security audit F4. | Done |
| D12 | The whatchadoin MCP server is registered in the repo `.mcp.json`; it showed "Pending approval" in Claude Code: Hammaad approves it by running `claude` once in the repo. | Claude Code asks before trusting project MCP servers. | **Pending his action** |

## 3. Architecture (as built)
```
iPhone / Mac Obsidian ─ plugin view (iframe, single-file app build) ─┐
                                                                      ├─▶ hazel/data/whatchadoin/routine.json
Claude Code / Hazel ─ MCP server (60 tools, mcp-server/) ─────────────┘     (git + iCloud)
Standalone dev app ─ Vite /api/state bridge (same-origin only) ───────┘
```
- Host contract (`src/services/storageManager.ts`): `window.__WHATCHADOIN_HOST__ = { read(), write(json), onChange?(cb) }`. Without a host the app uses `/api/state`.
- Live refresh: poll every 3 s, on focus, on visibility, and on host change events. Writes are guarded: write only if the file still equals what the app last read or wrote; otherwise adopt the file and keep the losing local state as a backup. First load treats the file as the base.
- Plugin bridge: app runs in a `srcdoc` iframe; a shim defines the host and talks to the plugin by `postMessage`; the plugin uses `vault.adapter`, writes temp-then-rename, ignores its own echoes, polls every 5 s as an iCloud fallback, warns on iCloud conflict copies and a missing file.
- Cloud (later): Supabase (login + one row per user, row-level security) and a remote MCP over HTTPS with OAuth, so any agent anywhere reaches the same data. The storage layer is already pluggable.

## 4. What was done, by phase (reports in the Index)
- P0: file-first storage, live refresh, data move and seed.
- P1 (parallel): plugin built; code audit (20 findings); UI design critique.
- P2a: data-safety fixes (stale writes, corrupt file, dev bridge) with 12 automated checks (`pnpm test:safety`).
- P2c: Direction A redesign (tokens, compact shell, bottom tab bar, container-query layout, panes open on what matters now).
- P2b: dead-code removal (about 1,520 lines; skipped the risky items on purpose).
- P3: responsive + WCAG 2.2 AA pass, axe 0 serious/critical on all panes in both themes at 320/390/1280; gentler copy; Undo toasts for bulk clears; `pnpm verify:layout`.
- P4 (running): final review: security, code review, ponytail-audit, pstack, Obsidian plugin conformance; also rebuilds the plugin.
- Feature inventory (running): deep read-only analysis of every feature, data model, integration surface and onboarding mapping.

## 5. Open decisions and questions (ranked)
1. **Remove the in-app voice, AI agent and WebMCP code?** (about 4,700 lines: `useWebMCPIntegration.ts` 3,147, `toolDefinitions.ts` 941, `AIAgentApp`, `AIConfigEditor`, `WebMCPVoiceMic`.) Reasons for: it duplicates the MCP agent (Hazel uses the MCP); WebMCP (`navigator.modelContext`) is not available inside Obsidian iOS/iframe and nothing outside the page can call it; Obsidian users already have AI plugins and phones have dictation; a bring-your-own-key assistant is a large security/support surface. Recommendation: remove; keep one tool surface (the MCP). Git keeps history. *Awaiting Hammaad.*
2. **Plans tab = notes app.** Recommendation: notes become a host capability (`listNotes`, `openNote`, `createNote`); in the plugin the tab lists real markdown notes in a vault folder; standalone keeps a minimal built-in notes feature until Supabase. Existing plans exported once to markdown (moves his content: ask again before doing it). *Awaiting Hammaad.*
3. **Gist sync:** keep or remove? It is a third writer, can resurrect deleted items via union merge, and contradicts file-first. Recommendation: remove once Supabase is the cloud path. *Open.*
4. **Duplicated AI tool implementations** (app and `mcp-server/`): merge into one shared definition after Q1. *Open.*
5. **Conflict rule:** UI edit loses to the file and goes to a backup. Acceptable for one person; revisit when multi-device real use shows how often it happens. *Open.*
6. **Real Obsidian test:** the plugin has only run in headless Chrome. Needs a desktop Obsidian run (Obsidian CLI may help), then iPhone. Is Obsidian open with the hazel vault? *Open.*
7. **Leftovers from P3:** collapse empty night hours in My Day; Tasks "Today" group; Undo for single deletes; Calendar double scroll on phones; non-drag alternative for dragging a habit onto the timeline; small inline fonts in Coins/Habits.
8. **Git plan (his review):** commit safety/redesign/cleanup on `local`; then `git switch obsidian-plugin` and commit only `obsidian-plugin/` there. Hazel gives exact commands when he asks.
9. **Brain page `wiki/projects/whatcha_do_in.md`** still describes v1; update after the inventory lands.

## 6. Onboarding existing Obsidian users (to discuss one point at a time)
Scenario: a new user already has a rich Obsidian brain and uses Claude Code or another agent; onboarding must not need hassle or create duplicates.
1. Source of truth per kind of thing (markdown in the vault, state file, or both). *Hazel's starting opinion: notes and projects stay in the vault and whatchadoin links to them; time-structured data (routines, blocks, habit logs, coins, counters) lives in whatchadoin. Not yet agreed.*
2. Import (copy once) versus link (read live, never copy).
3. Deduplication: stable ids, content hashes, or a mapping file, so re-running an import never duplicates.
4. Who onboards: the user's agent reading the vault and calling the MCP, a wizard in the plugin, or both.
5. Mapping: `- [ ]` task to quick task; project note to goal; daily note to log; habit tracker to habits; Dataview fields/Tasks-plugin syntax.
6. Round trip: do changes flow back to the vault (ticking a task ticks the markdown) or is it one-way?
7. First-run experience and first win in an empty plugin.
The feature inventory's section 6 lists the importers that already exist and their limits.

## 7. Roadmap (see `PRODUCT_ROADMAP.md` for the four scenarios)
Now: finish review + inventory, test in real Obsidian. Next: slim down (Q1, Q2, Q4). Then: onboarding design (section 6). Then: plugin public phase. Then: Supabase + remote MCP. Later, only on demand: an optional assistant module, a native app.

## 8. Risks and what is unverified
- Nothing has run in real Obsidian or on iOS; Obsidian iOS WebView behaviour (iframe, `adapter.rename`, keyboard) is unproven.
- iCloud delivery latency and conflict copies are untested.
- VoiceOver/TalkBack, real iOS Safari, and OS-level 200% text were not tested; automated axe only.
- A tiny read-then-write race remains in the storage guard (no atomic compare-and-swap).
- The Gist token flow no longer auto-fills in a fresh browser profile (deliberate, for security).
- Everything is uncommitted on branch `local`; the working tree mixes five phases of changes. `hazel` repo also has uncommitted brain edits plus the new `data/` folder.

## 9. Index
- Plans and roadmap: `PLAN_file-first-planner.md`, `PRODUCT_ROADMAP.md`, `OBSIDIAN_INTEGRATION_PLAN.md` (earlier vision).
- Reports: `AUDIT_2026-11-29.md`, `DESIGN_CRITIQUE_2026-11-29.md`, `DESIGN_CHANGELOG_2026-11-29.md`, `A11Y_RESPONSIVE_REPORT_2026-11-29.md`, `FINAL_REVIEW_2026-11-29.md` (pending), `FEATURE_INVENTORY_2026-11-29.md` (pending).
- Screenshots: `design-shots/` (before, after, p3).
- Tests: `pnpm test:sync`, `pnpm test:safety`, `pnpm verify:layout`.
- Backups: `~/backups/whatchadoin/` (see `~/backups/INDEX.md`); the original Obsidian-plugin build lives in `obsidian-plugin/` and installs into `hazel/.obsidian/plugins/whatchadoin/`.
- Brain pointers: `hazel/state/decisions.md` (2026-11-29 entries), `hazel/AGENTS.md` ("Planner data and money").

## 10. Findings from the feature inventory and the final review (2026-11-29, agent-reported; not all independently re-verified)
Sources: `FEATURE_INVENTORY_2026-11-29.md`, `FINAL_REVIEW_2026-11-29.md`.
- **MCP depends on code slated for removal:** `mcp-server/index.ts` imports `src/features/ai/toolDefinitions.ts` and `parseDuration` from `src/utils.ts`. Move the schemas into a shared module BEFORE deleting the in-app AI.
- **Two MCP tools are broken:** `toggle_habit_bundle` is a silent no-op (reads `bundle.habitIds`, which nothing writes); `add_habit` ignores `linkedRoutineGoalId` / `linkedLifeGoalId` / `linkedMoneyGoalId` that its own schema advertises. MCP and app also differ in field names and id formats (a quick task added by the MCP-style `text` field was rewritten to `name` by the UI in Hazel's earlier live test, which agrees with this).
- **Secrets in the synced file:** `settings.aiConfig` API keys are stored in `routine.json` (and Gist); the whole app state is sent in every model prompt; author-specific dispatch personas are compiled into the source. (A Gemini key was also found inlined in `dist/` and the plugin HTML; fixed, grep-verified clean; rotation recommended and left to Hammaad.)
- **Schema inconsistency:** `dayMapping` is typed numeric but all code and real data use weekday names; the default state writes numeric keys that never match.
- **Import/merge is weak:** no Markdown, CSV or Obsidian importers; MCP `add_*` tools mint a new id on every call (repeated runs duplicate: directly relevant to onboarding point 3); Gist merge never deletes (removed items return); `timeLogs` merge per day; milestones stored twice (global and per routine); the in-app chat at `/ai` is reachable only by typing the URL.
- **Open questions added by the review:** rotate the Gemini key (recommended yes); sandbox the plugin iframe before going public; retire the `localStorage` monkey-patch bridge after voice removal (about 60 callers, untested on iOS WebKit); make the app refuse to overwrite an unreadable state file (as the MCP already does); move AI keys out of `routine.json`.
- **Review gap:** the Phase 4 reviewer did the review by hand and did not run the ponytail-audit, security-review, code-review or obsidian-suite skills as instructed. A skill-driven pass is still owed, best done after the voice/AI removal so it reviews only surviving code.

## 11. Decisions made 2026-11-29 (night, Hammaad)
- **D13: Delete the in-app voice** (mic button and its code). His reason: he uses Hazel as the agent; voice duplicates it.
- **D14: WebMCP stays in the standalone browser app; the Obsidian plugin does NOT need it** (plugin build excludes it). His words: "Plugin will not require WebMCP, but the app will require WebMCP when running on browser." Implication: the plugin build needs a build-time flag that leaves out the WebMCP hook; the browser build keeps it. (Obsidian iOS/iframe has no `navigator.modelContext`, so it would be dead code there.)
- **D15: "Mac off, phone only" is rare for now; the cloud (Supabase + remote MCP) is wanted later.** Until then, agent edits need the Mac (or a cloud session plus `hazel sync`). A plugin assistant with its own Anthropic API key remains a possible later feature, not planned. Voice input inside Obsidian iOS is unproven.
- **Still undecided:** whether to remove the in-app AI chat (`AIAgentApp`, route `/ai`, `AIConfigEditor`) and the stored AI keys in `routine.json`; supersedes the old Q1 in section 5 only partly (voice and plugin-WebMCP are now decided; the AI chat and keys are not).
- Reminder from the inventory: `src/features/ai/toolDefinitions.ts` stays (the MCP imports it) until the schemas move to a shared module.

## 12. Idea raised 2026-11-29 (Hammaad): plugin assistant ("/ai in the plugin")
Question: with an Anthropic key in the plugin, can the AI read the vault (brain) AND edit whatchadoin? Hazel's answer: yes, technically; it also closes the "Mac off, phone only" gap (D15) because the plugin calls the API directly from the phone. Shape: plugin calls the Anthropic API with a user key; tools = whatchadoin tools (the shared `toolDefinitions` schemas) + vault tools via Obsidian API (read, search, edit with confirmation). Caveats: new build (the current `/ai` chat is Gemini-wired and only knows planner state); key must live in plugin settings, never `routine.json`, and iCloud syncs plugin settings, so check Obsidian secret-storage options first; per-use billing; vault content goes to Anthropic; needs write guardrails; `copilot` is already installed in his vault and overlaps for plain vault chat; unverified: `requestUrl` network calls and mic/voice input on Obsidian iOS. Status: candidate feature, not scheduled. Hammaad called it "a very cool feature". Hammaad's call whether it goes on the roadmap and when.

## 13. Decision 2026-11-29 (Hammaad): keep the AI agent, as a provider-agnostic assistant that reads/edits brain + whatchadoin
- **D16:** the in-app/plugin AI agent is WANTED (supersedes Hazel's earlier "remove the in-app AI chat and stored keys" suggestion). His use case: Mac off, he opens Obsidian on his phone, opens the whatchadoin plugin, clicks the AI agent and types, e.g. "what is my current task?"; the agent reads his brain and whatchadoin data and can modify both.
- **Provider-agnostic (his requirement):** he must be able to drop in any provider key (he named Anthropic, Gemini, "anti-gravity", "any other AI provider") and chat. Design: one adapter layer over provider tool-calling formats, shared whatchadoin tool schemas, plus vault tools via the Obsidian API (read, search, edit with confirmation). Keys live in plugin/app settings, never in `routine.json`.
- **Voice is wanted again, INSIDE the agent** (supersedes D13 "delete the voice button": the old standalone mic goes; voice returns as part of the assistant): dictation into the chat, and "talk" mode where she speaks back. Hazel's feasibility notes: keyboard dictation works on iPhone with no code; browser text-to-speech should work; hands-free talk mode (like ChatGPT/Gemini Live, which use realtime audio services) is UNPROVEN in Obsidian iOS (microphone permission and speech APIs in the plugin web view): needs a small spike on his iPhone first. "Anti-gravity" key support unverified.
- **Proposed staging (needs his yes):** 1) text assistant, any provider; 2) dictation + spoken replies; 3) hands-free talk mode after the mic spike.
- Open sub-questions for him: where keys are stored (Obsidian secret storage vs plugin settings), write guardrails (confirm before editing notes?), which providers first, whether the standalone browser app also gets the assistant (WebMCP stays there per D14).

## 14. Decision 2026-11-29 (Hammaad): staging of the assistant agreed
**D17:** stages as proposed in section 13: 1) text assistant, any provider; 2) dictation + spoken replies; 3) hands-free talk mode after an iPhone mic spike. ("Yes, staging works fine for me.")

## 15. Decisions 2026-11-29 (Hammaad): "Baby Hazel", the rawai guardrail (answers Question 4)
- **D18: the plugin assistant is named "Baby Hazel."** She is initialised with the Hazel system prompt (the vault's `AGENTS.md`, `voice.md`, state files) so she speaks like Hazel, but behaves as the small, careful capture agent: lite toolbox, no shell, no git, no skills.
- **D19: write guardrail.** Baby Hazel can READ the whole brain (and the whatchadoin data) but can WRITE only into a dedicated `rawai` directory (his idea; replaces Hazel's proposed `raw/inbox/`). Enforced in plugin code as an allowed-path rule, not only by prompt.
- **D20: edit proposals.** When Baby Hazel thinks the brain should change, she does NOT edit it: she writes a proposal file into `rawai` stating exactly which file and what change (before/after or clear instructions), so that later, in Claude Code, Hazel reviews and ingests it with Hammaad's approval. Captures (a concept from a book, an activity) go there too as dated notes.
- Still open: location of `rawai` (top-level `hazel/rawai/` vs `hazel/raw/ai/`), file naming/format for captures vs proposals, whether Baby Hazel may also edit the whatchadoin planner data (with change log and Undo, proposed earlier), and the Hazel-side ingest rule (check `rawai` at session start, show what is there, ingest only on his yes), to be added to `hazel/AGENTS.md` once the location is set.

## 16. Product requirements added 2026-11-29 (Hammaad): adapt per user + write-mode toggle
- **R1: the assistant adapts to each user.** "Baby Hazel" is Hammaad's instance. Other users have their own instruction files and agents; the assistant must load THEIR style, not Hazel's. Design: settings for the assistant's name, and for which file(s) in the vault supply its instructions (auto-detect common ones such as `AGENTS.md` / `CLAUDE.md` in the vault root, user can change or add paths). For Hammaad the instructions are the Hazel files and the persona is Baby Hazel. Default name for other users: a neutral name they can change.
- **R2: write-mode toggle.** A setting in the assistant: (a) **Safe mode:** she may write only to the capture folder (`rawai` for Hammaad, name and path configurable) and leaves proposals there; the user's own brain is never touched; (b) **Direct mode:** she may edit the user's vault files directly, for users who dislike the capture-folder step. Hazel's suggestions (not yet agreed): Safe mode is the default; Direct mode is an explicit opt-in; in Direct mode every edit is listed in a change log with Undo, may ask for confirmation, and could be limited to chosen folders. The allowed-path rule is enforced in code in both modes.
- The `rawai` folder still exists for Hammaad regardless of the toggle; location still open (see section 15).

## 17. Decision 2026-11-29 (Hammaad): the capture folder is `whatchadoin_ai` in the vault root (answers Question 5; supersedes `rawai` in sections 15 and 16)
**D21:** the assistant's only writable folder (Safe mode) is `whatchadoin_ai/` at the ROOT of the vault. Why (his words): "so it's evident for the users, even if we package it as a good plug-in for the real end users of Obsidian." Default name for all users; configurable in settings. For Hammaad it is `hazel/whatchadoin_ai/`, beside (not inside) `raw/`, which stays immutable and untouched. Created 2026-11-29 with a README explaining its purpose; Hazel's `AGENTS.md` now has the ingest rule (check it at session start, show what is there, ingest only on his yes).

## 18. Decisions 2026-11-29 (Hammaad): link not copy, and rescan the brain (answers Question 6; onboarding point 1)
- **D22: a goal that exists as a vault note is stored in whatchadoin as a LINK to the note, not a copy** ("having a link is better"). Scratching off / deleting a goal in whatchadoin only removes the link and never deletes or edits the note file.
- **D23: "Rescan brain".** The user can rescan their vault for goals and (re)populate whatchadoin, because they may update their brain and forget to update the plugin. Triggers: a button/action in settings. Who does it: either the plugin's AI assistant (Baby Hazel for Hammaad) or Hazel/any agent through the MCP; the user chooses who is responsible (setting). Requirements implied: idempotent (re-running never creates duplicates: a stable link/mapping per note), never auto-deletes (a goal whose note vanished is marked and the user is asked), and a link must survive note renames/moves.
- Open design questions queued, to ask one at a time: (1) how a goal is recognised in a vault (tag / frontmatter / folder convention, configurable, plus AI-suggested candidates the user confirms); (2) how the link survives renames (path + rename events versus an id stored in the note's frontmatter, which edits the user's note and so conflicts with Safe mode: alternative is a mapping file in plugin data); (3) what a rescan does with changed notes (update the goal title/description, or only add new ones); (4) the setting for who is responsible (manual only, Baby Hazel, Hazel/agent).

## 19. Decision 2026-11-29 (Hammaad): rescan recognises goals by AI judgement only (answers queued question 1)
**D24:** for Hazel and for Baby Hazel (the whatchadoin assistant) goal recognition is AI judgement ("B only"). His reasoning: if the AI decides, it automatically also understands any tag/frontmatter/folder convention, so a separate convention mode is redundant. He accepts that a rescan costs tokens: "it is necessary". Implications (Hazel's notes, not yet decisions): rescan needs an AI provider configured; token cost can be reduced by scanning only notes changed since the last scan (modified time or content hash) and caching results; a wrong detection is possible, so whether new goals are added automatically or after a review list is an open question for him (Question 8). Idempotency and never-auto-delete from D23 still apply.

## 20. Decision 2026-11-29 (Hammaad): rescan adds goals automatically (answers Question 8)
**D25:** no review step ("waiting for a review is very costly"). A rescan adds the goals it finds directly. Removing a wrong one is simple: the user marks it done / removes it, or asks the assistant to. Hazel's flagged issue, raised as Question 9: a goal removed or marked done because it was a wrong detection would be re-added by the next rescan, and "done" counts as an achievement in the stats; so a remembered "not a goal" dismissal (per linked note) is needed for idempotency. Still applies: never auto-delete, the note file is never touched, change log with Undo as the safety net.

## 21. Correction 2026-11-29 (Hammaad corrected Hazel): goals already have Delete; only Done counts as an achievement
Hazel's section 20 claim ("a goal marked done counts as an achievement, so removal needs a 'Not a goal' button") was wrong and came from the inventory summary instead of the code. Verified in code (`LifePane.tsx` `deleteLifeGoal`, `RoutineGoalPane.tsx` `deleteRoutineGoal`, `MoneyPane.tsx` `deleteMoneyGoal`): all THREE goal types (life, routine, money) have a Delete in the edit form with a confirmation; it unlinks dependent habits/blocks; only the Done checkbox (`toggle*`) sets `completed`/`completedAt`. So removing a wrongly detected goal = Delete, no new button needed (D25 stands). What remains, narrower: after a Delete, a later rescan could re-add the goal from the same note. Also: a rescan must choose the goal TYPE (life / routine / money) for each note it adds. Open question 9 is reduced to: should a rescan skip notes whose goal the user deleted?

## 22. Decision 2026-11-29 (Hammaad): rescans skip notes whose goal was deleted (answers Question 9)
**D26:** the plugin keeps a small "skip list" of notes whose linked goal the user deleted; future rescans do not re-add them; the note is never touched; the list can be cleared from settings. ("Cool, yeah, you're right.") Note for the build: the rescan must also pick the goal type (life / routine / money) for each note it adds.

## 23. Decision 2026-11-29 (Hammaad): goal links use an id in the note's frontmatter (answers Question 10)
- **D27:** a linked note gets a stable id (and/or a tag) in its FRONTMATTER; the goal stores that id plus the note path as a hint. Hammaad's reasoning: the note's content must not change, but frontmatter may ("we can add an ID or a tag to the front matter. That should not be a problem at all"). This makes links survive renames and moves in every scenario, with or without the plugin.
- **Scenario without the plugin (Obsidian + Claude Code/agent + standalone app):** no live link tracking and the app cannot read the vault; the goal still stores the note id and path, the app shows an "Open note" deep link (`obsidian://open?vault=...&file=...`, works on Mac and iPhone; needs the vault name), and the agent (Hazel via MCP) creates goals and repairs broken links on a rescan by finding the note by its id.
- **Tension to resolve (Question 11):** Baby Hazel's Safe mode (D19) allows her to write only in `whatchadoin_ai/`, but writing an id into a note's frontmatter edits a user note.

## 24. Decision 2026-11-29 (Hammaad): the plugin's own code writes the id (answers Question 11)
**D28:** option A. The frontmatter id is added by the plugin's deterministic code (not by the AI), touching only that one frontmatter key; the assistant's Safe-mode guardrail (write only in `whatchadoin_ai/`) stays strict and is unaffected. Outside the plugin, Hazel (Claude Code) may add the id as part of a rescan, with the same single-key rule.

## 25. Decision 2026-11-29 (Hammaad): NO note linking; goals live in whatchadoin itself (reverses sections 18, 22, 23, 24)
**D29:** "I feel linking file is a bad idea. Instead, we'll just make a goal in the plugin itself. That will be much more simple." Superseded: D22 (link not copy), D26 (skip list as a link feature), D27 (id in note frontmatter), D28 (plugin writes the id), and Question 12 (updating a goal from its note). Goals are ordinary whatchadoin goals (life / routine / money); deleting one never touches any note because no note is attached. Consequences to settle (Question 13): the rescan (D23, D24 AI judgement, D25 auto-add) now creates COPIES, so it still needs duplicate protection without ids, and a remembered "do not re-add" for goals the user deleted. Cost accepted: possible overlap between a note and its goal; benefit: no frontmatter edits, no rename tracking, no deep links, much less code. Safe-mode guardrail (D19) is unaffected and now has no exception.

## 26. Decision 2026-11-29 (Hammaad): duplicate protection by AI comparison (answers Question 13)
**D30:** option A. Before adding a goal, the scanning AI compares it by meaning with the user's existing whatchadoin goals and skips matches. His reasoning: "it makes sense because AI is only scanning it." Hazel's extra suggestion (a "do not re-add" list for goals the user deleted) is NOT yet confirmed; asked as Question 14.

## 27. Decision 2026-11-29 (Hammaad): "do not re-add" list (answers Question 14)
**D31:** yes. The plugin keeps a small list of goals the user deleted (title/meaning, not a link); rescans skip them; clearable from settings. ("yup, agreed")

### Rescan design summary (D23, D24, D25, D29, D30, D31; supersedes the linking design)
1. User triggers Rescan in settings, or asks Baby Hazel / Hazel to do it (who is responsible: Question 15).
2. The AI reads the vault and judges which notes describe goals, and whether each is a life, routine or money goal.
3. It compares each by meaning with existing whatchadoin goals and with the "do not re-add" list; skips matches.
4. It adds the rest automatically as ordinary whatchadoin goals (no review step), with a change log and Undo.
5. Wrong goal: the user deletes it (Delete, no achievement); it goes on the "do not re-add" list.
6. Notes are never touched (no frontmatter ids); Safe-mode guardrail unchanged.
7. Cost: tokens per rescan, accepted; saving idea: scan only notes changed since the last scan.

## 28. Decision 2026-11-29 (Hammaad): rescan responsibility defaults to manual (answers Question 15)
**D32:** "manual only". Hazel's reading, to confirm with him: Manual is the setting/default (nothing runs until he presses Rescan), and the "Baby Hazel runs it" / "Hazel runs it" options stay available as the user's choice per D23. If he meant that ONLY manual should exist, the other two options are dropped.

## 29. START HERE tomorrow (written at wrap-up, 2026-11-29)
**Decision index:** D1-D12 (sections 2, 3), D13-D15 (11), D16-D17 (13-14), D18-D21 (15-17), D22-D32 (18-28; D22/D26-D28 superseded by D29, section 25). Plan: `PLAN_file-first-planner.md`; scenarios: `PRODUCT_ROADMAP.md`; reports: audit, design critique/changelog, a11y report, final review, feature inventory.

**Hammaad's own to-dos (not Hazel's):** rotate the Gemini key; run `claude` once in this repo to approve the whatchadoin MCP; review `git diff` in both repos and say yes to commits (Hazel gives the commands; plugin code goes on branch `obsidian_apple`).

**Ordered build backlog (each step: ask him first, one question at a time, justify):**
1. **MCP basics (recommended first):** move tool schemas to a shared module the MCP and app both import; fix `toggle_habit_bundle` (no-op) and `add_habit` (ignored goal links); make `add_*` idempotent (stable ids, no duplicates on repeat runs); align field names/ids between MCP and app (`text` vs `name`); fix `dayMapping` numeric-vs-weekday-name mismatch.
2. **Voice and keys:** delete the old mic button/code (D13); make WebMCP browser-build only and exclude it from the plugin build via a build flag (D14); move AI keys out of `routine.json` into settings storage.
3. **Baby Hazel, stage 1 (text):** provider-agnostic adapter (Anthropic, OpenAI, Gemini, others; check "anti-gravity" key support), tools = shared whatchadoin tools + vault read/search, writes only to `whatchadoin_ai/` (Safe mode, enforced in code), Direct mode toggle (opt-in, change log + Undo), instruction-file loader (auto-detect `AGENTS.md`/`CLAUDE.md`, user can change; name configurable), Rescan (D23-D32: AI judgement, auto-add, dedupe by meaning, do-not-re-add list, manual by default), capture notes + edit proposals written to `whatchadoin_ai/`.
4. **Skill-driven review pass**, run by Hazel herself: `ponytail-audit`, `security-review`, `code-review`, plus the `obsidian` module checks for the plugin (the Phase 4 reviewer did not run these).
5. **Real tests:** plugin in desktop Obsidian (maybe via obsidian-cli), then iPhone via iCloud; mic spike on the iPhone for voice.
6. **Baby Hazel stage 2-3:** dictation + spoken replies, then hands-free talk mode if the mic spike passes.
7. **Leftovers from the a11y pass:** collapse empty night hours in My Day, Tasks "Today" group, Undo for single deletes, Calendar double scroll, a non-drag alternative for placing a habit on the timeline.
8. **Decide later (with him):** Gist keep/remove (when Supabase lands), Plans as vault notes (after testing the plugin), Supabase + remote MCP, public plugin phase, plugin iframe sandbox, retiring the `localStorage` bridge, whether the standalone app also gets the assistant.

**Facts to remember:** real data file md5 was `884be1f29087e32c4eb723be0397ed42` at the end of today's agent work (any later change by the app/MCP is expected); backup of the seeded data in `~/backups/whatchadoin/` (delete after 2026-12-29); dev server was left running on port 5174 (check and stop if not needed); `hazel/whatchadoin_ai/` exists with a README; the plugin is installed and enabled in the hazel vault but untested in real Obsidian.

## 30. 2026-11-30: `obsidian_apple` 0.1.0 (release line, decided by Hammaad)
**Decisions (his):** the plugin branch is renamed `obsidian_apple` (branched from `local`); it is released publicly so any Mac + iCloud Obsidian user can install it from GitHub releases; tag `0.1.0` (Obsidian/BRAT need the bare version), release title `obsidian_apple 0.1.0`. Scope of "works everywhere" for 0.1.0: Mac runs all three scenarios (plugin; plugin + Claude Code/MCP; plugin + whatchadoin_ai); iPhone runs the plugin and whatchadoin_ai, and sees Claude Code's edits through iCloud (coding agents do not run on iPhone; a remote MCP is a later version).

**What changed and why**
1. **App embedded in `main.js`.** Obsidian, BRAT and the store only download `main.js`, `manifest.json`, `styles.css`; the separate `whatchadoin-app.html` would have been missing for every downloader. `build.mjs` now inlines it via an esbuild `define`. Plugin manifest moved to the repo root (where Obsidian/BRAT read it), plus `versions.json`.
2. **AI calls go through the plugin (`requestUrl`).** A `fetch` from the plugin iframe hits provider CORS rules, worst on iOS. The host bridge gained `http` (https only); `src/utils/aiProviders.ts` uses it when present, plain fetch otherwise.
3. **AI keys out of `routine.json`.** New `src/services/aiConfigStore.ts`: inside Obsidian keys live in the plugin's `data.json` (bridge `aiConfig.get/set`), in the web app in this browser's localStorage (`whatchadoin_ai_local_config`). `storageManager` strips keys on every load, migration and settings write; an old keyed config is adopted once and never overwrites existing settings. The MCP blanks keys too.
4. **Configurable data path.** Plugin setting "Planner data file" (vault-relative `.json`, applied on blur, takes effect on reopening the tab); MCP takes `--state <file>` / `--vault <vault>` / `WHATCHADOIN_STATE_PATH`.
5. **Providers.** Anthropic (official SDK, `claude-opus-5-5` default, server-side refusal fallbacks on, content blocks replayed unchanged), OpenAI, Gemini, OpenRouter, Groq, custom OpenAI-compatible URL.
6. **MCP fixes** (backlog item 1): see `mcp-server/README.md` and `scripts/verify-mcp.ts`.

**Verified:** `tsc -b` clean; `pnpm test:sync`, `test:safety`, `test:ai` (10 checks against a fake host, no network) pass; plugin loaded in real desktop Obsidian and in Obsidian's mobile emulation with the real data, no errors; opening it only added the `lineage` bookkeeping field to the data file (diffed against a backup). Release bundle scanned: no keys, no personal paths.
**Not verified yet (needs Hammaad):** a live AI call with a real key, a real iPhone, approving the MCP in Claude Code. Brief: `tasks/pending/2026-11-30_iphone-and-live-ai-check.md`.

## 31. 2026-12-01: Plans become Memo, bookmarks to vault notes (decided by Hammaad, one at a time)
Brief and full log: `tasks/open/2026-12-01_plans-as-vault-bookmarks.md`.
- **D36 Name:** "Plans" → **"Memo"** everywhere (web + plugin, code, MCP tools, docs). His why: "memos are something which I come back time to time... things you need to bookmark for yourself so that you remember to do it." (Hazel had suggested Playbook.)
- **D37 Storage:** in the plugin a memo's content lives in the vault note itself; the Memo tab only points to it. The web app keeps its own JSON memos. Why: one source of truth, backlinks, search, graph; memo text leaves `routine.json`, whose every save serialises the whole state.
- **D38 One frontmatter key:** `whatchadoin-memo: [life, public, <Routine name>...]`. `life` and `public` are reserved (no routine may take those names); routine names match case-insensitively; private is the default; no scope value = life; one note may serve several routines. Public is frontmatter only: `[public]` text inside a note never makes it public (no accidental leaks). JSON memos keep the `[public]` rule.
- **D39 Any note can be a memo**, anywhere in the vault; no read-only folder setting ("putting a condition where memos can't write to a folder is a very bad design choice").
- **D40 Routine rename never rewrites notes:** memos naming an unknown routine appear under "Needs a routine" with a one-tap fix that writes only on the user's tap.
- **D41 Ways in:** "+ Life memo" / "+ Routine memo" (new file in the **memo folder** setting, default `whatchadoin_memo/`), **"Link a note"** (his wording), command "Link this note as a memo". The AI folder (`whatchadoin_ai/`) gets a setting too.
- **D42 Editor:** users stay inside the product ("making your product so very good that users do not want to go outside your ecosystem"): the existing memo editor edits the vault note (frontmatter untouched), `[[links]]` open inside the app, plus `[[` autocomplete; setting "Edit memos in: whatchadoin (default) / Obsidian" for Obsidian-native users. "Open in Obsidian" and "Show in graph" buttons.
- **D43 AI:** one Safe/Direct switch (R2) covers memos: Safe (default) = proposals in the AI folder; Direct = may edit memo notes with change log + Undo. Built with the AI work, not in this build.
- **Principles he named:** think as the end user; stand on the shoulders of giants; keep the user's attention inside the product.
- **2026-12-02 Phase A built (uncommitted, on top of 0.1.2):** complete rename of every visible and code name. `PlansPane` → `MemoPane`, tab id `memo`, label "Memo"; type `MemosState`; MCP + AI tools `read_memos`/`create_memo`/`edit_memo`/`delete_memo` (arg `memoId`); browser storage keys `whatchadoin_memos_*`. Old import formats (`whatchadoin_plans_*`, `allPlans`, flat `lifePlans`) stay readable. Dated reports in `docs/` keep "Plans" as history.
- **D44 (Hammaad, 2026-12-02): the saved key stays `plans`/`lifePlans` for now; renamed to `memos` later, as its own step.** Why: a build from before this change reads a `memos` file wrongly (the old app sees no memos; the old MCP reads it as the flat legacy schema and loses goals on its next write), and old MCP processes live on in other Claude Code windows. Two-step migration: this build already READS `memos` too (`memosOf`/`normalizeMemos` in `src/utils.ts`, `normalizeLoadedState` in `mcp-server/store.ts`, tested in `verify-mcp.ts`); the writer switch happens once every client runs it: `tasks/open/2026-12-02_memo-state-key-rename.md`.
- **2026-12-02 Phase B built (uncommitted; installed to the vault on the Mac):** vault memos in plugin mode. Rules in `src/services/memoScope.ts` (shared by app + plugin, tested by `pnpm test:memos`); bridge `src/services/vaultMemos.ts` ↔ `obsidian-plugin/main.ts` (list from metadataCache, body read/write with frontmatter re-read inside `vault.process`, create writes its own frontmatter so a body starting with `---` stays body, scopes via `processFrontMatter`, rename via `fileManager.renameFile`, link resolve, open, local graph, Obsidian's fuzzy picker, dated state backup). MemoPane "vault mode": same block editor writing to the note (600 ms debounce, flush on switch/leave, never writes an unloaded note), `[[` autocomplete, `[[links]]` open inside the app (non-memo notes too, with "Keep as a Life memo"), "Needs a routine" + "Move to <routine>", Link a note, Remove from Memo (note stays), Open in Obsidian, Show in graph, "Move memos to vault" (backup, write, byte-verify, then remove from JSON). Plugin: settings Memo folder / AI folder / Edit memos in, command "Link this note as a memo", "Back to Memo" header action. Reserved routine names refused in the routine editor, MCP and WebMCP. Verified live in Obsidian on the Mac (remote debugging): list, open, edit round-trip (frontmatter untouched, Duas.md byte-identical), autocomplete, link follow, Back to Memo, graph, scope switch, Needs a routine, remove; test notes trashed. Not yet: real-iPhone pass; Hammaad's "Move memos to vault" tap.
- **D45 (Hammaad, 2026-12-03): private vs public memos.** A memo without `public` is private; the only effect is that Public Mode (the eye button) hides it. Lyricalove becomes a private Life memo, with no excluded folders.
- **D46 (Hammaad, 2026-12-03): setting "Agents can read private memos", default ON.** When OFF, every agent (the in-app assistant enforced in code; file-reading agents by an AGENTS.md rule) skips private memos. Brief: tasks/open/2026-12-03_agents-private-memo-switch.md.
- **D47 (Hammaad, 2026-12-03): voice memos.** Record real audio inside the Memo tab (plugin mode); the audio file lives in the vault and is embedded in a memo. Brief: tasks/open/2026-12-03_voice-memos.md.

- **2026-12-04 Step counters + `edit_counter` (uncommitted, on `obsidian_apple`):** a counter may carry `steps` (ordered, each with its own count, e.g. "Alhamdulillah x100"); taps fill the current step then the next, target = sum of the counts; the row says "Alhamdulillah 37 / 100 · step 3 of 10", the open row and the full-screen clicker show each step's count. First version counted whole blocks; Hammaad asked to count the dhikr themselves. Why: Face Zikr is 10 dhikr done one at a time, and Hammaad wanted each block ticked without 10 habits cluttering the routine. `edit_counter` added because the MCP could not rename a counter. Details: `tasks/done/2026-12-04_sequence-counters.md`.
- **2026-12-04 Umbrella counters:** items counted **in order** (Face Zikr) or in **any order** (Workout, `stepOrder: 'any'`, each item keeps its own count and tap size). MCP-only `merge_counters` clubs existing counters (Hammaad: "club pull-ups, push-ups and other workout things under the workout counter"). Why one counter, not a new "group" type: one row, one target, one backlog, and the old counters' fields map one-to-one onto items.
- **2026-12-04 Bug: squeezed list rows (iPhone, Goals).** Scroll areas (`.pane-scroll` etc.) are column flexboxes; rows had the default `flex-shrink: 1`, so once a list was taller than the screen every row shrank to its 52px min-height and a 2-line title pushed the subtitle over the divider. Fix: rows in scroll lists never shrink (`shell.css`, end). Checked with a spill audit (every element vs its parent's box) on all panes at 414px: 0 spills; the same audit flags the old bug. Lesson: run the spill audit at phone width before calling any UI done.

## 32. 2026-12-04/05: Daily Gist, the one end-of-day screen (decided by Hammaad)
- **D48 Daily Gist** (his name; first called Life Gist, renamed 2026-12-05): one screen to close the day. Top to bottom: score → habits → counters → tasks → milestones → content dispatch → money (today's earnings, money goals due within 7 days) → carried over → journal (3 lines: did, win, lesson; saving ticks the Journal habit) → tomorrow (first block + special: fast day, Jumu'ah) → **Close the day**. Opens from one header button and from the evening Journal block. Shows everything due today plus anything earlier still unmarked. Counters shown are the ones pinned to the active routine (which ones: open question). Built 2026-12-05: see section 33.
- **D49 Carry-over until done** (his words: "It carries over until and unless I complete it"): missed habits and counter amounts carry forward with no window and no Sunday reset, until completed; a late completion shows as done late, not erased. Counters already do this through `backlog`; habits need it built.
- **D50 Habits are atomic, no floors** (his words: "explicit atomic task which I can confidently tick mark once done"): short name, fixed size, clear done; planned at a time but tickable later.
- **D51 `reset_counter` gets `clearBacklog`** (MCP + in-app AI + WebMCP; shared schema in `toolDefinitions.ts`): clears only the carried-over amount, today's count kept. Used 2026-12-05 to clear all old 100DREAM backlogs at his request. Known risk: the import merge in `sync.ts` keeps `max(backlog)`, so importing an old backup brings old backlogs back.

## 33. 2026-12-05: Daily Gist built (D48, D49)
What was built, so any contributor can pick it up. Items marked *assumed* were decided while building: confirm with Hammaad.

**How to open:** the header button **Daily Gist** (wide screens: in the bar; narrow screens and iPhone: the ⋯ menu, first item). It is a sheet over the app (`src/components/DailyGist.tsx`); every tick writes the same data the other panes use, so the Habits pane, Counters, Tasks and Dispatch always agree.

**One source of truth:** `src/utils/dailyGist.ts` (pure, no browser imports) builds the gist and its writes; the screen, the WebMCP hook and the MCP server all use it.

**Sections, top to bottom:**
1. Score: habits done / habits due today.
2. Today's habits from the active routine, grouped Morning / Afternoon / Evening by the day's template block start time, and **Anytime** for habits not on the timeline (adhkar, sadaqah, dua: still due every day). Ticks write `dailyLogs[date][habitId]`. On wide sheets the rows run in two columns.
   - Weekly habits: the app has no separate weekly mechanism, so they are ticked in `dailyLogs` like any habit and count as done if ticked any day of the Sunday-start week (like weekly counters). A weekly habit shows only on its planned days: `targetDays` if set, else the weekdays whose template schedules it (block linked by id or same name), else day words in its name, then description ("Saum Mon+Thu", "Weekly Review (Sun)"). No planned days found = shown every day. *Assumed.*
   - Daily habits are due every day unless `targetDays` says otherwise.
3. Counters: the routine's pinned counters (`gistCounterIds`); none pinned = the daily counters. Shows "today X / target · carried N" (N = the counter's backlog) and the counter's own quick steps plus a minus; taps go through `recordCounterDelta`. "Choose counters" pins/unpins.
4. Tasks: open quick tasks, tick to complete. Hidden when there are none.
5. Milestones: blocks dated today or earlier not done (latest 5, "Show all"), plus the next 7 days read only. Done state is `milestonesDone` (new, top level), keyed `date#hash(block text)`; the strings are never rewritten. A block already starting `[x] ` counts as done. *Known limit:* editing a block's text changes its key, so it shows as not done again.
6. Content dispatch: today's planned slots, ticked with the existing `toggleSlotCompletion`. Hidden when none.
7. Money: "This month X of Y" (sum of this month's Coins entries vs this year's monthly target, as Coins computes it) and **Log earnings**, which closes the gist, opens Coins and its entry form (the same one the + button opens).
8. Carried over (D49): every past date from the routine start (or a habit's creation date, for app-made `rg-<ms>` ids) to yesterday where a daily habit was not done, grouped by habit, newest first, no window, no weekly reset. Tap a date = **done late**: `dailyLogs[date][habit] = true` (counts as done) and `lateDone[date][habit] = ISO time` (distinct from on time). Dates marked late today stay visible as "done late" so a wrong tap can be undone. Habits with `carryOver: false` and weekly habits never carry. First 6 habits shown, "Show all" for the rest. *Assumed:* weekly habits do not carry over.
9. Journal: What I did · One win · One lesson, saved into the month's journal memo (section 34; first built as `journal[date]`); saving ticks the routine's `journalHabitId` habit (Trains: `td-night-journal`; other routines: none until set).
10. Tomorrow: the first block of tomorrow's template, plus habits planned only on tomorrow's weekday (from item 2's rule).
11. **Close the day**: saves an unsaved journal first, then records `closedDays[date] = { at, done, total }` and shows "Day closed at … with X / Y. Rest well." The gist stays editable and can be closed again (overwrites).

**New data fields** (all optional; survive `sanitizeRoutine`, `storageManager` validation, `normalizeRemotePayload`, the MCP store, and `granularUnionMerge`, checked by `pnpm test:gist`):
- Habit `carryOver?: boolean` (absent = true). Edit form: "Carry over if missed". Tools: `edit_habit.carryOver`.
- Routine `gistCounterIds?: string[]`, `journalHabitId?: string` (tools: `edit_routine`), `journal?: Record<date, {did, win, lesson, savedAt}>`, `closedDays?: Record<date, {at, done, total}>`, `lateDone?: Record<date, Record<habitId, ISO>>`.
- State `milestonesDone?: Record<key, ISO>`.
- Merge: journal, closedDays and milestonesDone union by key (local wins per key); lateDone unions per date and habit. Like `dailyLogs` (true wins), an "undo done late" on one device can come back from another device's copy.

**Tools (MCP + in-app AI + WebMCP, schema in `toolDefinitions.ts`):** `read_daily_gist` (date optional) returns the same sections as data (counters with today/target/carried, dispatch slots); `close_day` (date optional, optional did/win/lesson) saves the journal and closes the day. `edit_habit` gained `carryOver`; `edit_routine` gained `journalHabitId` and `gistCounterIds`.

**Trains data set 2026-12-05 through the MCP edit path** (backup first: `~/backups/whatchadoin/2026-12-05_routine_before-daily-gist_until-2027-01-04.json`): `carryOver: false` on td-tahajjud, td-fajr-jamaah, td-sunrise-2rakah, td-awake-after-fajr, td-phone-out, td-sleep-930, td-qailulah, td-after-salah, td-walk-dhikr, td-answer-adhan, td-jumuah-early, td-friday-last-hour; `journalHabitId: td-night-journal`.

**Not built / open:**
- Vault journal note (`wiki/journal/YY/MM/DDMMYY.md`): skipped. The plugin bridge can only create notes inside the memo folder (with memo frontmatter) and rewrite existing memo bodies; it cannot write an arbitrary vault path safely. Needs a new bridge op (e.g. `journalWrite`) in `obsidian-plugin/main.ts` if wanted.
- Habits have no creation date (only app-made `rg-<ms>` ids reveal one), so habits added mid-routine (e.g. the new Trains habits added 2026-12-05) show every day since the routine start as carried over. *Open:* add a habit `since` date, or mark those days done late once.
- Opening the gist from the evening Journal block (D48) is not built; the header button is the one entry.
- `toggle_habit_log` on a past date does not mark it late; only the gist does. *Open:* add a `late` flag to that tool if agents should mark late too.

## 34. 2026-12-05: Journal → one memo per month; counter items get any amount and their own full screen
**Journal (owner's decision):** the Daily Gist journal no longer has its own store (`routine.journal` removed from types and the sync merge). Saving appends the day to the routine memo **`Journal — <Month> <YYYY>`** (`plans.byRoutine[routineId]`, id `journal-YYYY-MM` so two devices creating the same month merge into one memo; an existing memo with that exact title is used too). Block format:
```
### Sat 5 Dec
- Did: …
- Win: …
- Lesson: …
```
Saving the same date replaces that day's block (no duplicates), days stay in date order, text above the first day is kept, a new month creates a new memo. Extra lines inside a field are kept as 2-space continuation lines. The gist prefills today's fields by reading that block back. Saving still ticks `journalHabitId`. Old `routine.journal` entries (none in real data) still read, and move into the memos on the next save or `read_daily_gist` (MCP). One code path: `saveJournal` / `readJournal` / `migrateJournal` in `src/utils/dailyGist.ts`, used by the gist screen, WebMCP `close_day` and MCP `close_day` / `read_daily_gist`. `close_day` with only some lines keeps the others. Tested in `pnpm test:gist` (append, replace, order, rollover, prefill, migrate) and `test:mcp`.
*Known limits:* the memo lives in the JSON memos; in plugin vault mode, "Move memos to vault" would move it and the next save would start a new JSON memo for the month. Memos merge by id with local winning the whole memo, so the same month's journal edited on two devices offline keeps one side.

**Counter items (any order):** each item row keeps − and +step and gains **⋯**, which opens a line with the counter's quick steps (+5, +10, +25, minus the item's own step), an **Amount** field (any number; negative takes off, never below 0) and **Full screen**. The full-screen clicker on an any-order umbrella counts on one chosen item (its own tap size, −, quick steps) with **‹ ›** to switch item ("item 3 of 10"); opened from the counter's own full-screen button it starts on the first item not done. In-order counters are unchanged (taps follow the current step). Also fixed: the "N of M done" text on any-order rows was squeezed to nothing by the long "next:" text. Checked at 390px light/dark and 1280px: no horizontal overflow, no spills, targets ≥ 24px, list end scrolls clear of the + button.

## 35. 2026-12-06: One source of truth between the planner and the vault (his ask)
His words: "keep just one source of truth ... without leaking things into the brain, but accessible using AI or humans through the brains", and a setting for "where user wants to store the data folder".
- **D52 Goal `noteLink`**: a goal links one vault note (vault-relative `.md`) that holds its why and plan; the app keeps status and amounts. UI: *Linked note* field in the goal form (Obsidian's note picker via `memos.pick(null)`, which writes no memo frontmatter; a path box in the web app), *Open* on the goal card. MCP `add_*_goal` / `edit_goal` accept `noteLink` (validated: `.md`, no `..`; `''` unlinks). Panes that do not show the field leave it untouched (`goalTransfer` only writes it when present).
- **D53 Moving the data file is safe**: changing *Planner data file* copies → verifies → removes the old file; an existing file at the new path is used, never overwritten; on any error the setting reverts so the planner never opens empty. Open views reload.
- **D54 MCP `--vault` follows the plugin setting** (`.obsidian/plugins/whatchadoin/data.json` → `statePath`, unsafe paths ignored), so app and agents share one file wherever it lives.
- Rejected for now: splitting routine.json into one note per goal (sync conflicts, mobile write cost, money numbers would leave the data file); revisit only if the link flow proves too thin. Checks: `scripts/verify-mcp.ts` section 9.


## 36. 2026-12-06: UI pass on desktop + phone, light + dark (his ask: "no overflowing, blocked, hidden UI ... consistent all across the devices")
Tested live in Obsidian (remote debugging, desktop + 390×844 phone emulation, both themes). Fixed:
- Timeline: names end in "…" instead of being cut mid-letter (text-overflow lives on the text span, not the flex box); ranges read "4:30 – 5:00 PM" (meridiem once); Free Time stays on one line; 96px under the grid so the last block clears the + button. Short blocks already sit side by side (drawn-height layout); his phone showed overlaps because it still ran an older build.
- Habit cards: the colour "dot" stretched into a full-width white lens on vertical cards; now a 3px left bar, and no mark at all when a habit has no colour (`#ffffff` is getGoalColor's "none").
- Memo header: "+ Life Memo" / "+ Routine Memo" overlapped in the narrow column; icon + label only, shrink with ellipsis.
- Assistant docked right squashed the whole app to 28px (column layout); `.layout.dock-right` is a row. Narrow panels: the model picker takes its own row; centre tabs turn icon-only (labels kept for screen readers, titles on hover).
- Assistant question box: a growing textarea (up to ~6 lines), Enter sends, Shift+Enter new line, IME-safe.
- Theme: in Obsidian, "System" follows Obsidian's light/dark (plugin sends it on load and on css-change), not the OS.
- Lists (goals, habits) scroll clear of the + button on phones.
Open (polish, his call): whole-rupee amounts show ".00"; start/end time pills differ in size on long blocks; some habit durations show without a unit ("15"); timelog note placeholder clipped.

## 37. 2026-12-06: Templates and habit bundles made coherent (his catch: "I can see Saum (Mon+Thu) when I choose Sunday")
- **D55 One scheduling rule** (`habitOnTemplate` / `dueOn` in `utils/dailyGist.ts`): a habit's chosen templates win; else its weekdays (targetDays, the days whose template schedules it, day words in the name) mapped to templates; else every day. The habit list, calendar and Daily Gist all use it (before, the list/calendar read only `templateIds` while the Gist guessed from names, so they disagreed). Removed the dead `getScheduledGoalsForDate` and the old `habitMatchesTemplate`.
- **Data**: the 11 day-specific weekly habits were never linked to their day templates; now linked (Saum → Mon + Thu, etc.). List and Gist agree on all 7 days.
- **D56 My Day opens on today's template** and switches when the date rolls over (after the first file read, so the file's older choice cannot win). Picking another template is a preview until the next open or day.
- **D57 Bundles stay true**: bundle blocks on templates hold copies of the items, so editing a bundle now refreshes its blocks (same start), deleting one turns its blocks into plain habit blocks, and renaming/resizing a habit updates its bundle items and blocks. One builder (`bundleSubBlocks`) replaces two copies.
- **MCP**: `add_habit` / `edit_habit` take `days` (weekday names) or `templateIds`; habit time is always stored with a unit (a bare "15" read as nothing). Checks: `verify-mcp.ts` section 10.
