import {storageManager} from './storageManager';
import {toast} from '../utils/toast';
import {appMemoStore} from './memoTools';
import {isMemoTool, memoRoutine, memoTools} from '../tools/memos';
import {isJournalTool, journalTools} from '../tools/journal';
import {appJournalStore} from './journalStore';
import {isSharedTool, sharedTools, type SharedToolName} from '../tools';
import type {ToolCtx, ToolResult} from '../tools/common';
import {viewTemplateOf} from '../utils/viewTemplate';

/** Runs a shared tool on the app state (the same code the MCP runs) and saves the result. Throws on a refusal. */
export function applyTool(name: SharedToolName, inputs: Record<string, unknown> = {}, ctx?: ToolCtx): ToolResult {
    if (!isSharedTool(name)) throw new Error(`Unknown tool: ${name}`);
    const out = sharedTools[name](storageManager.getState(), inputs, {viewTemplateOf, ...ctx});
    if (out.state) storageManager.updateState(() => out.state!);
    return out.result;
}

/** For buttons: like applyTool, but a refusal (end before start, another timer running, a duplicate name) is a toast. */
export function runTool(name: SharedToolName, inputs: Record<string, unknown> = {}, ctx?: ToolCtx): ToolResult | undefined {
    try {
        return applyTool(name, inputs, ctx);
    } catch (err) {
        toast(err instanceof Error ? err.message : String(err));
        return undefined;
    }
}

/** Every tool the app offers the assistant and the browser: the sync shared tools, and the memo and journal tools (vault or JSON). */
export const APP_TOOL_NAMES: string[] = [...Object.keys(sharedTools), ...Object.keys(memoTools), ...Object.keys(journalTools)];
export const isAppTool = (name: string) => isSharedTool(name) || isMemoTool(name) || isJournalTool(name);

export async function executeAppTool(name: string, inputs: Record<string, unknown> = {}): Promise<ToolResult> {
    if (isMemoTool(name)) return memoTools[name](appMemoStore(), memoRoutine(storageManager.getState(), inputs), inputs);
    if (isJournalTool(name)) {
        const out = await journalTools[name]({store: appJournalStore(), get: () => storageManager.getState()}, inputs);
        if (out.state) storageManager.updateState(() => out.state!);
        // where entries go changed (D141) or a daily note could not be used/read: on screen too, not only to the model
        if (typeof out.result.notice === 'string') toast(out.result.notice);
        return out.result;
    }
    if (isSharedTool(name)) return applyTool(name, inputs);
    throw new Error(`Unknown tool: ${name}`);
}
