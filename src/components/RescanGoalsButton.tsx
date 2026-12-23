import {useState} from 'react';
import {ScanSearch} from 'lucide-react';
import {activeProfile, loadAIConfig} from '../services/aiConfigStore';
import {loadAgentSettings} from '../services/agentSettings';
import {dispatchAppEvent} from '../utils/events';
import {toast} from '../utils/toast';
import {friendlyError} from '../features/ai/friendlyError';
import {askConfirm} from './askConfirm';

/** Goals area: "Rescan notes for goals" (D23-D32, manual only). The result toast lists what was added, with Undo. */
export default function RescanGoalsButton() {
    const [busy, setBusy] = useState(false);
    const run = async () => {
        const profile = activeProfile(await loadAIConfig());
        if (!profile.apiKey) {
            toast({message: 'Rescanning needs an AI key.', action: {label: 'Add key', run: () => dispatchAppEvent('open_global_settings', 'ai')}});
            return;
        }
        setBusy(true);
        try {
            const {rescanGoals, TOKENS_PER_PAGE} = await import('../features/ai/goalRescan');
            await rescanGoals({profile, settings: await loadAgentSettings(), publicMode: false, confirmLarge: (notes, pages) => askConfirm({
                title: 'Rescan many notes?',
                message: `${notes} notes changed since the last rescan. Reading them takes ${pages} AI calls, about ${Math.round(pages * TOKENS_PER_PAGE / 1000)}k tokens on your key.`,
                confirmText: 'Rescan',
            })});
        } catch (err) {
            toast(friendlyError(String((err as Error)?.message || err)));
        } finally {
            setBusy(false);
        }
    };
    return (
        // icon only: the Goals pane is narrow and its three tabs need the room; the name is in aria-label and the tooltip
        <button type="button" className="goals-rescan" onClick={() => void run()} disabled={busy} aria-busy={busy}
                aria-label={busy ? 'Rescanning notes for goals…' : 'Rescan notes for goals'}
                title="Rescan notes for goals: read the notes changed since the last rescan and add the goals found in them">
            <ScanSearch size={18} aria-hidden="true" className={busy ? 'spin' : undefined}/>
        </button>
    );
}
