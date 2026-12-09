import {confirmThen} from './askConfirm';
import {isPublicItem, visibleIn} from '../utils/publicItems';
import {toast} from '../utils/toast';
import {getContainerWidth} from '../hooks/useContainerWidth';
import React, {useState} from 'react';
import {Activity, Plus, Rocket, Target} from 'lucide-react';
import SearchSortBar from './SearchSortBar';
import BaseModal from './BaseModal';
import GoalCard from './GoalCard';
import GoalForm from './GoalForm';
import {moveItemRelativeTo} from '../hooks/useDragReorder';
import type {GoalCategory} from '../utils/goalTransfer';
import {useGoalPaneForm} from '../hooks/useGoalPaneForm';
import type {Habit, RoutineGoal} from '../types/routine';
import type {LifeGoal} from '../types/goals';
import GoalInfoModal from './GoalInfoModal';

interface RoutineGoalPaneProps {
    isPublicView?: boolean;
    routineGoals: RoutineGoal[];
    setRoutineGoals: React.Dispatch<React.SetStateAction<RoutineGoal[]>>;
    habits?: Habit[];
    setHabits?: React.Dispatch<React.SetStateAction<Habit[]>>;
    activeTemplateId?: string;
    onRoutineGoalBadgeClick?: (id: string) => void;
    headerTabs?: React.ReactNode;
    lifeGoals?: LifeGoal[];
    setLifeGoals?: React.Dispatch<React.SetStateAction<any[]>>;
    moneyGoals?: any[];
    setMoneyGoals?: React.Dispatch<React.SetStateAction<any[]>>;
    setActiveLeftTab?: (tab: GoalCategory) => void;
    milestones?: Record<string, string>;
}


