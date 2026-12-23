# whatchadoin MCP Server

A local **Model Context Protocol (MCP)** server for **whatchadoin**. It gives any MCP client (Claude Code, Antigravity, Claude Desktop, Cursor, ...) read and write access to your planner: routines, habits, schedule, goals, tasks, counters, timelogs, memos and coins.

It talks JSON-RPC 2.0 over stdio and reads/writes one file, `routine.json`, the same file the app and the Obsidian plugin use. No browser tab needs to be open.

```
MCP client (Claude Code, Antigravity, ...)
        |  JSON-RPC 2.0 over stdio
        v
mcp-server/index.ts   tool list = src/features/ai/toolDefinitions.ts (shared with the app) + MCP overlay
mcp-server/handlers.ts  one handler per tool, writing the app's field names
mcp-server/store.ts     load / atomic save of routine.json (tmp file + rename)
```

---

## Setup (Mac)

Requirements: Node 22.6+ (for `--experimental-strip-types`) and this repo cloned somewhere, with `pnpm install` (or `npm install`) run once.

### Pick the state file

The server finds `routine.json` in this order (first match wins):

| Option | Meaning |
|---|---|
| `--state <file>` | use exactly this file |
| `--vault <vaultRoot>` | use the Obsidian plugin's *Planner data file* setting (`.obsidian/plugins/whatchadoin/data.json` → `statePath`), else `<vaultRoot>/whatchadoin/data/routine.json` (an older install with `data/whatchadoin/routine.json` keeps it): app and agents always share one file |
| `WHATCHADOIN_STATE_PATH=<file>` | environment variable |
| default | `<this repo>/data/routine.json` |

Goals accept `noteLink` (a vault-relative `.md` path; `''` unlinks): the linked note holds the goal's why and plan, the data file keeps status and amounts. One source of truth each.

`~` is expanded. If the file does not exist yet, it is created with a default routine on the first write.

### Claude Code

```bash
claude mcp add whatchadoin -- node --experimental-strip-types \
  /path/to/whatchadoin/mcp-server/index.ts --vault "/path/to/YourVault"
```

Or in a project's `.mcp.json`:

```json
{
  "mcpServers": {
    "whatchadoin": {
      "command": "node",
      "args": [
        "--experimental-strip-types",
        "/path/to/whatchadoin/mcp-server/index.ts",
        "--vault", "/path/to/YourVault"
      ]
    }
  }
}
```

### Any other MCP client (Antigravity, Claude Desktop, Cursor, ...)

Use the same `command` + `args` block in that client's MCP config file (for Antigravity: `.agents/mcp_config.json`). For an iCloud Obsidian vault the root is usually
`~/Library/Mobile Documents/iCloud~md~obsidian/Documents/<VaultName>`.

### Other flags

- `--no-sync` (or `WHATCHADOIN_SYNC=off`): never pull from / push to a GitHub Gist, even if `.sync_config.json` or `WHATCHADOIN_GIST_*` env vars are set.
- `--help`: print usage.

On start the server logs which state file it uses, and where that came from, to stderr.

### Manual test

```bash
printf '%s\n' \
 '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}' \
 '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_daily_summary","arguments":{}}}' \
 | node --experimental-strip-types mcp-server/index.ts --state /tmp/test-routine.json --no-sync
```

Point tests at a copy or a scratch file, never at your real planner. `npx tsx scripts/verify-mcp.ts` runs the full check suite against a temp file.

---

## Rules every tool follows

### Idempotency (all `add_*` / `create_*` tools)

Retries and repeated agent runs must not create duplicates. Applies to `create_routine`, `add_life_goal`, `add_routine_goal`, `add_money_goal`, `add_habit`, `create_template`, `schedule_myday_block`, `add_quick_task`, `add_counter`, `set_milestone`, `add_timelog`, `create_memo`, `add_quote`, `set_quote_collection`, `add_coins_entry`.

