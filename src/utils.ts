import type { CSSProperties } from 'react';
import type {Habit, HabitBundle, QuickTask, Routine, RoutineGoal, Template, TemplateBlock, TemplateSubBlock} from './types/routine';
import type {LifeGoal, MoneyGoal, WalletGoal} from './types/goals';
import type {MemosState} from './types/schema';

export function parseDuration(val: string | number | null | undefined): number {
    if (val === undefined || val === null || val === '') return 0;
    const str = String(val).toLowerCase().trim();

    // Support for 'h' and 'm' suffixes
    if (str.includes(':')) {
        const parts = str.split(':');
        const h = parseInt(parts[0] || "0", 10) || 0;
        const m = parseInt(parts[1] || "0", 10) || 0;
        return (h * 60) + m;
    }
    if (str.includes('h')) {
        const v = parseFloat(str);
        return isNaN(v) ? 0 : Math.round(v * 60);
    }
    if (str.includes('m')) {
        const v = parseInt(str, 10);
        return isNaN(v) ? 0 : v;
    }

    // The custom duration logic
    if (str.includes('.') || str.includes(',')) {
        const parts = str.split(/[.,]/);
        const hrs = parseInt(parts[0] || "0", 10) || 0;
        const minsStr = parts[1] || '';
        let mins = 0;

        if (minsStr.length === 1) {
            mins = (parseInt(minsStr, 10) * 10) || 0;
        } else if (minsStr.length >= 2) {
            mins = parseInt(minsStr.slice(0, 2), 10) || 0;
        }

        // anything >.59 = full hour (60 mins)
        if (mins > 59) mins = 60;

        return (hrs * 60) + mins;
    }

    // Pure number
    return parseInt(str, 10) || 0;
}


export function getAllGoalsForMention(routineGoals: RoutineGoal[] | null | undefined, habits: Habit[] | null | undefined, lifeGoals: LifeGoal[] | null | undefined, mentionQuery: string | null | undefined, moneyGoals?: MoneyGoal[] | null | undefined, tasks?: QuickTask[] | null | undefined): {
    allGoals: Array<Record<string, unknown> & { name: string; type: string }>;
    filteredGoals: Array<Record<string, unknown> & { name: string; type: string }>
} {
    const allGoals: Array<Record<string, unknown> & {
        name: string; type: string
    }> = [...(Array.isArray(routineGoals) ? routineGoals : []).map((g) => ({
        ...g, name: g.name || '', type: 'Routine Goal'
    })), ...(Array.isArray(habits) ? habits : []).map((g) => ({
        ...g, name: g.name || '', type: 'Habit'
    })), ...(Array.isArray(lifeGoals) ? lifeGoals : []).map((g) => ({
        ...g, name: g.name || '', type: 'Life Goal'
    })), ...(Array.isArray(moneyGoals) ? moneyGoals : []).map((g) => ({
        ...g, name: g.name || '', type: 'Money Goal'
    })), ...(Array.isArray(tasks) ? tasks : []).map((g) => ({
        ...g, name: (g.text || (g as { name?: string }).name || '') as string, type: 'Task'
    }))];
    const query = (mentionQuery || '').toLowerCase();
    const filteredGoals = allGoals.filter((g) => (g.name || '').toLowerCase().includes(query));
    return {allGoals, filteredGoals};
}

export function sanitizeEntity<T = Record<string, unknown>>(item: unknown): T {
    if (!item || typeof item !== 'object') return item as T;
    const clean = {...(item as Record<string, unknown>)};
    if (!clean['name']) {
        clean['name'] = clean['text'] || clean['task'] || clean['title'] || '';
    }
    delete clean['text'];
    delete clean['task'];
    delete clean['title'];
    return clean as unknown as T;
}

export function sanitizeEntities<T = Record<string, unknown>>(items: unknown[]): T[] {
    if (!Array.isArray(items)) return [];
    return items.map((item) => sanitizeEntity<T>(item));
}

