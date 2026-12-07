/** Quick task tools, written once (Phase 4). App shape `{id, name, completed, isPublic, createdAt, completedAt?}`, newest first. */
import type { QuickTask, WhatchadoinState } from '../types/schema.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { startsPublic } from '../utils/publicItems.ts';
import { deduped, findExisting, newId, normName, nowIso, pickName, type SharedTool } from './common.ts';

const tasksOf = (s: WhatchadoinState): QuickTask[] => s.tasks.quick;
const withTasks = (s: WhatchadoinState, quick: QuickTask[]): WhatchadoinState => ({ ...s, tasks: { ...s.tasks, quick } });

function taskRef(s: WhatchadoinState, i: Record<string, any>): QuickTask {
    const task = findByNameOrId(tasksOf(s), i.taskId, i.name ?? i.text);
    if (!task) throw new Error(`Task '${i.taskId || i.name || i.text}' not found.`);
    return task;
}

export const taskTools = {
    read_quick_tasks: (s) => {
        const tasks = tasksOf(s);
        const pending = tasks.filter((t) => !t.completed);
        const completed = tasks.filter((t) => t.completed);
        return { result: { totalTasks: tasks.length, pendingCount: pending.length, completedCount: completed.length, pending, completed } };
    },

    add_quick_task: (s, i, ctx) => {
        const name = pickName(i);
        if (!name) throw new Error('Task name is required.');
        const existing = findExisting(tasksOf(s), i, (t) => normName(t.name ?? (t as { text?: string }).text), normName(name), (t) => !t.completed);
        if (existing) return { result: deduped('task', existing.name, existing) };
        const task: QuickTask = { id: newId(i, ctx), name, completed: false, isPublic: startsPublic('task', i.isPublic), createdAt: nowIso(ctx) };
        return { state: withTasks(s, [task, ...tasksOf(s)]), result: { success: true, task, message: `Added quick task '${name}'.` } };
    },

    toggle_quick_task: (s, i, ctx) => {
        const task = taskRef(s, i);
        const completed = i.completed !== undefined ? Boolean(i.completed) : !task.completed;
        const { completedAt: _old, ...rest } = task;
        const next: QuickTask = completed ? { ...rest, completed, completedAt: task.completedAt || nowIso(ctx) } : { ...rest, completed };
        return { state: withTasks(s, tasksOf(s).map((t) => (t === task ? next : t))), result: { success: true, task: next, message: `Task '${task.name}' marked ${completed ? 'completed' : 'incomplete'}.` } };
    },

    delete_quick_task: (s, i) => {
        const task = taskRef(s, i);
        return { state: withTasks(s, tasksOf(s).filter((t) => t !== task)), result: { success: true, task, message: `Deleted task '${task.name}'.` } };
    },

    clear_completed_tasks: (s) => {
        const pending = tasksOf(s).filter((t) => !t.completed);
        const clearedCount = tasksOf(s).length - pending.length;
        return { ...(clearedCount ? { state: withTasks(s, pending) } : {}), result: { success: true, clearedCount, message: `Cleared ${clearedCount} completed tasks.` } };
    }
} satisfies Record<string, SharedTool>;
