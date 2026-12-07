import {useEffect, useState} from 'react';
import {storageManager} from '../services/storageManager';
import type {TimeEntry} from '../utils/timeLog';

/** The shared time entries, live (Timelog tab, assistant, MCP file change). */
export function useTimeLogs(): TimeEntry[] {
    const [list, setList] = useState(() => storageManager.getState().timeLogs);
    useEffect(() => storageManager.subscribe(s => setList(s.timeLogs)), []);
    return list;
}
