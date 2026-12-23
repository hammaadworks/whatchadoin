/**
 * The one loader: every path that reads a planner state (app storage, Gist pull, backup import, MCP file and Gist)
 * calls `loadState`, so a new field is added here once and no reader drops it. Pure, imports with extensions only,
 * so plain-node MCP can load it. Writes are gated separately by stateShape.ts.
 */
import type { GoalRescanState, MemosState, Routine, WhatchadoinState } from '../types/schema.ts';
import { sanitizeRoutine } from '../utils.ts';
import { setWeekStart, ymdLocal } from './localDate.ts';
import { milestoneIdentity, type PublicMilestones } from './publicItems.ts';
import { migrateRoutineTimeLogs } from './timeLog.ts';
import { fillRoutine } from './templateBlocks.ts';
import { paintGoals, paintRoutine, sanitizeAreas } from './lifeAreas.ts';
import { sanitizeQuoteCollections, sanitizeQuotes } from './quotes.ts';

export const createDefaultState = (): WhatchadoinState => ({
    version: 1,
    updatedAt: new Date().toISOString(),
    revision: 1,
    activeRoutineId: 'routine-1',
    routines: [{
        id: 'routine-1',
        name: 'Routine 1',
        desc: 'Default Routine',
        start: ymdLocal(new Date()),
        end: '',
        routineGoals: [],
        habits: [],
        templates: [{ id: 't1', name: 'Default Template', blocks: [] }],
        activeTemplateId: 't1',
        dayMapping: { Sunday: 't1', Monday: 't1', Tuesday: 't1', Wednesday: 't1', Thursday: 't1', Friday: 't1', Saturday: 't1' },
        dailyLogs: {},
        habitProgress: {},
        habitBundles: []
    }],
    plans: { byRoutine: {}, foldersByRoutine: {}, lifePlans: [], lifeFolders: [] },
    goals: { life: [], money: [] },
    tasks: { quick: [] },
    counters: [],
    milestones: {},
    milestonesPublic: {},
    coins: { entries: [], targets: {} },
    quotes: [],
    quoteCollections: [],
    settings: { currency: 'USD', aiConfig: {} },
    timeLogs: []
});

type Raw = Record<string, any>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
/** The first argument that is a list, else []. Current key first, then the older names. */
const listOf = (...vs: unknown[]): any[] => (vs.find(Array.isArray) as any[] | undefined) ?? [];
/** The first argument that is a plain object, else {}. */
const objOf = (...vs: unknown[]): Raw => vs.find(isObj) ?? {};

