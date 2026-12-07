import {useAppState} from './useAppState';
import {storageManager} from '../services/storageManager';
import {timelogTools, type ToolCtx} from '../tools/timelog';
import {toast} from '../utils/toast';
import type {TimeEntry} from '../utils/timeLog';

/** The shared time entries, live (Timelog tab, assistant, MCP file change). */
export const useTimeLogs = (): TimeEntry[] => useAppState(s => s.timeLogs);

/** The running habit timer, if any. */
export const useTimer = () => useAppState(s => s.timer);

/**
 * Runs a shared timelog tool on the app state (the same code the MCP and the assistant run) and saves the result.
 * A refusal (end before start, another timer running) is shown as a toast; returns the tool result or undefined.
 */
export function runTimeTool(name: keyof typeof timelogTools, inputs: Record<string, unknown> = {}, ctx?: ToolCtx): any {
    try {
        const out = timelogTools[name]!(storageManager.getState(), inputs, ctx);
        if (out.state) storageManager.updateState(() => out.state!);
        return out.result;
    } catch (err) {
        toast(err instanceof Error ? err.message : String(err));
        return undefined;
    }
}
