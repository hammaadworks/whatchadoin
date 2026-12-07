import crypto from 'node:crypto';
import {
    store,
    DAYS_OF_WEEK,
    getTodayDateStr,
    formatDate,
    normalizeDayName,
    normalizeDayMapping,
    parseTimeStringToMinutes,
    formatMinutesToTime,
    vaultRoot,
    vaultJournalFolder
} from './store.ts';
import { parseDuration } from '../src/utils.ts';
import { parseTags } from '../src/utils/habitTags.ts';
import { parseCounterSteps, nextCounterStep, counterStepsTotal, counterStepProgress, applyStepDelta, clearStepsIfReset, findStepIndex, rebaseSteps } from '../src/utils/counterSteps.ts';
import fs from 'node:fs';
import path from 'node:path';
import { isReservedRoutineName, safeNoteName } from '../src/services/memoScope.ts';
import { findByNameOrId, normName, renameHabitBlocks } from '../src/utils/lookup.ts';
import { appendJournalMemo, buildDailyGist, carriesOver, dueOn, setHabitDone, setHabitsDone, tickJournalHabit } from '../src/utils/dailyGist.ts';
import { appendEntry, entriesOn, journalEntry, journalMemoId, journalTitle, newJournalNote } from '../src/utils/journal.ts';
import type { CounterItem, Routine } from './types.ts';

// Handlers Map
export const handlers: Record<string, (args: any) => Promise<any> | any> = {};

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Normalized name used for idempotency matching: trimmed, whitespace collapsed, case-folded. */
export { normName };

/** `name` is canonical (the app's field); `text` and `title` are accepted as input aliases. */
function pickName(inputs: any): string {
    const v = inputs?.name ?? inputs?.text ?? inputs?.title;
    return typeof v === 'string' ? v.trim() : (v === undefined || v === null ? '' : String(v).trim());
}

function clientIdOf(inputs: any): string | null {
    const raw = inputs?.clientId;
    if (raw === undefined || raw === null || raw === '') return null;
    const id = String(raw).trim();
    if (!id || id.length > 128) throw new Error('clientId must be a non-empty string of at most 128 characters.');
    return id;
}

function newId(inputs: any, fallback?: () => string): string {
    return clientIdOf(inputs) || (fallback ? fallback() : crypto.randomUUID());
}

/**
 * Idempotency rule shared by every add_* / create_* tool:
 * 1. If `clientId` is given, the item with that id in the same scope is the match (created with that id if absent).
 * 2. Otherwise, an item in the same scope whose normalized key equals the new one is the match
 *    (skipped when `allowDuplicate: true`).
 * A match is returned unchanged with `deduped: true`; nothing is written.
 */
function findExisting<T extends Record<string, any>>(items: T[], inputs: any, keyOf: (item: T) => string, newKey: string, consider: (item: T) => boolean = () => true): T | null {
    const cid = clientIdOf(inputs);
    if (cid) return items.find(i => i && i.id === cid) || null;
    if (inputs?.allowDuplicate === true || !newKey) return null;
    return items.find(i => i && consider(i) && keyOf(i) === newKey) || null;
}

function deduped(kind: string, label: string, item: any, extra: Record<string, unknown> = {}) {
    return { success: true, deduped: true, [kind]: item, ...extra, message: `${kind[0]!.toUpperCase()}${kind.slice(1)} '${label}' already exists; nothing added (idempotent).` };
}

function requireActive(): Routine {
    const active = store.getActiveRoutine();
    if (!active) throw new Error('No active routine found.');
    return active;
}

function habitsOf(r: Routine | null | undefined): any[] {
    if (!r) return [];
    return Array.isArray(r.habits) ? r.habits : [...(r.habits?.daily || []), ...(r.habits?.weekly || [])];
}


function minutesOf(v: unknown, fallback = 0): number {
    if (typeof v === 'number') return v;
    const d = parseDuration(v as any);
    return d || fallback;
}

function habitMinutes(h: any): number {
    return typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');
}

/** Looks up a weekday's template id in a mapping that may use names, lowercase, short names or numeric keys. */
function mappedTemplateId(mapping: Record<string, any> | undefined, day: string): string | undefined {
    if (!mapping) return undefined;
    const idx = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(day);
    return mapping[day] || mapping[day.toLowerCase()] || mapping[day.slice(0, 3)] || mapping[day.slice(0, 3).toLowerCase()] || mapping[idx] || mapping[String(idx)] || undefined;
}

function goalColor(active: Routine, kind: 'routine' | 'life' | 'money', id: string | undefined): string | undefined {
    if (!id) return undefined;
    const list: any[] = kind === 'routine' ? (active.routineGoals || []) : kind === 'life' ? store.getLifeGoals() : store.getMoneyGoals();
    return list.find(g => g.id === id)?.color;
}

function idList(...vals: unknown[]): string[] {
    const out: string[] = [];
    for (const v of vals) {
        if (Array.isArray(v)) v.forEach(x => { if (x) out.push(String(x)); });
        else if (v) out.push(String(v));
    }
    return [...new Set(out)];
}

// ---------------------------------------------------------------------------
// Counters: ported from src/utils/counterStore.ts (that module imports browser storage, so it cannot be imported here)
// ---------------------------------------------------------------------------

function addDays(dateStr: string, days: number): string {
    const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() + days);
    return formatDate(date);
}

function getSundayDate(dateStr: string): string {
    const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() - date.getDay());
    return formatDate(date);
}

function counterTarget(c: any): number {
    return Number(c.targetCount ?? c.target ?? 0) || 0;
}

function getTargetForDate(counter: any, dateStr: string): number {
    if (!Array.isArray(counter.targetHistory) || counter.targetHistory.length === 0) return counterTarget(counter);
    const sorted = [...counter.targetHistory].sort((a: any, b: any) => a.effectiveDate.localeCompare(b.effectiveDate));
    let active = counterTarget(counter);
    for (const entry of sorted) {
        if (dateStr >= entry.effectiveDate) active = entry.targetCount;
    }
    return active;
}

export function rolloverCounterIfNeeded(counter: CounterItem, todayStr: string): CounterItem {
    return clearStepsIfReset(rolloverCounterBase(counter, todayStr)); // any-order umbrella items restart with the period
}

function rolloverCounterBase(counter: CounterItem, todayStr: string): CounterItem {
    if (counter.cadence === 'total') {
        return { ...counter, lastActiveDate: counter.lastActiveDate || todayStr, todayCount: counter.todayCount || 0, backlog: 0, pastDaysCount: counter.pastDaysCount || 0, pastTotalDid: counter.pastTotalDid || 0, todayEvents: counter.todayEvents || [] };
    }
    if (!counter.lastActiveDate) {
        return { ...counter, lastActiveDate: todayStr, todayCount: counter.todayCount || 0, backlog: counter.backlog || 0, pastDaysCount: counter.pastDaysCount || 0, pastTotalDid: counter.pastTotalDid || 0, todayEvents: counter.todayEvents || [] };
    }
    if (counter.cadence !== 'weekly') { // daily (default)
        if (counter.lastActiveDate >= todayStr) return counter;
        let cur = counter.lastActiveDate;
        let runningBacklog = counter.backlog || 0;
        let pastDaysCount = counter.pastDaysCount || 0;
        let pastTotalDid = counter.pastTotalDid || 0;
        const dayDid = counter.todayCount || 0;
        runningBacklog += getTargetForDate(counter, cur) - dayDid;
        pastDaysCount += 1;
        pastTotalDid += dayDid;
        cur = addDays(cur, 1);
        while (cur < todayStr) {
            runningBacklog += getTargetForDate(counter, cur);
            pastDaysCount += 1;
            cur = addDays(cur, 1);
        }
        return { ...counter, lastActiveDate: todayStr, todayCount: 0, backlog: runningBacklog, pastDaysCount, pastTotalDid, todayEvents: [] };
    }
    const lastSun = getSundayDate(counter.lastActiveDate);
    const todaySun = getSundayDate(todayStr);
    if (lastSun >= todaySun) return { ...counter, lastActiveDate: todayStr };
    let curSun = lastSun;
    let runningBacklog = counter.backlog || 0;
    let pastWeeksCount = counter.pastDaysCount || 0;
    let pastTotalDid = counter.pastTotalDid || 0;
    const weekDid = counter.todayCount || 0;
    runningBacklog += getTargetForDate(counter, curSun) - weekDid;
    pastWeeksCount += 1;
    pastTotalDid += weekDid;
    curSun = addDays(curSun, 7);
    while (curSun < todaySun) {
        runningBacklog += getTargetForDate(counter, curSun);
        pastWeeksCount += 1;
        curSun = addDays(curSun, 7);
    }
    return { ...counter, lastActiveDate: todayStr, todayCount: 0, backlog: runningBacklog, pastDaysCount: pastWeeksCount, pastTotalDid, todayEvents: [] };
}

function counterEvent(amount: number, why?: string) {
    const now = new Date();
    return {
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        timeStr: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        amount,
        ...(why && String(why).trim() ? { why: String(why).trim() } : {})
    };
}

/** Same as the app's recordCounterDelta: roll over first, clamp at 0, prepend an audit event. Mutates the array in place. */
function recordCounterDelta(counters: CounterItem[], counterId: string, delta: number, why?: string, itemIndex?: number): CounterItem {
    const idx = counters.findIndex(c => c.id === counterId);
    const rolled = rolloverCounterIfNeeded(counters[idx]!, getTodayDateStr());
    const stepped = applyStepDelta(rolled, delta, itemIndex);
    if (stepped.steps && stepped.delta === 0) { counters[idx] = { ...rolled, steps: stepped.steps }; return counters[idx]!; }
    delta = stepped.delta;
    if (!why && stepped.itemName && rolled.stepOrder === 'any') why = stepped.itemName;
    const newCount = Math.max(0, Math.round(((rolled.todayCount || 0) + delta) * 10000) / 10000);
    const updated = { ...rolled, ...(stepped.steps ? { steps: stepped.steps } : {}), todayCount: newCount, todayEvents: [counterEvent(delta, why), ...(rolled.todayEvents || [])] };
    counters[idx] = updated;
    return updated;
}

// ---------------------------------------------------------------------------
// 1. Read State
// ---------------------------------------------------------------------------
handlers['read_state'] = async () => {
    const active = store.getActiveRoutine();
    const routines = store.getRoutines();
    const lifeGoals = store.getLifeGoals();
    const moneyGoals = store.getMoneyGoals();
    const quickTasks = store.getQuickTasks();
    const counters = store.getCounters();
    const coins = store.getCoins();
    const currency = store.getCurrency();
    const rawHabits = habitsOf(active);

    const allWalletGoals = [
        ...lifeGoals.map((g: any) => ({ ...g, category: 'life' })),
        ...(active?.routineGoals || []).map((g: any) => ({ ...g, category: 'routine' })),
        ...moneyGoals.map((g: any) => ({ ...g, category: 'money' }))
    ];
    const walletTotalRemaining = allWalletGoals
        .filter((g: any) => !g.completed)
        .reduce((sum: number, g: any) => sum + (Number(g.cost) || 0), 0);

    return {
        coins,
        currency,
        routines: routines.map((r: any) => ({ id: r.id, name: r.name, start: r.start, end: r.end, isActive: r.id === active?.id })),
        activeRoutine: { id: active?.id, name: active?.name, start: active?.start, end: active?.end, activeTemplateId: active?.activeTemplateId },
        templates: (active?.templates || []).map((t: any) => ({
            id: t.id,
            name: t.name,
            blocksCount: (t.blocks || []).length,
            blocks: (t.blocks || []).map((b: any) => {
                const s = typeof b.startTime === 'number' ? b.startTime : parseTimeStringToMinutes(b.startTime);
                const d = minutesOf(b.duration);
                return { id: b.id, name: b.name, startTime: s, timeFormatted: formatMinutesToTime(s), duration: d, endTimeFormatted: formatMinutesToTime(s + d), color: b.color, routineGoalId: b.routineGoalId, isPublic: Boolean(b.isPublic) };
            })
        })),
        dayMapping: normalizeDayMapping(active?.dayMapping as any),
        habits: rawHabits.map((h: any) => {
            const d = habitMinutes(h);
            return {
                id: h.id,
                name: h.name,
                desc: h.desc || '',
                duration: d,
                time: h.time || `${d}m`,
                type: h.type || 'daily',
                color: h.color || undefined,
                routineGoalIds: idList(h.routineGoalIds, h.routineGoalId),
                lifeGoalIds: idList(h.lifeGoalIds),
                moneyGoalIds: idList(h.moneyGoalIds),
                isPublic: Boolean(h.isPublic)
            };
        }),
        lifeGoals: lifeGoals.map((g: any) => ({ ...g, isPublic: Boolean(g.isPublic) })),
        routineGoals: (active?.routineGoals || []).map((g: any) => ({ ...g, isPublic: Boolean(g.isPublic) })),
        moneyGoals: moneyGoals.map((g: any) => ({ ...g, isPublic: Boolean(g.isPublic) })),
        quickTasks: quickTasks.map((t: any) => ({ ...t, isPublic: Boolean(t.isPublic) })),
        counters,
        walletTotalRemaining,
        dailyLogs: active?.dailyLogs || {}
    };
};

