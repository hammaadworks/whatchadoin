import fs from 'node:fs';
import { storedState } from '../src/utils/templateBlocks.ts';
import crypto from 'node:crypto';
import { store, STATE_FILE_PATH, SYNC_CONFIG_PATH, normalizeLoadedState, stripApiKeys } from './store.ts';

export interface SyncConfig {
    gistToken: string;
    gistId: string;
    gistFilename: string;
}

const BATCH_INTERVAL_MS = 120_000; // 2 minutes global batch

let syncTimer: NodeJS.Timeout | null = null;
let hasPendingPush = false;
let isSyncing = false;
let lastSyncedHash = '';

/**
 * Loads Gist sync configuration from .sync_config.json or environment variables.
 */
export function loadSyncConfig(): SyncConfig | null {
    // Kill switch for tests / offline use: `--no-sync` or WHATCHADOIN_SYNC=off
    if (process.argv.includes('--no-sync') || /^(off|0|false|no)$/i.test(process.env.WHATCHADOIN_SYNC || '')) return null;
    let token = process.env.WHATCHADOIN_GIST_TOKEN || '';
    let id = process.env.WHATCHADOIN_GIST_ID || '';
    let filename = process.env.WHATCHADOIN_GIST_FILENAME || 'whatchadoin_data.json';

    if (fs.existsSync(SYNC_CONFIG_PATH)) {
        try {
            const raw = fs.readFileSync(SYNC_CONFIG_PATH, 'utf-8');
            const parsed = JSON.parse(raw);
            if (parsed.gistToken) token = parsed.gistToken;
            if (parsed.gistId) id = parsed.gistId;
            if (parsed.gistFilename) filename = parsed.gistFilename;
        } catch (e: any) {
            process.stderr.write(`[whatchadoin-mcp] Failed to read ${SYNC_CONFIG_PATH}: ${e?.message}\n`);
        }
    }

    if (!token || !id) {
        return null;
    }

    return {
        gistToken: token.trim(),
        gistId: id.trim(),
        gistFilename: filename.trim()
    };
}

/**
 * Computes deterministic SHA-256 hash of canonical state string for idempotency.
 */
function computeStateHash(stateStr: string): string {
    return crypto.createHash('sha256').update(stateStr).digest('hex');
}

/**
 * Pulls latest remote state from GitHub Gist on MCP server startup.
 * If remote has newer changes and local is clean, updates data/routine.json.
 */
export async function pullFromGistOnStartup(): Promise<boolean> {
    const config = loadSyncConfig();
    if (!config) {
        process.stderr.write(`[whatchadoin-mcp] Pure Local Mode active (No Gist configured).\n`);
        return false;
    }

    try {
        const authHeader = config.gistToken.startsWith('Bearer ') ? config.gistToken : `Bearer ${config.gistToken}`;
        const url = `https://api.github.com/gists/${config.gistId}?_ts=${Date.now()}`;

        const res = await fetch(url, {
            headers: {
                Authorization: authHeader,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'whatchadoin-mcp'
            }
        });

        if (!res.ok) {
            process.stderr.write(`[whatchadoin-mcp] Gist check returned HTTP ${res.status}: ${res.statusText}\n`);
            return false;
        }

        const gist: any = await res.json();
        const content = gist.files?.[config.gistFilename]?.content;
        if (!content || content === '{}' || content.trim() === '') {
            return false;
        }

        const remoteParsed = JSON.parse(content);
        const remoteNormalized = normalizeLoadedState(remoteParsed);
        const localState = store.getState();

        const remoteTime = new Date(remoteNormalized.updatedAt || gist.updated_at).getTime();
        const localTime = new Date(localState.updatedAt).getTime();

        if (remoteTime > localTime) {
            process.stderr.write(`[whatchadoin-mcp] Remote Gist is newer than local file. Updating ${STATE_FILE_PATH}...\n`);
            store.replaceFromRemote(remoteNormalized); // atomic, validated, keys stripped
            lastSyncedHash = computeStateHash(JSON.stringify(remoteNormalized));
            return true;
        } else {
            lastSyncedHash = computeStateHash(JSON.stringify(localState));
        }
    } catch (e: any) {
        process.stderr.write(`[whatchadoin-mcp] Startup Gist pull skipped: ${e?.message}\n`);
    }
    return false;
}

/**
 * Pushes local state to GitHub Gist with SHA-256 idempotency check.
 */
export async function pushToGist(force = false): Promise<boolean> {
    const config = loadSyncConfig();
    if (!config) return false;

    if (isSyncing) return false;

    // Never push AI keys: strip them on a copy so the in-memory state is untouched.
    const stateStr = JSON.stringify(stripApiKeys(structuredClone(storedState(store.getState()))), null, 2); // slim at rest, like the file
    const currentHash = computeStateHash(stateStr);

    // Idempotency: Skip push if state is identical to last sync
    if (!force && currentHash === lastSyncedHash) {
        hasPendingPush = false;
        process.stderr.write(`[whatchadoin-mcp] Push skipped: Local file is identical to last Gist sync (0 API calls).\n`);
        return true;
    }

    isSyncing = true;
    process.stderr.write(`[whatchadoin-mcp] Pushing state to Gist ${config.gistId.slice(0, 8)} (${stateStr.length} bytes)...\n`);

    try {
        const authHeader = config.gistToken.startsWith('Bearer ') ? config.gistToken : `Bearer ${config.gistToken}`;
        const res = await fetch(`https://api.github.com/gists/${config.gistId}`, {
            method: 'PATCH',
            headers: {
                Authorization: authHeader,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'Content-Type': 'application/json',
                'User-Agent': 'whatchadoin-mcp'
            },
            body: JSON.stringify({
                files: {
                    [config.gistFilename]: {
                        content: stateStr
                    }
                }
            })
        });

        if (res.ok) {
            lastSyncedHash = currentHash;
            hasPendingPush = false;
            process.stderr.write(`[whatchadoin-mcp] ✅ Successfully pushed to GitHub Gist (${config.gistFilename})!\n`);
            return true;
        } else {
            const errBody = await res.text();
            process.stderr.write(`[whatchadoin-mcp] ❌ Gist push failed HTTP ${res.status}: ${errBody}\n`);
            return false;
        }
    } catch (e: any) {
        process.stderr.write(`[whatchadoin-mcp] ❌ Gist push network error: ${e?.message}\n`);
        return false;
    } finally {
        isSyncing = false;
    }
}

/**
 * Schedules a 2-minute batch push whenever an MCP tool mutates state.
 */
export function scheduleGistPush(): void {
    const config = loadSyncConfig();
    if (!config) return; // Silent in local mode

    hasPendingPush = true;

    if (syncTimer) {
        clearTimeout(syncTimer);
    }

    syncTimer = setTimeout(() => {
        pushToGist().catch(e => {
            process.stderr.write(`[whatchadoin-mcp] Batch push error: ${e?.message}\n`);
        });
    }, BATCH_INTERVAL_MS);
}

/**
 * Flushes pending changes immediately on process shutdown.
 */
export async function flushOnShutdown(): Promise<void> {
    if (syncTimer) {
        clearTimeout(syncTimer);
    }
    if (hasPendingPush) {
        process.stderr.write(`[whatchadoin-mcp] Flushing pending edits to Gist on shutdown...\n`);
        await pushToGist(true);
    }
}
