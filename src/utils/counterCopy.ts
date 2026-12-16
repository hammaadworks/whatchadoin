/**
 * The words counters show, shared by the Counters pane and the Daily Gist (his ask 2026-12-13: copy so plain that
 * nobody gets confused).
 */
import type {CounterCadence, CounterItem} from '../types/counter';
import {beatStatus, measureOf} from './counterModel';

const PERIOD: Partial<Record<CounterCadence, [string, string, string]>> = {
    daily: ['Today', 'Yesterday', 'First day'],
    weekly: ['This week', 'Last week', 'First week'],
    monthly: ['This month', 'Last month', 'First month'],
    yearly: ['This year', 'Last year', 'First year'],
};

/** "This week: 8 · Last week: 6 · +33% · PR 9", "This week: 3 of 12 beaten · 1 new PR", or "First week: setting your bar". */
export function beatLine(c: CounterItem): string {
    const [now, last, first] = PERIOD[c.cadence] ?? PERIOD.daily!;
    const b = beatStatus(c);
    if (b.first) return `${first}: setting your bar`;
    if (b.items) {
        const prs = b.items.filter(x => x.newRecord).length;
        return `${now}: ${b.items.filter(x => x.beaten).length} of ${b.items.filter(x => x.bar !== null).length} beaten${prs ? ` · ${prs} new PR${prs > 1 ? 's' : ''}` : ''}`;
    }
    const unit = c.unit ? ` ${c.unit}` : '';
    const growth = b.growth === null ? '' : ` · ${b.growth > 0 ? '+' : b.growth < 0 ? '−' : ''}${Math.abs(b.growth)}%`;
    return `${now}: ${b.value}${unit} · ${last}: ${b.bar}${unit}${growth} · ${b.newRecord ? 'new PR' : `PR ${b.record}${unit}`}`;
}

/** An item's bar and PR: " · bar 40 · PR 52", " · bar 40 · new PR", or " · no bar yet". */
export const itemBarText = (bar: number | null, record: number | null, newRecord: boolean): string =>
    bar === null ? ' · no bar yet' : ` · bar ${bar} · ${newRecord ? 'new PR' : `PR ${record}`}`;

/** The one-line explainer under the aim, e.g. "Your result this week becomes next week's bar". */
export function beatExplainer(cadence: CounterCadence): string {
    const noun = cadence === 'weekly' ? 'week' : cadence === 'monthly' ? 'month' : cadence === 'yearly' ? 'year' : 'day';
    return noun === 'day'
        ? 'Your result today becomes tomorrow\'s bar; your best day ever is your PR.'
        : `Your result this ${noun} becomes next ${noun}'s bar; your best ${noun} ever is your PR.`;
}

/** "Log a set" for a best, "Log" for a latest. */
export const logLabel = (c: Pick<CounterItem, 'measure'>) => (measureOf(c) === 'best' ? 'Log a set' : 'Log');