1. **`clientId` given**: it becomes the new item's id. A later call with the same `clientId` in the same scope returns that item and writes nothing. This is the safest way to make a retry safe.
2. **No `clientId`**: if an item in the same scope already has the same normalized key, it is returned instead of creating a new one. The key is the name (trimmed, spaces collapsed, case-insensitive). Goals and quick tasks only match items that are still open, so you can re-add a task you already finished. Other keys:
   - timelogs: start time + end time + tag + description on that date
   - coins: year + month + source + amount + notes
   - blocks: name + start + duration on the target template
   - milestones: the same text block on that date
3. `allowDuplicate: true` skips rule 2 and always creates a new item.

A deduplicated call returns `{ success: true, deduped: true, <item> }` and does not touch the file.

### Field names follow the app

The app is the source of truth (`src/types/*`, `src/hooks/useAppTools.ts`). The MCP writes:

- goals and tasks: `name` (old input `text` / `title` still accepted). New goals get `createdAt` (ISO) and `type` (`life` / `routine` / `money`). New quick tasks go first, like in the app.
- habit goal links: `routineGoalId` plus the `routineGoalIds`, `lifeGoalIds` and `moneyGoalIds` arrays. Input can be the tool schema's `linkedRoutineGoalId` / `linkedLifeGoalId` / `linkedMoneyGoalId` or the arrays. Colour comes from the first linked goal when none is given.
- counters: `targetCount` (input `target` accepted), with the app's rollover into `backlog` and a `todayEvents` audit trail.
- coins: `year` + `month` (input `date: "YYYY-MM"` accepted).
- habit bundles: `items[].habitId`.
- **`dayMapping`**: full weekday names (`"Monday"`), because that is what the app reads. Input `day` can be `Monday`, `mon`, or `0`-`6` (0 = Sunday). Numeric keys already in the file are read, then rewritten as names on the next schedule write.

### Safety

- Every write is atomic (temp file + rename) and checked first: anything that is not a full state object is refused.
- If the file cannot be parsed, it is never overwritten. A copy is kept beside it and tools return an error until the file is fixed.
- AI API keys are never stored. Any `settings.aiConfig.apiKey` or `settings.aiConfig.profiles[*].apiKey` is cleared on write and on Gist push, because keys live in the Obsidian plugin's settings.

---

## Tools (61)

Tool schemas come from `src/features/ai/toolDefinitions.ts`. `index.ts` adds the idempotency fields and a few aliases on top.

