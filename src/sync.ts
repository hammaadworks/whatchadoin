import { habitsOf } from './utils/dailyGist';
import { storageManager } from './services/storageManager';
import {
    type WhatchadoinState,
    type Routine,
    type NoteItem,
    type CounterItem,
    STORAGE_KEYS,
    SYNC_TIMINGS,
    createDefaultState
} from './types/schema';
import { memosOf, normalizeMemos, sanitizeRoutine } from './utils';

export type SyncStatus = 'idle' | 'syncing' | 'pending' | 'error' | 'unconfigured';
export type SyncErrorType = 'auth' | 'scope' | 'notFound' | 'network' | 'parse' | 'unknown';

export interface SyncState {
    status: SyncStatus;
    lastSyncedAt: string | null;
    lastError: string | null;
    errorType?: SyncErrorType | null;
}

type SyncStateListener = (state: SyncState) => void;
const listeners = new Set<SyncStateListener>();

const SYNC_METADATA_KEYS = new Set([
    'whatchadoin_gist_token',
    'whatchadoin_gist_id',
    'whatchadoin_gist_filename',
    'whatchadoin_force_sync_push',
    'whatchadoin_last_synced_at',
    'whatchadoin_last_sync_error',
    'whatchadoin_has_unpushed_changes',
    'whatchadoin_last_modified_at',
]);
export const isSyncMetadataKey = (key: string): boolean => SYNC_METADATA_KEYS.has(key);

// Credentials from storage
let gistToken = typeof localStorage !== 'undefined' ? localStorage.getItem('whatchadoin_gist_token') || '' : '';
let gistId = typeof localStorage !== 'undefined' ? localStorage.getItem('whatchadoin_gist_id') || '' : '';
let gistFilename = typeof localStorage !== 'undefined' ? localStorage.getItem('whatchadoin_gist_filename') || 'whatchadoin_data.json' : 'whatchadoin_data.json';

// In-memory sync state
let syncState: SyncState = {
    status: (!gistToken || !gistId)
        ? 'unconfigured'
        : (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.HAS_UNPUSHED) === 'true')
            ? 'pending'
            : (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.LAST_SYNC_ERROR) ? 'error' : 'idle'),
    lastSyncedAt: typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.LAST_SYNCED_AT) : null,
    lastError: typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.LAST_SYNC_ERROR) : null,
    errorType: null,
};

let lastSyncedStr = '';
let syncTimeout: ReturnType<typeof setTimeout> | undefined = undefined;
let isSyncing = false;
let syncQueuedWhileBusy = false;
let isImporting = false;

export const getSyncState = (): SyncState => ({ ...syncState });

export const subscribeSyncState = (listener: SyncStateListener) => {
    listeners.add(listener);
    listener({ ...syncState });
    return () => {
        listeners.delete(listener);
    };
};

const updateSyncState = (partial: Partial<SyncState>) => {
    syncState = { ...syncState, ...partial };
    if (typeof localStorage !== 'undefined') {
        if (syncState.lastSyncedAt) {
            localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, syncState.lastSyncedAt);
        }
        if (syncState.lastError) {
            localStorage.setItem(STORAGE_KEYS.LAST_SYNC_ERROR, syncState.lastError);
        } else if (partial.lastError === null) {
            localStorage.removeItem(STORAGE_KEYS.LAST_SYNC_ERROR);
        }
    }

    listeners.forEach(fn => {
        try {
            fn({ ...syncState });
        } catch (e) {
            console.error('Error in syncState listener', e);
        }
    });

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('whatchadoin_sync_status_changed', { detail: { ...syncState } }));
    }
};

/**
 * Rich formatted logging in Developer Tools console
 */
export const logSync = (type: 'info' | 'success' | 'warn' | 'error', message: string, details?: any) => {
    const timestamp = new Date().toLocaleTimeString();
    const styles = {
        info: 'color: #38bdf8; font-weight: bold;',
        success: 'color: #4ade80; font-weight: bold;',
        warn: 'color: #facc15; font-weight: bold;',
        error: 'color: #f87171; font-weight: bold;',
    };
    const icon = {
        info: 'ℹ️', success: '✅', warn: '⚠️', error: '❌',
    };

    const tag = `%c[Cloud Sync ${icon[type]}] [${timestamp}] ${message}`;

    if (type === 'error') {
        console.groupCollapsed(tag, styles[type]);
        if (details) console.error('Details:', details);
        console.info('%c💡 Troubleshooting Tips:\n' + '1. Verify your Personal Access Token at https://github.com/settings/tokens (classic token with "gist" scope checked is required).\n' + '2. Ensure your Gist ID matches the 32-character string in your Gist URL.\n' + '3. Open Settings > Cloud Sync in whatchadoin to re-test your connection.', 'color: #a78bfa; font-weight: normal; line-height: 1.6;');
        console.groupEnd();
    } else if (type === 'warn') {
        if (details !== undefined) {
            console.warn(tag, styles[type], details);
        } else {
            console.warn(tag, styles[type]);
        }
    } else if (type === 'success') {
        if (details !== undefined) {
            console.log(tag, styles[type], details);
        } else {
            console.log(tag, styles[type]);
        }
    } else {
        if (details !== undefined) {
            console.log(tag, styles[type], details);
        } else {
            console.log(tag, styles[type]);
        }
    }
};

