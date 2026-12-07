/**
 * Where a journal entry goes (design log section 38): one month note shared by every routine.
 * Plugin mode: the note in the vault's journal folder. Web app: a JSON life memo. Both append; the user edits the note itself.
 */
import { storageManager } from './storageManager';
import { getVaultMemos } from './vaultMemos';
import { appendJournalMemo } from '../utils/dailyGist';
import { journalEntry, journalMemoId, journalTitle, missedEntry, missedNotedOn, type MissedNote } from '../utils/journal';
import type { Routine } from '../types/routine';

/** Appends the text as a new entry. The caller ticks the journal habit (tickJournalHabit) on its latest routine. */
export const addJournalEntry = (routine: Routine, date: string, text: string, at = new Date()) =>
    appendToJournal(date, journalEntry(date, text, at, routine.name), at);

/** Appends a "what got in the way" entry (planned habits that did not happen on time, with why). */
export const addMissedNotes = (routine: Routine, date: string, items: MissedNote[], at = new Date()) =>
    appendToJournal(date, missedEntry(date, at, items, routine.name), at);

/** Habit names this routine already noted as missed today (read back from the month note). */
export async function missedNotedToday(routine: Routine, date: string): Promise<Set<string>> {
    const { text } = await readJournalMonth(date.slice(0, 7)).catch(() => ({ text: '' }));
    return missedNotedOn(text, date, routine.name);
}

async function appendToJournal(date: string, entry: string, at: Date): Promise<void> {
    const vault = getVaultMemos();
    if (vault) await vault.journal({ title: journalTitle(date), entry });
    else storageManager.updateLifeMemos(appendJournalMemo(storageManager.getMemos().lifeMemos, date, entry, at.toISOString()));
}

/** The month's journal text ('' when there is none yet). */
export async function readJournalMonth(month: string): Promise<{ note: string; text: string }> {
    const date = `${month}-01`;
    const vault = getVaultMemos();
    if (vault) {
        const path = await vault.journalPath(journalTitle(date));
        return { note: path || journalTitle(date), text: path ? await vault.read(path) : '' };
    }
    const memo = storageManager.getMemos().lifeMemos.find(m => m.id === journalMemoId(date));
    return { note: journalTitle(date), text: memo?.content || '' };
}

/** Plugin mode: the month note's vault path (null until the first entry). Web app: null. */
export async function journalNotePath(date: string): Promise<string | null> {
    const vault = getVaultMemos();
    return vault ? vault.journalPath(journalTitle(date)).catch(() => null) : null;
}