// 2. Read Schedule
handlers['read_schedule'] = async (inputs: any = {}) => {
    const active = requireActive();
    const templates = active.templates || [];
    const dayMapping = (active.dayMapping || {}) as Record<string, any>;
    const normalizedTarget = inputs.day !== undefined ? normalizeDayName(inputs.day) : null;
    const targetDays = normalizedTarget ? [normalizedTarget] : DAYS_OF_WEEK;

    const scheduleByDay: Record<string, any> = {};
    for (const day of targetDays) {
        const tId = mappedTemplateId(dayMapping, day);
        const tmpl = templates.find((t: any) => t.id === tId) || templates.find((t: any) => t.id === active.activeTemplateId) || templates[0];
        scheduleByDay[day] = {
            templateId: tmpl?.id || null,
            templateName: tmpl?.name || 'Unassigned',
            blocks: (tmpl?.blocks || []).map((b: any) => {
                const s = typeof b.startTime === 'number' ? b.startTime : parseTimeStringToMinutes(b.startTime);
                const d = minutesOf(b.duration);
                return { id: b.id, name: b.name, startTime: formatMinutesToTime(s), endTime: formatMinutesToTime(s + d), durationMinutes: d, color: b.color };
            })
        };
    }

    return {
        routineName: active.name,
        scheduleByDay,
        habitBank: habitsOf(active).map((h: any) => ({ id: h.id, name: h.name, durationMinutes: habitMinutes(h), type: h.type || 'daily' })),
        routineGoals: (active.routineGoals || []).map((g: any) => ({ id: g.id, name: g.name, color: g.color, completed: Boolean(g.completed) }))
    };
};

// 3. Create Routine (idempotent by clientId or routine name)
handlers['create_routine'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("Routine name is required.");
    if (isReservedRoutineName(name)) throw new Error(`"${name}" is a memo word (life, public); pick another routine name.`);
    const state = store.getState();
    const existing = findExisting(state.routines as any[], inputs, r => normName(r.name), normName(name));
    if (existing) {
        if (state.activeRoutineId !== existing.id) { state.activeRoutineId = existing.id; store.save(); }
        return deduped('routine', existing.name, existing, { activeRoutineId: existing.id });
    }
    const newRoutine: Routine = {
        id: newId(inputs),
        name,
        desc: inputs.desc || '',
        start: inputs.start || getTodayDateStr(),
        end: inputs.end || '',
        routineGoals: [],
        habits: [],
        templates: [{ id: 't1', name: `${name} Schedule`, blocks: [] }],
        activeTemplateId: 't1',
        dayMapping: Object.fromEntries(DAYS_OF_WEEK.map(d => [d, 't1'])),
        timeLogs: {},
        dailyLogs: {},
        habitProgress: {},
        habitBundles: []
    };
    state.routines.push(newRoutine);
    state.activeRoutineId = newRoutine.id;
    store.save();
    return { success: true, routine: newRoutine, message: `Created routine '${name}' and set as active.` };
};

// 4. Switch Routine
handlers['switch_routine'] = async (inputs: any) => {
    const q = inputs.routineId || inputs.name;
    if (!q) throw new Error("routineId is required.");
    const target = findByNameOrId(store.getRoutines() as any[], q, q);
    if (!target) throw new Error(`Routine '${q}' not found.`);
    store.setActiveRoutineId(target.id);
    return { success: true, activeRoutineId: target.id, activeRoutineName: target.name, message: `Switched active routine to '${target.name}'.` };
};

// 5. Edit Routine
handlers['edit_routine'] = async (inputs: any) => {
    const routines = store.getRoutines();
    const rId = inputs.routineId || store.getState().activeRoutineId;
    const routine = findByNameOrId(routines as any[], rId, inputs.routineId);
    if (!routine) throw new Error(`Routine '${rId}' not found.`);
    if (inputs.name && isReservedRoutineName(inputs.name)) throw new Error(`"${inputs.name}" is a memo word (life, public); pick another routine name.`);
    if (inputs.name) routine.name = inputs.name;
    if (inputs.desc !== undefined) routine.desc = inputs.desc;
    if (inputs.start) routine.start = inputs.start;
    if (inputs.end !== undefined) routine.end = inputs.end;
    if (inputs.journalHabitId !== undefined) {
        const hid = String(inputs.journalHabitId || '').trim();
        if (hid && !habitsOf(routine).some(h => h.id === hid)) throw new Error(`Habit '${hid}' is not in routine '${routine.name}'.`);
        if (hid) routine.journalHabitId = hid; else delete routine.journalHabitId;
    }
    if (inputs.gistCounterIds !== undefined) {
        if (!Array.isArray(inputs.gistCounterIds)) throw new Error('gistCounterIds must be a list of counter ids.');
        const known = new Set(store.getCounters().map(c => c.id));
        const ids = [...new Set(inputs.gistCounterIds.map(String))] as string[];
        const unknown = ids.filter(id => !known.has(id));
        if (unknown.length) throw new Error(`Unknown counter id(s): ${unknown.join(', ')}.`);
        if (ids.length) routine.gistCounterIds = ids; else delete routine.gistCounterIds;
    }
    store.setRoutines(routines);
    return { success: true, routine, message: `Updated routine '${routine.name}'.` };
};

// 6. Delete Routine
handlers['delete_routine'] = async (inputs: any) => {
    const state = store.getState();
    if (state.routines.length <= 1) throw new Error("Cannot delete the only routine in the system.");
    const target = findByNameOrId(state.routines as any[], inputs.routineId, inputs.name || inputs.routineId);
    if (!target) throw new Error(`Routine '${inputs.routineId || inputs.name}' not found.`);
    state.routines = state.routines.filter(r => r.id !== target.id);
    if (state.activeRoutineId === target.id) state.activeRoutineId = state.routines[0]!.id;
    store.save();
    return { success: true, message: `Deleted routine '${target.name}'.` };
};

// ---------------------------------------------------------------------------
// Goals (fields mirror the app: id, name, desc, cost, color, isPublic, completed, createdAt ISO, type)
// ---------------------------------------------------------------------------

// 7. Add Life Goal
/** A goal's linked note: a vault-relative Markdown path ('' clears). Rejects anything that could escape the vault. */
function cleanNoteLink(v: unknown): string | null {
    if (v === undefined || v === null) return null;
    const p = String(v).trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (p === '') return '';
    if (!/\.md$/i.test(p) || p.split('/').some((seg) => seg === '..' || seg === '.')) throw new Error("noteLink must be a vault-relative path to a .md note, e.g. 'wiki/goals/Hajj.md'.");
    return p;
}

handlers['add_life_goal'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("Life goal name is required.");
    const goals = store.getLifeGoals();
    const existing = findExisting(goals as any[], inputs, g => normName(g.name), normName(name), g => !g.completed);
    if (existing) return deduped('goal', existing.name, existing);
    const newGoal = {
        id: newId(inputs),
        name,
        desc: inputs.desc || '',
        ...(cleanNoteLink(inputs.noteLink) ? { noteLink: cleanNoteLink(inputs.noteLink) } : {}),
        cost: inputs.cost ? Number(inputs.cost) : 0,
        ...(inputs.color ? { color: inputs.color } : {}),
        isPublic: Boolean(inputs.isPublic),
        completed: false,
        createdAt: new Date().toISOString(),
        type: 'life'
    };
    goals.push(newGoal);
    store.setLifeGoals(goals);
    return { success: true, goal: newGoal, message: `Added life goal '${name}'.` };
};

// 8. Add Routine Goal
handlers['add_routine_goal'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("Routine goal name is required.");
    const active = requireActive();
    const current = Array.isArray(active.routineGoals) ? active.routineGoals : [];
    const existing = findExisting(current as any[], inputs, g => normName(g.name), normName(name), g => !g.completed);
    if (existing) return deduped('goal', existing.name, existing);
    const newGoal = {
        id: newId(inputs),
        name,
        desc: inputs.desc || '',
        ...(cleanNoteLink(inputs.noteLink) ? { noteLink: cleanNoteLink(inputs.noteLink) } : {}),
        duration: inputs.duration || '30 min',
        lifeGoalId: inputs.linkedLifeGoalId || inputs.lifeGoalId || null,
        ...(inputs.cost !== undefined ? { cost: Number(inputs.cost) || 0 } : {}),
        ...(inputs.color ? { color: inputs.color } : {}),
        isPublic: Boolean(inputs.isPublic),
        completed: false,
        createdAt: new Date().toISOString(),
        type: 'routine'
    };
    store.updateActiveRoutine({ routineGoals: [...current, newGoal] });
    return { success: true, goal: newGoal, message: `Added routine goal '${name}' to routine '${active.name}'.` };
};

// 9. Add Money Goal
handlers['add_money_goal'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name || inputs.cost === undefined) throw new Error("name and cost are required.");
    const goals = store.getMoneyGoals();
    const existing = findExisting(goals as any[], inputs, g => normName(g.name), normName(name), g => !g.completed);
    if (existing) return deduped('goal', existing.name, existing);
    const newGoal = {
        id: newId(inputs),
        name,
        desc: inputs.desc || '',
        ...(cleanNoteLink(inputs.noteLink) ? { noteLink: cleanNoteLink(inputs.noteLink) } : {}),
        cost: Number(inputs.cost) || 0,
        color: inputs.color || '#8AC926',
        isPublic: Boolean(inputs.isPublic),
        completed: false,
        createdAt: new Date().toISOString(),
        type: 'money'
    };
    goals.push(newGoal);
    store.setMoneyGoals(goals);
    return { success: true, goal: newGoal, message: `Added money goal '${name}' with target ${newGoal.cost}.` };
};

type GoalHit = { category: 'routine' | 'life' | 'money'; list: any[]; index: number; commit: () => void };

/** Finds a goal across routine/life/money (honouring the optional `type` filter); exact name before substring. */
function locateGoal(inputs: any): GoalHit | null {
    const id = inputs.goalId;
    const name = inputs.name ?? inputs.text;
    const type = (inputs.type || 'any').toLowerCase();
    const active = requireActive();
    const scopes: Array<Omit<GoalHit, 'index'>> = [];
    if (type === 'any' || type === 'routine') {
        const list = [...(active.routineGoals || [])];
        scopes.push({ category: 'routine', list, commit: () => store.updateActiveRoutine({ routineGoals: list }) });
    }
    if (type === 'any' || type === 'life') {
        const list = store.getLifeGoals();
        scopes.push({ category: 'life', list, commit: () => store.setLifeGoals(list) });
    }
    if (type === 'any' || type === 'money') {
        const list = store.getMoneyGoals();
        scopes.push({ category: 'money', list, commit: () => store.setMoneyGoals(list) });
    }
    if (id) {
        for (const s of scopes) {
            const index = s.list.findIndex(g => g.id === id);
            if (index !== -1) return { ...s, index };
        }
    }
    const q = normName(name);
    if (!q) return null;
    for (const match of [(g: any) => normName(g.name) === q, (g: any) => normName(g.name).includes(q)]) {
        for (const s of scopes) {
            const index = s.list.findIndex(match);
            if (index !== -1) return { ...s, index };
        }
    }
    return null;
}

// 10. Toggle Goal
handlers['toggle_goal'] = async (inputs: any) => {
    const hit = locateGoal(inputs);
    if (!hit) throw new Error(`Goal '${inputs.goalId || inputs.name}' not found.`);
    const goal = hit.list[hit.index];
    goal.completed = inputs.completed !== undefined ? Boolean(inputs.completed) : !goal.completed;
    if (goal.completed) goal.completedAt = goal.completedAt || new Date().toISOString(); else delete goal.completedAt;
    hit.commit();
    return { success: true, category: hit.category, goal, message: `Marked ${hit.category} goal '${goal.name}' as ${goal.completed ? 'completed' : 'incomplete'}.` };
};

// 11. Edit Goal
handlers['edit_goal'] = async (inputs: any) => {
    const hit = locateGoal(inputs);
    if (!hit) throw new Error(`Goal '${inputs.goalId || inputs.name}' not found.`);
    const goal = hit.list[hit.index];
    if (inputs.newName) goal.name = inputs.newName;
    if (inputs.desc !== undefined) goal.desc = inputs.desc;
    if (inputs.cost !== undefined) goal.cost = Number(inputs.cost);
    if (inputs.color) goal.color = inputs.color;
    if (inputs.isPublic !== undefined) goal.isPublic = Boolean(inputs.isPublic);
    const link = cleanNoteLink(inputs.noteLink);
    if (link === '') delete goal.noteLink; else if (link) goal.noteLink = link;
    hit.commit();
    return { success: true, category: hit.category, goal, message: `Updated ${hit.category} goal '${goal.name}'.` };
};