const parseGitHubError = async (res: Response): Promise<{ message: string; type: SyncErrorType }> => {
    let apiMsg = '';
    try {
        const data = await res.json();
        if (data && data.message) apiMsg = data.message;
    } catch {}

    if (res.status === 401) {
        return {
            message: `GitHub Error 401 (Bad Credentials): Personal Access Token is invalid, mistyped, or expired.${apiMsg ? ` (${apiMsg})` : ''}`,
            type: 'auth'
        };
    }

    if (res.status === 403) {
        return {
            message: `GitHub Error 403 (Forbidden): Your token likely lacks the required 'gist' permission scope.${apiMsg ? ` (${apiMsg})` : ''}`,
            type: 'scope'
        };
    }

    if (res.status === 404) {
        return {
            message: `GitHub Error 404 (Not Found): Gist ID was not found. If this is a Secret/Private Gist, your token must have the 'gist' scope checked.${apiMsg ? ` (${apiMsg})` : ''}`,
            type: 'notFound'
        };
    }

    if (res.status === 422) {
        return {
            message: `GitHub Error 422 (Unprocessable): GitHub rejected the payload.${apiMsg ? ` (${apiMsg})` : ''}`,
            type: 'unknown'
        };
    }

    return {
        message: `GitHub Error ${res.status}: ${apiMsg || res.statusText || 'Request failed'}`,
        type: 'unknown'
    };
};

/**
 * Deterministically sorts object keys for byte-for-byte serialization.
 */
export const canonicalizeJson = (value: any): any => {
    if (value === null || typeof value !== 'object') {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map(canonicalizeJson);
    }
    const sortedObj: Record<string, any> = {};
    Object.keys(value).sort().forEach(key => {
        sortedObj[key] = canonicalizeJson(value[key]);
    });
    return sortedObj;
};

/**
 * Normalizes raw remote payload into canonical WhatchadoinState schema,
 * seamlessly converting legacy sync dictionary or flat backup if needed.
 */
