/**
 * Counter links inside a habit description (his design 2026-12-09): a checklist step can carry
 * "+34 @Face-Zikr/SubhanAllah". Ticking that step adds 34 to that counter item; unticking takes it back.
 * Written by hand (or by an agent through edit_habit), never inferred from names. Pure: shared by app and MCP.
 *
 * Rules (all description rules: docs/HABIT_DESCRIPTION.md):
 *   +<amount> @<Counter>            adds to the counter
 *   +<amount> @<Counter>/<Item>     adds to one item of a counter with items (e.g. Face Zikr › SubhanAllah)
 *   @<Counter> or @<Counter>/<Item>  no amount: a shortcut that opens the counter, adds nothing (his ask 2026-12-10)
 *   Spaces in names are written as hyphens; matching ignores case. Several links can sit on one step.
 */
import type { CounterItem } from '../types/counter';
import { parseCounterSteps } from './counterSteps.ts';

export interface CounterLink { amount: number; counter: string; item?: string; raw: string }
export interface ResolvedLink extends CounterLink { counterId: string; counterName: string; itemIndex?: number; itemName?: string; itemUnit?: string }

const LINK = /(?<![^\s(])\+(\d+(?:\.\d+)?)\s+@([^\s/]+)(?:\/([^\s]+))?/g;
/** A bare "@Workout": same name rules, no "+amount" before it (the empty group keeps LINK's group numbers; amount 0). */
const GO = /(?<![^\s(])(?<!\+\d+(?:\.\d+)?\s+)()@([^\s/]+)(?:\/([^\s]+))?/g;
const count = (s: string, ch: string) => s.split(ch).length - 1;

/**
 * Trailing punctuation and an unmatched ")" are not part of a name: "(+34 @Face-Zikr/SubhanAllah)" and "+500 @Walk."
 * resolve, while "...subhanaka-(Yunus)" keeps its own brackets. Returns the link and the text after it.
 */
function trimLink(m: RegExpMatchArray): { link: CounterLink; tail: string } {
    let last = m[3] ?? m[2]!;
    let tail = '';
    for (;;) {
        const end = last.slice(-1);
        if (/[.,;:!?]/.test(end) || (end === ')' && count(last, '(') < count(last, ')'))) { tail = end + tail; last = last.slice(0, -1); }
        else break;
    }
    const raw = m[0].slice(0, m[0].length - tail.length);
    return { link: { amount: Number(m[1]), counter: m[3] !== undefined ? m[2]! : last, item: m[3] !== undefined ? last : undefined, raw }, tail };
}
// Trailing punctuation never counts on either side: a link drops it (trimLink), so a name ending in "..." must too.
const norm = (s: string) => s.replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.,;:!?]+$/, '').trim().toLowerCase();
const hyphen = (s: string) => s.trim().replace(/[\s/]+/g, '-');

/** The text to write for a link: "@Face-Zikr/SubhanAllah". */
export const counterLinkTag = (counter: string, item?: string) => `@${hyphen(counter)}${item ? `/${hyphen(item)}` : ''}`;

export function parseCounterLinks(text: string): CounterLink[] {
    return [...text.matchAll(LINK)].map(m => trimLink(m).link);
}

const mapWith = (re: RegExp) => (text: string, fn: (raw: string) => string) =>
    text.replace(re, (...args) => { const { link, tail } = trimLink(args.slice(0, 4) as unknown as RegExpMatchArray); return fn(link.raw) + tail; });

/** Rewrites each link in one pass (a replacement that still contains the link text is never matched twice). */
export const mapCounterLinks = mapWith(LINK);
/** Same for the bare "@Counter" shortcuts (they never add to a count, so parseCounterLinks leaves them out). */
export const mapCounterGoLinks = mapWith(GO);
export const parseCounterGoLinks = (text: string): CounterLink[] => [...text.matchAll(GO)].map(m => trimLink(m).link);

/** Finds the counter (and item) a link names; null when nothing matches, so the step shows the link as unknown. */
export function resolveCounterLink(link: CounterLink, counters: CounterItem[]): ResolvedLink | null {
    const c = counters.find(x => norm(x.name) === norm(link.counter));
    if (!c) return null;
    if (!link.item) return { ...link, counterId: c.id, counterName: c.name };
    const items = parseCounterSteps(c.steps);
    const i = items.findIndex(s => norm(s.name) === norm(link.item!));
    return i < 0 ? null : { ...link, counterId: c.id, counterName: c.name, itemIndex: i, itemName: items[i]!.name, ...(items[i]!.unit ? { itemUnit: items[i]!.unit } : {}) };
}
