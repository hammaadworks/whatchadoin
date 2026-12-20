import * as React from 'react';
import {useMemo, useRef, useState} from 'react';
import {Calendar, Plus} from 'lucide-react';
import getCaretCoordinates from 'textarea-caret';
import BaseModal from '../BaseModal';
import Dropdown from '../Dropdown';
import MentionTextarea, {type MentionOption} from '../MentionTextarea';
import {PublicSwitch} from '../PublicSwitch';
import type {MilestoneEditor} from '../../hooks/useMilestoneEditor';
import {byWeekOrder} from '../../utils/localDate';

/** Anything that can be @-mentioned or picked as a tag: a goal, habit or task with its kind ("Habit", "Life Goal", ...). */
export type MentionGoal = Record<string, unknown> & { name: string; type: string; color?: string };

interface MilestoneFormModalProps {
    editor: MilestoneEditor;
    /** every goal, habit and task this view may show */
    allGoals: MentionGoal[];
    /** the active routine's last day: the default "repeat until" */
    routineEnd?: string;
}

/** Add / edit a milestone: date, tag, repeat rule, name and description (both take @mentions). */
export default function MilestoneFormModal({editor, allGoals, routineEnd}: MilestoneFormModalProps) {
    const {isOpen, editing, form, setForm, matchingOccurrences, repeatingDates, close, save, deleteOne, deleteAllMatching} = editor;

    // The name is a one-line <input>, which MentionTextarea (a <textarea>) cannot stand in for, so it keeps its own @ menu.
    const nameRef = useRef<HTMLInputElement>(null);
    const [showMentionMenu, setShowMentionMenu] = useState(false);
    const [mentionQuery, setMentionQuery] = useState('');
    const [mentionCoords, setMentionCoords] = useState({top: 0, left: 0});
    const [mentionIndex, setMentionIndex] = useState(0);
    const filteredGoals = allGoals.filter(g => (g.name || '').toLowerCase().includes(mentionQuery));
    const mentionOptions = useMemo<MentionOption[]>(
        () => allGoals.filter(g => g.name).map((g, i) => ({id: String(g['id'] ?? i), name: g.name, type: g.type})),
        [allGoals]);

    const handleNameInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        setForm(prev => ({...prev, name: val}));

        const cursor = e.target.selectionStart ?? val.length;
        const lastWord = val.slice(0, cursor).split(/\s/).pop() || '';

        if (lastWord.startsWith('@')) {
            setMentionQuery(lastWord.slice(1).toLowerCase());
            setShowMentionMenu(true);
            setMentionIndex(0);

            const coords = getCaretCoordinates(e.target, cursor);
            const rect = e.target.getBoundingClientRect();
            const containerRect = e.target.parentElement!.getBoundingClientRect();

            setMentionCoords({
                top: coords.top + 24 + (rect.top - containerRect.top), left: coords.left
            });
        } else {
            setShowMentionMenu(false);
        }
    };

    const insertNameMention = (goal: MentionGoal) => {
        const el = nameRef.current;
        if (!el) return;

        const val = form.name;
        const cursor = el.selectionStart || 0;
        const words = val.slice(0, cursor).split(/\s/);
        words.pop();

        const goalText = (goal.name || '').replace(/\s+/g, '-');
        const newBefore = words.join(' ') + (words.length > 0 ? ' ' : '') + '@' + goalText + ' ';

        setForm(prev => ({...prev, name: newBefore + val.slice(cursor)}));
        setShowMentionMenu(false);

        setTimeout(() => {
            el.focus();
            el.setSelectionRange(newBefore.length, newBefore.length);
        }, 0);
    };

    const handleNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!showMentionMenu) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setMentionIndex(i => Math.min(i + 1, filteredGoals.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setMentionIndex(i => Math.max(i - 1, 0));
        } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            if (filteredGoals[mentionIndex]) {
                insertNameMention(filteredGoals[mentionIndex]);
            }
        } else if (e.key === 'Escape') {
            setShowMentionMenu(false);
        }
    };

    const tagOptions = useMemo(() => {
        const list: Array<{ value: string; label: React.ReactNode; textSearch: string }> = [
            { value: '', label: 'No Tag', textSearch: 'No Tag none clear' }
        ];

        allGoals.forEach(g => {
            if (!g.name) return;
            const typeBadgeColor = 
                g.type === 'Routine Goal' ? 'var(--accent)' :
                g.type === 'Habit' ? '#60a5fa' :
                g.type === 'Life Goal' ? '#c084fc' :
                g.type === 'Money Goal' ? '#34d399' : '#94a3b8';
                
            const typeBadgeBg = 
                g.type === 'Routine Goal' ? 'color-mix(in srgb, var(--accent) 15%, transparent)' :
                g.type === 'Habit' ? 'rgba(59, 130, 246, 0.15)' :
                g.type === 'Life Goal' ? 'rgba(168, 85, 247, 0.15)' :
                g.type === 'Money Goal' ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'rgba(100, 116, 139, 0.15)';

            list.push({
                value: g.name,
                textSearch: `[${g.type}] ${g.name}`,
                label: (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, width: '100%' }}>
                        <span style={{
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontWeight: 600,
                            background: typeBadgeBg,
                            color: typeBadgeColor,
                            letterSpacing: '0.3px',
                            flexShrink: 0
                        }}>
                            {g.type}
                        </span>
                        <span style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            color: g.color || 'inherit'
                        }}>
                            {g.name}
                        </span>
                    </div>
                )
            });
        });

        if (form.tag && !list.some(opt => opt.value === form.tag)) {
            list.splice(1, 0, {
                value: form.tag,
                textSearch: `@${form.tag}`,
                label: (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <span style={{
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontWeight: 600,
                            background: 'color-mix(in srgb, var(--accent) 15%, transparent)',
                            color: 'var(--accent)',
                            letterSpacing: '0.3px',
                            flexShrink: 0
                        }}>
                            Tag
                        </span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {form.tag}
                        </span>
                    </div>
                )
            });
        }

        return list;
    }, [allGoals, form.tag]);

    return (
        <BaseModal
            isOpen={isOpen}
            onClose={close}
            maxWidth="460px"
            bodyClassName="modal-body-fixed-footer"
            title={<div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
                <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                    <div style={{background: 'rgba(168, 85, 247, 0.15)', padding: '8px', borderRadius: '8px'}}>
                        <Plus size={20} color="#a855f7"/>
                    </div>
                    {editing !== null ? 'Edit Milestone' : 'Add Milestone'}
                </div>
                <p style={{margin: 0, fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 'normal'}}>
                    {editing !== null ? 'Update or move your milestone.' : 'Mark an important event or deadline on your calendar.'}
                </p>
            </div>}
        >
            <form onSubmit={save} className="modal-form-layout">
                <div className="modal-form-content">
                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '16px',
                        background: 'color-mix(in srgb, var(--ink) 8%, transparent)',
                        padding: '16px',
                        borderRadius: '12px',
                        border: '1px solid var(--panel-border)'
                    }}>
                        {editing && matchingOccurrences.length > 1 && (
                            <div style={{
                                padding: '10px 14px',
                                background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
                                border: '1px solid color-mix(in srgb, var(--accent) 30%, transparent)',
                                borderRadius: '8px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px'
                            }}>
                                <span style={{fontSize: '12px', color: 'var(--accent)', fontWeight: 500}}>
                                    🔁 Repeats across <strong>{matchingOccurrences.length}</strong> dates
                                </span>
                                <label style={{
                                    fontSize: '12px',
                                    color: 'var(--text-strong)',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    margin: 0,
                                    userSelect: 'none'
                                }}>
                                    <input
                                        type="checkbox"
                                        checked={!!form.applyToAllMatching}
                                        onChange={(e) => setForm(prev => ({...prev, applyToAllMatching: e.target.checked}))}
                                        style={{accentColor: 'var(--accent)', margin: 0, cursor: 'pointer', width: '14px', height: '14px'}}
                                    />
                                    Apply to all {matchingOccurrences.length}
                                </label>
                            </div>
                        )}
                        <div className="form-row">
                            <div className="form-row-grow">
                                <label style={{
                                    fontSize: '12px',
                                    fontWeight: '500',
                                    color: 'var(--text-secondary)',
                                    display: 'block',
                                    marginBottom: '8px',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.5px'
                                }}>{form.isRepeating ? 'Start Date' : 'Date'}</label>
                                <input name="auto_field_33"
                                       type="date" value={form.date}
                                       onChange={(e) => {
                                           const newDate = e.target.value;
                                           const day = newDate ? new Date(newDate + 'T00:00:00').getDay() : 4;
                                           setForm(prev => ({
                                               ...prev,
                                               date: newDate,
                                               repeatDay: prev.isRepeating ? prev.repeatDay : day
                                           }));
                                       }}
                                       required
                                       onKeyDown={(e) => e.preventDefault()}
                                       onClick={(e) => (e.target as HTMLInputElement).showPicker()}
                                       style={{
                                           width: '100%',
                                           fontSize: '14px',
                                           padding: '12px 14px',
                                           colorScheme: 'dark',
                                           cursor: 'pointer'
                                       }}
                                />
                            </div>
                            <div className="form-row-grow">
                                <label style={{
                                    fontSize: '12px',
                                    fontWeight: '500',
                                    color: 'var(--text-secondary)',
                                    display: 'block',
                                    marginBottom: '8px',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.5px'
                                }}>Tag (Optional)</label>
                                <Dropdown
                                    value={form.tag}
                                    onChange={(val) => setForm({...form, tag: String(val)})}
                                    options={tagOptions}
                                    placeholder="No Tag"
                                />
                            </div>
                        </div>
                        {editing !== null && (
                            <div style={{display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px'}}>
                                <input type="checkbox" id="milestone-done" checked={form.done}
                                       onChange={(e) => setForm({...form, done: e.target.checked})}
                                       style={{
                                           width: '18px',
                                           height: '18px',
                                           margin: 0,
                                           cursor: 'pointer',
                                           accentColor: 'var(--accent)'
                                       }}/>
                                <label htmlFor="milestone-done"
                                       style={{
                                           fontSize: '14px', color: 'var(--text-primary)', cursor: 'pointer', margin: 0
                                       }}>Mark
                                    as Done</label>
                            </div>)}
                        <div style={{
                            display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                                padding: '12px',
                                background: 'color-mix(in srgb, var(--ink) 3%, transparent)',
                                border: '1px solid var(--panel-border)',
                                borderRadius: '8px'
                            }}>
                                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between'}}>
                                    <label htmlFor="milestone-repeat" style={{
                                        fontSize: '13px',
                                        fontWeight: 600,
                                        color: 'var(--text-primary)',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        margin: 0
                                    }}>
                                        <input
                                            type="checkbox"
                                            id="milestone-repeat"
                                            checked={!!form.isRepeating}
                                            onChange={(e) => {
                                                const checked = e.target.checked;
                                                const dateDay = form.date ? new Date(form.date + 'T00:00:00').getDay() : 4;
                                                setForm(prev => ({
                                                    ...prev,
                                                    isRepeating: checked,
                                                    repeatDay: prev.repeatDay ?? dateDay,
                                                    endDate: checked && !prev.endDate ? (routineEnd || '') : prev.endDate
                                                }));
                                            }}
                                            style={{
                                                width: '16px',
                                                height: '16px',
                                                margin: 0,
                                                cursor: 'pointer',
                                                accentColor: 'var(--accent)'
                                            }}
                                        />
                                        Repeat Event
                                    </label>
                                    {form.isRepeating && routineEnd && (
                                        <button
                                            type="button"
                                            onClick={() => setForm(prev => ({...prev, endDate: routineEnd || ''}))}
                                            style={{
                                                background: 'none',
                                                border: 'none',
                                                color: 'var(--accent)',
                                                fontSize: '11px',
                                                cursor: 'pointer',
                                                padding: 0,
                                                textDecoration: 'underline'
                                            }}
                                        >
                                            Until routine end ({routineEnd})
                                        </button>
                                    )}
                                </div>

                                {form.isRepeating && (
                                    <div style={{display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '4px'}}>
                                        {/* Presets and Every N Unit */}
                                        <div>
                                            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px'}}>
                                                <label style={{
                                                    fontSize: '11px',
                                                    fontWeight: 600,
                                                    color: 'var(--text-secondary)',
                                                    textTransform: 'uppercase',
                                                    letterSpacing: '0.5px',
                                                    margin: 0
                                                }}>Frequency</label>
                                                <div style={{display: 'flex', gap: '4px'}}>
                                                    {[
                                                        { label: 'Weekly', interval: 1, unit: 'weeks' as const },
                                                        { label: 'Biweekly', interval: 2, unit: 'weeks' as const },
                                                        { label: '10 Days', interval: 10, unit: 'days' as const }
                                                    ].map((preset) => {
                                                        const isActive = form.repeatInterval === preset.interval && form.repeatUnit === preset.unit;
                                                        return (
                                                            <button
                                                                key={preset.label}
                                                                type="button"
                                                                onClick={() => setForm(prev => ({
                                                                    ...prev,
                                                                    repeatInterval: preset.interval,
                                                                    repeatUnit: preset.unit
                                                                }))}
                                                                style={{
                                                                    padding: '3px 8px',
                                                                    fontSize: '11px',
                                                                    fontWeight: isActive ? 700 : 500,
                                                                    borderRadius: '4px',
                                                                    border: isActive ? '1px solid var(--accent)' : '1px solid var(--panel-border)',
                                                                    background: isActive ? 'color-mix(in srgb, var(--accent) 20%, transparent)' : 'color-mix(in srgb, var(--ink) 4%, transparent)',
                                                                    color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                                                                    cursor: 'pointer'
                                                                }}
                                                            >
                                                                {preset.label}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>

                                            <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                                                <span style={{fontSize: '13px', color: 'var(--text-secondary)'}}>Every</span>
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="365"
                                                    value={form.repeatInterval || 1}
                                                    onChange={(e) => setForm(prev => ({
                                                        ...prev,
                                                        repeatInterval: Math.max(1, parseInt(e.target.value) || 1)
                                                    }))}
                                                    style={{
                                                        width: '65px',
                                                        padding: '8px 10px',
                                                        fontSize: '14px',
                                                        textAlign: 'center',
                                                        colorScheme: 'dark'
                                                    }}
                                                />
                                                <div style={{display: 'flex', gap: '4px'}}>
                                                    {(['days', 'weeks'] as const).map((u) => {
                                                        const isSelected = (form.repeatUnit || 'weeks') === u;
                                                        return (
                                                            <button
                                                                key={u}
                                                                type="button"
                                                                onClick={() => setForm(prev => ({...prev, repeatUnit: u}))}
                                                                style={{
                                                                    padding: '8px 14px',
                                                                    fontSize: '13px',
                                                                    fontWeight: isSelected ? 700 : 500,
                                                                    borderRadius: '6px',
                                                                    border: isSelected ? '1px solid var(--accent)' : '1px solid var(--panel-border)',
                                                                    background: isSelected ? 'var(--accent)' : 'color-mix(in srgb, var(--ink) 5%, transparent)',
                                                                    color: isSelected ? 'var(--on-accent)' : 'var(--text-primary)',
                                                                    cursor: 'pointer'
                                                                }}
                                                            >
                                                                {u === 'days' ? 'Day(s)' : 'Week(s)'}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>

                                        {/* If unit === 'weeks', show Day of Week Selector */}
                                        {(form.repeatUnit || 'weeks') === 'weeks' && (
                                            <div>
                                                <label style={{
                                                    fontSize: '11px',
                                                    fontWeight: 600,
                                                    color: 'var(--text-secondary)',
                                                    display: 'block',
                                                    marginBottom: '6px',
                                                    textTransform: 'uppercase',
                                                    letterSpacing: '0.5px'
                                                }}>Repeat On Day</label>
                                                <div style={{display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px'}}>
                                                    {[
                                                        { day: 0, label: 'Sun' },
                                                        { day: 1, label: 'Mon' },
                                                        { day: 2, label: 'Tue' },
                                                        { day: 3, label: 'Wed' },
                                                        { day: 4, label: 'Thu' },
                                                        { day: 5, label: 'Fri' },
                                                        { day: 6, label: 'Sat' }
                                                    ].sort((a, b) => byWeekOrder(a.day, b.day)).map(({day, label}) => {
                                                        const isSelected = (form.repeatDay ?? 4) === day;
                                                        return (
                                                            <button
                                                                key={day}
                                                                type="button"
                                                                onClick={() => setForm(prev => ({...prev, repeatDay: day}))}
                                                                style={{
                                                                    padding: '6px 0',
                                                                    fontSize: '12px',
                                                                    fontWeight: isSelected ? 700 : 500,
                                                                    borderRadius: '6px',
                                                                    border: isSelected ? '1px solid var(--accent)' : '1px solid var(--panel-border)',
                                                                    background: isSelected ? 'var(--accent)' : 'color-mix(in srgb, var(--ink) 5%, transparent)',
                                                                    color: isSelected ? 'var(--on-accent)' : 'var(--text-primary)',
                                                                    cursor: 'pointer',
                                                                    transition: 'all 0.15s ease'
                                                                }}
                                                            >
                                                                {label}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        <div>
                                            <label style={{
                                                fontSize: '11px',
                                                fontWeight: 600,
                                                color: 'var(--text-secondary)',
                                                display: 'block',
                                                marginBottom: '6px',
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.5px'
                                            }}>Repeat Until</label>
                                            <input
                                                type="date"
                                                value={form.endDate || ''}
                                                min={form.date || ''}
                                                onChange={(e) => setForm(prev => ({...prev, endDate: e.target.value}))}
                                                required={form.isRepeating}
                                                onKeyDown={(e) => e.preventDefault()}
                                                onClick={(e) => (e.target as HTMLInputElement).showPicker()}
                                                style={{
                                                    width: '100%',
                                                    fontSize: '14px',
                                                    padding: '10px 12px',
                                                    colorScheme: 'dark',
                                                    cursor: 'pointer'
                                                }}
                                            />
                                        </div>

                                        <div style={{
                                            fontSize: '12px',
                                            color: repeatingDates.length > 0 ? 'var(--accent)' : 'var(--danger)',
                                            padding: '8px 12px',
                                            background: repeatingDates.length > 0 ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : 'color-mix(in srgb, var(--danger) 10%, transparent)',
                                            border: `1px solid ${repeatingDates.length > 0 ? 'color-mix(in srgb, var(--accent) 20%, transparent)' : 'color-mix(in srgb, var(--danger) 20%, transparent)'}`,
                                            borderRadius: '6px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '6px'
                                        }}>
                                            <Calendar size={14} style={{flexShrink: 0}} />
                                            {repeatingDates.length > 0 ? (
                                                <span>
                                                    Will add <strong>{repeatingDates.length}</strong> {repeatingDates.length === 1 ? 'milestone' : 'milestones'}: {
                                                        repeatingDates.slice(0, 4).map(d => {
                                                            const dt = new Date(d + 'T00:00:00');
                                                            return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                                                        }).join(', ')
                                                    }{repeatingDates.length > 4 ? ` +${repeatingDates.length - 4} more` : ''}
                                                </span>
                                            ) : (
                                                <span>
                                                    {!form.endDate ? 'Select an "Until" date to preview occurrences.' : 'No matching days found in the selected range.'}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        <div style={{position: 'relative'}}>
                            <label style={{
                                fontSize: '12px',
                                fontWeight: '500',
                                color: 'var(--text-secondary)',
                                display: 'block',
                                marginBottom: '8px',
                                textTransform: 'uppercase',
                                letterSpacing: '0.5px'
                            }}>Milestone Name</label>
                            <input name="auto_field_34"
                                   type="text" placeholder="e.g. Go live @inmasjid" value={form.name}
                                   ref={nameRef}
                                   onChange={handleNameInput}
                                   onKeyDown={handleNameKeyDown} required
                                   style={{width: '100%', fontSize: '16px', padding: '12px 14px'}}
                            />

                            {showMentionMenu && filteredGoals.length > 0 && (<div
                                style={{
                                    position: 'absolute',
                                    top: mentionCoords.top + 'px',
                                    left: mentionCoords.left + 'px',
                                    background: 'var(--bg)',
                                    border: '1px solid var(--panel-border)',
                                    borderRadius: '8px',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                                    zIndex: 100,
                                    maxHeight: '200px',
                                    overflowY: 'auto',
                                    minWidth: '250px'
                                }}
                            >
                                {filteredGoals.map((g, i) => (<div
                                    key={String(g.id || i)}
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        insertNameMention(g);
                                    }}
                                    onMouseEnter={() => setMentionIndex(i)}
                                    style={{
                                        padding: '10px 14px',
                                        cursor: 'pointer',
                                        background: i === mentionIndex ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'transparent',
                                        display: 'flex',
                                        flexDirection: 'column'
                                    }}
                                >
                    <span style={{fontSize: '13px', color: 'var(--text-strong)', fontWeight: i === mentionIndex ? 'bold' : 'normal'}}>
                      {g.name}
                    </span>
                                    <span style={{fontSize: '11px', color: 'var(--accent)', marginTop: '2px'}}>
                      {g.type}
                    </span>
                                </div>))}
                            </div>)}

                        </div>
                        <div style={{position: 'relative'}}>
                            <label style={{
                                fontSize: '12px',
                                fontWeight: '500',
                                color: 'var(--text-secondary)',
                                display: 'block',
                                marginBottom: '8px',
                                textTransform: 'uppercase',
                                letterSpacing: '0.5px'
                            }}>Description (Optional)</label>
                            <MentionTextarea name="auto_field_35"
                                             placeholder="Any extra details..." value={form.desc}
                                             onChange={desc => setForm(prev => ({...prev, desc}))}
                                             options={mentionOptions}
                                             style={{
                                                 width: '100%',
                                                 fontSize: '16px',
                                                 padding: '12px 14px',
                                                 minHeight: '60px',
                                                 resize: 'vertical',
                                                 fontFamily: 'inherit'
                                             }}
                            />
                            <PublicSwitch checked={!!form.isPublic} onChange={isPublic => setForm(prev => ({...prev, isPublic}))} what="milestone"/>

                        </div>
                    </div>
                </div>

                <div className="modal-form-actions" style={{flexWrap: 'wrap'}}>
                    {editing !== null && (
                        <>
                            <button
                                type="button"
                                onClick={deleteOne}
                                style={{
                                    flex: '1 1 auto',
                                    padding: '10px 12px',
                                    background: matchingOccurrences.length > 1 ? 'color-mix(in srgb, var(--danger) 15%, transparent)' : 'var(--danger)',
                                    color: matchingOccurrences.length > 1 ? 'var(--danger)' : 'white',
                                    border: matchingOccurrences.length > 1 ? '1px solid color-mix(in srgb, var(--danger) 30%, transparent)' : 'none',
                                    borderRadius: '6px',
                                    fontWeight: '500',
                                    cursor: 'pointer'
                                }}
                            >
                                {matchingOccurrences.length > 1 ? 'Delete This' : 'Delete'}
                            </button>
                            {matchingOccurrences.length > 1 && (
                                <button
                                    type="button"
                                    onClick={deleteAllMatching}
                                    style={{
                                        flex: '1 1 auto',
                                        padding: '10px 12px',
                                        background: 'var(--danger)',
                                        color: 'var(--on-danger)',
                                        border: 'none',
                                        borderRadius: '6px',
                                        fontWeight: '500',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Delete All ({matchingOccurrences.length})
                                </button>
                            )}
                        </>
                    )}
                    <button type="button" onClick={close} className="secondary"
                            style={{
                                flex: '1 1 auto',
                                padding: '10px 12px',
                                borderRadius: '6px',
                                fontWeight: '500'
                            }}>Cancel
                    </button>
                    <button type="submit" className="primary"
                            disabled={form.isRepeating && (!form.endDate || repeatingDates.length === 0)}
                            style={{
                                flex: '2 1 auto',
                                padding: '10px 14px',
                                borderRadius: '6px',
                                fontWeight: 'bold'
                            }}>
                        {editing !== null
                            ? (form.isRepeating && repeatingDates.length > 0
                                ? `Update & Repeat (${repeatingDates.length})`
                                : (form.applyToAllMatching && matchingOccurrences.length > 1
                                    ? `Update All (${matchingOccurrences.length})`
                                    : 'Update Milestone'))
                            : (form.isRepeating && repeatingDates.length > 0
                                ? `Add ${repeatingDates.length} Milestones`
                                : 'Save Milestone')}
                    </button>
                </div>
            </form>
        </BaseModal>
    );
}
