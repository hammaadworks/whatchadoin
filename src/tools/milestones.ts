/**
 * Milestone tools, written once (Phase 4). A date holds one markdown string; blocks are separated by a blank line.
 * Rules: adding the same block twice adds it once (MCP); delete by name removes ONE block (the app's safer rule);
 * the Public switch (decision 1) lives in milestonesPublic by the block's identity and follows add/delete.
 */
import { setMilestonePublic, startsPublic } from '../utils/publicItems.ts';
import { normName, pickName, type SharedTool } from './common.ts';

const BLOCK_SEP = '\n\n';
const blocksOf = (text: string | undefined) => (text ? text.split(BLOCK_SEP) : []);

export const milestoneTools = {
    read_milestones: (s, i = {}) => {
        if (i.date) return { result: { date: i.date, milestone: s.milestones[i.date] || null } };
        const q = normName(i.filter);
        const milestones = q ? Object.fromEntries(Object.entries(s.milestones).filter(([d, v]) => d.includes(q) || normName(v).includes(q))) : s.milestones;
        return { result: { totalMilestones: Object.keys(milestones).length, milestones } };
    },

    set_milestone: (s, i) => {
        const name = pickName(i);
        if (!i.date || !name) throw new Error('date and name are required.');
        const block = (i.tag ? `**@${i.tag}** - **${name}**` : `**${name}**`) + (i.desc ? `\n${i.desc}` : '');
        const existing = s.milestones[i.date];
        if (blocksOf(existing).some((b) => normName(b) === normName(block))) {
            return { result: { success: true, deduped: true, date: i.date, milestone: existing, message: `Milestone '${name}' already exists on ${i.date}; nothing added (idempotent).` } };
        }
        const text = existing ? `${existing}${BLOCK_SEP}${block}` : block;
        const isPublic = startsPublic('milestone', i.isPublic);
        const milestonesPublic = setMilestonePublic(s.milestonesPublic, [], { dates: [i.date], block }, isPublic);
        return { state: { ...s, milestones: { ...s.milestones, [i.date]: text }, milestonesPublic }, result: { success: true, date: i.date, milestone: text, isPublic, message: `Milestone added for ${i.date}: '${name}'.` } };
    },

    /** Deletes one milestone (the first whose text holds `name`), or the whole date without a name. */
    delete_milestone: (s, i) => {
        if (!i.date) throw new Error('date is required.');
        const routine = i.routineId ? s.routines.find((r) => r.id === i.routineId) : undefined;
        if (i.routineId && !routine) throw new Error(`Routine '${i.routineId}' not found.`);
        const map: Record<string, string> = { ...((routine?.milestones as Record<string, string> | undefined) ?? s.milestones) };
        const blocks = blocksOf(map[i.date]);
        if (!blocks.length) throw new Error(`No milestones found on ${i.date}.`);
        const q = normName(i.name ?? i.text);
        const hit = q ? blocks.findIndex((b) => normName(b).includes(q)) : -1;
        if (q && hit === -1) throw new Error(`Milestone '${i.name ?? i.text}' not found on ${i.date}.`);
        const removed = q ? [blocks[hit]!] : blocks;
        const remaining = q ? blocks.filter((_, k) => k !== hit) : [];
        if (remaining.length) map[i.date] = remaining.join(BLOCK_SEP); else delete map[i.date];
        const where = routine ? ` in routine '${routine.name}'` : '';
        const message = `${removed.length === 1 ? 'Milestone' : 'Milestones'} deleted for ${i.date}${where}.`;
        if (routine) return { state: { ...s, routines: s.routines.map((r) => (r.id === routine.id ? { ...r, milestones: map } : r)) }, result: { success: true, date: i.date, routineId: routine.id, message } };
        const milestonesPublic = setMilestonePublic(s.milestonesPublic, removed.map((b) => [i.date, b] as const), null, false);
        return { state: { ...s, milestones: map, milestonesPublic }, result: { success: true, date: i.date, deleted: removed.length, message } };
    }
} satisfies Record<string, SharedTool>;