export const normalizeRemotePayload = (rawStr: string): WhatchadoinState => {
    const defaultState = createDefaultState();
    let parsed: any;
    try {
        parsed = JSON.parse(rawStr);
    } catch {
        return defaultState;
    }

    if (!parsed || typeof parsed !== 'object') return defaultState;

    // Case 1: Already canonical WhatchadoinState
    const memos = memosOf(parsed);
    if (memos && typeof memos.byRoutine === 'object') {
        return {
            version: parsed.version || 1,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
            revision: typeof parsed.revision === 'number' ? parsed.revision : 1,
            activeRoutineId: parsed.activeRoutineId || 'routine-1',
            routines: Array.isArray(parsed.routines) ? parsed.routines.map(sanitizeRoutine) : defaultState.routines,
            plans: normalizeMemos(parsed),
            goals: {
                life: Array.isArray(parsed.goals?.life) ? parsed.goals.life : [],
                money: Array.isArray(parsed.goals?.money) ? parsed.goals.money : []
            },
            tasks: {
                quick: Array.isArray(parsed.tasks?.quick) ? parsed.tasks.quick : []
            },
            counters: Array.isArray(parsed.counters) ? parsed.counters : [],
            milestones: parsed.milestones && typeof parsed.milestones === 'object' ? parsed.milestones : {},
            ...(parsed.milestonesDone && typeof parsed.milestonesDone === 'object' ? { milestonesDone: parsed.milestonesDone } : {}),
            coins: {
                entries: Array.isArray(parsed.coins?.entries) ? parsed.coins.entries : [],
                targets: parsed.coins?.targets && typeof parsed.coins.targets === 'object' ? parsed.coins.targets : {}
            },
            quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
            settings: {
                currency: parsed.settings?.currency || 'USD',
                aiConfig: parsed.settings?.aiConfig || {}
            },
            contentDispatch: parsed.contentDispatch !== undefined ? parsed.contentDispatch : null
        };
    }

    // Case 2: Legacy dictionary of whatchadoin_* string values
    const isLegacyDict = Object.keys(parsed).some(k => k.startsWith('whatchadoin_'));
    if (isLegacyDict) {
        const state = createDefaultState();
        try {
            if (parsed.whatchadoin_routines) {
                const r = JSON.parse(parsed.whatchadoin_routines);
                if (Array.isArray(r)) state.routines = r.map(sanitizeRoutine);
            }
            if (parsed.whatchadoin_active_routine_id) {
                state.activeRoutineId = parsed.whatchadoin_active_routine_id;
            }
            if (parsed.whatchadoin_life_goals) {
                state.goals.life = JSON.parse(parsed.whatchadoin_life_goals);
            }
            if (parsed.whatchadoin_money_goals) {
                state.goals.money = JSON.parse(parsed.whatchadoin_money_goals);
            }
            if (parsed.whatchadoin_quick_tasks) {
                state.tasks.quick = JSON.parse(parsed.whatchadoin_quick_tasks);
            }
            if (parsed.whatchadoin_counters) {
                state.counters = JSON.parse(parsed.whatchadoin_counters);
            }
            if (parsed.whatchadoin_milestones) {
                state.milestones = JSON.parse(parsed.whatchadoin_milestones);
            }
            if (parsed.whatchadoin_coins_entries) {
                state.coins.entries = JSON.parse(parsed.whatchadoin_coins_entries);
            }
            if (parsed.whatchadoin_coins_targets) {
                state.coins.targets = JSON.parse(parsed.whatchadoin_coins_targets);
            }
            if (parsed.whatchadoin_quotes) {
                state.quotes = JSON.parse(parsed.whatchadoin_quotes);
            }
            if (parsed.whatchadoin_currency) {
                state.settings.currency = parsed.whatchadoin_currency;
            }
            if (parsed.whatchadoin_ai_config) {
                state.settings.aiConfig = JSON.parse(parsed.whatchadoin_ai_config);
            }
            if (parsed.whatchadoin_content_dispatch) {
                state.contentDispatch = JSON.parse(parsed.whatchadoin_content_dispatch);
            }
            if (parsed.whatchadoin_life_plans) {
                state.plans.lifePlans = JSON.parse(parsed.whatchadoin_life_plans);
            }
            if (parsed.whatchadoin_life_plans_folders) {
                state.plans.lifeFolders = JSON.parse(parsed.whatchadoin_life_plans_folders);
            }

            Object.keys(parsed).forEach(k => {
                if (k.startsWith('whatchadoin_plans_folders_')) {
                    const rId = k.replace('whatchadoin_plans_folders_', '');
                    state.plans.foldersByRoutine[rId] = JSON.parse(parsed[k]);
                } else if (k.startsWith('whatchadoin_plans_') && k !== 'whatchadoin_plans_folders') {
                    const rId = k.replace('whatchadoin_plans_', '');
                    state.plans.byRoutine[rId] = JSON.parse(parsed[k]);
                }
            });
        } catch {}
        return state;
    }

    // Case 3: Flat legacy backup structure (allPlans, lifeGoals, etc.)
    return {
        version: 1,
        updatedAt: new Date().toISOString(),
        revision: 1,
        activeRoutineId: parsed.activeRoutineId || 'routine-1',
        routines: Array.isArray(parsed.routines) ? parsed.routines.map(sanitizeRoutine) : defaultState.routines,
        plans: {
            byRoutine: parsed.allPlans || {},
            foldersByRoutine: parsed.allFolders || {},
            lifePlans: Array.isArray(parsed.lifePlans) ? parsed.lifePlans : [],
            lifeFolders: Array.isArray(parsed.lifeFolders) ? parsed.lifeFolders : []
        },
        goals: {
            life: Array.isArray(parsed.lifeGoals) ? parsed.lifeGoals : [],
            money: Array.isArray(parsed.moneyGoals) ? parsed.moneyGoals : []
        },
        tasks: {
            quick: Array.isArray(parsed.quickTasks) ? parsed.quickTasks : []
        },
        counters: Array.isArray(parsed.counters) ? parsed.counters : [],
        milestones: parsed.milestones && typeof parsed.milestones === 'object' ? parsed.milestones : {},
        coins: {
            entries: Array.isArray(parsed.coinsEntries) ? parsed.coinsEntries : [],
            targets: parsed.coinsTargets && typeof parsed.coinsTargets === 'object' ? parsed.coinsTargets : {}
        },
        quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
        settings: {
            currency: parsed.currency || 'USD',
            aiConfig: parsed.aiConfig || {}
        },
        contentDispatch: parsed.contentDispatch !== undefined ? parsed.contentDispatch : null
    };
};

/**
 * Granular Additive / Union Merge Engine (Section 5.5):
 * When local and remote both changed offline:
 * - Habits/DailyLogs: if habit is complete on either device for dateStr, keep true.
 * - HabitExperiences: deep merge date -> habitId -> note/media/rating.
 * - TimeLogs, Tasks, Notes, Coins: Union by unique id.
 * - Counters: Union events by timestamp, recompute todayCount.
 */
