import {useEffect, useState} from 'react';
import Dropdown from './Dropdown';
import {getVaultMemos, type JournalSetup} from '../services/vaultMemos';

/**
 * Settings → "Journal goes to" (D135), Obsidian plugin only: the user's daily notes or one note per month. One stored
 * value in the plugin's data.json, read by the app, the plugin and the MCP. The web app has no vault, so it keeps
 * month notes and this setting is not shown there.
 */
export default function JournalGoesToSetting() {
    const vault = getVaultMemos();
    const [setup, setSetup] = useState<JournalSetup | null>(null);
    useEffect(() => { if (vault) void vault.journalSetup().then(setSetup).catch(() => setSetup(null)); }, [vault]);
    if (!vault || !setup) return null;
    const dn = setup.dailyNotes;
    const where = `${dn.folder || 'the vault root'}, named ${dn.format}${dn.template ? `, from your template` : ''}`;
    return (
        <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
            <label style={{fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-secondary)'}}>
                Journal goes to
            </label>
            <Dropdown
                options={[{value: 'daily', label: 'Your daily notes'}, {value: 'month', label: 'One note per month'}]}
                value={setup.mode}
                onChange={(val) => void vault.journalSetMode(val === 'daily' ? 'daily' : 'month').then(setSetup)}
            />
            <span style={{fontSize: '0.8rem', color: 'var(--text-secondary)'}}>
                {setup.mode === 'daily'
                    ? `Each Daily Gist entry goes under "whatchadoin" in that day's note (${where}). Nothing else in the note changes.`
                    : 'Each Daily Gist entry goes to one note per month in the journal folder.'}
                {' '}Reading the journal covers both, so switching loses nothing.
                {!setup.chosen && (setup.dailyNotesOn ? ' Chosen for you because Daily Notes is on.' : ' Chosen for you because Daily Notes is off.')}
            </span>
        </div>
    );
}
