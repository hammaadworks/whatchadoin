import {useEffect, useMemo, useState} from 'react';
import {storageManager} from '../services/storageManager';
import {sanitizeEntities} from '../utils';
import type {QuickTask} from '../types/routine';

/**
 * The quick task list, live: re-renders when any writer (Tasks tab, assistant, MCP file change) changes it.
 * Replaces three hand-rolled readers (two read the old localStorage key and missed state-only updates).
 */
export function useQuickTasks(): QuickTask[] {
    const [raw, setRaw] = useState(() => storageManager.getQuickTasks());
    // storageManager keeps the same array when tasks did not change, so other state changes cost no re-render
    useEffect(() => storageManager.subscribe(s => setRaw(s.tasks.quick)), []);
    return useMemo(() => sanitizeEntities<QuickTask>(raw), [raw]);
}