export const granularUnionMerge = (local: WhatchadoinState, remote: WhatchadoinState): WhatchadoinState => {
    // 1. Merge Routines
    const localRoutinesMap = new Map<string, Routine>(local.routines.map(r => [r.id, r]));
    const mergedRoutines: Routine[] = [];

    // Process all local routines, merging with remote counterparts
    local.routines.forEach(locR => {
        const remR = remote.routines.find(r => r.id === locR.id);
        if (!remR) {
            mergedRoutines.push(locR);
            return;
        }

        // DailyLogs union: If true in either, keep true
        const mergedDailyLogs: Record<string, Record<string, boolean>> = { ...(remR.dailyLogs || {}) };
        const localDailyLogs = locR.dailyLogs || {};
        Object.keys(localDailyLogs).forEach(dateStr => {
            if (!mergedDailyLogs[dateStr]) {
                mergedDailyLogs[dateStr] = { ...localDailyLogs[dateStr] };
            } else {
                mergedDailyLogs[dateStr] = {
                    ...mergedDailyLogs[dateStr],
                    ...localDailyLogs[dateStr]
                };
                // If either is true, keep true
                const localDay = localDailyLogs[dateStr];
                if (localDay) {
                    Object.keys(localDay).forEach(habitId => {
                        if (localDay[habitId] === true) {
                            if (!mergedDailyLogs[dateStr]) mergedDailyLogs[dateStr] = {};
                            mergedDailyLogs[dateStr]![habitId] = true;
                        }
                    });
                }
            }
        });

        // HabitExperiences union
        const mergedExperiences: Record<string, Record<string, any>> = { ...(remR.habitExperiences || {}) };
        const localExperiences = locR.habitExperiences || {};
        Object.keys(localExperiences).forEach(dateStr => {
            if (!mergedExperiences[dateStr]) {
                mergedExperiences[dateStr] = { ...localExperiences[dateStr] };
            } else {
                mergedExperiences[dateStr] = {
                    ...mergedExperiences[dateStr],
                    ...localExperiences[dateStr]
                };
            }
        });

        // TimeLogs union
        const mergedTimeLogs = { ...(remR.timeLogs || {}), ...(locR.timeLogs || {}) };

        // HabitProgress union: Keep entry with latest updatedAt or highest current
        const mergedProgress = { ...(remR.habitProgress || {}) };
        const localProgress = locR.habitProgress || {};
        Object.keys(localProgress).forEach(dateStr => {
            if (!mergedProgress[dateStr]) {
                mergedProgress[dateStr] = { ...localProgress[dateStr] };
            } else {
                mergedProgress[dateStr] = {
                    ...mergedProgress[dateStr],
                    ...localProgress[dateStr]
                };
            }
        });

        // Habits union by id
        // habitsOf: routines may hold habits as an array or as {daily, weekly}; the merge writes one array.
        const locHabits = habitsOf(locR) as any[];
        const habitIds = new Set(locHabits.map((h: any) => h.id));
        const remHabits = (habitsOf(remR) as any[]).filter((h: any) => !habitIds.has(h.id));
        const mergedHabits = [...locHabits, ...remHabits];

        // Daily Gist maps: late marks union per date and habit
        const mergedLateDone: Record<string, Record<string, string>> = { ...(remR.lateDone || {}) };
        Object.entries(locR.lateDone || {}).forEach(([dateStr, day]) => {
            mergedLateDone[dateStr] = { ...(mergedLateDone[dateStr] || {}), ...day };
        });
        // Description checklist ticks: union by date, local wins per habit
        const mergedDescChecks: Record<string, Record<string, Array<string | number>>> = { ...(remR.descChecks || {}) };
        Object.entries(locR.descChecks || {}).forEach(([dateStr, day]) => {
            mergedDescChecks[dateStr] = { ...(mergedDescChecks[dateStr] || {}), ...day };
        });
        const gistMaps = {
            ...(remR.lateDone || locR.lateDone ? { lateDone: mergedLateDone } : {}),
            ...(remR.descChecks || locR.descChecks ? { descChecks: mergedDescChecks } : {})
        };

        mergedRoutines.push({
            ...remR,
            ...locR,
            habits: mergedHabits,
            dailyLogs: mergedDailyLogs,
            habitExperiences: mergedExperiences,
            timeLogs: mergedTimeLogs,
            habitProgress: mergedProgress,
            ...gistMaps
        });
    });

    // Add routines unique to remote
    remote.routines.forEach(remR => {
        if (!localRoutinesMap.has(remR.id)) {
            mergedRoutines.push(remR);
        }
    });

    // 2. Union Quick Tasks
    const localTaskIds = new Set(local.tasks.quick.map(t => t.id));
    const mergedQuickTasks = [...local.tasks.quick];
    remote.tasks.quick.forEach(rt => {
        if (!localTaskIds.has(rt.id)) {
            mergedQuickTasks.push(rt);
        } else {
            // If completed on either device, keep completed
            if (rt.completed) {
                const idx = mergedQuickTasks.findIndex(t => t.id === rt.id);
                if (idx !== -1 && mergedQuickTasks[idx]) mergedQuickTasks[idx]!.completed = true;
            }
        }
    });

    // 3. Union Goals
    const localLifeGoalIds = new Set(local.goals.life.map(g => g.id));
    const mergedLifeGoals = [
        ...local.goals.life,
        ...remote.goals.life.filter(g => !localLifeGoalIds.has(g.id))
    ];

    const localMoneyGoalIds = new Set(local.goals.money.map(g => g.id));
    const mergedMoneyGoals = [
        ...local.goals.money,
        ...remote.goals.money.filter(g => !localMoneyGoalIds.has(g.id))
    ];

    // 4. Union Counters & Events
    const localCountersMap = new Map<string, CounterItem>(local.counters.map(c => [c.id, c]));
    const mergedCounters: CounterItem[] = [];

    local.counters.forEach(locC => {
        const remC = remote.counters.find(c => c.id === locC.id);
        if (!remC) {
            mergedCounters.push(locC);
            return;
        }

        // Union events
        const locEvents = (locC.todayEvents || []);
        const remEvents = (remC.todayEvents || []);
        const eventSignatures = new Set(locEvents.map((e: any) => `${e.timestamp}_${e.amount}`));
        const newEvents = remEvents.filter((e: any) => !eventSignatures.has(`${e.timestamp}_${e.amount}`));
        const allEvents = [...locEvents, ...newEvents].sort((a: any, b: any) => (a.timestamp || 0) - (b.timestamp || 0));

        // Max todayCount or recomputed from today events
        const mergedTodayCount = Math.max(locC.todayCount || 0, remC.todayCount || 0);

        mergedCounters.push({
            ...remC,
            ...locC,
            todayCount: mergedTodayCount,
            backlog: Math.max(locC.backlog || 0, remC.backlog || 0),
            todayEvents: allEvents
        });
    });

    remote.counters.forEach(remC => {
        if (!localCountersMap.has(remC.id)) {
            mergedCounters.push(remC);
        }
    });

    // 5. Union Coins
    const localCoinIds = new Set(local.coins.entries.map(e => e.id));
    const mergedCoinsEntries = [
        ...local.coins.entries,
        ...remote.coins.entries.filter(e => !localCoinIds.has(e.id))
    ];
    const mergedCoinsTargets = { ...remote.coins.targets, ...local.coins.targets };

    // 6. Union Memos
    const mergedMemosByRoutine: Record<string, NoteItem[]> = {};
    const allRoutineIds = new Set([
        ...Object.keys(local.plans.byRoutine || {}),
        ...Object.keys(remote.plans.byRoutine || {})
    ]);
    allRoutineIds.forEach(rId => {
        const lNotes = local.plans.byRoutine?.[rId] || [];
        const rNotes = remote.plans.byRoutine?.[rId] || [];
        const lIds = new Set(lNotes.map(n => n.id));
        mergedMemosByRoutine[rId] = [...lNotes, ...rNotes.filter(n => !lIds.has(n.id))];
    });

    const localLifeMemoIds = new Set(local.plans.lifePlans.map(p => p.id));
    const mergedLifeMemos = [
        ...local.plans.lifePlans,
        ...remote.plans.lifePlans.filter(p => !localLifeMemoIds.has(p.id))
    ];

    // 7. Milestones & Quotes
    const mergedMilestones = { ...remote.milestones, ...local.milestones };
    const localQuoteIds = new Set(local.quotes.map(q => q.id));
    const mergedQuotes = [
        ...local.quotes,
        ...remote.quotes.filter(q => !localQuoteIds.has(q.id))
    ];

    return {
        version: Math.max(local.version, remote.version),
        updatedAt: new Date().toISOString(),
        revision: Math.max(local.revision || 1, remote.revision || 1) + 1,
        activeRoutineId: local.activeRoutineId || remote.activeRoutineId,
        routines: mergedRoutines,
        plans: {
            byRoutine: mergedMemosByRoutine,
            foldersByRoutine: { ...remote.plans.foldersByRoutine, ...local.plans.foldersByRoutine },
            lifePlans: mergedLifeMemos,
            lifeFolders: [...local.plans.lifeFolders]
        },
        goals: {
            life: mergedLifeGoals,
            money: mergedMoneyGoals
        },
        tasks: {
            quick: mergedQuickTasks
        },
        counters: mergedCounters,
        milestones: mergedMilestones,
        ...(local.milestonesDone || remote.milestonesDone ? { milestonesDone: { ...(remote.milestonesDone || {}), ...(local.milestonesDone || {}) } } : {}),
        coins: {
            entries: mergedCoinsEntries,
            targets: mergedCoinsTargets
        },
        quotes: mergedQuotes,
        settings: {
            currency: local.settings.currency || remote.settings.currency,
            aiConfig: { ...remote.settings.aiConfig, ...local.settings.aiConfig }
        },
        contentDispatch: local.contentDispatch || remote.contentDispatch
    };
};