/**
 * The state's memos. Saved under the key 'plans' for now; 'memos' is read too, so the later key rename
 * (tasks/open/2026-12-02_memo-state-key-rename.md) cannot break a build that already has this reader.
 */
export function memosOf(raw: any): any {
    return raw?.plans ?? raw?.memos;
}

export function normalizeMemos(raw: any): MemosState {
    const m = memosOf(raw) || {};
    return {
        byRoutine: m.byRoutine || {},
        foldersByRoutine: m.foldersByRoutine || {},
        lifePlans: Array.isArray(m.lifePlans) ? m.lifePlans : Array.isArray(m.lifeMemos) ? m.lifeMemos : [],
        lifeFolders: Array.isArray(m.lifeFolders) ? m.lifeFolders : []
    };
}

export function sanitizeRoutine(routine: unknown): Routine {
    if (!routine || typeof routine !== 'object') return routine as Routine;
    const clean = {...(routine as Routine)};
    if (Array.isArray(clean.routineGoals)) {
        clean.routineGoals = clean.routineGoals.map((g) => sanitizeEntity<RoutineGoal>(g));
    }
    if (Array.isArray(clean.habits)) {
        clean.habits = clean.habits.map((h) => sanitizeEntity<Habit>(h));
    } else if (clean.habits && typeof clean.habits === 'object') {
        const habitObj = clean.habits as { daily?: Habit[]; weekly?: Habit[] };
        if (Array.isArray(habitObj.daily)) {
            habitObj.daily = habitObj.daily.map((h) => sanitizeEntity<Habit>(h));
        }
        if (Array.isArray(habitObj.weekly)) {
            habitObj.weekly = habitObj.weekly.map((h) => sanitizeEntity<Habit>(h));
        }
    }
    if (Array.isArray(clean.templates)) {
        clean.templates = clean.templates.map((t) => {
            if (!t || !Array.isArray(t.blocks)) return t;
            return {
                ...t, blocks: t.blocks.map((b) => {
                    const cleanB = {...b} as Record<string, unknown>;
                    if (!cleanB['name'] && cleanB['task']) {
                        cleanB['name'] = cleanB['task'];
                    }
                    delete cleanB['task'];
                    delete cleanB['text'];
                    delete cleanB['title'];
                    if (cleanB['isBundle'] && Array.isArray(cleanB['subBlocks'])) {
                        cleanB['subBlocks'] = (cleanB['subBlocks'] as any[]).map(sub => ({
                            id: String(sub.id || ''),
                            habitId: String(sub.habitId || ''),
                            name: String(sub.name || ''),
                            duration: Number(sub.duration) || 0,
                            color: sub.color ? String(sub.color) : undefined,
                            startTimeOffset: Number(sub.startTimeOffset) || 0,
                            isPublic: sub.isPublic ?? undefined
                        }));
                    }
                    return cleanB as unknown as typeof b;
                })
            };
        });
    }
    if (Array.isArray(clean.habitBundles)) {
        clean.habitBundles = clean.habitBundles.map(bundle => ({
            id: String(bundle.id || `bundle-${Date.now()}`),
            name: String(bundle.name || 'Untitled Bundle'),
            desc: bundle.desc ? String(bundle.desc) : undefined,
            color: bundle.color ? String(bundle.color) : undefined,
            items: Array.isArray(bundle.items) ? bundle.items.map(item => ({
                id: String(item.id || `item-${Date.now()}`),
                habitId: String(item.habitId || ''),
                name: String(item.name || ''),
                duration: Number(item.duration) || 0,
                color: item.color ? String(item.color) : undefined,
                isPublic: item.isPublic ?? undefined
            })) : []
        }));
    }
    if (clean.timeLogs && typeof clean.timeLogs === 'object') {
        clean.timeLogs = {...clean.timeLogs};
    } else if (!clean.timeLogs) {
        clean.timeLogs = {};
    }
    return clean;
}

