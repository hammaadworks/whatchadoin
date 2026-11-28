import type { Routine } from '../types/routine';
import { storageManager } from '../services/storageManager';

export const loadRoutines = (): Routine[] => {
    return storageManager.getRoutines();
};

export const saveRoutines = (routines: Routine[]): void => {
    storageManager.updateRoutines(routines);
};

export const loadActiveRoutineId = (): string => {
    return storageManager.getState().activeRoutineId;
};

export const saveActiveRoutineId = (id: string): void => {
    storageManager.setActiveRoutineId(id);
};
