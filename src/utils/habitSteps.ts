/**
 * A habit's steps are the "- [ ]" / "1. [ ]" lines of its description (his rule 2026-12-09): the steps decide.
 * All steps ticked = the habit is done; ticking the habit ticks every step; unticking a step unticks the habit;
 * a missed day carries over only the steps still open. Ticks live in routine.descChecks[date][habitId] as step
 * labels (an index from before 2026-12-07 still counts). Pure: shared by the app, the in-app assistant and the MCP.
 */
import type { Habit, Routine } from '../types/routine';

/** A Markdown task line: "- [ ] x", "* [x] x", "1. [ ] x". */
export const TASK_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s/;

/** 1-based line number -> the task's index (reading order) and its label (the step's own text). */
export function taskLineIndex(md: string): Map<number, { index: number; label: string }> {
    const map = new Map<number, { index: number; label: string }>();
    md.split('\n').forEach((line, i) => {
        if (TASK_LINE.test(line)) map.set(i + 1, { index: map.size, label: line.replace(TASK_LINE, '').trim().replace(/\s+/g, ' ') });
    });
    return map;
}

const descOf = (h: Pick<Habit, 'desc'> & { notes?: unknown }) => String(h.desc || h.notes || '');

/** The habit's step labels, in order; [] = a habit without steps (ticked as a whole, as before). */
export const stepLabels = (h: Pick<Habit, 'desc'>): string[] => [...taskLineIndex(descOf(h)).values()].map(t => t.label);

/** Steps ticked on `date`, as labels (old index ticks mapped to today's labels). */
export function stepsDone(routine: Pick<Routine, 'descChecks'>, date: string, h: Pick<Habit, 'id' | 'desc'>): string[] {
    const labels = stepLabels(h);
    const raw = routine.descChecks?.[date]?.[h.id] || [];
    return labels.filter((l, i) => raw.includes(l) || raw.includes(i));
}

/** descChecks with this habit's ticked steps on `date` set to `labels` (empty = the day's entry removed). */
export function withStepsDone(routine: Pick<Routine, 'descChecks'>, date: string, habitId: string, labels: string[]): NonNullable<Routine['descChecks']> {
    const all = { ...(routine.descChecks || {}) };
    const day = { ...(all[date] || {}) };
    if (labels.length) day[habitId] = labels; else delete day[habitId];
    if (Object.keys(day).length) all[date] = day; else delete all[date];
    return all;
}
