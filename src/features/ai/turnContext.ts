import {loadAgentSettings, type AgentSettings} from '../../services/agentSettings';
import {getAgentVault} from '../../services/agentVault';
import {getVaultMemos} from '../../services/vaultMemos';
import type {InstructionFile} from './agentContext';

/** What whatchadoin_ai needs for a turn, read fresh each time (settings may change in Obsidian, files on disk). */
export async function loadTurnContext(): Promise<{settings: AgentSettings; instructions: InstructionFile[]; insightsTarget: string}> {
    const [settings, instructions, cfg] = await Promise.all([
        loadAgentSettings(),
        getAgentVault()?.instructions().catch(() => []) ?? Promise.resolve([]),
        getVaultMemos()?.config().catch(() => null) ?? Promise.resolve(null),
    ]);
    return {settings, instructions, insightsTarget: cfg?.insightsTarget || ''};
}

