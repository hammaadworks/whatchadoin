import React, {useEffect, useMemo} from 'react';
import { Video, FileText } from 'lucide-react';
import type {DayMapping, Habit, Routine, RoutineGoal} from '../types/routine';
import type {LifeGoal, MoneyGoal} from '../types/goals';
import type {CalendarSubTab} from '../types/ui';
import {habitMatchesTemplate} from '../utils';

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

    // Open on today: the grid, not just the title, lands on the current day. Later date picks scroll smoothly.
    const didInitialScroll = React.useRef(false);
    useEffect(() => {
        const dateStr = selectedTargetDate || formatDate(new Date());
        const behavior: ScrollBehavior = didInitialScroll.current ? 'smooth' : 'auto';
        let tries = 0;
        let timer: number | undefined;
        const attempt = () => {
            const el = document.getElementById(`calendar-day-${dateStr}`);
            if (el) {
                el.scrollIntoView({behavior, block: 'center'});
                didInitialScroll.current = true;
            } else if (tries++ < 12) {
                timer = window.setTimeout(attempt, 80);
            }
        };
        attempt();
        return () => window.clearTimeout(timer);
    }, [selectedTargetDate]);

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
        const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'long' });
        const defaultTemplateId = activeRoutine?.activeTemplateId || (templates && templates[0]?.id);
        const templateId = (dayMapping && dayName && (dayMapping as any)[dayName]) || defaultTemplateId;

        return visibleHabits.filter((h: any) => habitMatchesTemplate(h, templateId, defaultTemplateId));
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

    return (<div style={{
        display: 'flex', flexDirection: 'column', height: '100%', flex: 1, overflow: 'hidden', minHeight: 0
    }}>
        <div className="calendar-scroll-container" tabIndex={0} role="region" aria-label="Calendar months">
            {months.map((m) => {
                let doneDays = 0;
                let totalDays = 0;

                m.days.forEach(d => {
                    if (d) {
                        const dateStr = formatDate(d);
                        if (isDateInRange(dateStr)) {
                            totalDays++;
                            if (isDateComplete(dateStr)) {
                                doneDays++;
                            }
                        }
                    }
                });

                return (<div key={`${m.year}-${m.month}`} className="calendar-month-card" style={{
                    display: 'flex',
                    flexDirection: 'column',
                    flex: 1
                }}>
                    <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '16px',
                        flexShrink: 0
                    }}>
                        <h2 style={{
                            margin: 0, color: 'var(--text-strong)', fontSize: '18px', fontWeight: 600
                        }}>{m.monthName} {m.year}</h2>
                        {totalDays > 0 && (<div style={{
                            fontSize: '12px',
                            fontWeight: 'bold',
                            color: 'var(--text-secondary)',
                            background: 'color-mix(in srgb, var(--ink) 5%, transparent)',
                            padding: '4px 10px',
                            borderRadius: '12px'
                        }}>
                                        <span
                                            style={{color: doneDays > 0 ? 'var(--accent)' : 'var(--text-strong)'}}>{doneDays}</span> / {totalDays}
                        </div>)}
                    </div>

                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(7, 1fr)',
                        gap: '8px',
                        textAlign: 'center',
                        marginBottom: '8px',
                        flexShrink: 0
                    }}>
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (<div key={day} style={{
                            fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 'bold'
                        }}>
                            {day}
                        </div>))}
                    </div>

                    <div style={{
                        display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px', flex: 1, gridAutoRows: '1fr'
                    }}>
                        {m.days.map((d, dIdx) => {
                            if (!d) return <div key={`empty-${dIdx}`}/>;

                            const dateStr = formatDate(d);
                            const inRange = isDateInRange(dateStr);
                            const isToday = dateStr === formatDate(new Date());
                            const isSelected = selectedTargetDate === dateStr;
                            const completed = isDateComplete(dateStr);

                            const goalsForDay = getGoalsForDateStr(dateStr);
                            const dayLog = activeRoutine.dailyLogs?.[dateStr] || {};
                            const dayProg = (activeRoutine as any).habitProgress?.[dateStr] || {};
                            let completedHabitsCount = 0;
                            let partialHabitsCount = 0;
                            goalsForDay.forEach((g: any) => {
                                if (dayLog[g.id] === true) {
                                    completedHabitsCount++;
                                } else if (dayProg[g.id]?.current > 0) {
                                    partialHabitsCount++;
                                }
                            });
                            const isPartialDay = !completed && (completedHabitsCount > 0 || partialHabitsCount > 0) && goalsForDay.length > 0;

                            const dayExperiences = (activeRoutine as any).habitExperiences?.[dateStr];
                            const hasExperiences = !!(dayExperiences && Object.values(dayExperiences).some((exp: any) => exp && (exp.note || exp.mediaUrl || exp.rating)));
                            const hasMediaExperience = !!(dayExperiences && Object.values(dayExperiences).some((exp: any) => exp && exp.mediaUrl));

                            const dayMilestonesText = milestones[dateStr] || '';
                            const hasMilestone = dayMilestonesText.trim().length > 0;

                            const tags: string[] = [];
                            const tagRegex = /\*\*@([^*]+)\*\*/g;
                            let match: RegExpExecArray | null;
                            while ((match = tagRegex.exec(dayMilestonesText)) !== null) {
                                if (match[1]) tags.push(match[1]);
                            }
                            const mentionRegex = /@([a-zA-Z0-9_-]+)/g;
                            while ((match = mentionRegex.exec(dayMilestonesText)) !== null) {
                                if (match[1]) tags.push(match[1]);
                            }
                            const uniqueTags = [...new Set(tags)];
                            const tagColors = uniqueTags.map(tag => {
                                const cleanTag = tag.trim().toLowerCase();
                                const tagNoHyphen = cleanTag.replace(/[-_]+/g, ' ');
                                const matchGoal = (g: { name?: string; color?: string }) => {
                                    const name = (g.name || '').trim().toLowerCase();
                                    if (!name) return false;
                                    const nameNoHyphen = name.replace(/[-_]+/g, ' ');
                                    const slug = name.replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
                                    return name === cleanTag || slug === cleanTag || nameNoHyphen === cleanTag || nameNoHyphen === tagNoHyphen;
                                };

                                const goal = visibleRoutineGoals?.find(matchGoal) ||
                                             visibleHabits?.find(matchGoal) ||
                                             visibleLifeGoals?.find(matchGoal) ||
                                             visibleMoneyGoals?.find(matchGoal);
                                return goal ? (goal.color || 'var(--text-strong)') : null;
                            }).filter(Boolean) as string[];

                            if (hasMilestone && tagColors.length === 0 && (!isPublicView || dayMilestonesText.toLowerCase().includes('[public]'))) {
                                tagColors.push('var(--text-strong)');
                            }

                            let bg = 'transparent';
                            let borderColor = 'transparent';
                            let textColor = 'var(--text-secondary)';
                            let opacity = 0.2;
                            let shadow = 'none';
                            let fontWeight = 'normal';

                            if (inRange) {
                                opacity = 1;
                                if (completed) {
                                    bg = 'var(--accent)';
                                    borderColor = 'var(--accent)';
                                    textColor = 'var(--on-accent)';
                                    fontWeight = 'bold';
                                    shadow = '0 0 12px color-mix(in srgb, var(--accent) 40%, transparent)';
                                } else if (isToday) {
                                    bg = 'color-mix(in srgb, var(--accent) 15%, transparent)';
                                    borderColor = 'var(--accent)';
                                    textColor = 'var(--accent)';
                                    fontWeight = 'bold';
                                } else if (isPartialDay) {
                                    bg = 'color-mix(in srgb, var(--accent) 8%, transparent)';
                                    borderColor = 'color-mix(in srgb, var(--accent) 50%, transparent)';
                                    textColor = 'var(--text-strong)';
                                } else {
                                    bg = 'color-mix(in srgb, var(--ink) 3%, transparent)';
                                    borderColor = 'var(--panel-border)';
                                    textColor = 'var(--text-strong)';
                                }
                            }

                            if (isSelected) {
                                borderColor = 'var(--text-strong)';
                                if (!completed) {
                                    bg = 'color-mix(in srgb, var(--ink) 10%, transparent)';
                                    textColor = 'var(--text-strong)';
                                }
                            }

                            return (<div
                                key={`day-${d.getDate()}`}
                                id={`calendar-day-${dateStr}`}
                                onClick={() => {
                                    if (inRange) {
                                        const nextDate = isSelected ? null : dateStr;
                                        setSelectedTargetDate(nextDate);
                                        if (setCalendarSubTab) {
                                            setCalendarSubTab('mark_goals');
                                        }
                                        if (onDateSelect && nextDate) {
                                            onDateSelect(nextDate);
                                        }
                                    }
                                }}
                                style={{
                                    padding: '8px 4px',
                                    borderRadius: '8px',
                                    background: bg,
                                    border: `1px solid ${borderColor}`,
                                    color: textColor,
                                    textAlign: 'center',
                                    fontSize: '14px',
                                    fontWeight: fontWeight,
                                    opacity: opacity,
                                    boxShadow: shadow,
                                    cursor: inRange ? 'pointer' : 'default',
                                    position: 'relative',
                                    transition: 'all 0.2s',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    minHeight: '40px'
                                }}
                            >
                                {d.getDate()}
                                {hasExperiences && (
                                    <div
                                        style={{
                                            position: 'absolute',
                                            bottom: '3px',
                                            right: '4px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: hasMediaExperience ? '#38bdf8' : 'var(--accent)',
                                            opacity: 0.9
                                        }}
                                        title={hasMediaExperience ? "Media proof attached" : "Habit reflection logged"}
                                    >
                                        {hasMediaExperience ? <Video size={10} /> : <FileText size={10} />}
                                    </div>
                                )}
                                {isPartialDay && !completed && (
                                    <div
                                        style={{
                                            position: 'absolute',
                                            bottom: '2px',
                                            left: '20%',
                                            right: '20%',
                                            height: '2px',
                                            background: 'var(--accent)',
                                            borderRadius: '2px',
                                            opacity: 0.85
                                        }}
                                        title={`In progress: ${completedHabitsCount}/${goalsForDay.length} habits complete`}
                                    />
                                )}
                                {tagColors.length > 0 && (<div
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (inRange) {
                                            setSelectedTargetDate(dateStr);
                                            if (setCalendarSubTab) setCalendarSubTab('timelog');
                                            if (onDateSelect) onDateSelect(dateStr);
                                        }
                                    }}
                                    style={{
                                        position: 'absolute',
                                        top: 0,
                                        left: 0,
                                        right: 0,
                                        height: '6px',
                                        display: 'flex',
                                        borderTopLeftRadius: '7px',
                                        borderTopRightRadius: '7px',
                                        overflow: 'clip',
                                        cursor: 'pointer',
                                        opacity: completed ? 1 : 0.8,
                                        zIndex: 1
                                    }}
                                    title="View Milestones"
                                >
                                    {tagColors.map((c, i) => (<div key={i} style={{flex: 1, background: c}}/>))}
                                </div>)}
                            </div>);
                        })}
                    </div>
                </div>);
            })}
        </div>
    </div>);
};

export default CalendarPane;
