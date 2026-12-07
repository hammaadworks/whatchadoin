import {store, vaultRoot} from './store.ts';
import {todayYmd} from '../src/utils/localDate.ts';
import { sharedTools } from '../src/tools/index.ts';
import { jsonMemoStore, memoRoutine, memoTools, vaultMemoStore } from '../src/tools/memos.ts';
import { vaultJournal, vaultNotes } from './vaultNotes.ts';
import { journalTools, jsonJournalStore } from '../src/tools/journal.ts';

// Handlers Map
export const handlers: Record<string, (args: any) => Promise<any> | any> = {};

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------



// ---------------------------------------------------------------------------
// Shared tools (src/tools/index.ts): the same code the app runs
// ---------------------------------------------------------------------------
for (const [name, tool] of Object.entries(sharedTools)) {
    handlers[name] = async (inputs: any = {}) => {
        const out = tool(store.getState(), inputs, { today: todayYmd() });
        if (out.state) store.apply(out.state);
        return out.result;
    };
}

// ---------------------------------------------------------------------------
// 29. Memos: the shared memo tools (src/tools/memos.ts). With --vault they work on the vault notes the plugin's
// Memo tab shows (mcp-server/vaultNotes.ts); without a vault, on the JSON memos in the state.
// ---------------------------------------------------------------------------
function memoStore() {
    const root = vaultRoot();
    return root
        ? vaultMemoStore(vaultNotes(root), () => store.getState().routines.map(r => r.name || ''))
        : jsonMemoStore(() => store.getState(), s => store.apply(s));
}
for (const [name, tool] of Object.entries(memoTools)) {
    handlers[name] = async (inputs: any = {}) => tool(memoStore(), memoRoutine(store.getState(), inputs), inputs);
}

// 33. Navigation (UI only; nothing to do server-side)
handlers['navigate_app'] = async (inputs: any) => {
    return {
        success: true,
        centerTab: inputs.centerTab || 'tasks',
        leftTab: inputs.leftTab || 'routine',
        message: `navigate_app only changes the open app's view; the MCP server has no UI, so nothing changed.`
    };
};

// ---------------------------------------------------------------------------
// Journal + Daily Gist: the shared journal tools (src/tools/journal.ts). With --vault the month note in the plugin's
// journal folder (mcp-server/vaultNotes.ts); otherwise the JSON month memo (design log section 38).
// ---------------------------------------------------------------------------
const journalStore = () => { const root = vaultRoot(); return root ? vaultJournal(root) : jsonJournalStore(() => store.getState(), s => store.apply(s)); };
for (const [name, tool] of Object.entries(journalTools)) {
    handlers[name] = async (inputs: any = {}) => {
        const out = await tool({ store: journalStore(), get: () => store.getState() }, inputs, { today: todayYmd() });
        if (out.state) store.apply(out.state);
        return out.result;
    };
}
