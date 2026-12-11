import type * as React from 'react';
import {confirmThen} from '../components/askConfirm';
import type {Block, RoutineUpdate, Template} from '../components/myday/types';
import type {Habit, HabitBundle} from '../types/routine';
import {bundleSubBlocks, parseDuration} from '../utils';
import {DAYS_OF_WEEK} from '../utils/time';

export interface TemplateActionsInput {
    templates: Template[];
    setTemplates: React.Dispatch<React.SetStateAction<Template[]>>;
    activeTemplateId: string;
    setActiveTemplateId: React.Dispatch<React.SetStateAction<string>>;
    activeTemplate: Template | undefined;
    dayMapping: Record<string, string>;
    setDayMapping: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    updateActiveRoutine?: (updates: RoutineUpdate) => void;
    habits: Habit[];
}

export interface TemplateActions {
    /** New empty template, made active; unassigned days get it. */
    createTemplate: (name: string) => void;
    renameTemplate: (name: string) => void;
    duplicateTemplate: () => void;
    /** Asks first; days and habits pointing at it are cleared. */
    deleteTemplate: () => void;
    updateBlockTime: (blockId: string, newStartTime: number, newDuration: number) => void;
    deleteBlock: (blockId: string) => void;
    /** A drag from the habits list, a bundle or the timeline itself, dropped at `startMinutes`. */
    dropBlock: (dataTransfer: DataTransfer, startMinutes: number) => void;
    /** Tap to add: the habit goes right after the last block. */
    addHabitBlock: (habit: Habit) => void;
    /** Tap to add: the bundle goes right after the last block. */
    addBundleBlock: (bundle: HabitBundle, duration: number, color: string) => void;
}