export function sanitizeAllStorage(): void {
    if (typeof localStorage === 'undefined') return;

    // 1. Routines
    const routinesRaw = localStorage.getItem('whatchadoin_routines');
    if (routinesRaw) {
        try {
            const parsed = JSON.parse(routinesRaw);
            if (Array.isArray(parsed)) {
                const cleaned = parsed.map(sanitizeRoutine);
                const newRaw = JSON.stringify(cleaned);
                if (newRaw !== routinesRaw) {
                    localStorage.setItem('whatchadoin_routines', newRaw);
                }
            }
        } catch (e) {
            console.error('Failed to sanitize routines in storage', e);
        }
    }

    // 2. Life Goals
    const lifeRaw = localStorage.getItem('whatchadoin_life_goals');
    if (lifeRaw) {
        try {
            const parsed = JSON.parse(lifeRaw);
            if (Array.isArray(parsed)) {
                const cleaned = sanitizeEntities<LifeGoal>(parsed);
                const newRaw = JSON.stringify(cleaned);
                if (newRaw !== lifeRaw) {
                    localStorage.setItem('whatchadoin_life_goals', newRaw);
                }
            }
        } catch (e) {
            console.error('Failed to sanitize life goals in storage', e);
        }
    }

    // 3. Money Goals
    const moneyRaw = localStorage.getItem('whatchadoin_money_goals');
    if (moneyRaw) {
        try {
            const parsed = JSON.parse(moneyRaw);
            if (Array.isArray(parsed)) {
                const cleaned = sanitizeEntities<MoneyGoal>(parsed);
                const newRaw = JSON.stringify(cleaned);
                if (newRaw !== moneyRaw) {
                    localStorage.setItem('whatchadoin_money_goals', newRaw);
                }
            }
        } catch (e) {
            console.error('Failed to sanitize money goals in storage', e);
        }
    }

    // 4. Quick Tasks
    const tasksRaw = localStorage.getItem('whatchadoin_quick_tasks');
    if (tasksRaw) {
        try {
            const parsed = JSON.parse(tasksRaw);
            if (Array.isArray(parsed)) {
                const cleaned = sanitizeEntities<QuickTask>(parsed);
                const newRaw = JSON.stringify(cleaned);
                if (newRaw !== tasksRaw) {
                    localStorage.setItem('whatchadoin_quick_tasks', newRaw);
                }
            }
        } catch (e) {
            console.error('Failed to sanitize quick tasks in storage', e);
        }
    }

    // 5. Memos (Life and Routine memos)
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('whatchadoin_memos_') || key === 'whatchadoin_life_memos') && !key.startsWith('whatchadoin_memos_folders_')) {
            const raw = localStorage.getItem(key);
            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) {
                        const cleaned = sanitizeEntities(parsed);
                        const newRaw = JSON.stringify(cleaned);
                        if (newRaw !== raw) {
                            localStorage.setItem(key, newRaw);
                        }
                    }
                } catch (e) {
                    console.error(`Failed to sanitize memos for key ${key}`, e);
                }
            }
        }
    }

    // 6. Milestones
    const milestonesRaw = localStorage.getItem('whatchadoin_milestones');
    if (milestonesRaw) {
        try {
            const parsed = JSON.parse(milestonesRaw);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
                const cleaned: Record<string, string> = {};
                for (const k in parsed) {
                    if (typeof parsed[k] === 'string' && parsed[k].trim()) {
                        cleaned[k] = parsed[k];
                    }
                }
                const newRaw = JSON.stringify(cleaned);
                if (newRaw !== milestonesRaw) {
                    localStorage.setItem('whatchadoin_milestones', newRaw);
                }
            }
        } catch (e) {
            console.error('Failed to sanitize milestones in storage', e);
        }
    }

    // 7. Counters (Validate schema, preserve backlog, prevent corrupted/malformed items)
    const countersRaw = localStorage.getItem('whatchadoin_counters');
    if (countersRaw) {
        try {
            const parsed = JSON.parse(countersRaw);
            if (Array.isArray(parsed)) {
                const cleaned = parsed
                    .filter((c: any) => c && typeof c === 'object' && typeof c.id === 'string' && typeof c.name === 'string')
                    .map((c: any) => ({
                        ...c,
                        name: c.name.trim(),
                        cadence: c.cadence === 'weekly' ? 'weekly' : c.cadence === 'total' ? 'total' : 'daily',
                        targetCount: typeof c.targetCount === 'number' && !isNaN(c.targetCount) ? c.targetCount : 1,
                        targetHistory: Array.isArray(c.targetHistory) ? c.targetHistory : [],
                        backlog: c.cadence === 'total' ? 0 : (typeof c.backlog === 'number' && !isNaN(c.backlog) ? c.backlog : 0),
                        todayCount: typeof c.todayCount === 'number' && !isNaN(c.todayCount) ? c.todayCount : 0,
                        lastActiveDate: typeof c.lastActiveDate === 'string' ? c.lastActiveDate : '',
                        pastDaysCount: typeof c.pastDaysCount === 'number' && !isNaN(c.pastDaysCount) ? c.pastDaysCount : 0,
                        pastTotalDid: typeof c.pastTotalDid === 'number' && !isNaN(c.pastTotalDid) ? c.pastTotalDid : 0,
                        todayEvents: Array.isArray(c.todayEvents) ? c.todayEvents : []
                    }));
                const newRaw = JSON.stringify(cleaned);
                if (newRaw !== countersRaw) {
                    localStorage.setItem('whatchadoin_counters', newRaw);
                }
            }
        } catch (e) {
            console.error('Failed to sanitize counters in storage', e);
        }
    }
}

