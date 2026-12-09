import {parseDuration} from '../utils';
import {parseTags} from './habitTags';
import {startsPublicIn} from './publicItems';
import {todayYmd} from './localDate';
import type {Habit} from '../types/routine';

/** The Add/Edit Habit form (components/habits/HabitFormModal) and how it maps to and from a stored habit. */
export interface HabitForm {
    name: string;
    desc: string;
    timeValue: string;
    routineGoalIds: string[];
    lifeGoalIds: string[];
    moneyGoalIds: string[];
    color: string;
    /** life area ('' = none); see AreaPicker */
    areaId?: string;
    isPublic?: boolean;
    carryOver?: boolean;
    trackTime?: boolean;
    autoDone?: boolean;
    /** YYYY-MM-DD; '' = from the routine's start */
    startDate?: string;
    /** comma separated in the form; stored as string[] */
    tags?: string;
    templateId?: string;
    templateIds?: string[];
}


/** A blank habit on the given template ('all' = every template); public only when made in Public Mode (D108). */
export const newHabitForm = (templateId: string, publicView?: boolean): HabitForm => ({
    name: '',
    isPublic: startsPublicIn('habit', publicView),
    desc: '',
    timeValue: '1:15',
    routineGoalIds: [],
    lifeGoalIds: [],
    moneyGoalIds: [],
    color: '',
    areaId: '',
    startDate: todayYmd(),
    templateId,
    templateIds: templateId === 'all' ? ['all'] : [templateId]
});

/** Older habits hold single ids instead of the lists. */
/** A habit as stored, including the old single-goal link fields. */
export type StoredHabit = Habit & { lifeGoalId?: string; moneyGoalId?: string };

/** The form for an existing habit. */
export function habitToForm(goal: StoredHabit): HabitForm {
    const rIds = Array.isArray(goal.routineGoalIds) ? goal.routineGoalIds : (goal.routineGoalId ? [goal.routineGoalId] : []);
    const lIds = Array.isArray(goal.lifeGoalIds) ? goal.lifeGoalIds : (goal.lifeGoalId ? [goal.lifeGoalId] : []);
    const mIds = Array.isArray(goal.moneyGoalIds) ? goal.moneyGoalIds : (goal.moneyGoalId ? [goal.moneyGoalId] : []);

    const tIds: string[] = Array.isArray(goal.templateIds) && goal.templateIds.length > 0
        ? goal.templateIds
        : (goal.templateId ? [goal.templateId] : ['all']);

    return {
        name: goal.name || '',
        desc: goal.desc || '',
        timeValue: goal.time || (typeof goal.duration === 'number' && goal.duration > 0 ? `${goal.duration}m` : String(goal.duration || '')),
        routineGoalIds: rIds,
        lifeGoalIds: lIds,
        moneyGoalIds: mIds,
        color: goal.color || '',
        areaId: goal.areaId || '',
        isPublic: !!goal.isPublic,
        carryOver: goal.carryOver !== false,
        trackTime: goal.trackTime === true,
        autoDone: goal.autoDone === true,
        startDate: typeof goal.startDate === 'string' ? goal.startDate : '',
        tags: parseTags(goal.tags).join(', '),
        templateId: tIds.includes('all') ? 'all' : (tIds[0] || 'all'),
        templateIds: tIds
    };
}

/** The save rule: what a filled form stores on the habit. */
export function habitFromForm(form: HabitForm) {
    const timeString = form.timeValue ? form.timeValue.toString() : '';
    const selectedTIds = Array.isArray(form.templateIds) && form.templateIds.length > 0
        ? form.templateIds
        : (form.templateId ? [form.templateId] : ['all']);
    const primaryTId = selectedTIds.includes('all') ? 'all' : (selectedTIds[0] || 'all');

    return {
        name: form.name.trim(),
        desc: (form.desc || '').trim(),
        time: timeString,
        duration: timeString ? parseDuration(timeString) : 0,
        routineGoalIds: form.routineGoalIds,
        lifeGoalIds: form.lifeGoalIds,
        moneyGoalIds: form.moneyGoalIds,
        isPublic: !!form.isPublic,
        // Daily Gist carry-over: default (true) is stored as absent
        carryOver: form.carryOver === false ? false : undefined,
        trackTime: form.trackTime ? true : undefined,
        autoDone: form.trackTime && form.autoDone ? true : undefined,
        // D74: first day it counts; empty = from the routine's start
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(form.startDate || '') ? form.startDate : undefined,
        tags: parseTags(form.tags).length ? parseTags(form.tags) : undefined,
        color: form.areaId ? '' : form.color, // in an area the colour comes from it (utils/lifeAreas)
        areaId: form.areaId || undefined,
        templateId: primaryTId,
        templateIds: selectedTIds
    };
}
