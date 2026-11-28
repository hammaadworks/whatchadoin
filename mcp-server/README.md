# whatchadoin MCP Server

A high-performance, native **Model Context Protocol (MCP)** server for **whatchadoin**, connecting your habits, routines, schedule, goals, counters, and timelogs directly to **Antigravity CLI** and **Claude Code**.

---

## ⚡ Direct Code Reuse Architecture

Unlike browser-restricted **WebMCP** (`navigator.modelContext` / `use-webmcp-tool`), this server runs as a system-level MCP service communicating over JSON-RPC 2.0 (stdio), giving terminal-based AI agents full 2-way read and write access to your habit tracker without requiring an open browser tab.

```
+-------------------------------------------------------------+
|   Antigravity CLI / Claude Code (Terminal AI Agents)        |
+-------------------------------------------------------------+
                              |
                     JSON-RPC 2.0 (stdio)
                              |
                              v
+-------------------------------------------------------------+
|                 whatchadoin-mcp Server                      |
|                                                             |
|  * Reuses 60 tools directly from:                           |
|    src/features/ai/toolDefinitions.ts                       |
|  * Reuses time/duration parsers from:                       |
|    src/utils.ts (parseDuration, formatMinutes, etc.)        |
|  * Atomic State Store & Sync:                               |
|    routine.json (Single Source of Truth)                    |
+-------------------------------------------------------------+
```

---

## 🚀 Registered Tools (61 Total)

### 1. Habit Engine Superpowers
- `read_lagging`: Pinpoints the oldest uncompleted date and required duration for single-day focus (supports global focus or habit-specific scope).
- `auto_fill_habit`: Multi-routine chronological backfill with surplus cascading (e.g., logging 2 hours backfills missed days across routines).
- `log_partial_progress`: Logs partial progress (minutes or counts), updating habit progress, timelogs, and matching counters simultaneously.
- `get_daily_summary`: **New Superpower Tool!** Delivers a complete daily briefing in one shot: habit completion rate, completed & pending habits, pending quick tasks, counter progress vs targets, and a motivational quote.

### 2. Routine & Schedule Management
- `read_state`: Returns full state (routines, goals, habits, quick tasks, counters, coins, milestones).
- `read_schedule`: Returns weekly schedule (Monday–Sunday) with templates, scheduled time blocks, and habit bank.
- `create_routine`, `switch_routine`, `edit_routine`, `delete_routine`.
- `create_template`, `edit_template`, `delete_template`, `map_template_to_day`.
- `schedule_myday_block`: Schedules blocks with day resolution, shared template uncoupling, and overlap detection.
- `move_block`, `delete_myday_block`.

### 3. Habit & Goal Bank
- `add_habit`, `edit_habit`, `delete_habit`, `toggle_habit_log`.
- `add_life_goal`, `add_routine_goal`, `add_money_goal`, `edit_goal`, `delete_goal`, `toggle_goal`.
- `read_habit_bundles`, `toggle_habit_bundle`.

### 4. Quick Tasks & Inbox
- `read_quick_tasks`: Lists all inbox tasks with completion breakdown.
- `add_quick_task`, `toggle_quick_task`, `delete_quick_task`, `clear_completed_tasks`.

### 5. Counters & Milestones
- `read_counters`: Reads counters with cadence, today count, backlog, and targets.
- `update_counter`: Increment/decrement counter and record event.
- `reset_counter`, `add_counter`, `delete_counter`.
- `read_milestones`, `set_milestone`, `delete_milestone`.

### 6. Timelogs, Plans, Quotes, Coins & Dispatch
- `read_timelogs`, `add_timelog`, `delete_timelog`.
- `read_plans`, `create_plan`, `edit_plan`, `delete_plan`.
- `read_quotes`, `add_quote`, `delete_quote`.
- `read_coins`, `add_coins_entry`, `delete_coins_entry`, `set_coins_target`.
- `read_dispatch`, `toggle_dispatch_slot`, `add_dispatch_slot`.
- `set_currency`, `navigate_app`.

---

## 🛠️ Configuration & Usage

### 1. Antigravity CLI
Configured in `.agents/mcp_config.json`:
```json
{
  "mcpServers": {
    "whatchadoin": {
      "command": "node",
      "args": [
        "--experimental-strip-types",
        "/Users/alhamdulillah/codespace/habits/whatchadoin/mcp-server/index.ts"
      ]
    }
  }
}
```

### 2. Claude Code
Configured in `.mcp.json` or added via command:
```bash
claude mcp add whatchadoin node --experimental-strip-types /Users/alhamdulillah/codespace/habits/whatchadoin/mcp-server/index.ts
```

### 3. Manual Test Run
You can test the server anytime:
```bash
node --experimental-strip-types habits/whatchadoin/mcp-server/index.ts
```
Send:
```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_daily_summary","arguments":{}}}
```
