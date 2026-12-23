import type {AIConfig, AIProfile} from '../../services/aiConfigStore';
import type {TalkProvider} from './types';

/**
 * Live models (checked 2026-12-22, docs/TALK_MODE.md): Gemini Live 1 is Google's recommended live model; gpt-realtime-2.1
 * is OpenAI's current Realtime model. Claude has no realtime audio API, so a Claude-only setup cannot Talk.
 */
export const TALK_MODELS: Record<TalkProvider, string> = {gemini: 'gemini-live-1', openai: 'gpt-realtime-2.1'};

export type TalkChoice = {profile: AIProfile; provider: TalkProvider; model: string} | {problem: string; needsKey: boolean};

/** The active profile if it can Talk, else the first keyed Gemini or OpenAI profile; else why not, in one sentence. */
export function pickTalkProfile(cfg: AIConfig, activeId = cfg.activeProfileId): TalkChoice {
    const can = (p: AIProfile): p is AIProfile & {provider: TalkProvider} => !!p.apiKey && (p.provider === 'gemini' || p.provider === 'openai');
    const active = cfg.profiles.find(p => p.id === activeId);
    const p = active && can(active) ? active : cfg.profiles.find(can);
    if (p) return {profile: p, provider: p.provider as TalkProvider, model: TALK_MODELS[p.provider as TalkProvider]};
    const anyKey = cfg.profiles.some(x => !!x.apiKey);
    return anyKey
        ? {problem: 'Talk needs a Gemini or OpenAI key (Claude has no live voice yet). Add one in Settings → AI.', needsKey: true}
        : {problem: 'Add a Gemini or OpenAI key in Settings → AI to talk.', needsKey: true};
}
