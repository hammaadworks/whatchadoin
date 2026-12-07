/** Content Dispatch tools, written once (Phase 4). Rules in utils/dispatchModel (the app's tab uses them too). */
import type { ContentDispatchStorage } from '../types/dispatch.ts';
import type { WhatchadoinState } from '../types/schema.ts';
import { calculateDailyMetrics, dispatchDataOf, getResolvedPlatformSlots, pruneOldDays, withAdHocSlot, withSlotToggled } from '../utils/dispatchModel.ts';
import { todayYmd } from '../utils/localDate.ts';
import { deduped, findExisting, newId, normName, type SharedTool } from './common.ts';

/** Saved like the tab saves: old empty days pruned (14-day window). */
const withDispatch = (s: WhatchadoinState, data: ContentDispatchStorage, today: string): WhatchadoinState => ({ ...s, contentDispatch: pruneOldDays(data, today) as WhatchadoinState['contentDispatch'] });

export const dispatchTools = {
    /** The day as the tab shows it: the active persona's platforms with their resolved slots, and the day's metrics. */
    read_dispatch: (s, i = {}, ctx = {}) => {
        const data = dispatchDataOf(s.contentDispatch);
        const date = i.date || ctx.today || todayYmd();
        const persona = data.personas.find((p) => p.id === data.selectedPersonaId) || data.personas[0];
        const platforms = (persona?.platforms || []).map((p) => ({ id: p.id, platform: p.platform, label: p.label, slots: getResolvedPlatformSlots(data, date, p) }));
        return { result: { date, activePersona: persona ? { id: persona.id, name: persona.name, handle: persona.handle } : null, totalPersonas: data.personas.length, metrics: calculateDailyMetrics(data, date, persona?.id), platforms } };
    },

    toggle_dispatch_slot: (s, i, ctx = {}) => {
        if (!i.slotId) throw new Error('slotId is required.');
        const today = ctx.today || todayYmd();
        const date = i.date || today;
        const data = withSlotToggled(dispatchDataOf(s.contentDispatch), date, String(i.slotId), i.completed === undefined ? undefined : Boolean(i.completed));
        const completed = (data.days[date]?.completedSlotIds || []).includes(String(i.slotId));
        return { state: withDispatch(s, data, today), result: { success: true, slotId: i.slotId, date, completed, message: `Dispatch slot '${i.slotId}' marked ${completed ? 'done' : 'not done'} for ${date}.` } };
    },

    add_dispatch_slot: (s, i, ctx = {}) => {
        const platformId = i.platformId || i.platform;
        const title = String(i.title ?? i.topic ?? '').trim();
        if (!platformId || !title) throw new Error('platformId and title are required.');
        const today = ctx.today || todayYmd();
        const date = i.date || today;
        const data = dispatchDataOf(s.contentDispatch);
        const slots = data.days[date]?.adHocSlots || [];
        const existing = findExisting(slots, i, (x) => `${String(x.id).split('_adhoc_')[0]}|${normName(x.title)}`, `${platformId}|${normName(title)}`);
        if (existing) return { result: deduped('slot', existing.title, existing) };
        const slot = { id: newId(i, { newId: () => `${platformId}_adhoc_${(ctx.now ?? new Date()).getTime()}` }), title, completed: false, isAdHoc: true, ...(i.notes ? { notes: String(i.notes) } : {}) };
        return { state: withDispatch(s, withAdHocSlot(data, date, slot), today), result: { success: true, slot, message: `Ad-hoc dispatch post '${title}' scheduled for ${date}.` } };
    }
} satisfies Record<string, SharedTool>;
