/**
 * Habit tools, written once (Phase 4; the MCP's handlers were the reference). Habits live in the active routine as a
 * list (or the old {daily, weekly} shape). A new habit's colour is Auto (follows its goal or area) unless one is chosen,
 * like the app's form (his pick 2026-12-07).
 */
import type { Habit, Routine } from '../types/routine.ts';
import type { WhatchadoinState } from '../types/schema.ts';
import { isIsoTime, parseDuration } from '../utils.ts';
import { doneAtOf, habitsOf, NO_TIME, setHabitsDone, stampDoneAt, type TickOpts } from '../utils/dailyGist.ts';
import { stepLabels, stepsDone, withStepsDone } from '../utils/habitSteps.ts';
import { parseCounterLinks, resolveCounterLink } from '../utils/counterLinks.ts';
import { inCurrentPeriod, recordCounterDelta, recordPastDelta } from './counters.ts';
import { rolloverScoped } from '../utils/counterScope.ts';
import { parseTags } from '../utils/habitTags.ts';
import { todayYmd } from '../utils/localDate.ts';
import { withoutHabit } from '../utils/templateBlocks.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { startsPublic } from '../utils/publicItems.ts';
import { DAYS_OF_WEEK } from '../utils/time.ts';
import { activeRoutine, deduped, findExisting, newId, normName, nowIso, pickName, withActiveRoutine, type Inputs, type SharedTool, type ToolCtx } from './common.ts';
import { applyColourChoice } from './lifeAreas.ts';

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const LINK_KEYS = ['linkedRoutineGoalId', 'routineGoalId', 'routineGoalIds', 'linkedRoutineGoalIds', 'linkedLifeGoalId', 'lifeGoalId', 'lifeGoalIds', 'linkedLifeGoalIds', 'linkedMoneyGoalId', 'moneyGoalId', 'moneyGoalIds', 'linkedMoneyGoalIds'];

/** Some MCP clients send an undeclared array parameter as its JSON text ('["id"]'); read it as the array. */
function asList(v: unknown): unknown[] {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string' && v.trim().startsWith('[')) {
        try {
            const parsed: unknown = JSON.parse(v);
            if (Array.isArray(parsed)) return parsed;
        } catch {
            /* not JSON: keep it as one id */
        }
    }
    return v ? [v] : [];
}

function idList(...vals: unknown[]): string[] {
    return [...new Set(vals.flatMap(asList).filter(Boolean).map(String))];
}

/** Goal links in the app's fields; the tool names (linked*Id), the app names (*GoalIds) and singular forms all work. */
function goalLinks(i: Inputs) {
    const routineGoalIds = idList(i.linkedRoutineGoalId, i.routineGoalId, i.routineGoalIds, i.linkedRoutineGoalIds);
    return {
        routineGoalId: routineGoalIds[0] || null,
        routineGoalIds,
        lifeGoalIds: idList(i.linkedLifeGoalId, i.lifeGoalId, i.lifeGoalIds, i.linkedLifeGoalIds),
        moneyGoalIds: idList(i.linkedMoneyGoalId, i.moneyGoalId, i.moneyGoalIds, i.linkedMoneyGoalIds)
    };
}

/**
 * Which day templates a habit belongs to (the habit list, calendar and Daily Gist follow it). `days`: weekday names or
 * 'all', mapped through the routine's dayMapping; `templateIds`: ids or names, or 'all'. Unknown names are refused.
 */
function templateLinks(routine: Routine, i: Inputs): { templateIds?: string[] } {
    if (i.days === undefined && i.templateIds === undefined) return {};
    const toList = (v: unknown) => (Array.isArray(v) ? v : String(v ?? '').split(/[,+]/)).map((x) => String(x).trim()).filter(Boolean);
    const ids = new Set<string>();
    for (const t of toList(i.templateIds)) {
        if (t.toLowerCase() === 'all') return { templateIds: ['all'] };
        const hit = (routine.templates || []).find((x) => x.id === t || String(x.name).toLowerCase() === t.toLowerCase());
        if (!hit) throw new Error(`Template '${t}' not found.`);
        ids.add(hit.id);
    }
    const mapping = (routine.dayMapping || {}) as Record<string, string>;
    for (const d of toList(i.days)) {
        if (d.toLowerCase() === 'all') return { templateIds: ['all'] };
        const day = DAYS_OF_WEEK.find((x) => x.toLowerCase().startsWith(d.toLowerCase().slice(0, 3)));
        if (!day) throw new Error(`'${d}' is not a weekday.`);
        if (!mapping[day]) throw new Error(`${day} has no template in this routine; map one first.`);
        ids.add(mapping[day]);
    }
    return { templateIds: ids.size ? [...ids] : ['all'] };
}

