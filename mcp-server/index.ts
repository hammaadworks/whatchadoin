import readline from 'node:readline';
import { AI_TOOL_DEFINITIONS } from '../src/features/ai/toolDefinitions.ts';
import { handlers } from './handlers.ts';
import { store, STATE_FILE_PATH, STATE_PATH_SOURCE } from './store.ts';
import { pullFromGistOnStartup, scheduleGistPush, flushOnShutdown } from './sync.ts';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stderr.write([
        'whatchadoin MCP server (stdio JSON-RPC)',
        'Usage: node --experimental-strip-types mcp-server/index.ts [--vault <vaultRoot> | --state <routine.json>] [--no-sync]',
        '  --vault <root>   use <root>/data/whatchadoin/routine.json',
        '  --state <file>   use this state file (wins over --vault)',
        '  --no-sync        never pull from / push to a GitHub Gist (also WHATCHADOIN_SYNC=off)',
        'Precedence: --state > --vault > WHATCHADOIN_STATE_PATH > <repo>/data/routine.json',
        ''
    ].join('\n'));
    process.exit(0);
}

// Connect store mutations to 2-minute batch Gist sync
store.onSave(() => {
    scheduleGistPush();
});

// Run startup pull if online & configured
pullFromGistOnStartup().catch(() => {});

// 1. Transform AI_TOOL_DEFINITIONS (shared with the app) to MCP Tool format, then overlay MCP-only additions.
//    The app's definitions stay untouched; the overlay documents idempotency and the input aliases the handlers accept.
const IDEMPOTENT_TOOLS = new Set([
    'create_routine', 'add_life_goal', 'add_routine_goal', 'add_money_goal', 'add_habit', 'create_template',
    'schedule_myday_block', 'add_quick_task', 'add_counter', 'set_milestone', 'add_timelog', 'create_memo',
    'add_quote', 'add_coins_entry', 'add_dispatch_slot'
]);
const IDEMPOTENCY_NOTE = ' Idempotent: pass a stable `clientId` to make retries safe (it becomes the item id; a second call with the same clientId returns the existing item). Without clientId, an existing item with the same normalized name (trimmed, case-insensitive; open items only for goals and tasks) in the same scope is returned instead of a duplicate. The result has `deduped: true` when nothing was added. Set `allowDuplicate: true` to force a new item.';
const IDEMPOTENCY_PROPS = {
    clientId: { type: 'string', description: 'Optional stable id chosen by the caller (max 128 chars). Retrying with the same clientId never creates a duplicate.' },
    allowDuplicate: { type: 'boolean', description: 'Create a new item even if one with the same name already exists (default false). Ignored when clientId is given.' }
};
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
    toggle_dispatch_slot: { completed: { type: 'boolean', description: 'Explicit status; toggles if omitted.' } },
    map_template_to_day: { templateName: { type: 'string', description: 'Template name, if templateId is not known.' } }
};
const RELAXED_REQUIRED: Record<string, string[]> = {
    add_timelog: ['startTime'],               // endTime OR duration
    add_coins_entry: ['amount'],              // year/month default to now or come from `date`
    edit_template: [],                        // templateId+name, or name+newName
    map_template_to_day: ['day']              // templateId or templateName
};

const mcpTools: Array<{ name: string; description: string; inputSchema: any }> = AI_TOOL_DEFINITIONS.map(def => {
    const name = def.function.name;
    const params = def.function.parameters;
    const properties: Record<string, unknown> = { ...params.properties, ...(EXTRA_PROPS[name] || {}) };
    if (IDEMPOTENT_TOOLS.has(name)) Object.assign(properties, IDEMPOTENCY_PROPS);
    const inputSchema: any = { ...params, properties };
    if (RELAXED_REQUIRED[name]) inputSchema.required = RELAXED_REQUIRED[name];
    if (name === 'map_template_to_day' && (properties.day as any)?.enum) {
        properties.day = { type: 'string', description: 'Day of the week: Monday..Sunday, a 3-letter short name, or 0-6 (0=Sunday). Stored as the full weekday name.' };
    }
    return {
        name,
        description: def.function.description + (IDEMPOTENT_TOOLS.has(name) ? IDEMPOTENCY_NOTE : ''),
        inputSchema
    };
});

// 2. Add Superpower CLI Tools
mcpTools.push({
    name: "get_daily_summary",
    description: "Returns a complete daily briefing in one shot: habit completion rate, completed & pending habits, pending quick tasks, counter progress vs targets, and a motivational quote.",
    inputSchema: {
        type: "object",
        properties: {
            date: { type: "string", description: "Date string (YYYY-MM-DD, defaults to today)" }
        }
    }
});

