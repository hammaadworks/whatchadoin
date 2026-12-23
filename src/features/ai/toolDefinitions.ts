/** `area` on add/edit habit and goals (one text for six tools; rule in src/tools/lifeAreas.ts applyColourChoice). */
const AREA_PARAM = { type: "string", description: "Life area (name or id from read_life_areas): the item shows the area's colour. '' = Auto (no area, no own colour). Prefer an area over a colour; never invent a colour outside the user's areas." };

export interface ToolDefinition {
    type: "function";
    function: {
        name: string;
        description: string;
        parameters: {
            type: "object";
            properties: Record<string, unknown>;
            required?: string[];
        };
    };
}

const BASE_DEFINITIONS: ToolDefinition[] = [
    {
        type: "function",
        function: {
            name: "navigate_app",
            description: "Changes the active views/tabs in the main application UI.",
            parameters: {
                type: "object",
                properties: {
                    centerTab: { type: "string", enum: ["tasks", "myday", "calendar", "memo", "coins", "counters"], description: "Main center view: tasks, myday, calendar, memos, coins, counters" },
                    leftTab: { type: "string", enum: ["life", "money", "routine", "habits"], description: "Left sidebar view: life, money, routine, habits" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "create_routine",
            description: "Creates a new top-level Routine (with name, optional start/end dates, and description) and sets it as active.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Name of the new Routine (e.g. 'Routine 1', 'Summer Sprint')" },
                    desc: { type: "string", description: "Optional description of the routine" },
                    start: { type: "string", description: "Optional start date (YYYY-MM-DD)" },
                    end: { type: "string", description: "Optional end date (YYYY-MM-DD)" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "switch_routine",
            description: "Switches the active Routine to another existing Routine by routineId. Archived routines must be restored first (archive_routine with archived: false).",
            parameters: {
                type: "object",
                properties: {
                    routineId: { type: "string", description: "ID of the routine to switch to" }
                },
                required: ["routineId"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_life_goal",
            description: "Adds a new high-level life goal to the Life tab.",
            parameters: {
                type: "object",
                properties: {
                    noteLink: { type: "string", description: "Vault-relative path of the note that holds this goal's why and plan, e.g. 'wiki/goals/Hajj.md' ('' unlinks). The app keeps status and amounts; the note keeps the story: never copy one into the other." },
                    name: { type: "string", description: "Name of the life goal" },
                    desc: { type: "string", description: "Optional description of the life goal" },
                    area: AREA_PARAM,
                    color: { type: "string", description: "Optional color code (e.g. #3498db)" },
                    cost: { type: "number", description: "Optional target amount or cost" },
                    isPublic: { type: "boolean", description: "Whether this goal is visible in Public Mode (default false)" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_routine_goal",
            description: "Adds a new routine goal/project for the current active routine.",
            parameters: {
                type: "object",
                properties: {
                    noteLink: { type: "string", description: "Vault-relative path of the note that holds this goal's why and plan, e.g. 'wiki/goals/Hajj.md' ('' unlinks). The app keeps status and amounts; the note keeps the story: never copy one into the other." },
                    name: { type: "string", description: "Name of the routine goal" },
                    desc: { type: "string", description: "Description of the routine goal" },
                    area: AREA_PARAM,
                    color: { type: "string", description: "Optional color code (e.g. #3498db)" },
                    duration: { type: "string", description: "Estimated duration (e.g. '45 min')" },
                    cost: { type: "number", description: "Target amount or cost" },
                    linkedLifeGoalId: { type: "string", description: "Optional ID of a Life Goal to link to" },
                    isPublic: { type: "boolean", description: "Whether this goal is visible in Public Mode (default false)" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_money_goal",
            description: "Adds a financial goal with cost to the Money tab.",
            parameters: {
                type: "object",
                properties: {
                    noteLink: { type: "string", description: "Vault-relative path of the note that holds this goal's why and plan, e.g. 'wiki/goals/Hajj.md' ('' unlinks). The app keeps status and amounts; the note keeps the story: never copy one into the other." },
                    name: { type: "string", description: "The name of the money goal" },
                    cost: { type: "number", description: "Target financial amount or cost" },
                    desc: { type: "string", description: "Optional description or note" },
                    area: AREA_PARAM,
                    color: { type: "string", description: "Optional hex color code (e.g. #8AC926)" },
                    isPublic: { type: "boolean", description: "Whether this goal is visible in Public Mode (default false)" }
                },
                required: ["name", "cost"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_habit",
            description: "Adds an atomic recurring habit to the Habits bank in the active routine. Note: Habits should always be created here first before being scheduled on templates or timelines, so color and goal links are preserved.",
            parameters: {
                type: "object",
                properties: {
                    startDate: { type: "string", description: "First day the habit counts (YYYY-MM-DD). Default today, so a habit added mid-routine is never \"missed\" before it existed." },
                    days: { type: "array", items: { type: "string" }, description: "Weekdays this habit belongs to, e.g. [\"Monday\", \"Thursday\"], or [\"all\"]. Mapped to the routine's day templates; the habit list, calendar and Daily Gist then show it only on those days." },
                    templateIds: { type: "array", items: { type: "string" }, description: "Day templates (ids or names) this habit belongs to, or [\"all\"]. Use either days or templateIds." },
                    name: { type: "string", description: "The name of the habit" },
                    desc: { type: "string", description: "Optional description of the habit. Steps only, no times. Rules (docs/HABIT_DESCRIPTION.md): a step to tick = \"1. [ ] Text\"; a note link = \"[[Note]]\"; on a step, \"+34 @Face-Zikr/SubhanAllah\" adds 34 to that counter item when ticked (names as read_counters lists them, spaces as hyphens). A bare '@Workout' (no number) is a shortcut chip that opens that counter and adds nothing. Add counter links only when the user asks." },
                    area: AREA_PARAM,
                    color: { type: "string", description: "Optional hex color code (e.g. #3498db). If omitted and linked to a goal, inherits goal color." },
                    duration: { type: "string", description: "Duration of the habit (e.g. '15 min', '30m', or minutes)" },
                    time: { type: "string", description: "Optional duration string (e.g. '15m', '1:15')" },
                    type: { type: "string", enum: ["daily", "weekly"], description: "Whether it is a daily or weekly habit" },
                    linkedRoutineGoalId: { type: "string", description: "Optional ID of a Routine Goal to link to" },
                    linkedLifeGoalId: { type: "string", description: "Optional ID of a Life Goal to link to" },
                    linkedMoneyGoalId: { type: "string", description: "Optional ID of a Money Goal to link to" },
                    isPublic: { type: "boolean", description: "Whether this habit is visible in Public Mode (default false: new habits start private, D108)" },
                    trackTime: { type: "boolean", description: "Track time (default false): after a tick, ask how long; the day's minutes (timer, logged time) add up (planned vs actual). Turn on only for habits where minutes matter (e.g. Focused Work, Boxing)." },
                    autoDone: { type: "boolean", description: "Tick it for me when the time is done (only with trackTime): the habit ticks itself once the day's timed minutes reach its planned length (e.g. Reading 30 min, timed in two sittings). Off (default) = minutes are logged and only a tick marks it done (e.g. a 5 km run: done at 5 km, however long it takes)." },
                    tags: { type: "array", items: { type: "string" }, description: "Optional lowercase tags for search, e.g. [\"asr\"] (the salah slot it sits in)." }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "create_template",
            description: "Creates a new daily template (e.g. 'Workday', 'Weekend') inside the active routine.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Name for the new daily template" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_template",
            description: "Edits an existing daily template's name inside the active routine.",
            parameters: {
                type: "object",
                properties: {
                    templateId: { type: "string", description: "ID of the template to edit" },
                    name: { type: "string", description: "New name for the template" }
                },
                required: ["templateId", "name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "schedule_myday_block",
            description: "Schedules a habit or custom block onto a specific day of the week or template in the active routine. A habit's block shows the habit's name, colour and Public switch (one source: the habit).",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Name of the block or habit to schedule" },
                    startTime: { type: "string", description: "Start time (e.g. '9am', '14:00', '2:30 PM', or minutes from midnight)" },
                    duration: { type: "string", description: "Duration in minutes or string (e.g. 60, '45m', '1h')" },
                    day: { type: "string", description: "Optional day of the week (e.g. 'Monday', 'Wednesday') to schedule on" },
                    templateId: { type: "string", description: "Optional template ID to schedule on" },
                    color: { type: "string", description: "Hex colour (e.g. #3498db) for a custom block only. A habit's block always shows the habit's colour: change it with edit_habit." }
                },
                required: ["name", "startTime", "duration"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "move_block",
            description: "Moves a scheduled block or habit from one day/time to another (e.g. 'move habit1 from monday 2pm to wed 3pm'). Uncouples shared templates, auto-creates day templates, and detects collisions.",
            parameters: {
                type: "object",
                properties: {
                    habitName: { type: "string", description: "Name, task, or ID of the habit or scheduled block to move" },
                    toTime: { type: "string", description: "Target start time on the schedule (e.g. '3pm', '15:00', '3:30 PM')" },
                    toDay: { type: "string", description: "Target day of the week (e.g. 'Wednesday', 'Monday'). If omitted, moves within the same day/template." },
                    fromDay: { type: "string", description: "Optional source day of the week (e.g. 'Monday') where the block is currently scheduled" },
                    fromTime: { type: "string", description: "Optional source time (e.g. '2pm', '14:00') to disambiguate if multiple blocks share the same habit name" },
                    fromTemplateId: { type: "string", description: "Optional source template ID" },
                    toTemplateId: { type: "string", description: "Optional target template ID" },
                    duration: { type: "string", description: "Optional new duration (e.g. '45m', '1h', 45)" }
                },
                required: ["habitName", "toTime"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_myday_block",
            description: "Deletes a scheduled block from a specific day of the week or template. Uncouples shared templates so only the targeted day is modified.",
            parameters: {
                type: "object",
                properties: {
                    blockName: { type: "string", description: "Name, task, or ID of the block to delete" },
                    day: { type: "string", description: "Optional day of the week (e.g. 'Monday') where the block is scheduled" },
                    templateId: { type: "string", description: "Optional template ID where the block is scheduled" }
                },
                required: ["blockName"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "map_template_to_day",
            description: "Assigns a daily template to a specific day of the week in the active routine Weekly Schedule.",
            parameters: {
                type: "object",
                properties: {
                    day: {
                        type: "string",
                        enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
                        description: "Day of the week"
                    },
                    templateId: { type: "string", description: "ID of the template to assign to this day" }
                },
                required: ["day", "templateId"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_quick_task",
            description: "Adds a new task to the quick tasks inbox.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "The name of the task" },
                    isPublic: { type: "boolean", description: "Whether this task is visible in Public Mode (default false: new tasks start private, D108)" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_quick_tasks",
            description: "Reads all quick tasks from the quick tasks inbox.",
            parameters: {
                type: "object",
                properties: {}
            }
        }
    },
    {
        type: "function",
        function: {
            name: "create_memo",
            description: "Creates a new memo/document in the Memo tab.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Name of the memo" },
                    content: { type: "string", description: "Markdown content for the memo body" },
                    isLife: { type: "boolean", description: "If true, stores it in Life memos instead of the active Routine (default false)" }
                },
                required: ["name", "content"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_memos",
            description: "Reads all memo documents for both the active routine and global life memos.",
            parameters: {
                type: "object",
                properties: {}
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_schedule",
            description: "Reads the entire weekly schedule, day templates, habits, and routine goals.",
            parameters: {
                type: "object",
                properties: {}
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_state",
            description: "Reads comprehensive app state including all routines, goals, and active context. dailyLogs = date -> habitId -> done; each habit ticked today carries doneAt {time: 24 h local HH:MM, iso} (ticks from 2026-12-24 on; other days: get_daily_summary or read_daily_gist with a date).",
            parameters: {
                type: "object",
                properties: {}
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_quotes",
            description: "Reads the user's saved quotes (lines that move them), with each quote's collection (Unsorted when none) and the collections with counts. Filter by collection or search words.",
            parameters: {
                type: "object",
                properties: {
                    collection: { type: "string", description: "Only this collection (name or id, any case); \"Unsorted\" = quotes without one." },
                    search: { type: "string", description: "Words to find in the quote text or author." }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_quote",
            description: "Saves a quote the user wants to keep (\"save this to Life\"). Naming a collection that does not exist yet creates it, because the user named it. Quotes start private (Public Mode shows public ones only).",
            parameters: {
                type: "object",
                properties: {
                    text: { type: "string", description: "The quote text" },
                    author: { type: "string", description: "Who said it (optional)" },
                    collection: { type: "string", description: "Collection name or id (any case: \"life\" finds \"Life\"). \"Unsorted\" or \"\" = no collection." },
                    isPublic: { type: "boolean", description: "Show it in Public Mode (default false)." }
                },
                required: ["text"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_quote",
            description: "Changes a saved quote: its text, author, collection or Public switch. Find it by quoteId, or by its current text in `quote`.",
            parameters: {
                type: "object",
                properties: {
                    quoteId: { type: "string", description: "ID of the quote (from read_quotes)" },
                    quote: { type: "string", description: "The quote's current text (or a part only it contains), when quoteId is not known" },
                    text: { type: "string", description: "New text" },
                    author: { type: "string", description: "New author; \"\" removes it" },
                    collection: { type: "string", description: "Move it to this collection; a new name creates it. " + "Collection name or id (any case: \"life\" finds \"Life\"). \"Unsorted\" or \"\" = no collection." },
                    isPublic: { type: "boolean", description: "Public Mode switch" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_quote_collections",
            description: "Lists the user's quote collections (folders such as Life or Motivation) with how many quotes each holds, plus Unsorted.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "set_quote_collection",
            description: "Adds a quote collection, or renames or recolours one (found by collectionId, or by its current name in `name`).",
            parameters: {
                type: "object",
                properties: {
                    collectionId: { type: "string", description: "ID of the collection to change" },
                    name: { type: "string", description: "Name of a new collection, or the current name of the one to change" },
                    newName: { type: "string", description: "Rename to this" },
                    color: { type: "string", description: "A hex colour such as #6A4C93; \"\" removes it" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_quote_collection",
            description: "Deletes a quote collection. Its quotes move to Unsorted (quotes: \"move\", the default) or are deleted with it (quotes: \"delete\"; ask the user first).",
            parameters: {
                type: "object",
                properties: {
                    collectionId: { type: "string", description: "ID of the collection" },
                    collection: { type: "string", description: "Its name, when the id is not known" },
                    quotes: { type: "string", enum: ["move", "delete"], description: "What happens to its quotes (default move)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "quote_of_the_day",
            description: "Today's quote, as the Daily Gist shows it: the same one all day on every device. Optionally from one collection (\"read me a quote from Motivation\").",
            parameters: {
                type: "object",
                properties: {
                    date: { type: "string", description: "YYYY-MM-DD (default today)" },
                    collection: { type: "string", description: "Pick from this collection only (name or id); absent = all quotes." }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_coins",
            description: "Reads the Coins earnings ledger as an analysis: month-by-month series (paid / ₹0 / missing), totals per year and per source, missing months, streaks, last 12 months, best month, and this month/year against the target. Pass includeEntries for the raw rows.",
            parameters: {
                type: "object",
                properties: {
                    includeEntries: { type: "boolean", description: "Whether to include raw log entries" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_coins_entry",
            description: "Adds an earnings entry to the Coins earnings ledger.",
            parameters: {
                type: "object",
                properties: {
                    year: { type: "number", description: "Year (e.g. 2026)" },
                    month: { type: "number", description: "Month 1-12" },
                    amount: { type: "number", description: "Amount earned" },
                    source: { type: "string", description: "Income source category" },
                    notes: { type: "string", description: "Optional notes" }
                },
                required: ["year", "month", "amount", "source"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "toggle_quick_task",
            description: "Marks a quick task/todo complete or incomplete (toggles if completed not specified).",
            parameters: {
                type: "object",
                properties: {
                    taskId: { type: "string", description: "ID of the task to toggle" },
                    name: { type: "string", description: "Name of the task to toggle if taskId not known" },
                    completed: { type: "boolean", description: "Explicit completion status (true for done, false for active). Inverts current state if omitted." }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_quick_task",
            description: "Deletes a task from the quick tasks inbox.",
            parameters: {
                type: "object",
                properties: {
                    taskId: { type: "string", description: "ID of the task to delete" },
                    name: { type: "string", description: "Name of the task to delete if taskId not known" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "clear_completed_tasks",
            description: "Deletes all completed quick tasks from the inbox.",
            parameters: {
                type: "object",
                properties: {}
            }
        }
    },
    {
        type: "function",
        function: {
            name: "toggle_goal",
            description: "Marks a goal complete or incomplete across routine, life, or money goals.",
            parameters: {
                type: "object",
                properties: {
                    goalId: { type: "string", description: "ID of the goal to toggle" },
                    name: { type: "string", description: "Name of the goal if goalId not known" },
                    type: { type: "string", enum: ["routine", "life", "money", "any"], description: "Goal category to look in (default 'any')" },
                    completed: { type: "boolean", description: "Explicit completion status (true/false). Inverts current state if omitted." }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_goal",
            description: "Deletes a goal from routine goals, life goals, or money goals.",
            parameters: {
                type: "object",
                properties: {
                    goalId: { type: "string", description: "ID of the goal to delete" },
                    name: { type: "string", description: "Name of the goal to delete if goalId not known" },
                    type: { type: "string", enum: ["routine", "life", "money", "any"], description: "Goal category (default 'any')" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_goal",
            description: "Edits an existing goal's name, cost, description, or color.",
            parameters: {
                type: "object",
                properties: {
                    noteLink: { type: "string", description: "Vault-relative path of the note that holds this goal's why and plan, e.g. 'wiki/goals/Hajj.md' ('' unlinks). The app keeps status and amounts; the note keeps the story: never copy one into the other." },
                    goalId: { type: "string", description: "ID of the goal to edit" },
                    name: { type: "string", description: "Current name of the goal to find" },
                    newName: { type: "string", description: "New name for the goal" },
                    cost: { type: "number", description: "New cost/target amount" },
                    desc: { type: "string", description: "New description" },
                    area: AREA_PARAM,
                    color: { type: "string", description: "New hex color code" },
                    type: { type: "string", enum: ["routine", "life", "money", "any"], description: "Goal category (default 'any')" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_habit",
            description: "Deletes a habit from the Habits bank in the active routine.",
            parameters: {
                type: "object",
                properties: {
                    habitId: { type: "string", description: "ID of the habit to delete" },
                    name: { type: "string", description: "Name of the habit to delete" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_habit",
            description: "Edits an existing habit's name, duration, description, color, type, carry-over, Public Mode, tags, days or start date in the active routine.",
            parameters: {
                type: "object",
                properties: {
                    startDate: { type: "string", description: "First day the habit counts (YYYY-MM-DD); days before it are never missed. Empty string = from the routine's start." },
                    days: { type: "array", items: { type: "string" }, description: "Weekdays this habit belongs to, e.g. [\"Monday\", \"Thursday\"], or [\"all\"]. Mapped to the routine's day templates; the habit list, calendar and Daily Gist then show it only on those days." },
                    templateIds: { type: "array", items: { type: "string" }, description: "Day templates (ids or names) this habit belongs to, or [\"all\"]. Use either days or templateIds." },
                    habitId: { type: "string", description: "ID of the habit to edit" },
                    name: { type: "string", description: "Current name of the habit" },
                    newName: { type: "string", description: "New name for the habit" },
                    duration: { type: "string", description: "New duration (e.g. '30m', '1h', 45)" },
                    time: { type: "string", description: "New time display string" },
                    desc: { type: "string", description: "New description (replaces it). Steps only, no times. Rules (docs/HABIT_DESCRIPTION.md): a step to tick = \"1. [ ] Text\"; a note link = \"[[Note]]\"; on a step, \"+34 @Face-Zikr/SubhanAllah\" adds 34 to that counter item when ticked (names as read_counters lists them, spaces as hyphens). A bare '@Workout' (no number) is a shortcut chip that opens that counter and adds nothing. Add counter links only when the user asks." },
                    area: AREA_PARAM,
                    color: { type: "string", description: "New hex color code" },
                    type: { type: "string", enum: ["daily", "weekly"], description: "Whether daily or weekly habit" },
                    carryOver: { type: "boolean", description: "Whether a missed day carries over to the Daily Gist until done (default true). Set false for time-bound habits that cannot be made up (e.g. Tahajjud, Fajr in the masjid)." },
                    trackTime: { type: "boolean", description: "Track time (default false): after a tick, ask how long; the day's minutes (timer, logged time) add up (planned vs actual). Turn on only for habits where minutes matter (e.g. Focused Work, Boxing)." },
                    autoDone: { type: "boolean", description: "Tick it for me when the time is done (only with trackTime): the habit ticks itself once the day's timed minutes reach its planned length (e.g. Reading 30 min, timed in two sittings). Off (default) = minutes are logged and only a tick marks it done (e.g. a 5 km run: done at 5 km, however long it takes)." },
                    tags: { type: "array", items: { type: "string" }, description: "Replaces the habit's tags, e.g. [\"asr\"]; [] clears them." },
                    isPublic: { type: "boolean", description: "Whether this habit is visible in Public Mode (its blocks follow it)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "toggle_habit_log",
            description: "Checks or unchecks a habit for a given date in the daily log (defaults to today). A tick saves when it was ticked (doneAt, now; a habit already done keeps its first time), an untick removes it. A habit with description steps ticks or unticks all its steps too, and their counter links (+34 @Counter/Item) add or take back their amounts.",
            parameters: {
                type: "object",
                properties: {
                    habitId: { type: "string", description: "ID of the habit" },
                    name: { type: "string", description: "Name of the habit" },
                    date: { type: "string", description: "Date string in YYYY-MM-DD format (defaults to today)" },
                    completed: { type: "boolean", description: "Explicit completion status (true/false). Inverts current state if omitted." },
                    late: { type: "boolean", description: "Marks a missed past day done late (the Daily Gist's carried-over days)." },
                    instances: { type: "object", description: "App use: a habit planned in several blocks, block key -> done, or the ISO time it was ticked (the habit is ticked only when its done state changes)." },
                    at: { type: "string", description: "App use (Undo): the ISO time the habit was first ticked, put back instead of now." }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "toggle_habit_step",
            description: "Ticks or unticks one step of a habit's description (a '1. [ ]' line) for a date (defaults to today). The step's counter links add or take back their amounts; when every step is ticked the habit is done, and unticking a step unticks the habit.",
            parameters: {
                type: "object",
                properties: {
                    habitId: { type: "string", description: "ID of the habit" },
                    name: { type: "string", description: "Name of the habit" },
                    step: { type: "string", description: "The step's text, or its number as a string (\"1\" = first step)" },
                    date: { type: "string", description: "YYYY-MM-DD (defaults to today)" },
                    completed: { type: "boolean", description: "true = tick, false = untick; flips when omitted" }
                },
                required: ["step"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_template",
            description: "Deletes a daily template from the active routine.",
            parameters: {
                type: "object",
                properties: {
                    templateId: { type: "string", description: "ID of the template to delete" },
                    name: { type: "string", description: "Name of the template to delete" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_routine",
            description: "Edits routine metadata (name, description, start date, end date) and its Daily Gist settings. Defaults to active routine.",
            parameters: {
                type: "object",
                properties: {
                    routineId: { type: "string", description: "Optional routine ID (defaults to active routine)" },
                    name: { type: "string", description: "New name for the routine" },
                    desc: { type: "string", description: "New description for the routine" },
                    start: { type: "string", description: "New start date (YYYY-MM-DD)" },
                    end: { type: "string", description: "New end date (YYYY-MM-DD)" },
                    journalHabitId: { type: "string", description: "Daily Gist: id of the habit that saving the journal ticks (e.g. 'td-night-journal'); empty string clears it" },
                    gistCounterIds: { type: "array", items: { type: "string" }, description: "Daily Gist: ids of the counters shown in the gist; empty list = show the daily counters" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_routine",
            description: "Permanently deletes an ARCHIVED routine by routineId or name. An active routine must be archived first (archive_routine). Ask the user before deleting.",
            parameters: {
                type: "object",
                properties: {
                    routineId: { type: "string", description: "ID of the routine to delete" },
                    name: { type: "string", description: "Name of the routine to delete" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "archive_routine",
            description: "Archives a routine (hides it from the routine picker, keeps all its data) or restores it with archived: false. Archiving the active routine switches to another active one; the last active routine cannot be archived.",
            parameters: {
                type: "object",
                properties: {
                    routineId: { type: "string", description: "ID of the routine" },
                    name: { type: "string", description: "Name of the routine" },
                    archived: { type: "boolean", description: "true (default) archives; false restores" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_memo",
            description: "Edits the name or markdown content of an existing memo document.",
            parameters: {
                type: "object",
                properties: {
                    memoId: { type: "string", description: "ID of the memo to edit" },
                    name: { type: "string", description: "Current name of the memo to find" },
                    newName: { type: "string", description: "New name for the memo" },
                    content: { type: "string", description: "New markdown content for the memo body" },
                    isLife: { type: "boolean", description: "Whether to look in Life memos (true) or Routine memos (false)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_memo",
            description: "Deletes a memo document by ID or name.",
            parameters: {
                type: "object",
                properties: {
                    memoId: { type: "string", description: "ID of the memo to delete" },
                    name: { type: "string", description: "Name of the memo to delete" },
                    isLife: { type: "boolean", description: "Whether the memo is in Life memos (true) or Routine memos (false)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_quote",
            description: "Deletes a saved quote by ID or by its text (exact, or a part only one quote contains).",
            parameters: {
                type: "object",
                properties: {
                    quoteId: { type: "string", description: "ID of the quote to delete" },
                    text: { type: "string", description: "Quote text to find and delete" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_coins_entry",
            description: "Deletes an earnings record from the Coins earnings ledger.",
            parameters: {
                type: "object",
                properties: {
                    entryId: { type: "string", description: "ID of the entry to delete" },
                    year: { type: "number", description: "Year of the entry" },
                    month: { type: "number", description: "Month (1-12) of the entry" },
                    source: { type: "string", description: "Income source of the entry" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "set_coins_target",
            description: "Sets the annual financial target amount for a given year in Coins.",
            parameters: {
                type: "object",
                properties: {
                    year: { type: "number", description: "Target year (e.g. 2026)" },
                    target: { type: "number", description: "Annual target earnings amount" }
                },
                required: ["year", "target"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_counters",
            description: "Reads all counters: period (cadence), how entries add up (measure), aim (goal), this period's value, target and carried over; for 'beat last' counters thisPeriod, lastPeriod (the bar), growthPercent, record (the PR: best closed period ever; newRecord when this period is above it) and per item its value/bar/beaten/record instead of a target; startsOn while a counter's start day is ahead.",
            parameters: {
                type: "object",
                properties: {}
            }
        }
    },
    {
        type: "function",
        function: {
            name: "update_counter",
            description: "Records an increment or decrement (delta) on a counter by ID or name. On a counter that keeps the best or latest entry, delta is one entry (e.g. 8 = a set of 8 pull-ups, 79.5 = a weigh-in) and a negative delta takes one entry of that size off; give item when it has items.",
            parameters: {
                type: "object",
                properties: {
                    counterId: { type: "string", description: "ID of the counter" },
                    name: { type: "string", description: "Name of the counter" },
                    delta: { type: "number", description: "Amount to add or subtract (e.g. 1, -1, 5, 25)" },
                    why: { type: "string", description: "Optional note or reason for the log event" },
                    item: { type: "string", description: "For an umbrella counter whose items are counted in any order (e.g. Workout, Calisthenics): the item name or its 1-based number, e.g. 'Pushups'. Required on best/latest counters with items. Leave out for in-order counters (e.g. Face Zikr), where taps fill the current item." }
                },
                required: ["delta"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "reset_counter",
            description: "Resets today's count for a counter to zero, or with clearBacklog clears only its carried-over amount.",
            parameters: {
                type: "object",
                properties: {
                    counterId: { type: "string", description: "ID of the counter" },
                    name: { type: "string", description: "Name of the counter" },
                    clearBacklog: { type: "boolean", description: "true = clear only the carried-over amount from past days (backlog to 0); today's count is kept" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_counter",
            description: "Creates a new counter: how entries add up (measure), when it starts fresh (cadence) and what counts as winning (goal: reach a target, stay under a limit, or beat last period, e.g. most pull-ups in one set this week must beat last week's, or sales this month must beat last month's). A life counter by default; give routines (and templates) for a routine counter, e.g. Surah al-Kahf on the Jumuah template. Private unless isPublic.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Name of the counter" },
                    cadence: { type: "string", enum: ["daily", "weekly", "monthly", "yearly", "total"], description: "When it starts fresh: every day (default), week (from the 'Week starts on' day, Sunday by default), calendar month, calendar year, or never ('total')" },
                    measure: { type: "string", enum: ["total", "best", "latest"], description: "How entries count: 'total' adds them up (default); 'best' keeps only the best single entry of the period (most push-ups in one set); 'latest' keeps the last entry (body weight)" },
                    goal: { type: "string", enum: ["reach", "stay under", "beat last"], description: "What counts as winning: 'reach' a target (default), 'stay under' a limit (e.g. scrolling), or 'beat last' period (no fixed target; this period's value must be more than the last one's; needs a period, not 'total')" },
                    isNegative: { type: "boolean", description: "Older way to say goal 'stay under'" },
                    targetCount: { type: "number", description: "Target (or limit) count (default 100; not used with goal 'beat last')" },
                    unit: { type: "string", description: "Measurement unit (e.g. 'reps', 'pages', 'km', default 'reps')" },
                    step: { type: "number", description: "Default increment step size (default 1)" },
                    color: { type: "string", description: "Optional hex color code" },
                    notes: { type: "string", description: "Optional notes" },
                    steps: { type: "array", items: { type: "string" }, description: "Optional named steps done in order, each with its own count, written 'Name x100' (no count = 1). Taps fill the current step, then the next (e.g. 100 SubhanAllah, then 100 Alhamdulillah). The target becomes the sum of the step counts. Add '+N' for an item's tap size (e.g. 'Pushups x52 +4') and '[unit]' for an item's own unit when it differs from the counter's (e.g. 'Dead hang x30 [sec]'). End with an http(s) link for the item's demo, e.g. an exercise animation ('Pull-ups x10 https://example.com/pull-up.gif')." },
                    stepOrder: { type: "string", enum: ["in order", "any"], description: "With steps: 'in order' (default; finish one item, then the next, e.g. dhikr) or 'any' (each item counted on its own, e.g. a workout)." },
                    routines: { type: "array", items: { type: "string" }, description: "Routine names or ids this counter belongs to (a routine counter: shown, and adding its target, only while one of them is active and inside its dates). Empty or ['life'] = a life counter, every day in every routine (default)." },
                    templates: { type: "array", items: { type: "string" }, description: "Template names or ids (of those routines) the counter is limited to, e.g. ['Jumuah']: on other days it sits in the Other templates fold and adds no target. Empty or ['all'] = every day of the routine." },
                    startDate: { type: "string", description: "Starts on (YYYY-MM-DD): days before it add no target and carry nothing over, e.g. a fresh start next Sunday. Default today." },
                    isPublic: { type: "boolean", description: "Shown in Public Mode (default false: private, like every item)" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_counter",
            description: "Edits a counter's settings by ID or name: rename, unit, notes, color, step, cadence, how entries count (measure), aim (goal), named steps, routines/templates (life vs routine counter), start day or Public. Only the fields given change. To change the daily/weekly target with history, prefer the app's Change target.",
            parameters: {
                type: "object",
                properties: {
                    counterId: { type: "string", description: "ID of the counter" },
                    name: { type: "string", description: "Current name of the counter (used to find it when counterId is not given)" },
                    newName: { type: "string", description: "New name" },
                    cadence: { type: "string", enum: ["daily", "weekly", "monthly", "yearly", "total"], description: "When it starts fresh: day, week (from the 'Week starts on' day, Sunday by default), calendar month, calendar year, or never ('total')" },
                    measure: { type: "string", enum: ["total", "best", "latest"], description: "How entries count: 'total' adds them up, 'best' keeps the best single entry, 'latest' the last one. Switching keeps this period: a count becomes one entry." },
                    goal: { type: "string", enum: ["reach", "stay under", "beat last"], description: "What counts as winning: reach a target, stay under a limit, or beat last period (no fixed target)" },
                    targetCount: { type: "number", description: "New target (ignored when steps are set or with goal 'beat last')" },
                    unit: { type: "string", description: "New unit" },
                    step: { type: "number", description: "New tap step size" },
                    color: { type: "string", description: "New hex color" },
                    notes: { type: "string", description: "New notes; empty string clears them" },
                    isNegative: { type: "boolean", description: "Older way to set goal: true = stay under a limit, false = reach a target" },
                    steps: { type: "array", items: { type: "string" }, description: "Named steps done in order, 'Name x100' each (no count = 1), optional '+N' tap size, '[unit]' for an item's own unit (e.g. 'Dead hang x30 [sec]') and an http(s) demo link last (e.g. 'Pull-ups x10 https://example.com/pull-up.gif'); the target becomes their sum. An item named again without a unit or link keeps them. Empty array removes them" },
                    stepOrder: { type: "string", enum: ["in order", "any"], description: "How items are counted: 'in order' or 'any'. Today's progress is kept when switching." },
                    routines: { type: "array", items: { type: "string" }, description: "Routine names or ids this counter belongs to (a routine counter: shown, and adding its target, only while one of them is active and inside its dates). Empty or ['life'] = a life counter, every day in every routine (default)." },
                    templates: { type: "array", items: { type: "string" }, description: "Template names or ids (of those routines) the counter is limited to, e.g. ['Jumuah']: on other days it sits in the Other templates fold and adds no target. Empty or ['all'] = every day of the routine." },
                    startDate: { type: "string", description: "Starts on (YYYY-MM-DD): days before it add no target and carry nothing over; what is already carried over stays (reset_counter clearBacklog clears it). Empty string = counts every day. Not for never-reset (total) counters." },
                    isPublic: { type: "boolean", description: "Shown in Public Mode (default false: private, like every item)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_counter",
            description: "Deletes a counter by ID or name.",
            parameters: {
                type: "object",
                properties: {
                    counterId: { type: "string", description: "ID of the counter to delete" },
                    name: { type: "string", description: "Name of the counter to delete" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_milestones",
            description: "Reads calendar milestones and events across all dates or for a specific date.",
            parameters: {
                type: "object",
                properties: {
                    date: { type: "string", description: "Optional specific date (YYYY-MM-DD)" },
                    filter: { type: "string", description: "Optional text search query" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "set_milestone",
            description: "Adds or sets a milestone for a specific date (YYYY-MM-DD).",
            parameters: {
                type: "object",
                properties: {
                    date: { type: "string", description: "Target date in YYYY-MM-DD format" },
                    name: { type: "string", description: "Milestone title or content" },
                    tag: { type: "string", description: "Optional routine or goal tag (e.g. '100DREAM')" },
                    desc: { type: "string", description: "Optional description or notes" },
                    isPublic: { type: "boolean", description: "Visible in Public Mode (default false: milestones start private)" }
                },
                required: ["date", "name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_milestone",
            description: "Deletes a milestone on a specific calendar date (YYYY-MM-DD). By default from the global calendar; pass routineId to delete from that routine's own milestones (older routines keep theirs).",
            parameters: {
                type: "object",
                properties: {
                    date: { type: "string", description: "Target date in YYYY-MM-DD format" },
                    name: { type: "string", description: "Specific milestone name to remove (if omitted, clears date)" },
                    routineId: { type: "string", description: "Optional routine id: delete from that routine's milestones instead of the global calendar" }
                },
                required: ["date"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_timelogs",
            description: "Reads time entries in a date range (default: the last 30 days) with each entry's minutes and totals by client, day and week, the billable minutes and amount (only where a rate is set). An empty range says so plainly: nothing logged is not nothing done. With `habit`, also returns planned vs actual minutes (last 2 weeks; enoughData after 3 timed sessions).",
            parameters: {
                type: "object",
                properties: {
                    from: { type: "string", description: "First date, YYYY-MM-DD" },
                    to: { type: "string", description: "Last date, YYYY-MM-DD (default today)" },
                    date: { type: "string", description: "One day, YYYY-MM-DD (instead of from/to)" },
                    client: { type: "string", description: "Only this client" },
                    billable: { type: "boolean", description: "Only billable (true) or non-billable (false) entries" },
                    habit: { type: "string", description: "Only this habit (name or id); adds planned vs actual" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_timelog",
            description: "Logs a time RANGE (from-to), e.g. 'I doomscrolled 12:00-12:30', 'client call 3-4 pm', 'deep work 9-11'. Rule: a time range is always a time entry; a count (pushups, glasses) is a counter. A range that names a minutes counter (e.g. Doomscroll) links to it and is not counted twice. Private and not billable by default. Warns on overlaps and entries over 8 h; refuses end before start unless overnight.",
            parameters: {
                type: "object",
                properties: {
                    date: { type: "string", description: "YYYY-MM-DD (defaults to today)" },
                    start: { type: "string", description: "Start time, e.g. '12:00', '9:30 AM'" },
                    end: { type: "string", description: "End time, e.g. '12:30', '10:15 AM'" },
                    overnight: { type: "boolean", description: "True when end is past midnight (23:30 to 00:30)" },
                    note: { type: "string", description: "What it was (e.g. 'doomscrolling', 'client call')" },
                    habit: { type: "string", description: "Habit name or id this time was spent on (its minutes are reported with the habit, never added on top of its progress)" },
                    goal: { type: "string", description: "Goal name or id" },
                    client: { type: "string", description: "Client, for billing" },
                    project: { type: "string", description: "Project, for billing" },
                    billable: { type: "boolean", description: "Billable time (default false)" },
                    rate: { type: "number", description: "Hourly rate in the app currency; money is shown only when set" },
                    isPublic: { type: "boolean", description: "Show in Public Mode (default false, private)" }
                },
                required: ["start", "end"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "edit_timelog",
            description: "Changes a time entry by id (from read_timelogs). Only the given fields change; the times are checked again.",
            parameters: {
                type: "object",
                properties: {
                    id: { type: "string", description: "Entry id" },
                    date: { type: "string", description: "YYYY-MM-DD" },
                    start: { type: "string", description: "Start time, e.g. '12:00', '9:30 AM'" },
                    end: { type: "string", description: "End time, e.g. '12:30', '10:15 AM'" },
                    overnight: { type: "boolean", description: "True when end is past midnight (23:30 to 00:30)" },
                    note: { type: "string", description: "What it was (e.g. 'doomscrolling', 'client call')" },
                    habit: { type: "string", description: "Habit name or id this time was spent on (its minutes are reported with the habit, never added on top of its progress)" },
                    goal: { type: "string", description: "Goal name or id" },
                    client: { type: "string", description: "Client, for billing" },
                    project: { type: "string", description: "Project, for billing" },
                    billable: { type: "boolean", description: "Billable time (default false)" },
                    rate: { type: "number", description: "Hourly rate in the app currency; money is shown only when set" },
                    isPublic: { type: "boolean", description: "Show in Public Mode (default false, private)" }
                },
                required: ["id"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_timelog",
            description: "Deletes a time entry by id (from read_timelogs).",
            parameters: {
                type: "object",
                properties: {
                    id: { type: "string", description: "Entry id" }
                },
                required: ["id"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_daily_summary",
            description: "Returns a complete daily briefing in one shot: habits due that day (completed and pending, with completion rate; doneOrder = every habit ticked that day in the order it was ticked, with time HH:MM and iso), pending quick tasks, counter progress vs targets, and a quote of the day.",
            parameters: {
                type: "object",
                properties: {
                    date: { type: "string", description: "Date string (YYYY-MM-DD, defaults to today)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "merge_counters",
            description: "Clubs several counters under one umbrella counter (e.g. Pullups, Pushups, Squats -> 'Workout'). Each source becomes an item with its own target and tap size; today's counts carry over; the sources are removed. Items are counted in any order unless stepOrder is 'in order'. Backlogs are reset unless keepBacklog is true.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Name of the umbrella counter, e.g. 'Workout'" },
                    counters: { type: "array", items: { type: "string" }, description: "Ids or exact names of the counters to club (at least 2, same cadence)" },
                    stepOrder: { type: "string", enum: ["any", "in order"], description: "Default 'any'" },
                    keepBacklog: { type: "boolean", description: "Sum the sources' backlogs into the umbrella (default false: start fresh)" },
                    unit: { type: "string", description: "Optional unit" },
                    color: { type: "string", description: "Optional hex color (default: the first source's)" },
                    notes: { type: "string", description: "Optional notes" }
                },
                required: ["name", "counters"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_life_areas",
            description: "Reads the user's life areas (name + colour, e.g. Fajr #00BFFF or Health #FF595E) with how many habits and goals sit in each. Habits and goals in an area show its colour. If there are none, ask the user once which areas of life they want to track and add them with set_life_area.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "set_life_area",
            description: "Adds a life area (a new name + a colour), or renames/recolours one (by id or name). Recolouring an area recolours every habit, goal and block in it. 'assign' puts habits or goals (names or ids, active routine and goals) in the area. Areas are the user's own: any name, any colour.",
            parameters: {
                type: "object",
                properties: {
                    id: { type: "string", description: "Area id (to edit one)" },
                    name: { type: "string", description: "Area name (finds an existing one, else adds it)" },
                    newName: { type: "string", description: "New name when renaming" },
                    color: { type: "string", description: "Colour as #RRGGBB (needed for a new area)" },
                    assign: { type: "array", items: { type: "string" }, description: "Habits or goals to put in this area (names or ids)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_suggested_life_areas",
            description: "Adds the suggested life areas (Faith, Health, Work, Learning, Family, Money, Rest), skipping names the user already has. Only when the user agrees; their own areas always come first.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_life_area",
            description: "Deletes a life area. Its habits and goals keep the area's colour as their own, so nothing on screen changes.",
            parameters: {
                type: "object",
                properties: {
                    id: { type: "string", description: "Area id" },
                    name: { type: "string", description: "Area name" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "start_timer",
            description: "Starts the timer (▶) on a habit in the active routine, e.g. 'start Boxing'. One timer at a time: refuses while another habit's timer runs. The start is saved, so it survives a reload.",
            parameters: {
                type: "object",
                properties: {
                    habit: { type: "string", description: "Habit name or id" }
                },
                required: ["habit"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "stop_timer",
            description: "Stops the running habit timer (■): ticks the habit on the day it started and saves a time entry linked to it. Under a minute, or over a day, nothing is saved.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "read_habit_bundles",
            description: "Reads all habit bundles configured in the active routine.",
            parameters: {
                type: "object",
                properties: {}
            }
        }
    },
    {
        type: "function",
        function: {
            name: "toggle_habit_bundle",
            description: "Marks all habits in a habit bundle as complete or incomplete for a date.",
            parameters: {
                type: "object",
                properties: {
                    bundleId: { type: "string", description: "ID of the bundle" },
                    name: { type: "string", description: "Name of the bundle" },
                    date: { type: "string", description: "Date string (YYYY-MM-DD, defaults to today)" },
                    completed: { type: "boolean", description: "Explicit completion status (inverts if omitted)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "set_currency",
            description: "Sets the currency code for the application (e.g. 'USD', 'INR', 'EUR', 'GBP').",
            parameters: {
                type: "object",
                properties: {
                    currency: { type: "string", description: "3-letter currency code (e.g. USD, INR, EUR)" }
                },
                required: ["currency"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "set_week_start",
            description: "Sets the day weeks start on (default Sunday) for every weekly rule: weekly counters, weekly habits, the Timelog's weeks and the calendar. A weekly counter keeps this week's count, which runs until the next start day.",
            parameters: {
                type: "object",
                properties: {
                    day: { type: "string", description: "Weekday name or short name (e.g. 'Monday', 'fri'), or 0-6 (0 = Sunday)" }
                },
                required: ["day"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_lagging",
            description: "Identifies the oldest uncompleted date and required duration for habits to give a single-day focus. Can query globally or scoped to a specific habit or routine.",
            parameters: {
                type: "object",
                properties: {
                    habitName: { type: "string", description: "Optional name of specific habit to check (e.g. 'calisthenics', 'quran', 'walking')" },
                    routineId: { type: "string", description: "Optional routine ID or name (defaults to active routine)" },
                    scope: { type: "string", enum: ["single_focus", "all_lagging"], description: "Whether to return only the single oldest target date or all lagging days" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "auto_fill_habit",
            description: "Performs a global sweep across routines to backfill uncompleted habit days in chronological order and cascade surplus time.",
            parameters: {
                type: "object",
                properties: {
                    habitName: { type: "string", description: "Name of the habit to fill (e.g. 'walking', 'calisthenics', 'dsa')" },
                    durationMinutes: { type: "number", description: "Duration in minutes performed (surplus minutes cascade to fill older missed days)" },
                    routineId: { type: "string", description: "Optional specific routine ID or name to target (defaults to matching all routines, active first)" }
                },
                required: ["habitName"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_daily_gist",
            description: "Reads the Daily Gist, the end-of-day screen, as data: habit score, today's habits in schedule order (weekly ones too; a done habit has doneAt {time: 24 h local HH:MM, iso}, when it was ticked), counters (today, target, carried over), open quick tasks, milestones due or overdue and coming up in 7 days, money this month vs target, habits carried over from earlier days (until done), journal.note (the note today's entry goes to) and journal.today (today's entries, from every note that holds them), and tomorrow's first block and special habits.",
            parameters: {
                type: "object",
                properties: {
                    date: { type: "string", description: "Date (YYYY-MM-DD, defaults to today)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "read_journal",
            description: "Reads the journal (entries the user wrote from the Daily Gist, kept in one note per month or per day in their journal folder, or in their Obsidian daily notes under \"## whatchadoin\"; every place is read and merged by date and time) as parsed entries {date, time, routine, text, mentions[{name, id, kind}], missed[{habit, id, time, status, reason}]}, across months with from/to (up to 24). Use it for patterns over time, e.g. 'why do I skip Boxing?': look at missed reasons and mentions by habit id. A mention with no id names something renamed or deleted since. One month also returns the raw note text. Save what you distil where the user's setting says (journal.saveInsightsTo in the app state); if it is empty, ask the user. Never rewrite the journal note itself.",
            parameters: {
                type: "object",
                properties: {
                    month: { type: "string", description: "One month (YYYY-MM, defaults to this month)" },
                    from: { type: "string", description: "First month of a range (YYYY-MM)" },
                    to: { type: "string", description: "Last month of a range (YYYY-MM, defaults to this month)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "add_journal_entry",
            description: "Adds a journal entry (any length) for a date, where the user's \"Journal goes to\" setting says: appended to the month note (under a heading with the day, time and routine) or the day note (under a heading with the time and routine) in their journal folder, created if missing, or under \"## whatchadoin\" in that day's Obsidian daily note (made from their template if missing; nothing else in the note changes). In the web app: one life memo per month. Ticks the routine's journal habit, if one is set. Each call adds a new entry; nothing is rewritten.",
            parameters: {
                type: "object",
                properties: {
                    text: { type: "string", description: "Journal entry text" },
                    date: { type: "string", description: "Date (YYYY-MM-DD, defaults to today)" }
                },
                required: ["text"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "log_partial_progress",
            description: "Logs partial progress (in minutes, reps, or count) for a habit on a given date, completing it when the target is met. Counters are not changed (update them with update_counter). It does not write a time entry: for a from-to range use add_timelog.",
            parameters: {
                type: "object",
                properties: {
                    habitName: { type: "string", description: "Name of the habit" },
                    progressAmount: { type: "number", description: "Amount completed (e.g. 10 for 10 minutes or 1 for 1 question)" },
                    unit: { type: "string", enum: ["minutes", "reps", "count"], description: "Unit of measurement" },
                    date: { type: "string", description: "Date string (YYYY-MM-DD, defaults to today)" }
                },
                required: ["habitName", "progressAmount"]
            }
        }
    }
];


// ---------------------------------------------------------------------------
// Idempotency and the input aliases the shared tools accept (src/tools/common.ts), once for every caller
// (moved here from the MCP server, Phase 4).
// ---------------------------------------------------------------------------
/** The add and create tools that dedupe (src/tools/common.ts findExisting). */
const IDEMPOTENT_TOOLS = new Set([
    'create_routine', 'add_life_goal', 'add_routine_goal', 'add_money_goal', 'add_habit', 'create_template',
    'schedule_myday_block', 'add_quick_task', 'add_counter', 'set_milestone', 'add_timelog', 'create_memo',
    'add_quote', 'set_quote_collection', 'add_coins_entry'
]);
const IDEMPOTENCY_NOTE = ' Idempotent: pass a stable `clientId` to make retries safe (it becomes the item id; a second call with the same clientId returns the existing item). Without clientId, an existing item with the same normalized name (trimmed, case-insensitive; open items only for goals and tasks) in the same scope is returned instead of a duplicate. The result has `deduped: true` when nothing was added. Set `allowDuplicate: true` to force a new item.';
const IDEMPOTENCY_PROPS = {
    clientId: { type: 'string', description: 'Optional stable id chosen by the caller (max 128 chars). Retrying with the same clientId never creates a duplicate.' },
    allowDuplicate: { type: 'boolean', description: 'Create a new item even if one with the same name already exists (default false). Ignored when clientId is given.' }
};
/** Other input names the shared tools accept (src/tools), documented so every caller may use them. */
const EXTRA_PROPS: Record<string, Record<string, unknown>> = {
    add_habit: {
        routineGoalIds: { type: 'array', items: { type: 'string' }, description: 'Routine goal ids to link (app field). linkedRoutineGoalId is the single-id form.' },
        lifeGoalIds: { type: 'array', items: { type: 'string' }, description: 'Life goal ids to link (app field).' },
        moneyGoalIds: { type: 'array', items: { type: 'string' }, description: 'Money goal ids to link (app field).' }
    },
    add_timelog: { duration: { type: 'string', description: 'Alternative to endTime (e.g. 45, "45m", "1h").' } },
    toggle_habit_log: { habitName: { type: 'string', description: 'Alias of name.' } },
    edit_template: { newName: { type: 'string', description: 'New name (then `name` may be used to find the template instead of templateId).' } },
    add_coins_entry: { date: { type: 'string', description: 'Alternative to year/month: YYYY-MM or YYYY-MM-DD.' } },
    map_template_to_day: { templateName: { type: 'string', description: 'Template name, if templateId is not known.' } }
};
/** Tools whose required inputs are looser than the base schema says (an alternative input exists). */
const RELAXED_REQUIRED: Record<string, string[]> = {
    add_timelog: ['start'],                   // end OR duration
    add_coins_entry: ['amount'],              // year/month default to now or come from `date`
    edit_template: [],                        // templateId+name, or name+newName
    map_template_to_day: ['day']              // templateId or templateName
};


function withOverlay(def: ToolDefinition): ToolDefinition {
    const name = def.function.name;
    const params = def.function.parameters;
    const properties: Record<string, unknown> = { ...params.properties, ...(EXTRA_PROPS[name] || {}), ...(IDEMPOTENT_TOOLS.has(name) ? IDEMPOTENCY_PROPS : {}) };
    if (name === 'map_template_to_day') properties.day = { type: 'string', description: 'Day of the week: Monday..Sunday, a 3-letter short name, or 0-6 (0=Sunday). Stored as the full weekday name.' };
    const parameters = { ...params, properties, ...(RELAXED_REQUIRED[name] ? { required: RELAXED_REQUIRED[name] } : {}) };
    return { type: 'function', function: { name, description: def.function.description + (IDEMPOTENT_TOOLS.has(name) ? IDEMPOTENCY_NOTE : ''), parameters } };
}

/** The tool contract: the MCP server, the browser (WebMCP) and the in-app assistant all read this list. */
export const AI_TOOL_DEFINITIONS: ToolDefinition[] = BASE_DEFINITIONS.map(withOverlay);

const definitionOf = (name: string) => AI_TOOL_DEFINITIONS.find(t => t.function.name === name)?.function;

/** The contract's description and input schema for a tool (MCP, WebMCP and the in-app assistant read the same). */
export const toolDescription = (name: string): string => definitionOf(name)?.description ?? name;
export const toolSchema = (name: string): ToolDefinition['function']['parameters'] => definitionOf(name)?.parameters ?? { type: 'object', properties: {} };

/**
 * WebMCP hints by one rule: reads are read-only; deletes, clears, merges and resets are consequential; tools that store
 * the user's free text (add, create, edit, set, update) or return it (Daily Gist, journal) carry untrusted content.
 */
export function toolAnnotations(name: string) {
    return {
        readOnlyHint: /^(read|get)_/.test(name),
        untrustedContentHint: /^(add|create|edit|set|update)_/.test(name) || name === 'read_daily_gist' || name === 'read_journal',
        consequentialHint: /^(delete|clear|merge|reset)_/.test(name)
    };
}