export function getAllWalletGoals(lifeGoals: LifeGoal[] | null | undefined, routineGoals: RoutineGoal[] | null | undefined, moneyGoals: MoneyGoal[] | null | undefined): WalletGoal[] {
    return [...(Array.isArray(lifeGoals) ? lifeGoals : []).map((g) => ({
        ...g, category: 'Life' as const, type: 'life' as const
    })), ...(Array.isArray(routineGoals) ? routineGoals : []).map((g) => ({
        ...g, category: 'Routine' as const, type: 'routine' as const
    })), ...(Array.isArray(moneyGoals) ? moneyGoals : []).map((g) => ({
        ...g, category: 'Money' as const, type: 'money' as const
    }))]
        .filter((g) => typeof g.cost === 'number' && g.cost > 0)
        .sort((a, b) => (b.cost || 0) - (a.cost || 0));
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
    const defaultRgb = {r: 255, g: 255, b: 255};
    if (!hex || typeof hex !== 'string') return defaultRgb;
    const h = hex.startsWith('#') ? hex : '#' + hex;
    const r = parseInt(h.slice(1, 3), 16);
    const g = parseInt(h.slice(3, 5), 16);
    const b = parseInt(h.slice(5, 7), 16);
    return {r: isNaN(r) ? 255 : r, g: isNaN(g) ? 255 : g, b: isNaN(b) ? 255 : b};
}

export function getGoalColor(goal: {
    color?: string;
    routineGoalId?: string;
    routineGoalIds?: string[];
    lifeGoalId?: string;
    lifeGoalIds?: string[];
    moneyGoalId?: string;
    moneyGoalIds?: string[]
}, routineGoals: RoutineGoal[] | null | undefined, lifeGoals: LifeGoal[] | null | undefined, moneyGoals?: MoneyGoal[] | null | undefined): string[] {
    if (goal.color) {
        return [goal.color];
    }

    const colors: string[] = [];

    const rIds = Array.isArray(goal.routineGoalIds) ? goal.routineGoalIds : (goal.routineGoalId ? [goal.routineGoalId] : []);
    const lIds = Array.isArray(goal.lifeGoalIds) ? goal.lifeGoalIds : (goal.lifeGoalId ? [goal.lifeGoalId] : []);
    const mIds = Array.isArray(goal.moneyGoalIds) ? goal.moneyGoalIds : (goal.moneyGoalId ? [goal.moneyGoalId] : []);

    if (routineGoals) {
        rIds.forEach((id: string) => {
            const rg = routineGoals.find((sg) => sg.id === id);
            if (rg && rg.color) colors.push(rg.color);
        });
    }

    if (lifeGoals) {
        lIds.forEach((id: string) => {
            const lg = lifeGoals.find((item) => item.id === id);
            if (lg && lg.color) colors.push(lg.color);
        });
    }

    if (moneyGoals) {
        mIds.forEach((id: string) => {
            const mg = moneyGoals.find((item) => item.id === id);
            if (mg && mg.color) colors.push(mg.color);
        });
    }

    if (colors.length > 0) {
        return Array.from(new Set(colors));
    }

    return ['#ffffff'];
}

