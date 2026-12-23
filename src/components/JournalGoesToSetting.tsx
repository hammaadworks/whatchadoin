import {useEffect, useState} from 'react';
import Dropdown from './Dropdown';
import {getVaultMemos, type JournalSetup, type VaultMemoConfig} from '../services/vaultMemos';
import {JOURNAL_GOES_TO, JOURNAL_GOES_TO_LABEL, journalGoesToOf} from '../utils/journalNotes';

const labelStyle = {fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-secondary)'} as const;
const helpStyle = {fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5} as const;
const rowsStyle = {display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '4px 12px', fontSize: '0.8rem', margin: 0} as const;
const valueStyle = {margin: 0, color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', overflowWrap: 'anywhere'} as const;

/** Label / value rows, read-only: these are changed in Obsidian's settings for whatchadoin. */
function Rows({rows}: {rows: Array<[string, string]>}) {
    return (
        <dl style={rowsStyle}>
            {rows.map(([k, v]) => <div key={k} style={{display: 'contents'}}>
                <dt style={{color: 'var(--text-secondary)'}}>{k}</dt>
                <dd style={valueStyle}>{v}</dd>
            </div>)}
        </dl>
    );
}

/**
 * Settings → "Journal goes to" (D145), Obsidian plugin only: one note per month (default), one note per day, or
 * Obsidian's daily notes (D135). One stored value in the plugin's data.json, read by the app, the plugin and the MCP.
 * The folder and the name formats are shown here and changed in Obsidian's settings for whatchadoin (with a live
 * preview and checks there). The web app has no vault: it keeps one memo per month and shows none of this.
 */
export default function JournalGoesToSetting() {
    const vault = getVaultMemos();
    const [setup, setSetup] = useState<JournalSetup | null>(null);
    useEffect(() => { if (vault) void vault.journalSetup().then(setSetup).catch(() => setSetup(null)); }, [vault]);
    if (!vault || !setup) return null;
    const dn = setup.dailyNotes;
    return (
        <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
            <label style={labelStyle}>Journal goes to</label>
            <Dropdown
                options={JOURNAL_GOES_TO.map(v => ({value: v, label: JOURNAL_GOES_TO_LABEL[v]}))}
                value={setup.goesTo}
                onChange={(val) => void vault.journalSetMode(journalGoesToOf(val)).then(setSetup)}
            />
            <span style={helpStyle}>
                {setup.goesTo === 'daily-notes'
                    ? `Each Daily Gist entry goes under "## whatchadoin" in that day's daily note (${dn.folder || 'the vault root'}, named ${dn.format}${dn.template ? ', from your template' : ''}). Nothing else in the note changes.`
                    : `Each Daily Gist entry is appended to one note per ${setup.goesTo === 'month' ? 'month' : 'day'} in your journal folder: just what you write, with its time. No template.`}
                {' '}Reading the journal covers every place, so switching loses nothing.
            </span>
            <Rows rows={[
                ['Today’s entry', setup.target],
                ['Month note name', setup.monthFormat],
                ['Day note name', setup.dayFormat],
            ]}/>
            <span style={helpStyle}>Name formats are changed in Obsidian → Settings → whatchadoin → Journal.</span>
        </div>
    );
}

/** Settings → Folders (D146), Obsidian plugin only: whatchadoin's three vault folders, changed in Obsidian's settings. */
export function VaultFoldersSetting() {
    const vault = getVaultMemos();
    const [cfg, setCfg] = useState<VaultMemoConfig | null>(null);
    useEffect(() => { if (vault) void vault.config().then(setCfg).catch(() => setCfg(null)); }, [vault]);
    if (!vault || !cfg) return null;
    return (
        <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
            <label style={labelStyle}>Folders</label>
            <Rows rows={[
                ['AI', cfg.aiFolder],
                ['Memo', cfg.memoFolder],
                ['Journal', cfg.journalFolder ?? ''],
            ]}/>
            <span style={helpStyle}>Where whatchadoin keeps its notes in your vault. Change them in Obsidian → Settings → whatchadoin → Folders.</span>
        </div>
    );
}
