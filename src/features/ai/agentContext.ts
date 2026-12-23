/**
 * What whatchadoin_ai is told before each model call: who it is, the rules, the user's instruction files, and a small,
 * fresh summary of today's planner (A.4/A.5: built from the store at every call, not when the panel opened; money and
 * memo text only through read tools). Public Mode: the summary holds public items only.
 */
import type {WhatchadoinState} from '../../types/schema';
import {activeRoutine} from '../../tools/common';
import {doneTimeOf, dueOn, habitsOf} from '../../utils/dailyGist';
import {counterInRoutine, counterPeriodActive, rolloverScoped} from '../../utils/counterScope';
import {getTargetForDate} from '../../utils/counterModel';
import {stepLabels, stepsDone} from '../../utils/habitSteps';
import {publicState} from '../../utils/publicState';
import type {AgentSettings} from '../../services/agentSettings';

export interface PlannerSummary {
    today: string;
    weekday: string;
    publicMode: boolean;
    activeRoutine: {id: string; name: string};
    /** `doneAt`: when it was ticked today, 24 h local "HH:MM" (D150). */
    habitsToday: Array<{id: string; name: string; done: boolean; doneAt?: string; steps?: Array<{step: string; done: boolean}>}>;
    openTasks: number;
    counters: Array<{id: string; name: string; today: number; target: number}>;
}

export function plannerSummary(state: WhatchadoinState, today: string, publicMode: boolean): PlannerSummary {
    const s = publicMode ? publicState(state) : state;
    const r = activeRoutine(s);
    const logs = r.dailyLogs?.[today] ?? {};
    const weekday = new Date(`${today}T12:00:00`).toLocaleDateString('en', {weekday: 'long'});
    return {
        today, weekday, publicMode,
        activeRoutine: {id: r.id, name: r.name},
        habitsToday: habitsOf(r).filter(h => dueOn(h, r, today)).map(h => {
            const done = new Set(stepsDone(r, today, h));
            const steps = stepLabels(h).map(step => ({step, done: done.has(step)}));
            const at = logs[h.id] === true ? doneTimeOf(r, today, h.id) : undefined;
            return {id: h.id, name: h.name, done: logs[h.id] === true, ...(at ? {doneAt: at.time} : {}), ...(steps.length ? {steps} : {})};
        }),
        openTasks: s.tasks.quick.filter(t => !t.completed).length,
        counters: s.counters.filter(c => counterInRoutine(c, r.id)).map(c0 => {
            const c = rolloverScoped(c0, today, s.routines);
            return {id: c.id, name: c.name, today: c.todayCount || 0, target: counterPeriodActive(c, s.routines, today) ? getTargetForDate(c, today) : 0};
        }),
    };
}

export interface InstructionFile { path: string; text: string; truncated: boolean }

export interface PromptParts {
    settings: AgentSettings;
    summary: PlannerSummary;
    instructions: InstructionFile[];
    /** The plugin is there (vault tools exist). */
    vault: boolean;
    /** Where the user wants journal insights saved (plugin setting), section 38. */
    insightsTarget?: string;
    /** Extra rules for a spoken session (Talk mode). */
    talk?: boolean;
}

export const MAX_TOOL_ROUNDS = 10;

export function systemPrompt(p: PromptParts): string {
    const {settings: st, summary, instructions} = p;
    const files = instructions.map(f => `<instructions file="${f.path}">\n${f.text}${f.truncated ? '\n[cut here: the file is longer than the limit]' : ''}\n</instructions>`).join('\n');
    return [
        `You are ${st.name}, the AI inside the whatchadoin planner. You help the user run their day: you read and change the planner with tools${p.vault ? ' and read their Obsidian vault' : ''}.`,
        'Rules:',
        '- Never guess ids: take them from the summary below or from a read_* tool.',
        '- The summary is small on purpose. For money, goals, memos, the journal or anything else, call a read tool.',
        `- Notes: ${st.mode === 'safe'
            ? 'Safe mode. You may write only inside the AI folder (capture_note). A change to any other note or memo becomes a proposal file the user applies by hand; say so.'
            : 'Direct mode. You may edit notes and memos with edit_note; every change is logged with an Undo. Read-only folders stay read-only.'}`,
        st.agentsReadPrivateMemos ? '' : '- Private memos are closed to you: you may name them, never open, quote or summarise them.',
        summary.publicMode ? '- Public Mode is on (someone may be watching the screen): mention and change public items only.' : '',
        `- At most ${MAX_TOOL_ROUNDS} tool rounds per message, then answer in words.`,
        '- After a change, say in one short line what you did. Every change has an Undo on screen.',
        p.insightsTarget ? `- Journal insights go to: ${p.insightsTarget}.` : '',
        p.talk ? TALK_RULES : '',
        files,
        st.customInstructions.trim() ? `<instructions source="settings">\n${st.customInstructions.trim()}\n</instructions>` : '',
        `Planner summary (read just now):\n${JSON.stringify(summary)}`,
    ].filter(Boolean).join('\n');
}

const TALK_RULES = [
    'This is a spoken conversation: answer in one or two short sentences, no lists, no Markdown, no ids read aloud.',
    '- The summary below is from when the talk started: call a read tool for anything that may have changed since.',
    '- Reading habit steps: read them one at a time. When the user says "done" or "next", tick that step (toggle_habit_step) and read the next.',
    '- Quotes: "what\'s today\'s quote" or "read me a quote from Motivation" = quote_of_the_day (with the collection); "save this to Life" = add_quote with that collection (a new name creates it). Read the quote and its author only.',
    '- Counting along ("count with me on Pushups"): do not call a tool per number. At each pause, call update_counter once with how many they counted since your last call, then say the new total.',
    '- Before any delete, ask "Delete … ?" and wait for a spoken yes (or the user taps Yes on screen, which reaches you as "Yes, go ahead."); then call the tool again with confirm: true.',
].join('\n');
