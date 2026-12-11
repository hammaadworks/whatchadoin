import * as React from 'react';
import {useState} from 'react';
import {ListTodo} from 'lucide-react';
import BaseModal from '../BaseModal';
import AreaPicker from '../AreaPicker';
import SearchSortBar from '../SearchSortBar';
import {PublicSwitch} from '../PublicSwitch';
import TemplatePicker from '../TemplatePicker';
import MentionTextarea, {type MentionOption} from '../MentionTextarea';
import {storageManager} from '../../services/storageManager';
import {parseCounterSteps} from '../../utils/counterSteps';
import {counterLinkTag} from '../../utils/counterLinks';
import type {HabitForm} from '../../utils/habitForm';

/** A goal a habit can link to (routine, life or money). */
export interface LinkableGoal { id: string; name?: string; desc?: string; color?: string }
type GoalCategory = 'all' | 'routine' | 'life' | 'money' | 'selected';

interface HabitFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** set when editing; null for a new habit */
    editingHabitId: string | null;
    form: HabitForm;
    setForm: (form: HabitForm) => void;
    onSave: (e: React.FormEvent) => void;
    onDelete: () => void;
    templates: Array<{ id: string; name?: string }>;
    routineGoals: LinkableGoal[];
    lifeGoals: LinkableGoal[];
    moneyGoals?: LinkableGoal[];
    /** the active routine's range: limits "Starts on" */
    routineStart?: string;
    routineEnd?: string;
}

