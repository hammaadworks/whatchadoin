import {takeWalletViewRequest} from '../utils/walletView';
import {confirmThen} from './askConfirm';
import {isPublicItem, visibleIn} from '../utils/publicItems';
import {toast} from '../utils/toast';
import * as React from 'react';
import {useEffect, useState} from 'react';
import {ArrowRight, Plus, TrendingUp, Wallet} from 'lucide-react';
import SearchSortBar from './SearchSortBar';
import BaseModal from './BaseModal';
import GoalCard from './GoalCard';
import GoalForm from './GoalForm';
import {moveItemRelativeTo} from '../hooks/useDragReorder';
import type {GoalCategory} from '../utils/goalTransfer';
import {useGoalPaneForm} from '../hooks/useGoalPaneForm';
import GoalInfoModal from './GoalInfoModal';


export interface MoneyGoal {
    id: string;
    name: string;
    cost: number;
    color?: string;
    areaId?: string;
    completed?: boolean;
    createdAt?: string;
    completedAt?: string;
    desc?: string;
    noteLink?: string;
    type?: string;
    isPublic?: boolean;
}

interface MoneyPaneProps {
    isPublicView?: boolean;
    moneyGoals: MoneyGoal[];
    setMoneyGoals: React.Dispatch<React.SetStateAction<MoneyGoal[]>>;
    habits?: any[];
    headerTabs?: React.ReactNode;
    allWalletGoals?: any[];
    lifeGoals?: any[];
    routineGoals?: any[];
    setLifeGoals?: React.Dispatch<React.SetStateAction<any[]>>;
    setRoutineGoals?: React.Dispatch<React.SetStateAction<any[]>>;
    setActiveLeftTab?: (tab: GoalCategory) => void;
    onNavigateToCoins?: () => void;
    milestones?: Record<string, string>;
}

