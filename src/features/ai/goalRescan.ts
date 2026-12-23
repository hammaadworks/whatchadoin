/**
 * "Rescan notes for goals" (D23-D32): manual only (D32). whatchadoin_ai reads the notes changed since the last rescan
 * (D24: saves tokens), judges which hold goals and their type (life / routine / money), and adds the new ones at once
 * (D25, no review). It skips goals that already exist, by meaning (the model) and by name (here, D30), and goals the user
 * deleted after a rescan added them (the "do not re-add" list, D31). Notes are never edited (D29: goals live here).
 * Plugin: vault notes (private memos closed per the switch); web: the JSON memos.
 */
import {storageManager} from '../../services/storageManager';
import {applyTool} from '../../services/sharedTools';
import {getAgentVault} from '../../services/agentVault';
import type {AgentSettings} from '../../services/agentSettings';
import type {AIProfile} from '../../services/aiConfigStore';
import {sendToProvider} from '../../utils/aiProviders';
import {normName} from '../../utils/lookup';
import {publicState} from '../../utils/publicState';
import type {GoalRescanState, WhatchadoinState} from '../../types/schema';
import {diffState, revertChanges} from './stateUndo';
import {toast} from '../../utils/toast';

export type GoalType = 'life' | 'routine' | 'money';
export interface FoundGoal { name: string; type: GoalType; desc?: string; cost?: number; source?: string }
export interface ScanNote { path: string; text: string }

const MAX_NOTE_CHARS = 6000;
const MAX_NOTES = 40;

export const emptyRescan = (): GoalRescanState => ({doNotReAdd: [], added: []});

/** Every goal name in the planner (life, money, and each routine's goals). */
export function goalNames(s: WhatchadoinState): string[] {
    return [...s.goals.life, ...s.goals.money, ...s.routines.flatMap(r => r.routineGoals ?? [])].map(g => String(g.name || '')).filter(Boolean);
}

/** Goals an earlier rescan added that are gone now: the user deleted them, so they join the do-not-re-add list. */
export function deletedSinceLast(gr: GoalRescanState, s: WhatchadoinState): string[] {
    const ids = new Set([...s.goals.life, ...s.goals.money, ...s.routines.flatMap(r => r.routineGoals ?? [])].map(g => g.id));
    return gr.added.filter(a => !ids.has(a.id)).map(a => normName(a.name));
}

export function rescanPrompt(notes: ScanNote[], existing: string[], doNotReAdd: string[]): string {
    return [
        'Find the goals in these notes. A goal is something the writer wants to achieve or have: life goals (a life aim, e.g. "Perform Hajj"), routine goals (a goal for the current season of habits, e.g. "Run 5 km by March"), money goals (an amount to save or pay, e.g. "Emergency fund 3 months").',
        'Skip plain tasks, notes about others, and anything already in the planner, even when worded differently (same meaning = same goal).',
        `Already in the planner: ${JSON.stringify(existing)}`,
        `Never add these (the user deleted them): ${JSON.stringify(doNotReAdd)}`,
        'Answer with JSON only: an array of {"name": short goal name, "type": "life"|"routine"|"money", "desc": one line why or what, "cost": number for money goals if stated, "source": note path}. [] if none.',
        ...notes.map(n => `<note path="${n.path}">\n${n.text.slice(0, MAX_NOTE_CHARS)}\n</note>`),
    ].join('\n\n');
}

/** The model's answer → goals (a JSON array, possibly fenced or wrapped in words). Junk entries are dropped. */
export function parseFoundGoals(text: string): FoundGoal[] {
    const start = text.indexOf('['), end = text.lastIndexOf(']');
    if (start < 0 || end <= start) return [];
    let raw: unknown;
    try { raw = JSON.parse(text.slice(start, end + 1)); } catch { return []; }
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((g): FoundGoal[] => {
        if (!g || typeof g !== 'object') return [];
        const r = g as Record<string, unknown>;
        const name = typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '';
        const type = r.type === 'routine' || r.type === 'money' ? r.type : r.type === 'life' ? 'life' : null;
        if (!name || !type) return [];
        const cost = Number(r.cost);
        return [{name, type, ...(typeof r.desc === 'string' && r.desc.trim() ? {desc: r.desc.trim().slice(0, 300)} : {}), ...(Number.isFinite(cost) && cost > 0 ? {cost} : {}), ...(typeof r.source === 'string' ? {source: r.source} : {})}];
    });
}

