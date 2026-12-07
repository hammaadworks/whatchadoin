/** Habit tags (D59): short lowercase labels such as "asr", used to search and group habits. */

/** Accepts an array or a comma/space separated string ("asr, #deen"); returns clean, unique tags. */
export function parseTags(v: unknown): string[] {
    const parts = Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[,\s]+/) : [];
    const tags = parts.map(t => t.trim().replace(/^#+/, '').toLowerCase()).filter(Boolean);
    return [...new Set(tags)];
}

/** Search rule for habits: the query matches the name, or a tag ("#asr" matches tags only). */
export function habitMatchesQuery(h: { name?: string; tags?: unknown }, query: string): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const tags = parseTags(h.tags);
    if (q.startsWith('#')) return tags.some(t => t.startsWith(q.slice(1)));
    return (h.name || '').toLowerCase().includes(q) || tags.some(t => t.includes(q));
}
