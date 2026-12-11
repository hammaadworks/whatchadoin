/**
 * Schedule tools, written once (Phase 4; the MCP's handlers, themselves ported from the app, were the reference):
 * day templates, the weekday → template mapping, and My Day blocks. A block is always a scheduled habit (his rule
 * 2026-12-06); its name, colour and Public switch come from the habit (D81). Editing one day of a template that other
 * days share first gives that day its own copy, so the other days do not change.
 */
import type { Habit, Routine, Template, TemplateBlock } from '../types/routine.ts';
import { parseDuration } from '../utils.ts';
import { habitsOf } from '../utils/dailyGist.ts';
import { findByNameOrId } from '../utils/lookup.ts';
import { todayYmd } from '../utils/localDate.ts';
import { templateFor } from '../utils/templateDay.ts';
import { DAYS_OF_WEEK, formatMinutesToTime, normalizeDayMapping, normalizeDayName, parseTimeStringToMinutes } from '../utils/time.ts';
import { activeRoutine, deduped, findExisting, newId, normName, pickName, withActiveRoutine, type SharedTool, type ToolCtx } from './common.ts';

type Mapping = Record<string, string>;

const freshId = (ctx: ToolCtx) => ctx.newId?.() ?? crypto.randomUUID();
const startOf = (b: { startTime: unknown }) => (typeof b.startTime === 'number' ? b.startTime : parseTimeStringToMinutes(b.startTime as string));
const minutesOf = (v: unknown, fallback = 0) => (typeof v === 'number' ? v : parseDuration(v as string) || fallback);
const habitMinutes = (h: Habit) => (typeof h.duration === 'number' ? h.duration : parseDuration((h.duration || h.time || '15m') as string));

/** A working copy of the active routine's templates and day mapping; `commit` writes both back. */
function schedule(r: Routine) {
    return { templates: [...(r.templates || [])], mapping: normalizeDayMapping(r.dayMapping as Mapping) as Mapping };
}

/** Gives `day` its own copy of `t` when other days share it, so an edit touches only that day. */
function uncoupleDay(templates: Template[], mapping: Mapping, day: string, t: Template, ctx: ToolCtx): Template {
    if (!DAYS_OF_WEEK.some((d) => mapping[d] === t.id && d !== day)) return t;
    const copy = { ...t, id: freshId(ctx), name: `${t.name} (${day})`, blocks: (t.blocks || []).map((b) => ({ ...b })) };
    templates.push(copy);
    mapping[day] = copy.id;
    return copy;
}

/** The template a day uses, created when the day has none. */
function dayTemplate(templates: Template[], mapping: Mapping, day: string, ctx: ToolCtx): Template {
    const found = mapping[day] ? templates.find((t) => t.id === mapping[day]) : undefined;
    if (found) return found;
    const t = { id: freshId(ctx), name: `${day} Schedule`, blocks: [] } as Template;
    templates.push(t);
    mapping[day] = t.id;
    return t;
}

/** No day given: the template on screen (in the app), else today's, else the file's default. */
function defaultTemplate(templates: Template[], r: Routine, ctx: ToolCtx): Template {
    const viewed = ctx.viewTemplateOf?.(r.id);
    const todays = templateFor({...r, templates}, ctx.today || todayYmd());
    const found = templates.find((t) => t.id === viewed) || (todays && templates.find((t) => t.id === todays.id)) || templates.find((t) => t.id === r.activeTemplateId) || templates[0];
    if (found) return found;
    const t = { id: freshId(ctx), name: 'Default Template', blocks: [] } as Template;
    templates.push(t);
    return t;
}

function overlapNote(blocks: TemplateBlock[], start: number, dur: number, exceptId?: string): string {
    const hits = blocks.filter((b) => b.id !== exceptId && Math.max(start, startOf(b)) < Math.min(start + dur, startOf(b) + minutesOf(b.duration)));
    return hits.length ? ` (Note: Overlaps with ${hits.map((b) => `'${b.name}' at ${formatMinutesToTime(startOf(b))}`).join(', ')}.)` : '';
}

