import crypto from 'node:crypto';
import {
    store,
    DAYS_OF_WEEK,
    getTodayDateStr,
    formatDate,
    normalizeDayName,
    parseTimeStringToMinutes,
    formatMinutesToTime
} from './store.ts';
import { parseDuration } from '../src/utils.ts';

// Handlers Map
export const handlers: Record<string, (args: any) => Promise<any> | any> = {};

// 1. Read State
handlers['read_state'] = async () => {
    const active = store.getActiveRoutine();
    const routines = store.getRoutines();
    const lifeGoals = store.getLifeGoals();
    const moneyGoals = store.getMoneyGoals();
    const quickTasks = store.getQuickTasks();
    const counters = store.getCounters();
    const coins = store.getCoins();
    const currency = store.getCurrency();

    const rawHabits = Array.isArray(active?.habits)
        ? active.habits
        : [...(active?.habits?.daily || []), ...(active?.habits?.weekly || [])];

    const allWalletGoals = [
        ...lifeGoals.map((g: any) => ({ ...g, category: 'life' })),
        ...(active?.routineGoals || []).map((g: any) => ({ ...g, category: 'routine' })),
        ...moneyGoals.map((g: any) => ({ ...g, category: 'money' }))
    ];
    const walletTotalRemaining = allWalletGoals
        .filter((g: any) => !g.completed)
        .reduce((sum: number, g: any) => sum + (Number(g.cost) || 0), 0);

    return {
        coins,
        currency,
        routines: routines.map((r: any) => ({
            id: r.id,
            name: r.name,
            start: r.start,
            end: r.end,
            isActive: r.id === active?.id
        })),
        activeRoutine: {
            id: active?.id,
            name: active?.name,
            start: active?.start,
            end: active?.end,
            activeTemplateId: active?.activeTemplateId
        },
        templates: (active?.templates || []).map((t: any) => ({
            id: t.id,
            name: t.name,
            blocksCount: (t.blocks || []).length,
            blocks: (t.blocks || []).map((b: any) => {
                const s = typeof b.startTime === 'number' ? b.startTime : parseTimeStringToMinutes(b.startTime);
                const d = typeof b.duration === 'number' ? b.duration : parseDuration(b.duration);
                return {
                    id: b.id,
                    name: b.name,
                    startTime: s,
                    timeFormatted: formatMinutesToTime(s),
                    duration: d,
                    endTimeFormatted: formatMinutesToTime(s + d),
                    color: b.color,
                    routineGoalId: b.routineGoalId,
                    isPublic: Boolean(b.isPublic)
                };
            })
        })),
        dayMapping: active?.dayMapping || {},
        habits: (rawHabits || []).map((h: any) => {
            const d = typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');
            return {
                id: h.id,
                name: h.name,
                desc: h.desc || '',
                duration: d,
                time: h.time || `${d}m`,
                type: h.type || 'daily',
                completed: Boolean(h.completed),
                isPublic: Boolean(h.isPublic)
            };
        }),
        lifeGoals: lifeGoals.map((g: any) => ({ ...g, isPublic: Boolean(g.isPublic) })),
        routineGoals: (active?.routineGoals || []).map((g: any) => ({ ...g, isPublic: Boolean(g.isPublic) })),
        moneyGoals: moneyGoals.map((g: any) => ({ ...g, isPublic: Boolean(g.isPublic) })),
        quickTasks: quickTasks.map((t: any) => ({ ...t, isPublic: Boolean(t.isPublic) })),
        counters,
        walletTotalRemaining,
        dailyLogs: active?.dailyLogs || {}
    };
};

// 2. Read Schedule
handlers['read_schedule'] = async (inputs: any = {}) => {
    const active = store.getActiveRoutine();
    if (!active) throw new Error("No active routine found.");

    const templates = active.templates || [];
    const dayMapping = active.dayMapping || {};
    const normalizedTarget = inputs.day ? normalizeDayName(inputs.day) : null;
    const targetDays = normalizedTarget ? [normalizedTarget] : DAYS_OF_WEEK;

    const scheduleByDay: Record<string, any> = {};
    for (const day of targetDays) {
        const tId = dayMapping[day];
        const tmpl = templates.find((t: any) => t.id === tId) || templates[0];
        scheduleByDay[day] = {
            templateId: tmpl?.id || null,
            templateName: tmpl?.name || 'Unassigned',
            blocks: (tmpl?.blocks || []).map((b: any) => {
                const s = typeof b.startTime === 'number' ? b.startTime : parseTimeStringToMinutes(b.startTime);
                const d = typeof b.duration === 'number' ? b.duration : parseDuration(b.duration);
                return {
                    id: b.id,
                    name: b.name,
                    startTime: formatMinutesToTime(s),
                    endTime: formatMinutesToTime(s + d),
                    durationMinutes: d,
                    color: b.color
                };
            })
        };
    }

    const rawHabits = Array.isArray(active.habits)
        ? active.habits
        : [...(active.habits?.daily || []), ...(active.habits?.weekly || [])];

    return {
        routineName: active.name,
        scheduleByDay,
        habitBank: rawHabits.map((h: any) => ({
            id: h.id,
            name: h.name,
            durationMinutes: typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m'),
            type: h.type || 'daily'
        }))
    };
};

// 3. Create Routine
handlers['create_routine'] = async (inputs: any) => {
    if (!inputs.name) throw new Error("Routine name is required.");
    const routines = store.getRoutines();
    const newRoutine = {
        id: crypto.randomUUID(),
        name: inputs.name,
        desc: inputs.desc || '',
        start: inputs.start || getTodayDateStr(),
        end: inputs.end || '',
        routineGoals: [],
        habits: [],
        templates: [{ id: 't1', name: `${inputs.name} Schedule`, blocks: [] }],
        activeTemplateId: 't1',
        dayMapping: {
            Monday: 't1', Tuesday: 't1', Wednesday: 't1', Thursday: 't1',
            Friday: 't1', Saturday: 't1', Sunday: 't1'
        },
        timeLogs: {},
        dailyLogs: {},
        habitProgress: {},
        habitBundles: []
    };
    routines.push(newRoutine);
    store.setRoutines(routines);
    store.setActiveRoutineId(newRoutine.id);

    return { success: true, routine: newRoutine, message: `Created routine '${inputs.name}' and set as active.` };
};

// 4. Switch Routine
handlers['switch_routine'] = async (inputs: any) => {
    if (!inputs.routineId) throw new Error("routineId is required.");
    const routines = store.getRoutines();
    const query = inputs.routineId.toLowerCase();
    const target = routines.find(r => r.id === inputs.routineId || r.name?.toLowerCase() === query);
    if (!target) throw new Error(`Routine '${inputs.routineId}' not found.`);

    store.setActiveRoutineId(target.id);
    return { success: true, activeRoutineId: target.id, activeRoutineName: target.name, message: `Switched active routine to '${target.name}'.` };
};

// 5. Edit Routine
handlers['edit_routine'] = async (inputs: any) => {
    const routines = store.getRoutines();
    const rId = inputs.routineId || store.getState().activeRoutineId;
    const routine = routines.find(r => r.id === rId || r.name?.toLowerCase() === (rId || '').toLowerCase());
    if (!routine) throw new Error(`Routine '${rId}' not found.`);

    if (inputs.name) routine.name = inputs.name;
    if (inputs.desc !== undefined) routine.desc = inputs.desc;
    if (inputs.start) routine.start = inputs.start;
    if (inputs.end !== undefined) routine.end = inputs.end;

    store.setRoutines(routines);
    return { success: true, routine, message: `Updated routine '${routine.name}'.` };
};