export default function MoneyPane({
                                      isPublicView,
                                      moneyGoals,
                                      setMoneyGoals,
                                      habits,
                                      headerTabs,
                                      allWalletGoals,
                                      setLifeGoals,
                                      setRoutineGoals,
                                      setActiveLeftTab,
                                      onNavigateToCoins,
                                      milestones
                                  }: MoneyPaneProps) {
    const [isWalletView, setIsWalletView] = useState(takeWalletViewRequest);
    const moneyGoalForm = useGoalPaneForm<MoneyGoal>({
        isPublicView,
        category: 'money',
        fabEvent: 'fab:add-money',
        // the wallet view lists goals of every category
        findGoal: id => (isWalletView && allWalletGoals ? allWalletGoals : moneyGoals).find((g: any) => g.id === id) || moneyGoals.find(g => g.id === id),
        transfer: {setLifeGoals, setMoneyGoals, setRoutineGoals, setActiveLeftTab},
        categoryOf: goal => (goal.type as GoalCategory) || 'money',
        keepZeroCost: true
    });
    const {openAdd: openAddMoneyGoal, openEdit: openEditMoneyGoal, editingId: editingMoneyGoalId, editingCategory: editingGoalType} = moneyGoalForm;
    const [drawerMoneyGoalId, setDrawerMoneyGoalId] = useState<string | null>(null);
    const [infoGoalId, setInfoGoalId] = useState<string | null>(null);

    useEffect(() => {
        const handleOpenWalletView = () => { takeWalletViewRequest(); setIsWalletView(true); };
        window.addEventListener('open-wallet-view', handleOpenWalletView);
        return () => {
            window.removeEventListener('open-wallet-view', handleOpenWalletView);
        }
    }, []);

    const toggleGoal = (id: string, type?: string) => {
        const now = new Date().toISOString();
        const toggleItem = (g: any) => {
            const isCompleting = !g.completed;
            return {
                ...g, completed: isCompleting, completedAt: isCompleting ? (g.completedAt || now) : undefined
            };
        };

        if (type === 'life' && setLifeGoals) {
            setLifeGoals(prev => prev.map(g => g.id === id ? toggleItem(g) : g));
        } else if (type === 'routine' && setRoutineGoals) {
            setRoutineGoals(prev => prev.map(g => g.id === id ? toggleItem(g) : g));
        } else {
            setMoneyGoals(prev => prev.map(g => g.id === id ? toggleItem(g) : g));
        }
    };

    const deleteMoneyGoal = (id: string, name: string, type?: string) => {
        confirmThen({
            title: 'Delete Goal',
            message: `Are you sure you want to delete the goal: "${name}"?`,
            isDanger: true,
            onConfirm: () => {
                if (type === 'life' && setLifeGoals) {
                    setLifeGoals(prev => prev.filter(g => g.id !== id));
                } else if (type === 'routine' && setRoutineGoals) {
                    setRoutineGoals(prev => prev.filter(g => g.id !== id));
                } else {
                    setMoneyGoals(moneyGoals.filter(g => g.id !== id));
                }
            },
        });
    };

    const [searchQuery, setSearchQuery] = useState('');
    const [sortByName, setSortByName] = useState(false);

    let baseGoals = isWalletView && allWalletGoals ? allWalletGoals : moneyGoals;
    let displayedGoals = baseGoals.filter(g => (g.name || '').toLowerCase().includes(searchQuery.toLowerCase()) && (!isPublicView || isPublicItem(g)));

    if (sortByName) {
        displayedGoals.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (isWalletView) {
        // allWalletGoals is already sorted by cost in App.tsx, but filter might have messed up the order or we just rely on base order
        displayedGoals.sort((a, b) => (b.cost || 0) - (a.cost || 0));
    }


    return (
        <div style={{display: 'flex', flexDirection: 'column', flex: 1, padding: 0, overflow: 'hidden', minHeight: 0}}>
            <div className="goals-pane-content">
                {headerTabs}

                <button
                    onClick={openAddMoneyGoal}
                    className="secondary desktop-only-btn"
                    style={{
                        marginBottom: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        padding: '8px',
                        background: 'var(--panel-bg)',
                        border: '1px dashed var(--panel-border)',
                        color: 'var(--text-secondary)'
                    }}
                >
                    <Plus size={16}/> Add Money Goal
                </button>

                <SearchSortBar
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    sortByName={sortByName}
                    setSortByName={setSortByName}
                    placeholder="Search money goals..."
                    isFilterActive={searchQuery.length > 0 || sortByName}
                    onFilterClear={() => {
                        setSearchQuery('');
                        setSortByName(false);
                    }}
                >
                    <button
                        className={`secondary ${isWalletView ? 'sort-active-glow' : ''}`}
                        onClick={() => setIsWalletView(!isWalletView)}
                        style={{
                            padding: '8px 12px',
                            background: isWalletView ? 'var(--accent)' : '',
                            boxShadow: isWalletView ? '0 0 12px var(--accent)' : 'none',
                            color: isWalletView ? 'var(--on-accent)' : 'currentColor',
                            borderColor: isWalletView ? 'var(--accent)' : ''
                        }}
                        title="Toggle Wallet Goal View"
                    >
                        <Wallet size={16}/>
                    </button>
                </SearchSortBar>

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
                        const activeGoals = displayedGoals.filter((g: MoneyGoal) => !g.completed);
                        const completedGoals = displayedGoals.filter((g: MoneyGoal) => g.completed);

                        const getLinkedCount = (goal: MoneyGoal) => {
                            let count = 0;
                            if (habits) {
                                count += habits.filter((h: any) => {
                                    const mIds = Array.isArray(h.moneyGoalIds) ? h.moneyGoalIds : (h.moneyGoalId ? [h.moneyGoalId] : []);
                                    const rIds = Array.isArray(h.routineGoalIds) ? h.routineGoalIds : (h.routineGoalId ? [h.routineGoalId] : []);
                                    const lIds = Array.isArray(h.lifeGoalIds) ? h.lifeGoalIds : (h.lifeGoalId ? [h.lifeGoalId] : []);
                                    const isLinked = mIds.includes(goal.id) || (goal.type === 'routine' && rIds.includes(goal.id)) || (goal.type === 'life' && lIds.includes(goal.id));
                                    return isLinked && (!isPublicView || isPublicItem(h));
                                }).length;
                            }
                            return count;
                        };

                        const isReorderDisabled = !!searchQuery || !!sortByName || isWalletView;

                        const renderGoalItem = (goal: MoneyGoal, idx: number, list: MoneyGoal[]) => {
                            const absoluteIndex = moneyGoals.findIndex((g: MoneyGoal) => g.id === goal.id);
                            return (<GoalCard
                                key={goal.id}
                                goal={goal}
                                index={absoluteIndex}
                                linkedCount={getLinkedCount(goal)}
                                canMoveUp={idx > 0}
                                canMoveDown={idx < list.length - 1}
                                onMoveUp={() => setMoneyGoals(prev => moveItemRelativeTo(prev, goal, list[idx - 1], 'before'))}
                                onMoveDown={() => setMoneyGoals(prev => moveItemRelativeTo(prev, goal, list[idx + 1], 'after'))}
                                isReorderDisabled={isReorderDisabled}
                                onToggle={() => toggleGoal(goal.id, goal.type)}
                                onEdit={() => openEditMoneyGoal(goal)}
                                onCardClick={(g) => setInfoGoalId(g.id)}
                                onBadgeClick={(id) => setDrawerMoneyGoalId(drawerMoneyGoalId === id ? null : id)}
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
                                        confirmThen({
                                            title: 'Delete All Completed',
                                            message: 'Clear all finished money goals? You can undo right after.',
                                            isDanger: true,
                                            onConfirm: () => {
                                                const before = moneyGoals;
                                                setMoneyGoals(before.filter((g: any) => !g.completed));
                                                toast('Cleared finished money goals.', () => setMoneyGoals(before));
                                            },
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
                    {baseGoals.length === 0 && (<div style={{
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
                        <Wallet size={32} style={{marginBottom: '12px', opacity: 0.5, color: 'var(--accent)'}}/>
                        <div style={{
                            fontSize: '14px', fontWeight: '500', color: 'var(--text-strong)'
                        }}>{isWalletView ? 'No goals with cost yet' : 'No money goals yet'}</div>
                        <div style={{
                            fontSize: '13px', marginTop: '4px'
                        }}>{isWalletView ? 'Add a cost to a goal and it will show up here.' : 'Tap the + button to add something you want to save for.'}</div>
                    </div>)}
                </div>
            </div>

            <div className="pane-footer">
                <div style={{
                    display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)'
                }}>
                    {isWalletView ? (() => {
                        const visibleBaseGoals = baseGoals.filter(visibleIn(isPublicView));
                        return (<>
                            <Wallet size={14} color="var(--accent)"/>
                            Wallet Goals
                            : {visibleBaseGoals.filter(g => g.completed).length} / {visibleBaseGoals.length}
                        </>);
                    })() : (() => {
                        const visibleMoneyGoals = moneyGoals.filter(visibleIn(isPublicView));
                        return (<>
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24"
                                 fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round"
                                 strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10"></circle>
                                <polyline points="12 6 12 12 16 14"></polyline>
                            </svg>
                            Money Goals
                            : {visibleMoneyGoals.filter(g => g.completed).length} / {visibleMoneyGoals.length}
                        </>);
                    })()}
                </div>
                {onNavigateToCoins && (<button
                        onClick={onNavigateToCoins}
                        style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--accent)',
                            fontSize: '12px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 0',
                            fontWeight: 500,
                            whiteSpace: 'nowrap'
                        }}
                        title="Go to Coins Ledger"
                    >
                        <TrendingUp size={13}/>
                        <span>Coins Ledger</span>
                        <ArrowRight size={13}/>
                    </button>)}
            </div>


            {moneyGoalForm.showModal && (<BaseModal title={editingMoneyGoalId ? "Edit Goal" : "New Money Goal"}
                                               onClose={moneyGoalForm.closeModal}
                                               bodyClassName="modal-body-fixed-footer">
                <GoalForm
                    formData={moneyGoalForm.form}
                    setFormData={moneyGoalForm.setFormData}
                    onSubmit={moneyGoalForm.save}
                    onCancel={moneyGoalForm.closeModal}
                    onDelete={editingMoneyGoalId ? () => {
                        deleteMoneyGoal(editingMoneyGoalId, moneyGoalForm.form.name, editingGoalType);
                        moneyGoalForm.closeModal();
                    } : undefined}
                    onDuplicate={editingMoneyGoalId ? moneyGoalForm.duplicate : undefined}
                    isEditing={!!editingMoneyGoalId}
                    colorError={moneyGoalForm.colorError}
                    setColorError={moneyGoalForm.setColorError}
                    requireCost={true}
                    currentCategory={editingGoalType || 'money'}
                />
            </BaseModal>)}

            {drawerMoneyGoalId && (() => {
                const goal = baseGoals.find(g => g.id === drawerMoneyGoalId);
                if (!goal) return null;
                const linkedHabits = (habits || []).filter((h: any) => {
                    const mIds = Array.isArray(h.moneyGoalIds) ? h.moneyGoalIds : (h.moneyGoalId ? [h.moneyGoalId] : []);
                    const rIds = Array.isArray(h.routineGoalIds) ? h.routineGoalIds : (h.routineGoalId ? [h.routineGoalId] : []);
                    const lIds = Array.isArray(h.lifeGoalIds) ? h.lifeGoalIds : (h.lifeGoalId ? [h.lifeGoalId] : []);
                    const isLinked = mIds.includes(drawerMoneyGoalId) || (goal.type === 'routine' && rIds.includes(drawerMoneyGoalId)) || (goal.type === 'life' && lIds.includes(drawerMoneyGoalId));
                    return isLinked && (!isPublicView || isPublicItem(h));
                });
                return (<BaseModal isOpen={true} onClose={() => setDrawerMoneyGoalId(null)} title="Linked Items">
                    <div style={{display: 'flex', flexDirection: 'column', gap: '12px'}}>
                        {linkedHabits.length === 0 ? (
                            <div style={{color: 'var(--text-secondary)'}}>No items linked to this goal.</div>) : (<div>
                                <div style={{
                                    fontSize: '12px',
                                    color: 'var(--text-secondary)',
                                    marginBottom: '8px',
                                    fontWeight: 'bold'
                                }}>
                                    Habits
                                </div>
                                {linkedHabits.map((h: any) => (<div key={h.id} style={{
                                        padding: '8px',
                                        background: 'var(--surface-light)',
                                        borderRadius: '6px',
                                        marginBottom: '4px'
                                    }}>
                                        {h.name}
                                    </div>))}
                            </div>)}
                    </div>
                </BaseModal>);
            })()}

            {(() => {
                const goal = infoGoalId ? baseGoals.find(g => g.id === infoGoalId) : null;
                const hex = goal?.color || '#8AC926';
                const linkedHabits = infoGoalId
                    ? (habits || []).filter((h: any) => {
                        const mIds = Array.isArray(h.moneyGoalIds) ? h.moneyGoalIds : (h.moneyGoalId ? [h.moneyGoalId] : []);
                        const rIds = Array.isArray(h.routineGoalIds) ? h.routineGoalIds : (h.routineGoalId ? [h.routineGoalId] : []);
                        const lIds = Array.isArray(h.lifeGoalIds) ? h.lifeGoalIds : (h.lifeGoalId ? [h.lifeGoalId] : []);
                        const isLinked = mIds.includes(infoGoalId) || (goal?.type === 'routine' && rIds.includes(infoGoalId)) || (goal?.type === 'life' && lIds.includes(infoGoalId));
                        return isLinked && (!isPublicView || isPublicItem(h));
                    })
                    : [];

                return (
                    <GoalInfoModal
                        isOpen={!!infoGoalId}
                        onClose={() => setInfoGoalId(null)}
                        goal={goal}
                        icon={<Wallet size={18} color={hex} />}
                        costLabel="Target Cost"
                        linkedHabits={linkedHabits}
                        milestones={milestones}
                        onEdit={openEditMoneyGoal}
                    />
                );
            })()}
        </div>);
}
