import {useCallback, useEffect, useState} from 'react';
import {startsPublicIn} from '../utils/publicItems';
import type * as React from 'react';
import {randomPresetColor} from '../utils/colors';
import {type GoalCategory, moveOrSaveGoal, type TransferGoalParams} from '../utils/goalTransfer';
import type {GoalFormState} from '../components/GoalForm';

/** The goal fields the add/edit form reads (life, routine and money goals all have them). */
export interface PaneGoal {
    id: string;
    name?: string;
    color?: string;
    areaId?: unknown;
    desc?: unknown;
    noteLink?: unknown;
    cost?: number | null;
    isPublic?: boolean;
    type?: unknown;
}

export interface GoalPaneFormOptions<G extends PaneGoal> {
    /** The pane's own category: new goals start here. */
    category: GoalCategory;
    /** Window event (sent by the mobile + button) that opens the add form. */
    fabEvent: string;
    /** Finds the goal being edited, for save and duplicate. */
    findGoal: (id: string) => G | undefined;
    /** The setters a save may write to (a goal can move to another category). */
    transfer: Pick<TransferGoalParams, 'setLifeGoals' | 'setMoneyGoals' | 'setRoutineGoals' | 'setActiveLeftTab'>;
    /** Category a goal is edited from (Money's wallet view lists goals of every category). Default: `category`. */
    categoryOf?: (goal: G) => GoalCategory;
    /** Shows a cost of 0 as "0" when editing (Money); otherwise 0 shows as empty. */
    keepZeroCost?: boolean;
    /** Turns what GoalForm sends into the stored form (Routine keeps cost a string). Default: stored as sent. */
    mapFormData?: (data: GoalFormState) => GoalFormState;
    /** Public Mode: a new goal starts public so it stays in view (D108); otherwise private. */
    isPublicView?: boolean;
}

/** Add/edit/duplicate form state shared by the Life, Routine and Money goal panes. */
export function useGoalPaneForm<G extends PaneGoal>({
                                                        category,
                                                        fabEvent,
                                                        findGoal,
                                                        transfer,
                                                        categoryOf,
                                                        keepZeroCost,
                                                        mapFormData,
                                                        isPublicView
                                                    }: GoalPaneFormOptions<G>) {
    const [showModal, setShowModal] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingCategory, setEditingCategory] = useState<GoalCategory>(category);
    const [form, setForm] = useState<GoalFormState>({name: '', color: '', desc: '', cost: '', category, noteLink: ''});
    const [colorError, setColorError] = useState('');

    const closeModal = () => setShowModal(false);

    const openAdd = useCallback(() => {
        setEditingId(null);
        setEditingCategory(category);
        const randomColor = randomPresetColor();
        setForm({name: '', isPublic: startsPublicIn('goal', isPublicView), color: randomColor, areaId: '', desc: '', cost: '', category, noteLink: ''});
        setShowModal(true);
    }, [category, isPublicView]);

    useEffect(() => {
        const handleFab = () => openAdd();
        window.addEventListener(fabEvent, handleFab);
        return () => window.removeEventListener(fabEvent, handleFab);
    }, [fabEvent, openAdd]);

    const openEdit = (goal: G) => {
        setEditingId(goal.id);
        const cat = categoryOf ? categoryOf(goal) : category;
        setEditingCategory(cat);
        setColorError('');
        const goalColor = goal.color || randomPresetColor();
        const goalName = goal.name || '';
        const hasCost = keepZeroCost ? goal.cost !== undefined && goal.cost !== null : !!goal.cost;
        setForm({
            name: goalName,
            color: goalColor,
            areaId: typeof goal.areaId === 'string' ? goal.areaId : '',
            desc: (goal.desc as string) || '',
            noteLink: typeof goal.noteLink === 'string' ? goal.noteLink : '',
            cost: hasCost ? String(goal.cost) : '',
            isPublic: !!goal.isPublic,
            category: cat
        });
        setShowModal(true);
    };

    const transferGoal = (isDuplicate: boolean) => {
        moveOrSaveGoal({
            goalId: editingId,
            sourceCategory: editingCategory,
            targetCategory: form.category || editingCategory,
            isDuplicate,
            formData: form,
            originalGoal: editingId ? findGoal(editingId) : undefined,
            ...transfer,
            onSuccess: closeModal
        });
    };

    const save = (e: React.SyntheticEvent) => {
        e.preventDefault();
        transferGoal(false);
    };

    const duplicate = () => {
        if (!editingId) return;
        transferGoal(true);
    };

    const setFormData = (data: GoalFormState) => setForm(mapFormData ? mapFormData(data) : data);

    return {
        form, setFormData, showModal, closeModal, editingId, editingCategory, colorError, setColorError,
        openAdd, openEdit, save, duplicate
    };
}
