import type {StoredHabit} from '../../utils/habitForm';
import {StreakChip} from '../timelog/DayMinutes';
import {Calendar, CalendarClock, Clock, Globe, Hourglass, Inbox, Layers, Lock, Pencil, Sparkles, Timer} from 'lucide-react';
import BaseModal from '../BaseModal';
import HabitDesc from './HabitDesc';
import LinkedMilestonesSection from './LinkedMilestonesSection';
import {getGoalColor} from '../../utils';
import {parseTags} from '../../utils/habitTags';
import {byWeekOrder, todayYmd} from '../../utils/localDate';
import {carriesOver} from '../../utils/dailyGist';
import {runTool} from '../../services/sharedTools';
import type {Routine, RoutineGoal} from '../../types/routine';
import type {LifeGoal, MoneyGoal} from '../../types/goals';

/** Older habits hold single ids instead of the lists. */

interface HabitInfoModalProps {
    habit: StoredHabit;
    routineGoals: RoutineGoal[];
    lifeGoals: LifeGoal[];
    moneyGoals?: MoneyGoal[];
    templates: Array<{ id: string; name?: string }>;
    /** the template of the shown day, for "Occurrences in template" */
    currentTemplate?: { blocks?: Array<{ habitId?: string; duration: number }> };
    /** how many blocks of this habit the current template holds */
    count: number;
    milestones: Record<string, string>;
    activeRoutine?: Routine | null;
    onClose: () => void;
    /** absent in Public Mode: the info is read-only there */
    onEdit?: () => void;
    /** a tag chip: show all habits with that tag */
    onTagClick: (tag: string) => void;
    /** Public Mode: a [[link]] to a private memo says so instead of opening it (D46) */
    isPublicView?: boolean;
}

