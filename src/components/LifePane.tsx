import {toast} from '../utils/toast';
import {getContainerWidth} from '../hooks/useContainerWidth';
import * as React from 'react';
import {useEffect, useState} from 'react';
import {Activity, Plus, Star} from 'lucide-react';
import SearchSortBar from './SearchSortBar';
import ConfirmModal from './ConfirmModal';
import BaseModal from './BaseModal';
import GoalCard from './GoalCard';
import GoalForm from './GoalForm';
import {moveItemRelativeTo} from '../hooks/useDragReorder';
import {type GoalCategory, moveOrSaveGoal} from '../utils/goalTransfer';
import GoalInfoModal from './GoalInfoModal';

const PRESET_COLORS = ['#FF595E', '#FF9F1C', '#FFCA3A', '#8AC926', '#00F5D4', '#1982C4', '#4361EE', '#6A4C93', '#F15BB5'];

interface Goal {
    id: string;
    name: string;
    color?: string;
    completed?: boolean;
    desc?: string;
    noteLink?: string;
    lifeGoalId?: string;
    cost?: number;
    isPublic?: boolean;
    createdAt?: string;
    completedAt?: string;
}

interface LifePaneProps {
    isPublicView?: boolean;
    lifeGoals: Goal[];
    setLifeGoals: React.Dispatch<React.SetStateAction<Goal[]>>;
    routineGoals?: Goal[];
    setRoutineGoals?: React.Dispatch<React.SetStateAction<Goal[]>>;
    moneyGoals?: any[];
    setMoneyGoals?: React.Dispatch<React.SetStateAction<any[]>>;
    habits?: any[];
    setHabits?: React.Dispatch<React.SetStateAction<any[]>>;
    headerTabs?: React.ReactNode;
    onLifeGoalBadgeClick?: (id: string) => void;
    setActiveLeftTab?: (tab: GoalCategory) => void;
    milestones?: Record<string, string>;
}