// 12. Delete Goal
handlers['delete_goal'] = async (inputs: any) => {
    const hit = locateGoal(inputs);
    if (!hit) throw new Error(`Goal '${inputs.goalId || inputs.name}' not found.`);
    const removed = hit.list.splice(hit.index, 1)[0];
    hit.commit();
    return { success: true, message: `Deleted ${hit.category} goal '${removed.name}'.` };
};

// ---------------------------------------------------------------------------
// Habits
// ---------------------------------------------------------------------------

/** Goal links in the app's fields. Accepts the tool schema names (linked*Id), the app names (*GoalIds) and singular forms. */
function habitGoalLinks(inputs: any) {
    const routineGoalIds = idList(inputs.linkedRoutineGoalId, inputs.routineGoalId, inputs.routineGoalIds, inputs.linkedRoutineGoalIds);
    const lifeGoalIds = idList(inputs.linkedLifeGoalId, inputs.lifeGoalId, inputs.lifeGoalIds, inputs.linkedLifeGoalIds);
    const moneyGoalIds = idList(inputs.linkedMoneyGoalId, inputs.moneyGoalId, inputs.moneyGoalIds, inputs.linkedMoneyGoalIds);
    return { routineGoalIds, lifeGoalIds, moneyGoalIds };
}

function hasAnyLinkInput(inputs: any): boolean {
    return ['linkedRoutineGoalId', 'routineGoalId', 'routineGoalIds', 'linkedRoutineGoalIds', 'linkedLifeGoalId', 'lifeGoalId', 'lifeGoalIds', 'linkedLifeGoalIds', 'linkedMoneyGoalId', 'moneyGoalId', 'moneyGoalIds', 'linkedMoneyGoalIds']
        .some(k => inputs[k] !== undefined);
}

// 13. Add Habit (mirrors the app: dual-writes duration/time, goal links in routineGoalId + *GoalIds, colour inherited from first linked goal)
/**
 * Which day templates a habit belongs to (the habit list, calendar and Daily Gist all follow it).
 * `days`: weekday names ('Monday', 'mon') or 'all'; mapped through the routine's dayMapping.
 * `templateIds`: template ids or names, or 'all'. Unknown names are refused instead of silently ignored.
 */
function habitTemplateLinks(routine: any, inputs: any): { templateIds?: string[] } {
    const toList = (v: unknown) => (Array.isArray(v) ? v : String(v ?? '').split(/[,+]/)).map((x) => String(x).trim()).filter(Boolean);
    if (inputs.days === undefined && inputs.templateIds === undefined) return {};
    const templates: any[] = routine.templates || [];
    const ids = new Set<string>();
    for (const t of toList(inputs.templateIds)) {
        if (t.toLowerCase() === 'all') return { templateIds: ['all'] };
        const hit = templates.find((x) => x.id === t || String(x.name).toLowerCase() === t.toLowerCase());
        if (!hit) throw new Error(`Template '${t}' not found.`);
        ids.add(hit.id);
    }
    const mapping = routine.dayMapping || {};
    for (const d of toList(inputs.days)) {
        if (d.toLowerCase() === 'all') return { templateIds: ['all'] };
        const day = DAYS_OF_WEEK.find((x: string) => x.toLowerCase().startsWith(d.toLowerCase().slice(0, 3)));
        if (!day) throw new Error(`'${d}' is not a weekday.`);
        if (!mapping[day]) throw new Error(`${day} has no template in this routine; map one first.`);
        ids.add(mapping[day]);
    }
    return { templateIds: ids.size ? [...ids] : ['all'] };
}

handlers['add_habit'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("Habit name is required.");
    const active = requireActive();
    const existing = findExisting(habitsOf(active), inputs, h => normName(h.name), normName(name));
    if (existing) return deduped('habit', existing.name, existing);

    const durMinutes = inputs.duration ? parseDuration(inputs.duration) : (inputs.time ? parseDuration(inputs.time) : 15);
    const links = habitGoalLinks(inputs);
    const color = inputs.color
        || goalColor(active, 'routine', links.routineGoalIds[0])
        || goalColor(active, 'life', links.lifeGoalIds[0])
        || goalColor(active, 'money', links.moneyGoalIds[0])
        || null;

    const newHabit = {
        id: newId(inputs),
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(inputs.startDate || '')) ? inputs.startDate : getTodayDateStr(),
        name,
        desc: inputs.desc || '',
        duration: durMinutes,
        time: `${durMinutes}m`, // always with a unit (a bare '15' read as nothing in the app)
        ...habitTemplateLinks(active, inputs),
        type: inputs.type === 'weekly' ? 'weekly' : 'daily',
        color,
        routineGoalId: links.routineGoalIds[0] || null,
        routineGoalIds: links.routineGoalIds,
        lifeGoalIds: links.lifeGoalIds,
        moneyGoalIds: links.moneyGoalIds,
        isPublic: Boolean(inputs.isPublic),
        ...(parseTags(inputs.tags).length ? { tags: parseTags(inputs.tags) } : {})
    };

    const current = active.habits || [];
    let habits: Routine['habits'];
    if (Array.isArray(current)) {
        habits = [...current, newHabit];
    } else {
        const key = newHabit.type === 'weekly' ? 'weekly' : 'daily';
        habits = { ...current, [key]: [...(current[key] || []), newHabit] };
    }
    store.updateActiveRoutine({ habits });
    return { success: true, habit: newHabit, message: `Added habit '${name}' (${durMinutes} min) to routine '${active.name}'.` };
};

// 14. Edit Habit
handlers['edit_habit'] = async (inputs: any) => {
    const active = requireActive();
    const habit = findByNameOrId(habitsOf(active), inputs.habitId, inputs.name ?? inputs.habitName);
    if (!habit) throw new Error(`Habit '${inputs.habitId || inputs.name}' not found.`);
    const oldName = normName(habit.name);

    if (inputs.newName) habit.name = inputs.newName;
    if (inputs.desc !== undefined) habit.desc = inputs.desc;
    if (inputs.duration !== undefined || inputs.time !== undefined) {
        const dur = parseDuration(inputs.duration ?? inputs.time);
        habit.duration = dur;
        habit.time = `${dur}m`;
    }
    if (inputs.color) habit.color = inputs.color;
    if (inputs.type) habit.type = inputs.type;
    if (inputs.days !== undefined || inputs.templateIds !== undefined) Object.assign(habit, habitTemplateLinks(active, inputs));
    if (inputs.isPublic !== undefined) habit.isPublic = Boolean(inputs.isPublic);
    if (inputs.startDate !== undefined) {
        const d = String(inputs.startDate || '').trim();
        if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('startDate must be YYYY-MM-DD (or empty for the routine start).');
        if (d) habit.startDate = d; else delete habit.startDate;
    }
    if (inputs.carryOver !== undefined) {
        if (inputs.carryOver === false || inputs.carryOver === 'false') habit.carryOver = false;
        else delete habit.carryOver; // default (true) is stored as absent
    }
    if (inputs.tags !== undefined) {
        const tags = parseTags(inputs.tags);
        if (tags.length) habit.tags = tags; else delete habit.tags;
    }
    if (hasAnyLinkInput(inputs)) {
        const links = habitGoalLinks(inputs);
        habit.routineGoalIds = links.routineGoalIds;
        habit.routineGoalId = links.routineGoalIds[0] || null;
        habit.lifeGoalIds = links.lifeGoalIds;
        habit.moneyGoalIds = links.moneyGoalIds;
    }
    // Like the app's habit form: the habit's scheduled blocks follow its new name and colour (block lengths stay as planned).
    const templates = renameHabitBlocks(active.templates, habit, oldName);
    store.updateActiveRoutine({ habits: active.habits, templates });
    return { success: true, habit, message: `Updated habit '${habit.name}'.` };
};

// 15. Delete Habit
handlers['delete_habit'] = async (inputs: any) => {
    const active = requireActive();
    const habit = findByNameOrId(habitsOf(active), inputs.habitId, inputs.name ?? inputs.habitName);
    if (!habit) throw new Error(`Habit '${inputs.habitId || inputs.name}' not found.`);
    const current = active.habits || [];
    const habits = Array.isArray(current)
        ? current.filter(h => h !== habit)
        : { ...current, daily: (current.daily || []).filter(h => h !== habit), weekly: (current.weekly || []).filter(h => h !== habit) };
    store.updateActiveRoutine({ habits });
    return { success: true, message: `Deleted habit '${habit.name}'.` };
};

// 16. Toggle Habit Log (schema field is `name`; `habitName` kept as an alias)
handlers['toggle_habit_log'] = async (inputs: any) => {
    const active = requireActive();
    const dateStr = inputs.date || getTodayDateStr();
    const habit = findByNameOrId(habitsOf(active), inputs.habitId, inputs.name ?? inputs.habitName);
    if (!habit) throw new Error(`Habit '${inputs.habitId || inputs.name || inputs.habitName}' not found.`);

    const newStatus = inputs.completed !== undefined ? Boolean(inputs.completed) : !active.dailyLogs?.[dateStr]?.[habit.id];
    store.updateActiveRoutine(setHabitDone(active as any, dateStr, habit.id, newStatus) as any);
    return { success: true, habitName: habit.name, date: dateStr, completed: newStatus, message: `Habit '${habit.name}' marked ${newStatus ? 'completed' : 'incomplete'} on ${dateStr}.` };
};

// ---------------------------------------------------------------------------
// Templates & schedule
// ---------------------------------------------------------------------------

// 17. Create Template (idempotent by clientId or template name within the active routine)
handlers['create_template'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("Template name is required.");
    const active = requireActive();
    const templates = [...(active.templates || [])];
    const existing = findExisting(templates as any[], inputs, t => normName(t.name), normName(name));
    if (existing) return deduped('template', existing.name, existing);
    const newTmpl = { id: newId(inputs), name, blocks: [] };
    templates.push(newTmpl);
    store.updateActiveRoutine({ templates });
    return { success: true, template: newTmpl, message: `Created daily template '${name}'.` };
};

// 18. Edit Template. Tool schema: { templateId, name = NEW name }. Legacy: { templateId|name = lookup, newName }.
handlers['edit_template'] = async (inputs: any) => {
    const active = requireActive();
    const templates = [...(active.templates || [])];
    const newName = inputs.newName ?? (inputs.templateId ? inputs.name : undefined);
    const lookupName = inputs.newName ? inputs.name : undefined;
    const tmpl = findByNameOrId(templates as any[], inputs.templateId, lookupName);
    if (!tmpl) throw new Error(`Template '${inputs.templateId || lookupName}' not found.`);
    if (!newName || !String(newName).trim()) throw new Error("A new template name is required (name with templateId, or newName).");
    tmpl.name = String(newName).trim();
    store.updateActiveRoutine({ templates });
    return { success: true, template: tmpl, message: `Renamed template to '${tmpl.name}'.` };
};

// 19. Delete Template
handlers['delete_template'] = async (inputs: any) => {
    const active = requireActive();
    const templates = [...(active.templates || [])];
    if (templates.length <= 1) throw new Error("Cannot delete the only template in routine.");
    const target = findByNameOrId(templates as any[], inputs.templateId, inputs.name);
    if (!target) throw new Error(`Template '${inputs.templateId || inputs.name}' not found.`);
    const remaining = templates.filter(t => t !== target);
    const fallbackId = remaining[0]!.id;
    const dayMapping = normalizeDayMapping(active.dayMapping as any);
    for (const d of DAYS_OF_WEEK) {
        if (dayMapping[d] === target.id) dayMapping[d] = fallbackId;
    }
    const updates: Partial<Routine> = { templates: remaining, dayMapping };
    if (active.activeTemplateId === target.id) updates.activeTemplateId = fallbackId;
    store.updateActiveRoutine(updates);
    return { success: true, message: `Deleted template '${target.name}'.` };
};

// 20. Map Template To Day (day accepts 'Monday', 'mon' or 0-6 with 0=Sunday; always written as the full weekday name)
handlers['map_template_to_day'] = async (inputs: any) => {
    if (inputs.day === undefined || inputs.day === null || inputs.day === '') throw new Error("day is required.");
    const normDay = normalizeDayName(inputs.day);
    if (!normDay) throw new Error(`Invalid day '${inputs.day}'. Expected Monday - Sunday (or 0-6, 0=Sunday).`);
    const active = requireActive();
    const targetTmpl = findByNameOrId((active.templates || []) as any[], inputs.templateId, inputs.templateName);
    if (!targetTmpl) throw new Error(`Template '${inputs.templateId || inputs.templateName}' not found.`);
    const dayMapping = { ...normalizeDayMapping(active.dayMapping as any), [normDay]: targetTmpl.id };
    store.updateActiveRoutine({ dayMapping });
    return { success: true, day: normDay, templateName: targetTmpl.name, message: `Mapped ${normDay} to template '${targetTmpl.name}'.` };
};

/** Gives `day` its own template when it shares one with other days (same as the app), so edits touch only that day. */
function uncoupleDay(templates: any[], dayMapping: Record<string, string>, day: string, tmpl: any): any {
    const shared = DAYS_OF_WEEK.filter(d => dayMapping[d] === tmpl.id && d !== day);
    if (shared.length === 0) return tmpl;
    const cloned = { ...tmpl, id: crypto.randomUUID(), name: `${tmpl.name} (${day})`, blocks: (tmpl.blocks || []).map((b: any) => ({ ...b })) };
    templates.push(cloned);
    dayMapping[day] = cloned.id;
    return cloned;
}