export function sortHabits<T extends {
    time?: string | number; completed?: boolean
}>(habitsList: T[] | null | undefined): T[] {
    return [...(habitsList || [])].sort((a, b) => {
        const hasTimeA = !!a.time;
        const hasTimeB = !!b.time;
        if (hasTimeA !== hasTimeB) return hasTimeA ? 1 : -1;
        if (hasTimeA && hasTimeB) {
            const durA = parseDuration(a.time);
            const durB = parseDuration(b.time);
            if (durA !== durB) return durA - durB;
        }
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return 0;
    });
}

/**
 * Row style for a coloured list item. Paper look: a flat row with a hairline underneath; the
 * item's colour travels as --card-color and shows up as a small leading dot (see .item-card in index.css).
 */
export function getCardBgStyle(hexColors: string[] | string | null | undefined, _hasColorExplicit = false): CSSProperties {
    // '#ffffff' is getGoalColor's "no colour" fallback: no colour means no dot, not a white one.
    const colors = (Array.isArray(hexColors) ? hexColors : (hexColors ? [hexColors] : [])).filter((c) => c.toLowerCase() !== '#ffffff');
    return {
        ...(colors[0] ? {'--card-color': colors[0]} : {}),
        background: 'transparent',
        border: 'none',
        borderBottom: '1px solid var(--hairline)',
        borderRadius: 0,
        boxShadow: 'none',
    } as CSSProperties;
}

export async function copyToClipboard(text: string): Promise<boolean> {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (err) {
            console.warn('navigator.clipboard.writeText failed, falling back to execCommand', err);
        }
    }

    // Fallback for mobile and non-secure contexts
    const textArea = document.createElement("textarea");
    textArea.value = text;

    // Avoid scrolling to bottom
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.position = "fixed";

    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();

    let successful = false;
    try {
        successful = document.execCommand('copy');
    } catch (err) {
        console.error('Fallback: Oops, unable to copy', err);
    } finally {
        document.body.removeChild(textArea);
    }
    return successful;
}

export function extractTimestamp(idOrDate?: string | number): number | null {
    if (!idOrDate) return null;
    if (typeof idOrDate === 'number') return idOrDate;

    const parsedDate = new Date(idOrDate).getTime();
    if (!isNaN(parsedDate) && parsedDate > 946684800000) {
        return parsedDate;
    }

    const match = String(idOrDate).match(/(?:lg|mg|rg|task)-(\d{10,13})/);
    if (match && match[1]) {
        const ts = parseInt(match[1], 10);
        if (!isNaN(ts) && ts > 946684800000) {
            return ts;
        }
    }
    return null;
}

export function formatCompactDuration(createdAt?: string | number, completedAt?: string | number, isCompleted?: boolean, id?: string): {
    formatted: string; fullText: string; isCompleted: boolean
} | null {
    let startMs = extractTimestamp(createdAt);
    if (!startMs && id) {
        startMs = extractTimestamp(id);
    }
    if (!startMs) return null;

    const completedMs = extractTimestamp(completedAt);
    const endMs = (isCompleted || completedMs) ? (completedMs || Date.now()) : Date.now();

    const diffMs = Math.max(0, endMs - startMs);
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffMs / (1000 * 60));
    const diffHr = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const diffWeeks = Math.floor(diffDays / 7);
    const diffMonths = Math.floor(diffDays / 30.4375);

    const startDateStr = new Date(startMs).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric'
    });
    const endDateStr = completedMs ? new Date(completedMs).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric'
    }) : '';

    const formatted = (() => {
        if (diffSec < 60) return `${diffSec}s`;
        if (diffMin < 60) return `${Math.ceil(diffMs / (1000 * 60))}m`;
        if (diffHr < 24) return `${diffHr}h`;
        if (diffDays < 14) return `${diffDays}d`;
        if (diffDays < 60) return `${diffWeeks}w`;
        return `${diffMonths}M`;
    })();

    const completedState = !!(isCompleted || completedMs);
    const fullText = completedState
        ? (endDateStr ? `Achieved on ${endDateStr} (Took ${formatted}, dreamt on ${startDateStr})` : `Achieved (Took ${formatted}, dreamt on ${startDateStr})`)
        : `Dreamt on ${startDateStr} (${formatted} ago)`;

    return {formatted, fullText, isCompleted: completedState};
}

