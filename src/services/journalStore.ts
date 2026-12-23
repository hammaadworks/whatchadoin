/**
 * The app's journal store (design log section 38, D135, D145). Plugin mode: through the plugin, which writes where
 * "Journal goes to" says (a month note, a day note, or Obsidian's daily note) and reads every note that holds entries.
 * Web app: one JSON life memo per month.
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
        read: (from, to) => vault.journalRead({ from, to }),
        target: async (date) => (await vault.journalTarget(date)).path,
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

/** Habit names a routine (by name) already noted as missed today, read back from every note that holds today's entries. */
export async function missedNotedToday(routineName: string, date: string): Promise<Set<string>> {
    const store = appJournalStore();
    const known = journalMentionables(storageManager.getState());
    const { months, days } = await store.read(date, date).catch(() => ({ months: [], days: [] }));
    const entries = [...months.flatMap(m => parseJournal(m.text, m.month, known)), ...days.flatMap(d => parseDayJournal(d.text, d.date, known))];
    return missedNotedIn(entries, date, routineName);
}

/** Plugin mode: where today's entry goes (the day's note or the month note) and whether it exists yet. Web app: null. */
export async function journalTargetFor(date: string): Promise<JournalTarget | null> {
    const vault = getVaultMemos();
    return vault ? vault.journalTarget(date).catch(() => null) : null;
}