function blockStart(b: any): number {
    return typeof b.startTime === 'number' ? b.startTime : parseTimeStringToMinutes(b.startTime);
}

function overlapNote(blocks: any[], start: number, dur: number, exceptId?: string): string {
    const end = start + dur;
    const hits = blocks.filter(b => b.id !== exceptId && Math.max(start, blockStart(b)) < Math.min(end, blockStart(b) + minutesOf(b.duration)));
    return hits.length ? ` (Note: Overlaps with ${hits.map(b => `'${b.name}' at ${formatMinutesToTime(blockStart(b))}`).join(', ')}.)` : '';
}

function inheritedBlockColor(active: Routine, name: string): string | undefined {
    const h = habitsOf(active).find((x: any) => normName(x.name) === normName(name));
    if (!h) return undefined;
    return h.color
        || goalColor(active, 'routine', h.routineGoalId || h.routineGoalIds?.[0])
        || goalColor(active, 'life', h.lifeGoalIds?.[0])
        || goalColor(active, 'money', h.moneyGoalIds?.[0]);
}

// 21. Schedule My Day Block (idempotent: same name + start time + duration already on the target template is returned)
handlers['schedule_myday_block'] = async (inputs: any) => {
    const name = pickName(inputs) || inputs.habitName;
    const startIn = inputs.startTime ?? inputs.time ?? inputs.start;
    if (!name || startIn === undefined || !inputs.duration) throw new Error("name, startTime, and duration are required.");
    const active = requireActive();
    // A block is always a scheduled habit: no free-floating blocks (his rule 2026-12-06).
    const habit = habitsOf(active).find((x: any) => normName(x.name) === normName(name));
    if (!habit) throw new Error(`No habit named '${name}'. Create the habit first (add_habit), then schedule it.`);
    const templates: any[] = [...(active.templates || [])];
    const dayMapping = normalizeDayMapping(active.dayMapping as any);
    const normalizedDay = inputs.day !== undefined ? normalizeDayName(inputs.day) : null;
    if (inputs.day !== undefined && !normalizedDay) throw new Error(`Invalid day '${inputs.day}'.`);

    let targetTemplate: any = null;
    if (inputs.templateId) {
        targetTemplate = templates.find(t => t.id === inputs.templateId);
        if (!targetTemplate) throw new Error(`Template '${inputs.templateId}' not found.`);
    } else if (normalizedDay) {
        const tId = dayMapping[normalizedDay];
        targetTemplate = tId ? templates.find(t => t.id === tId) : null;
        if (!targetTemplate) {
            targetTemplate = { id: crypto.randomUUID(), name: `${normalizedDay} Schedule`, blocks: [] };
            templates.push(targetTemplate);
            dayMapping[normalizedDay] = targetTemplate.id;
        }
    } else {
        targetTemplate = templates.find(t => t.id === active.activeTemplateId) || templates[0];
        if (!targetTemplate) {
            targetTemplate = { id: crypto.randomUUID(), name: 'Default Template', blocks: [] };
            templates.push(targetTemplate);
        }
    }

    const startMinutes = parseTimeStringToMinutes(startIn);
    const durationMinutes = parseDuration(inputs.duration);
    const already = (targetTemplate.blocks || []).find((b: any) => normName(b.name) === normName(name) && blockStart(b) === startMinutes && minutesOf(b.duration) === durationMinutes);
    if (already && inputs.allowDuplicate !== true) return deduped('block', already.name, already);

    if (normalizedDay && !inputs.templateId) targetTemplate = uncoupleDay(templates, dayMapping, normalizedDay, targetTemplate);
    const newBlock = {
        id: newId(inputs),
        name: habit.name,
        startTime: startMinutes,
        duration: durationMinutes,
        color: inputs.color || inheritedBlockColor(active, name) || '#3498db',
        // linked like the app's drag-to-schedule, so the habit list counts this block as the habit's
        routineGoalId: habit.id
    };
    const note = overlapNote(targetTemplate.blocks || [], startMinutes, durationMinutes);
    const updatedTarget = { ...targetTemplate, blocks: [...(targetTemplate.blocks || []), newBlock] };
    store.updateActiveRoutine({ templates: templates.map(t => t.id === updatedTarget.id ? updatedTarget : t), dayMapping });

    return {
        success: true,
        block: newBlock,
        time: `${formatMinutesToTime(startMinutes)} - ${formatMinutesToTime(startMinutes + durationMinutes)}`,
        message: `Scheduled block '${name}' on ${normalizedDay || updatedTarget.name} at ${formatMinutesToTime(startMinutes)} (${durationMinutes} min).${note}`
    };
};

// 22. Move Block (tool schema: habitName, toTime, toDay, fromDay, fromTime, fromTemplateId, toTemplateId, duration;
//     legacy MCP names blockName/blockId/newStartTime/newDuration accepted). Ported from the app's handleMoveBlock.
handlers['move_block'] = async (inputs: any) => {
    const query = inputs.habitName || inputs.name || inputs.blockName || inputs.blockId;
    if (!query) throw new Error("habitName is required.");
    const toTimeIn = inputs.toTime ?? inputs.toStartTime ?? inputs.targetTime ?? inputs.newStartTime;
    const durationIn = inputs.duration ?? inputs.newDuration;
    const fromStart = inputs.fromTime !== undefined ? parseTimeStringToMinutes(inputs.fromTime) : undefined;
    const fromDay = inputs.fromDay !== undefined ? normalizeDayName(inputs.fromDay) : null;
    const toDay = inputs.toDay !== undefined ? normalizeDayName(inputs.toDay) : fromDay;

    const active = requireActive();
    let templates: any[] = [...(active.templates || [])];
    const dayMapping = normalizeDayMapping(active.dayMapping as any);
    const q = normName(query);
    const timeOk = (b: any) => fromStart === undefined || Math.abs(blockStart(b) - fromStart) <= 15;
    const exactM = (b: any) => (b.id === query || normName(b.name) === q) && timeOk(b);
    const looseM = (b: any) => (b.id === query || normName(b.name).includes(q)) && timeOk(b);
    const has = (t: any, m: (b: any) => boolean) => (t?.blocks || []).some(m);

    let source: any = null;
    if (inputs.fromTemplateId) source = templates.find(t => t.id === inputs.fromTemplateId);
    else if (fromDay && dayMapping[fromDay]) source = templates.find(t => t.id === dayMapping[fromDay]);
    if (!has(source, looseM)) source = templates.find(t => has(t, exactM)) || templates.find(t => has(t, looseM)) || null;
    if (source && fromDay && !inputs.fromTemplateId) source = uncoupleDay(templates, dayMapping, fromDay, source);

    let extracted: any = null;
    if (source) {
        let idx = (source.blocks || []).findIndex(exactM);
        if (idx === -1) idx = (source.blocks || []).findIndex(looseM);
        if (idx !== -1) {
            extracted = source.blocks[idx];
            source = { ...source, blocks: source.blocks.filter((_: any, i: number) => i !== idx) };
            templates = templates.map(t => t.id === source.id ? source : t);
        }
    }
    const habit = habitsOf(active).find((h: any) => h.id === query || normName(h.name) === q) || habitsOf(active).find((h: any) => normName(h.name).includes(q));
    if (!extracted && !habit) throw new Error(`Block or habit '${query}' not found.`);
    if (toTimeIn === undefined && !extracted) throw new Error("toTime is required when the block is not already scheduled.");

    const start = toTimeIn !== undefined ? parseTimeStringToMinutes(toTimeIn) : blockStart(extracted);
    const duration = durationIn !== undefined ? parseDuration(durationIn) : (extracted ? minutesOf(extracted.duration) : (habit ? habitMinutes(habit) : 30));

    let target: any = null;
    if (inputs.toTemplateId) {
        target = templates.find(t => t.id === inputs.toTemplateId);
        if (!target) throw new Error(`Template '${inputs.toTemplateId}' not found.`);
    } else if (inputs.toDay !== undefined && toDay) {
        const tId = dayMapping[toDay];
        target = tId ? templates.find(t => t.id === tId) : null;
        if (target) target = uncoupleDay(templates, dayMapping, toDay, target);
        else {
            target = { id: crypto.randomUUID(), name: `${toDay} Schedule`, blocks: [] };
            templates.push(target);
            dayMapping[toDay] = target.id;
        }
    } else {
        target = source || templates.find(t => t.id === active.activeTemplateId) || templates[0];
        if (!target) {
            target = { id: crypto.randomUUID(), name: 'Default Template', blocks: [] };
            templates.push(target);
        }
    }
    target = templates.find(t => t.id === target.id) || target;

    const goalId = extracted?.routineGoalId || habit?.routineGoalId || habit?.routineGoalIds?.[0];
    const moved = {
        ...(extracted || {}),
        id: extracted?.id || crypto.randomUUID(),
        name: extracted?.name || habit?.name || query,
        startTime: start,
        duration,
        color: extracted?.color || inheritedBlockColor(active, habit?.name || '') || '#3498db',
        ...(goalId ? { routineGoalId: goalId } : {})
    };
    const note = overlapNote(target.blocks || [], start, duration, moved.id);
    const updatedTarget = { ...target, blocks: [...(target.blocks || []), moved] };
    templates = templates.map(t => t.id === updatedTarget.id ? updatedTarget : t);
    store.updateActiveRoutine({ templates, dayMapping });

    return {
        success: true,
        block: moved,
        fromDay: fromDay || source?.name || 'Unassigned',
        toDay: (inputs.toDay !== undefined && toDay) || updatedTarget.name,
        message: `Moved block '${moved.name}' to ${formatMinutesToTime(start)} (${duration} min) on ${(inputs.toDay !== undefined && toDay) || updatedTarget.name}.${note}`
    };
};

// 23. Delete My Day Block (ported from the app: matches by id or name, uncouples a shared template when `day` is given)
handlers['delete_myday_block'] = async (inputs: any) => {
    const query = inputs.blockName || inputs.name || inputs.habitName || inputs.blockId;
    if (!query) throw new Error("blockName is required.");
    const active = requireActive();
    let templates: any[] = [...(active.templates || [])];
    const dayMapping = normalizeDayMapping(active.dayMapping as any);
    const normDay = inputs.day !== undefined ? normalizeDayName(inputs.day) : null;
    const q = normName(query);
    const exact = (b: any) => b.id === query || normName(b.name) === q;
    const loose = (b: any) => exact(b) || normName(b.name).includes(q);

    let target: any = null;
    if (inputs.templateId) target = templates.find(t => t.id === inputs.templateId);
    else if (normDay && dayMapping[normDay]) target = templates.find(t => t.id === dayMapping[normDay]);
    if (!target) target = templates.find(t => (t.blocks || []).some(exact)) || templates.find(t => (t.blocks || []).some(loose));
    if (!target) throw new Error(`Block '${query}' not found in any template.`);
    if (normDay && !inputs.templateId) target = uncoupleDay(templates, dayMapping, normDay, target);

    let idx = (target.blocks || []).findIndex(exact);
    if (idx === -1) idx = (target.blocks || []).findIndex(loose);
    if (idx === -1) throw new Error(`Block '${query}' not found in template '${target.name}'.`);
    const removed = target.blocks[idx];
    const updated = { ...target, blocks: target.blocks.filter((_: any, i: number) => i !== idx) };
    templates = templates.map(t => t.id === updated.id ? updated : t);
    store.updateActiveRoutine({ templates, dayMapping });
    return { success: true, message: `Deleted block '${removed.name}' from ${normDay || updated.name}.` };
};

// ---------------------------------------------------------------------------
// 24. Quick Tasks (app shape: { id, name, completed, isPublic, createdAt ISO }, newest first)
// ---------------------------------------------------------------------------
handlers['read_quick_tasks'] = async () => {
    const tasks = store.getQuickTasks();
    const pending = tasks.filter((t: any) => !t.completed);
    const completed = tasks.filter((t: any) => t.completed);
    return { totalTasks: tasks.length, pendingCount: pending.length, completedCount: completed.length, pending, completed };
};

handlers['add_quick_task'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("Task name is required.");
    const tasks = store.getQuickTasks();
    const existing = findExisting(tasks as any[], inputs, t => normName(t.name ?? t.text), normName(name), t => !t.completed);
    if (existing) return deduped('task', existing.name ?? existing.text, existing);
    const newTask = { id: newId(inputs), name, completed: false, isPublic: Boolean(inputs.isPublic), createdAt: new Date().toISOString() };
    store.setQuickTasks([newTask, ...tasks]);
    return { success: true, task: newTask, message: `Added quick task '${name}'.` };
};