// 6. Delete Routine
handlers['delete_routine'] = async (inputs: any) => {
    const routines = store.getRoutines();
    if (routines.length <= 1) throw new Error("Cannot delete the only routine in the system.");

    const rId = inputs.routineId;
    const target = routines.find(r => r.id === rId || r.name?.toLowerCase() === (rId || '').toLowerCase());
    if (!target) throw new Error(`Routine '${rId}' not found.`);

    const filtered = routines.filter(r => r.id !== target.id);
    store.setRoutines(filtered);

    if (store.getState().activeRoutineId === target.id) {
        store.setActiveRoutineId(filtered[0].id);
    }
    return { success: true, message: `Deleted routine '${target.name}'.` };
};

// 7. Add Life Goal
handlers['add_life_goal'] = async (inputs: any) => {
    if (!inputs.name) throw new Error("Life goal name is required.");
    const goals = store.getLifeGoals();
    const newGoal = {
        id: `lg-${Date.now()}`,
        name: inputs.name,
        desc: inputs.desc || '',
        color: inputs.color || '#3498db',
        cost: Number(inputs.cost) || 0,
        completed: false,
        isPublic: Boolean(inputs.isPublic)
    };
    goals.push(newGoal);
    store.setLifeGoals(goals);
    return { success: true, goal: newGoal, message: `Added life goal '${inputs.name}'.` };
};

// 8. Add Routine Goal
handlers['add_routine_goal'] = async (inputs: any) => {
    if (!inputs.name) throw new Error("Routine goal name is required.");
    const active = store.getActiveRoutine();
    const newGoal = {
        id: `rg-${Date.now()}`,
        name: inputs.name,
        desc: inputs.desc || '',
        color: inputs.color || '#2ecc71',
        duration: inputs.duration || '',
        cost: Number(inputs.cost) || 0,
        linkedLifeGoalId: inputs.linkedLifeGoalId || null,
        completed: false,
        isPublic: Boolean(inputs.isPublic)
    };
    const routineGoals = [...(active.routineGoals || []), newGoal];
    store.updateActiveRoutine({ routineGoals });
    return { success: true, goal: newGoal, message: `Added routine goal '${inputs.name}' to routine '${active.name}'.` };
};

// 9. Add Money Goal
handlers['add_money_goal'] = async (inputs: any) => {
    if (!inputs.name || inputs.cost === undefined) throw new Error("name and cost are required.");
    const goals = store.getMoneyGoals();
    const newGoal = {
        id: `mg-${Date.now()}`,
        name: inputs.name,
        cost: Number(inputs.cost) || 0,
        desc: inputs.desc || '',
        color: inputs.color || '#e67e22',
        completed: false,
        isPublic: Boolean(inputs.isPublic)
    };
    goals.push(newGoal);
    store.setMoneyGoals(goals);
    return { success: true, goal: newGoal, message: `Added money goal '${inputs.name}' with target ${newGoal.cost}.` };
};