export const exportLocalData = (): string => {
    const state = storageManager.getState();
    return JSON.stringify(canonicalizeJson(state));
};

export const importLocalData = (jsonStr: string): boolean => {
    isImporting = true;
    try {
        const remoteState = normalizeRemotePayload(jsonStr);
        const currentState = storageManager.getState();

        // Perform granular union merge with local state
        const merged = granularUnionMerge(currentState, remoteState);

        // Update unified storage without marking unpushed
        storageManager.setState(merged, false);

        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('whatchadoin_cloud_sync_applied'));
        }
        return true;
    } catch (e) {
        logSync('error', 'Failed to parse remote sync data', e);
        return false;
    } finally {
        isImporting = false;
    }
};

export const pullFromGist = async (
    targetToken = gistToken,
    targetId = gistId,
    targetFilename = gistFilename
): Promise<{
    data: string | null;
    error?: string;
    errorType?: SyncErrorType;
    remoteUpdatedAt?: string;
}> => {
    if (!targetToken || !targetId) {
        return { data: null, error: 'Token and Gist ID are required.', errorType: 'auth' };
    }

    logSync('info', `Reading remote Gist ${targetId.slice(0, 8)}... (${targetFilename})`);

    try {
        const authHeader = targetToken.startsWith('Bearer ') ? targetToken : `Bearer ${targetToken}`;
        const url = `https://api.github.com/gists/${targetId}?_ts=${Date.now()}`;
        const res = await fetch(url, {
            headers: {
                Authorization: authHeader,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
            }
        });

        if (!res.ok) {
            const err = await parseGitHubError(res);
            logSync('error', `Failed to read Gist: ${err.message}`, {
                status: res.status, statusText: res.statusText, gistId: targetId
            });
            return { data: null, error: err.message, errorType: err.type };
        }

        const gist = await res.json();
        const content = gist.files?.[targetFilename]?.content ?? '';
        const remoteUpdatedAt = gist.updated_at;
        logSync('info', `Retrieved Gist ${targetId.slice(0, 8)}: file "${targetFilename}" ${content ? `(${content.length} characters)` : 'is empty or not yet created'}`);
        return { data: content, remoteUpdatedAt };
    } catch (e: any) {
        const msg = e?.message || 'Network request failed';
        const errText = `Network error: ${msg}. Check internet connection or ad-blockers.`;
        logSync('error', errText, e);
        return { data: null, error: errText, errorType: 'network' };
    }
};