handlers['toggle_quick_task'] = async (inputs: any) => {
    const tasks = store.getQuickTasks();
    const task = findByNameOrId(tasks as any[], inputs.taskId, inputs.name ?? inputs.text);
    if (!task) throw new Error(`Task '${inputs.taskId || inputs.name}' not found.`);
    task.completed = inputs.completed !== undefined ? Boolean(inputs.completed) : !task.completed;
    if (task.completed) task.completedAt = task.completedAt || new Date().toISOString(); else delete task.completedAt;
    store.setQuickTasks(tasks);
    return { success: true, task, message: `Task '${task.name}' marked ${task.completed ? 'completed' : 'incomplete'}.` };
};

handlers['delete_quick_task'] = async (inputs: any) => {
    const tasks = store.getQuickTasks();
    const task = findByNameOrId(tasks as any[], inputs.taskId, inputs.name ?? inputs.text);
    if (!task) throw new Error(`Task '${inputs.taskId || inputs.name}' not found.`);
    store.setQuickTasks(tasks.filter(t => t !== task));
    return { success: true, message: `Deleted task '${task.name}'.` };
};

handlers['clear_completed_tasks'] = async () => {
    const tasks = store.getQuickTasks();
    const pending = tasks.filter((t: any) => !t.completed);
    const clearedCount = tasks.length - pending.length;
    if (clearedCount > 0) store.setQuickTasks(pending);
    return { success: true, clearedCount, message: `Cleared ${clearedCount} completed tasks.` };
};

// ---------------------------------------------------------------------------
// 25. Counters (app fields: targetCount, todayEvents, rollover by lastActiveDate)
// ---------------------------------------------------------------------------
handlers['read_counters'] = async () => {
    const today = getTodayDateStr();
    const counters = store.getCounters().map(c => rolloverCounterIfNeeded(c, today)); // display only; not written
    return {
        totalCounters: counters.length,
        counters: counters.map((c: any) => {
            const target = getTargetForDate(c, today);
            const out: any = { id: c.id, name: c.name, cadence: c.cadence || 'daily', targetCount: target, unit: c.unit, todayCount: c.todayCount || 0, backlog: c.backlog || 0, step: c.step || 1, isMet: (c.todayCount || 0) >= target };
            if (c.steps?.length) { const pr = counterStepProgress(c, c.todayCount || 0); out.stepOrder = c.stepOrder === 'any' ? 'any' : 'in order'; out.steps = parseCounterSteps(c.steps).map((s, i) => ({ ...s, done: pr?.perStep[i] ?? 0 })); out.nextStep = nextCounterStep(c, c.todayCount || 0); }
            if (c.notes) out.notes = c.notes;
            return out;
        })
    };
};

function locateCounter(inputs: any): CounterItem {
    const c = findByNameOrId(store.getCounters() as any[], inputs.counterId, inputs.name);
    if (!c) throw new Error(`Counter '${inputs.counterId || inputs.name}' not found.`);
    return c as CounterItem;
}

handlers['update_counter'] = async (inputs: any) => {
    if (inputs.delta === undefined) throw new Error("delta is required.");
    const delta = Number(inputs.delta);
    if (!Number.isFinite(delta)) throw new Error("delta must be a number.");
    const target = locateCounter(inputs);
    let itemIndex: number | undefined;
    if (inputs.item !== undefined && inputs.item !== '') {
        if (!target.steps?.length) throw new Error(`Counter '${target.name}' has no items.`);
        itemIndex = findStepIndex(target.steps, inputs.item);
        if (itemIndex === -1) throw new Error(`Item '${inputs.item}' not found in '${target.name}'. Items: ${parseCounterSteps(target.steps).map(s => s.name).join(', ')}.`);
        if (target.stepOrder !== 'any') throw new Error(`'${target.name}' counts its items in order; leave out item.`);
    }
    const counters = store.getCounters();
    const updated = recordCounterDelta(counters, target.id, delta, inputs.why ?? inputs.note, itemIndex);
    store.setCounters(counters);
    const next = nextCounterStep(updated, updated.todayCount || 0);
    const stepNote = updated.steps?.length ? (next ? ` Now: ${next}.` : ' All items done.') : '';
    return { success: true, counter: updated, nextStep: updated.steps?.length ? next : undefined, message: `Updated counter '${updated.name}' by ${delta > 0 ? `+${delta}` : delta}: today ${updated.todayCount}/${getTargetForDate(updated, getTodayDateStr())} ${updated.unit || ''}`.trim() + '.' + stepNote };
};

handlers['reset_counter'] = async (inputs: any) => {
    const target = locateCounter(inputs);
    const counters = store.getCounters();
    const idx = counters.findIndex(c => c.id === target.id);
    if (inputs.clearBacklog) {
        counters[idx] = { ...rolloverCounterIfNeeded(counters[idx]!, getTodayDateStr()), backlog: 0 };
        store.setCounters(counters);
        return { success: true, counter: counters[idx], message: `Cleared the carried-over amount for counter '${target.name}'.` };
    }
    const rolled = rolloverCounterIfNeeded(counters[idx]!, getTodayDateStr());
    counters[idx] = clearStepsIfReset({ ...rolled, todayCount: 0, todayEvents: [{ ...counterEvent(-(rolled.todayCount || 0), 'Manual reset'), id: `ev-reset-${Date.now()}` }, ...(rolled.todayEvents || [])] });
    store.setCounters(counters);
    return { success: true, counter: counters[idx], message: `Reset counter '${rolled.name}' to 0.` };
};

handlers['add_counter'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("name is required.");
    const counters = store.getCounters();
    const existing = findExisting(counters as any[], inputs, c => normName(c.name), normName(name));
    if (existing) return deduped('counter', existing.name, existing);
    const today = getTodayDateStr();
    const steps = parseCounterSteps(inputs.steps);
    const newCounter: CounterItem = {
        id: newId(inputs, () => `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        name,
        cadence: ['daily', 'weekly', 'total'].includes(inputs.cadence) ? inputs.cadence : 'daily',
        targetCount: counterStepsTotal(steps) || Number(inputs.targetCount ?? inputs.target) || 100,
        unit: inputs.unit || 'reps',
        step: Number(inputs.step) || 1,
        ...(steps.length ? { steps, ...(isAnyOrderInput(inputs.stepOrder) ? { stepOrder: 'any' as const } : {}) } : {}),
        quickSteps: [1, 5, 10, 25],
        color: inputs.color || '#00F5D4',
        notes: inputs.notes || '',
        createdAt: Date.now(),
        todayCount: 0,
        backlog: 0,
        lastActiveDate: today,
        pastDaysCount: 0,
        pastTotalDid: 0,
        todayEvents: []
    };
    counters.push(newCounter);
    store.setCounters(counters);
    return { success: true, counter: newCounter, message: `Added counter '${name}' with target ${newCounter.targetCount}.` };
};

// Change a counter's target from today on, keeping past days' targets (same as the app's
// updateCounterTarget 'from_today': targetCount stays the base, a dated history entry wins from today).
function setTargetFromToday(c: CounterItem, newTarget: number): void {
    if (c.cadence === 'total') { c.targetCount = newTarget; c.targetHistory = []; c.backlog = 0; return; }
    const today = getTodayDateStr();
    c.targetHistory = [...(c.targetHistory || []).filter(h => h.effectiveDate !== today), { effectiveDate: today, targetCount: newTarget }]
        .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
}

function isAnyOrderInput(v: unknown): boolean {
    return /^any/i.test(String(v ?? '').trim());
}

handlers['edit_counter'] = async (inputs: any) => {
    const target = locateCounter(inputs);
    const counters = store.getCounters();
    const idx = counters.findIndex(c => c.id === target.id);
    const c: CounterItem = { ...counters[idx]! };
    const changed: string[] = [];
    const newName = typeof inputs.newName === 'string' ? inputs.newName.trim() : '';
    if (newName && newName !== c.name) { c.name = newName; changed.push('name'); }
    if (['daily', 'weekly', 'total'].includes(inputs.cadence) && inputs.cadence !== c.cadence) { c.cadence = inputs.cadence; changed.push('cadence'); }
    if (typeof inputs.unit === 'string' && inputs.unit.trim()) { c.unit = inputs.unit.trim(); changed.push('unit'); }
    if (typeof inputs.color === 'string' && inputs.color.trim()) { c.color = inputs.color.trim(); changed.push('color'); }
    if (typeof inputs.notes === 'string') { c.notes = inputs.notes.trim() || undefined; changed.push('notes'); }
    if (typeof inputs.isNegative === 'boolean') { c.isNegative = inputs.isNegative; changed.push('isNegative'); }
    const orderGiven = inputs.stepOrder !== undefined && inputs.stepOrder !== '';
    if (inputs.steps !== undefined || orderGiven) {
        const rolled = rolloverCounterIfNeeded(c, getTodayDateStr());
        const nextOrder = orderGiven ? (isAnyOrderInput(inputs.stepOrder) ? 'any' : undefined) : c.stepOrder;
        const rebased = rebaseSteps(rolled, inputs.steps !== undefined ? inputs.steps : rolled.steps, nextOrder);
        Object.assign(c, rolled);
        if (rebased.steps.length) {
            c.steps = rebased.steps; c.todayCount = rebased.todayCount;
            if (nextOrder === 'any') c.stepOrder = 'any'; else delete c.stepOrder;
            if (getTargetForDate(c, getTodayDateStr()) !== counterStepsTotal(c.steps)) setTargetFromToday(c, counterStepsTotal(c.steps));
        } else { delete c.steps; delete c.stepOrder; }
        changed.push(inputs.steps !== undefined ? 'steps' : 'stepOrder');
    }
    if (inputs.step !== undefined && Number(inputs.step) > 0) { c.step = Number(inputs.step); changed.push('step'); }
    if (!c.steps?.length) {
        if (inputs.targetCount !== undefined && Number(inputs.targetCount) > 0) { setTargetFromToday(c, Number(inputs.targetCount)); changed.push('targetCount'); }
    }
    if (changed.length === 0) return { success: true, counter: c, message: `Nothing to change on counter '${c.name}'.` };
    counters[idx] = c;
    store.setCounters(counters);
    return { success: true, counter: c, changed, message: `Edited counter '${c.name}' (${changed.join(', ')}).` };
};

// MCP-only: club several counters under one umbrella counter (e.g. Pullups, Pushups, ... -> Workout).
handlers['merge_counters'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("name (the umbrella counter's name) is required.");
    const refs: string[] = Array.isArray(inputs.counters) ? inputs.counters.map(String) : [];
    if (refs.length < 2) throw new Error('counters must list at least 2 counter ids or names.');
    const today = getTodayDateStr();
    const all = store.getCounters();
    const sources = refs.map(r => {
        const hit = all.find(c => c.id === r) || all.find(c => normName(c.name) === normName(r));
        if (!hit) throw new Error(`Counter '${r}' not found.`);
        return rolloverCounterIfNeeded(hit, today);
    });
    if (new Set(sources.map(s => s.id)).size !== sources.length) throw new Error('A counter is listed twice.');
    if (sources.some(s => s.steps?.length)) throw new Error('Counters that already have items cannot be merged; edit them instead.');
    const cadences = new Set(sources.map(s => s.cadence || 'daily'));
    if (cadences.size > 1) throw new Error(`All counters must share one cadence (got ${[...cadences].join(', ')}).`);
    const existing = all.find(c => normName(c.name) === normName(name) && !sources.some(s => s.id === c.id));
    if (existing) throw new Error(`A counter named '${existing.name}' already exists.`);
    const anyOrder = !/^in/i.test(String(inputs.stepOrder ?? 'any'));
    const steps = sources.map(s => {
        const item: any = { name: s.name, target: Math.max(1, Math.round(getTargetForDate(s, today))) };
        if ((s.step || 1) !== 1) item.step = s.step;
        if (anyOrder && s.todayCount) item.done = s.todayCount;
        return item;
    });
    const keepBacklog = inputs.keepBacklog === true;
    const notes = [inputs.notes, ...sources.filter(s => s.notes).map(s => `${s.name}: ${s.notes}`)].filter(Boolean).join(' · ');
    const umbrella: CounterItem = {
        id: newId(inputs, () => `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        name,
        cadence: sources[0]!.cadence || 'daily',
        targetCount: steps.reduce((a: number, s: any) => a + s.target, 0),
        unit: inputs.unit || (new Set(sources.map(s => s.unit || 'reps')).size === 1 ? sources[0]!.unit || 'reps' : 'reps'),
        step: 1,
        quickSteps: [1, 5, 10, 25],
        color: inputs.color || sources[0]!.color || '#00F5D4',
        ...(notes ? { notes } : {}),
        steps,
        ...(anyOrder ? { stepOrder: 'any' as const } : {}),
        startDate: sources.map(s => s.startDate || today).sort()[0],
        createdAt: Date.now(),
        todayCount: sources.reduce((a, s) => a + (s.todayCount || 0), 0),
        backlog: keepBacklog ? sources.reduce((a, s) => a + (s.backlog || 0), 0) : 0,
        lastActiveDate: today,
        pastDaysCount: keepBacklog ? Math.max(...sources.map(s => s.pastDaysCount || 0)) : 0,
        pastTotalDid: keepBacklog ? sources.reduce((a, s) => a + (s.pastTotalDid || 0), 0) : 0,
        todayEvents: [counterEvent(0, `Merged from ${sources.map(s => s.name).join(', ')}${keepBacklog ? '' : ' (backlogs reset)'}`)]
    };
    const firstIdx = all.findIndex(c => c.id === sources[0]!.id);
    const ids = new Set(sources.map(s => s.id));
    const kept = all.filter(c => !ids.has(c.id));
    const insertAt = all.slice(0, firstIdx).filter(c => !ids.has(c.id)).length;
    kept.splice(insertAt, 0, umbrella);
    store.setCounters(kept);
    return { success: true, counter: umbrella, removed: sources.map(s => s.name), message: `Merged ${sources.length} counters into '${name}' (${anyOrder ? 'any order' : 'in order'}, target ${umbrella.targetCount}${keepBacklog ? `, backlog ${umbrella.backlog}` : ', backlogs reset'}).` };
};

handlers['delete_counter'] = async (inputs: any) => {
    const target = locateCounter(inputs);
    store.setCounters(store.getCounters().filter(c => c.id !== target.id));
    return { success: true, message: `Deleted counter '${target.name}'.` };
};

// ---------------------------------------------------------------------------
// 26. Milestones (app format: one markdown string per date, blocks separated by a blank line)
// ---------------------------------------------------------------------------
handlers['read_milestones'] = async (inputs: any = {}) => {
    const milestones = store.getMilestones();
    if (inputs.date) return { date: inputs.date, milestone: milestones[inputs.date] || null };
    const q = normName(inputs.filter);
    const entries = q ? Object.fromEntries(Object.entries(milestones).filter(([, v]) => normName(v).includes(q))) : milestones;
    return { totalMilestones: Object.keys(entries).length, milestones: entries };
};

handlers['set_milestone'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!inputs.date || !name) throw new Error("date and name are required.");
    let block = inputs.tag ? `**@${inputs.tag}** - **${name}**` : `**${name}**`;
    if (inputs.desc) block += `\n${inputs.desc}`;
    const milestones = { ...store.getMilestones() };
    const existing = milestones[inputs.date];
    if (existing && existing.split('\n\n').some(b => normName(b) === normName(block))) {
        return { success: true, deduped: true, date: inputs.date, milestone: existing, message: `Milestone '${name}' already exists on ${inputs.date}; nothing added (idempotent).` };
    }
    milestones[inputs.date] = existing ? `${existing}\n\n${block}` : block;
    store.setMilestones(milestones);
    return { success: true, date: inputs.date, milestone: milestones[inputs.date], message: `Milestone added for ${inputs.date}: '${name}'.` };
};