/** A habit at a glance: templates, cadence, time, tags, notes (with today's checklist), schedule, linked goals and milestones. */
export default function HabitInfoModal({
    habit, routineGoals, lifeGoals, moneyGoals, templates, currentTemplate, count, milestones,
    activeRoutine, onClose, onEdit, onTagClick, isPublicView
}: HabitInfoModalProps) {
    const hexes = getGoalColor(habit, routineGoals, lifeGoals, moneyGoals);
    const primaryColor = hexes[0] || habit.color || 'var(--accent)';
    const timeStr = habit.time || (typeof habit.duration === 'number' && habit.duration > 0 ? `${habit.duration}m` : '');
    const cadenceStr = (habit.type ?? habit.cadence) === 'weekly' ? 'Weekly' : 'Daily';
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const targetDaysStr = Array.isArray(habit.targetDays) && habit.targetDays.length > 0
        ? [...habit.targetDays].sort(byWeekOrder).map((d: number) => dayNames[d] || d).join(', ')
        : '';

    const rIds: string[] = habit.routineGoalIds || (habit.routineGoalId ? [habit.routineGoalId] : []);
    const lIds: string[] = habit.lifeGoalIds || (habit.lifeGoalId ? [habit.lifeGoalId] : []);
    const mIds: string[] = habit.moneyGoalIds || (habit.moneyGoalId ? [habit.moneyGoalId] : []);

    const linkedRoutineGoals = (routineGoals || []).filter(g => rIds.includes(g.id));
    const linkedLifeGoals = (lifeGoals || []).filter(g => lIds.includes(g.id));
    const linkedMoneyGoals = (moneyGoals || []).filter(g => mIds.includes(g.id));

    let scheduledMins = 0;
    if (currentTemplate) {
        currentTemplate.blocks?.forEach(b => {
            if (String(b.habitId) === String(habit.id)) scheduledMins += b.duration;
        });
    }
    
    const habitTIds: string[] = Array.isArray(habit.templateIds) && habit.templateIds.length > 0
        ? habit.templateIds
        : (habit.templateId ? [habit.templateId] : ['all']);

    let habitTemplateName = 'All Templates (Shared)';
    if (!habitTIds.includes('all')) {
        const matched = (templates || []).filter(t => habitTIds.includes(t.id));
        if (matched.length > 0) {
            habitTemplateName = matched.map(t => t.name || 'Untitled Template').join(', ');
        }
    }

    return (
        <BaseModal
            isOpen={true}
            onClose={onClose}
            maxWidth="760px" // long steps and duas read better wide on big screens; phones still get the full-width sheet
            title={
                <span style={{display: 'flex', alignItems: 'center', gap: '8px', color: primaryColor}}>
                    <Sparkles size={18} color={primaryColor} />
                    {habit.name}
                </span>
            }
        >
            <div style={{display: 'flex', flexDirection: 'column', gap: '16px'}}>
                <div style={{
                    background: `${primaryColor}15`,
                    border: `1px solid ${primaryColor}40`,
                    padding: '12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '12px'
                }}>
                    <div style={{display: 'flex', alignItems: 'center', gap: '6px'}}>
                        <Layers size={15} color={primaryColor} />
                        <span style={{fontWeight: 600}}>{habitTemplateName}</span>
                    </div>
                    <div style={{display: 'flex', alignItems: 'center', gap: '6px'}}>
                        <Calendar size={15} color={primaryColor} />
                        <span style={{fontWeight: 600}}>{cadenceStr}</span>
                        {targetDaysStr && <span style={{color: 'var(--text-secondary)'}}>({targetDaysStr})</span>}
                    </div>
                    {timeStr && (
                        <div style={{display: 'flex', alignItems: 'center', gap: '6px'}}>
                            <Clock size={15} color={primaryColor} />
                            <span>{timeStr}</span>
                        </div>
                    )}
                    <StreakChip habitId={habit.id}/>
                    {/* Always show each setting's state, so nothing needs Edit to check (his ask 2026-12-09); same order as the habit row: carry-over, timed, public (2026-12-10). */}
                    {[
                        carriesOver(habit) ? {Icon: Inbox, label: 'Carries over'} : {Icon: Hourglass, label: 'No carry-over', off: true},
                        habit.trackTime ? {Icon: Timer, label: habit.autoDone ? 'Timed · ticks itself when time is done' : 'Timed · you tick it'} : {Icon: Timer, label: 'Not timed', off: true},
                        ...(habit.startDate ? [{Icon: CalendarClock, label: `Starts ${new Date(`${habit.startDate}T00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}`}] : []),
                        habit.isPublic ? {Icon: Globe, label: 'Public', color: 'var(--success)'} : {Icon: Lock, label: 'Private', off: true},
                    ].map(({Icon, label, off, color}: {Icon?: typeof Timer; label: string; off?: boolean; color?: string}) => (
                        <div key={label} style={{display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: color || (off ? 'var(--text-secondary)' : 'var(--text-primary)')}}>
                            {Icon && <Icon size={13} color={color || (off ? 'currentColor' : primaryColor)} aria-hidden="true"/>}
                            <span>{label}</span>
                        </div>
                    ))}
                </div>

                {parseTags(habit.tags).length > 0 && (
                    <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
                        {parseTags(habit.tags).map(t => (
                            <button key={t} type="button" title={`Show all #${t} habits`}
                                    onClick={() => onTagClick(t)}
                                    style={{fontSize: '12px', padding: '2px 10px', borderRadius: '999px', border: `1px solid ${primaryColor}`, background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer'}}>
                                #{t}
                            </button>
                        ))}
                    </div>
                )}

                {!!(habit.desc || habit.notes) && (
                    <div>
                        <div style={{fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '4px', fontWeight: 'bold'}}>
                            Description / Notes
                        </div>
                        <div className="markdown-preview" style={{background: 'var(--surface-light)', padding: '12px', borderRadius: '8px', fontSize: '14px', lineHeight: 1.5}}>
                            <HabitDesc text={String(habit.desc || habit.notes)} isPublicView={isPublicView}
                                       checked={activeRoutine?.descChecks?.[todayYmd()]?.[habit.id] || []}
                                       onToggle={(label) => {
                                           // one shared rule (tools/habits toggle_habit_step): counter links move, all steps done ticks the habit
                                           runTool('toggle_habit_step', {habitId: habit.id, date: todayYmd(), step: label});
                                       }}/>
                        </div>
                    </div>
                )}

                <div>
                    <div style={{fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '6px', fontWeight: 'bold'}}>
                        Schedule in Active Routine Template
                    </div>
                    <div style={{background: 'var(--surface-light)', padding: '10px 12px', borderRadius: '8px', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'space-between'}}>
                        <span>Occurrences in template:</span>
                        <span style={{fontWeight: 'bold', color: count > 0 ? 'var(--accent)' : 'var(--text-secondary)'}}>
                            {count > 0 ? `${count} time${count > 1 ? 's' : ''} (${scheduledMins}m total)` : 'Not scheduled'}
                        </span>
                    </div>
                </div>

                <div>
                    <div style={{fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '6px', fontWeight: 'bold'}}>
                        Linked Goals ({linkedRoutineGoals.length + linkedLifeGoals.length + linkedMoneyGoals.length})
                    </div>
                    {linkedRoutineGoals.length === 0 && linkedLifeGoals.length === 0 && linkedMoneyGoals.length === 0 ? (
                        <div style={{fontSize: '13px', color: 'var(--text-secondary)', fontStyle: 'italic'}}>
                            No linked goals.
                        </div>
                    ) : (
                        <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
                            {linkedRoutineGoals.map(g => (
                                <span key={g.id} style={{
                                    padding: '4px 8px',
                                    borderRadius: '6px',
                                    background: `${g.color || '#1982C4'}20`,
                                    color: g.color || '#1982C4',
                                    fontSize: '12px',
                                    border: `1px solid ${g.color || '#1982C4'}40`,
                                    fontWeight: 500
                                }}>
                                    🎯 {g.name}
                                </span>
                            ))}
                            {linkedLifeGoals.map(g => (
                                <span key={g.id} style={{
                                    padding: '4px 8px',
                                    borderRadius: '6px',
                                    background: `${g.color || '#FF595E'}20`,
                                    color: g.color || '#FF595E',
                                    fontSize: '12px',
                                    border: `1px solid ${g.color || '#FF595E'}40`,
                                    fontWeight: 500
                                }}>
                                    ⭐ {g.name}
                                </span>
                            ))}
                            {linkedMoneyGoals.map(g => (
                                <span key={g.id} style={{
                                    padding: '4px 8px',
                                    borderRadius: '6px',
                                    background: `${g.color || '#00F5D4'}20`,
                                    color: g.color || '#00F5D4',
                                    fontSize: '12px',
                                    border: `1px solid ${g.color || '#00F5D4'}40`,
                                    fontWeight: 500
                                }}>
                                    💰 {g.name}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                <LinkedMilestonesSection
                    name={habit.name}
                    milestones={milestones}
                    primaryColor={primaryColor}
                    onCloseModal={onClose}
                />

                <div style={{display: 'flex', gap: '8px', marginTop: '8px'}}>
                    {onEdit && <button
                        type="button"
                        className="primary"
                        onClick={onEdit}
                        style={{
                            flex: 1,
                            padding: '10px 0',
                            borderRadius: '6px',
                            fontWeight: 'bold',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px'
                        }}
                    >
                        <Pencil size={14} /> Edit Habit
                    </button>}
                    {/* Safe action on the right, where habit taps land (his rule 2026-12-10); Edit on the left. */}
                    <button
                        type="button"
                        className="secondary"
                        onClick={onClose}
                        style={{flex: 1, padding: '10px 0', borderRadius: '6px', fontWeight: '500'}}
                    >
                        Close
                    </button>
                </div>
            </div>
        </BaseModal>
    );
}