export default function RoutineGoalPane({
                                            isPublicView,
                                            routineGoals,
                                            setRoutineGoals,
                                            habits,
                                            setHabits,
                                            onRoutineGoalBadgeClick,
                                            headerTabs,
                                            setLifeGoals,
                                            setMoneyGoals,
                                            setActiveLeftTab,
                                            milestones,
                                        }: RoutineGoalPaneProps) {
    // blocks follow their habit, which follows this goal's colour (utils/templateBlocks): saving copies nothing to them
    const routineGoalForm = useGoalPaneForm<RoutineGoal>({
        isPublicView,
        category: 'routine',
        fabEvent: 'fab:add-routine-goal',
        findGoal: id => routineGoals.find(g => g.id === id),
        transfer: {setLifeGoals, setMoneyGoals, setRoutineGoals, setActiveLeftTab},
        mapFormData: data => ({
            name: data.name,
            color: data.color,
            areaId: data.areaId,
            desc: data.desc,
            cost: String(data.cost ?? ''),
            isPublic: data.isPublic,
            category: data.category,
            noteLink: data.noteLink
        })
    });
    const {openAdd: openAddRoutineGoal, openEdit: openEditRoutineGoal, editingId: editingRoutineGoalId} = routineGoalForm;
    const [drawerRoutineGoalId, setDrawerRoutineGoalId] = useState<string | null>(null);
    const [infoGoalId, setInfoGoalId] = useState<string | null>(null);

    const toggleRoutineGoal = (id: string) => {
        const now = new Date().toISOString();
        setRoutineGoals(routineGoals.map((g: RoutineGoal) => {
            if (g.id !== id) return g;
            const isCompleting = !g.completed;
            return {
                ...g, completed: isCompleting, completedAt: isCompleting ? ((g as any).completedAt || now) : undefined
            };
        }));
    };

    const deleteRoutineGoal = (id: string, name: string) => {
        confirmThen({
            title: 'Delete Routine Goal',
            message: `Are you sure you want to delete the routine goal: "${name}"? Habits linked to it will be unlinked.`,
            isDanger: true,
            onConfirm: () => {
                setRoutineGoals(routineGoals.filter((g: RoutineGoal) => g.id !== id));

                // 1. Unlink habits
                if (habits && setHabits) {
                    setHabits(habits.map((g: Habit) => {
                        const existingIds = (g.routineGoalIds as string[] | undefined) || (g.routineGoalId ? [g.routineGoalId] : []);
                        const newRIds = existingIds.filter(rid => rid !== id);
                        return {...g, routineGoalIds: newRIds, routineGoalId: undefined};
                    }));
                }
            }
        });
    };

    const [searchQuery, setSearchQuery] = useState('');
    const [sortByName, setSortByName] = useState(false);

    const getLinkedCount = (goal: RoutineGoal) => {
        const txt = (goal.name || '').toLowerCase().trim();
        const visibleHabits = (habits || []).filter(visibleIn(isPublicView));
        const linkedGoals = visibleHabits.filter(g => {
            const rIds = Array.isArray(g.routineGoalIds) ? g.routineGoalIds : (g.routineGoalId ? [g.routineGoalId] : []);
            return rIds.includes(goal.id) || (txt && (g.name || '').toLowerCase().trim() === txt) || (txt && (g.desc as string | undefined) && (g.desc as string).toLowerCase().trim() === txt);
        });
        return linkedGoals.length;
    };

    const displayedGoals = routineGoals.filter((g: RoutineGoal) => (g.name || '').toLowerCase().includes(searchQuery.toLowerCase()) && (!isPublicView || isPublicItem(g)));
    if (sortByName) {
        displayedGoals.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    }

    return (
        <div style={{display: 'flex', flexDirection: 'column', flex: 1, padding: 0, overflow: 'hidden', minHeight: 0}}>
            <div className="goals-pane-content">
                {headerTabs}

                <button
                    onClick={openAddRoutineGoal}
                    className="secondary desktop-only-btn"
                    style={{
                        width: '100%',
                        flexShrink: 0,
                        marginBottom: '8px',
                        justifyContent: 'center',
                        gap: '8px',
                        padding: '8px',
                        borderStyle: 'dashed'
                    }}
                >
                    <Plus size={16}/> Add Routine Goal
                </button>

                <SearchSortBar
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    sortByName={sortByName}
                    setSortByName={setSortByName}
                    isFilterActive={false}
                    onFilterClear={() => {
                    }}
                />
                <div className="pane-scroll" style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                    overflowY: 'auto',
                    flex: 1,
                    padding: '12px 12px 12px 6px',
                    marginTop: '0px'
                }}>
                    {(() => {
                        const activeGoals = displayedGoals.filter((g) => !g.completed);
                        const completedGoals = displayedGoals.filter((g) => g.completed);
                        const isReorderDisabled = !!searchQuery || !!sortByName;

                        const renderGoalItem = (goal: RoutineGoal, idx: number, list: RoutineGoal[]) => {
                            const absoluteIndex = routineGoals.findIndex((g) => g.id === goal.id);
                            return (
                                <GoalCard
                                    key={goal.id}
                                    goal={goal}
                                    index={absoluteIndex}
                                    linkedCount={getLinkedCount(goal)}
                                    canMoveUp={idx > 0}
                                    canMoveDown={idx < list.length - 1}
                                    onMoveUp={() => setRoutineGoals(prev => moveItemRelativeTo(prev, goal, list[idx - 1], 'before'))}
                                    onMoveDown={() => setRoutineGoals(prev => moveItemRelativeTo(prev, goal, list[idx + 1], 'after'))}
                                    isReorderDisabled={isReorderDisabled}
                                    onToggle={toggleRoutineGoal}
                                    onEdit={openEditRoutineGoal}
                                    onCardClick={(g) => setInfoGoalId(g.id)}
                                    onBadgeClick={(id) => {
                                        if (getContainerWidth() >= 1180) {
                                            if (onRoutineGoalBadgeClick) onRoutineGoalBadgeClick(id);
                                        } else {
                                            setDrawerRoutineGoalId(id);
                                        }
                                    }}
                                />
                            );
                        };

                        return (<>
                                {activeGoals.map((g, idx) => renderGoalItem(g, idx, activeGoals))}
                                {completedGoals.length > 0 && (<div style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        margin: '16px 0 8px 0',
                                        justifyContent: 'space-between'
                                    }}>
                                        <span style={{
                                            padding: '0 12px 0 0',
                                            fontSize: '12px',
                                            color: 'var(--text-secondary)',
                                            fontWeight: 500
                                        }}>
                                            Completed
                                        </span>
                                        <div style={{flex: 1, height: '1px', background: 'var(--panel-border)'}}/>
                                        <button
                                            onClick={() => {
                                                confirmThen({
                                                    title: 'Delete All Completed',
                                                    message: 'Clear all finished routine goals? You can undo right after.',
                                                    isDanger: true,
                                                    onConfirm: () => {
                                                        const before = routineGoals;
                                                        setRoutineGoals(before.filter((g) => !g.completed));
                                                        toast('Cleared finished routine goals.', () => setRoutineGoals(before));
                                                    }
                                                });
                                            }}
                                            className="icon-btn"
                                            style={{
                                                background: 'none',
                                                border: 'none',
                                                color: 'var(--danger)',
                                                fontSize: '12px',
                                                cursor: 'pointer',
                                                padding: '4px 8px',
                                                fontWeight: 500,
                                                opacity: 0.8
                                            }}
                                        >
                                            Delete all
                                        </button>
                                    </div>)}
                                {completedGoals.map((g, idx) => renderGoalItem(g, idx, completedGoals))}
                            </>);
                    })()}
                    {routineGoals.length === 0 && (<div style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '40px 20px',
                            color: 'var(--text-secondary)',
                            textAlign: 'center',
                            border: '1px dashed var(--panel-border)',
                            borderRadius: '12px',
                            marginTop: '8px'
                        }}>
                            <Rocket size={32} style={{marginBottom: '12px', opacity: 0.5, color: 'var(--accent)'}}/>
                            <div style={{fontSize: '14px', fontWeight: '500', color: 'var(--text-strong)'}}>No routine goals yet</div>
                            <div style={{fontSize: '13px', marginTop: '4px'}}>The big things you want to finish in this period. Tap the + button to add the first one.
                            </div>
                        </div>)}
                </div>
            </div>

            {/* BOTTOM METRICS: Routine Insights */}
            <div className="pane-footer">
                <div style={{
                    display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)'
                }}>
                    <Activity size={14} color="var(--accent)"/>
                    {(() => {
                        const visibleRoutineGoals = (routineGoals || []).filter(visibleIn(isPublicView));
                        return <>Routine Goals
                            : {visibleRoutineGoals.filter((g: RoutineGoal) => g.completed).length} / {visibleRoutineGoals.length}</>;
                    })()}
                </div>
            </div>

            {/* Routine Goal Modal */}
            <BaseModal
                isOpen={routineGoalForm.showModal}
                onClose={routineGoalForm.closeModal}
                title={<span style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                    <Target size={18} color="var(--accent)"/>
                    {editingRoutineGoalId ? 'Edit Routine Goal' : 'New Routine Goal'}
                </span>}
                bodyClassName="modal-body-fixed-footer"
            >
                <GoalForm
                    formData={routineGoalForm.form}
                    setFormData={routineGoalForm.setFormData}
                    onSubmit={routineGoalForm.save}
                    onCancel={routineGoalForm.closeModal}
                    onDelete={editingRoutineGoalId ? () => {
                        deleteRoutineGoal(editingRoutineGoalId, routineGoalForm.form.name);
                        routineGoalForm.closeModal();
                    } : undefined}
                    onDuplicate={editingRoutineGoalId ? routineGoalForm.duplicate : undefined}
                    isEditing={!!editingRoutineGoalId}
                    colorError={routineGoalForm.colorError}
                    setColorError={routineGoalForm.setColorError}
                    currentCategory="routine"
                />
            </BaseModal>

            {/* Confirm Modal */}

            {drawerRoutineGoalId && (<BaseModal
                    isOpen={!!drawerRoutineGoalId}
                    onClose={() => setDrawerRoutineGoalId(null)}
                    title={<span style={{display: 'flex', alignItems: 'center', gap: '8px'}}>Linked Habits</span>}
                >
                    <div style={{display: 'flex', flexDirection: 'column', gap: '12px'}}>
                        {(() => {
                            const linkedHabits = (habits || []).filter(g => ((g.routineGoalIds as string[] | undefined)?.includes(drawerRoutineGoalId) || g.routineGoalId === drawerRoutineGoalId) && (!isPublicView || isPublicItem(g)));
                            if (linkedHabits.length === 0) {
                                return <div style={{color: 'var(--text-secondary)'}}>No habits linked to this
                                    goal.</div>;
                            }
                            return (<div>
                                    {linkedHabits.map(h => (<div key={h.id} style={{
                                            padding: '8px',
                                            background: 'var(--surface-light)',
                                            borderRadius: '6px',
                                            marginBottom: '4px'
                                        }}>
                                            {h.name}
                                        </div>))}
                                </div>);
                        })()}
                    </div>
                </BaseModal>)}

            {(() => {
                const goal = infoGoalId ? routineGoals.find(g => g.id === infoGoalId) : null;
                const hex = goal?.color || '#1982C4';
                const linkedHabits = infoGoalId ? (habits || []).filter(h => ((h.routineGoalIds as string[] | undefined)?.includes(infoGoalId) || h.routineGoalId === infoGoalId) && (!isPublicView || isPublicItem(h))) : [];

                return (
                    <GoalInfoModal
                        isOpen={!!infoGoalId}
                        onClose={() => setInfoGoalId(null)}
                        goal={goal}
                        icon={<Target size={18} color={hex} />}
                        costLabel="Estimated Cost"
                        linkedHabits={linkedHabits}
                        milestones={milestones}
                        onEdit={openEditRoutineGoal}
                    />
                );
            })()}
        </div>);
}