/** The goals to add: not in the planner by name (D30, the model already judged meaning), not deleted (D31), no repeats. */
export function planGoals(found: FoundGoal[], existing: string[], doNotReAdd: string[]): FoundGoal[] {
    const seen = new Set([...existing.map(normName), ...doNotReAdd.map(normName)]);
    return found.filter(g => {
        const k = normName(g.name);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
    });
}

export interface RescanOptions {
    profile: AIProfile;
    settings: AgentSettings;
    publicMode: boolean;
    /**
     * A scan that needs more than one model call costs the user (BYOK) about TOKENS_PER_PAGE tokens per call: asked
     * first with the counts. One page runs without asking. Absent = not allowed (the scan stops before it starts).
     */
    confirmLarge?: (notes: number, pages: number) => Promise<boolean>;
    /** Tests: the model call. */
    ask?: (prompt: string) => Promise<string>;
    /** Tests: one page of changed notes instead of the vault/memos (same contract as `changedNotes`). */
    notes?: PageOfNotes;
    /** Tests: how many notes changed (same contract as `countChanged`). */
    count?: CountNotes;
    notify?: boolean;
}

/** `key` orders notes with the same mtime and marks where the next page starts (vault: the path; web: the memo id). */
export interface ChangedNote extends ScanNote { mtime: number; key: string }
export type Cursor = {mtime: number; key: string};
/** Notes changed at or after `since`, oldest first, at most `limit`, strictly after the `after` note. */
export type PageOfNotes = (since: number, hidePrivate: boolean, limit: number, after?: Cursor) => Promise<ChangedNote[]>;
export type CountNotes = (since: number, hidePrivate: boolean, after?: Cursor) => Promise<number>;

/** At most this many pages of MAX_NOTES per rescan; a longer backlog is finished by the next rescan (from the cursor). */
const MAX_PAGES = 10;
/** Rough cost of one page: 40 notes × 6,000 characters ≈ 60,000 tokens in (said to the user before a long scan). */
export const TOKENS_PER_PAGE = 60_000;

function webNotes(since: number, hidePrivate: boolean, after?: Cursor): ChangedNote[] {
    const s = hidePrivate ? publicState(storageManager.getState()) : storageManager.getState();
    return [...s.plans.lifePlans, ...Object.values(s.plans.byRoutine ?? {}).flat()]
        .map(n => ({path: n.name || n.title || n.id, text: n.content || '', mtime: Date.parse(String(n.updatedAt ?? n.createdAt ?? 0)) || 0, key: n.id}))
        .filter(n => n.mtime >= since && (!after || n.mtime > after.mtime || (n.mtime === after.mtime && n.key.localeCompare(after.key) > 0)))
        .sort((x, y) => x.mtime - y.mtime || x.key.localeCompare(y.key));
}

const changedNotes: PageOfNotes = async (since, hidePrivate, limit, after) => {
    const vault = getAgentVault();
    if (!vault) return webNotes(since, hidePrivate, after).slice(0, limit);
    const page = await vault.changed({since, hidePrivate, limit, ...(after ? {after: {mtime: after.mtime, path: after.key}} : {})});
    return page.map(n => ({path: n.path, text: n.text, mtime: n.mtime, key: n.path}));
};

const countChanged: CountNotes = async (since, hidePrivate, after) => {
    const vault = getAgentVault();
    if (!vault) return webNotes(since, hidePrivate, after).length;
    return vault.changedCount({since, hidePrivate, ...(after ? {after: {mtime: after.mtime, path: after.key}} : {})});
};

