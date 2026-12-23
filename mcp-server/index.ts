import readline from 'node:readline';
import { AI_TOOL_DEFINITIONS } from '../src/features/ai/toolDefinitions.ts';
import { handlers } from './handlers.ts';
import { store, STATE_FILE_PATH, STATE_PATH_SOURCE } from './store.ts';
import { pullFromGistOnStartup, scheduleGistPush, flushOnShutdown } from './sync.ts';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stderr.write([
        'whatchadoin MCP server (stdio JSON-RPC)',
        'Usage: node --experimental-strip-types mcp-server/index.ts [--vault <vaultRoot> | --state <routine.json>] [--no-sync]',
        '  --vault <root>   use the plugin\'s data-file setting, else <root>/whatchadoin/data/routine.json (old installs: data/whatchadoin)',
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

// The tool contract (src/features/ai/toolDefinitions.ts) is the same for the MCP, the browser and the in-app assistant.
const mcpTools = AI_TOOL_DEFINITIONS.map(({ function: f }) => ({ name: f.name, description: f.description, inputSchema: f.parameters }));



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
