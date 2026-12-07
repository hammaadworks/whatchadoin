import {dispatchAppEvent} from './events';
import type {ContentDispatchStorage, CreatorPersona, PlatformConfig, CompactDayRecord} from '../types/dispatch';

import { storageManager } from '../services/storageManager';
import { DEFAULT_PERSONAS, dispatchDataOf, pruneOldDays, withAdHocSlot, withSlotToggled } from './dispatchModel';
export * from './dispatchModel';
import { addDays, todayYmd } from './localDate';


export function getMinAllowedDateStr(referenceDateStr = todayYmd()): string {
    return addDays(referenceDateStr, -14);
}

export function loadDispatchData(): ContentDispatchStorage {
    return dispatchDataOf(storageManager.getContentDispatch());
}

export function saveDispatchData(data: ContentDispatchStorage): void {
    try {
        const pruned = pruneOldDays(data);
        storageManager.updateContentDispatch(pruned);
        if (typeof window !== 'undefined') {
            dispatchAppEvent('whatchadoin_dispatch_updated');
        }
    } catch (e) {
        console.error('Failed to save content dispatch data:', e);
    }
}

export function toggleSlotCompletion(
    data: ContentDispatchStorage,
    dateStr: string,
    slotId: string
): ContentDispatchStorage {
    const updated = withSlotToggled(data, dateStr, slotId);
    saveDispatchData(updated);
    return updated;
}

export function addAdHocSlot(
    data: ContentDispatchStorage,
    dateStr: string,
    platformId: string,
    title: string
): ContentDispatchStorage {
    if (!title.trim()) return data;
    const updated = withAdHocSlot(data, dateStr, { id: `${platformId}_adhoc_${Date.now()}`, title: title.trim(), completed: false, isAdHoc: true });
    saveDispatchData(updated);
    return updated;
}

export function deleteSlot(
    data: ContentDispatchStorage,
    dateStr: string,
    slotId: string
): ContentDispatchStorage {
    const dayRecord = data.days?.[dateStr];
    if (!dayRecord) return data;

    const completedSet = new Set(dayRecord.completedSlotIds || []);
    completedSet.delete(slotId);

    const updatedAdHoc = (dayRecord.adHocSlots || []).filter(s => s.id !== slotId);

    const updatedDays = {
        ...data.days,
        [dateStr]: {
            ...dayRecord,
            completedSlotIds: Array.from(completedSet),
            adHocSlots: updatedAdHoc
        }
    };

    const updated = { ...data, days: updatedDays };
    saveDispatchData(updated);
    return updated;
}

export function mergeDispatchData(
    currentData: ContentDispatchStorage | null,
    incomingData: Partial<ContentDispatchStorage>
): ContentDispatchStorage {
    const base = currentData || { personas: DEFAULT_PERSONAS, days: {} };
    if (!incomingData || typeof incomingData !== 'object') return base;

    // Merge personas non-destructively: preserve existing personas, add new incoming ones
    const existingPersonaMap = new Map((base.personas || []).map(p => [p.id, p]));
    const mergedPersonas = [...(base.personas || [])];

    for (const incPersona of incomingData.personas || []) {
        if (!incPersona || !incPersona.id) continue;
        if (!existingPersonaMap.has(incPersona.id)) {
            mergedPersonas.push(incPersona);
            existingPersonaMap.set(incPersona.id, incPersona);
        }
    }

    // Merge day records
    const mergedDays: Record<string, CompactDayRecord> = { ...(base.days || {}) };
    for (const [dateStr, incDay] of Object.entries(incomingData.days || {})) {
        if (!incDay) continue;
        const curDay = mergedDays[dateStr];
        if (!curDay) {
            mergedDays[dateStr] = incDay;
        } else {
            const completedSet = new Set([...(curDay.completedSlotIds || []), ...(incDay.completedSlotIds || [])]);
            const existingAdHocIds = new Set((curDay.adHocSlots || []).map(s => s.id));
            const mergedAdHoc = [...(curDay.adHocSlots || [])];
            for (const slot of incDay.adHocSlots || []) {
                if (slot && !existingAdHocIds.has(slot.id)) {
                    mergedAdHoc.push(slot);
                    existingAdHocIds.add(slot.id);
                }
            }
            mergedDays[dateStr] = {
                completedSlotIds: Array.from(completedSet),
                adHocSlots: mergedAdHoc
            };
        }
    }

    return {
        personas: mergedPersonas,
        days: mergedDays,
        selectedPersonaId: base.selectedPersonaId || incomingData.selectedPersonaId
    };
}

export function addOrUpdatePlatform(
    data: ContentDispatchStorage,
    personaId: string,
    platform: PlatformConfig
): ContentDispatchStorage {
    const updatedPersonas = (data.personas || []).map(p => {
        if (p.id !== personaId) return p;
        const existingIdx = (p.platforms || []).findIndex(plat => plat.id === platform.id);
        let updatedPlatforms = [...(p.platforms || [])];
        if (existingIdx >= 0) {
            updatedPlatforms[existingIdx] = platform;
        } else {
            updatedPlatforms.push(platform);
        }
        return { ...p, platforms: updatedPlatforms };
    });
    const updated = { ...data, personas: updatedPersonas };
    saveDispatchData(updated);
    return updated;
}

export function deletePlatform(
    data: ContentDispatchStorage,
    personaId: string,
    platformId: string
): ContentDispatchStorage {
    const updatedPersonas = (data.personas || []).map(p => {
        if (p.id !== personaId) return p;
        return {
            ...p,
            platforms: (p.platforms || []).filter(plat => plat.id !== platformId)
        };
    });
    const updated = { ...data, personas: updatedPersonas };
    saveDispatchData(updated);
    return updated;
}

export function addOrUpdatePersona(
    data: ContentDispatchStorage,
    persona: CreatorPersona
): ContentDispatchStorage {
    const existingIdx = (data.personas || []).findIndex(p => p.id === persona.id);
    let updatedPersonas = [...(data.personas || [])];
    if (existingIdx >= 0) {
        updatedPersonas[existingIdx] = persona;
    } else {
        updatedPersonas.push(persona);
    }
    const updated = { ...data, personas: updatedPersonas };
    saveDispatchData(updated);
    return updated;
}

export function deletePersona(
    data: ContentDispatchStorage,
    personaId: string
): ContentDispatchStorage {
    const updatedPersonas = (data.personas || []).filter(p => p.id !== personaId);
    const updated = {
        ...data,
        personas: updatedPersonas,
        selectedPersonaId: data.selectedPersonaId === personaId ? 'all' : data.selectedPersonaId
    };
    saveDispatchData(updated);
    return updated;
}

/**
 * Designated Chrome Profile Launcher:
 * Attempts to hit the local Vite endpoint `/api/launch-chrome`.
 * If running on remote/offline or on error, falls back to `window.open(url, '_blank')`.
 */
export async function launchChromeProfile(profileName: string, targetUrl: string): Promise<{ success: boolean; fallbackUsed?: boolean }> {
    if (!targetUrl) return { success: false };

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 600);

        const response = await fetch(
            `/api/launch-chrome?profile=${encodeURIComponent(profileName)}&url=${encodeURIComponent(targetUrl)}`,
            { signal: controller.signal }
        );
        clearTimeout(timeoutId);

        if (response.ok) {
            const data = await response.json();
            if (data.success) {
                return { success: true };
            }
        }
    } catch {
        // Endpoint not running or fetch timed out / remote host
    }

    // Fallback: open URL directly in browser
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
    return { success: true, fallbackUsed: true };
}
