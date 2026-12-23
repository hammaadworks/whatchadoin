/**
 * The app's journal store (design log section 38, D135). Plugin mode: through the plugin, which writes to the day's
 * note or the month note as "Journal goes to" says, and reads both. Web app: one JSON life memo per month.
 */
import { storageManager } from './storageManager';
import { getVaultMemos, type JournalTarget } from './vaultMemos';
import { jsonJournalStore, journalMentionables, type JournalStore } from '../tools/journal';
import { journalText, journalTitle, missedNotedIn, missedText, parseDayJournal, parseJournal, type MissedNote } from '../utils/journal';
import type { Routine } from '../types/routine';

export function appJournalStore(): JournalStore {
    const vault = getVaultMemos();
    if (!vault) return jsonJournalStore(() => storageManager.getState(), s => { storageManager.updateState(() => s); });
    return {
        async read(month) {
            const title = journalTitle(`${month}-01`);
            const path = await vault.journalPath(title);
            return { note: path || title, text: path ? await vault.read(path) : '' };
        },
        readDays: async (from, to) => ({ days: await vault.journalDays({ from, to }) }),
        async append(date, entry) {
            const { path, notice } = await vault.journal({ title: journalTitle(date), entry: entry.month, date, dayEntry: entry.day });
            return { note: path, ...(notice ? { notice } : {}) };
        }
    };
}

/** Appends the text as a new entry. The caller ticks the journal habit (tickJournalHabit) on its latest routine. */
export const addJournalEntry = (routine: Routine, date: string, text: string, at = new Date()) =>
    appJournalStore().append(date, journalText(date, text, at, routine.name), at);

/** Appends a "what got in the way" entry (planned habits that did not happen on time, with why). */
export const addMissedNotes = (routine: Routine, date: string, items: MissedNote[], at = new Date()) =>
    appJournalStore().append(date, missedText(date, at, items, routine.name), at);

/** Habit names a routine (by name) already noted as missed today, read back from the month note and today's daily note. */
export async function missedNotedToday(routineName: string, date: string): Promise<Set<string>> {
    const store = appJournalStore();
    const known = journalMentionables(storageManager.getState());
    const month = await store.read(date.slice(0, 7)).catch(() => ({ text: '' }));
    const { days } = await store.readDays?.(date, date).catch(() => ({ days: [] })) ?? { days: [] };
    const entries = [...parseJournal(month.text, date.slice(0, 7), known), ...days.flatMap(d => parseDayJournal(d.text, d.date, known))];
    return missedNotedIn(entries, date, routineName);
}

/** Plugin mode: where today's entry goes (the day's note or the month note) and whether it exists yet. Web app: null. */
export async function journalTargetFor(date: string): Promise<JournalTarget | null> {
    const vault = getVaultMemos();
    return vault ? vault.journalTarget(date).catch(() => null) : null;
}