/**
 * Pushes state to GitHub Gist with 0-API call idempotency check,
 * and safe 64KB boundary handling for mobile keepalive requests.
 */
export const pushToGist = async (
    force = false,
    options: { keepalive?: boolean } = {},
    targetToken = gistToken,
    targetId = gistId,
    targetFilename = gistFilename
): Promise<{
    success: boolean;
    error?: string;
    errorType?: SyncErrorType;
}> => {
    if (!targetToken || !targetId) {
        return { success: false, error: 'Token and Gist ID are required.', errorType: 'auth' };
    }

    if (isSyncing) {
        logSync('info', 'Push already in progress. Queueing follow-up sync.');
        syncQueuedWhileBusy = true;
        return { success: true };
    }

    const currentStr = exportLocalData();

    // Idempotency: Skip push if local state is identical to last sync
    if (!force && (currentStr === lastSyncedStr)) {
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(STORAGE_KEYS.HAS_UNPUSHED);
        }
        updateSyncState({ status: 'idle' });
        logSync('info', 'Push skipped: Local state is identical to last sync (0 API calls).');
        return { success: true };
    }

    isSyncing = true;
    updateSyncState({ status: 'syncing' });
    logSync('info', `Pushing data to Gist ${targetId.slice(0, 8)}: file "${targetFilename}" (${currentStr.length} bytes)...`);

    try {
        const authHeader = targetToken.startsWith('Bearer ') ? targetToken : `Bearer ${targetToken}`;
        const payloadBody = JSON.stringify({
            files: {
                [targetFilename]: {
                    content: currentStr
                }
            }
        });

        // Browser keepalive limit check (64KB max)
        const fetchOptions: RequestInit = {
            method: 'PATCH',
            headers: {
                Authorization: authHeader,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'Content-Type': 'application/json',
            },
            body: payloadBody
        };

        if (options.keepalive && payloadBody.length < 60_000) {
            fetchOptions.keepalive = true;
        }

        const res = await fetch(`https://api.github.com/gists/${targetId}`, fetchOptions);

        if (res.ok) {
            lastSyncedStr = currentStr;
            const nowIso = new Date().toISOString();
            if (typeof localStorage !== 'undefined') {
                localStorage.removeItem(STORAGE_KEYS.HAS_UNPUSHED);
                localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, nowIso);
            }
            updateSyncState({ status: 'idle', lastSyncedAt: nowIso, lastError: null, errorType: null });
            logSync('success', `Synced to Gist successfully! File: "${targetFilename}" (${currentStr.length} bytes)`, {
                gistId: targetId,
                filename: targetFilename,
                size: currentStr.length,
                timestamp: new Date().toLocaleTimeString()
            });
            return { success: true };
        } else {
            const err = await parseGitHubError(res);
            updateSyncState({ status: 'error', lastError: err.message, errorType: err.type });
            logSync('error', `Failed to push to Gist: ${err.message}`, {
                status: res.status, statusText: res.statusText
            });
            return { success: false, error: err.message, errorType: err.type };
        }
    } catch (e: any) {
        const msg = e?.message || 'Network request failed';
        const errText = `Network error: ${msg}. Check internet connection or ad-blockers.`;
        updateSyncState({ status: 'error', lastError: errText, errorType: 'network' });
        logSync('error', `Failed to push to Gist: ${errText}`, e);
        return { success: false, error: errText, errorType: 'network' };
    } finally {
        isSyncing = false;
        if (syncQueuedWhileBusy) {
            syncQueuedWhileBusy = false;
            setTimeout(() => {
                pushToGist(false, {}, targetToken, targetId, targetFilename).catch(console.error);
            }, 100);
        }
    }
};

