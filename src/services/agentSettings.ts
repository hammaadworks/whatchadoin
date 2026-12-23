import {dispatchAppEvent} from '../utils/events';
/**
 * How whatchadoin_ai behaves (not which model: that is aiConfigStore). One stored value per setting, two homes:
 * - Obsidian plugin: the plugin's data.json, through the host bridge (`agent.get/set`); the plugin enforces the
 *   write mode, read-only folders and private-memo switch itself (D19-D21, D46), so the app cannot talk past them.
 * - web app: this browser's localStorage (key AGENT_LOCAL_KEY), never routine.json.
 */
export type AgentMode = 'safe' | 'direct';

export interface AgentSettings {
    /** The AI's name in the UI and the prompt (R1). */
    name: string;
    /** D19/D20: Safe = write only inside the AI folder (changes elsewhere become proposals); Direct = edit notes, logged with Undo. */
    mode: AgentMode;
    /** D46: OFF = whatchadoin_ai may see a private memo's name but never its text. */
    agentsReadPrivateMemos: boolean;
    /** Typed instructions (the web app has no vault, so no instruction files); added after any files. */
    customInstructions: string;
    /** Plugin only (vault paths); null = auto-detect AGENTS.md, then CLAUDE.md at the vault root. */
    instructionFiles?: string[] | null;
    /** Plugin only: readable, never writable, in both modes (his vault: raw). */
    readOnlyFolders?: string[];
    /** Plugin: the vault folder (D146). Web: a flat memo folder name, default whatchadoin_ai (agentVault.webAiFolder, D148). */
    aiFolder?: string;
}

export const DEFAULT_AI_NAME = 'whatchadoin_ai';
export const AGENT_LOCAL_KEY = 'whatchadoin_ai_agent_settings';
export const AGENT_SETTINGS_EVENT = 'whatchadoin_agent_settings';

export const defaultAgentSettings = (): AgentSettings => ({
    name: DEFAULT_AI_NAME, mode: 'safe', agentsReadPrivateMemos: true, customInstructions: '',
});

export function normalizeAgentSettings(raw: unknown): AgentSettings {
    const d = defaultAgentSettings();
    if (!raw || typeof raw !== 'object') return d;
    const r = raw as Partial<AgentSettings>;
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim()) : undefined);
    return {
        name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : d.name,
        mode: r.mode === 'direct' ? 'direct' : 'safe',
        agentsReadPrivateMemos: r.agentsReadPrivateMemos !== false,
        customInstructions: typeof r.customInstructions === 'string' ? r.customInstructions.slice(0, 20_000) : '',
        ...(r.instructionFiles === null ? {instructionFiles: null} : strings(r.instructionFiles) ? {instructionFiles: strings(r.instructionFiles)} : {}),
        ...(strings(r.readOnlyFolders) ? {readOnlyFolders: strings(r.readOnlyFolders)} : {}),
        ...(typeof r.aiFolder === 'string' && r.aiFolder.trim() ? {aiFolder: r.aiFolder.trim()} : {}),
    };
}

interface HostAgentSettings {
    get(): Promise<unknown>;
    set(patch: Partial<AgentSettings>): Promise<unknown>;
    onChange?(cb: () => void): () => void;
}
const hostAgent = (): HostAgentSettings | null => {
    if (typeof window === 'undefined') return null;
    return (window as unknown as {__WHATCHADOIN_HOST__?: {agent?: HostAgentSettings}}).__WHATCHADOIN_HOST__?.agent ?? null;
};

let cache: AgentSettings | null = null;

function readLocal(): AgentSettings {
    try {
        const raw = localStorage.getItem(AGENT_LOCAL_KEY);
        return normalizeAgentSettings(raw ? JSON.parse(raw) : null);
    } catch {
        return defaultAgentSettings();
    }
}

export const peekAgentSettings = (): AgentSettings => cache ?? (hostAgent() ? defaultAgentSettings() : readLocal());

/** The current settings (the plugin's, read fresh, so a flip in Obsidian's settings counts at once). */
export async function loadAgentSettings(): Promise<AgentSettings> {
    const host = hostAgent();
    cache = host ? normalizeAgentSettings(await host.get()) : readLocal();
    return cache;
}

export async function saveAgentSettings(patch: Partial<AgentSettings>): Promise<AgentSettings> {
    const host = hostAgent();
    if (host) cache = normalizeAgentSettings(await host.set(patch));
    else {
        cache = normalizeAgentSettings({...readLocal(), ...patch});
        try { localStorage.setItem(AGENT_LOCAL_KEY, JSON.stringify(cache)); } catch { /* storage blocked: this session only */ }
    }
    dispatchAppEvent(AGENT_SETTINGS_EVENT, cache);
    return cache;
}

/** Calls `cb` with fresh settings whenever they change here or in Obsidian (settings tab, command palette). */
export function onAgentSettings(cb: (s: AgentSettings) => void): () => void {
    const onLocal = (e: Event) => cb((e as CustomEvent<AgentSettings>).detail);
    window.addEventListener(AGENT_SETTINGS_EVENT, onLocal);
    const offHost = hostAgent()?.onChange?.(() => { void loadAgentSettings().then(cb); });
    return () => { window.removeEventListener(AGENT_SETTINGS_EVENT, onLocal); offHost?.(); };
}
