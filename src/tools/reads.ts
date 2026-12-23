/** Read tools for an AI's overview, written once (Phase 4; the MCP's handlers were the reference, plus the app's extras). */
import type { Habit, TemplateBlock } from '../types/routine.ts';
import type { WhatchadoinState } from '../types/schema.ts';
import { getAllWalletGoals, parseDuration, walletTotal } from '../utils.ts';
import { doneTimeOf, dueOn, habitsOf } from '../utils/dailyGist.ts';
import { getTargetForDate } from '../utils/counterModel.ts';
import { counterInRoutine, counterPeriodActive, rolloverScoped } from '../utils/counterScope.ts';
import { todayYmd } from '../utils/localDate.ts';
import { DAYS_OF_WEEK, formatMinutesToTime, normalizeDayMapping, normalizeDayName, parseTimeStringToMinutes } from '../utils/time.ts';
import { activeRoutine, type SharedTool } from './common.ts';
import { collectionName, quoteOfTheDay } from '../utils/quotes.ts';

export const startOf = (b: { startTime: unknown }) => (typeof b.startTime === 'number' ? b.startTime : parseTimeStringToMinutes(b.startTime as string));
export const blockMinutes = (b: { duration: unknown }) => (typeof b.duration === 'number' ? b.duration : parseDuration(b.duration as string));
export const habitMinutes = (h: Habit) => (typeof h.duration === 'number' ? h.duration : parseDuration((h.duration || h.time || '15m') as string));
const ids = (...v: unknown[]) => [...new Set(v.flatMap((x) => (Array.isArray(x) ? x : x ? [x] : [])).map(String))];

function blockView(b: TemplateBlock) {
    const s = startOf(b);
    const d = blockMinutes(b);
    return { id: b.id, name: b.name, habitId: b.habitId, startTime: s, timeFormatted: formatMinutesToTime(s), duration: d, endTimeFormatted: formatMinutesToTime(s + d), color: b.color, isPublic: Boolean(b.isPublic) };
}

/** The app's wallet total (D144, one rule): a Public Mode caller already gets a public-only state. */
const walletRemaining = (s: WhatchadoinState) => walletTotal(getAllWalletGoals(s.goals.life, activeRoutine(s).routineGoals, s.goals.money));

