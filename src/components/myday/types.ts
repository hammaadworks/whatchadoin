import type {Habit} from '../../types/routine';

/** A My Day block as the view handles it (a template block plus layout fields and the extras it may carry). */
export interface Block {
    id: string;
    originalId?: string;
    name: string;
    startTime: number;
    duration: number;
    actualStartTime?: number;
    actualDuration?: number;
    color?: string;
    habitId?: string;
    isWrapFirst?: boolean;
    isWrapSecond?: boolean;
    colIndex?: number;
    width?: number;
    left?: number;
    isPublic?: boolean;

    [key: string]: any;
}

export interface Template {
    id: string;
    name: string;
    blocks: Block[];
}

/** One write to the active routine: any of its templates, active template, day mapping and habits. */
export type RoutineUpdate = Partial<{
    templates: Template[], activeTemplateId: string, dayMapping: Record<string, string>, habits: Habit[]
}>;
