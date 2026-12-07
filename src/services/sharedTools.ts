import {storageManager} from './storageManager';
import {toast} from '../utils/toast';
import {isSharedTool, sharedTools, type SharedToolName} from '../tools';
import type {ToolResult, ToolCtx} from '../tools/timelog';

/** Runs a shared tool on the app state (the same code the MCP runs) and saves the result. Throws on a refusal. */
export function applyTool(name: SharedToolName, inputs: Record<string, unknown> = {}, ctx?: ToolCtx): ToolResult {
    if (!isSharedTool(name)) throw new Error(`Unknown tool: ${name}`);
    const out = sharedTools[name](storageManager.getState(), inputs, ctx);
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