/**
 * Normalizes markdown text by collapsing consecutive empty lines between list items into single newlines,
 * preventing severed list blocks and excessive spacing.
 */
export function normalizeListNewlines(content: string): string {
    if (!content) return '';
    let prev = '';
    let current = content;
    while (prev !== current) {
        prev = current;
        current = current
            .replace(/(^|\n)(\s*[-*+]\s+[^\n]+)\n[ \t]*\n+(\s*[-*+]\s+)/g, '$1$2\n$3')
            .replace(/(^|\n)(\s*\d+\.\s+[^\n]+)\n[ \t]*\n+(\s*\d+\.\s+)/g, '$1$2\n$3');
    }
    return current;
}


export const calcDurationMinutes = (start: string, end: string) => {
    if (!start || !end) return 0;
    const [h1 = 0, m1 = 0] = start.split(':').map(Number);
    const [h2 = 0, m2 = 0] = end.split(':').map(Number);
    if (isNaN(h1) || isNaN(m1) || isNaN(h2) || isNaN(m2)) return 0;
    let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
    if (diff < 0) diff += 24 * 60;
    return diff;
};

export const formatDuration = (mins: number) => {
    if (mins <= 0) return '0m';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
};

export const formatTime12h = (time24: string) => {
    if (!time24) return '';
    const [hStr = '0', mStr = '00'] = time24.split(':');
    let h = parseInt(hStr, 10);
    const m = mStr || '00';
    if (isNaN(h)) return time24;
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
    return `${h}:${m} ${ampm}`;
};

export interface EffectiveHabitBlock {
    id: string;
    name: string;
    startTime: number;
    duration: number;
    routineGoalId?: string;
    color?: string;
    bundleId?: string;
    bundleName?: string;
    isPublic?: boolean;
    isBundleChild?: boolean;
}

/** A bundle laid out back to back: its sub-blocks (offsets from the block start) and total minutes. One builder for every place that places a bundle. */
export function bundleSubBlocks(bundle: HabitBundle): { subBlocks: TemplateSubBlock[]; duration: number } {
    let offset = 0;
    const subBlocks = (bundle.items || []).map((item) => {
        const dur = Number(item.duration) || 0;
        const sub: TemplateSubBlock = {
            id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            habitId: item.habitId,
            name: item.name,
            duration: dur,
            color: item.color,
            startTimeOffset: offset,
            isPublic: item.isPublic
        };
        offset += dur;
        return sub;
    });
    return { subBlocks, duration: offset };
}

/**
 * Keeps templates true to their bundles (bundle blocks hold a copy of the items).
 * Edited bundle: its blocks get the new items, name and length, at the same start time.
 * Deleted bundle (`bundle` null): its blocks become plain habit blocks, so the day keeps its plan.
 */
