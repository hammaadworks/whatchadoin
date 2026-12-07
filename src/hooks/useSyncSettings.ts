import {useState} from 'react';
import {saveSyncConfig} from '../sync';

/** The GitHub Gist sync settings as typed in the Settings form. */
export interface SyncForm {
    token: string;
    id: string;
    filename: string;
}

/** Gist sync form state for SettingsModal, seeded from this browser's saved sync settings. */
export function useSyncSettings() {
    const [syncForm, setSyncForm] = useState<SyncForm>({
        token: localStorage.getItem('whatchadoin_gist_token') || '',
        id: localStorage.getItem('whatchadoin_gist_id') || '',
        filename: localStorage.getItem('whatchadoin_gist_filename') || 'whatchadoin_data.json'
    });
    return {syncForm, setSyncForm, saveSyncConfig};
}
