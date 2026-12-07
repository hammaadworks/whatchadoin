import {dispatchAppEvent} from '../utils/events';
import {getVaultMemos} from './vaultMemos';
import {storageManager} from './storageManager';
import {jsonMemoStore, vaultMemoStore, type MemoStore} from '../tools/memos';

/**
 * The app's memo store: vault notes in plugin mode (the same ones the Memo tab shows), else the JSON memos in the state.
 * Every write tells MemoPane to refresh (vault mode also refreshes from the vault's own change events).
 */
export function appMemoStore(): MemoStore {
    const vault = getVaultMemos();
    const store = vault
        ? vaultMemoStore(vault, () => storageManager.getState().routines.map(r => r.name || ''))
        : jsonMemoStore(() => storageManager.getState(), s => { storageManager.updateState(() => s); });
    const changed = <T,>(p: Promise<T>) => p.then(v => { dispatchAppEvent('whatchadoin_memos_updated'); return v; });
    return {
        list: r => store.list(r),
        create: (r, d) => changed(store.create(r, d)),
        edit: (r, m, c) => changed(store.edit(r, m, c)),
        remove: (r, m) => changed(store.remove(r, m))
    };
}
