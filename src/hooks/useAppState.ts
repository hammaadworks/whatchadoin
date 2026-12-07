import {useSyncExternalStore} from 'react';
import {storageManager} from '../services/storageManager';
import type {WhatchadoinState} from '../types/schema';

const subscribe = (onChange: () => void) => storageManager.subscribe(onChange);

/** A slice of the planner state, live for every writer (this screen, the assistant, the MCP via the file). */
export function useAppState<T>(select: (s: WhatchadoinState) => T): T {
    return useSyncExternalStore(subscribe, () => select(storageManager.getState()));
}
