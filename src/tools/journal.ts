/**
 * read_journal, written once (audit Phase 3.3): which months to read and what an AI gets back. Reading a month note is
 * platform work (vault file, JSON memo), so the MCP and the app each read the texts and pass them here.
 */
import type { WhatchadoinState } from '../types/schema.ts';
import { habitsOf } from '../utils/dailyGist.ts';
import { monthsBetween, parseJournal, type Mentionable } from '../utils/journal.ts';
import { todayYmd } from '../utils/localDate.ts';

/** The months a read_journal call asks for: `from`/`to` (YYYY-MM), or one `month`, default this month. */
export function journalMonths(i: Record<string, any> = {}, today = todayYmd()): string[] {
    const month = i.month ?? today.slice(0, 7);
    if (!i.from && !i.to) {
        if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('month must be YYYY-MM.');
        return [month];
    }
    return monthsBetween(i.from ?? i.to, i.to ?? today.slice(0, 7));
}

/** Everything an entry can @-mention: habits of every routine (the journal is shared) and all goals. */
export function journalMentionables(s: WhatchadoinState): Mentionable[] {
    const seen = new Set<string>();
    const out: Mentionable[] = [];
    const add = (x: { id?: unknown; name?: unknown }, kind: Mentionable['kind']) => {
        const id = String(x?.id ?? ''), name = String(x?.name ?? '').trim();
        if (id && name && !seen.has(`${kind}:${id}`)) { seen.add(`${kind}:${id}`); out.push({ id, name, kind }); }
    };
    const active = s.routines.find((r) => r.id === s.activeRoutineId);
    for (const r of [active, ...s.routines].filter(Boolean)) habitsOf(r!).forEach((h) => add(h, 'habit'));
    for (const g of [...s.goals.life, ...s.goals.money, ...s.routines.flatMap((r) => r.routineGoals ?? [])]) add(g, 'goal');
    return out;
}

export interface MonthText { month: string; note: string; text: string }

/** read_journal's answer: parsed entries across the months (plus the raw text when one month was asked, as before). */
export function journalReadResult(s: WhatchadoinState, months: MonthText[]) {
    const known = journalMentionables(s);
    const entries = months.flatMap((m) => parseJournal(m.text, m.month, known));
    const one = months.length === 1 ? months[0]! : null;
    return {
        from: months[0]?.month, to: months.at(-1)?.month,
        notes: months.map(({ month, note }) => ({ month, note })),
        entries,
        ...(one ? { note: one.note, text: one.text } : {}),
        ...(entries.length ? {} : { message: `No journal entries from ${months[0]?.month} to ${months.at(-1)?.month}. That means nothing was written, not that nothing happened.` })
    };
}
