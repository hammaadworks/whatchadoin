/**
 * Which template each device shows, per routine. Device view, so it lives in localStorage, never in the shared file:
 * writing it on every open raced iCloud and made conflicts between Mac and phone (2026-12-11). The file's
 * activeTemplateId is only the default for a device that has not picked one, and a deliberate switch (MCP, new routine).
 */
const KEY = 'whatchadoin_view_template';

export function readViewTemplates(): Record<string, string> {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}

export function writeViewTemplates(v: Record<string, string>): void {
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage unavailable: the view still switches in memory */ }
}

/** The template this device shows for a routine, if it picked one. */
export const viewTemplateOf = (routineId: string): string | undefined => readViewTemplates()[routineId];
