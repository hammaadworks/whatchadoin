import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {DayMapping, Habit, Routine, RoutineGoal} from '../types/routine';
import type {LifeGoal, MoneyGoal} from '../types/goals';
import type {CalendarSubTab} from '../types/ui';
import {dueOn} from '../utils/dailyGist';
import {parseMilestoneBlock} from '../utils/milestoneHelpers';

interface CalendarPaneProps {
    isPublicView?: boolean;
    activeRoutine: Routine;
    routineGoals: RoutineGoal[];
    lifeGoals: LifeGoal[];
    moneyGoals?: MoneyGoal[];
    selectedTargetDate: string | null;
    setSelectedTargetDate: (date: string | null) => void;
    habits: Habit[];
    templates: Routine['templates'];
    dayMapping: DayMapping;
    setCalendarSubTab?: (tab: CalendarSubTab) => void;
    calendarSubTab?: CalendarSubTab;
    milestones?: Record<string, string>;
    onDateSelect?: (dateStr: string) => void;
}

const CalendarPane: React.FC<CalendarPaneProps> = ({
                                                       isPublicView,
                                                       activeRoutine,
                                                       routineGoals,
                                                       lifeGoals,
                                                       moneyGoals = [],
                                                       selectedTargetDate,
                                                       setSelectedTargetDate,
                                                       habits,
                                                       templates,
                                                       dayMapping,
                                                       setCalendarSubTab,
                                                       milestones: passedMilestones,
                                                       onDateSelect,
                                                   }) => {
    const visibleHabits = useMemo(() => {
        return (habits || []).filter((h) => !isPublicView || h.isPublic || (h.name || '').includes('[public]'));
    }, [habits, isPublicView]);

    const visibleRoutineGoals = useMemo(() => {
        return (routineGoals || []).filter((g) => !isPublicView || g.isPublic || (g.name || '').includes('[public]'));
    }, [routineGoals, isPublicView]);

    const visibleLifeGoals = useMemo(() => {
        return (lifeGoals || []).filter((g) => !isPublicView || g.isPublic || (g.name || '').includes('[public]'));
    }, [lifeGoals, isPublicView]);

    const visibleMoneyGoals = useMemo(() => {
        return (moneyGoals || []).filter((g) => !isPublicView || g.isPublic || (g.name || '').includes('[public]'));
    }, [moneyGoals, isPublicView]);

    // One month at a time. `viewMonth` is an index into the routine's months; null = follow the selected day (or today).
    const [viewMonth, setViewMonth] = useState<number | null>(null);
    const touchStart = useRef<{ x: number; y: number } | null>(null);
    useEffect(() => { setViewMonth(null); }, [selectedTargetDate]);

    if (!activeRoutine.start || !activeRoutine.end) {
        return (<div style={{
            padding: '24px',
            color: 'var(--text-secondary)',
            textAlign: 'center',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            wordBreak: 'break-word',
            whiteSpace: 'normal'
        }}>
            Please set a start and end date for the active routine to view the Target Calendar.
        </div>);
    }

    const parseDate = (dateStr: string) => {
        const [y, m, d] = dateStr.split('-');
        return new Date(parseInt(y || '0', 10), parseInt(m || '1', 10) - 1, parseInt(d || '1', 10));
    };

    const startDate = parseDate(activeRoutine.start);
    const endDate = parseDate(activeRoutine.end);

    if (startDate > endDate) {
        return (<div style={{
            padding: '24px',
            color: 'var(--danger)',
            textAlign: 'center',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
        }}>
            Start date must be before end date.
        </div>);
    }

    const formatDate = (date: Date) => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    const getGoalsForDateStr = (dateStr: string) => {
        const parts = dateStr.split('-');
        if (parts.length !== 3) return [];
        const p0 = parts[0] || '0';
        const p1 = parts[1] || '1';
        const p2 = parts[2] || '1';
        const dateObj = new Date(parseInt(p0, 10), parseInt(p1, 10) - 1, parseInt(p2, 10));
        if (isNaN(dateObj.getTime())) return [];
        const routine = {...activeRoutine, templates: templates || activeRoutine.templates, dayMapping: (dayMapping as DayMapping) || activeRoutine.dayMapping};
        return visibleHabits.filter((h: Habit) => dueOn(h, routine, dateStr));
    };

    const isDateComplete = (dateStr: string) => {
        const goalsForDay = getGoalsForDateStr(dateStr);
        if (goalsForDay.length === 0) return false;

        const dayLog = activeRoutine.dailyLogs?.[dateStr] || {};
        return goalsForDay.every((g) => dayLog[g.id] === true);
    };

    const months: Array<{ year: number; month: number; monthName: string; days: Array<Date | null> }> = [];
    const currentMonthDate = new Date(startDate.getFullYear() || 0, startDate.getMonth() || 0, 1);
    const endMonthDate = new Date(endDate.getFullYear(), endDate.getMonth(), 1);

    while (currentMonthDate <= endMonthDate) {
        const year = currentMonthDate.getFullYear();
        const month = currentMonthDate.getMonth();

        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDayOfWeek = new Date(year, month, 1).getDay();

        const days: Array<Date | null> = [];
        for (let i = 0; i < firstDayOfWeek; i++) {
            days.push(null);
        }
        for (let d = 1; d <= daysInMonth; d++) {
            days.push(new Date(year, month, d));
        }

        months.push({
            year, month, monthName: currentMonthDate.toLocaleString('default', {month: 'long'}), days
        });

        currentMonthDate.setMonth(currentMonthDate.getMonth() + 1);
    }

    const isDateInRange = (dateStr: string) => {
        return !!activeRoutine.start && !!activeRoutine.end && dateStr >= activeRoutine.start && dateStr <= activeRoutine.end;
    };

    const milestones = passedMilestones || (activeRoutine.milestones as Record<string, string> | undefined) || {};

    const todayStr = formatDate(new Date());
    const clampIndex = (i: number) => Math.max(0, Math.min(months.length - 1, i));
    const monthIndexOf = (dateStr: string) => {
        const d = parseDate(dateStr);
        return clampIndex((d.getFullYear() - startDate.getFullYear()) * 12 + d.getMonth() - startDate.getMonth());
    };
    const viewIndex = clampIndex(viewMonth ?? monthIndexOf(selectedTargetDate || todayStr));
    const m = months[viewIndex]!;
    const go = (delta: number) => setViewMonth(clampIndex(viewIndex + delta));
    const todayIndex = monthIndexOf(todayStr);
    const todayInRange = isDateInRange(todayStr);

    let doneDays = 0;
    let totalDays = 0;
    m.days.forEach((d) => {
        if (!d) return;
        const dateStr = formatDate(d);
        if (!isDateInRange(dateStr)) return;
        totalDays++;
        if (isDateComplete(dateStr)) doneDays++;
    });

    const selectDay = (dateStr: string) => {
        // Keep the panel's tab (his note 2026-12-07): on Milestones, a date click shows that date's milestones; on Mark Habits, its habits.
        setSelectedTargetDate(dateStr);
        if (onDateSelect) onDateSelect(dateStr);
    };

    /** A day's milestones (title, colour, done), public ones only in Public Mode. */
    const milestonesOn = (dateStr: string) => (milestones[dateStr] || '').split('\n\n').map(b => b.trim()).filter(Boolean)
        .filter(b => !isPublicView || b.toLowerCase().includes('[public]'))
        .map(b => { const m = parseMilestoneBlock(b, dateStr); return {name: m.cleanName.replace(/\[public\]/gi, '').trim(), done: m.done, color: milestoneColorsFor(b)[0]!}; });
    const focusDate = selectedTargetDate && isDateInRange(selectedTargetDate) ? selectedTargetDate : (todayInRange ? todayStr : null);
    const focusDue = focusDate ? getGoalsForDateStr(focusDate) : [];
    const focusDone = focusDate ? focusDue.filter(g => activeRoutine.dailyLogs?.[focusDate]?.[g.id] === true).length : 0;
    const focusMilestones = focusDate ? milestonesOn(focusDate) : [];
    // Extras: habits ticked on a day they were not planned (an extra fast on Tuesday); they never lower the day's score.
    const focusExtras = focusDate ? visibleHabits.filter(h => activeRoutine.dailyLogs?.[focusDate]?.[h.id] === true && !focusDue.some(g => g.id === h.id)).length : 0;
    /** Opens the day panel on a sub-tab; on phones the panel sits below the month, so bring it into view. */
    const openPanel = (tab: CalendarSubTab) => {
        if (focusDate && focusDate !== selectedTargetDate) setSelectedTargetDate(focusDate);
        setCalendarSubTab?.(tab);
        requestAnimationFrame(() => document.querySelector('.right-pane')?.scrollIntoView({behavior: 'smooth', block: 'start'}));
    };

    const onTouchStart = (e: React.TouchEvent) => {
        const t = e.touches[0];
        touchStart.current = t ? {x: t.clientX, y: t.clientY} : null;
    };
    const onTouchEnd = (e: React.TouchEvent) => {
        const s0 = touchStart.current;
        const t = e.changedTouches[0];
        touchStart.current = null;
        if (!s0 || !t) return;
        const dx = t.clientX - s0.x;
        const dy = t.clientY - s0.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
    };

    return (<div className="cal">
        <div className="cal-head">
            <button type="button" className="cal-nav" onClick={() => go(-1)} disabled={viewIndex === 0}
                    aria-label="Previous month"><ChevronLeft size={20}/></button>
            <h2 className="cal-title" aria-live="polite">{m.monthName} <span>{m.year}</span></h2>
            <button type="button" className="cal-nav" onClick={() => go(1)} disabled={viewIndex === months.length - 1}
                    aria-label="Next month"><ChevronRight size={20}/></button>
            {todayInRange && (viewIndex !== todayIndex || (selectedTargetDate && selectedTargetDate !== todayStr)) && (
                <button type="button" className="cal-today-btn" onClick={() => {
                    setViewMonth(todayIndex);
                    selectDay(todayStr);
                }}>Today</button>
            )}
        </div>
        {totalDays > 0 && (
            <p className="cal-summary"><strong>{doneDays}</strong> of {totalDays} days fully done</p>
        )}

        <div className="cal-weekdays" aria-hidden="true">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, i) => <span key={i}>{day}</span>)}
        </div>

        <div className="cal-grid" role="group" aria-label={`${m.monthName} ${m.year}`}
             onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            {m.days.map((d, dIdx) => {
                if (!d) return <span key={`empty-${dIdx}`} className="cal-day cal-day--blank"/>;

                const dateStr = formatDate(d);
                const inRange = isDateInRange(dateStr);
                const isToday = dateStr === todayStr;
                const isSelected = selectedTargetDate === dateStr;
                const completed = isDateComplete(dateStr);

                const goalsForDay = getGoalsForDateStr(dateStr);
                const dayLog = activeRoutine.dailyLogs?.[dateStr] || {};
                const dayProg = (activeRoutine as any).habitProgress?.[dateStr] || {};
                let completedHabitsCount = 0;
                let partialHabitsCount = 0;
                goalsForDay.forEach((g: any) => {
                    if (dayLog[g.id] === true) completedHabitsCount++;
                    else if (dayProg[g.id]?.current > 0) partialHabitsCount++;
                });
                const isPartialDay = !completed && (completedHabitsCount > 0 || partialHabitsCount > 0) && goalsForDay.length > 0;

                const dayExperiences = (activeRoutine as any).habitExperiences?.[dateStr];
                const hasExperiences = !!(dayExperiences && Object.values(dayExperiences).some((exp: any) => exp && (exp.note || exp.mediaUrl || exp.rating)));

                const dayMilestonesText = milestones[dateStr] || '';
                const hasMilestone = dayMilestonesText.trim().length > 0 && (!isPublicView || dayMilestonesText.toLowerCase().includes('[public]'));
                const milestoneColors = hasMilestone ? milestoneColorsFor(dayMilestonesText) : [];

                const state = completed ? 'done' : isPartialDay ? 'partial' : 'none';
                const dayMilestones = hasMilestone ? milestonesOn(dateStr) : [];
                const showCount = inRange && goalsForDay.length > 0 && dateStr <= todayStr;
                const label = [
                    d.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'long'}),
                    isToday ? 'today' : '',
                    completed ? 'all habits done' : isPartialDay ? `${completedHabitsCount} of ${goalsForDay.length} habits done` : '',
                    hasMilestone ? 'has a milestone' : '',
                    hasExperiences ? 'has a reflection' : '',
                ].filter(Boolean).join(', ');

                return (<button
                    type="button"
                    key={dateStr}
                    id={`calendar-day-${dateStr}`}
                    className={`cal-day cal-day--${state}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                    disabled={!inRange}
                    aria-pressed={isSelected}
                    aria-label={label}
                    onClick={() => selectDay(dateStr)}
                >
                    <span className="cal-top">
                        <span className="cal-num">{d.getDate()}</span>
                        {showCount && <span className="cal-count" aria-hidden="true">{completedHabitsCount}/{goalsForDay.length}</span>}
                    </span>
                    <span className="cal-marks" aria-hidden="true">
                        {milestoneColors.slice(0, 3).map((c, i) => <i key={i} className="cal-dot" style={{background: c}}/>)}
                        {hasExperiences && <i className="cal-dot cal-dot--note"/>}
                    </span>
                    {dayMilestones.length > 0 && (
                        <span className="cal-ms" aria-hidden="true">
                            {dayMilestones.slice(0, 3).map((m, i) => (
                                <span key={i} className={`cal-ms-item${m.done ? ' is-done' : ''}`}><i style={{background: m.color}}/>{m.name}</span>
                            ))}
                            {dayMilestones.length > 3 && <span className="cal-ms-more">+{dayMilestones.length - 3} more</span>}
                        </span>
                    )}
                </button>);
            })}
        </div>

        {focusDate && (
            <section className="cal-dayinfo" aria-label="Selected day">
                <div className="cal-dayinfo-head">
                    <h3>{parseDate(focusDate).toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'long'})}</h3>
                    {focusDue.length > 0 && <span className="cal-dayinfo-score"><strong>{focusDone}</strong> of {focusDue.length} habits{focusExtras > 0 ? ` · +${focusExtras} extra` : ''}</span>}
                </div>
                {focusMilestones.length > 0 ? (
                    <ul className="cal-dayinfo-ms">
                        {focusMilestones.map((m, i) => (
                            <li key={i} className={m.done ? 'is-done' : ''}><i style={{background: m.color}}/>{m.name}</li>
                        ))}
                    </ul>
                ) : <p className="cal-dayinfo-empty">No milestones on this day.</p>}
                <div className="cal-dayinfo-actions">
                    <button type="button" className="secondary" onClick={() => openPanel('mark_goals')}>Check habits</button>
                    <button type="button" className="secondary" onClick={() => openPanel('milestones')}>Check milestones</button>
                </div>
            </section>
        )}
        <ul className="cal-legend" aria-label="Legend">
            <li><i className="cal-key cal-key--done"/>All habits done</li>
            <li><i className="cal-key cal-key--partial"/>Some done</li>
            <li><i className="cal-key cal-key--today"/>Today</li>
            <li><i className="cal-dot cal-dot--milestone"/>Milestone (in its goal's colour)</li>
            <li><i className="cal-dot cal-dot--note"/>Reflection</li>
        </ul>
    </div>);

    function milestoneColorsFor(text: string): string[] {
        const tags: string[] = [];
        const tagRegex = /\*\*@([^*]+)\*\*/g;
        let match: RegExpExecArray | null;
        while ((match = tagRegex.exec(text)) !== null) if (match[1]) tags.push(match[1]);
        const mentionRegex = /@([a-zA-Z0-9_-]+)/g;
        while ((match = mentionRegex.exec(text)) !== null) if (match[1]) tags.push(match[1]);
        const colors = [...new Set(tags)].map((tag) => {
            const cleanTag = tag.trim().toLowerCase();
            const tagNoHyphen = cleanTag.replace(/[-_]+/g, ' ');
            const matchGoal = (g: { name?: string; color?: string }) => {
                const name = (g.name || '').trim().toLowerCase();
                if (!name) return false;
                const nameNoHyphen = name.replace(/[-_]+/g, ' ');
                const slug = name.replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
                return name === cleanTag || slug === cleanTag || nameNoHyphen === cleanTag || nameNoHyphen === tagNoHyphen;
            };
            const goal = visibleRoutineGoals.find(matchGoal) || visibleHabits.find(matchGoal) ||
                visibleLifeGoals.find(matchGoal) || visibleMoneyGoals.find(matchGoal);
            return goal ? (goal.color || 'var(--text-strong)') : null;
        }).filter(Boolean) as string[];
        return colors.length ? colors : ['var(--text-strong)'];
    }
};

export default CalendarPane;