export const triggerManualSync = async (forcePush = false): Promise<{
    success: boolean;
    error?: string;
    errorType?: SyncErrorType;
}> => {
    if (!gistToken || !gistId) {
        const err = 'Cloud Sync is not configured. Please enter your Token and Gist ID in Settings.';
        updateSyncState({ status: 'unconfigured', lastError: err });
        return { success: false, error: err, errorType: 'auth' };
    }

    if (forcePush) {
        logSync('info', 'Manual Force Push triggered...');
        return await pushToGist(true);
    }

    logSync('info', 'Manual Sync triggered: Checking remote Gist...');
    updateSyncState({ status: 'syncing' });

    // Non-destructive: If local has unpushed changes, push local up instead of wiping!
    if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.HAS_UNPUSHED) === 'true') {
        logSync('info', 'Manual Sync: Unpushed local changes detected. Pushing to Gist...');
        return await pushToGist(true);
    }

    const pullResult = await pullFromGist();
    if (pullResult.error) {
        updateSyncState({ status: 'error', lastError: pullResult.error, errorType: pullResult.errorType });
        return { success: false, error: pullResult.error, errorType: pullResult.errorType };
    }

    const remoteData = pullResult.data;

    if (remoteData && remoteData !== '{}' && remoteData.trim() !== '') {
        importLocalData(remoteData);
        lastSyncedStr = exportLocalData();
        const nowIso = new Date().toISOString();
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(STORAGE_KEYS.HAS_UNPUSHED);
            localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, nowIso);
        }
        updateSyncState({ status: 'idle', lastSyncedAt: nowIso, lastError: null });
        return { success: true };
    } else {
        // Remote is empty, push local state
        return await pushToGist(true);
    }
};

export const saveSyncConfig = async (
    token: string,
    id: string,
    filename?: string
): Promise<{
    success: boolean;
    error?: string;
    errorType?: SyncErrorType;
    action?: 'pushed' | 'imported' | 'disconnected';
    reloaded?: boolean;
}> => {
    const cleanToken = token.trim();
    const cleanId = id.trim();
    const cleanFilename = (filename || 'whatchadoin_data.json').trim();

    if (!cleanToken && !cleanId) {
        // Disconnect
        SYNC_METADATA_KEYS.forEach(k => {
            if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
        });
        gistToken = '';
        gistId = '';
        gistFilename = 'whatchadoin_data.json';
        updateSyncState({ status: 'unconfigured', lastSyncedAt: null, lastError: null, errorType: null });
        logSync('info', 'Cloud Sync disconnected.');
        return { success: true, action: 'disconnected' };
    }

    logSync('info', 'Verifying Cloud Sync credentials with GitHub Gist...');
    updateSyncState({ status: 'syncing', lastError: null, errorType: null });

    // Test connection by pulling
    const pullResult = await pullFromGist(cleanToken, cleanId, cleanFilename);

    if (pullResult.error) {
        // Nothing was saved: a device that was not connected stays "disconnected" (the form shows the error).
        if (!gistToken || !gistId) updateSyncState({ status: 'unconfigured', lastError: null, errorType: null });
        else updateSyncState({ status: 'error', lastError: pullResult.error, errorType: pullResult.errorType });
        logSync('error', `Save & Sync failed during verification: ${pullResult.error}`);
        return { success: false, error: pullResult.error, errorType: pullResult.errorType };
    }

    // Valid credentials: save
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem('whatchadoin_gist_token', cleanToken);
        localStorage.setItem('whatchadoin_gist_id', cleanId);
        localStorage.setItem('whatchadoin_gist_filename', cleanFilename);
    }
    gistToken = cleanToken;
    gistId = cleanId;
    gistFilename = cleanFilename;

    // Sync to .sync_config.json on disk if running on localhost dev server
    if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
        fetch('/api/sync-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gistToken: cleanToken, gistId: cleanId, gistFilename: cleanFilename })
        }).catch(() => {});
    }

    const remoteData = pullResult.data;

    if (remoteData && remoteData !== '{}' && remoteData.trim() !== '') {
        importLocalData(remoteData);
        lastSyncedStr = exportLocalData();
        const nowIso = new Date().toISOString();
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(STORAGE_KEYS.HAS_UNPUSHED);
            localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, nowIso);
        }
        updateSyncState({ status: 'idle', lastSyncedAt: nowIso, lastError: null, errorType: null });
        logSync('success', 'Remote data successfully imported.');
        return { success: true, action: 'imported', reloaded: true };
    }

    // Remote empty: push local state
    logSync('info', `Remote Gist file is empty or "{}". Pushing local state to initialize cloud backup...`);
    const pushResult = await pushToGist(true, {}, cleanToken, cleanId, cleanFilename);
    if (!pushResult.success) {
        return { success: false, error: pushResult.error, errorType: pushResult.errorType };
    }

    return { success: true, action: 'pushed' };
};

