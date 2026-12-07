export interface Goal {
    id: string;
    name: string;
    color?: string;
    /** Life area (utils/lifeAreas): when set, the colour comes from the area. */
    areaId?: string;
    cost?: number;
    notes?: string;
    targetDate?: string;
    createdAt?: string;
    completedAt?: string;
    isPublic?: boolean;
    addressed?: boolean;
    linkedHabits?: string[];
    /** Vault path of the note with this goal's why and plan (one truth: the app keeps status and amounts, the note keeps the story). */
    noteLink?: string;
    [key: string]: unknown;
}

export interface LifeGoal extends Goal {
    type?: 'life';
}

export interface MoneyGoal extends Goal {
    type?: 'money';
}

export interface WalletGoal extends Goal {
    category: 'Life' | 'Routine' | 'Money' | string;
    type: 'life' | 'routine' | 'money' | string;
}