const calculateNextStartTime = (blocks: Block[]) => {
    let startMinutes;
    if (blocks.length > 0) {
        const lastBlock = blocks.reduce((prev, current) => (prev.startTime + prev.duration > current.startTime + current.duration) ? prev : current);
        startMinutes = lastBlock.startTime + lastBlock.duration;
        startMinutes = Math.ceil(startMinutes / 15) * 15;
    } else {
        const now = new Date();
        startMinutes = Math.floor((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
    }
    if (startMinutes > 1440 - 15) startMinutes = 1440 - 15;
    return startMinutes;
};

/**
 * The template and block edits My Day performs. Each writes through `updateActiveRoutine` when given (one save),
 * else through the separate setters. The shared tools in tools/schedule.ts are not reused: they find blocks by
 * name, copy shared templates per day and refuse to delete the last template, so their results differ from these.
 */
export function useTemplateActions({
                                       templates,
                                       setTemplates,
                                       activeTemplateId,
                                       setActiveTemplateId,
                                       activeTemplate,
                                       dayMapping,
                                       setDayMapping,
                                       updateActiveRoutine,
                                       habits
                                   }: TemplateActionsInput): TemplateActions {
    const commitTemplates = (updatedTemplates: Template[]) => {
        if (updateActiveRoutine) {
            updateActiveRoutine({templates: updatedTemplates});
        } else {
            setTemplates(updatedTemplates);
        }
    };

    const editActiveBlocks = (edit: (blocks: Block[]) => Block[]) => commitTemplates(templates.map((t: Template) =>
        t.id === activeTemplateId ? {...t, blocks: edit(t.blocks)} : t));

    const createAndSetTemplate = (newTemplate: Template) => {
        const newId = newTemplate.id;
        const nextTemplates = [...templates, newTemplate];

        // Assign unassigned days to the newly created/duplicated template
        const updatedMapping = {...dayMapping};
        let mappingChanged = false;
        DAYS_OF_WEEK.forEach(day => {
            if (!updatedMapping[day] || updatedMapping[day] === '') {
                updatedMapping[day] = newId;
                mappingChanged = true;
            }
        });

        if (updateActiveRoutine) {
            updateActiveRoutine({templates: nextTemplates, ...(mappingChanged ? {dayMapping: updatedMapping} : {})});
            setActiveTemplateId(newId); // the view is per device (App), not in the file
        } else {
            setTemplates(nextTemplates);
            if (mappingChanged) setDayMapping(updatedMapping);
            setActiveTemplateId(newId);
        }
    };

    const createTemplate = (name: string) => createAndSetTemplate({id: Date.now().toString(), name, blocks: []});

    const renameTemplate = (name: string) => commitTemplates(templates.map((t: Template) => t.id === activeTemplateId ? {
        ...t, name
    } : t));

    const duplicateTemplate = () => {
        if (!activeTemplate) return;
        createAndSetTemplate({...activeTemplate, id: Date.now().toString(), name: `${activeTemplate.name} (Copy)`});
    };

    const deleteTemplate = () => {
        confirmThen({
            title: 'Delete Template',
            message: `do you wanna delete ${activeTemplate?.name}?`,
            isDanger: true,
            onConfirm: () => {
                const newTemplates = templates.filter((t: Template) => t.id !== activeTemplateId);

                let finalTemplates: Template[];
                let newActiveId: string;

                if (newTemplates.length === 0) {
                    newActiveId = Date.now().toString();
                    finalTemplates = [{id: newActiveId, name: 'Vanilla whatchadoin', blocks: []}];
                } else {
                    finalTemplates = newTemplates;
                    newActiveId = newTemplates[0]!.id;
                }

                const updates: RoutineUpdate = {templates: finalTemplates, activeTemplateId: newActiveId};

                // Remove references in dayMapping
                const updatedMapping = {...dayMapping};
                let mappingChanged = false;
                Object.keys(updatedMapping).forEach(day => {
                    if (updatedMapping[day] === activeTemplateId) {
                        updatedMapping[day] = newTemplates.length === 0 ? newActiveId : '';
                        mappingChanged = true;
                    }
                });
                if (mappingChanged) {
                    updates.dayMapping = updatedMapping;
                }

                // Clean up habits pointing to the deleted template
                if (habits && habits.length > 0) {
                    updates.habits = habits.map(h => {
                        const curTIds = Array.isArray(h.templateIds) && h.templateIds.length > 0
                            ? h.templateIds
                            : (h.templateId ? [h.templateId] : ['all']);

                        if (curTIds.includes(activeTemplateId)) {
                            const filteredTIds = curTIds.filter(id => id !== activeTemplateId);
                            const nextTIds = filteredTIds.length > 0 ? filteredTIds : ['all'];
                            return {
                                ...h,
                                templateIds: nextTIds,
                                templateId: nextTIds[0] || 'all'
                            };
                        }
                        return h;
                    });
                }

                if (updateActiveRoutine) {
                    updateActiveRoutine(updates);
                    setActiveTemplateId(newActiveId);
                } else {
                    setTemplates(finalTemplates);
                    setActiveTemplateId(newActiveId);
                    if (mappingChanged) setDayMapping(updatedMapping);
                }
            },
        });
    };

    const updateBlockTime = (blockId: string, newStartTime: number, newDuration: number) => editActiveBlocks(blocks =>
        blocks.map((b: Block) => b.id === blockId ? {...b, startTime: newStartTime, duration: newDuration} : b));

    const deleteBlock = (id: string) => editActiveBlocks(blocks => blocks.filter((b: Block) => b.id !== id));

    const dropBlock = (dataTransfer: DataTransfer, startMinutes: number) => {
        const source = dataTransfer.getData('source');
        editActiveBlocks(blocks => {
            const newBlocks = [...blocks];
            if (source === 'sidebar') {
                const habitId = dataTransfer.getData('habitId');
                const duration = parseDuration(dataTransfer.getData('time'));
                // name, colour and Public switch come from the habit (filled by the loader, utils/templateBlocks)
                newBlocks.push({id: Date.now().toString(), habitId, name: dataTransfer.getData('task'), startTime: startMinutes, duration});
            } else if (source === 'bundle') {
                const rawPayload = dataTransfer.getData('bundlePayload');
                if (rawPayload) {
                    try {
                        const bundleData = JSON.parse(rawPayload);
                        const {subBlocks, duration: totalDuration} = bundleSubBlocks(bundleData);
                        const isPublicBlock = dataTransfer.getData('isPublic') === 'true';

                        newBlocks.push({
                            id: Date.now().toString(),
                            name: bundleData.name,
                            startTime: startMinutes,
                            duration: totalDuration,
                            color: bundleData.color || subBlocks[0]?.color || 'var(--accent)',
                            isBundle: true,
                            bundleId: bundleData.id,
                            subBlocks: subBlocks,
                            isPublic: isPublicBlock
                        });
                    } catch (err) {
                        console.error('Failed to parse bundle drop', err);
                    }
                }
            } else if (source === 'timeline') {
                const blockId = dataTransfer.getData('blockId');
                const blockIndex = newBlocks.findIndex(b => b.id === blockId);
                if (blockIndex !== -1 && newBlocks[blockIndex]) {
                    newBlocks[blockIndex] = {...newBlocks[blockIndex]!, startTime: startMinutes};
                }
            }
            return newBlocks;
        });
    };

    const addHabitBlock = (habit: Habit) => {
        // Tap to add logic for mobile (and desktop as shortcut)
        const duration = parseDuration(habit.time || '30m');
        editActiveBlocks(blocks => [...blocks,
            {id: Date.now().toString(), habitId: habit.id, name: habit.name, startTime: calculateNextStartTime(blocks), duration}]);
    };

    const addBundleBlock = (bundle: HabitBundle, duration: number, color: string) => editActiveBlocks(blocks => {
        const startMinutes = calculateNextStartTime(blocks);
        const {subBlocks} = bundleSubBlocks(bundle);
        return [...blocks, {
            id: Date.now().toString(),
            name: bundle.name,
            startTime: startMinutes,
            duration,
            color,
            isBundle: true,
            bundleId: bundle.id,
            subBlocks: subBlocks,
            isPublic: true
        }];
    });

    return {createTemplate, renameTemplate, duplicateTemplate, deleteTemplate, updateBlockTime, deleteBlock, dropBlock, addHabitBlock, addBundleBlock};
}