interface ConfirmConfig {
    title: string;
    message: string;
    isDanger?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export default function LifePane({
                                     isPublicView,
                                     lifeGoals,
                                     setLifeGoals,
                                     routineGoals,
                                     setRoutineGoals,
                                     setMoneyGoals,
                                     habits,
                                     setHabits,
                                     headerTabs,
                                     onLifeGoalBadgeClick,
                                     setActiveLeftTab,
                                     milestones,
                                 }: LifePaneProps) {
    const [showLifeGoalModal, setShowLifeGoalModal] = useState(false);
    const [editingLifeGoalId, setEditingLifeGoalId] = useState<string | null>(null);
    const [lifeGoalForm, setLifeGoalForm] = useState<{
        name: string;
        color: string;
        desc: string;
        cost: string;
        isPublic?: boolean;
        category?: GoalCategory;
        noteLink?: string
    }>({name: '', color: '', desc: '', cost: '', category: 'life', noteLink: ''});
    const [confirmConfig, setConfirmConfig] = useState<ConfirmConfig | null>(null);
    const [colorError, setColorError] = useState('');
    const [drawerLifeGoalId, setDrawerLifeGoalId] = useState<string | null>(null);
    const [infoGoalId, setInfoGoalId] = useState<string | null>(null);

    useEffect(() => {
        const handleFab = () => openAddLifeGoal();
        window.addEventListener('fab:add-life-goal', handleFab);
        return () => {
            window.removeEventListener('fab:add-life-goal', handleFab);
        };
    }, []);

    const openAddLifeGoal = () => {
        setEditingLifeGoalId(null);
        const randomColor = PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)] || '#FF595E';
        setLifeGoalForm({name: '', isPublic: true, color: randomColor, desc: '', cost: '', category: 'life', noteLink: ''});
        setShowLifeGoalModal(true);
    };

    const openEditLifeGoal = (goal: Goal) => {
        setEditingLifeGoalId(goal.id);
        setColorError('');
        const goalColor = goal.color || PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)] || '#FF595E';
        const goalName = goal.name || '';
        setLifeGoalForm({
            name: goalName,
            color: goalColor,
            desc: goal.desc || '',
            noteLink: typeof goal.noteLink === 'string' ? goal.noteLink : '',
            cost: goal.cost ? String(goal.cost) : '',
            isPublic: !!goal.isPublic,
            category: 'life'
        });
        setShowLifeGoalModal(true);
    };

    const saveLifeGoal = (e: React.SyntheticEvent) => {
        e.preventDefault();
        const originalGoal = editingLifeGoalId ? lifeGoals.find(g => g.id === editingLifeGoalId) : undefined;
        moveOrSaveGoal({
            goalId: editingLifeGoalId,
            sourceCategory: 'life',
            targetCategory: lifeGoalForm.category || 'life',
            isDuplicate: false,
            formData: lifeGoalForm,
            originalGoal,
            setLifeGoals,
            setMoneyGoals,
            setRoutineGoals,
            setActiveLeftTab,
            onSuccess: () => setShowLifeGoalModal(false)
        });
    };

    const handleDuplicateLifeGoal = () => {
        if (!editingLifeGoalId) return;
        const originalGoal = lifeGoals.find(g => g.id === editingLifeGoalId);
        moveOrSaveGoal({
            goalId: editingLifeGoalId,
            sourceCategory: 'life',
            targetCategory: lifeGoalForm.category || 'life',
            isDuplicate: true,
            formData: lifeGoalForm,
            originalGoal,
            setLifeGoals,
            setMoneyGoals,
            setRoutineGoals,
            setActiveLeftTab,
            onSuccess: () => setShowLifeGoalModal(false)
        });
    };

    const toggleLife = (id: string) => {
        const now = new Date().toISOString();
        setLifeGoals(lifeGoals.map(g => {
            if (g.id !== id) return g;
            const isCompleting = !g.completed;
            return {
                ...g, completed: isCompleting, completedAt: isCompleting ? ((g as any).completedAt || now) : undefined
            };
        }));
    };

    const deleteLifeGoal = (id: string, name: string) => {
        setConfirmConfig({
            title: 'Delete Life Goal',
            message: `Are you sure you want to delete the life goal: "${name}"? Routine and habits linked to it will be unlinked.`,
            isDanger: true,
            onConfirm: () => {
                setLifeGoals(lifeGoals.filter(g => g.id !== id));

                if (routineGoals && setRoutineGoals) {
                    setRoutineGoals(routineGoals.map(g => g.lifeGoalId === id ? {...g, lifeGoalId: ''} : g));
                }

                if (habits && setHabits) {
                    setHabits(habits.map(g => {
                        const lIds = Array.isArray(g.lifeGoalIds) ? g.lifeGoalIds : (g.lifeGoalId ? [g.lifeGoalId] : []);
                        const newLIds = lIds.filter((lid: string) => lid !== id);
                        return {...g, lifeGoalIds: newLIds, lifeGoalId: g.lifeGoalId === id ? '' : g.lifeGoalId};
                    }));
                }

                setConfirmConfig(null);
            },
            onCancel: () => setConfirmConfig(null)
        });
    };

    const [searchQuery, setSearchQuery] = useState('');
    const [sortByName, setSortByName] = useState(false);

    const getLinkedCount = (goal: Goal) => {
        let count = 0;
        if (routineGoals) {
            count += routineGoals.filter(g => g.lifeGoalId === goal.id && (!isPublicView || g.isPublic || (g.name || '').includes('[public]'))).length;
        }
        if (habits) {
            count += habits.filter(g => {
                const lIds = Array.isArray(g.lifeGoalIds) ? g.lifeGoalIds : (g.lifeGoalId ? [g.lifeGoalId] : []);
                return lIds.includes(goal.id) && (!isPublicView || g.isPublic || (g.name || '').includes('[public]'));
            }).length;
        }
        return count;
    };

    let displayedGoals = lifeGoals.filter((g: any) => (g.name || '').toLowerCase().includes(searchQuery.toLowerCase()) && (!isPublicView || g.isPublic || (g.name || '').includes('[public]')));
    if (sortByName) {
        displayedGoals.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    }


    return (
        <div style={{display: 'flex', flexDirection: 'column', flex: 1, padding: 0, overflow: 'hidden', minHeight: 0}}>
            <div className="goals-pane-content" style={{
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
                padding: '24px',
                paddingTop: '16px',
                overflow: 'hidden',
                minHeight: 0
            }}>
                {headerTabs}


                <button
                    onClick={openAddLifeGoal}
                    className="secondary desktop-only-btn"
                    style={{
                        width: '100%',
                        flexShrink: 0,
                        marginBottom: '16px',
                        justifyContent: 'center',
                        gap: '8px',
                        padding: '12px',
                        borderStyle: 'dashed'
                    }}
                >
                    <Plus size={16}/> Add Life Goal
                </button>

                <SearchSortBar
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    sortByName={sortByName}
                    setSortByName={setSortByName}
                    isFilterActive={searchQuery.length > 0 || sortByName}
                    onFilterClear={() => {
                        setSearchQuery('');
                        setSortByName(false);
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
                        const activeGoals = displayedGoals.filter(g => !g.completed);
                        const completedGoals = displayedGoals.filter(g => g.completed);

                        const isReorderDisabled = !!searchQuery || !!sortByName;

                        const renderGoalItem = (goal: Goal, idx: number, list: Goal[]) => {
                            const absoluteIndex = lifeGoals.findIndex(g => g.id === goal.id);
                            return (<GoalCard
                                key={goal.id}
                                goal={goal}
                                index={absoluteIndex}
                                linkedCount={getLinkedCount(goal)}
                                canMoveUp={idx > 0}
                                canMoveDown={idx < list.length - 1}
                                onMoveUp={() => setLifeGoals(prev => moveItemRelativeTo(prev, goal, list[idx - 1], 'before'))}
                                onMoveDown={() => setLifeGoals(prev => moveItemRelativeTo(prev, goal, list[idx + 1], 'after'))}
                                isReorderDisabled={isReorderDisabled}
                                onToggle={toggleLife}
                                onEdit={openEditLifeGoal}
                                onCardClick={(g) => setInfoGoalId(g.id)}
                                onBadgeClick={(id) => {
                                    if (getContainerWidth() >= 1180) {
                                        if (onLifeGoalBadgeClick) onLifeGoalBadgeClick(id);
                                    } else {
                                        setDrawerLifeGoalId(id);
                                    }
                                }}
                            />);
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
                                <div style={{flex: 1, height: '1px', background: 'var(--panel-border)'}}></div>
                                <button
                                    onClick={() => {
                                        setConfirmConfig({
                                            title: 'Delete All Completed',
                                            message: 'Clear all finished life goals? You can undo right after.',
                                            isDanger: true,
                                            onConfirm: () => {
                                                const before = lifeGoals;
                                                setLifeGoals(before.filter((g: any) => !g.completed));
                                                setConfirmConfig(null);
                                                toast('Cleared finished life goals.', () => setLifeGoals(before));
                                            },
                                            onCancel: () => setConfirmConfig(null)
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
                                    }}>
                                    Delete all
                                </button>
                            </div>)}
                            {completedGoals.map((g, idx) => renderGoalItem(g, idx, completedGoals))}
                        </>);
                    })()}
                    {lifeGoals.length === 0 && (<div style={{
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
                        <Star size={32} style={{marginBottom: '12px', opacity: 0.5, color: 'var(--accent)'}}/>
                        <div style={{fontSize: '14px', fontWeight: '500', color: 'var(--text-strong)'}}>No life goals yet</div>
                        <div style={{fontSize: '13px', marginTop: '4px'}}>Long-term hopes live here. When you are ready, tap the + button to add your first one.
                        </div>
                    </div>)}
                </div>
            </div>

            <div className="pane-footer">
                <div style={{
                    display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)'
                }}>
                    <Activity size={14} color="var(--accent)"/>
                    {(() => {
                        const visibleLifeGoals = (lifeGoals || []).filter((g: any) => !isPublicView || g.isPublic || (g.name || '').includes('[public]'));
                        return <>Life Goals
                            : {visibleLifeGoals.filter((g: any) => g.completed).length} / {visibleLifeGoals.length}</>;
                    })()}
                </div>
            </div>

            {/* Life Goal Modal */}
            <BaseModal
                isOpen={showLifeGoalModal}
                onClose={() => setShowLifeGoalModal(false)}
                title={<span style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
            <Star size={18} color="var(--accent)"/>
                    {editingLifeGoalId ? 'Edit Life Goal' : 'What you wanna achieve in life?'}
          </span>}
                bodyClassName="modal-body-fixed-footer"
            >
                <GoalForm
                    formData={lifeGoalForm}
                    setFormData={setLifeGoalForm as any}
                    onSubmit={saveLifeGoal}
                    onCancel={() => setShowLifeGoalModal(false)}
                    onDelete={editingLifeGoalId ? () => {
                        deleteLifeGoal(editingLifeGoalId, lifeGoalForm.name);
                        setShowLifeGoalModal(false);
                    } : undefined}
                    onDuplicate={editingLifeGoalId ? handleDuplicateLifeGoal : undefined}
                    isEditing={!!editingLifeGoalId}
                    colorError={colorError}
                    setColorError={setColorError}
                    currentCategory="life"
                />
            </BaseModal>

            {confirmConfig && (<ConfirmModal
                title={confirmConfig.title}
                message={confirmConfig.message}
                isDanger={confirmConfig.isDanger}
                onConfirm={confirmConfig.onConfirm}
                onCancel={confirmConfig.onCancel}
                image={undefined}
            />)}

            {drawerLifeGoalId && (<BaseModal
                isOpen={!!drawerLifeGoalId}
                onClose={() => setDrawerLifeGoalId(null)}
                title={<span style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
              Linked Items
            </span>}
            >
                <div style={{display: 'flex', flexDirection: 'column', gap: '12px'}}>
                    {(() => {
                        const linkedRoutines = (routineGoals || []).filter(g => g.lifeGoalId === drawerLifeGoalId && (!isPublicView || g.isPublic || (g.name || '').includes('[public]')));
                        const linkedHabits = (habits || []).filter(g => {
                            const lIds = Array.isArray(g.lifeGoalIds) ? g.lifeGoalIds : (g.lifeGoalId ? [g.lifeGoalId] : []);
                            return lIds.includes(drawerLifeGoalId) && (!isPublicView || g.isPublic || (g.name || '').includes('[public]'));
                        });
                        if (linkedRoutines.length === 0 && linkedHabits.length === 0) {
                            return <div style={{color: 'var(--text-secondary)'}}>No items linked to this
                                goal.</div>;
                        }
                        return (<>
                            {linkedRoutines.length > 0 && (<div>
                                <div style={{
                                    fontSize: '12px',
                                    color: 'var(--text-secondary)',
                                    marginBottom: '8px',
                                    fontWeight: 'bold'
                                }}>Routine Goals
                                </div>
                                {linkedRoutines.map(rg => (<div key={rg.id} style={{
                                    padding: '8px',
                                    background: 'var(--surface-light)',
                                    borderRadius: '6px',
                                    marginBottom: '4px'
                                }}>{rg.name}</div>))}
                            </div>)}
                            {linkedHabits.length > 0 && (<div>
                                <div style={{
                                    fontSize: '12px',
                                    color: 'var(--text-secondary)',
                                    marginBottom: '8px',
                                    fontWeight: 'bold'
                                }}>Habits
                                </div>
                                {linkedHabits.map(h => (<div key={h.id} style={{
                                    padding: '8px',
                                    background: 'var(--surface-light)',
                                    borderRadius: '6px',
                                    marginBottom: '4px'
                                }}>{h.name}</div>))}
                            </div>)}
                        </>);
                    })()}
                </div>
            </BaseModal>)}

            {(() => {
                const goal = infoGoalId ? lifeGoals.find(g => g.id === infoGoalId) : null;
                const hex = goal?.color || 'var(--accent)';
                const linkedRoutines = infoGoalId
                    ? (routineGoals || []).filter(g => g.lifeGoalId === infoGoalId && (!isPublicView || g.isPublic || (g.name || '').includes('[public]')))
                    : [];
                const linkedHabits = infoGoalId
                    ? (habits || []).filter(h => {
                        const lIds = Array.isArray(h.lifeGoalIds) ? h.lifeGoalIds : (h.lifeGoalId ? [h.lifeGoalId] : []);
                        return lIds.includes(infoGoalId) && (!isPublicView || h.isPublic || (h.name || '').includes('[public]'));
                    })
                    : [];

                return (
                    <GoalInfoModal
                        isOpen={!!infoGoalId}
                        onClose={() => setInfoGoalId(null)}
                        goal={goal}
                        icon={<Star size={18} color={hex} />}
                        costLabel="Estimated Cost"
                        linkedRoutines={linkedRoutines}
                        linkedHabits={linkedHabits}
                        milestones={milestones}
                        onEdit={openEditLifeGoal}
                    />
                );
            })()}

        </div>);
}