/** Runs `write` and returns the leaf changes it made, read at once (no outside change can join them). */
function changesOf(write: () => void) {
    const before = storageManager.getState();
    write();
    return diffState(before, storageManager.getState());
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export async function rescanGoals(o: RescanOptions): Promise<{message: string; undo?: () => void; added: string[]}> {
    // the cutoff is taken BEFORE reading: a note edited while the model thinks is read by the next rescan
    const scanStart = new Date().toISOString();
    const start = storageManager.getState();
    const gr = start.settings.goalRescan ?? emptyRescan();
    // a rescan cut short (page limit, a model error) left a cursor: go on strictly after that note
    const since = gr.cursor ? gr.cursor.mtime : gr.lastRescanAt ? Date.parse(gr.lastRescanAt) || 0 : 0;
    const hidePrivate = o.publicMode || !o.settings.agentsReadPrivateMemos;
    const doNotReAdd = [...new Set([...gr.doNotReAdd, ...deletedSinceLast(gr, start)])];
    const ask = o.ask ?? (async (prompt: string) => {
        const res = await sendToProvider([{role: 'user', content: prompt}], 'You read notes and list the goals in them, as JSON only.', [], o.profile);
        return res.message.content || '[]';
    });
    const page = o.notes ?? changedNotes;
    const say = (message: string, undo?: () => void) => { if (o.notify !== false) toast(message, undo); };

    let after: Cursor | undefined = gr.cursor;
    const first = await page(since, hidePrivate, MAX_NOTES, after);
    if (first.length === MAX_NOTES) {
        const total = await (o.count ?? countChanged)(since, hidePrivate, after);
        const pages = Math.ceil(total / MAX_NOTES);
        if (pages > 1) {
            const runPages = Math.min(pages, MAX_PAGES);
            const ok = await (o.confirmLarge?.(total, runPages) ?? Promise.resolve(false));
            if (!ok) {
                const message = `${plural(total, 'note')} changed: reading them takes ${plural(runPages, 'model call')} (about ${Math.round(runPages * TOKENS_PER_PAGE / 1000)}k tokens on your key). Not started.`;
                say(message);
                return {message, added: []};
            }
        }
    }

    const added: Array<{id: string; name: string}> = [];
    const changes: ReturnType<typeof diffState> = [];
    let scanned = 0, failure = '', more = false, lastOk: Cursor | undefined;
    for (let p = 0; p < MAX_PAGES; p++) {
        const notes = p === 0 ? first : await page(since, hidePrivate, MAX_NOTES, after).catch((err: unknown) => { failure = String((err as Error)?.message || err); return []; });
        if (!notes.length) break;
        let answer: string;
        try {
            const existing = goalNames(storageManager.getState());
            answer = await ask(rescanPrompt(notes, existing, doNotReAdd));
        } catch (err) {
            failure = String((err as Error)?.message || err); // keep what earlier pages added; the cursor marks where to go on
            break;
        }
        const existing = goalNames(storageManager.getState());
        for (const g of planGoals(parseFoundGoals(answer), existing, doNotReAdd)) {
            let out: ReturnType<typeof applyTool> | undefined;
            changes.push(...changesOf(() => { out = applyTool(`add_${g.type}_goal` as 'add_life_goal', {name: g.name, ...(g.desc ? {desc: g.desc} : {}), ...(g.type === 'money' ? {cost: g.cost ?? 0} : g.cost ? {cost: g.cost} : {})}); }));
            const goal = out?.goal as {id?: string} | undefined;
            if (goal?.id && !out?.deduped) added.push({id: goal.id, name: g.name});
        }
        scanned += notes.length;
        const last = notes[notes.length - 1]!;
        after = lastOk = {mtime: last.mtime, key: last.key};
        if (notes.length < MAX_NOTES) break;
        more = p === MAX_PAGES - 1;
    }
    const stoppedEarly = more || !!failure;
    const next: GoalRescanState = {
        // finished: the next rescan reads what changed after this one began. Cut short: it goes on after the last note
        // read (a cursor, so 400 notes sharing one mtime never loop); nothing read: as before
        ...(stoppedEarly
            ? (lastOk ? {lastRescanAt: new Date(lastOk.mtime).toISOString(), cursor: lastOk} : {...(gr.lastRescanAt ? {lastRescanAt: gr.lastRescanAt} : {}), ...(gr.cursor ? {cursor: gr.cursor} : {})})
            : {lastRescanAt: scanStart}),
        doNotReAdd,
        added: [...gr.added.filter(a => !doNotReAdd.includes(normName(a.name))), ...added].slice(-500),
    };
    changes.push(...changesOf(() => storageManager.updateState(s => ({...s, settings: {...s.settings, goalRescan: next}}))));
    const names = added.map(a => a.name);
    const message = [
        !scanned && !failure ? 'No notes changed since the last rescan.'
            : names.length ? `Added ${plural(names.length, 'goal')} from ${plural(scanned, 'note')}: ${names.join(', ')}.`
            : scanned ? `Read ${plural(scanned, 'note')}; no new goals.` : '',
        failure ? `The rescan stopped: ${failure.slice(0, 160)}. Rescan again to go on from there.` : '',
        more ? 'More notes changed: rescan again to read the rest.' : '',
    ].filter(Boolean).join(' ');
    const undo = names.length ? () => {
        const {state} = revertChanges(storageManager.getState(), changes);
        storageManager.updateState(() => state);
        say('Rescan undone.');
    } : undefined;
    say(message, undo);
    return {message, undo, added: names};
}

/** Settings → AI: forget the do-not-re-add list (D31, clearable). */
export function clearDoNotReAdd(): void {
    storageManager.updateState(s => ({...s, settings: {...s.settings, goalRescan: {...(s.settings.goalRescan ?? emptyRescan()), doNotReAdd: []}}}));
}