export function syncBundleBlocks(templates: Template[], bundleId: string, bundle: HabitBundle | null): Template[] {
    return templates.map((t) => {
        if (!(t.blocks || []).some((b) => b.isBundle && b.bundleId === bundleId)) return t;
        const blocks = (t.blocks || []).flatMap((b): TemplateBlock[] => {
            if (!(b.isBundle && b.bundleId === bundleId)) return [b];
            if (bundle) {
                const { subBlocks, duration } = bundleSubBlocks(bundle);
                return subBlocks.length ? [{ ...b, name: bundle.name, color: bundle.color || b.color, duration, subBlocks }] : [];
            }
            return (b.subBlocks || []).map((sub) => ({
                id: `${b.id}-${sub.id}`, name: sub.name, startTime: b.startTime + (sub.startTimeOffset || 0),
                duration: sub.duration, color: sub.color || b.color, routineGoalId: sub.habitId, isPublic: sub.isPublic ?? b.isPublic
            }));
        });
        return { ...t, blocks };
    });
}

export function getEffectiveHabitBlocks(blocks: TemplateBlock[]): EffectiveHabitBlock[] {
    const result: EffectiveHabitBlock[] = [];
    (blocks || []).forEach(b => {
        if (b.isBundle && Array.isArray(b.subBlocks) && b.subBlocks.length > 0) {
            b.subBlocks.forEach(sub => {
                result.push({
                    id: `${b.id}-${sub.id}`,
                    name: sub.name,
                    startTime: b.startTime + (sub.startTimeOffset || 0),
                    duration: sub.duration,
                    routineGoalId: sub.habitId,
                    color: sub.color || b.color,
                    bundleId: b.bundleId,
                    bundleName: b.name,
                    isPublic: sub.isPublic ?? b.isPublic,
                    isBundleChild: true
                });
            });
        } else {
            result.push({
                id: b.id,
                name: b.name,
                startTime: b.startTime,
                duration: b.duration,
                routineGoalId: b.routineGoalId,
                color: b.color,
                isPublic: b.isPublic
            });
        }
    });
    return result;
}

/**
 * Calculates total duration of a bundle in minutes.
 */
export function getBundleTotalDuration(bundle: { items: Array<{ duration: number }> } | null | undefined): number {
    if (!bundle || !Array.isArray(bundle.items)) return 0;
    return bundle.items.reduce((acc, item) => acc + (Number(item.duration) || 0), 0);
}

/**
 * Checks if a bundle is completed for an effective date based on its sub-habits.
 * In accordance with requirements:
 * If all habits in the bundle are marked completed -> bundle is completed.
 */
export function isBundleCompleted(
    bundle: { items: Array<{ habitId: string }> },
    dailyLogs: Record<string, Record<string, boolean>> | undefined,
    effectiveDate: string | null | undefined,
    habits: any[]
): boolean {
    if (!bundle || !Array.isArray(bundle.items) || bundle.items.length === 0) return false;
    return bundle.items.every(item => {
        if (effectiveDate && dailyLogs && dailyLogs[effectiveDate]) {
            return !!dailyLogs[effectiveDate][item.habitId];
        }
        const found = habits.find(h => h.id === item.habitId);
        return found ? !!found.completed : false;
    });
}

/**
 * Computes public visibility for a bundle according to the rule:
 * - all habits private -> bundle is private
 * - all habits public -> bundle is public
 * - some private, some public -> bundle container is public (private sub-habits will be hidden)
 */
export function getBundleVisibility(
    bundle: { items: Array<{ habitId: string; isPublic?: boolean; name?: string }> },
    habits: any[]
): { isContainerPublic: boolean; allPublic: boolean; allPrivate: boolean } {
    if (!bundle || !Array.isArray(bundle.items) || bundle.items.length === 0) {
        return { isContainerPublic: true, allPublic: true, allPrivate: false };
    }
    const habitMap = new Map((habits || []).map(h => [h.id, h]));
    let publicCount = 0;
    let privateCount = 0;
    bundle.items.forEach(item => {
        const h = habitMap.get(item.habitId);
        const isPub = (h && (h.isPublic || (h.name || '').includes('[public]'))) ?? (item.isPublic || (item.name || '').includes('[public]'));
        if (isPub) publicCount++;
        else privateCount++;
    });
    const allPrivate = publicCount === 0;
    const allPublic = privateCount === 0;
    return {
        isContainerPublic: !allPrivate,
        allPublic,
        allPrivate
    };
}