handlers['delete_milestone'] = async (inputs: any) => {
    if (!inputs.date) throw new Error("date is required.");
    const routines = inputs.routineId ? store.getRoutines() : null;
    const routine: any = routines ? routines.find((r: any) => r.id === inputs.routineId) : null;
    if (inputs.routineId && !routine) throw new Error(`Routine '${inputs.routineId}' not found.`);
    const milestones = { ...(routine ? (routine.milestones || {}) : store.getMilestones()) };
    const existing = milestones[inputs.date];
    if (!existing) throw new Error(`No milestones found on ${inputs.date}.`);
    const q = normName(inputs.name ?? inputs.text);
    if (q) {
        const blocks = existing.split('\n\n');
        const remaining = blocks.filter(b => !normName(b).includes(q));
        if (remaining.length === blocks.length) throw new Error(`Milestone '${inputs.name}' not found on ${inputs.date}.`);
        if (remaining.length > 0) milestones[inputs.date] = remaining.join('\n\n');
        else delete milestones[inputs.date];
    } else {
        delete milestones[inputs.date];
    }
    if (routine) {
        store.setRoutines(routines!.map((r: any) => r.id === routine.id ? { ...r, milestones } : r));
    } else {
        store.setMilestones(milestones);
    }
    return { success: true, date: inputs.date, routineId: routine?.id, message: `Milestone(s) deleted for ${inputs.date}${routine ? ` in routine '${routine.name}'` : ''}.` };
};

// ---------------------------------------------------------------------------
// 27. Timelogs (app: startTime + endTime strings, duration derived)
// ---------------------------------------------------------------------------
handlers['read_timelogs'] = async (inputs: any = {}) => {
    const active = requireActive();
    const dateStr = inputs.date || getTodayDateStr();
    const logs = active.timeLogs?.[dateStr] || [];
    const totalMinutes = logs.reduce((sum: number, l: any) => sum + (Number(l.duration) || 0), 0);
    return { date: dateStr, totalEntries: logs.length, totalMinutes, timeLogs: logs };
};

