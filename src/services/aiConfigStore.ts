import {dispatchAppEvent} from '../utils/events';
/**
 * AI provider settings (profiles with API keys) live OUTSIDE the planner state file.
 *
 * Why: routine.json is synced by iCloud, tracked by git and may be pushed to a Gist, so a key
 * written there leaks. Where the settings live instead:
 * - inside the Obsidian plugin: the plugin's own data.json (`.obsidian/plugins/whatchadoin/data.json`),
 *   reached through the host bridge (window.__WHATCHADOIN_HOST__.aiConfig);
 * - in the standalone web app: this browser's localStorage (key LOCAL_KEY), never uploaded anywhere.
 */
export interface AIProfile {
    id: string;
    name: string;
    /** anthropic | openai | gemini | groq | openrouter | custom (any OpenAI-compatible endpoint) */
    provider: string;
    model: string;
    apiKey: string;
    customEndpoint?: string;
    /** Chat models this key offered last time we asked the provider (for the model pickers). */
    models?: string[];
}

export interface AIConfig {
    activeProfileId: string;
    profiles: AIProfile[];
}

/** Preserved by the storage manager's legacy-key bridge, so it is a plain localStorage key. */
export const LOCAL_KEY = 'whatchadoin_ai_local_config';
export const AI_CONFIG_EVENT = 'ai_config_updated';

interface HostAIConfig {
    get(): Promise<string | null>;
    set(json: string): Promise<void>;
}

const hostAIConfig = (): HostAIConfig | null => {
    if (typeof window === 'undefined') return null;
    const host = (window as unknown as { __WHATCHADOIN_HOST__?: { aiConfig?: HostAIConfig } }).__WHATCHADOIN_HOST__;
    return host?.aiConfig ?? null;
};

export const defaultAIConfig = (): AIConfig => ({
    activeProfileId: 'anthropic',
    profiles: [
        { id: 'anthropic', name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-5', apiKey: '', customEndpoint: '' },
        { id: 'openai', name: 'OpenAI', provider: 'openai', model: 'gpt-4o', apiKey: '', customEndpoint: '' },
        { id: 'gemini', name: 'Gemini', provider: 'gemini', model: 'gemini-3.8-flash', apiKey: '', customEndpoint: '' },
    ],
});

/** Accepts the current shape, the old flat shape ({provider, model, apiKey}) or junk; always returns a usable config. */
export function normalizeAIConfig(raw: unknown): AIConfig {
    if (!raw || typeof raw !== 'object') return defaultAIConfig();
    const r = raw as Record<string, unknown>;
    if (Array.isArray(r.profiles) && r.profiles.length > 0) {
        const profiles = (r.profiles as Partial<AIProfile>[])
            .filter((p) => p && typeof p === 'object')
            .map((p, i) => ({
                id: String(p.id || `profile-${i}`),
                name: String(p.name || 'Profile'),
                provider: String(p.provider || 'openai'),
                model: String(p.model || ''),
                apiKey: String(p.apiKey || ''),
                customEndpoint: String(p.customEndpoint || ''),
                ...(Array.isArray(p.models) ? {models: p.models.filter((m): m is string => typeof m === 'string').slice(0, 200)} : {}),
            }));
        if (profiles.length === 0) return defaultAIConfig();
        const active = profiles.some((p) => p.id === r.activeProfileId) ? String(r.activeProfileId) : profiles[0]!.id;
        return { activeProfileId: active, profiles };
    }
    if (typeof r.provider === 'string') {
        return normalizeAIConfig({
            activeProfileId: 'default',
            profiles: [{ id: 'default', name: 'Default Profile', provider: r.provider, model: r.model, apiKey: r.apiKey, customEndpoint: r.customEndpoint }],
        });
    }
    return defaultAIConfig();
}

/** True when any profile carries a key: such a config must never be written into the planner state. */
export const hasSecrets = (cfg: unknown): boolean =>
    !!cfg && typeof cfg === 'object' && Array.isArray((cfg as AIConfig).profiles) &&
    (cfg as AIConfig).profiles.some((p) => !!p?.apiKey);

/** The same config with every apiKey blanked (what may appear in routine.json, if anything). */
export function stripSecrets<T>(cfg: T): T {
    if (!cfg || typeof cfg !== 'object' || !Array.isArray((cfg as unknown as AIConfig).profiles)) return cfg;
    const c = cfg as unknown as AIConfig;
    return { ...c, profiles: c.profiles.map((p) => ({ ...p, apiKey: '' })) } as unknown as T;
}

let cache: AIConfig | null = null;

function readLocal(): AIConfig | null {
    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        return raw ? normalizeAIConfig(JSON.parse(raw)) : null;
    } catch {
        return null;
    }
}

/** Synchronous best guess for first render (cache or this browser's copy); loadAIConfig() gives the real value. */
export const peekAIConfig = (): AIConfig => cache ?? readLocal() ?? defaultAIConfig();

/**
 * Loads the settings. `legacy` is the aiConfig found in an old routine.json; when nothing is stored yet
 * it is adopted once (keys included) so an existing user keeps their profiles after the move.
 */
export async function loadAIConfig(legacy?: unknown): Promise<AIConfig> {
    const host = hostAIConfig();
    let stored: AIConfig | null = null;
    if (host) {
        try {
            const raw = await host.get();
            stored = raw ? normalizeAIConfig(JSON.parse(raw)) : null;
        } catch (err) {
            console.error('[aiConfigStore] host read failed', err);
        }
    } else {
        stored = readLocal();
    }
    if (!stored && legacy && typeof legacy === 'object' && Array.isArray((legacy as AIConfig).profiles)) {
        stored = normalizeAIConfig(legacy);
        await saveAIConfig(stored, { silent: true });
    }
    cache = stored ?? defaultAIConfig();
    return cache;
}

export async function saveAIConfig(cfg: AIConfig, opts: { silent?: boolean } = {}): Promise<void> {
    cache = normalizeAIConfig(cfg);
    const json = JSON.stringify(cache);
    const host = hostAIConfig();
    if (host) await host.set(json);
    else {
        try {
            localStorage.setItem(LOCAL_KEY, json);
        } catch { /* storage unavailable: the config lives for this session only */ }
    }
    if (!opts.silent && typeof window !== 'undefined') {
        dispatchAppEvent(AI_CONFIG_EVENT, cache);
    }
}

export const activeProfile = (cfg: AIConfig): AIProfile =>
    cfg.profiles.find((p) => p.id === cfg.activeProfileId) ?? cfg.profiles[0]!;