export const readTools = {
    read_state: (s, _i = {}, ctx = {}) => {
        const active = activeRoutine(s);
        const today = ctx.today ?? todayYmd();
        const pub = <T extends { isPublic?: unknown }>(x: T) => ({ ...x, isPublic: Boolean(x.isPublic) });
        return {
            result: {
                coins: s.coins,
                currency: s.settings.currency,
                lifeAreas: s.settings.lifeAreas ?? [],
                goalRescan: s.settings.goalRescan ?? { doNotReAdd: [], added: [] },
                routines: s.routines.map((r) => ({ id: r.id, name: r.name, start: r.start, end: r.end, isActive: r.id === active.id, ...(r.archivedAt ? { archivedAt: r.archivedAt } : {}) })),
                activeRoutine: { id: active.id, name: active.name, start: active.start, end: active.end, activeTemplateId: active.activeTemplateId },
                templates: (active.templates || []).map((t) => ({ id: t.id, name: t.name, blocksCount: (t.blocks || []).length, blocks: (t.blocks || []).map(blockView) })),
                dayMapping: normalizeDayMapping(active.dayMapping as Record<string, string>),
                habits: habitsOf(active).map((h) => {
                    const d = habitMinutes(h);
                    // when it was ticked today (D150); the full history stays in the file, not in every read (tokens)
                    const doneAt = active.dailyLogs?.[today]?.[h.id] === true ? doneTimeOf(active, today, h.id) : undefined;
                    return { id: h.id, name: h.name, desc: h.desc || '', duration: d, time: h.time || `${d}m`, type: h.type || 'daily', color: h.color || undefined, areaId: h.areaId, routineGoalIds: ids(h.routineGoalIds, h.routineGoalId), lifeGoalIds: ids(h.lifeGoalIds), moneyGoalIds: ids(h.moneyGoalIds), isPublic: Boolean(h.isPublic), ...(doneAt ? { doneAt } : {}) };
                }),
                lifeGoals: s.goals.life.map(pub),
                routineGoals: (active.routineGoals || []).map(pub),
                moneyGoals: s.goals.money.map(pub),
                quickTasks: s.tasks.quick.map(pub),
                counters: s.counters,
                walletTotalRemaining: walletRemaining(s),
                dailyLogs: active.dailyLogs || {},
                quoteCollections: s.quoteCollections,
                quotes: s.quotes.map((q) => ({ ...q, collection: collectionName(s.quoteCollections, q), isPublic: Boolean(q.isPublic) }))
            }
        };
    },

    /** The week (or one `day`): each day's template and blocks in time order; an unmapped day shows the active template. */
    read_schedule: (s, i = {}) => {
        const active = activeRoutine(s);
        const templates = active.templates || [];
        const mapping = normalizeDayMapping(active.dayMapping as Record<string, string>);
        const one = i.day !== undefined ? normalizeDayName(i.day) : null;
        if (i.day !== undefined && !one) throw new Error(`Invalid day '${i.day}'.`);
        const scheduleByDay = Object.fromEntries((one ? [one] : DAYS_OF_WEEK).map((day) => {
            const t = templates.find((x) => x.id === mapping[day]) || templates.find((x) => x.id === active.activeTemplateId) || templates[0];
            return [day, { templateId: t?.id || null, templateName: t?.name || 'Unassigned', blocks: (t?.blocks || []).map(blockView).sort((a, b) => a.startTime - b.startTime) }];
        }));
        return {
            result: {
                routineName: active.name,
                scheduleByDay,
                allTemplates: templates.map((t) => ({ id: t.id, name: t.name, blocksCount: (t.blocks || []).length, assignedDays: DAYS_OF_WEEK.filter((d) => mapping[d] === t.id) })),
                habitBank: habitsOf(active).map((h) => ({ id: h.id, name: h.name, durationMinutes: habitMinutes(h), type: h.type || 'daily' })),
                routineGoals: (active.routineGoals || []).map((g) => ({ id: g.id, name: g.name, color: g.color, completed: Boolean(g.completed) }))
            }
        };
    },

    /** A one-shot briefing: habits due that day (done/pending), open tasks, counters vs targets, a quote of the day. */
    get_daily_summary: (s, i = {}, ctx = {}) => {
        const today = ctx.today ?? todayYmd();
        const date = i.date || today;
        const active = activeRoutine(s);
        const due = habitsOf(active).filter((h) => dueOn(h, active, date));
        const logs = (active.dailyLogs as Record<string, Record<string, boolean>> | undefined)?.[date] || {};
        const progress = (active.habitProgress as Record<string, Record<string, { current?: number }>> | undefined)?.[date] || {};
        const completed = due.filter((h) => logs[h.id] === true).map((h) => h.name);
        // every habit ticked that day (due or extra) in the order it was ticked, with its time (D150)
        const doneOrder = habitsOf(active).filter((h) => logs[h.id] === true).flatMap((h) => { const at = doneTimeOf(active, date, h.id); return at ? [{ name: h.name, ...at }] : []; })
            .sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso));
        const pending = due.filter((h) => logs[h.id] !== true).map((h) => ({ name: h.name, remainingMinutes: Math.max(0, habitMinutes(h) - (progress[h.id]?.current || 0)) }));
        const tasks = s.tasks.quick.filter((t) => !t.completed).map((t) => t.name);
        // D107: the active routine's counters (life + its own); a routine counter off its days has no target today
        const counters = s.counters.filter((c0) => counterInRoutine(c0, active.id)).map((c0) => {
            const c = rolloverScoped(c0, today, s.routines);
            const target = counterPeriodActive(c, s.routines, today) ? getTargetForDate(c, today) : 0;
            return { name: c.name, todayCount: c.todayCount || 0, targetCount: target, met: (c.todayCount || 0) >= target };
        });
        // the Daily Gist's quote of the day (D134): the same one all day, so a briefing read twice does not change
        const q = quoteOfTheDay(s.quotes, date);
        const rate = due.length ? Math.round((completed.length / due.length) * 100) : 100;
        return {
            result: {
                date, activeRoutine: active.name,
                habits: { total: due.length, completedCount: completed.length, pendingCount: pending.length, completionRate: `${rate}%`, completed, pending, doneOrder },
                pendingQuickTasks: { count: tasks.length, tasks: tasks.slice(0, 10) },
                counters,
                quote: q?.text ? `"${q.text}" - ${q.author || 'Anonymous'}` : undefined
            }
        };
    }
} satisfies Record<string, SharedTool>;