mcpTools.push({
    name: "merge_counters",
    description: "Clubs several counters under one umbrella counter (e.g. Pullups, Pushups, Squats -> 'Workout'). Each source becomes an item with its own target and tap size; today's counts carry over; the sources are removed. Items are counted in any order unless stepOrder is 'in order'. Backlogs are reset unless keepBacklog is true.",
    inputSchema: {
        type: "object",
        properties: {
            name: { type: "string", description: "Name of the umbrella counter, e.g. 'Workout'" },
            counters: { type: "array", items: { type: "string" }, description: "Ids or exact names of the counters to club (at least 2, same cadence)" },
            stepOrder: { type: "string", enum: ["any", "in order"], description: "Default 'any'" },
            keepBacklog: { type: "boolean", description: "Sum the sources' backlogs into the umbrella (default false: start fresh)" },
            unit: { type: "string", description: "Optional unit" },
            color: { type: "string", description: "Optional hex color (default: the first source's)" },
            notes: { type: "string", description: "Optional notes" },
            clientId: { type: "string", description: "Optional stable id for the umbrella counter" }
        },
        required: ["name", "counters"]
    }
});

// Stdio JSON-RPC 2.0 Loop
const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false
});

function sendResponse(response: any) {
    process.stdout.write(JSON.stringify(response) + '\n');
}

function sendError(id: any, code: number, message: string) {
    sendResponse({
        jsonrpc: '2.0',
        id: id ?? null,
        error: { code, message }
    });
}

process.stderr.write(`[whatchadoin-mcp] Starting MCP server with ${mcpTools.length} tools registered; state file (${STATE_PATH_SOURCE}): ${STATE_FILE_PATH}\n`);

rl.on('line', async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let msg: any;
    try {
        msg = JSON.parse(trimmed);
    } catch {
        sendError(null, -32700, "Parse error: Invalid JSON");
        return;
    }

    const { id, method, params } = msg;

    // Handle Notifications (no response expected)
    if (method === 'notifications/initialized' || method === 'initialized') {
        process.stderr.write(`[whatchadoin-mcp] Client initialized session.\n`);
        return;
    }

    try {
        switch (method) {
            case 'initialize': {
                sendResponse({
                    jsonrpc: '2.0',
                    id,
                    result: {
                        protocolVersion: '2024-11-05',
                        capabilities: {
                            tools: {
                                listChanged: false
                            }
                        },
                        serverInfo: {
                            name: 'whatchadoin-mcp',
                            version: '1.0.0'
                        }
                    }
                });
                break;
            }

            case 'ping': {
                sendResponse({
                    jsonrpc: '2.0',
                    id,
                    result: {}
                });
                break;
            }

            case 'tools/list': {
                sendResponse({
                    jsonrpc: '2.0',
                    id,
                    result: {
                        tools: mcpTools
                    }
                });
                break;
            }

            case 'tools/call': {
                const toolName = params?.name;
                const toolArgs = params?.arguments || {};
                const handler = handlers[toolName];

                if (!handler) {
                    sendResponse({
                        jsonrpc: '2.0',
                        id,
                        result: {
                            content: [
                                {
                                    type: 'text',
                                    text: `Error: Unknown tool '${toolName}'. Available tools: ${mcpTools.map(t => t.name).join(', ')}`
                                }
                            ],
                            isError: true
                        }
                    });
                    return;
                }

                try {
                    const output = await handler(toolArgs);
                    const formattedText = typeof output === 'string' ? output : JSON.stringify(output, null, 2);
                    sendResponse({
                        jsonrpc: '2.0',
                        id,
                        result: {
                            content: [
                                {
                                    type: 'text',
                                    text: formattedText
                                }
                            ],
                            isError: false
                        }
                    });
                } catch (toolErr: any) {
                    process.stderr.write(`[whatchadoin-mcp] Error in ${toolName}: ${toolErr?.message}\n`);
                    sendResponse({
                        jsonrpc: '2.0',
                        id,
                        result: {
                            content: [
                                {
                                    type: 'text',
                                    text: `Error executing ${toolName}: ${toolErr?.message || String(toolErr)}`
                                }
                            ],
                            isError: true
                        }
                    });
                }
                break;
            }

            default: {
                if (id !== undefined) {
                    sendError(id, -32601, `Method '${method}' not found`);
                }
                break;
            }
        }
    } catch (e: any) {
        process.stderr.write(`[whatchadoin-mcp] Unexpected error: ${e?.message}\n`);
        if (id !== undefined) {
            sendError(id, -32603, `Internal error: ${e?.message}`);
        }
    }
});

rl.on('close', async () => {
    await flushOnShutdown();
    process.exit(0);
});

const handleExit = async () => {
    await flushOnShutdown();
    process.exit(0);
};

process.on('SIGINT', handleExit);
process.on('SIGTERM', handleExit);
