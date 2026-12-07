import {dispatchAppEvent} from './events';
import type {ContentDispatchStorage, CreatorPersona, PlatformConfig} from '../types/dispatch';

import { storageManager } from '../services/storageManager';
import { dispatchDataOf, pruneOldDays, withAdHocSlot, withSlotToggled } from './dispatchModel';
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

