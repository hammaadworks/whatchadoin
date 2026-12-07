/**
 * The app's journal store (design log section 38): one month note shared by every routine. Plugin mode: the note in
 * the vault's journal folder (through the plugin). Web app: a JSON life memo. Both append; the user edits the note.
 */
import { storageManager } from './storageManager';
import { getVaultMemos } from './vaultMemos';
import { jsonJournalStore, type JournalStore } from '../tools/journal';
import { journalEntry, journalTitle, missedEntry, missedNotedOn, type MissedNote } from '../utils/journal';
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
        async append(date, entry) {
            return { note: await vault.journal({ title: journalTitle(date), entry }) };
        }
    };
}

/** Appends the text as a new entry. The caller ticks the journal habit (tickJournalHabit) on its latest routine. */
export const addJournalEntry = (routine: Routine, date: string, text: string, at = new Date()) =>
    appJournalStore().append(date, journalEntry(date, text, at, routine.name), at);

/** Appends a "what got in the way" entry (planned habits that did not happen on time, with why). */
export const addMissedNotes = (routine: Routine, date: string, items: MissedNote[], at = new Date()) =>
    appJournalStore().append(date, missedEntry(date, at, items, routine.name), at);

/** The month's journal text ('' when there is none yet). */
export const readJournalMonth = (month: string) => appJournalStore().read(month);

/** Habit names this routine already noted as missed today (read back from the month note). */
export async function missedNotedToday(routine: Routine, date: string): Promise<Set<string>> {
    const { text } = await readJournalMonth(date.slice(0, 7)).catch(() => ({ text: '' }));
    return missedNotedOn(text, date, routine.name);
}

/** Plugin mode: the month note's vault path (null until the first entry). Web app: null. */
export async function journalNotePath(date: string): Promise<string | null> {
    const vault = getVaultMemos();
    return vault ? vault.journalPath(journalTitle(date)).catch(() => null) : null;
}