/** Any input (current file, flat backup, `whatchadoin_*` export, junk) as a whole state. Never throws. */
export function loadState(input: unknown): WhatchadoinState {
    if (!isObj(input)) return createDefaultState();
    const raw = Object.keys(input).some((k) => k.startsWith('whatchadoin_')) ? fromLegacyDict(input) : input;
    const settings = objOf(raw.settings);
    setWeekStart(settings.weekStart); // the one week rule follows the stored setting (localDate weekStartOf, D114)
    const lifeAreas = Array.isArray(settings.lifeAreas) ? sanitizeAreas(settings.lifeAreas) : undefined;
    const goalRescan = settings.goalRescan === undefined ? undefined : sanitizeGoalRescan(settings.goalRescan);
    const goals = paintGoals({ life: listOf(raw.goals?.life, raw.lifeGoals), money: listOf(raw.goals?.money, raw.moneyGoals) }, lifeAreas);
    const routines: Routine[] = (listOf(raw.routines).length ? raw.routines.map(sanitizeRoutine) : createDefaultState().routines)
        .map((r: Routine) => fillRoutine(paintRoutine(r, lifeAreas), goals));
    // At least one routine stays live (two devices could each archive the other's active one); it is the one to show.
    if (routines.every((r) => r.archivedAt)) delete (routines.find((r) => r.id === raw.activeRoutineId) ?? routines[0]!).archivedAt;
    const live = routines.filter((r) => !r.archivedAt);
    const quoteCollections = sanitizeQuoteCollections(raw.quoteCollections);
    return {
        version: raw.version || 1,
        updatedAt: raw.updatedAt || new Date().toISOString(),
        revision: typeof raw.revision === 'number' ? raw.revision : 1,
        ...(typeof raw.lineage === 'string' && raw.lineage ? { lineage: raw.lineage } : {}),
        activeRoutineId: live.some((r) => r.id === raw.activeRoutineId) ? raw.activeRoutineId : live[0]!.id,
        routines,
        plans: memosFrom(raw),
        goals,
        tasks: { quick: listOf(raw.tasks?.quick, raw.quickTasks) },
        counters: listOf(raw.counters),
        milestones: objOf(raw.milestones),
        milestonesPublic: isObj(raw.milestonesPublic) ? keepLivePublic(raw.milestonesPublic, objOf(raw.milestones))
            : publicMilestonesFromTags(raw, routines.find((r) => r.id === raw.activeRoutineId) ?? routines[0]!),
        ...(isObj(raw.milestonesDone) ? { milestonesDone: raw.milestonesDone } : {}),
        coins: { entries: listOf(raw.coins?.entries, raw.coinsEntries), targets: objOf(raw.coins?.targets, raw.coinsTargets) },
        quotes: sanitizeQuotes(raw.quotes, quoteCollections),
        quoteCollections,
        // settings keys this loader does not name yet are kept, so a newer build's setting survives an older reader
        settings: { ...settings, currency: settings.currency || raw.currency || 'USD', aiConfig: objOf(settings.aiConfig, raw.aiConfig), ...(lifeAreas ? { lifeAreas } : {}), ...(goalRescan ? { goalRescan } : {}) },
        timeLogs: timeLogsFrom(raw, routines),
        ...(isObj(raw.timer) && typeof raw.timer.habitId === 'string' && !Number.isNaN(Date.parse(raw.timer.start)) ? { timer: { habitId: raw.timer.habitId, start: raw.timer.start, ...(typeof raw.timer.routineId === 'string' ? { routineId: raw.timer.routineId } : {}) } } : {})
    };
}

/**
 * The shared list. Files from before 2026-12-07 keep logs per routine: they move here and leave the routine. An older
 * build may still write a routine log after that, so any not already here (by id) are added, never dropped.
 */
function timeLogsFrom(raw: Raw, routines: Routine[]) {
    const old = migrateRoutineTimeLogs(routines);
    routines.forEach((r) => { delete r.timeLogs; }); // sanitizeRoutine returned copies
    const list = listOf(raw.timeLogs);
    return [...list, ...old.filter((o) => !list.some((e) => e?.id === o.id))];
}

const blocksOf = (text: unknown) => String(text ?? '').split('\n\n').filter(b => b.trim());

/** Saved milestone flags, minus those whose milestone no longer exists (renamed or deleted by another writer). */
function keepLivePublic(saved: Raw, milestones: Raw): PublicMilestones {
    const out: PublicMilestones = {};
    for (const [date, ids] of Object.entries(saved)) {
        const live = new Set(blocksOf(milestones[date]).map(milestoneIdentity));
        const kept = listOf(ids).filter((id) => live.has(id));
        if (kept.length) out[date] = kept;
    }
    return out;
}

/**
 * One-time migration (files before 2026-12-07): a milestone was public when its text said "[public]" or it was
 * tagged (@Read-Quran) to a public goal or a public habit/routine goal of the active routine. Turn that into flags
 * so nothing visible changes.
 */