- **Overview:** `read_state`, `read_schedule`, `get_daily_summary`, `read_lagging`, `read_daily_gist`, `add_journal_entry`, `read_journal` (month or from/to range, parsed entries with mention ids; Daily Gist, design log sections 33, 38, 40, D82)
- **Journal with `--vault` (D135, D145, `docs/JOURNAL.md`):** follows the plugin's settings in its data.json: "Journal goes to" (`journalGoesTo`: `month`, the default when empty; `day`; `daily-notes`, also read from the old value `daily`), the journal folder (`journalFolder`) and the name formats (`journalMonthFormat`, default `MMM-YY` → `Dec-26`; `journalDayFormat`, default `YYYY-MM-DD`; earlier ones in `journalPastFormats`). Month and day notes are appended in the journal folder and start with their first entry (no template). Obsidian's daily notes: reads `.obsidian/core-plugins.json`, `daily-notes.json`, `community-plugins.json` and `plugins/periodic-notes/data.json`, appends under `## whatchadoin` in the day's note (made from the user's template when missing), and never changes the rest of the note. whatchadoin's own month and day notes are named in English on both sides (D148), so plugin and MCP always agree. A daily-note name it cannot make exactly like Obsidian (an unsupported token, or month/day names while Obsidian runs in another language) goes to the month note; an unusable month or day format goes to the default format; the answer says why, and it never writes a note the readers would not find. Journal folders used before (`journalPastFolders`) are read too. `read_journal` and `read_daily_gist` read every place an entry may be (month notes under every name they had, day notes, daily-note sections), merged by date and time without repeats. Without `--vault`: the JSON month memos.
- **Folders with `--vault` (D146):** memo folder and journal folder come from the plugin's data.json; when a setting is absent, the old `whatchadoin_memo` / `whatchadoin_journal` folder is used if it exists (the plugin pins it on its next load), else `whatchadoin/memo` / `whatchadoin/journal`.
- **Routines:** `create_routine`, `switch_routine`, `edit_routine`, `archive_routine` (archive or restore), `delete_routine` (archived routines only)
- **Templates and schedule:** `create_template`, `edit_template`, `delete_template`, `map_template_to_day`, `schedule_myday_block`, `move_block`, `delete_myday_block`
- **Habits:** `add_habit`, `edit_habit`, `delete_habit`, `toggle_habit_log`, `read_habit_bundles`, `toggle_habit_bundle`, `auto_fill_habit`, `log_partial_progress`
- **Goals:** `add_life_goal`, `add_routine_goal`, `add_money_goal`, `edit_goal`, `delete_goal`, `toggle_goal`
- **Quick tasks:** `read_quick_tasks`, `add_quick_task`, `toggle_quick_task`, `delete_quick_task`, `clear_completed_tasks`
- **Counters:** `read_counters`, `add_counter`, `update_counter`, `reset_counter`, `edit_counter`, `delete_counter`, `merge_counters` (MCP only)
- **Calendar:** `read_milestones`, `set_milestone`, `delete_milestone`
- **Timelogs:** `read_timelogs`, `add_timelog`, `edit_timelog`, `delete_timelog`, `start_timer`, `stop_timer` (shared code: `src/tools/timelog.ts`)
- **Life Areas:** `read_life_areas`, `set_life_area` (add, rename, recolour, `assign`), `delete_life_area`; `area` on add/edit habit and goals (shared code: `src/tools/lifeAreas.ts`)
- **Memos:** `read_memos`, `create_memo`, `edit_memo`, `delete_memo` (`isLife: true` for Life memos)
- **Quotes (D134):** `read_quotes` (filter by `collection`, `search`), `add_quote` (`collection` by name or id, any case; an unknown name creates it), `edit_quote`, `delete_quote`, `read_quote_collections`, `set_quote_collection` (add, rename, recolour), `delete_quote_collection` (`quotes: "move"` to Unsorted, the default, or `"delete"`), `quote_of_the_day` (the Daily Gist's pick: same all day, optional `collection`)
- **Coins:** `read_coins`, `add_coins_entry`, `delete_coins_entry`, `set_coins_target`
- **Other:** `set_currency`, `navigate_app` (has no effect here, since the server has no UI)

**Tick times (D150):** every tick (`toggle_habit_log`, `toggle_habit_bundle`, `toggle_habit_step` completing a habit, `stop_timer`, `add_timelog` / `log_partial_progress` reaching the plan, `auto_fill_habit`, `add_journal_entry` ticking the journal habit) saves `routine.doneAt[date][habitId]` = the ISO time it was ticked; an untick removes it; a habit already done keeps its first time. `read_state` gives each habit ticked today `doneAt: {time: "HH:MM" (24 h, the server's local time), iso}` (not the whole history: it grows every day and would cost tokens on every read; it stays in the file); `read_daily_gist` (any `date`) gives each done habit the same `doneAt`; `get_daily_summary` (any `date`) adds `habits.doneOrder` (every habit ticked that day, in tick order, with time). A tick marked on another day than the habit's (a backfill, a late tick) also carries `markedOn: "YYYY-MM-DD"`. Ticks before 2026-12-24 have no time; an Undo never invents one. Public Mode (whatchadoin_ai) sees ticks and times of public habits only.

`read_state`'s `walletTotalRemaining` is the app's wallet total, by the same helper (D144): open costed life and money goals plus the active routine's costed routine goals (routine goals are routine bound).

`read_state` also returns `goalRescan` (`lastRescanAt`, `doNotReAdd`, `added`): whatchadoin_ai's goal rescan bookkeeping (design log D23-D32, D129). The rescan itself, the vault tools (`vault_*`), `capture_note`, `edit_note` and `undo_note_change` belong to whatchadoin_ai inside the app, not to this server (`src/features/ai/agentTools.ts`).

---

## Optional Gist sync

If `.sync_config.json` (repo root) or `WHATCHADOIN_GIST_TOKEN` + `WHATCHADOIN_GIST_ID` are set, the server pulls a newer Gist copy on start and pushes changes in 2-minute batches. `--no-sync` turns this off.