/**
 * The counter links of steps that changed on `date`: newly ticked steps add their amounts, unticked ones take them
 * back. Today (this week, for a weekly counter) moves the count; a past day moves what is owed instead (his pick
 * 2026-12-09), so unticking last Monday never eats today's progress.
 */
function moveLinkedCounters(s: WhatchadoinState, h: Habit, before: string[], after: string[], date: string, ctx: ToolCtx): WhatchadoinState {
    const today = ctx.today ?? todayYmd();
    const changed = [...after.filter(l => !before.includes(l)).map(l => ({ l, sign: 1 })), ...before.filter(l => !after.includes(l)).map(l => ({ l, sign: -1 }))];
    let counters = s.counters || [];
    for (const { l, sign } of changed) for (const link of parseCounterLinks(l)) {
        const hit = resolveCounterLink(link, counters);
        if (!hit) continue;
        counters = counters.map(c => {
            if (c.id !== hit.counterId) return c;
            const rolled = rolloverScoped(c, today, s.routines);
            return inCurrentPeriod(rolled, date, today)
                ? recordCounterDelta(rolled, sign * hit.amount, h.name, hit.itemIndex, ctx)
                : recordPastDelta(rolled, sign * hit.amount, h.name, date, ctx, hit.itemIndex);
        });
    }
    return counters === s.counters ? s : { ...s, counters };
}

/**
 * Ticks habits through THE tick rule (setHabitsDone) and moves the counters their steps link to, so a tick in the
 * list, the Gist, a bundle, the island or the MCP adds the same amounts as ticking the steps one by one.
 */
export function tickHabits(s: WhatchadoinState, date: string, ids: string[], done: boolean, opts: Omit<TickOpts, 'keepSteps'> & { routineId?: string } = {}, ctx: ToolCtx = {}): WhatchadoinState {
    // the routine that holds the habits (a timer can outlive a routine switch); else the active one
    const r = (opts.routineId && s.routines.find(x => x.id === opts.routineId)) || activeRoutine(s);
    // only habits whose done state changes: a repeated tick (MCP, bundle, journal) never adds counter amounts twice
    const isDone = (id: string) => (r.dailyLogs as Record<string, Record<string, unknown>> | undefined)?.[date]?.[id] === true;
    ids = ids.filter(id => isDone(id) !== done);
    if (!ids.length) return s;
    const habits = ids.map(id => habitsOf(r).find(h => h.id === id)).filter((h): h is Habit => !!h);
    const before = new Map(habits.map(h => [h.id, stepsDone(r, date, h)]));
    // when it was ticked (D150): an Undo passes the original time, or null when the tick it restores had none
    const tick = { ...opts, at: opts.at === null ? null : opts.at || nowIso(ctx) };
    let next: WhatchadoinState = { ...s, routines: s.routines.map(x => (x.id === r.id ? { ...x, ...setHabitsDone(x, date, ids, done, tick) } : x)) };
    const r2 = next.routines.find(x => x.id === r.id)!;
    for (const h of habits) next = moveLinkedCounters(next, h, before.get(h.id) || [], stepsDone(r2, date, h), date, ctx);
    return next;
}

function habitRef(s: WhatchadoinState, i: Inputs): Habit {
    const h = findByNameOrId(habitsOf(activeRoutine(s)), i.habitId, i.name ?? i.habitName);
    if (!h) throw new Error(`Habit '${i.habitId || i.name || i.habitName}' not found.`);
    return h;
}

/** The routine's habits with `fn` applied (a list, or the old {daily, weekly} shape). */
function mapHabits(r: Routine, fn: (list: Habit[], key?: 'daily' | 'weekly') => Habit[]): Routine['habits'] {
    const h = r.habits;
    if (!h || Array.isArray(h)) return fn(h ?? []);
    return { ...h, daily: fn(h.daily ?? [], 'daily'), weekly: fn(h.weekly ?? [], 'weekly') };
}

const replaceHabit = (s: WhatchadoinState, old: Habit, next: Habit | null) =>
    withActiveRoutine(s, (r) => ({ habits: mapHabits(r, (list) => (next ? list.map((h) => (h === old ? next : h)) : list.filter((h) => h !== old))) }));

