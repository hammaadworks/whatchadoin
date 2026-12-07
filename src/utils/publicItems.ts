/**
 * Public Mode's one rule: an item shows only when the user marked it public, by its switch or "[public]" in its name
 * (any case). Before 2026-12-07 ~45 inline copies disagreed on case and on milestones tagged to a public goal.
 */

export const hasPublicTag = (text: unknown) => typeof text === 'string' && /\[public\]/i.test(text);

export const isPublicItem = (item: { isPublic?: unknown; name?: unknown } | null | undefined) =>
    !!item && (!!item.isPublic || hasPublicTag(item.name));

/** Filter for lists: everything when Public Mode is off, else public items only. */
export const visibleIn = (publicView: boolean | undefined) =>
    (item: { isPublic?: unknown; name?: unknown } | null | undefined) => !publicView || isPublicItem(item);

/** A milestone block is public when it says "[public]" or is tagged (@Read-Quran) to a public goal or habit. */
export function isMilestoneBlockPublic(block: string, goals: ReadonlyArray<{ isPublic?: unknown; name?: unknown }>): boolean {
    if (hasPublicTag(block)) return true;
    // tags are inserted with hyphens for spaces (@Read-Quran), so compare in that form
    const slug = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '-');
    const tags = (block.match(/@([^\s*]+)/g) || []).map(t => slug(t.slice(1)));
    return tags.length > 0 && goals.some(g => isPublicItem(g) && tags.includes(slug(String(g.name ?? ''))));
}
