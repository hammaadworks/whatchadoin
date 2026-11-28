import readline from 'node:readline';
import { AI_TOOL_DEFINITIONS } from '../src/features/ai/toolDefinitions.ts';
import { handlers } from './handlers.ts';
import { store } from './store.ts';
import { pullFromGistOnStartup, scheduleGistPush, flushOnShutdown } from './sync.ts';

// Connect store mutations to 2-minute batch Gist sync
store.onSave(() => {
    scheduleGistPush();
});

// Run startup pull if online & configured
pullFromGistOnStartup().catch(() => {});

// 1. Transform AI_TOOL_DEFINITIONS to MCP Tool format (Direct Code Reuse!)
const mcpTools = AI_TOOL_DEFINITIONS.map(def => ({
    name: def.function.name,
    description: def.function.description,
    inputSchema: def.function.parameters
}));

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

process.stderr.write(`[whatchadoin-mcp] Starting MCP server with ${mcpTools.length} tools registered...\n`);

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