function publicMilestonesFromTags(raw: Raw, active: Routine): PublicMilestones {
    const slug = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '-');
    const r: any = active; // the views only ever matched the ACTIVE routine's items; other routines' must not leak in
    const publicNames = new Set([
        ...listOf(r.routineGoals), ...listOf(r.habits, r.habits?.daily), ...listOf(r.habits?.weekly),
        ...listOf(raw.goals?.life, raw.lifeGoals), ...listOf(raw.goals?.money, raw.moneyGoals)
    ].filter((g) => g?.isPublic || /\[public\]/i.test(String(g?.name ?? ''))).map((g) => slug(g.name)));
    const out: PublicMilestones = {};
    for (const [date, text] of Object.entries(objOf(raw.milestones))) {
        const ids = blocksOf(text).filter((b) => /\[public\]/i.test(b) ||
            (b.match(/@([^\s*]+)/g) || []).some((t) => publicNames.has(slug(t.slice(1))))).map(milestoneIdentity);
        if (ids.length) out[date] = [...new Set(ids)];
    }
    return out;
}

/** Memos are saved under 'plans' until the key rename (tasks/open/2026-12-02_memo-state-key-rename.md); flat backups used allPlans. */
function memosFrom(raw: Raw): MemosState {
    const m = objOf(raw.plans, raw.memos);
    return {
        byRoutine: objOf(m.byRoutine, raw.allPlans),
        foldersByRoutine: objOf(m.foldersByRoutine, raw.allFolders),
        lifePlans: listOf(m.lifePlans, m.lifeMemos, raw.lifePlans),
        lifeFolders: listOf(m.lifeFolders, raw.lifeFolders)
    };
}

/** An old export where every section was a JSON string under its localStorage key. One unreadable key loses only itself. */
function fromLegacyDict(d: Raw): Raw {
    const json = (k: string): any => { try { return typeof d[k] === 'string' ? JSON.parse(d[k]) : undefined; } catch { return undefined; } };
    const byPrefix = (prefix: string, skip?: string): Raw => Object.fromEntries(Object.keys(d)
        .filter((k) => k.startsWith(prefix) && k !== skip && !(prefix === 'whatchadoin_plans_' && k.startsWith('whatchadoin_plans_folders_')))
        .map((k) => [k.slice(prefix.length), json(k)]));
    return {
        routines: json('whatchadoin_routines'),
        activeRoutineId: d.whatchadoin_active_routine_id,
        goals: { life: json('whatchadoin_life_goals'), money: json('whatchadoin_money_goals') },
        tasks: { quick: json('whatchadoin_quick_tasks') },
        counters: json('whatchadoin_counters'),
        milestones: json('whatchadoin_milestones'),
        coins: { entries: json('whatchadoin_coins_entries'), targets: json('whatchadoin_coins_targets') },
        quotes: json('whatchadoin_quotes'),
        settings: { currency: d.whatchadoin_currency, aiConfig: json('whatchadoin_ai_config') },
        plans: {
            byRoutine: byPrefix('whatchadoin_plans_', 'whatchadoin_plans_folders'),
            foldersByRoutine: byPrefix('whatchadoin_plans_folders_'),
            lifePlans: json('whatchadoin_life_plans'),
            lifeFolders: json('whatchadoin_life_plans_folders')
        }
    };
}

/** whatchadoin_ai's goal rescan bookkeeping (D24, D31): when it last ran, names never to re-add, and what it added. */
export function sanitizeGoalRescan(raw: unknown): GoalRescanState {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const names = Array.isArray(r.doNotReAdd) ? r.doNotReAdd.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(-500) : [];
    const added = Array.isArray(r.added) ? (r.added as Array<Record<string, unknown>>).filter(a => a && typeof a.id === 'string' && typeof a.name === 'string').map(a => ({ id: a.id as string, name: a.name as string })).slice(-500) : [];
    const c = r.cursor as { mtime?: unknown; key?: unknown } | undefined;
    const cursor = c && Number.isFinite(Number(c.mtime)) && typeof c.key === 'string' ? { cursor: { mtime: Number(c.mtime), key: c.key } } : {};
    return { ...(typeof r.lastRescanAt === 'string' ? { lastRescanAt: r.lastRescanAt } : {}), doNotReAdd: [...new Set(names)], added, ...cursor };
}