// 10. Toggle Goal
handlers['toggle_goal'] = async (inputs: any) => {
    const id = inputs.goalId;
    const name = inputs.name?.toLowerCase().trim();

    // Routine goals
    const active = store.getActiveRoutine();
    const routineGoals = [...(active.routineGoals || [])];
    const rgIdx = routineGoals.findIndex(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (rgIdx !== -1) {
        routineGoals[rgIdx].completed = inputs.completed !== undefined ? Boolean(inputs.completed) : !routineGoals[rgIdx].completed;
        store.updateActiveRoutine({ routineGoals });
        return { success: true, category: 'routine', goal: routineGoals[rgIdx], message: `Marked routine goal '${routineGoals[rgIdx].name}' as ${routineGoals[rgIdx].completed ? 'completed' : 'incomplete'}.` };
    }

    // Life goals
    const lifeGoals = store.getLifeGoals();
    const lgIdx = lifeGoals.findIndex(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (lgIdx !== -1) {
        lifeGoals[lgIdx].completed = inputs.completed !== undefined ? Boolean(inputs.completed) : !lifeGoals[lgIdx].completed;
        store.setLifeGoals(lifeGoals);
        return { success: true, category: 'life', goal: lifeGoals[lgIdx], message: `Marked life goal '${lifeGoals[lgIdx].name}' as ${lifeGoals[lgIdx].completed ? 'completed' : 'incomplete'}.` };
    }

    // Money goals
    const moneyGoals = store.getMoneyGoals();
    const mgIdx = moneyGoals.findIndex(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (mgIdx !== -1) {
        moneyGoals[mgIdx].completed = inputs.completed !== undefined ? Boolean(inputs.completed) : !moneyGoals[mgIdx].completed;
        store.setMoneyGoals(moneyGoals);
        return { success: true, category: 'money', goal: moneyGoals[mgIdx], message: `Marked money goal '${moneyGoals[mgIdx].name}' as ${moneyGoals[mgIdx].completed ? 'completed' : 'incomplete'}.` };
    }

    throw new Error(`Goal '${id || name}' not found.`);
};

// 11. Edit Goal
handlers['edit_goal'] = async (inputs: any) => {
    const id = inputs.goalId;
    const name = inputs.name?.toLowerCase().trim();

    const active = store.getActiveRoutine();
    const routineGoals = [...(active.routineGoals || [])];
    const rg = routineGoals.find(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (rg) {
        if (inputs.newName) rg.name = inputs.newName;
        if (inputs.desc !== undefined) rg.desc = inputs.desc;
        if (inputs.cost !== undefined) rg.cost = Number(inputs.cost);
        if (inputs.color) rg.color = inputs.color;
        if (inputs.isPublic !== undefined) rg.isPublic = Boolean(inputs.isPublic);
        store.updateActiveRoutine({ routineGoals });
        return { success: true, category: 'routine', goal: rg, message: `Updated routine goal '${rg.name}'.` };
    }

    const lifeGoals = store.getLifeGoals();
    const lg = lifeGoals.find(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (lg) {
        if (inputs.newName) lg.name = inputs.newName;
        if (inputs.desc !== undefined) lg.desc = inputs.desc;
        if (inputs.cost !== undefined) lg.cost = Number(inputs.cost);
        if (inputs.color) lg.color = inputs.color;
        if (inputs.isPublic !== undefined) lg.isPublic = Boolean(inputs.isPublic);
        store.setLifeGoals(lifeGoals);
        return { success: true, category: 'life', goal: lg, message: `Updated life goal '${lg.name}'.` };
    }

    const moneyGoals = store.getMoneyGoals();
    const mg = moneyGoals.find(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (mg) {
        if (inputs.newName) mg.name = inputs.newName;
        if (inputs.desc !== undefined) mg.desc = inputs.desc;
        if (inputs.cost !== undefined) mg.cost = Number(inputs.cost);
        if (inputs.color) mg.color = inputs.color;
        if (inputs.isPublic !== undefined) mg.isPublic = Boolean(inputs.isPublic);
        store.setMoneyGoals(moneyGoals);
        return { success: true, category: 'money', goal: mg, message: `Updated money goal '${mg.name}'.` };
    }

    throw new Error(`Goal '${id || name}' not found.`);
};

// 12. Delete Goal
handlers['delete_goal'] = async (inputs: any) => {
    const id = inputs.goalId;
    const name = inputs.name?.toLowerCase().trim();

    const active = store.getActiveRoutine();
    const routineGoals = [...(active.routineGoals || [])];
    const rgIdx = routineGoals.findIndex(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (rgIdx !== -1) {
        const removed = routineGoals.splice(rgIdx, 1)[0];
        store.updateActiveRoutine({ routineGoals });
        return { success: true, message: `Deleted routine goal '${removed.name}'.` };
    }

    const lifeGoals = store.getLifeGoals();
    const lgIdx = lifeGoals.findIndex(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (lgIdx !== -1) {
        const removed = lifeGoals.splice(lgIdx, 1)[0];
        store.setLifeGoals(lifeGoals);
        return { success: true, message: `Deleted life goal '${removed.name}'.` };
    }

    const moneyGoals = store.getMoneyGoals();
    const mgIdx = moneyGoals.findIndex(g => g.id === id || (name && g.name?.toLowerCase().trim() === name));
    if (mgIdx !== -1) {
        const removed = moneyGoals.splice(mgIdx, 1)[0];
        store.setMoneyGoals(moneyGoals);
        return { success: true, message: `Deleted money goal '${removed.name}'.` };
    }

    throw new Error(`Goal '${id || name}' not found.`);
};

// 13. Add Habit
handlers['add_habit'] = async (inputs: any) => {
    if (!inputs.name) throw new Error("Habit name is required.");
    const active = store.getActiveRoutine();
    const durMinutes = parseDuration(inputs.duration || inputs.time || '15m');

    const newHabit = {
        id: `h-${Date.now()}`,
        name: inputs.name,
        desc: inputs.desc || '',
        duration: durMinutes,
        time: inputs.time || `${durMinutes}m`,
        color: inputs.color || '',
        type: inputs.type || 'daily',
        routineGoalIds: inputs.routineGoalId ? [inputs.routineGoalId] : [],
        lifeGoalIds: inputs.lifeGoalIds || [],
        moneyGoalIds: inputs.moneyGoalIds || [],
        isPublic: Boolean(inputs.isPublic),
        completed: false
    };

    const currentHabits = Array.isArray(active.habits) ? active.habits : [];
    const updatedHabits = [...currentHabits, newHabit];
    store.updateActiveRoutine({ habits: updatedHabits });

    return {
        success: true,
        habit: newHabit,
        message: `Added habit '${inputs.name}' (${durMinutes} min) to routine '${active.name}'.`
    };
};

// 14. Edit Habit
handlers['edit_habit'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const id = inputs.habitId;
    const name = inputs.name?.toLowerCase().trim();

    const habits = [...(Array.isArray(active.habits) ? active.habits : [])];
    const habit = habits.find(h => h.id === id || (name && h.name?.toLowerCase().trim() === name));
    if (!habit) throw new Error(`Habit '${id || name}' not found.`);

    if (inputs.newName) habit.name = inputs.newName;
    if (inputs.desc !== undefined) habit.desc = inputs.desc;
    if (inputs.duration !== undefined) {
        const dur = parseDuration(inputs.duration);
        habit.duration = dur;
        habit.time = `${dur}m`;
    }
    if (inputs.color) habit.color = inputs.color;
    if (inputs.type) habit.type = inputs.type;

    store.updateActiveRoutine({ habits });
    return { success: true, habit, message: `Updated habit '${habit.name}'.` };
};

// 15. Delete Habit
handlers['delete_habit'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const id = inputs.habitId;
    const name = inputs.name?.toLowerCase().trim();

    const habits = [...(Array.isArray(active.habits) ? active.habits : [])];
    const idx = habits.findIndex(h => h.id === id || (name && h.name?.toLowerCase().trim() === name));
    if (idx === -1) throw new Error(`Habit '${id || name}' not found.`);

    const removed = habits.splice(idx, 1)[0];
    store.updateActiveRoutine({ habits });
    return { success: true, message: `Deleted habit '${removed.name}'.` };
};

// 16. Toggle Habit Log
handlers['toggle_habit_log'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const dateStr = inputs.date || getTodayDateStr();
    const id = inputs.habitId;
    const name = inputs.habitName?.toLowerCase().trim();

    const habits = Array.isArray(active.habits) ? active.habits : [];
    const habit = habits.find(h => h.id === id || (name && h.name?.toLowerCase().trim() === name));
    if (!habit) throw new Error(`Habit '${id || name}' not found.`);

    const dailyLogs = { ...(active.dailyLogs || {}) };
    const dayLog = { ...(dailyLogs[dateStr] || {}) };
    const newStatus = inputs.completed !== undefined ? Boolean(inputs.completed) : !dayLog[habit.id];
    dayLog[habit.id] = newStatus;
    dailyLogs[dateStr] = dayLog;

    const habitProgress = { ...(active.habitProgress || {}) };
    const dayProg = { ...(habitProgress[dateStr] || {}) };
    const durMin = typeof habit.duration === 'number' ? habit.duration : parseDuration(habit.duration || habit.time || '15m');
    dayProg[habit.id] = {
        current: newStatus ? durMin : 0,
        target: durMin,
        unit: 'minutes',
        updatedAt: new Date().toISOString()
    };
    habitProgress[dateStr] = dayProg;

    store.updateActiveRoutine({ dailyLogs, habitProgress });
    return {
        success: true,
        habitName: habit.name,
        date: dateStr,
        completed: newStatus,
        message: `Habit '${habit.name}' marked ${newStatus ? 'completed' : 'incomplete'} on ${dateStr}.`
    };
};

// 17. Create Template
handlers['create_template'] = async (inputs: any) => {
    if (!inputs.name) throw new Error("Template name is required.");
    const active = store.getActiveRoutine();
    const templates = [...(active.templates || [])];
    const newTmpl = { id: crypto.randomUUID(), name: inputs.name, blocks: [] };
    templates.push(newTmpl);
    store.updateActiveRoutine({ templates });
    return { success: true, template: newTmpl, message: `Created daily template '${inputs.name}'.` };
};

// 18. Edit Template
handlers['edit_template'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const id = inputs.templateId;
    const name = inputs.name?.toLowerCase().trim();

    const templates = [...(active.templates || [])];
    const tmpl = templates.find(t => t.id === id || (name && t.name?.toLowerCase().trim() === name));
    if (!tmpl) throw new Error(`Template '${id || name}' not found.`);

    if (inputs.newName) tmpl.name = inputs.newName;
    store.updateActiveRoutine({ templates });
    return { success: true, template: tmpl, message: `Renamed template to '${tmpl.name}'.` };
};

// 19. Delete Template
handlers['delete_template'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const id = inputs.templateId;
    const name = inputs.name?.toLowerCase().trim();

    const templates = [...(active.templates || [])];
    if (templates.length <= 1) throw new Error("Cannot delete the only template in routine.");

    const idx = templates.findIndex(t => t.id === id || (name && t.name?.toLowerCase().trim() === name));
    if (idx === -1) throw new Error(`Template '${id || name}' not found.`);

    const removed = templates.splice(idx, 1)[0];
    const fallbackId = templates[0].id;

    const dayMapping = { ...(active.dayMapping || {}) };
    for (const d of DAYS_OF_WEEK) {
        if (dayMapping[d] === removed.id) {
            dayMapping[d] = fallbackId;
        }
    }
    store.updateActiveRoutine({ templates, dayMapping });
    return { success: true, message: `Deleted template '${removed.name}'.` };
};

// 20. Map Template To Day
handlers['map_template_to_day'] = async (inputs: any) => {
    if (!inputs.day) throw new Error("day is required.");
    const normDay = normalizeDayName(inputs.day);
    if (!normDay) throw new Error(`Invalid day '${inputs.day}'. Expected Monday - Sunday.`);

    const active = store.getActiveRoutine();
    const templates = active.templates || [];
    const tId = inputs.templateId;
    const tName = inputs.templateName?.toLowerCase().trim();

    const targetTmpl = templates.find((t: any) => t.id === tId || (tName && t.name?.toLowerCase().trim() === tName));
    if (!targetTmpl) throw new Error(`Template '${tId || tName}' not found.`);

    const dayMapping = { ...(active.dayMapping || {}), [normDay]: targetTmpl.id };
    store.updateActiveRoutine({ dayMapping });
    return { success: true, day: normDay, templateName: targetTmpl.name, message: `Mapped ${normDay} to template '${targetTmpl.name}'.` };
};

// 21. Schedule My Day Block
handlers['schedule_myday_block'] = async (inputs: any) => {
    if (!inputs.name || inputs.startTime === undefined || !inputs.duration) {
        throw new Error("name, startTime, and duration are required.");
    }
    const active = store.getActiveRoutine();
    let templates: any[] = [...(active.templates || [])];
    let dayMapping: Record<string, string> = { ...(active.dayMapping || {}) };
    const normalizedDay = inputs.day ? normalizeDayName(inputs.day) : null;

    let targetTemplate: any = null;
    if (inputs.templateId) {
        targetTemplate = templates.find(t => t.id === inputs.templateId);
    } else if (normalizedDay) {
        const tId = dayMapping[normalizedDay];
        if (tId) {
            targetTemplate = templates.find(t => t.id === tId);
            if (targetTemplate) {
                const sharedDays = DAYS_OF_WEEK.filter(d => dayMapping[d] === targetTemplate.id && d !== normalizedDay);
                if (sharedDays.length > 0) {
                    const cloned = {
                        ...targetTemplate,
                        id: crypto.randomUUID(),
                        name: `${targetTemplate.name} (${normalizedDay})`,
                        blocks: [...(targetTemplate.blocks || []).map((b: any) => ({ ...b }))]
                    };
                    templates.push(cloned);
                    dayMapping[normalizedDay] = cloned.id;
                    targetTemplate = cloned;
                }
            }
        }
        if (!targetTemplate) {
            targetTemplate = { id: crypto.randomUUID(), name: `${normalizedDay} Schedule`, blocks: [] };
            templates.push(targetTemplate);
            dayMapping[normalizedDay] = targetTemplate.id;
        }
    } else {
        targetTemplate = templates.find(t => t.id === active.activeTemplateId) || templates[0];
        if (!targetTemplate) {
            targetTemplate = { id: crypto.randomUUID(), name: 'Default Template', blocks: [] };
            templates.push(targetTemplate);
        }
    }

    const startMinutes = parseTimeStringToMinutes(inputs.startTime);
    const durationMinutes = parseDuration(inputs.duration);
    const endMinutes = startMinutes + durationMinutes;

    const newBlock = {
        id: crypto.randomUUID(),
        name: inputs.name,
        startTime: startMinutes,
        duration: durationMinutes,
        color: inputs.color || '#3498db'
    };

    targetTemplate.blocks = [...(targetTemplate.blocks || []), newBlock];
    templates = templates.map(t => t.id === targetTemplate.id ? targetTemplate : t);
    store.updateActiveRoutine({ templates, dayMapping });

    return {
        success: true,
        block: newBlock,
        time: `${formatMinutesToTime(startMinutes)} - ${formatMinutesToTime(endMinutes)}`,
        message: `Scheduled block '${inputs.name}' on ${normalizedDay || targetTemplate.name} at ${formatMinutesToTime(startMinutes)} (${durationMinutes} min).`
    };
};

// 22. Move Block
handlers['move_block'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const blockName = inputs.blockName?.toLowerCase().trim();
    const blockId = inputs.blockId;
    const fromDay = inputs.fromDay ? normalizeDayName(inputs.fromDay) : null;
    const toDay = inputs.toDay ? normalizeDayName(inputs.toDay) : fromDay;

    let templates: any[] = [...(active.templates || [])];
    const dayMapping: Record<string, string> = { ...(active.dayMapping || {}) };

    let sourceTmpl: any = null;
    if (fromDay && dayMapping[fromDay]) {
        sourceTmpl = templates.find(t => t.id === dayMapping[fromDay]);
    }
    if (!sourceTmpl) {
        sourceTmpl = templates.find(t => (t.blocks || []).some((b: any) => b.id === blockId || (blockName && b.name?.toLowerCase().trim() === blockName)));
    }
    if (!sourceTmpl) throw new Error(`Source block '${blockId || blockName}' not found in any template.`);

    const blockIdx = (sourceTmpl.blocks || []).findIndex((b: any) => b.id === blockId || (blockName && b.name?.toLowerCase().trim() === blockName));
    if (blockIdx === -1) throw new Error(`Block '${blockId || blockName}' not found.`);
    const block = { ...sourceTmpl.blocks[blockIdx] };

    // Remove from source template
    sourceTmpl.blocks = sourceTmpl.blocks.filter((_: any, i: number) => i !== blockIdx);

    // Apply updates
    if (inputs.newStartTime !== undefined) block.startTime = parseTimeStringToMinutes(inputs.newStartTime);
    if (inputs.newDuration !== undefined) block.duration = parseDuration(inputs.newDuration);

    // Destination template
    let destTmpl = sourceTmpl;
    if (toDay && dayMapping[toDay]) {
        destTmpl = templates.find(t => t.id === dayMapping[toDay]) || destTmpl;
    }
    destTmpl.blocks = [...(destTmpl.blocks || []), block];

    templates = templates.map(t => {
        if (t.id === sourceTmpl.id) return sourceTmpl;
        if (t.id === destTmpl.id) return destTmpl;
        return t;
    });

    store.updateActiveRoutine({ templates });
    return {
        success: true,
        block,
        message: `Moved block '${block.name}' to ${formatMinutesToTime(block.startTime)} (${block.duration} min).`
    };
};

// 23. Delete My Day Block
handlers['delete_myday_block'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const blockId = inputs.blockId;
    const blockName = inputs.blockName?.toLowerCase().trim();
    const normDay = inputs.day ? normalizeDayName(inputs.day) : null;

    let templates: any[] = [...(active.templates || [])];
    const dayMapping: Record<string, string> = { ...(active.dayMapping || {}) };

    let targetTmpl: any = null;
    if (normDay && dayMapping[normDay]) {
        targetTmpl = templates.find(t => t.id === dayMapping[normDay]);
    } else if (inputs.templateId) {
        targetTmpl = templates.find(t => t.id === inputs.templateId);
    } else {
        targetTmpl = templates.find(t => (t.blocks || []).some((b: any) => b.id === blockId || (blockName && b.name?.toLowerCase().trim() === blockName)));
    }

    if (!targetTmpl) throw new Error("Block not found.");
    const beforeCount = (targetTmpl.blocks || []).length;
    targetTmpl.blocks = (targetTmpl.blocks || []).filter((b: any) => b.id !== blockId && (!blockName || b.name?.toLowerCase().trim() !== blockName));

    if (targetTmpl.blocks.length === beforeCount) throw new Error("Block not found in template.");
    templates = templates.map(t => t.id === targetTmpl.id ? targetTmpl : t);
    store.updateActiveRoutine({ templates });

    return { success: true, message: `Deleted block '${blockName || blockId}'.` };
};

// 24. Quick Tasks
handlers['read_quick_tasks'] = async () => {
    const tasks = store.getQuickTasks();
    const pending = tasks.filter((t: any) => !t.completed);
    const completed = tasks.filter((t: any) => t.completed);
    return { totalTasks: tasks.length, pendingCount: pending.length, completedCount: completed.length, pending, completed };
};

handlers['add_quick_task'] = async (inputs: any) => {
    if (!inputs.name) throw new Error("Task name is required.");
    const tasks = store.getQuickTasks();
    const newTask = {
        id: `task-${Date.now()}`,
        name: inputs.name,
        completed: false,
        isPublic: Boolean(inputs.isPublic)
    };
    tasks.push(newTask);
    store.setQuickTasks(tasks);
    return { success: true, task: newTask, message: `Added quick task '${inputs.name}'.` };
};

handlers['toggle_quick_task'] = async (inputs: any) => {
    const tasks = store.getQuickTasks();
    const id = inputs.taskId;
    const name = inputs.name?.toLowerCase().trim();

    const task = tasks.find((t: any) => t.id === id || (name && t.name?.toLowerCase().trim() === name));
    if (!task) throw new Error(`Task '${id || name}' not found.`);

    task.completed = inputs.completed !== undefined ? Boolean(inputs.completed) : !task.completed;
    store.setQuickTasks(tasks);
    return { success: true, task, message: `Task '${task.name}' marked ${task.completed ? 'completed' : 'incomplete'}.` };
};

handlers['delete_quick_task'] = async (inputs: any) => {
    const tasks = store.getQuickTasks();
    const id = inputs.taskId;
    const name = inputs.name?.toLowerCase().trim();

    const idx = tasks.findIndex((t: any) => t.id === id || (name && t.name?.toLowerCase().trim() === name));
    if (idx === -1) throw new Error(`Task '${id || name}' not found.`);

    const removed = tasks.splice(idx, 1)[0];
    store.setQuickTasks(tasks);
    return { success: true, message: `Deleted task '${removed.name}'.` };
};

handlers['clear_completed_tasks'] = async () => {
    const tasks = store.getQuickTasks();
    const pending = tasks.filter((t: any) => !t.completed);
    const clearedCount = tasks.length - pending.length;
    store.setQuickTasks(pending);
    return { success: true, clearedCount, message: `Cleared ${clearedCount} completed tasks.` };
};

// 25. Counters
handlers['read_counters'] = async () => {
    const counters = store.getCounters();
    return {
        totalCounters: counters.length,
        counters: counters.map((c: any) => ({
            id: c.id,
            name: c.name,
            cadence: c.cadence || 'daily',
            target: c.target || 0,
            todayCount: c.todayCount || 0,
            backlog: c.backlog || 0,
            step: c.step || 1,
            isMet: (c.todayCount || 0) >= (c.target || 0)
        }))
    };
};

handlers['update_counter'] = async (inputs: any) => {
    const counters = store.getCounters();
    const id = inputs.counterId;
    const name = inputs.name?.toLowerCase().trim();
    const delta = Number(inputs.delta) || 0;

    const counter = counters.find((c: any) => c.id === id || (name && c.name?.toLowerCase().trim() === name));
    if (!counter) throw new Error(`Counter '${id || name}' not found.`);

    counter.todayCount = Math.max(0, (counter.todayCount || 0) + delta);
    counter.backlog = Math.max(0, (counter.backlog || 0) - delta);
    counter.lastActiveDate = getTodayDateStr();

    store.setCounters(counters);
    return {
        success: true,
        counter,
        message: `Updated counter '${counter.name}': todayCount is now ${counter.todayCount}/${counter.target}.`
    };
};

handlers['reset_counter'] = async (inputs: any) => {
    const counters = store.getCounters();
    const id = inputs.counterId;
    const name = inputs.name?.toLowerCase().trim();

    const counter = counters.find((c: any) => c.id === id || (name && c.name?.toLowerCase().trim() === name));
    if (!counter) throw new Error(`Counter '${id || name}' not found.`);

    counter.todayCount = 0;
    store.setCounters(counters);
    return { success: true, counter, message: `Reset counter '${counter.name}' to 0.` };
};

handlers['add_counter'] = async (inputs: any) => {
    if (!inputs.name || inputs.target === undefined) throw new Error("name and target are required.");
    const counters = store.getCounters();
    const newCounter = {
        id: `c-${Date.now()}`,
        name: inputs.name,
        target: Number(inputs.target) || 0,
        cadence: inputs.cadence || 'daily',
        step: Number(inputs.step) || 1,
        todayCount: 0,
        backlog: 0,
        todayEvents: [],
        lastActiveDate: getTodayDateStr()
    };
    counters.push(newCounter);
    store.setCounters(counters);
    return { success: true, counter: newCounter, message: `Added counter '${newCounter.name}' with target ${newCounter.target}.` };
};

handlers['delete_counter'] = async (inputs: any) => {
    const counters = store.getCounters();
    const id = inputs.counterId;
    const name = inputs.name?.toLowerCase().trim();

    const idx = counters.findIndex((c: any) => c.id === id || (name && c.name?.toLowerCase().trim() === name));
    if (idx === -1) throw new Error(`Counter '${id || name}' not found.`);

    const removed = counters.splice(idx, 1)[0];
    store.setCounters(counters);
    return { success: true, message: `Deleted counter '${removed.name}'.` };
};

// 26. Milestones
handlers['read_milestones'] = async (inputs: any = {}) => {
    const milestones = store.getMilestones();
    if (inputs.date) {
        return { date: inputs.date, milestone: milestones[inputs.date] || null };
    }
    return { totalMilestones: Object.keys(milestones).length, milestones };
};

handlers['set_milestone'] = async (inputs: any) => {
    if (!inputs.date || !inputs.text) throw new Error("date and text are required.");
    const milestones = { ...store.getMilestones(), [inputs.date]: inputs.text };
    store.setMilestones(milestones);
    return { success: true, date: inputs.date, text: inputs.text, message: `Set milestone on ${inputs.date}: '${inputs.text}'.` };
};

handlers['delete_milestone'] = async (inputs: any) => {
    if (!inputs.date) throw new Error("date is required.");
    const milestones = { ...store.getMilestones() };
    delete milestones[inputs.date];
    store.setMilestones(milestones);
    return { success: true, date: inputs.date, message: `Deleted milestone on ${inputs.date}.` };
};

// 27. Timelogs
handlers['read_timelogs'] = async (inputs: any = {}) => {
    const active = store.getActiveRoutine();
    const dateStr = inputs.date || getTodayDateStr();
    const logs = active.timeLogs?.[dateStr] || [];
    const totalMinutes = logs.reduce((sum: number, l: any) => sum + (Number(l.duration) || 0), 0);
    return { date: dateStr, totalEntries: logs.length, totalMinutes, timeLogs: logs };
};

handlers['add_timelog'] = async (inputs: any) => {
    if (!inputs.startTime || !inputs.duration) throw new Error("startTime and duration are required.");
    const active = store.getActiveRoutine();
    const dateStr = inputs.date || getTodayDateStr();
    const durMin = parseDuration(inputs.duration);

    const newLog = {
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        startTime: inputs.startTime,
        endTime: inputs.endTime || inputs.startTime,
        duration: durMin,
        desc: inputs.desc || '',
        tagGoalId: inputs.tagGoalId || '',
        tagName: inputs.tagName || '',
        color: inputs.color || '#3498db'
    };

    const timeLogs = { ...(active.timeLogs || {}) };
    const dayLogs = [...(timeLogs[dateStr] || []), newLog];
    timeLogs[dateStr] = dayLogs;
    store.updateActiveRoutine({ timeLogs });

    return { success: true, log: newLog, message: `Added ${durMin} min timelog for ${newLog.tagName || 'activity'} on ${dateStr}.` };
};

handlers['delete_timelog'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const dateStr = inputs.date || getTodayDateStr();
    const id = inputs.id;

    const timeLogs = { ...(active.timeLogs || {}) };
    const dayLogs = timeLogs[dateStr] || [];
    const filtered = dayLogs.filter((l: any) => l.id !== id);
    timeLogs[dateStr] = filtered;
    store.updateActiveRoutine({ timeLogs });

    return { success: true, message: `Deleted timelog entry.` };
};

// 28. Habit Bundles
handlers['read_habit_bundles'] = async () => {
    const active = store.getActiveRoutine();
    const bundles = active.habitBundles || [];
    return { totalBundles: bundles.length, habitBundles: bundles };
};

handlers['toggle_habit_bundle'] = async (inputs: any) => {
    const active = store.getActiveRoutine();
    const id = inputs.bundleId;
    const name = inputs.name?.toLowerCase().trim();
    const dateStr = inputs.date || getTodayDateStr();

    const bundles = active.habitBundles || [];
    const bundle = bundles.find((b: any) => b.id === id || (name && b.name?.toLowerCase().trim() === name));
    if (!bundle) throw new Error(`Bundle '${id || name}' not found.`);

    const habitIds: string[] = bundle.habitIds || [];
    const dailyLogs = { ...(active.dailyLogs || {}) };
    const dayLog = { ...(dailyLogs[dateStr] || {}) };
    const targetStatus = inputs.completed !== undefined ? Boolean(inputs.completed) : true;

    for (const hId of habitIds) {
        dayLog[hId] = targetStatus;
    }
    dailyLogs[dateStr] = dayLog;
    store.updateActiveRoutine({ dailyLogs });

    return {
        success: true,
        bundleName: bundle.name,
        habitsUpdated: habitIds.length,
        status: targetStatus,
        message: `Marked all habits in bundle '${bundle.name}' as ${targetStatus ? 'completed' : 'incomplete'} on ${dateStr}.`
    };
};

// 29. Plans
handlers['read_plans'] = async (inputs: any = {}) => {
    const plans = store.getPlans(inputs.routineId);
    return { totalPlans: plans.length, plans };
};

handlers['create_plan'] = async (inputs: any) => {
    if (!inputs.name) throw new Error("Plan name is required.");
    const rId = inputs.routineId || store.getState().activeRoutineId;
    const plans = store.getPlans(rId);
    const newPlan = {
        id: `plan-${Date.now()}`,
        name: inputs.name,
        content: inputs.content || '',
        folderId: inputs.folderId || null,
        updatedAt: new Date().toISOString()
    };
    plans.push(newPlan);
    store.setPlans(rId, plans);
    return { success: true, plan: newPlan, message: `Created plan document '${inputs.name}'.` };
};

handlers['edit_plan'] = async (inputs: any) => {
    const rId = inputs.routineId || store.getState().activeRoutineId;
    const plans = store.getPlans(rId);
    const id = inputs.planId;
    const name = inputs.name?.toLowerCase().trim();

    const plan = plans.find((p: any) => p.id === id || (name && p.name?.toLowerCase().trim() === name));
    if (!plan) throw new Error(`Plan '${id || name}' not found.`);

    if (inputs.newName) plan.name = inputs.newName;
    if (inputs.content !== undefined) plan.content = inputs.content;
    plan.updatedAt = new Date().toISOString();

    store.setPlans(rId, plans);
    return { success: true, plan, message: `Updated plan '${plan.name}'.` };
};

handlers['delete_plan'] = async (inputs: any) => {
    const rId = inputs.routineId || store.getState().activeRoutineId;
    const plans = store.getPlans(rId);
    const id = inputs.planId;
    const name = inputs.name?.toLowerCase().trim();

    const idx = plans.findIndex((p: any) => p.id === id || (name && p.name?.toLowerCase().trim() === name));
    if (idx === -1) throw new Error(`Plan '${id || name}' not found.`);

    const removed = plans.splice(idx, 1)[0];
    store.setPlans(rId, plans);
    return { success: true, message: `Deleted plan '${removed.name}'.` };
};

// 30. Quotes
handlers['read_quotes'] = async () => {
    const quotes = store.getQuotes();
    return {
        totalQuotes: quotes.length,
        quotes: quotes.map((q: any) => ({
            id: q.id,
            text: q.text || q.quote || '',
            author: q.author || 'Anonymous'
        }))
    };
};

handlers['add_quote'] = async (inputs: any) => {
    const text = inputs.quote || inputs.text;
    if (!text) throw new Error("quote or text is required.");
    const quotes = store.getQuotes();
    const newQuote = { id: `q-${Date.now()}`, text, author: inputs.author || 'Anonymous' };
    quotes.push(newQuote);
    store.setQuotes(quotes);
    return { success: true, quote: newQuote, message: `Added quote: "${newQuote.text}"` };
};

handlers['delete_quote'] = async (inputs: any) => {
    const quotes = store.getQuotes();
    const id = inputs.quoteId;
    const text = (inputs.quote || inputs.text || '').toLowerCase().trim();

    const idx = quotes.findIndex((q: any) => q.id === id || (text && (q.text || q.quote || '').toLowerCase().includes(text)));
    if (idx === -1) throw new Error(`Quote not found.`);

    quotes.splice(idx, 1);
    store.setQuotes(quotes);
    return { success: true, message: `Deleted quote.` };
};

// 31. Coins & Targets
handlers['read_coins'] = async (inputs: any = {}) => {
    const { entries, targets } = store.getCoins();
    return {
        totalEntries: entries.length,
        totalTargets: Object.keys(targets).length,
        coinsTargets: targets,
        coinsEntries: inputs.includeEntries ? entries : undefined
    };
};

handlers['add_coins_entry'] = async (inputs: any) => {
    if (inputs.amount === undefined) throw new Error("amount is required.");
    const { entries } = store.getCoins();
    const newEntry = {
        id: `coin-${Date.now()}`,
        date: inputs.date || getTodayDateStr(),
        amount: Number(inputs.amount) || 0,
        source: inputs.source || '',
        notes: inputs.notes || ''
    };
    entries.push(newEntry);
    store.setCoinsEntries(entries);
    return { success: true, entry: newEntry, message: `Added coins entry of ${newEntry.amount}.` };
};

handlers['delete_coins_entry'] = async (inputs: any) => {
    const { entries } = store.getCoins();
    const id = inputs.entryId;
    const idx = entries.findIndex((e: any) => e.id === id);
    if (idx === -1) throw new Error(`Coins entry '${id}' not found.`);

    entries.splice(idx, 1);
    store.setCoinsEntries(entries);
    return { success: true, message: `Deleted coins entry.` };
};

handlers['set_coins_target'] = async (inputs: any) => {
    if (!inputs.year || inputs.target === undefined) throw new Error("year and target are required.");
    const { targets } = store.getCoins();
    targets[String(inputs.year)] = Number(inputs.target);
    store.setCoinsTargets(targets);
    return { success: true, year: inputs.year, target: inputs.target, message: `Set annual coins target for ${inputs.year} to ${inputs.target}.` };
};

// 32. Content Dispatch & Currency
handlers['read_dispatch'] = async () => {
    const dispatch = store.getDispatch();
    return { dispatch: dispatch || { personas: [], platforms: [] } };
};

handlers['toggle_dispatch_slot'] = async (inputs: any) => {
    const dispatch = store.getDispatch() || {};
    const dateStr = inputs.date || getTodayDateStr();
    const slotId = inputs.slotId;

    const completions = { ...(dispatch.completions || {}) };
    const dayComp = { ...(completions[dateStr] || {}) };
    dayComp[slotId] = inputs.completed !== undefined ? Boolean(inputs.completed) : !dayComp[slotId];
    completions[dateStr] = dayComp;
    dispatch.completions = completions;

    store.setDispatch(dispatch);
    return { success: true, slotId, completed: dayComp[slotId], message: `Toggled dispatch slot status.` };
};

handlers['add_dispatch_slot'] = async (inputs: any) => {
    if (!inputs.platform || !inputs.time) throw new Error("platform and time are required.");
    const dispatch = store.getDispatch() || { adHocSlots: {} };
    const dateStr = inputs.date || getTodayDateStr();
    const adHoc = { ...(dispatch.adHocSlots || {}) };
    const daySlots = [...(adHoc[dateStr] || [])];

    const newSlot = {
        id: `slot-${Date.now()}`,
        platform: inputs.platform,
        time: inputs.time,
        topic: inputs.topic || ''
    };
    daySlots.push(newSlot);
    adHoc[dateStr] = daySlots;
    dispatch.adHocSlots = adHoc;

    store.setDispatch(dispatch);
    return { success: true, slot: newSlot, message: `Added dispatch slot on ${inputs.platform} at ${inputs.time}.` };
};

handlers['set_currency'] = async (inputs: any) => {
    if (!inputs.currency) throw new Error("currency is required.");
    const code = inputs.currency.toUpperCase().trim();
    store.setCurrency(code);
    return { success: true, currency: code, message: `Set currency to ${code}.` };
};

// 33. Navigation (UI State Tracker)
handlers['navigate_app'] = async (inputs: any) => {
    return {
        success: true,
        centerTab: inputs.centerTab || 'tasks',
        leftTab: inputs.leftTab || 'routine',
        message: `Navigated UI to ${inputs.centerTab || 'tasks'} (center) and ${inputs.leftTab || 'routine'} (sidebar).`
    };
};

// 34. Habit Engine: read_lagging
handlers['read_lagging'] = async (inputs: any = {}) => {
    const queryHabit = (inputs.habitName || '').toLowerCase().trim();
    const routines = store.getRoutines();
    const targetRoutine = inputs.routineId
        ? routines.find((r: any) => r.id === inputs.routineId || r.name?.toLowerCase().includes(inputs.routineId.toLowerCase()))
        : store.getActiveRoutine();

    if (!targetRoutine) throw new Error("No routine found.");

    const startStr = targetRoutine.start || getTodayDateStr();
    const todayStr = getTodayDateStr();
    const currentHabits = Array.isArray(targetRoutine.habits)
        ? targetRoutine.habits
        : [...(targetRoutine?.habits?.daily || []), ...(targetRoutine?.habits?.weekly || [])];

    const filteredHabits = queryHabit
        ? currentHabits.filter((h: any) => h.name && h.name.toLowerCase().includes(queryHabit))
        : currentHabits;

    if (queryHabit && filteredHabits.length === 0) {
        throw new Error(`Habit '${inputs.habitName}' not found in routine '${targetRoutine.name}'.`);
    }

    const dailyLogs = targetRoutine.dailyLogs || {};
    const habitProgress = targetRoutine.habitProgress || {};

    const startDate = new Date(startStr);
    const todayDate = new Date(todayStr);
    const dates: string[] = [];
    const curr = new Date(startDate);
    let count = 0;
    while (curr <= todayDate && count < 365) {
        dates.push(formatDate(curr));
        curr.setDate(curr.getDate() + 1);
        count++;
    }
    if (dates.length === 0) dates.push(todayStr);

    const laggingItems: Array<{
        date: string;
        habitId: string;
        habitName: string;
        durationMinutes: number;
        remainingMinutes: number;
    }> = [];

    for (const d of dates) {
        const dayLog = dailyLogs[d] || {};
        const dayProg = habitProgress[d] || {};
        for (const h of filteredHabits) {
            const isComplete = dayLog[h.id] === true;
            if (!isComplete) {
                const durMin = typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');
                const prog = dayProg[h.id];
                const currentLogged = prog?.current || 0;
                const remaining = Math.max(0, durMin - currentLogged);
                laggingItems.push({
                    date: d,
                    habitId: h.id,
                    habitName: h.name,
                    durationMinutes: durMin,
                    remainingMinutes: remaining > 0 ? remaining : durMin
                });
            }
        }
    }

    if (laggingItems.length === 0) {
        return {
            routineName: targetRoutine.name,
            hasLag: false,
            message: queryHabit
                ? `Great job! No lagging days found for '${queryHabit}' in '${targetRoutine.name}'.`
                : `All caught up! No lagging habits found in '${targetRoutine.name}'.`
        };
    }

    const oldest = laggingItems[0];
    const singleFocus = inputs.scope !== 'all_lagging';

    return {
        routineName: targetRoutine.name,
        hasLag: true,
        singleFocus,
        oldestLag: {
            date: oldest.date,
            habitName: oldest.habitName,
            durationMinutes: oldest.remainingMinutes
        },
        totalLaggingInstances: laggingItems.length,
        allLaggingDays: singleFocus ? undefined : laggingItems,
        message: `You have ${oldest.remainingMinutes} minutes of '${oldest.habitName}' to be done on ${oldest.date}.`
    };
};

// 35. Habit Engine: auto_fill_habit
handlers['auto_fill_habit'] = async (inputs: any) => {
    const queryHabit = (inputs.habitName || '').toLowerCase().trim();
    if (!queryHabit) throw new Error("habitName is required.");

    const durationMinutes = Number(inputs.durationMinutes) || 0;
    const todayStr = getTodayDateStr();
    const routines = store.getRoutines();
    const active = store.getActiveRoutine();

    const targetRoutines = inputs.routineId
        ? routines.filter((r: any) => r.id === inputs.routineId || r.name?.toLowerCase().includes(inputs.routineId.toLowerCase()))
        : [active, ...routines.filter((r: any) => r.id !== active?.id)].filter(Boolean);

    let remainingMinutes = durationMinutes;
    const filledSummary: any[] = [];
    const updatedRoutines = [...routines];

    for (const routine of targetRoutines) {
        const currentHabits = Array.isArray(routine.habits)
            ? routine.habits
            : [...(routine?.habits?.daily || []), ...(routine?.habits?.weekly || [])];

        const matchedHabits = currentHabits.filter((h: any) => h.name && h.name.toLowerCase().includes(queryHabit));
        if (matchedHabits.length === 0) continue;

        const routineIdx = updatedRoutines.findIndex((r: any) => r.id === routine.id);
        if (routineIdx === -1) continue;

        const routineCopy = { ...updatedRoutines[routineIdx] };
        const dailyLogs = { ...(routineCopy.dailyLogs || {}) };
        const habitProgress = { ...(routineCopy.habitProgress || {}) };
        const timeLogs = { ...(routineCopy.timeLogs || {}) };

        const startStr = routineCopy.start || todayStr;
        const startDate = new Date(startStr);
        const todayDate = new Date(todayStr);
        const dates: string[] = [];
        const curr = new Date(startDate);
        let count = 0;
        while (curr <= todayDate && count < 365) {
            dates.push(formatDate(curr));
            curr.setDate(curr.getDate() + 1);
            count++;
        }
        if (dates.length === 0) dates.push(todayStr);

        for (const h of matchedHabits) {
            const habitTargetMin = typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');

            if (durationMinutes === 0) {
                const targetDate = dates.find(d => !dailyLogs[d]?.[h.id]) || todayStr;
                dailyLogs[targetDate] = { ...(dailyLogs[targetDate] || {}), [h.id]: true };
                habitProgress[targetDate] = {
                    ...(habitProgress[targetDate] || {}),
                    [h.id]: { current: habitTargetMin, target: habitTargetMin, unit: 'minutes', updatedAt: new Date().toISOString() }
                };
                filledSummary.push({ routine: routineCopy.name, habit: h.name, date: targetDate, minutesFilled: habitTargetMin });
                break;
            }

            for (const d of dates) {
                if (remainingMinutes <= 0) break;
                const dayLog = { ...(dailyLogs[d] || {}) };
                if (dayLog[h.id] === true) continue;

                const prog = habitProgress[d]?.[h.id] || { current: 0, target: habitTargetMin, unit: 'minutes' };
                const needed = Math.max(0, habitTargetMin - prog.current);
                const allocating = Math.min(remainingMinutes, needed);

                const newCurrent = prog.current + allocating;
                remainingMinutes -= allocating;

                const isNowComplete = newCurrent >= habitTargetMin;
                dayLog[h.id] = isNowComplete;
                dailyLogs[d] = dayLog;
                habitProgress[d] = {
                    ...(habitProgress[d] || {}),
                    [h.id]: { current: newCurrent, target: habitTargetMin, unit: 'minutes', updatedAt: new Date().toISOString() }
                };

                const dayTimeLogs = [...(timeLogs[d] || [])];
                dayTimeLogs.push({
                    id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    startTime: '12:00 PM',
                    endTime: '12:00 PM',
                    duration: allocating,
                    desc: `Auto-filled via MCP (${allocating} min)`,
                    tagGoalId: h.id,
                    tagName: h.name,
                    color: h.color
                });
                timeLogs[d] = dayTimeLogs;

                filledSummary.push({ routine: routineCopy.name, habit: h.name, date: d, minutesFilled: allocating, completed: isNowComplete });
            }
        }

        routineCopy.dailyLogs = dailyLogs;
        routineCopy.habitProgress = habitProgress;
        routineCopy.timeLogs = timeLogs;
        updatedRoutines[routineIdx] = routineCopy;
    }

    if (filledSummary.length > 0) {
        store.setRoutines(updatedRoutines);
    }

    return {
        success: filledSummary.length > 0,
        surplusMinutesRemaining: remainingMinutes,
        filled: filledSummary,
        message: filledSummary.length > 0
            ? `Filled ${filledSummary.map(f => `${f.habit} on ${f.date} (${f.minutesFilled}m)`).join(', ')}${remainingMinutes > 0 ? `. Surplus ${remainingMinutes}m available.` : '.'}`
            : `No matching incomplete habits found for '${inputs.habitName}'.`
    };
};

// 36. Habit Engine: log_partial_progress
handlers['log_partial_progress'] = async (inputs: any) => {
    const queryHabit = (inputs.habitName || '').toLowerCase().trim();
    const progressAmount = Number(inputs.progressAmount) || 0;
    const unit = inputs.unit || 'minutes';
    const dateStr = inputs.date || getTodayDateStr();

    const active = store.getActiveRoutine();
    const currentHabits = Array.isArray(active?.habits)
        ? active.habits
        : [...(active?.habits?.daily || []), ...(active?.habits?.weekly || [])];

    const habit = currentHabits.find((h: any) => h.id === inputs.habitId || (queryHabit && h.name && h.name.toLowerCase().includes(queryHabit)));
    if (!habit) throw new Error(`Habit '${inputs.habitName || inputs.habitId}' not found.`);

    const targetAmount = typeof habit.duration === 'number' ? habit.duration : parseDuration(habit.duration || habit.time || '15m');
    const currentLogs = { ...(active?.dailyLogs || {}) };
    const dayLog = { ...(currentLogs[dateStr] || {}) };

    const currentProg = { ...(active?.habitProgress || {}) };
    const dayProg = { ...(currentProg[dateStr] || {}) };
    const prevCurrent = dayProg[habit.id]?.current || 0;
    const newCurrent = prevCurrent + progressAmount;
    const isComplete = newCurrent >= targetAmount;

    dayLog[habit.id] = isComplete;
    currentLogs[dateStr] = dayLog;

    dayProg[habit.id] = {
        current: newCurrent,
        target: targetAmount,
        unit,
        updatedAt: new Date().toISOString()
    };
    currentProg[dateStr] = dayProg;

    const currentTimeLogs = { ...(active?.timeLogs || {}) };
    const dayTimeLogs = [...(currentTimeLogs[dateStr] || [])];
    dayTimeLogs.push({
        id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        startTime: formatMinutesToTime(Math.max(0, 720 - progressAmount)),
        endTime: '12:00 PM',
        duration: progressAmount,
        desc: `Logged ${progressAmount} ${unit}`,
        tagGoalId: habit.id,
        tagName: habit.name,
        color: habit.color
    });
    currentTimeLogs[dateStr] = dayTimeLogs;

    store.updateActiveRoutine({
        dailyLogs: currentLogs,
        habitProgress: currentProg,
        timeLogs: currentTimeLogs
    });

    // Also advance matching counters if any
    const counters = store.getCounters();
    let counterUpdated = false;
    for (const c of counters) {
        if (c.name && habit.name && (c.name.toLowerCase().includes(queryHabit) || habit.name.toLowerCase().includes(c.name.toLowerCase()))) {
            c.todayCount = (c.todayCount || 0) + progressAmount;
            c.backlog = Math.max(0, (c.backlog || 0) - progressAmount);
            counterUpdated = true;
        }
    }
    if (counterUpdated) {
        store.setCounters(counters);
    }

    const remaining = Math.max(0, targetAmount - newCurrent);
    return {
        success: true,
        habitName: habit.name,
        date: dateStr,
        logged: newCurrent,
        target: targetAmount,
        remaining,
        completed: isComplete,
        message: isComplete
            ? `Habit '${habit.name}' is now 100% complete for ${dateStr}!`
            : `Logged ${progressAmount} ${unit} for '${habit.name}'. ${remaining} ${unit} remaining.`
    };
};

// 37. Superpower CLI Tool: get_daily_summary
handlers['get_daily_summary'] = async (inputs: any = {}) => {
    const dateStr = inputs.date || getTodayDateStr();
    const active = store.getActiveRoutine();
    const tasks = store.getQuickTasks();
    const counters = store.getCounters();
    const quotes = store.getQuotes();

    const rawHabits = Array.isArray(active?.habits)
        ? active.habits
        : [...(active?.habits?.daily || []), ...(active?.habits?.weekly || [])];

    const dayLog = active?.dailyLogs?.[dateStr] || {};
    const dayProg = active?.habitProgress?.[dateStr] || {};

    const completedHabits: string[] = [];
    const pendingHabits: Array<{ name: string; remainingMinutes: number }> = [];

    for (const h of rawHabits) {
        const dur = typeof h.duration === 'number' ? h.duration : parseDuration(h.duration || h.time || '15m');
        if (dayLog[h.id] === true) {
            completedHabits.push(h.name);
        } else {
            const current = dayProg[h.id]?.current || 0;
            const remaining = Math.max(0, dur - current);
            pendingHabits.push({ name: h.name, remainingMinutes: remaining });
        }
    }

    const pendingTasks = tasks.filter((t: any) => !t.completed).map((t: any) => t.name);
    const counterStatus = counters.map((c: any) => ({
        name: c.name,
        todayCount: c.todayCount || 0,
        target: c.target || 0,
        met: (c.todayCount || 0) >= (c.target || 0)
    }));

    // Random quote
    const quote = quotes.length > 0 ? quotes[Math.floor(Math.random() * quotes.length)] : null;
    const quoteText = quote ? (quote.text || quote.quote) : null;

    const completionRate = rawHabits.length > 0
        ? Math.round((completedHabits.length / rawHabits.length) * 100)
        : 100;

    return {
        date: dateStr,
        activeRoutine: active?.name,
        habits: {
            total: rawHabits.length,
            completedCount: completedHabits.length,
            pendingCount: pendingHabits.length,
            completionRate: `${completionRate}%`,
            completed: completedHabits,
            pending: pendingHabits
        },
        pendingQuickTasks: {
            count: pendingTasks.length,
            tasks: pendingTasks.slice(0, 10)
        },
        counters: counterStatus,
        quote: quoteText ? `"${quoteText}" - ${quote.author || 'Anonymous'}` : undefined
    };
};
