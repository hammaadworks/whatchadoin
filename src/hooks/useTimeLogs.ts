import {useAppState} from './useAppState';
import type {TimeEntry} from '../utils/timeLog';

/** The shared time entries, live (Timelog tab, assistant, MCP file change). */
export const useTimeLogs = (): TimeEntry[] => useAppState(s => s.timeLogs);

/** The running habit timer, if any. */
export const useTimer = () => useAppState(s => s.timer);