export const initSync = (onRemoteUpdate?: () => void) => {
    // Credentials come from localStorage only: the dev bridge never returns the token (it only reports configured/not).

    // Pure Local Mode (Section 5.1): completely silent, 0 errors, no timers
    if (!gistToken || !gistId) {
        updateSyncState({ status: 'unconfigured', lastError: null });
        logSync('info', 'Cloud Sync is not configured. Pure Local Mode active.');
        return;
    }

    updateSyncState({ status: 'syncing' });
    logSync('info', `Initializing Cloud Sync with Gist ${gistId.slice(0, 8)}...`);

    // Non-Destructive Startup Protection (Section 5.4):
    const hasUnpushedLocal = typeof localStorage !== 'undefined' &&
        localStorage.getItem(STORAGE_KEYS.HAS_UNPUSHED) === 'true';

    if (hasUnpushedLocal) {
        logSync('info', 'Unpushed local changes detected on boot. Pulling and merging with remote first...');
        pullFromGist().then(async res => {
            if (!res.error && res.data && res.data !== '{}' && res.data.trim() !== '') {
                importLocalData(res.data);
            }
            if (!res.error) {
                await pushToGist(true);
            } else {
                updateSyncState({ status: 'error', lastError: res.error, errorType: res.errorType });
                logSync('warn', `Could not reach Gist on startup, deferred push: ${res.error}`);
            }
        }).catch(err => {
            logSync('warn', `Startup merge-and-push failed: ${err?.message || err}`);
        });
        return;
    }

    // Pull on load
    pullFromGist().then(res => {
        if (res.error) {
            updateSyncState({ status: 'error', lastError: res.error, errorType: res.errorType });
            logSync('warn', `Could not reach Gist on startup, operating in offline mode: ${res.error}`);
            return;
        }

        const remoteData = res.data;

        if (typeof localStorage !== 'undefined' && localStorage.getItem('whatchadoin_force_sync_push') === 'true') {
            localStorage.removeItem('whatchadoin_force_sync_push');
            pushToGist(true).catch(console.error);
            return;
        }

        if (remoteData && remoteData !== '{}' && remoteData.trim() !== '') {
            const success = importLocalData(remoteData);
            if (success) {
                lastSyncedStr = exportLocalData();
                const nowIso = new Date().toISOString();
                if (typeof localStorage !== 'undefined') {
                    localStorage.removeItem(STORAGE_KEYS.HAS_UNPUSHED);
                    localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, nowIso);
                }
                updateSyncState({ status: 'idle', lastSyncedAt: nowIso, lastError: null });
                logSync('success', 'Initial sync: Loaded remote data from Gist.');
                if (onRemoteUpdate) onRemoteUpdate();
            } else {
                updateSyncState({ status: 'error', lastError: 'Failed to parse remote sync data.' });
            }
        } else {
            // Gist file is empty, push initial local data
            logSync('info', 'Gist file is empty, pushing initial local data...');
            pushToGist(true).catch(console.error);
        }
    }).catch(e => {
        const err = e?.message || 'Unknown error during startup sync';
        updateSyncState({ status: 'error', lastError: err });
        logSync('error', `Error during startup sync: ${err}`, e);
    });

    // 2-Minute Batching Engine (Section 5.2):
    // Listen to StorageManager state updates
    storageManager.subscribe(() => {
        if (isImporting) return;
        if (!gistToken || !gistId) return;

        updateSyncState({ status: 'pending' });

        // Schedule push timer for 2 minutes (120,000ms)
        clearTimeout(syncTimeout);
        syncTimeout = setTimeout(() => {
            pushToGist().catch(console.error);
        }, SYNC_TIMINGS.BATCH_INTERVAL_MS);
    });

    // Mobile Lifecycle Flush with keepalive (Section 5.3):
    if (typeof window !== 'undefined') {
        const flushSyncOnLeave = () => {
            if (
                localStorage.getItem(STORAGE_KEYS.HAS_UNPUSHED) === 'true' &&
                gistToken &&
                gistId &&
                !isSyncing
            ) {
                clearTimeout(syncTimeout);
                pushToGist(true, { keepalive: true }).catch(console.error);
            }
        };

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                flushSyncOnLeave();
            }
        });

        window.addEventListener('pagehide', flushSyncOnLeave);
    }
};
