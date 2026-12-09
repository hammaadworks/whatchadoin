/** Which template a day uses. Shared by habits (dailyGist) and counters (counterScope); pure. */
import type { Routine } from '../types/routine';
import { weekdayOf } from './localDate.ts';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The template planned for a weekday (0 = Sunday); the mapping may use day names, short or lowercase names, or 0-6 keys. */
export function templateForDay(routine: Routine, dow: number) {
    const templates = routine.templates || [];
    const day = DAY_NAMES[dow]!;
    const m = (routine.dayMapping || {}) as Record<string, string>;
    const id = m[day] || m[day.toLowerCase()] || m[day.slice(0, 3)] || m[day.slice(0, 3).toLowerCase()] || m[String(dow)] || routine.activeTemplateId;
    return templates.find(t => t.id === id) || templates[0] || null;
}

export const templateFor = (routine: Routine, date: string) => templateForDay(routine, weekdayOf(date));
