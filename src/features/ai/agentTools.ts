import type {ToolDefinition} from './toolDefinitions';

/**
 * Tools only whatchadoin_ai has (not the MCP or WebMCP contract, D76b covers the planner tools): notes in the vault or,
 * on the web, the JSON memos, and the goal rescan. The vault_* tools exist only in the Obsidian plugin (D18 small toolbox:
 * planner + notes, no shell, git or skills).
 */
const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDefinition =>
    ({type: 'function', function: {name, description, parameters: {type: 'object', properties, ...(required.length ? {required} : {})}}});

const VAULT_TOOLS: ToolDefinition[] = [
    fn('vault_search', 'Searches the vault notes by name and text. Returns paths with a short snippet. Private memos are skipped when access to them is off.', {
        query: {type: 'string', description: 'Words to find (case-insensitive).'},
        limit: {type: 'number', description: 'Most results (default 20, max 50).'},
    }, ['query']),
    fn('vault_read', 'Reads one vault note (vault-relative path, e.g. "wiki/goals/Hajj.md"). Its full text, frontmatter included.', {
        path: {type: 'string', description: 'Vault-relative path of the note.'},
    }, ['path']),
    fn('vault_list', 'Lists the notes and sub-folders of one vault folder ("" = the vault root).', {
        folder: {type: 'string', description: 'Vault-relative folder path.'},
    }),
    fn('vault_backlinks', 'Lists the notes that link to one note.', {
        path: {type: 'string', description: 'Vault-relative path of the note.'},
    }, ['path']),
];

const NOTE_TOOLS = (vault: boolean): ToolDefinition[] => [
    fn('capture_note', `Saves something the user wants remembered ("remember that…") as a new note in the AI folder. Always allowed.`, {
        title: {type: 'string', description: 'Short title.'},
        text: {type: 'string', description: 'The note text (Markdown).'},
    }, ['title', 'text']),
    fn('edit_note', vault
        ? 'Changes a vault note. Safe mode: notes outside the AI folder are not changed; a proposal file is written there instead. Direct mode: the note is changed and the change is logged with an Undo. Read-only folders are never changed. Read the note first and send its whole new text.'
        : 'Changes a memo (by name or id). Safe mode: a proposal memo is written in the AI folder instead. Direct mode: the memo is changed and logged with an Undo. Send its whole new text.', {
        path: {type: 'string', description: vault ? 'Vault-relative path of the note.' : 'Memo name or id.'},
        text: {type: 'string', description: 'The whole new text.'},
        rename: {type: 'string', description: 'Optional new name (no folder, no .md).'},
        why: {type: 'string', description: 'One line: why this change.'},
    }, ['path', 'why']),
    fn('undo_note_change', 'Undoes one logged note change (Direct mode) by its change id. Refused if the note changed since.', {
        changeId: {type: 'string', description: 'The change id from edit_note.'},
    }, ['changeId']),
    fn('rescan_goals', 'Reads the notes changed since the last rescan, finds goals in them (life, routine or money), and adds the new ones to the planner. Skips goals that already exist and goals the user deleted. Run only when the user asks. A scan needing more than one model call is not started until the user agrees to its cost (then call again with confirm: true).', {
        confirm: {type: 'boolean', description: 'true only after the user agreed to a long scan whose cost you told them.'},
    }),
];

export const AGENT_TOOL_NAMES = new Set(['vault_search', 'vault_read', 'vault_list', 'vault_backlinks', 'capture_note', 'edit_note', 'undo_note_change', 'rescan_goals']);

/** whatchadoin_ai's own tools for this surface (the vault ones only inside Obsidian). */
export const agentToolDefinitions = (vault: boolean): ToolDefinition[] => [...(vault ? VAULT_TOOLS : []), ...NOTE_TOOLS(vault)];
