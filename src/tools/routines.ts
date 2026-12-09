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

const unarchived = ({ archivedAt: _a, ...r }: Routine): Routine => r;
const withRoutine = (s: WhatchadoinState, r: Routine): WhatchadoinState => ({ ...s, routines: s.routines.map((x) => (x.id === r.id ? r : x)) });

export const routineTools = {
    /** A new routine with one schedule used every day; it becomes the active routine. Same name twice: switches to it. */
    create_routine: (s, i, ctx = {}) => {
        const name = pickName(i);
        if (!name) throw new Error('Routine name is required.');
        refuseMemoWord(name);
        const found = findExisting(s.routines, i, (r) => normName(r.name), normName(name));
        // the same name again brings an archived routine back rather than making a twin
        const existing = found?.archivedAt ? unarchived(found) : found;
        if (existing) return { state: { ...withRoutine(s, existing), activeRoutineId: existing.id }, result: deduped('routine', existing.name, existing, { activeRoutineId: existing.id }) };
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
        if (r.archivedAt) throw new Error(`Routine '${r.name}' is archived; restore it first (archive_routine with archived: false).`);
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

    /** Archive (default) or restore a routine. Archived = out of the picker, data kept; the last live routine stays live. */
    archive_routine: (s, i, ctx = {}) => {
        const r = routineRef(s, i);
        if (i.archived === false) {
            if (!r.archivedAt) return { result: { success: true, routine: r, message: `Routine '${r.name}' is not archived.` } };
            return { state: withRoutine(s, unarchived(r)), result: { success: true, message: `Restored routine '${r.name}'.` } };
        }
        if (r.archivedAt) return { result: { success: true, routine: r, message: `Routine '${r.name}' is already archived.` } };
        const live = s.routines.filter((x) => !x.archivedAt && x.id !== r.id);
        if (!live.length) throw new Error(`'${r.name}' is your only active routine; create or restore another before archiving it.`);
        const next = withRoutine(s, { ...r, archivedAt: ctx.today || todayYmd() });
        const activeRoutineId = s.activeRoutineId === r.id ? live[0]!.id : s.activeRoutineId;
        return { state: { ...next, activeRoutineId }, result: { success: true, activeRoutineId, message: `Archived routine '${r.name}'.` } };
    },

    /** Deletes an archived routine for good (archive first, so a live routine is never one tap from gone). */
    delete_routine: (s, i) => {
        const r = routineRef(s, i);
        if (!r.archivedAt) throw new Error(`Routine '${r.name}' is active; archive it first, then delete it from Archived.`);
        // D107: its counters lose this routine and its templates; one left with no routine becomes a life counter (kept, visible)
        const gone = new Set((r.templates || []).map((t) => t.id));
        const counters = s.counters.map((c) => {
            if (!c.routineIds?.includes(r.id)) return c;
            const { routineIds: _r, templateIds: _t, ...rest } = c;
            const routineIds = c.routineIds.filter((id) => id !== r.id);
            const templateIds = (c.templateIds || []).filter((id) => !gone.has(id));
            return { ...rest, ...(routineIds.length ? { routineIds } : {}), ...(routineIds.length && templateIds.length ? { templateIds } : {}) };
        });
        return { state: { ...s, routines: s.routines.filter((x) => x.id !== r.id), counters }, result: { success: true, message: `Deleted routine '${r.name}'.` } };
    }
} satisfies Record<string, SharedTool>;