export const habitTools = {
    add_habit: (s, i, ctx = {}) => {
        const name = pickName(i);
        if (!name) throw new Error('Habit name is required.');
        const active = activeRoutine(s);
        const existing = findExisting(habitsOf(active), i, (h) => normName(h.name), normName(name));
        if (existing) return { result: deduped('habit', existing.name, existing) };
        const minutes = i.duration ? parseDuration(i.duration) : i.time ? parseDuration(i.time) : 15;
        const tags = parseTags(i.tags);
        const habit: Habit = {
            id: newId(i, ctx),
            startDate: YMD.test(String(i.startDate || '')) ? i.startDate : ctx.today ?? todayYmd(),
            name,
            desc: i.desc || '',
            duration: minutes,
            time: `${minutes}m`, // always with a unit (a bare '15' read as nothing in the app)
            ...templateLinks(active, i),
            type: i.type === 'weekly' ? 'weekly' : 'daily',
            ...goalLinks(i),
            isPublic: startsPublic('habit', i.isPublic),
            ...(i.trackTime === true || i.trackTime === 'true' ? { trackTime: true } : {}),
            ...((i.trackTime === true || i.trackTime === 'true') && (i.autoDone === true || i.autoDone === 'true') ? { autoDone: true } : {}),
            ...(tags.length ? { tags } : {})
        };
        applyColourChoice(s, habit, i);
        const state = withActiveRoutine(s, (r) => ({ habits: mapHabits(r, (list, key) => (!key || key === habit.type ? [...list, habit] : list)) }));
        return { state, result: { success: true, habit, message: `Added habit '${name}' (${minutes} min) to routine '${active.name}'.` } };
    },

    edit_habit: (s, i) => {
        const old = habitRef(s, i);
        const h: Habit = { ...old };
        if (i.newName) h.name = String(i.newName).trim();
        if (i.desc !== undefined) h.desc = i.desc;
        if (i.duration !== undefined || i.time !== undefined) {
            const minutes = parseDuration(i.duration ?? i.time);
            h.duration = minutes;
            h.time = `${minutes}m`;
        }
        applyColourChoice(s, h, i);
        if (i.type) h.type = i.type;
        Object.assign(h, templateLinks(activeRoutine(s), i));
        if (i.isPublic !== undefined) h.isPublic = Boolean(i.isPublic);
        if (i.startDate !== undefined) {
            const d = String(i.startDate || '').trim();
            if (d && !YMD.test(d)) throw new Error('startDate must be YYYY-MM-DD (or empty for the routine start).');
            if (d) h.startDate = d; else delete h.startDate;
        }
        if (i.carryOver !== undefined) {
            if (i.carryOver === false || i.carryOver === 'false') h.carryOver = false;
            else delete h.carryOver; // the default (true) is stored as absent
        }
        if (i.trackTime !== undefined) {
            if (i.trackTime === true || i.trackTime === 'true') h.trackTime = true;
            else { delete h.trackTime; delete h.autoDone; } // off (the default, D100) is stored as absent
        }
        if (i.autoDone !== undefined) {
            if ((i.autoDone === true || i.autoDone === 'true') && h.trackTime) h.autoDone = true;
            else delete h.autoDone; // D106: only with Track time; off = minutes never tick it
        }
        if (i.tags !== undefined) {
            const tags = parseTags(i.tags);
            if (tags.length) h.tags = tags; else delete h.tags;
        }
        if (LINK_KEYS.some((k) => i[k] !== undefined)) Object.assign(h, goalLinks(i));
        // its scheduled blocks show the new name and colour by themselves (utils/templateBlocks)
        return { state: replaceHabit(s, old, h), result: { success: true, habit: h, message: `Updated habit '${h.name}'.` } };
    },

    delete_habit: (s, i) => {
        const h = habitRef(s, i);
        const state = withActiveRoutine(replaceHabit(s, h, null), (r) => withoutHabit(r, h.id)); // its blocks and bundle items go too
        return { state, result: { success: true, habit: h, message: `Deleted habit '${h.name}' and its blocks.` } };
    },

    /** Ticks or unticks a habit for a day; flips when `completed` is not given. */
    toggle_habit_log: (s, i, ctx = {}) => {
        const date = i.date || ctx.today || todayYmd();
        const h = habitRef(s, i);
        const logs = activeRoutine(s).dailyLogs as Record<string, Record<string, unknown>> | undefined;
        const completed = i.completed !== undefined ? Boolean(i.completed) : !logs?.[date]?.[h.id];
        const late = completed && i.late === true; // the Gist's carried-over days; the calendar marks a past day as plain done
        // `instances`: a habit planned in several blocks ticks them one by one (key -> done). The habit itself is ticked
        // only when its state changes, so ticking one block never clears the day's steps.
        const instances = i.instances && typeof i.instances === 'object' ? Object.entries(i.instances as Record<string, unknown>) : null;
        const wasDone = logs?.[date]?.[h.id] === true;
        // An Undo puts back the time it was first ticked (`at`, D150; "none" = the tick it restores had no time) and,
        // separately, its "done late" time (`lateAt`; an older caller's `at` with `late` still sets both)
        const noTime = completed && i.at === NO_TIME;
        const at = completed && isIsoTime(i.at) ? i.at : undefined;
        const lateAt = late && isIsoTime(i.lateAt) ? i.lateAt : undefined;
        const priorAt = doneAtOf(activeRoutine(s), date, h.id); // a habit ticked whole: its blocks inherit its time
        let state = instances && completed === wasDone ? s : tickHabits(s, date, [h.id], completed, { late, ...(noTime ? { at: null } : at ? { at } : {}), ...(lateAt ? { lateAt } : {}) }, ctx);
        // a block's value is true/false, or the ISO time it was ticked (its Undo puts that time back); its time is kept like the habit's
        if (instances) state = withActiveRoutine(state, (r) => {
            const day = { ...((r.dailyLogs as Record<string, Record<string, boolean>> | undefined)?.[date] || {}) };
            let doneAt = r.doneAt;
            for (const [key, on] of instances) {
                // NO_TIME (a block, or the whole tick) = its time is unknown: the habit's own time if given, never now
                const blockAt = isIsoTime(on) ? on : at || priorAt || (noTime || on === NO_TIME ? undefined : nowIso(ctx));
                // a block already ticked keeps its time and never gets an invented one (ticked before D150)
                if (!on) doneAt = stampDoneAt(doneAt, date, key, false, '');
                else if (!day[key] && blockAt) doneAt = stampDoneAt(doneAt, date, key, true, blockAt);
                if (on) day[key] = true; else delete day[key];
            }
            return { dailyLogs: { ...(r.dailyLogs || {}), [date]: day }, doneAt };
        });
        return { state, result: { success: true, habitName: h.name, date, completed, message: `Habit '${h.name}' marked ${completed ? 'completed' : 'incomplete'} on ${date}.` } };
    },

    /**
     * Ticks one step of a habit's description (a "[ ]" line): its counter links move; all steps done ticks the
     * habit, an untick unticks it. `step` = the step's text or its number (1 = first step).
     */
    toggle_habit_step: (s, i, ctx = {}) => {
        const today = ctx.today || todayYmd();
        const date = i.date || today;
        const h = habitRef(s, i);
        const labels = stepLabels(h);
        if (!labels.length) throw new Error(`'${h.name}' has no steps: its description has no "1. [ ]" lines.`);
        // the step's own text first (a step may itself be a number, e.g. "3"), then its position (1 = first step)
        const n = Number(i.step);
        const label = labels.find(l => normName(l) === normName(i.step)) ?? (Number.isInteger(n) && n >= 1 && n <= labels.length ? labels[n - 1] : undefined);
        if (!label) throw new Error(`No step "${i.step}" in '${h.name}'. Steps: ${labels.map((l, k) => `${k + 1}. ${l}`).join(' | ')}`);
        const r = activeRoutine(s);
        const before = stepsDone(r, date, h);
        const completed = i.completed !== undefined ? Boolean(i.completed) : !before.includes(label);
        const after = labels.filter(l => (l === label ? completed : before.includes(l)));
        let state = withActiveRoutine(s, (x) => ({ descChecks: withStepsDone(x, date, h.id, after) }));
        state = moveLinkedCounters(state, h, before, after, date, ctx);
        const allDone = after.length === labels.length;
        const wasDone = (r.dailyLogs as Record<string, Record<string, unknown>> | undefined)?.[date]?.[h.id] === true;
        if (allDone !== wasDone) state = withActiveRoutine(state, (x) => setHabitsDone(x, date, [h.id], allDone, { keepSteps: true, late: allDone && date < today, at: nowIso(ctx) }));
        return { state, result: { success: true, habitName: h.name, date, step: label, completed, habitDone: allDone, stepsDone: after.length, stepsTotal: labels.length,
            message: `${completed ? 'Ticked' : 'Unticked'} '${label}' in '${h.name}' (${after.length}/${labels.length})${allDone !== wasDone ? `; habit ${allDone ? 'done' : 'not done'}` : ''}.` } };
    }
} satisfies Record<string, SharedTool>;
