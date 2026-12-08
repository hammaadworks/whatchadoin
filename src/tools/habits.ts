/**
 * Habit tools, written once (Phase 4; the MCP's handlers were the reference). Habits live in the active routine as a
 * list (or the old {daily, weekly} shape). A new habit's colour is Auto (follows its goal or area) unless one is chosen,
 * like the app's form (his pick 2026-12-07).
 */
import type { Habit, Routine } from '../types/routine.ts';
import type { WhatchadoinState } from '../types/schema.ts';
import { parseDuration } from '../utils.ts';
import { habitsOf, setHabitDone } from '../utils/dailyGist.ts';
import { parseTags } from '../utils/habitTags.ts';
import { todayYmd } from '../utils/localDate.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { startsPublic } from '../utils/publicItems.ts';
import { DAYS_OF_WEEK } from '../utils/time.ts';
import { activeRoutine, deduped, findExisting, newId, normName, pickName, withActiveRoutine, type Inputs, type SharedTool } from './common.ts';
import { applyColourChoice } from './lifeAreas.ts';

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const LINK_KEYS = ['linkedRoutineGoalId', 'routineGoalId', 'routineGoalIds', 'linkedRoutineGoalIds', 'linkedLifeGoalId', 'lifeGoalId', 'lifeGoalIds', 'linkedLifeGoalIds', 'linkedMoneyGoalId', 'moneyGoalId', 'moneyGoalIds', 'linkedMoneyGoalIds'];

function idList(...vals: unknown[]): string[] {
    return [...new Set(vals.flatMap((v) => (Array.isArray(v) ? v : v ? [v] : [])).filter(Boolean).map(String))];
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
            else delete h.trackTime; // off (the default, D100) is stored as absent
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
        return { state: replaceHabit(s, h, null), result: { success: true, habit: h, message: `Deleted habit '${h.name}'.` } };
    },

    /** Ticks or unticks a habit for a day; flips when `completed` is not given. */
    toggle_habit_log: (s, i, ctx = {}) => {
        const date = i.date || ctx.today || todayYmd();
        const h = habitRef(s, i);
        const logs = activeRoutine(s).dailyLogs as Record<string, Record<string, unknown>> | undefined;
        const completed = i.completed !== undefined ? Boolean(i.completed) : !logs?.[date]?.[h.id];
        return { state: withActiveRoutine(s, (r) => setHabitDone(r, date, h.id, completed)), result: { success: true, habitName: h.name, date, completed, message: `Habit '${h.name}' marked ${completed ? 'completed' : 'incomplete'} on ${date}.` } };
    }
} satisfies Record<string, SharedTool>;