/** Add / edit a habit: name, templates, notes, tags, duration, colour, linked goals, Public, start day, carry-over. */
export default function HabitFormModal({
    isOpen, onClose, editingHabitId, form, setForm, onSave, onDelete,
    templates, routineGoals, lifeGoals, moneyGoals, routineStart, routineEnd
}: HabitFormModalProps) {
    const [goalSearchQuery, setGoalSearchQuery] = useState('');
    const [goalCategoryFilter, setGoalCategoryFilter] = useState<GoalCategory>('all');
    const [sortGoalsByName, setSortGoalsByName] = useState(false);
    // each opening starts with the goal search cleared (reset while rendering, so no stale frame shows)
    const [wasOpen, setWasOpen] = useState(isOpen);
    if (wasOpen !== isOpen) {
        setWasOpen(isOpen);
        if (isOpen) {
            setGoalSearchQuery('');
            setGoalCategoryFilter('all');
            setSortGoalsByName(false);
        }
    }
    // "@" in the description lists counters and their items, inserted as a counter link (@Face-Zikr/SubhanAllah)
    const counterOptions: MentionOption[] = isOpen ? storageManager.getCounters().flatMap(c => [
        {id: c.id, name: c.name, type: 'Counter', text: counterLinkTag(c.name)},
        ...parseCounterSteps(c.steps).map((item, i) => ({id: `${c.id}#${i}`, name: `${c.name}/${item.name}`, type: 'Counter item', text: counterLinkTag(c.name, item.name)})),
    ]) : [];

    return (
        <BaseModal
            isOpen={isOpen}
            onClose={onClose}
            maxWidth="460px"
            bodyClassName="modal-body-fixed-footer"
            title={<div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
                <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                    <div style={{background: 'color-mix(in srgb, var(--accent) 15%, transparent)', padding: '8px', borderRadius: '8px'}}>
                        <ListTodo size={20} color="var(--accent)"/>
                    </div>
                    {editingHabitId ? `Edit Habit` : `New Habit`}
                </div>
                <p style={{margin: 0, fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 'normal'}}>
                    Define your habit and connect it to the bigger picture.
                </p>
            </div>}
        >
            <form onSubmit={onSave} className="modal-form-layout">
                <div className="modal-form-content">

                    <div>
                        <label className="form-label">Habit Name</label>
                        <input name="auto_field_29"
                               type="text" placeholder="e.g. Read 10 pages of Atomic Habits" value={form.name}
                               onChange={(e) => setForm({...form, name: e.target.value})} required
                               style={{width: '100%'}}
                        />
                    </div>
                    <TemplatePicker templates={templates || []} value={form.templateIds || []}
                                    onChange={ids => setForm({...form, templateId: ids.includes('all') ? 'all' : (ids[0] || 'all'), templateIds: ids})}/>
                    <div>
                        <label className="form-label">Details / Notes <span style={{fontWeight: 400, color: 'var(--text-secondary)'}}>(optional)</span></label>
                        <MentionTextarea name="auto_field_30"
                                  placeholder={'Steps, one per line: 1. [ ] Ayat al-Kursi\nLink a note: [[Fard Zikr]] · Add to a counter: +34 @Face-Zikr/SubhanAllah'}
                                  value={form.desc}
                                  onChange={(desc) => setForm({...form, desc})}
                                  options={counterOptions}
                                  style={{width: '100%', minHeight: '80px', resize: 'vertical'}}
                        />
                        <ul className="habit-desc-rules">
                            <li><code>1. [ ] Step</code> a step you tick each day</li>
                            <li><code>[[Note]]</code> links a note (opens in Obsidian)</li>
                            <li><code>+34 @Counter/Item</code> on a step: ticking adds 34 to that counter. Type <code>@</code> to pick one</li>
                            <li><code>@Counter</code> with no number: a shortcut that opens that counter</li>
                        </ul>
                    </div>
                    <div>
                        <label className="form-label">Tags <span style={{fontWeight: 400, color: 'var(--text-secondary)'}}>(optional, comma separated; search with #tag)</span></label>
                        <input type="text" name="habit_tags" placeholder="e.g. asr, deen"
                               value={form.tags || ''}
                               onChange={(e) => setForm({...form, tags: e.target.value})}
                               style={{width: '100%'}}
                        />
                    </div>

                    <div className="form-row form-row-wide">
                        <div className="form-row-fixed">
                            <label className="form-label">Duration</label>
                            <input name="auto_field_31"
                                   type="text" placeholder="1:20" value={String(form.timeValue)}
                                   onChange={(e) => setForm({...form, timeValue: e.target.value})}
                                   style={{width: '100%'}}
                            />
                        </div>

                        <div className="form-row-grow" style={{minWidth: '200px'}}>
                            <label className="form-label form-label--loose">
                                Colour
                            </label>
                            <AreaPicker value={{areaId: form.areaId || '', color: form.color || ''}} autoLabel="Auto: the colour of its linked goal"
                                        onChange={c => setForm({...form, ...c})}/>
                        </div>
                    </div>

                    {(() => {
                        const selectedRoutineCount = (form.routineGoalIds || []).length;
                        const selectedMoneyCount = (form.moneyGoalIds || []).length;
                        const selectedLifeCount = (form.lifeGoalIds || []).length;
                        const totalSelected = selectedRoutineCount + selectedMoneyCount + selectedLifeCount;

                        const normalizedQuery = goalSearchQuery.trim().toLowerCase();
                        const filterGoal = (g: LinkableGoal, selectedIds: string[]) => {
                            const isSelected = selectedIds.includes(g.id);
                            if (goalCategoryFilter === 'selected' && !isSelected) return false;
                            if (!normalizedQuery) return true;
                            const nameMatch = (g.name || '').toLowerCase().includes(normalizedQuery);
                            const descMatch = (g.desc || '').toLowerCase().includes(normalizedQuery);
                            return nameMatch || descMatch;
                        };

                        const visibleRoutine = (goalCategoryFilter === 'all' || goalCategoryFilter === 'routine' || goalCategoryFilter === 'selected')
                            ? (routineGoals || []).filter(g => filterGoal(g, form.routineGoalIds || []))
                            : [];
                        const visibleMoney = (goalCategoryFilter === 'all' || goalCategoryFilter === 'money' || goalCategoryFilter === 'selected')
                            ? (moneyGoals || []).filter(g => filterGoal(g, form.moneyGoalIds || []))
                            : [];
                        const visibleLife = (goalCategoryFilter === 'all' || goalCategoryFilter === 'life' || goalCategoryFilter === 'selected')
                            ? (lifeGoals || []).filter(g => filterGoal(g, form.lifeGoalIds || []))
                            : [];
                        if (sortGoalsByName) {
                            visibleRoutine.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                            visibleMoney.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                            visibleLife.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                        }

                        const totalVisible = visibleRoutine.length + visibleMoney.length + visibleLife.length;
                        const totalAvailable = (routineGoals || []).length + (moneyGoals || []).length + (lifeGoals || []).length;

                        return (
                            <div>
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    marginBottom: '8px'
                                }}>
                                    <label style={{
                                        fontSize: '12px',
                                        color: 'var(--text-secondary)',
                                        margin: 0
                                    }}>
                                        Link to Goals {totalSelected > 0 && <span style={{ color: 'var(--accent)', fontWeight: 600 }}>({totalSelected} selected)</span>}
                                    </label>
                                    {totalSelected > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setForm({ ...form, routineGoalIds: [], moneyGoalIds: [], lifeGoalIds: [] })}
                                            style={{
                                                background: 'transparent',
                                                border: 'none',
                                                color: 'var(--text-secondary)',
                                                fontSize: '11px',
                                                cursor: 'pointer',
                                                padding: '2px 6px',
                                                textDecoration: 'underline'
                                            }}
                                        >
                                            Clear selected
                                        </button>
                                    )}
                                </div>

                                <SearchSortBar
                                    searchQuery={goalSearchQuery}
                                    setSearchQuery={setGoalSearchQuery}
                                    placeholder="Search goals..."
                                    sortByName={sortGoalsByName}
                                    setSortByName={setSortGoalsByName}
                                    isFilterActive={goalCategoryFilter !== 'all' || !!goalSearchQuery}
                                    onFilterClear={() => {
                                        setGoalSearchQuery('');
                                        setGoalCategoryFilter('all');
                                    }}
                                />

                                {/* Category Filter Chips */}
                                {totalAvailable > 0 && (
                                    <div style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        flexWrap: 'wrap',
                                        marginBottom: '10px'
                                    }}>
                                        <button
                                            type="button"
                                            onClick={() => setGoalCategoryFilter('all')}
                                            style={{
                                                fontSize: '11px',
                                                padding: '3px 8px',
                                                borderRadius: '12px',
                                                background: goalCategoryFilter === 'all' ? 'var(--accent)' : 'var(--panel-bg)',
                                                color: goalCategoryFilter === 'all' ? 'var(--on-accent)' : 'var(--text-secondary)',
                                                border: `1px solid ${goalCategoryFilter === 'all' ? 'var(--accent)' : 'var(--panel-border)'}`,
                                                cursor: 'pointer',
                                                fontWeight: goalCategoryFilter === 'all' ? 600 : 400
                                            }}
                                        >
                                            All ({totalAvailable})
                                        </button>
                                        {(lifeGoals || []).length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setGoalCategoryFilter(goalCategoryFilter === 'life' ? 'all' : 'life')}
                                                style={{
                                                    fontSize: '11px',
                                                    padding: '3px 8px',
                                                    borderRadius: '12px',
                                                    background: goalCategoryFilter === 'life' ? 'color-mix(in srgb, var(--accent) 25%, transparent)' : 'var(--panel-bg)',
                                                    color: goalCategoryFilter === 'life' ? 'var(--accent)' : 'var(--text-secondary)',
                                                    border: `1px solid ${goalCategoryFilter === 'life' ? 'var(--accent)' : 'var(--panel-border)'}`,
                                                    cursor: 'pointer',
                                                    fontWeight: goalCategoryFilter === 'life' ? 600 : 400
                                                }}
                                            >
                                                ⭐ Life ({(lifeGoals || []).length})
                                            </button>
                                        )}
                                        {(routineGoals || []).length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setGoalCategoryFilter(goalCategoryFilter === 'routine' ? 'all' : 'routine')}
                                                style={{
                                                    fontSize: '11px',
                                                    padding: '3px 8px',
                                                    borderRadius: '12px',
                                                    background: goalCategoryFilter === 'routine' ? 'rgba(59, 130, 246, 0.25)' : 'var(--panel-bg)',
                                                    color: goalCategoryFilter === 'routine' ? '#60a5fa' : 'var(--text-secondary)',
                                                    border: `1px solid ${goalCategoryFilter === 'routine' ? '#3b82f6' : 'var(--panel-border)'}`,
                                                    cursor: 'pointer',
                                                    fontWeight: goalCategoryFilter === 'routine' ? 600 : 400
                                                }}
                                            >
                                                🎯 Routine ({(routineGoals || []).length})
                                            </button>
                                        )}
                                        {(moneyGoals || []).length > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setGoalCategoryFilter(goalCategoryFilter === 'money' ? 'all' : 'money')}
                                                style={{
                                                    fontSize: '11px',
                                                    padding: '3px 8px',
                                                    borderRadius: '12px',
                                                    background: goalCategoryFilter === 'money' ? 'rgba(138, 201, 38, 0.25)' : 'var(--panel-bg)',
                                                    color: goalCategoryFilter === 'money' ? '#8AC926' : 'var(--text-secondary)',
                                                    border: `1px solid ${goalCategoryFilter === 'money' ? '#8AC926' : 'var(--panel-border)'}`,
                                                    cursor: 'pointer',
                                                    fontWeight: goalCategoryFilter === 'money' ? 600 : 400
                                                }}
                                            >
                                                💰 Money ({(moneyGoals || []).length})
                                            </button>
                                        )}
                                        {totalSelected > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setGoalCategoryFilter(goalCategoryFilter === 'selected' ? 'all' : 'selected')}
                                                style={{
                                                    fontSize: '11px',
                                                    padding: '3px 8px',
                                                    borderRadius: '12px',
                                                    background: goalCategoryFilter === 'selected' ? 'rgba(34, 197, 94, 0.25)' : 'var(--panel-bg)',
                                                    color: goalCategoryFilter === 'selected' ? 'var(--success, #22c55e)' : 'var(--text-secondary)',
                                                    border: `1px solid ${goalCategoryFilter === 'selected' ? 'var(--success, #22c55e)' : 'var(--panel-border)'}`,
                                                    cursor: 'pointer',
                                                    fontWeight: goalCategoryFilter === 'selected' ? 600 : 400
                                                }}
                                            >
                                                ✓ Selected ({totalSelected})
                                            </button>
                                        )}
                                    </div>
                                )}

                                {/* Goal Pills Container */}
                                <div style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    gap: '8px',
                                    maxHeight: '180px',
                                    overflowY: 'auto',
                                    padding: '6px',
                                    border: '1px solid var(--panel-border)',
                                    borderRadius: '8px',
                                    background: 'color-mix(in srgb, var(--ink) 6%, transparent)'
                                }}>
                                    {/* Routine Goals */}
                                    {visibleRoutine.map(sg => {
                                        const isSelected = (form.routineGoalIds || []).includes(sg.id);
                                        const hex = sg.color || '#3b82f6';
                                        return (
                                            <div
                                                key={sg.id}
                                                onClick={() => {
                                                    const current = form.routineGoalIds || [];
                                                    const next = isSelected ? current.filter((id: string) => id !== sg.id) : [...current, sg.id];
                                                    setForm({ ...form, routineGoalIds: next });
                                                }}
                                                style={{
                                                    padding: '6px 12px',
                                                    borderRadius: '6px',
                                                    fontSize: '13px',
                                                    cursor: 'pointer',
                                                    fontWeight: isSelected ? '500' : 'normal',
                                                    background: isSelected ? `${hex}20` : 'var(--panel-bg)',
                                                    border: `1px ${isSelected ? 'solid' : 'dashed'} ${isSelected ? hex : 'var(--panel-border)'}`,
                                                    color: isSelected ? hex : 'var(--text-secondary)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    transition: 'all 0.2s ease'
                                                }}
                                            >
                                                <span>🎯</span>
                                                <span>{sg.name}</span>
                                            </div>
                                        );
                                    })}

                                    {/* Money Goals */}
                                    {visibleMoney.map(mg => {
                                        const isSelected = (form.moneyGoalIds || []).includes(mg.id);
                                        const hex = mg.color || '#8AC926';
                                        return (
                                            <div
                                                key={mg.id}
                                                onClick={() => {
                                                    const current = form.moneyGoalIds || [];
                                                    const next = isSelected ? current.filter((id: string) => id !== mg.id) : [...current, mg.id];
                                                    setForm({ ...form, moneyGoalIds: next });
                                                }}
                                                style={{
                                                    padding: '6px 12px',
                                                    borderRadius: '6px',
                                                    fontSize: '13px',
                                                    cursor: 'pointer',
                                                    fontWeight: isSelected ? '500' : 'normal',
                                                    background: isSelected ? `${hex}20` : 'var(--panel-bg)',
                                                    border: `1px ${isSelected ? 'solid' : 'dashed'} ${isSelected ? hex : 'var(--panel-border)'}`,
                                                    color: isSelected ? hex : 'var(--text-secondary)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    transition: 'all 0.2s ease'
                                                }}
                                            >
                                                <span>💰</span>
                                                <span>{mg.name}</span>
                                            </div>
                                        );
                                    })}

                                    {/* Life Goals */}
                                    {visibleLife.map(lg => {
                                        const isSelected = (form.lifeGoalIds || []).includes(lg.id);
                                        const hex = lg.color || 'var(--accent)';
                                        return (
                                            <div
                                                key={lg.id}
                                                onClick={() => {
                                                    const current = form.lifeGoalIds || [];
                                                    const next = isSelected ? current.filter((id: string) => id !== lg.id) : [...current, lg.id];
                                                    setForm({ ...form, lifeGoalIds: next });
                                                }}
                                                style={{
                                                    padding: '6px 12px',
                                                    borderRadius: '6px',
                                                    fontSize: '13px',
                                                    cursor: 'pointer',
                                                    fontWeight: isSelected ? '500' : 'normal',
                                                    background: isSelected ? `${hex}20` : 'var(--panel-bg)',
                                                    border: `1px ${isSelected ? 'solid' : 'dashed'} ${isSelected ? hex : 'var(--panel-border)'}`,
                                                    color: isSelected ? hex : 'var(--text-secondary)',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    transition: 'all 0.2s ease'
                                                }}
                                            >
                                                <span>⭐</span>
                                                <span>{lg.name}</span>
                                            </div>
                                        );
                                    })}

                                    {totalVisible === 0 && (
                                        <div style={{
                                            padding: '12px',
                                            textAlign: 'center',
                                            color: 'var(--text-secondary)',
                                            fontSize: '12px',
                                            width: '100%'
                                        }}>
                                            {goalSearchQuery.trim() || goalCategoryFilter !== 'all' ? (
                                                <div>
                                                    No goals match your filter.{' '}
                                                    <span
                                                        onClick={() => { setGoalSearchQuery(''); setGoalCategoryFilter('all'); }}
                                                        style={{ color: 'var(--accent)', cursor: 'pointer', textDecoration: 'underline' }}
                                                    >
                                                        Clear filter
                                                    </span>
                                                </div>
                                            ) : (
                                                'No goals available'
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })()}

                    <PublicSwitch checked={!!form.isPublic} onChange={isPublic => setForm({...form, isPublic})} what="habit"/>

                    <label className="habit-start-field">
                        <span className="habit-carry-title">Starts on</span>
                        <input type="date" value={form.startDate || ''}
                               min={routineStart || undefined} max={routineEnd || undefined}
                               onChange={(e) => setForm({...form, startDate: e.target.value})}/>
                        <span className="habit-carry-hint">The first day it counts. Days before it are never shown as missed. Empty = from the routine's start.</span>
                    </label>
                    <label className="habit-carry-toggle">
                        <input type="checkbox" className="checkbox-square" checked={!!form.trackTime}
                               onChange={(e) => setForm({...form, trackTime: e.target.checked})}/>
                        <span>
                            <span className="habit-carry-title">Track time</span>
                            <span className="habit-carry-hint">After a tick, ask how long it took; sessions add up and you see planned vs actual. Leave off for habits where only doing it matters.</span>
                        </span>
                    </label>
                    {form.trackTime && (
                        <label className="habit-carry-toggle">
                            <input type="checkbox" className="checkbox-square" checked={!!form.autoDone}
                                   onChange={(e) => setForm({...form, autoDone: e.target.checked})}/>
                            <span>
                                <span className="habit-carry-title">Tick it for me when the time is done</span>
                                <span className="habit-carry-hint">For habits where the time is the goal. Reading is 30 min: read 15 in the morning and 15 at night, and it ticks itself at 30. Leave off when finishing is the goal: a 5 km run is done at 5 km, however long it takes.</span>
                            </span>
                        </label>
                    )}
                    <label className="habit-carry-toggle">
                        <input
                            type="checkbox"
                            className="checkbox-square"
                            checked={form.carryOver !== false}
                            onChange={(e) => setForm({...form, carryOver: e.target.checked})}
                        />
                        <span>
                            <span className="habit-carry-title">Carry over if missed</span>
                            <span className="habit-carry-hint">A missed day waits in the Daily Gist until you mark it done late. Turn off for time-bound habits that cannot be made up.</span>
                        </span>
                    </label>
                </div>

                <div className="modal-form-actions" style={{flexWrap: 'wrap'}}>
                    {editingHabitId && (<button type="button"
                                                onClick={onDelete}
                                                style={{
                                                    flex: '1 1 calc(30% - 4px)',
                                                    background: 'var(--danger)',
                                                    color: 'var(--on-danger)',
                                                    border: 'none',
                                                    padding: '10px 0',
                                                    borderRadius: '6px',
                                                    fontWeight: '500',
                                                    cursor: 'pointer'
                                                }}>Delete</button>)}
                    <button type="button" onClick={onClose} className="secondary"
                            style={{
                                flex: editingHabitId ? '1 1 calc(30% - 4px)' : '1 1 80px',
                                padding: '10px 0',
                                borderRadius: '6px',
                                fontWeight: '500'
                            }}>Cancel
                    </button>
                    <button type="submit" className="primary" style={{
                        flex: editingHabitId ? '2 1 calc(40% - 4px)' : '2 1 120px',
                        padding: '10px 0',
                        borderRadius: '6px',
                        fontWeight: 'bold'
                    }}>{editingHabitId ? 'Update' : 'Save'}</button>
                </div>
            </form>
        </BaseModal>
    );
}