handlers['add_timelog'] = async (inputs: any) => {
    if (!inputs.startTime || (!inputs.endTime && !inputs.duration)) throw new Error("startTime and endTime (or duration) are required.");
    const active = requireActive();
    const dateStr = inputs.date || getTodayDateStr();
    const startMin = parseTimeStringToMinutes(inputs.startTime);
    let endTime = inputs.endTime;
    let durMin: number;
    if (endTime) {
        const endMin = parseTimeStringToMinutes(endTime);
        durMin = endMin >= startMin ? endMin - startMin : (1440 - startMin + endMin);
    } else {
        durMin = parseDuration(inputs.duration);
        endTime = formatMinutesToTime((startMin + durMin) % 1440);
    }

    let tagName: string | undefined = inputs.tagName || undefined;
    let tagType: string | undefined;
    let color: string | undefined = inputs.color || undefined;
    if (inputs.tagGoalId) {
        const all = [
            ...store.getLifeGoals().map((g: any) => ({ ...g, category: 'Life' })),
            ...(active.routineGoals || []).map((g: any) => ({ ...g, category: 'Routine' })),
            ...store.getMoneyGoals().map((g: any) => ({ ...g, category: 'Money' }))
        ];
        const q = normName(inputs.tagGoalId);
        const g = all.find(x => String(x.id) === String(inputs.tagGoalId)) || all.find(x => normName(x.name).includes(q));
        if (g) { tagName = g.name; tagType = g.category; color = color || g.color; }
    }

    const timeLogs = { ...(active.timeLogs || {}) };
    const dayLogs = [...(timeLogs[dateStr] || [])];
    const existing = findExisting(dayLogs, inputs, l => `${parseTimeStringToMinutes(l.startTime)}|${parseTimeStringToMinutes(l.endTime)}|${normName(l.tagGoalId)}|${normName(l.desc)}`, `${startMin}|${parseTimeStringToMinutes(endTime)}|${normName(inputs.tagGoalId)}|${normName(inputs.desc)}`);
    if (existing) return deduped('log', `${existing.startTime}-${existing.endTime}`, existing);

    const newLog = {
        id: newId(inputs, () => `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        startTime: inputs.startTime,
        endTime,
        duration: durMin,
        desc: inputs.desc || '',
        tagGoalId: inputs.tagGoalId || '',
        ...(tagName ? { tagName } : {}),
        ...(tagType ? { tagType } : {}),
        ...(color ? { color } : {})
    };
    dayLogs.push(newLog);
    timeLogs[dateStr] = dayLogs;
    store.updateActiveRoutine({ timeLogs });
    return { success: true, log: newLog, message: `Logged time for ${dateStr}: ${newLog.startTime} - ${newLog.endTime} (${durMin} min).` };
};

handlers['delete_timelog'] = async (inputs: any) => {
    const active = requireActive();
    const dateStr = inputs.date || getTodayDateStr();
    const logId = inputs.logId ?? inputs.id;
    const timeLogs = { ...(active.timeLogs || {}) };
    const dayLogs = [...(timeLogs[dateStr] || [])];
    const idx = dayLogs.findIndex((l: any) => (logId && l.id === logId) || (inputs.startTime && l.startTime === inputs.startTime));
    if (idx === -1) throw new Error(`Timelog not found for ${dateStr}.`);
    dayLogs.splice(idx, 1);
    timeLogs[dateStr] = dayLogs;
    store.updateActiveRoutine({ timeLogs });
    return { success: true, message: `Timelog deleted for ${dateStr}.` };
};

// ---------------------------------------------------------------------------
// 28. Habit Bundles (app shape: bundle.items[].habitId)
// ---------------------------------------------------------------------------
handlers['read_habit_bundles'] = async () => {
    const active = requireActive();
    const bundles = active.habitBundles || [];
    return { totalBundles: bundles.length, habitBundles: bundles };
};

handlers['toggle_habit_bundle'] = async (inputs: any) => {
    const active = requireActive();
    const dateStr = inputs.date || getTodayDateStr();
    const bundles: any[] = Array.isArray(active.habitBundles) ? active.habitBundles : [];
    const bundle = findByNameOrId(bundles, inputs.bundleId, inputs.name);
    if (!bundle) throw new Error(`Habit bundle '${inputs.bundleId || inputs.name}' not found.`);
    // App bundles hold items[].habitId; a legacy habitIds[] is read too.
    const habitIds = idList((bundle.items || []).map((i: any) => i?.habitId), bundle.habitIds);
    if (habitIds.length === 0) throw new Error(`Habit bundle '${bundle.name}' has no habits.`);

    const isCurrentlyDone = habitIds.every(id => Boolean(active.dailyLogs?.[dateStr]?.[id]));
    const targetDone = inputs.completed !== undefined ? Boolean(inputs.completed) : !isCurrentlyDone;
    store.updateActiveRoutine(setHabitsDone(active as any, dateStr, habitIds, targetDone) as any);

    return {
        success: true,
        bundleName: bundle.name,
        habitsUpdated: habitIds.length,
        completed: targetDone,
        date: dateStr,
        message: `Habit bundle '${bundle.name}' marked ${targetDone ? 'completed' : 'incomplete'} for ${dateStr} (${habitIds.length} habits).`
    };
};

// ---------------------------------------------------------------------------
// 29. Memos (routine memos in memos.byRoutine[routineId], life memos in memos.lifePlans; app fields id, name, content, folderId, createdAt, isLife)
// ---------------------------------------------------------------------------
function memoScopes(inputs: any): Array<{ isLife: boolean; list: any[]; commit: () => void }> {
    const state = store.getState();
    const rId = inputs.routineId || state.activeRoutineId;
    const routineMemos = { isLife: false, list: store.getMemos(rId), commit: () => store.setMemos(rId, routineMemos.list) };
    const lifeMemos = { isLife: true, list: state.plans.lifePlans, commit: () => { store.getState().plans.lifePlans = lifeMemos.list; store.save(); } };
    if (inputs.isLife === true) return [lifeMemos];
    if (inputs.isLife === false) return [routineMemos];
    return [routineMemos, lifeMemos];
}

handlers['read_memos'] = async (inputs: any = {}) => {
    const memos = memoScopes(inputs).flatMap(s => s.list.map((n: any) => ({ id: n.id, name: n.name || n.title || 'Untitled Memo', content: n.content || '', folderId: n.folderId ?? null, isLife: s.isLife })));
    return { totalMemos: memos.length, memos };
};

handlers['create_memo'] = async (inputs: any) => {
    const name = pickName(inputs);
    if (!name) throw new Error("Memo name is required.");
    const isLife = Boolean(inputs.isLife);
    const scope = memoScopes({ ...inputs, isLife })[0]!;
    const existing = findExisting(scope.list, inputs, p => normName(p.name ?? p.title), normName(name));
    if (existing) return deduped('memo', existing.name ?? existing.title, existing);
    const newMemo = { id: newId(inputs), name, content: inputs.content || '', folderId: inputs.folderId || null, createdAt: new Date().toISOString(), isLife };
    scope.list.push(newMemo);
    scope.commit();
    return { success: true, memo: newMemo, message: `Created memo '${name}' in ${isLife ? 'Life Memos' : 'Routine Memos'}.` };
};

function locateMemo(inputs: any) {
    for (const s of memoScopes(inputs)) {
        const memo = findByNameOrId(s.list, inputs.memoId, inputs.name);
        if (memo) return { scope: s, memo };
    }
    throw new Error(`Memo '${inputs.memoId || inputs.name}' not found.`);
}

handlers['edit_memo'] = async (inputs: any) => {
    const { scope, memo } = locateMemo(inputs);
    if (inputs.newName) memo.name = String(inputs.newName).trim();
    if (inputs.content !== undefined) memo.content = inputs.content;
    memo.updatedAt = new Date().toISOString();
    scope.commit();
    return { success: true, memo, message: `Updated memo '${memo.name}' in ${scope.isLife ? 'Life Memos' : 'Routine Memos'}.` };
};

handlers['delete_memo'] = async (inputs: any) => {
    const { scope, memo } = locateMemo(inputs);
    scope.list.splice(scope.list.indexOf(memo), 1);
    scope.commit();
    return { success: true, message: `Deleted memo '${memo.name}' from ${scope.isLife ? 'Life Memos' : 'Routine Memos'}.` };
};

// ---------------------------------------------------------------------------
// 30. Quotes (app shape: { id, text })
// ---------------------------------------------------------------------------
handlers['read_quotes'] = async () => {
    const quotes = store.getQuotes();
    return { totalQuotes: quotes.length, quotes: quotes.map((q: any) => ({ id: q.id, text: q.text || q.quote || '', author: q.author || undefined })) };
};

handlers['add_quote'] = async (inputs: any) => {
    const text = String(inputs.text ?? inputs.quote ?? '').trim();
    if (!text) throw new Error("text is required.");
    const quotes = store.getQuotes();
    const existing = findExisting(quotes as any[], inputs, q => normName(q.text ?? q.quote), normName(text));
    if (existing) return deduped('quote', existing.text, existing);
    const newQuote = { id: newId(inputs, () => Date.now().toString()), text, ...(inputs.author ? { author: inputs.author } : {}) };
    quotes.push(newQuote);
    store.setQuotes(quotes);
    return { success: true, quote: newQuote, message: `Added quote: "${text}"` };
};

handlers['delete_quote'] = async (inputs: any) => {
    const quotes = store.getQuotes();
    const q = normName(inputs.text ?? inputs.quote);
    const idx = quotes.findIndex((x: any) => (inputs.quoteId && x.id === inputs.quoteId) || (q && normName(x.text || x.quote).includes(q)));
    if (idx === -1) throw new Error(`Quote not found.`);
    quotes.splice(idx, 1);
    store.setQuotes(quotes);
    return { success: true, message: `Deleted quote.` };
};

// ---------------------------------------------------------------------------
// 31. Coins (app entry shape: { id, year, month, amount, source, notes })
// ---------------------------------------------------------------------------
handlers['read_coins'] = async (inputs: any = {}) => {
    const { entries, targets } = store.getCoins();
    return { totalEntries: entries.length, totalTargets: Object.keys(targets).length, coinsTargets: targets, coinsEntries: inputs.includeEntries ? entries : undefined };
};

handlers['add_coins_entry'] = async (inputs: any) => {
    if (inputs.amount === undefined) throw new Error("amount is required.");
    const now = new Date();
    const fromDate = typeof inputs.date === 'string' ? inputs.date.match(/^(\d{4})-(\d{1,2})/) : null;
    const year = Number(inputs.year ?? fromDate?.[1] ?? now.getFullYear());
    const month = Number(inputs.month ?? fromDate?.[2] ?? now.getMonth() + 1);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) throw new Error("year and month (1-12) must be valid.");
    const amount = Number(inputs.amount) || 0;
    const source = String(inputs.source || '').trim();
    const notes = inputs.notes || '';
    const { entries } = store.getCoins();
    // Same year + month + source + amount + notes is treated as the same entry (pass allowDuplicate: true for a genuine second one).
    const existing = findExisting(entries as any[], inputs, e => `${e.year}|${e.month}|${normName(e.source)}|${Number(e.amount)}|${normName(e.notes)}`, `${year}|${month}|${normName(source)}|${amount}|${normName(notes)}`);
    if (existing) return deduped('entry', `${existing.year}-${existing.month} ${existing.source}`, existing);
    const newEntry = { id: newId(inputs, () => Date.now().toString(36)), year, month, amount, source, ...(notes ? { notes } : {}) };
    entries.push(newEntry);
    store.setCoinsEntries(entries);
    return { success: true, entry: newEntry, message: `Added coins entry of ${amount} for ${year}-${month}.` };
};

handlers['delete_coins_entry'] = async (inputs: any) => {
    const { entries } = store.getCoins();
    const year = inputs.year ? Number(inputs.year) : undefined;
    const month = inputs.month ? Number(inputs.month) : undefined;
    const sourceQ = normName(inputs.source);
    if (!inputs.entryId && year === undefined && month === undefined && !sourceQ) throw new Error("entryId (or year/month/source) is required.");
    const idx = entries.findIndex((e: any) => {
        if (inputs.entryId) return e.id === inputs.entryId;
        if (year !== undefined && Number(e.year) !== year) return false;
        if (month !== undefined && Number(e.month) !== month) return false;
        if (sourceQ && !normName(e.source).includes(sourceQ)) return false;
        return true;
    });
    if (idx === -1) throw new Error(`Coins entry not found.`);
    const [removed] = entries.splice(idx, 1);
    store.setCoinsEntries(entries);
    return { success: true, message: `Deleted coins entry ${removed?.year}-${removed?.month} (${removed?.source}: ${removed?.amount}).` };
};

handlers['set_coins_target'] = async (inputs: any) => {
    if (!inputs.year || inputs.target === undefined) throw new Error("year and target are required.");
    const { targets } = store.getCoins();
    targets[String(inputs.year)] = Number(inputs.target);
    store.setCoinsTargets(targets);
    return { success: true, year: inputs.year, target: inputs.target, message: `Set annual coins target for ${inputs.year} to ${inputs.target}.` };
};

// ---------------------------------------------------------------------------
// 32. Content Dispatch (app shape: { personas, days: { [date]: { completedSlotIds, adHocSlots } } }) & Currency
// ---------------------------------------------------------------------------
function dispatchData(): any {
    const d = store.getDispatch();
    const data = d && typeof d === 'object' ? d : {};
    if (!Array.isArray(data.personas)) data.personas = [];
    if (!data.days || typeof data.days !== 'object') data.days = {};
    return data;
}

handlers['read_dispatch'] = async (inputs: any = {}) => {
    const dispatch = dispatchData();
    if (inputs.date) return { date: inputs.date, personas: dispatch.personas, day: dispatch.days[inputs.date] || { completedSlotIds: [], adHocSlots: [] } };
    return { dispatch };
};

handlers['toggle_dispatch_slot'] = async (inputs: any) => {
    if (!inputs.slotId) throw new Error("slotId is required.");
    const data = dispatchData();
    const dateStr = inputs.date || getTodayDateStr();
    const day = data.days[dateStr] || { completedSlotIds: [], adHocSlots: [] };
    const done = new Set<string>(day.completedSlotIds || []);
    const target = inputs.completed !== undefined ? Boolean(inputs.completed) : !done.has(inputs.slotId);
    if (target) done.add(inputs.slotId); else done.delete(inputs.slotId);
    data.days = { ...data.days, [dateStr]: { ...day, completedSlotIds: [...done] } };
    store.setDispatch(data);
    return { success: true, slotId: inputs.slotId, date: dateStr, completed: target, message: `Dispatch slot '${inputs.slotId}' marked ${target ? 'done' : 'not done'} for ${dateStr}.` };
};

handlers['add_dispatch_slot'] = async (inputs: any) => {
    const platformId = inputs.platformId || inputs.platform;
    const title = String(inputs.title ?? inputs.topic ?? '').trim();
    if (!platformId || !title) throw new Error("platformId and title are required.");
    const data = dispatchData();
    const dateStr = inputs.date || getTodayDateStr();
    const day = data.days[dateStr] || { completedSlotIds: [], adHocSlots: [] };
    const slots: any[] = day.adHocSlots || [];
    const existing = findExisting(slots, inputs, s => `${String(s.id).split('_adhoc_')[0]}|${normName(s.title)}`, `${platformId}|${normName(title)}`);
    if (existing) return deduped('slot', existing.title, existing);
    const newSlot = { id: newId(inputs, () => `${platformId}_adhoc_${Date.now()}`), title, completed: false, isAdHoc: true, ...(inputs.notes ? { notes: inputs.notes } : {}) };
    data.days = { ...data.days, [dateStr]: { ...day, adHocSlots: [...slots, newSlot] } };
    store.setDispatch(data);
    return { success: true, slot: newSlot, message: `Ad-hoc dispatch post '${title}' scheduled for ${dateStr}.` };
};

handlers['set_currency'] = async (inputs: any) => {
    if (!inputs.currency) throw new Error("currency is required.");
    const code = String(inputs.currency).toUpperCase().trim();
    store.setCurrency(code);
    return { success: true, currency: code, message: `Set currency to ${code}.` };
};

// 33. Navigation (UI only; nothing to do server-side)
handlers['navigate_app'] = async (inputs: any) => {
    return {
        success: true,
        centerTab: inputs.centerTab || 'tasks',
        leftTab: inputs.leftTab || 'routine',
        message: `navigate_app only changes the open app's view; the MCP server has no UI, so nothing changed.`
    };
};


// 34. Habit Engine: read_lagging
handlers['read_lagging'] = async (inputs: any = {}) => {
    const queryHabit = (inputs.habitName || '').toLowerCase().trim();
    const routines = store.getRoutines();
    const targetRoutine = inputs.routineId
        ? routines.find((r: any) => r.id === inputs.routineId || r.name?.toLowerCase().includes(inputs.routineId.toLowerCase()))
        : store.getActiveRoutine();

    if (!targetRoutine) throw new Error("No routine found.");

    const startStr = targetRoutine.start || getTodayDateStr();
    const todayStr = getTodayDateStr();
    const currentHabits = habitsOf(targetRoutine);

    const filteredHabits = queryHabit
        ? currentHabits.filter((h: any) => h.name && h.name.toLowerCase().includes(queryHabit))
        : currentHabits;

    if (queryHabit && filteredHabits.length === 0) {
        throw new Error(`Habit '${inputs.habitName}' not found in routine '${targetRoutine.name}'.`);
    }

    const dailyLogs = targetRoutine.dailyLogs || {};
    const habitProgress = targetRoutine.habitProgress || {};

    const startDate = new Date(startStr);
    const todayDate = new Date(todayStr);
    const dates: string[] = [];
    const curr = new Date(startDate);
    let count = 0;
    while (curr <= todayDate && count < 365) {
        dates.push(formatDate(curr));
        curr.setDate(curr.getDate() + 1);
        count++;
    }
    if (dates.length === 0) dates.push(todayStr);

    const laggingItems: Array<{
        date: string;
        habitId: string;
        habitName: string;
        durationMinutes: number;
        remainingMinutes: number;
    }> = [];

    for (const d of dates) {
        const dayLog = dailyLogs[d] || {};
        const dayProg = habitProgress[d] || {};
        for (const h of filteredHabits) {
            // Same rule as the Daily Gist: only days the habit was due; past days only for habits that carry over.
            if (!dueOn(h, targetRoutine as any, d) || (d < todayStr && !carriesOver(h))) continue;
            const isComplete = dayLog[h.id] === true;
            if (!isComplete) {
                const durMin = typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');
                const prog = dayProg[h.id];
                const currentLogged = prog?.current || 0;
                const remaining = Math.max(0, durMin - currentLogged);
                laggingItems.push({
                    date: d,
                    habitId: h.id,
                    habitName: h.name,
                    durationMinutes: durMin,
                    remainingMinutes: remaining > 0 ? remaining : durMin
                });
            }
        }
    }

    if (laggingItems.length === 0) {
        return {
            routineName: targetRoutine.name,
            hasLag: false,
            message: queryHabit
                ? `Great job! No lagging days found for '${queryHabit}' in '${targetRoutine.name}'.`
                : `All caught up! No lagging habits found in '${targetRoutine.name}'.`
        };
    }

    const oldest = laggingItems[0];
    const singleFocus = inputs.scope !== 'all_lagging';

    return {
        routineName: targetRoutine.name,
        hasLag: true,
        singleFocus,
        oldestLag: {
            date: oldest.date,
            habitName: oldest.habitName,
            durationMinutes: oldest.remainingMinutes
        },
        totalLaggingInstances: laggingItems.length,
        allLaggingDays: singleFocus ? undefined : laggingItems,
        message: `You have ${oldest.remainingMinutes} minutes of '${oldest.habitName}' to be done on ${oldest.date}.`
    };
};

// 35. Habit Engine: auto_fill_habit
handlers['auto_fill_habit'] = async (inputs: any) => {
    const queryHabit = (inputs.habitName || '').toLowerCase().trim();
    if (!queryHabit) throw new Error("habitName is required.");

    const durationMinutes = Number(inputs.durationMinutes) || 0;
    const todayStr = getTodayDateStr();
    const routines = store.getRoutines();
    const active = store.getActiveRoutine();

    const targetRoutines = inputs.routineId
        ? routines.filter((r: any) => r.id === inputs.routineId || r.name?.toLowerCase().includes(inputs.routineId.toLowerCase()))
        : [active, ...routines.filter((r: any) => r.id !== active?.id)].filter((r): r is Routine => Boolean(r));

    let remainingMinutes = durationMinutes;
    const filledSummary: any[] = [];
    const updatedRoutines = [...routines];

    for (const routine of targetRoutines) {
        const currentHabits = habitsOf(routine);

        const matchedHabits = currentHabits.filter((h: any) => h.name && h.name.toLowerCase().includes(queryHabit));
        if (matchedHabits.length === 0) continue;

        const routineIdx = updatedRoutines.findIndex((r: any) => r.id === routine.id);
        if (routineIdx === -1) continue;

        const routineCopy = { ...updatedRoutines[routineIdx] };
        const dailyLogs = { ...(routineCopy.dailyLogs || {}) };
        const habitProgress = { ...(routineCopy.habitProgress || {}) };
        const timeLogs = { ...(routineCopy.timeLogs || {}) };

        const startStr = routineCopy.start || todayStr;
        const startDate = new Date(startStr);
        const todayDate = new Date(todayStr);
        const dates: string[] = [];
        const curr = new Date(startDate);
        let count = 0;
        while (curr <= todayDate && count < 365) {
            dates.push(formatDate(curr));
            curr.setDate(curr.getDate() + 1);
            count++;
        }
        if (dates.length === 0) dates.push(todayStr);

        for (const h of matchedHabits) {
            const habitTargetMin = typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');

            if (durationMinutes === 0) {
                const targetDate = dates.find(d => !dailyLogs[d]?.[h.id]) || todayStr;
                dailyLogs[targetDate] = { ...(dailyLogs[targetDate] || {}), [h.id]: true };
                habitProgress[targetDate] = {
                    ...(habitProgress[targetDate] || {}),
                    [h.id]: { current: habitTargetMin, target: habitTargetMin, unit: 'minutes', updatedAt: new Date().toISOString() }
                };
                filledSummary.push({ routine: routineCopy.name, habit: h.name, date: targetDate, minutesFilled: habitTargetMin });
                break;
            }

            for (const d of dates) {
                if (remainingMinutes <= 0) break;
                const dayLog = { ...(dailyLogs[d] || {}) };
                if (dayLog[h.id] === true) continue;

                const prog = habitProgress[d]?.[h.id] || { current: 0, target: habitTargetMin, unit: 'minutes' };
                const needed = Math.max(0, habitTargetMin - prog.current);
                const allocating = Math.min(remainingMinutes, needed);

                const newCurrent = prog.current + allocating;
                remainingMinutes -= allocating;

                const isNowComplete = newCurrent >= habitTargetMin;
                dayLog[h.id] = isNowComplete;
                dailyLogs[d] = dayLog;
                habitProgress[d] = {
                    ...(habitProgress[d] || {}),
                    [h.id]: { current: newCurrent, target: habitTargetMin, unit: 'minutes', updatedAt: new Date().toISOString() }
                };

                const dayTimeLogs = [...(timeLogs[d] || [])];
                dayTimeLogs.push({
                    id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    startTime: '12:00 PM',
                    endTime: '12:00 PM',
                    duration: allocating,
                    desc: `Auto-filled via MCP (${allocating} min)`,
                    tagGoalId: h.id,
                    tagName: h.name,
                    color: h.color
                });
                timeLogs[d] = dayTimeLogs;

                filledSummary.push({ routine: routineCopy.name, habit: h.name, date: d, minutesFilled: allocating, completed: isNowComplete });
            }
        }

        routineCopy.dailyLogs = dailyLogs;
        routineCopy.habitProgress = habitProgress;
        routineCopy.timeLogs = timeLogs;
        updatedRoutines[routineIdx] = routineCopy;
    }

    if (filledSummary.length > 0) {
        store.setRoutines(updatedRoutines);
    }

    return {
        success: filledSummary.length > 0,
        surplusMinutesRemaining: remainingMinutes,
        filled: filledSummary,
        message: filledSummary.length > 0
            ? `Filled ${filledSummary.map(f => `${f.habit} on ${f.date} (${f.minutesFilled}m)`).join(', ')}${remainingMinutes > 0 ? `. Surplus ${remainingMinutes}m available.` : '.'}`
            : `No matching incomplete habits found for '${inputs.habitName}'.`
    };
};

// 36. Habit Engine: log_partial_progress
handlers['log_partial_progress'] = async (inputs: any) => {
    const queryHabit = (inputs.habitName || '').toLowerCase().trim();
    const progressAmount = Number(inputs.progressAmount) || 0;
    const unit = inputs.unit || 'minutes';
    const dateStr = inputs.date || getTodayDateStr();

    const active = store.getActiveRoutine();
    const currentHabits = habitsOf(active);

    const habit = currentHabits.find((h: any) => h.id === inputs.habitId || (queryHabit && h.name && h.name.toLowerCase().includes(queryHabit)));
    if (!habit) throw new Error(`Habit '${inputs.habitName || inputs.habitId}' not found.`);

    const targetAmount = typeof habit.duration === 'number' ? habit.duration : parseDuration(habit.duration || habit.time || '15m');
    const currentLogs = { ...(active?.dailyLogs || {}) };
    const dayLog = { ...(currentLogs[dateStr] || {}) };

    const currentProg = { ...(active?.habitProgress || {}) };
    const dayProg = { ...(currentProg[dateStr] || {}) };
    const prevCurrent = dayProg[habit.id]?.current || 0;
    const newCurrent = prevCurrent + progressAmount;
    const isComplete = newCurrent >= targetAmount;

    dayLog[habit.id] = isComplete;
    currentLogs[dateStr] = dayLog;

    dayProg[habit.id] = {
        current: newCurrent,
        target: targetAmount,
        unit,
        updatedAt: new Date().toISOString()
    };
    currentProg[dateStr] = dayProg;

    const currentTimeLogs = { ...(active?.timeLogs || {}) };
    const dayTimeLogs = [...(currentTimeLogs[dateStr] || [])];
    dayTimeLogs.push({
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        startTime: formatMinutesToTime(Math.max(0, 720 - progressAmount)),
        endTime: '12:00 PM',
        duration: progressAmount,
        desc: `Logged ${progressAmount} ${unit}`,
        tagGoalId: habit.id,
        tagName: habit.name,
        color: habit.color
    });
    currentTimeLogs[dateStr] = dayTimeLogs;

    store.updateActiveRoutine({
        dailyLogs: currentLogs,
        habitProgress: currentProg,
        timeLogs: currentTimeLogs
    });

    // Also advance matching counters (same rollover + audit event as update_counter), only for today's progress
    const counters = store.getCounters();
    let counterUpdated = false;
    if (dateStr === getTodayDateStr() && queryHabit) {
        for (const c of [...counters]) {
            const cn = normName(c.name);
            if (cn && (cn.includes(queryHabit) || normName(habit.name).includes(cn))) {
                recordCounterDelta(counters, c.id, progressAmount, `Logged via habit '${habit.name}'`);
                counterUpdated = true;
            }
        }
    }
    if (counterUpdated) {
        store.setCounters(counters);
    }

    const remaining = Math.max(0, targetAmount - newCurrent);
    return {
        success: true,
        habitName: habit.name,
        date: dateStr,
        logged: newCurrent,
        target: targetAmount,
        remaining,
        completed: isComplete,
        message: isComplete
            ? `Habit '${habit.name}' is now 100% complete for ${dateStr}!`
            : `Logged ${progressAmount} ${unit} for '${habit.name}'. ${remaining} ${unit} remaining.`
    };
};

// 37. Superpower CLI Tool: get_daily_summary
handlers['get_daily_summary'] = async (inputs: any = {}) => {
    const dateStr = inputs.date || getTodayDateStr();
    const active = store.getActiveRoutine();
    const tasks = store.getQuickTasks();
    const counters = store.getCounters();
    const quotes = store.getQuotes();

    const rawHabits = habitsOf(active);

    const dayLog = active?.dailyLogs?.[dateStr] || {};
    const dayProg = active?.habitProgress?.[dateStr] || {};

    const completedHabits: string[] = [];
    const pendingHabits: Array<{ name: string; remainingMinutes: number }> = [];

    for (const h of rawHabits.filter((x: any) => !active || dueOn(x, active as any, dateStr))) { // only habits due that day (as in the Gist)
        const dur = typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');
        if (dayLog[h.id] === true) {
            completedHabits.push(h.name);
        } else {
            const current = dayProg[h.id]?.current || 0;
            const remaining = Math.max(0, dur - current);
            pendingHabits.push({ name: h.name, remainingMinutes: remaining });
        }
    }

    const pendingTasks = tasks.filter((t: any) => !t.completed).map((t: any) => t.name ?? t.text);
    const today = getTodayDateStr();
    const counterStatus = counters.map(c => rolloverCounterIfNeeded(c, today)).map((c: any) => {
        const target = getTargetForDate(c, today);
        return { name: c.name, todayCount: c.todayCount || 0, targetCount: target, met: (c.todayCount || 0) >= target };
    });

    // Random quote
    const quote = quotes.length > 0 ? quotes[Math.floor(Math.random() * quotes.length)] : null;
    const quoteText = quote ? (quote.text || (quote as any).quote) : null;

    const completionRate = rawHabits.length > 0
        ? Math.round((completedHabits.length / rawHabits.length) * 100)
        : 100;

    return {
        date: dateStr,
        activeRoutine: active?.name,
        habits: {
            total: rawHabits.length,
            completedCount: completedHabits.length,
            pendingCount: pendingHabits.length,
            completionRate: `${completionRate}%`,
            completed: completedHabits,
            pending: pendingHabits
        },
        pendingQuickTasks: {
            count: pendingTasks.length,
            tasks: pendingTasks.slice(0, 10)
        },
        counters: counterStatus,
        quote: quoteText ? `"${quoteText}" - ${quote?.author || 'Anonymous'}` : undefined
    };
};

// ---------------------------------------------------------------------------
// Daily Gist (design log D48, section 33): same data as the app's gist screen (src/utils/dailyGist.ts)
// ---------------------------------------------------------------------------
handlers['read_daily_gist'] = async (inputs: any = {}) => {
    const date = inputs.date || getTodayDateStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date must be YYYY-MM-DD.');
    const active = requireActive();
    const state = store.getState();
    const gist = buildDailyGist({
        routine: active as any,
        tasks: store.getQuickTasks() as any,
        milestones: state.milestones,
        milestonesDone: state.milestonesDone,
        coins: state.coins,
        counters: state.counters
    }, date);
    const today = getTodayDateStr();
    const counters = gist.counterIds.map(id => {
        const c = state.counters.find(x => x.id === id)!;
        const r = date === today ? rolloverCounterIfNeeded(c, today) : c;
        return { id: r.id, name: r.name, cadence: r.cadence, unit: r.unit, today: r.todayCount || 0, target: getTargetForDate(r, date), carried: r.backlog || 0, quickSteps: r.quickSteps || [1, 5, 10] };
    });
    // Dispatch slots planned for the date (mirrors src/utils/dispatchStore getResolvedPlatformSlots, which is browser-only).
    const dispatch = dispatchData();
    const day = dispatch.days[date] || { completedSlotIds: [], adHocSlots: [] };
    const doneIds = new Set<string>(day.completedSlotIds || []);
    const dow = new Date(`${date}T00:00:00`).getDay();
    const slots: any[] = [];
    for (const persona of dispatch.personas || []) {
        for (const pl of persona.platforms || []) {
            const planned = pl.weeklySchedule?.[dow] || pl.weeklySchedule?.[String(dow)] || [];
            planned.forEach((t: any) => slots.push({ id: t.id, title: t.title, platform: pl.label || pl.id, completed: doneIds.has(t.id) }));
            (day.adHocSlots || []).filter((a: any) => String(a.id).startsWith(`${pl.id}_`))
                .forEach((a: any) => slots.push({ id: a.id, title: a.title, platform: pl.label || pl.id, completed: doneIds.has(a.id) }));
        }
    }
    const { counterIds: _ids, ...rest } = gist;
    return { ...rest, counters, dispatch: slots, journal: { note: journalWhere(date), today: entriesOn(readJournalNote(date), date) } };
};

// Journal (design log section 38): with --vault, the month note in the plugin's journal folder; otherwise the JSON month memo.
const journalFile = (date: string): string | null => {
    const root = vaultRoot();
    return root ? path.join(root, vaultJournalFolder(root), `${safeNoteName(journalTitle(date))}.md`) : null;
};
const journalWhere = (date: string) => {
    const root = vaultRoot();
    const f = journalFile(date);
    return root && f ? path.relative(root, f) : `life memo "${journalTitle(date)}"`;
};
function readJournalNote(date: string): string {
    const f = journalFile(date);
    if (f) return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    return (store.getState().plans.lifePlans as any[]).find(m => m.id === journalMemoId(date))?.content || '';
}
handlers['read_journal'] = async (inputs: any = {}) => {
    const month = inputs.month || getTodayDateStr().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('month must be YYYY-MM.');
    return { note: journalWhere(`${month}-01`), text: readJournalNote(`${month}-01`) };
};

function addJournal(active: any, date: string, text: string): void {
    const entry = journalEntry(date, text, new Date(), active.name);
    const f = journalFile(date);
    if (!f) { const s = store.getState(); s.plans.lifePlans = appendJournalMemo(s.plans.lifePlans as any, date, entry) as any; store.save(); return; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, fs.existsSync(f) ? appendEntry(fs.readFileSync(f, 'utf8'), entry) : newJournalNote(entry));
}

handlers['add_journal_entry'] = async (inputs: any = {}) => {
    const date = inputs.date || getTodayDateStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date must be YYYY-MM-DD.');
    const text = typeof inputs.text === 'string' ? inputs.text : '';
    if (!text.trim()) throw new Error('text is required.');
    const active = requireActive();
    addJournal(active, date, text);
    store.updateActiveRoutine(tickJournalHabit(active as any, date) as any);
    return { success: true, date, note: journalWhere(date), message: `Journal entry added to ${journalWhere(date)}.` };
};
