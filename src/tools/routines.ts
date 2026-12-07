/** Routine tools, written once (Phase 4; the MCP's handlers were the reference). */
import type { Routine } from '../types/routine.ts';
import type { WhatchadoinState } from '../types/schema.ts';
import { isReservedRoutineName } from '../services/memoScope.ts';
import { habitsOf } from '../utils/dailyGist.ts';
import { todayYmd } from '../utils/localDate.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { DAYS_OF_WEEK } from '../utils/time.ts';
import { deduped, findExisting, newId, normName, pickName, type Inputs, type SharedTool } from './common.ts';

function refuseMemoWord(name: string) {
    if (isReservedRoutineName(name)) throw new Error(`"${name}" is a memo word (life, public); pick another routine name.`);
}

function routineRef(s: WhatchadoinState, i: Inputs, fallbackActive = false): Routine {
    const q = i.routineId || i.name || (fallbackActive ? s.activeRoutineId : '');
    const r = q ? findByNameOrId(s.routines, q, q) : undefined;
    if (!r) throw new Error(`Routine '${q || '(none given)'}' not found.`);
    return r;
}

const withRoutine = (s: WhatchadoinState, r: Routine): WhatchadoinState => ({ ...s, routines: s.routines.map((x) => (x.id === r.id ? r : x)) });

export const routineTools = {
    /** A new routine with one schedule used every day; it becomes the active routine. Same name twice: switches to it. */
    create_routine: (s, i, ctx = {}) => {
        const name = pickName(i);
        if (!name) throw new Error('Routine name is required.');
        refuseMemoWord(name);
        const existing = findExisting(s.routines, i, (r) => normName(r.name), normName(name));
        if (existing) return { state: { ...s, activeRoutineId: existing.id }, result: deduped('routine', existing.name, existing, { activeRoutineId: existing.id }) };
        const templateId = ctx.newId?.() ?? `t-${crypto.randomUUID()}`;
        const routine: Routine = {
            id: newId(i, ctx),
            name,
            desc: i.desc || '',
            start: i.start || ctx.today || todayYmd(),
            end: i.end || '',
            routineGoals: [],
            habits: [],
            templates: [{ id: templateId, name: `${name} Schedule`, blocks: [] }],
            activeTemplateId: templateId,
            dayMapping: Object.fromEntries(DAYS_OF_WEEK.map((d) => [d, templateId])),
            dailyLogs: {},
            habitProgress: {},
            habitBundles: []
        } as Routine;
        return { state: { ...s, routines: [...s.routines, routine], activeRoutineId: routine.id }, result: { success: true, routine, message: `Created routine '${name}' and set as active.` } };
    },

    switch_routine: (s, i) => {
        if (!i.routineId && !i.name) throw new Error('routineId is required.');
        const r = routineRef(s, i);
        return { state: { ...s, activeRoutineId: r.id }, result: { success: true, activeRoutineId: r.id, activeRoutineName: r.name, message: `Switched active routine to '${r.name}'.` } };
    },

    /** Edits the given routine (default: the active one). `name` here is the NEW name; find by routineId. */
    edit_routine: (s, i) => {
        const r: Routine = { ...routineRef(s, { routineId: i.routineId }, true) };
        if (i.name) { refuseMemoWord(i.name); r.name = String(i.name).trim(); }
        if (i.desc !== undefined) r.desc = i.desc;
        if (i.start) r.start = i.start;
        if (i.end !== undefined) r.end = i.end;
        if (i.journalHabitId !== undefined) {
            const hid = String(i.journalHabitId || '').trim();
            if (hid && !habitsOf(r).some((h) => h.id === hid)) throw new Error(`Habit '${hid}' is not in routine '${r.name}'.`);
            if (hid) r.journalHabitId = hid; else delete r.journalHabitId;
        }
        if (i.gistCounterIds !== undefined) {
            if (!Array.isArray(i.gistCounterIds)) throw new Error('gistCounterIds must be a list of counter ids.');
            const known = new Set(s.counters.map((c) => c.id));
            const ids = [...new Set(i.gistCounterIds.map(String))] as string[];
            const unknown = ids.filter((id) => !known.has(id));
            if (unknown.length) throw new Error(`Unknown counter id(s): ${unknown.join(', ')}.`);
            if (ids.length) r.gistCounterIds = ids; else delete r.gistCounterIds;
        }
        return { state: withRoutine(s, r), result: { success: true, routine: r, message: `Updated routine '${r.name}'.` } };
    },

    delete_routine: (s, i) => {
        if (s.routines.length <= 1) throw new Error('Cannot delete the only routine.');
        const r = routineRef(s, i);
        const routines = s.routines.filter((x) => x.id !== r.id);
        const activeRoutineId = s.activeRoutineId === r.id ? routines[0]!.id : s.activeRoutineId;
        return { state: { ...s, routines, activeRoutineId }, result: { success: true, message: `Deleted routine '${r.name}'.` } };
    }
} satisfies Record<string, SharedTool>;