const put = (templates: Template[], t: Template) => templates.map((x) => (x.id === t.id ? t : x));
const dayOf = (v: unknown, label = 'day') => {
    const d = normalizeDayName(v as string);
    if (!d) throw new Error(`Invalid ${label} '${v}'. Expected Monday - Sunday (or 0-6, 0=Sunday).`);
    return d;
};

export const scheduleTools = {
    create_template: (s, i, ctx = {}) => {
        const name = pickName(i);
        if (!name) throw new Error('Template name is required.');
        const templates = activeRoutine(s).templates || [];
        const existing = findExisting(templates, i, (t) => normName(t.name), normName(name));
        if (existing) return { result: deduped('template', existing.name, existing) };
        const template = { id: newId(i, ctx), name, blocks: [] } as Template;
        return { state: withActiveRoutine(s, { templates: [...templates, template] }), result: { success: true, template, message: `Created daily template '${name}'.` } };
    },

    /** Schema: { templateId, name = the NEW name }. Older form: { name = lookup, newName }. */
    edit_template: (s, i) => {
        const templates = activeRoutine(s).templates || [];
        const newName = i.newName ?? (i.templateId ? i.name : undefined);
        const lookup = i.newName ? i.name : undefined;
        const t = findByNameOrId(templates, i.templateId, lookup);
        if (!t) throw new Error(`Template '${i.templateId || lookup}' not found.`);
        if (!newName || !String(newName).trim()) throw new Error('A new template name is required (name with templateId, or newName).');
        const renamed = { ...t, name: String(newName).trim() };
        return { state: withActiveRoutine(s, { templates: put(templates, renamed) }), result: { success: true, template: renamed, message: `Renamed template to '${renamed.name}'.` } };
    },

    /** Days that used it move to the first remaining template. */
    delete_template: (s, i) => {
        const r = activeRoutine(s);
        const templates = r.templates || [];
        if (templates.length <= 1) throw new Error('Cannot delete the only template in routine.');
        const target = findByNameOrId(templates, i.templateId, i.name);
        if (!target) throw new Error(`Template '${i.templateId || i.name}' not found.`);
        const remaining = templates.filter((t) => t !== target);
        const fallback = remaining[0]!.id;
        const mapping = normalizeDayMapping(r.dayMapping as Mapping) as Mapping;
        for (const d of DAYS_OF_WEEK) if (mapping[d] === target.id) mapping[d] = fallback;
        const patch: Partial<Routine> = { templates: remaining, dayMapping: mapping, ...(r.activeTemplateId === target.id ? { activeTemplateId: fallback } : {}) };
        return { state: withActiveRoutine(s, patch), result: { success: true, message: `Deleted template '${target.name}'.` } };
    },

    /** day: 'Monday', 'mon' or 0-6 (0 = Sunday); always stored as the full weekday name. */
    map_template_to_day: (s, i) => {
        if (i.day === undefined || i.day === null || i.day === '') throw new Error('day is required.');
        const day = dayOf(i.day);
        const r = activeRoutine(s);
        const t = findByNameOrId(r.templates || [], i.templateId, i.templateName);
        if (!t) throw new Error(`Template '${i.templateId || i.templateName}' not found.`);
        const dayMapping = { ...normalizeDayMapping(r.dayMapping as Mapping), [day]: t.id };
        return { state: withActiveRoutine(s, { dayMapping }), result: { success: true, day, templateName: t.name, message: `Mapped ${day} to template '${t.name}'.` } };
    },

    /** Idempotent: the same habit at the same start and length on the target template is returned, not added twice. */
    schedule_myday_block: (s, i, ctx = {}) => {
        const name = pickName(i) || i.habitName;
        const startIn = i.startTime ?? i.time ?? i.start;
        if (!name || startIn === undefined) throw new Error('name and startTime are required.');
        const r = activeRoutine(s);
        const habit = habitsOf(r).find((x) => normName(x.name) === normName(name));
        if (!habit) throw new Error(`No habit named '${name}'. Create the habit first (add_habit), then schedule it.`);
        const { templates, mapping } = schedule(r);
        const day = i.day !== undefined ? dayOf(i.day) : null;
        let target: Template;
        if (i.templateId) {
            const t = templates.find((x) => x.id === i.templateId);
            if (!t) throw new Error(`Template '${i.templateId}' not found.`);
            target = t;
        } else target = day ? dayTemplate(templates, mapping, day, ctx) : defaultTemplate(templates, r, ctx);
        const start = parseTimeStringToMinutes(startIn);
        const lengthIn = i.duration ?? i.dur; // no length given: the habit's own
        const duration = lengthIn !== undefined && lengthIn !== '' ? parseDuration(lengthIn) : habitMinutes(habit);
        const already = (target.blocks || []).find((b) => normName(b.name) === normName(name) && startOf(b) === start && minutesOf(b.duration) === duration);
        if (already && i.allowDuplicate !== true) return { result: deduped('block', already.name, already) };
        if (day && !i.templateId) target = uncoupleDay(templates, mapping, day, target, ctx);
        const block = { id: newId(i, ctx), name: habit.name, startTime: start, duration, habitId: habit.id } as TemplateBlock;
        const note = overlapNote(target.blocks || [], start, duration);
        const updated = { ...target, blocks: [...(target.blocks || []), block] };
        return {
            state: withActiveRoutine(s, { templates: put(templates, updated), dayMapping: mapping }),
            result: { success: true, block, time: `${formatMinutesToTime(start)} - ${formatMinutesToTime(start + duration)}`, message: `Scheduled block '${name}' on ${day || updated.name} at ${formatMinutesToTime(start)} (${duration} min).${note}` }
        };
    },

    /** Moves a scheduled block (or schedules a habit) to a new time and/or day. Old input names are still accepted. */
    move_block: (s, i, ctx = {}) => {
        const query = i.habitName || i.name || i.blockName || i.blockId;
        if (!query) throw new Error('habitName is required.');
        const toTimeIn = i.toTime ?? i.toStartTime ?? i.targetTime ?? i.newStartTime;
        const durationIn = i.duration ?? i.newDuration;
        const fromStart = i.fromTime !== undefined ? parseTimeStringToMinutes(i.fromTime) : undefined;
        const fromDay = i.fromDay !== undefined ? normalizeDayName(i.fromDay) : null;
        const toDay = i.toDay !== undefined ? normalizeDayName(i.toDay) : fromDay;
        const r = activeRoutine(s);
        const { mapping } = schedule(r);
        let { templates } = schedule(r);
        const q = normName(query);
        const timeOk = (b: TemplateBlock) => fromStart === undefined || Math.abs(startOf(b) - fromStart) <= 15;
        const exact = (b: TemplateBlock) => (b.id === query || normName(b.name) === q) && timeOk(b);
        const loose = (b: TemplateBlock) => (b.id === query || normName(b.name).includes(q)) && timeOk(b);
        const has = (t: Template | undefined, m: (b: TemplateBlock) => boolean) => (t?.blocks || []).some(m);

        let source: Template | undefined;
        if (i.fromTemplateId) source = templates.find((t) => t.id === i.fromTemplateId);
        else if (fromDay && mapping[fromDay]) source = templates.find((t) => t.id === mapping[fromDay]);
        if (!has(source, loose)) source = templates.find((t) => has(t, exact)) || templates.find((t) => has(t, loose));
        if (source && fromDay && !i.fromTemplateId) source = uncoupleDay(templates, mapping, fromDay, source, ctx);

        let extracted: TemplateBlock | undefined;
        if (source) {
            let idx = (source.blocks || []).findIndex(exact);
            if (idx === -1) idx = (source.blocks || []).findIndex(loose);
            if (idx !== -1) {
                extracted = source.blocks[idx];
                source = { ...source, blocks: source.blocks.filter((_, k) => k !== idx) };
                templates = put(templates, source);
            }
        }
        const habits = habitsOf(r);
        const habit = habits.find((h) => h.id === query || normName(h.name) === q) || habits.find((h) => normName(h.name).includes(q));
        if (!extracted && !habit) throw new Error(`Block or habit '${query}' not found.`);
        if (toTimeIn === undefined && !extracted) throw new Error('toTime is required when the block is not already scheduled.');
        const start = toTimeIn !== undefined ? parseTimeStringToMinutes(toTimeIn) : startOf(extracted!);
        const duration = durationIn !== undefined ? parseDuration(durationIn) : extracted ? minutesOf(extracted.duration) : habit ? habitMinutes(habit) : 30;

        let target: Template;
        if (i.toTemplateId) {
            const t = templates.find((x) => x.id === i.toTemplateId);
            if (!t) throw new Error(`Template '${i.toTemplateId}' not found.`);
            target = t;
        } else if (i.toDay !== undefined && toDay) {
            target = mapping[toDay] && templates.some((t) => t.id === mapping[toDay])
                ? uncoupleDay(templates, mapping, toDay, templates.find((t) => t.id === mapping[toDay])!, ctx)
                : dayTemplate(templates, mapping, toDay, ctx);
        } else target = source || defaultTemplate(templates, r, ctx);
        target = templates.find((t) => t.id === target.id) || target;

        const habitId = extracted?.habitId || habit?.id;
        // a habit's block carries no colour of its own (it shows the habit's); a free block keeps the one it had
        const moved = {
            ...(extracted || {}),
            id: extracted?.id || freshId(ctx),
            name: extracted?.name || habit?.name || query,
            startTime: start,
            duration,
            ...(habitId ? { habitId } : { color: extracted?.color })
        } as TemplateBlock;
        const note = overlapNote(target.blocks || [], start, duration, moved.id);
        const updated = { ...target, blocks: [...(target.blocks || []), moved] };
        templates = put(templates, updated);
        const where = (i.toDay !== undefined && toDay) || updated.name;
        return {
            state: withActiveRoutine(s, { templates, dayMapping: mapping }),
            result: { success: true, block: moved, fromDay: fromDay || source?.name || 'Unassigned', toDay: where, message: `Moved block '${moved.name}' to ${formatMinutesToTime(start)} (${duration} min) on ${where}.${note}` }
        };
    },

    /** Matches by id or name; with `day`, only that day changes (a shared template is copied first). */
    delete_myday_block: (s, i, ctx = {}) => {
        const query = i.blockName || i.name || i.habitName || i.blockId;
        if (!query) throw new Error('blockName is required.');
        const r = activeRoutine(s);
        const { mapping } = schedule(r);
        let { templates } = schedule(r);
        const day = i.day !== undefined ? normalizeDayName(i.day) : null;
        const q = normName(query);
        const exact = (b: TemplateBlock) => b.id === query || normName(b.name) === q;
        const loose = (b: TemplateBlock) => exact(b) || normName(b.name).includes(q);
        let target: Template | undefined;
        if (i.templateId) target = templates.find((t) => t.id === i.templateId);
        else if (day && mapping[day]) target = templates.find((t) => t.id === mapping[day]);
        if (!target) target = templates.find((t) => (t.blocks || []).some(exact)) || templates.find((t) => (t.blocks || []).some(loose));
        if (!target) throw new Error(`Block '${query}' not found in any template.`);
        if (day && !i.templateId) target = uncoupleDay(templates, mapping, day, target, ctx);
        let idx = (target.blocks || []).findIndex(exact);
        if (idx === -1) idx = (target.blocks || []).findIndex(loose);
        if (idx === -1) throw new Error(`Block '${query}' not found in template '${target.name}'.`);
        const removed = target.blocks[idx]!;
        templates = put(templates, { ...target, blocks: target.blocks.filter((_, k) => k !== idx) });
        return { state: withActiveRoutine(s, { templates, dayMapping: mapping }), result: { success: true, message: `Deleted block '${removed.name}' from ${day || target.name}.` } };
    }
} satisfies Record<string, SharedTool>;

