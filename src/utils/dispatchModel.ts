/**
 * Content Dispatch: the pure rules (no storage), shared by the app (utils/dispatchStore saves them) and the tools
 * (src/tools/dispatch.ts, run by the MCP and the app).
 */
import type { ActiveSlot, BaseSlotTemplate, CompactDayRecord, ContentDispatchStorage, CreatorPersona, DailyMetrics, PlatformConfig } from '../types/dispatch.ts';
import { addDays, todayYmd } from './localDate.ts';

export const DEFAULT_PERSONAS: CreatorPersona[] = [
    {
        id: 'persona_rawx',
        handle: 'hammaadrawx',
        name: 'Hammaad Rawx',
        chromeProfile: 'Profile 1',
        color: '#E1306C',
        platforms: [
            {
                id: 'plat_rawx_ig',
                platform: 'instagram',
                label: 'Instagram Reels',
                composeUrl: 'https://www.instagram.com/',
                color: '#E1306C',
                weeklySchedule: {}
            },
            {
                id: 'plat_rawx_fb',
                platform: 'facebook',
                label: 'Facebook Page',
                composeUrl: 'https://www.facebook.com/',
                color: '#1877F2',
                weeklySchedule: {}
            }
        ]
    },
    {
        id: 'persona_works',
        handle: 'hammaadworks',
        name: 'Hammaad Works',
        chromeProfile: 'Profile 2',
        color: '#FF0000',
        platforms: [
            {
                id: 'plat_works_yt',
                platform: 'youtube',
                label: 'YouTube Shorts',
                composeUrl: 'https://studio.youtube.com/',
                color: '#FF0000',
                weeklySchedule: {}
            },
            {
                id: 'plat_works_x',
                platform: 'x',
                label: 'X (Twitter)',
                composeUrl: 'https://x.com/compose/post',
                color: '#FFFFFF',
                weeklySchedule: {}
            },
            {
                id: 'plat_works_li',
                platform: 'linkedin',
                label: 'LinkedIn',
                composeUrl: 'https://www.linkedin.com/feed/',
                color: '#0A66C2',
                weeklySchedule: {}
            }
        ]
    },
    {
        id: 'persona_ihsanity',
        handle: 'ihsanity',
        name: 'ihsanity',
        chromeProfile: 'Profile 3',
        color: '#00F5D4',
        platforms: [
            {
                id: 'plat_ih_threads',
                platform: 'threads',
                label: 'Threads',
                composeUrl: 'https://www.threads.net/',
                color: '#EDE7D9',
                weeklySchedule: {}
            },
            {
                id: 'plat_ih_x',
                platform: 'x',
                label: 'X (ihsanity)',
                composeUrl: 'https://x.com/compose/post',
                color: '#FFFFFF',
                weeklySchedule: {}
            }
        ]
    }
];

export function pruneOldDays(data: ContentDispatchStorage, referenceDateStr = todayYmd()): ContentDispatchStorage {
    // Strictly rolling 14-day window: keep today + past 14 days and any future days
    const cutoffDateStr = addDays(referenceDateStr, -14);
    const updatedDays: Record<string, CompactDayRecord> = {};

    for (const [dateStr, dayRecord] of Object.entries(data.days || {})) {
        if (dateStr >= cutoffDateStr) {
            const hasCompleted = (dayRecord.completedSlotIds || []).length > 0;
            const hasAdHoc = (dayRecord.adHocSlots || []).length > 0;
            if (hasCompleted || hasAdHoc) {
                updatedDays[dateStr] = dayRecord;
            }
        }
    }

    return {
        ...data,
        days: updatedDays
    };
}

/** Any stored value as dispatch data: personas and days always present (an empty store gets the default personas). */
export function dispatchDataOf(stored: unknown): ContentDispatchStorage {
    if (!stored) return { personas: DEFAULT_PERSONAS, days: {} };
    try {
        const parsed = (typeof stored === 'string' ? JSON.parse(stored) : { ...(stored as object) }) as ContentDispatchStorage;
        return { ...parsed, personas: Array.isArray(parsed.personas) ? parsed.personas : [], days: parsed.days && typeof parsed.days === 'object' ? parsed.days : {} };
    } catch {
        return { personas: DEFAULT_PERSONAS, days: {} };
    }
}

const dayOf = (data: ContentDispatchStorage, date: string): CompactDayRecord => data.days?.[date] || { completedSlotIds: [], adHocSlots: [] };

/** A slot marked done (or not); `completed` absent = flip. */
export function withSlotToggled(data: ContentDispatchStorage, date: string, slotId: string, completed?: boolean): ContentDispatchStorage {
    const day = dayOf(data, date);
    const done = new Set(day.completedSlotIds || []);
    if (completed ?? !done.has(slotId)) done.add(slotId); else done.delete(slotId);
    return { ...data, days: { ...data.days, [date]: { ...day, completedSlotIds: [...done] } } };
}

/** An ad-hoc post slot added to a day (its id starts with the platform id, which is how a platform finds it). */
export function withAdHocSlot(data: ContentDispatchStorage, date: string, slot: ActiveSlot): ContentDispatchStorage {
    const day = dayOf(data, date);
    return { ...data, days: { ...data.days, [date]: { ...day, adHocSlots: [...(day.adHocSlots || []), slot] } } };
}

/**
 * Returns all active slots for a given platform on dateStr.
 * Combines template slots for that day of week with ad-hoc slots,
 * and sets completed status according to completedSlotIds.
 */
export function getResolvedPlatformSlots(
    data: ContentDispatchStorage,
    dateStr: string,
    platform: PlatformConfig
): ActiveSlot[] {
    const dayRecord = data.days?.[dateStr] || { completedSlotIds: [], adHocSlots: [] };
    const completedSet = new Set(dayRecord.completedSlotIds || []);

    const [y = 2026, m = 1, d = 1] = dateStr.split('-').map(Number);
    const dayOfWeek = new Date(y, m - 1, d).getDay();
    const templateSlots: BaseSlotTemplate[] = platform.weeklySchedule?.[dayOfWeek] || (platform.weeklySchedule as any)?.[String(dayOfWeek)] || [];

    const resolvedTemplateSlots: ActiveSlot[] = templateSlots.map(t => ({
        id: t.id,
        title: t.title,
        notes: t.defaultNotes,
        completed: completedSet.has(t.id),
        isAdHoc: false
    }));

    // Filter ad-hoc slots belonging to this platform
    const platformAdHocSlots: ActiveSlot[] = (dayRecord.adHocSlots || [])
        .filter(slot => slot.id.startsWith(`${platform.id}_`))
        .map(slot => ({
            ...slot,
            completed: completedSet.has(slot.id),
            isAdHoc: true
        }));

    return [...resolvedTemplateSlots, ...platformAdHocSlots];
}

export function calculateDailyMetrics(
    data: ContentDispatchStorage,
    dateStr: string,
    personaFilterId?: string
): DailyMetrics {
    let completed = 0;
    let total = 0;

    const personas = data.personas || [];
    const activePersonas = personaFilterId && personaFilterId !== 'all'
        ? personas.filter(p => p.id === personaFilterId)
        : personas;

    for (const persona of activePersonas) {
        for (const platform of persona.platforms || []) {
            const slots = getResolvedPlatformSlots(data, dateStr, platform);
            total += slots.length;
            completed += slots.filter(s => s.completed).length;
        }
    }

    const remaining = Math.max(0, total - completed);
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 100;
    const isAllComplete = total > 0 && completed >= total;

    return { completed, total, remaining, percentage, isAllComplete };
}

