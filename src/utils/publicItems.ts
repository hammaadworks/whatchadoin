/**
 * Public Mode's one rule: an item shows only when its `isPublic` switch is on (his decision 2026-12-07: one boolean,
 * no "[public]" text search). Milestones are text blocks, so their switch lives beside them in `milestonesPublic`.
 */

export const isPublicItem = (item: { isPublic?: unknown } | null | undefined) => !!item?.isPublic;

/**
 * What a new item starts as when its creator did not choose (Hammaad's decision 5, 2026-12-07): tasks and habits
 * public, milestones, coins entries and time entries private. Every create path (forms, MCP, assistant) uses this.
 */
export const STARTS_PUBLIC = { task: true, habit: true, milestone: false, coins: false, timelog: false } as const;
export const startsPublic = (kind: keyof typeof STARTS_PUBLIC, chosen: unknown): boolean =>
    chosen === undefined || chosen === null ? STARTS_PUBLIC[kind] : !!chosen;

/** Filter for lists: everything when Public Mode is off, else public items only. */
export const visibleIn = (publicView: boolean | undefined) =>
    (item: { isPublic?: unknown } | null | undefined) => !publicView || isPublicItem(item);

/** date -> identities (milestoneIdentity) of that day's public milestones. */
export type PublicMilestones = Record<string, string[]>;

/**
 * Who a milestone block is: its @tag and name, lower case. Survives the done mark, its note, and a date move, so the
 * Public switch is not lost on edit (milestonesDone hashes the whole text and is).
 */
export function milestoneIdentity(block: string): string {
    const m = block.trim().match(/^\*\*(?:@([^*]+)\*\*\s*-\s*\*\*)?([^*]+)\*\*/);
    const tag = (m?.[1] ?? '').trim().toLowerCase();
    const name = (m ? m[2]! : block).replace(/^\[(x| )\]\s*/i, '').trim().toLowerCase();
    return `${tag}|${name}`;
}

export const isMilestonePublic = (map: PublicMilestones | undefined, date: string, block: string) =>
    !!map?.[date]?.includes(milestoneIdentity(block));

/**
 * `map` with each `from` [date, block] cleared, then (when `isPublic`) `to.block` marked public on `to.dates`.
 * One call per save: an edit passes the old block as `from` and the new one as `to`; a delete passes `to = null`.
 * shortcut: two same-named milestones on one date share one switch; give them different names to split them.
 */
export function setMilestonePublic(map: PublicMilestones | undefined, from: ReadonlyArray<readonly [string, string]>,
                                   to: { dates: readonly string[]; block: string } | null, isPublic: boolean): PublicMilestones {
    const next: PublicMilestones = Object.fromEntries(Object.entries(map ?? {}).map(([d, ids]) => [d, [...ids]]));
    for (const [date, block] of from) {
        const id = milestoneIdentity(block);
        next[date] = (next[date] ?? []).filter(x => x !== id);
    }
    if (to && isPublic) {
        const id = milestoneIdentity(to.block);
        for (const date of to.dates) if (!next[date]?.includes(id)) next[date] = [...(next[date] ?? []), id];
    }
    for (const d of Object.keys(next)) if (!next[d]!.length) delete next[d];
    return next;
}
