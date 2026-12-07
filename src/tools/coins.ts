/**
 * Coins tools, written once (Phase 4). Entry `{id, year, month, amount, source, notes?, isPublic?}`; private unless chosen.
 * Rules joined from both old copies: MCP (month from `date`, this month by default, dedupe, clientId) and the app
 * (amount 0 or more; a source, or "No earnings" for a zero month).
 */
import type { CoinsEntry } from '../types/coins.ts';
import type { WhatchadoinState } from '../types/schema.ts';
import { analyseCoins, NO_EARNINGS } from '../utils/coinsModel.ts';
import { deduped, findExisting, newId, normName, type SharedTool } from './common.ts';

const withEntries = (s: WhatchadoinState, entries: CoinsEntry[]): WhatchadoinState => ({ ...s, coins: { ...s.coins, entries } });
const sameKey = (e: Pick<CoinsEntry, 'year' | 'month' | 'source' | 'amount' | 'notes'>) =>
    `${e.year}|${e.month}|${normName(e.source)}|${Number(e.amount)}|${normName(e.notes)}`;

export const coinTools = {
    /** Analysis-ready view (D77): monthly series, totals per year and source, gaps, streaks, this month/year vs target. */
    read_coins: (s, i = {}) => ({
        result: { ...analyseCoins(s.coins.entries, s.coins.targets), coinsTargets: s.coins.targets, coinsEntries: i.includeEntries ? s.coins.entries : undefined }
    }),

    add_coins_entry: (s, i, ctx = {}) => {
        if (i.amount === undefined || i.amount === null || i.amount === '') throw new Error('amount is required.');
        const now = ctx.now ?? new Date();
        const fromDate = typeof i.date === 'string' ? i.date.match(/^(\d{4})-(\d{1,2})/) : null;
        const year = Number(i.year ?? fromDate?.[1] ?? now.getFullYear());
        const month = Number(i.month ?? fromDate?.[2] ?? now.getMonth() + 1);
        if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) throw new Error('year and month (1-12) must be valid.');
        const amount = Number(i.amount);
        if (!Number.isFinite(amount) || amount < 0) throw new Error('amount must be 0 or more.');
        const source = String(i.source ?? '').trim() || (amount === 0 ? NO_EARNINGS : '');
        if (!source) throw new Error('source is required (who paid).');
        const notes = String(i.notes ?? '').trim();
        const draft = { year, month, amount, source, notes };
        // the same month + source + amount + notes is one entry (allowDuplicate: true for a genuine second one)
        const existing = findExisting(s.coins.entries, i, sameKey, sameKey(draft));
        if (existing) return { result: deduped('entry', `${existing.year}-${existing.month} ${existing.source}`, existing) };
        const entry: CoinsEntry = { id: newId(i, ctx), year, month, amount, source, ...(notes ? { notes } : {}), ...(i.isPublic !== undefined ? { isPublic: !!i.isPublic } : {}) };
        return { state: withEntries(s, [...s.coins.entries, entry]), result: { success: true, entry, message: `Added coins entry of ${amount} for ${year}-${month}.` } };
    },

    delete_coins_entry: (s, i) => {
        const year = i.year ? Number(i.year) : undefined;
        const month = i.month ? Number(i.month) : undefined;
        const sourceQ = normName(i.source);
        if (!i.entryId && year === undefined && month === undefined && !sourceQ) throw new Error('entryId (or year/month/source) is required.');
        const gone = s.coins.entries.find((e) => {
            if (i.entryId) return e.id === i.entryId;
            if (year !== undefined && Number(e.year) !== year) return false;
            if (month !== undefined && Number(e.month) !== month) return false;
            return !sourceQ || normName(e.source).includes(sourceQ);
        });
        if (!gone) throw new Error('Coins entry not found.');
        return { state: withEntries(s, s.coins.entries.filter((e) => e !== gone)), result: { success: true, entry: gone, message: `Deleted coins entry ${gone.year}-${gone.month} (${gone.source}: ${gone.amount}).` } };
    },

    set_coins_target: (s, i) => {
        const target = Number(i.target);
        if (!i.year || i.target === undefined || !Number.isFinite(target) || target < 0) throw new Error('year and a target of 0 or more are required.');
        const targets = { ...s.coins.targets, [String(i.year)]: target };
        return { state: { ...s, coins: { ...s.coins, targets } }, result: { success: true, year: String(i.year), target, message: `Set annual coins target for ${i.year} to ${target}.` } };
    }
} satisfies Record<string, SharedTool>;
