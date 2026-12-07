import TabBar from './TabBar';
import {useQuickTasks} from '../hooks/useQuickTasks';
import {confirmThen} from './askConfirm';
import {isMilestonePublic, isPublicItem, visibleIn} from '../utils/publicItems';
import {useMilestonesPublic} from '../hooks/useMilestonesPublic';
import {useTimeLogs} from '../hooks/useTimeLogs';
import {summarizeTime} from '../utils/timeLog';
import {ymdLocal, todayYmd} from '../utils/localDate';
import * as React from 'react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useMilestoneEditor} from '../hooks/useMilestoneEditor';
import {
    Activity,
    CheckCircle2,
    ChevronDown,
    Clock,
    ListTodo,
    Maximize2,
    Minimize2,
    PanelRightClose,
    PanelRightOpen,
    PieChart as PieChartIcon,
    Target,
    X
} from 'lucide-react';
import {
    getAllGoalsForMention,
    getGoalColor,
    getEffectiveHabitBlocks,
    syncBundleBlocks,
    getBundleTotalDuration,
    isBundleCompleted,
    getBundleVisibility,
    formatDuration
} from '../utils';
import type { HabitBundle, Routine } from '../types/routine';
import { habitOnTemplate, setHabitsDone } from '../utils/dailyGist';
import HabitList from './habits/HabitList';
import HabitWeeklyPieView from './habits/HabitWeeklyPieView';
import MilestonesView from './habits/MilestonesView';
import TimelogView from './habits/TimelogView';
import BundleModal from './habits/BundleModal';
import HabitFormModal from './habits/HabitFormModal';
import {habitFromForm, habitToForm, newHabitForm, type HabitForm} from '../utils/habitForm';
import MilestoneFormModal from './habits/MilestoneFormModal';
import HabitInfoModal from './habits/HabitInfoModal';
import { addAppEventListener } from '../utils/events';
import { habitMatchesQuery } from '../utils/habitTags';



import type {CalendarSubTab} from '../types/ui';
interface HabitsPaneProps {
    isCalendarTab?: boolean;
    setCalendarSubTab?: (tab: CalendarSubTab) => void;
    isPublicView?: boolean;
    habits: any[];
    setHabits: (h: any[]) => void;
    templates: any[];
    setTemplates: (t: any[]) => void;
    routineGoals: any[];
    lifeGoals: any[];
    activeTemplateId: string | null;
    habitFilterRoutineGoalId: string | null;
    setHabitFilterRoutineGoalId: (id: string | null) => void;
    habitFilterLifeGoalId?: string | null;
    setHabitFilterLifeGoalId?: (id: string | null) => void;
    selectedTargetDate: string | null;
    setSelectedTargetDate: (date: string) => void;
    dailyLogs: any;
    toggleDailyGoal: (date: string, id: string) => void;
    dayMapping: any;
        activeRoutine: any;
    updateActiveRoutine?: (updates: any) => void;
    calendarSubTab?: CalendarSubTab;
    setSubTab?: (tab: CalendarSubTab) => void;
    isRoutineDrawerOpen?: boolean;
    setIsRoutineDrawerOpen?: (open: boolean) => void;
    moneyGoals?: any[];
    milestones?: Record<string, string>;
    setMilestones?: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    isMobileAccordionOpen?: boolean;
    onToggleMobileAccordion?: () => void;
    isPcCollapsed?: boolean;
    onTogglePcCollapse?: () => void;
    isPcExpanded?: boolean;
    onTogglePcExpand?: () => void;
}

export default function HabitsPane({
                                       isPublicView,
                                       habits,
                                       setHabits,
                                       templates,
                                       setTemplates,
                                       routineGoals,
                                       lifeGoals,
                                       moneyGoals,
                                       activeTemplateId,
                                       habitFilterRoutineGoalId,
                                       setHabitFilterRoutineGoalId,
                                       habitFilterLifeGoalId,
                                       setHabitFilterLifeGoalId,
                                       selectedTargetDate,
                                       setSelectedTargetDate,
                                       dailyLogs,
                                       toggleDailyGoal,
                                       dayMapping,
                                                                              activeRoutine,
                                       updateActiveRoutine,
                                       isCalendarTab,
                                       calendarSubTab: calendarSubTabProp,
                                       setCalendarSubTab,
                                       setSubTab,
                                       isRoutineDrawerOpen,
                                       setIsRoutineDrawerOpen,
                                       milestones: passedMilestones,
                                       setMilestones,
                                       isMobileAccordionOpen,
                                       onToggleMobileAccordion,
                                       isPcCollapsed,
                                       onTogglePcCollapse,
                                       isPcExpanded,
                                       onTogglePcExpand
                                   }: HabitsPaneProps) {
    const [habitViewMode, setHabitViewMode] = useState<'list' | 'pie'>('list');
    const [showAllMilestones, setShowAllMilestones] = useState(true);
    const [showHabitModal, setShowHabitModal] = useState(false);
    const [showBundleModal, setShowBundleModal] = useState(false);
    const [editingBundle, setEditingBundle] = useState<HabitBundle | null>(null);
    const [editingHabitId, setEditingHabitId] = useState<any>(null);
    const [habitForm, setHabitForm] = useState<HabitForm>(() => newHabitForm('all'));
    const [searchQuery, setSearchQuery] = useState('');
    const [milestoneSearchQuery, setMilestoneSearchQuery] = useState('');
    const [sortByName, setSortByName] = useState(false);
    const milestonesPublic = useMilestonesPublic();
    const currentMilestones: Record<string, string> = useMemo(() => passedMilestones || activeRoutine?.milestones || {}, [passedMilestones, activeRoutine?.milestones]);
    const [isMobileExpanded, setIsMobileExpanded] = useState(false);
    const isExpanded = isMobileAccordionOpen !== undefined ? isMobileAccordionOpen : isMobileExpanded;
    const toggleExpanded = onToggleMobileAccordion || (() => setIsMobileExpanded(!isMobileExpanded));

    const [localSubTab, setLocalSubTab] = useState<CalendarSubTab>(calendarSubTabProp || 'mark_goals');

    useEffect(() => {
        if (calendarSubTabProp) {
            setLocalSubTab(calendarSubTabProp === 'timelogs' ? 'timelog' : calendarSubTabProp);
        }
    }, [calendarSubTabProp]);

    const rawSubTab = calendarSubTabProp || localSubTab;
    const calendarSubTab = rawSubTab === 'timelogs' ? 'timelog' : rawSubTab;

    const handleTabChange = (tab: CalendarSubTab) => {
        const normalized = tab === 'timelogs' ? 'timelog' : tab;
        setLocalSubTab(normalized);
        if (setCalendarSubTab) setCalendarSubTab(normalized);
        if (setSubTab) setSubTab(normalized);
    };
    
    const [infoHabitId, setInfoHabitId] = useState<string | null>(null);

    const milestoneEditor = useMilestoneEditor({
        milestones: currentMilestones,
        milestonesPublic,
        setMilestones,
        updateActiveRoutine,
        onSaved: (targetDates, isRepeating, dateStr) => {
            // Auto-switch to "All" view if repeating or if any milestone is outside the active routine range
            if (isRepeating) {
                setShowAllMilestones(true);
            } else if (activeRoutine?.start && activeRoutine?.end) {
                const isOutside = targetDates.some(d => d < activeRoutine.start || d > activeRoutine.end);
                if (isOutside) {
                    setShowAllMilestones(true);
                }
            }
            handleTabChange('milestones');
            if (setSelectedTargetDate) setSelectedTargetDate(targetDates[0] || dateStr);
        }
    });
    const openNewMilestone = milestoneEditor.openNew;

    const routinePaneContentRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (routinePaneContentRef.current) {
            routinePaneContentRef.current.scrollTop = 0;
        }
    }, [calendarSubTab]);

    const quickTasks = useQuickTasks();

    const publicFilter = (item: any) => !isPublicView || isPublicItem(item);
    const {allGoals} = getAllGoalsForMention((routineGoals || []).filter(publicFilter), (habits || []).filter(publicFilter), (lifeGoals || []).filter(publicFilter), '', (moneyGoals || []).filter(publicFilter), (quickTasks || []).filter(publicFilter));

    const formatHeaderDate = (dateString: string) => {
        if (!dateString) return '';
        const [y, m, d] = dateString.split('-').map(Number); // local date, not UTC (new Date('YYYY-MM-DD') is UTC midnight)
        const date = new Date(y || 1970, (m || 1) - 1, d || 1);
        const day = date.getDate();
        const month = date.toLocaleString('en-US', {month: 'long'});
        const getOrdinalNum = (n: number) => n + (n > 0 ? (['th', 'st', 'nd', 'rd'][(n > 3 && n < 21) || n % 10 > 3 ? 0 : n % 10] || '') : '');
        return `${getOrdinalNum(day)} ${month}`;
    };

    const effectiveDate = (isCalendarTab && !selectedTargetDate) ? todayYmd() : selectedTargetDate;
    const timelogDate = isCalendarTab ? (selectedTargetDate || todayYmd()) : todayYmd();
    const timeLogs = useTimeLogs();
    const dayTime = useMemo(() => summarizeTime(timeLogs, {from: timelogDate, to: timelogDate, publicOnly: !!isPublicView}), [timeLogs, timelogDate, isPublicView]);

    const currentTemplateId = useMemo(() => {
        if (effectiveDate) {
            const [y, m, d] = (effectiveDate || '').split('-');
            const dateObj = new Date(Number(y), Number(m) - 1, Number(d));
            if (!isNaN(dateObj.getTime())) {
                const dayName = dateObj.toLocaleDateString('en-US', {weekday: 'long'});
                if (dayMapping && dayName && dayMapping[dayName]) {
                    return dayMapping[dayName];
                }
            }
        }
        return activeTemplateId || (templates && templates[0]?.id) || null;
    }, [effectiveDate, dayMapping, activeTemplateId, templates]);

    const openAddHabit = useCallback(() => {
        setEditingHabitId(null);
        setHabitForm(newHabitForm(currentTemplateId || activeTemplateId || (templates && templates[0]?.id) || 'all'));
        setShowHabitModal(true);
    }, [currentTemplateId, activeTemplateId, templates]);

    useEffect(() => {
        const handleFab = () => {
            if (calendarSubTab === 'milestones') {
                openNewMilestone(effectiveDate || ymdLocal(new Date()));
            } else {
                openAddHabit();
            }
        };
        window.addEventListener('fab:add-habits', handleFab);
        return () => window.removeEventListener('fab:add-habits', handleFab);
    }, [calendarSubTab, openAddHabit, effectiveDate, openNewMilestone]);


    const openEditHabit = (goal: any) => {
        setEditingHabitId(goal.id);
        setHabitForm(habitToForm(goal));
        setShowHabitModal(true);
    };

    const duplicateHabit = (goal: any) => {
        const goalName = goal.name || '';
        const tIds: string[] = Array.isArray(goal.templateIds) && goal.templateIds.length > 0
            ? goal.templateIds
            : (goal.templateId ? [goal.templateId] : (currentTemplateId ? [currentTemplateId] : ['all']));
        const newGoal = {
            ...goal,
            name: '0_' + goalName,
            id: 'rg-' + Date.now(),
            startDate: todayYmd(),
            completed: false,
            templateId: tIds.includes('all') ? 'all' : (tIds[0] || 'all'),
            templateIds: tIds
        };
        setHabits([...(habits || []), newGoal]);
    };

    const saveHabit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!habitForm.name.trim()) return;

        const goalData = habitFromForm(habitForm);
        const durationMins = goalData.duration;

        if (editingHabitId) {
            const oldGoal = (habits || []).find(g => g.id === editingHabitId);
            setHabits((habits || []).map(g => g.id === editingHabitId ? {...g, ...goalData} : g));

            if (oldGoal && templates && setTemplates) {
                // blocks take name and colour from the habit (utils/templateBlocks); only a new length is copied to them
                const updatedTemplates = !durationMins ? templates : templates.map(t => ({
                    ...t, blocks: t.blocks.map((b: any) => (b.habitId === editingHabitId ? {...b, duration: durationMins} : b))
                }));
                // bundles hold copies of their habits: rename/resize them there too, then refresh their blocks
                const bundles: HabitBundle[] = activeRoutine?.habitBundles || [];
                const touched = bundles.filter(b => (b.items || []).some(i => i.habitId === editingHabitId));
                if (touched.length && updateActiveRoutine) {
                    const nextBundles = bundles.map(b => touched.includes(b)
                        ? {...b, items: b.items.map(i => i.habitId === editingHabitId ? {...i, name: goalData.name, duration: durationMins || i.duration} : i)}
                        : b);
                    const synced = nextBundles.filter(b => touched.some(t => t.id === b.id))
                        .reduce((tpls, b) => syncBundleBlocks(tpls, b.id, b), updatedTemplates);
                    updateActiveRoutine({habitBundles: nextBundles, templates: synced});
                } else {
                    setTemplates(updatedTemplates);
                }
            }
        } else {
            const newGoal = {
                ...goalData, id: 'rg-' + Date.now(), startDate: goalData.startDate || todayYmd(), completed: false
            };
            setHabits([...(habits || []), newGoal]);
        }
        setShowHabitModal(false);
    };

    const handleDragStart = (e: any, goal: any) => {
        const hexes = getGoalColor(goal, routineGoals, lifeGoals, moneyGoals);

        e.dataTransfer.setData('source', 'sidebar');
        e.dataTransfer.setData('task', goal.name || '');
        e.dataTransfer.setData('desc', goal.desc || '');
        e.dataTransfer.setData('time', goal.time || (typeof goal.duration === 'number' && goal.duration > 0 ? `${goal.duration}m` : '1:15'));
        e.dataTransfer.setData('color', hexes[0] || 'var(--text-strong)');
        e.dataTransfer.setData('habitId', goal.id);
        e.dataTransfer.setData('isPublic', (isPublicItem(goal)) ? 'true' : 'false');
    };

    const habitBundles: HabitBundle[] = activeRoutine?.habitBundles || [];

    const openAddBundle = () => {
        setEditingBundle(null);
        setShowBundleModal(true);
    };

    const openEditBundle = (bundle: HabitBundle) => {
        setEditingBundle(bundle);
        setShowBundleModal(true);
    };

    const handleSaveBundle = (savedBundle: HabitBundle) => {
        const currentBundles = activeRoutine?.habitBundles || [];
        const exists = currentBundles.some((b: HabitBundle) => b.id === savedBundle.id);
        const next = exists
            ? currentBundles.map((b: HabitBundle) => b.id === savedBundle.id ? savedBundle : b)
            : [...currentBundles, savedBundle];

        // bundle blocks on templates carry a copy of the items: refresh them so no day shows the old bundle
        const syncedTemplates = exists && templates ? syncBundleBlocks(templates, savedBundle.id, savedBundle) : undefined;
        if (updateActiveRoutine) {
            updateActiveRoutine(syncedTemplates ? { habitBundles: next, templates: syncedTemplates } : { habitBundles: next });
        }
        setShowBundleModal(false);
        setEditingBundle(null);
    };

    const confirmDeleteBundle = (bundle: HabitBundle) => {
        confirmThen({
            title: 'Delete Habit Bundle',
            message: `Are you sure you want to delete bundle "${bundle.name}"? Your habits stay, and days that use it keep its habits as separate blocks.`,
            isDanger: true,
            onConfirm: () => {
                const currentBundles = activeRoutine?.habitBundles || [];
                const next = currentBundles.filter((b: HabitBundle) => b.id !== bundle.id);
                // its blocks stay on the days as plain habit blocks (no orphan bundle blocks)
                if (updateActiveRoutine) {
                    updateActiveRoutine(templates ? { habitBundles: next, templates: syncBundleBlocks(templates, bundle.id, null) } : { habitBundles: next });
                }
            },
        });
    };

    const toggleBundleCompletion = (bundle: HabitBundle) => {
        if (!bundle || !Array.isArray(bundle.items)) return;
        const isCurrentlyDone = isBundleCompleted(bundle, dailyLogs, effectiveDate, habits);
        const targetDone = !isCurrentlyDone;

        if (effectiveDate) {
            if (updateActiveRoutine && activeRoutine) {
                updateActiveRoutine(setHabitsDone(activeRoutine, effectiveDate, bundle.items.map(i => i.habitId), targetDone));
            }
        } else {
            const updatedHabits = (habits || []).map(h => {
                if (bundle.items.some(i => i.habitId === h.id)) {
                    return { ...h, completed: targetDone };
                }
                return h;
            });
            setHabits(updatedHabits);
        }
    };

    const handleDragStartBundle = (e: any, bundle: HabitBundle) => {
        const totalDuration = getBundleTotalDuration(bundle);
        const vis = getBundleVisibility(bundle, habits);

        e.dataTransfer.setData('source', 'bundle');
        e.dataTransfer.setData('bundlePayload', JSON.stringify(bundle));
        e.dataTransfer.setData('task', bundle.name || '');
        e.dataTransfer.setData('time', `${totalDuration}m`);
        e.dataTransfer.setData('color', bundle.color || (bundle.items && bundle.items[0]?.color) || 'var(--accent)');
        e.dataTransfer.setData('isPublic', vis.isContainerPublic ? 'true' : 'false');
    };

    const checkRoutineAddressed = (goal: any) => {
        if (!templates) return false;

        return templates.some(t => {
            const eff = getEffectiveHabitBlocks(t.blocks || []);
            return eff.some((b: any) => b.habitId === goal.id);
        });
    };

    const confirmDeleteHabit = (id: string, taskName: string) => {
        confirmThen({
            title: 'Delete Habit',
            message: `Are you sure you want to delete "${taskName}"? This will also remove any calendar blocks linked to it.`,
            isDanger: true,
            onConfirm: () => {
                // 1. Delete the goal from the pane
                setHabits((habits || []).filter(g => g.id !== id));

                // 2. Cascade delete blocks from the timeline
                if (templates && setTemplates) {
                    const updatedTemplates = templates.map(t => ({
                        ...t,
                        blocks: (t.blocks || []).map((b: any) => {
                            if (b.isBundle && Array.isArray(b.subBlocks)) {
                                const remainingSubs = b.subBlocks.filter((sub: any) => sub.habitId !== id);
                                if (remainingSubs.length === 0) return null;
                                let offset = 0;
                                const recomputedSubs = remainingSubs.map((sub: any) => {
                                    const updated = { ...sub, startTimeOffset: offset };
                                    offset += (sub.duration || 0);
                                    return updated;
                                });
                                return {
                                    ...b,
                                    subBlocks: recomputedSubs,
                                    duration: offset
                                };
                            }
                            return b.habitId === id ? null : b;
                        }).filter(Boolean)
                    }));
                    setTemplates(updatedTemplates);
                }

                // 3. Cascade update bundles
                const currentBundles: HabitBundle[] = activeRoutine?.habitBundles || [];
                if (currentBundles.some(b => (b.items || []).some(i => i.habitId === id))) {
                    const updatedBundles = currentBundles.map(b => ({
                        ...b,
                        items: (b.items || []).filter(i => i.habitId !== id)
                    })).filter(b => b.items.length > 0);
                    if (updateActiveRoutine) {
                        updateActiveRoutine({ habitBundles: updatedBundles });
                    }
                }

                setShowHabitModal(false);
            },
        });
    };

    const currentTemplate = templates?.find(t => t.id === currentTemplateId);
    const goalCounts: Record<string, number> = {};
    if (currentTemplate) {
        getEffectiveHabitBlocks(currentTemplate.blocks || []).forEach((b: any) => {
            if (b.habitId) {
                goalCounts[b.habitId] = (goalCounts[b.habitId] || 0) + 1;
            }
        });
    }

    const infoHabit = infoHabitId ? (habits || []).find((h: any) => h.id === infoHabitId) : undefined;

    // the routine as this pane sees it (its own templates and day mapping), for the one scheduling rule
    const scheduleRoutine = {...(activeRoutine || {}), templates: templates || [], dayMapping: dayMapping || {}} as Routine;
    const allVisibleHabits = (habits || []).filter(visibleIn(isPublicView));
    const templateFilteredHabits = allVisibleHabits.filter(g =>
        habitOnTemplate(g, scheduleRoutine, currentTemplateId)
    );
    let displayedRoutineGoals: any[] = templateFilteredHabits;

    if (searchQuery) {
        // Search finds EVERY habit, so an extra on an off day can be ticked (an extra fast on Tuesday); those are marked "extra".
        const planned = new Set(templateFilteredHabits.map(g => g.id));
        displayedRoutineGoals = allVisibleHabits.filter(g => habitMatchesQuery(g, searchQuery))
            .map(g => (planned.has(g.id) ? g : {...g, offDay: true}));
    }

    if (habitFilterRoutineGoalId) {
        const routineGoal = routineGoals?.find(sg => sg.id === habitFilterRoutineGoalId);
        if (routineGoal) {
            const txt = (routineGoal.name || '').toLowerCase().trim();
            displayedRoutineGoals = displayedRoutineGoals.filter(g => {
                const rIds = Array.isArray(g.routineGoalIds) ? g.routineGoalIds : (g.routineGoalId ? [g.routineGoalId] : []);
                const gName = (g.name || '').toLowerCase().trim();
                return rIds.includes(habitFilterRoutineGoalId) || (txt && gName === txt) || (txt && g.desc && g.desc.toLowerCase().trim() === txt);
            });
        }
    } else if (habitFilterLifeGoalId) {
        displayedRoutineGoals = displayedRoutineGoals.filter(g => {
            const lIds = Array.isArray(g.lifeGoalIds) ? g.lifeGoalIds : (g.lifeGoalId ? [g.lifeGoalId] : []);
            return lIds.includes(habitFilterLifeGoalId);
        });
    }

    // Chronological by default (his rule 2026-12-06): habits with no block today come first ("sometime in the day"),
    // then by their first block's start time in this template; ties keep the bank order.
    const habitOrderKey: Record<string, number> = {};
    const templateBlocks = getEffectiveHabitBlocks(currentTemplate?.blocks || []);
    displayedRoutineGoals.forEach((g: any) => {
        const times = templateBlocks
            .filter((b: any) => b.habitId === g.id)
            .map((b: any) => b.startTime);
        habitOrderKey[g.id] = times.length ? Math.min(...times) : -1;
    });
    if (sortByName) {
        displayedRoutineGoals.sort((a: any, b: any) => (a.name || '').localeCompare(b.name || ''));
    } else {
        displayedRoutineGoals = displayedRoutineGoals
            .map((g: any, i: number) => ({g, i}))
            .sort((a, b) => habitOrderKey[a.g.id]! - habitOrderKey[b.g.id]! || a.i - b.i)
            .map(({g}) => g);
    }

    const milestoneIsPublic = useCallback((block: string, date: string) => isMilestonePublic(milestonesPublic, date, block), [milestonesPublic]);

    const milestoneDates = useMemo(() => {
        const dates = Object.keys(currentMilestones).filter(d => {
            const text = (currentMilestones[d] || '').trim();
            if (!text) return false;

            // Filter by routine range if not showing all
            if (!showAllMilestones && activeRoutine?.start && activeRoutine?.end) {
                if (d < activeRoutine.start || d > activeRoutine.end) {
                    return false;
                }
            }

            // Filter by search query (matches date or content)
            if (milestoneSearchQuery.trim()) {
                const query = milestoneSearchQuery.toLowerCase().trim();
                const matchesDate = d.toLowerCase().includes(query);
                const matchesContent = text.toLowerCase().includes(query);
                if (!matchesDate && !matchesContent) {
                    return false;
                }
            }

            if (!isPublicView) return true;
            const blocks = text.split('\n\n');
            return blocks.some((b: string) => b.trim() && milestoneIsPublic(b, d));
        });
        dates.sort((a: string, b: string) => new Date(a).getTime() - new Date(b).getTime());
        return dates;
    }, [currentMilestones, showAllMilestones, activeRoutine?.start, activeRoutine?.end, milestoneSearchQuery, isPublicView, milestoneIsPublic]);

    useEffect(() => {
        if (isCalendarTab && calendarSubTab === 'milestones' && effectiveDate) {
            setTimeout(() => {
                const el = document.getElementById(`milestone-block-${effectiveDate}`);
                if (el) {
                    el.scrollIntoView({behavior: 'smooth', block: 'start'});
                }
            }, 100);
        }
    }, [effectiveDate, isCalendarTab, calendarSubTab]);

    useEffect(() => {
        const unsubscribe = addAppEventListener('navigate-to-milestone', () => {
            setLocalSubTab('milestones');
            if (setCalendarSubTab) setCalendarSubTab('milestones');
            if (setSubTab) setSubTab('milestones');
            setShowAllMilestones(true);
            setMilestoneSearchQuery('');
            setIsMobileExpanded(true);
        });
        return unsubscribe;
    }, [setCalendarSubTab, setSubTab]);

    // Parse markdown to render colored tags
    
    return (<aside
        className={`panel pane right-pane ${isExpanded ? '' : 'mobile-collapsed'} ${isRoutineDrawerOpen ? 'drawer-open' : ''} ${isPcCollapsed ? 'pc-collapsed' : ''}`}
        style={{display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden', minHeight: 0}}>
        {isPcCollapsed ? (
            <div
                className="pc-collapsed-rail"
                onClick={() => onTogglePcCollapse && onTogglePcCollapse()}
                title="Expand Habits (Click to expand)"
                role="button"
                tabIndex={0}
            >
                <button
                    type="button"
                    className="pc-rail-expand-btn"
                    onClick={(e) => {
                        e.stopPropagation();
                        if (onTogglePcCollapse) onTogglePcCollapse();
                    }}
                    title="Expand Habits"
                    aria-label="Expand Habits"
                >
                    <PanelRightOpen size={16} />
                </button>
                <div className="pc-rail-badge">
                    <ListTodo size={16} color="var(--accent)" />
                </div>
                <span className="pc-rail-title">Habits</span>
            </div>
        ) : (
            <>
                <div className="panel-header" onClick={toggleExpanded} style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '12px 16px',
                    cursor: 'pointer',
                    borderBottom: isExpanded ? '1px solid var(--panel-border)' : 'none',
                    userSelect: 'none'
                }}>
                    <h2 style={{margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 600, color: 'var(--text-strong)', flex: 1, minWidth: 0}}>
                        {effectiveDate ? (<>
                            <CheckCircle2 size={18} color="var(--accent)" style={{flexShrink: 0}} />
                            <span>{isCalendarTab ? `Habits for ${formatHeaderDate(effectiveDate)}` : `Check ${formatHeaderDate(effectiveDate)}`}</span>
                        </>) : (<>
                            <ListTodo size={18} color="var(--accent)" style={{flexShrink: 0}} />
                            <span>{isCalendarTab ? 'Habits' : 'Routine'}</span>
                        </>)}
                    </h2>
                    <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                        <button
                            type="button"
                            className="mobile-accordion-toggle-btn accordion-icon"
                            onClick={(e) => {
                                e.stopPropagation();
                                toggleExpanded();
                            }}
                            aria-label={isExpanded ? 'Collapse habits pane' : 'Expand habits pane'}
                        >
                            <ChevronDown
                                size={18}
                                color="var(--accent)"
                                style={{
                                    transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                    transition: 'transform 0.25s ease'
                                }}
                            />
                        </button>
                        {onTogglePcExpand && (
                            <button
                                type="button"
                                className="pc-pane-toggle-btn icon-btn"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onTogglePcExpand();
                                }}
                                title={isPcExpanded ? "Compact Habits pane" : "Expand Habits pane (Wide mode)"}
                                aria-label={isPcExpanded ? "Compact Habits pane" : "Expand Habits pane (Wide mode)"}
                                style={isPcExpanded ? {
                                    color: 'var(--accent)',
                                    borderColor: 'var(--accent)',
                                    background: 'color-mix(in srgb, var(--accent) 15%, transparent)'
                                } : undefined}
                            >
                                {isPcExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                            </button>
                        )}
                        {onTogglePcCollapse && (
                            <button
                                type="button"
                                className="pc-pane-toggle-btn icon-btn"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onTogglePcCollapse();
                                }}
                                title="Collapse Habits pane"
                                aria-label="Collapse Habits pane"
                            >
                                <PanelRightClose size={16} />
                            </button>
                        )}
                    </div>
                </div>
        <div ref={routinePaneContentRef} className="routine-pane-content" style={{
            display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0
        }}>
            {isRoutineDrawerOpen && (<div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px',
            }}>
                <h2 style={{margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px'}}>
                    <ListTodo size={20} color="var(--accent)"/>
                    Habits
                </h2>
                <button
                    className="icon-btn"
                    aria-label="Close habits"
                    onClick={() => setIsRoutineDrawerOpen && setIsRoutineDrawerOpen(false)}
                    style={{padding: '8px', background: 'var(--panel-border)', borderRadius: '50%'}}
                >
                    <X size={18}/>
                </button>
            </div>)}
            <TabBar label="Habits view" tabs={[{id: 'mark_goals', label: isCalendarTab ? 'Mark Habits' : 'Habits'}, {id: 'timelog', label: 'Timelog'}, {id: 'milestones', label: 'Milestones'}]}
                    active={calendarSubTab} onSelect={handleTabChange}
                    style={{marginBottom: '16px', borderBottom: '1px solid var(--panel-border)', background: 'transparent'}}/>

            {calendarSubTab === 'mark_goals' && (
                habitViewMode === 'pie' ? (
                    <HabitWeeklyPieView
                        habits={habits}
                        templates={templates}
                        dayMapping={dayMapping}
                        activeTemplateId={activeTemplateId}
                        routineGoals={routineGoals}
                        lifeGoals={lifeGoals}
                        moneyGoals={moneyGoals}
                        isPublicView={isPublicView}
                        isPcExpanded={isPcExpanded}
                        onTogglePcExpand={onTogglePcExpand}
                        onBackToList={() => setHabitViewMode('list')}
                        onCardClick={(habit) => setInfoHabitId(habit.id)}
                    />
                ) : (
                    <HabitList
                        openAddHabit={openAddHabit}
                        isCalendarTab={isCalendarTab || false}
                        searchQuery={searchQuery}
                        setSearchQuery={setSearchQuery}
                        sortByName={sortByName}
                        setSortByName={setSortByName}
                        habitFilterRoutineGoalId={habitFilterRoutineGoalId}
                        setHabitFilterRoutineGoalId={setHabitFilterRoutineGoalId}
                        habitFilterLifeGoalId={habitFilterLifeGoalId}
                        setHabitFilterLifeGoalId={setHabitFilterLifeGoalId}
                        effectiveDate={effectiveDate}
                        dailyLogs={dailyLogs}
                        displayedRoutineGoals={displayedRoutineGoals}
                        habitOrderKey={sortByName ? undefined : habitOrderKey}
                        checkRoutineAddressed={checkRoutineAddressed}
                        routineGoals={routineGoals}
                        lifeGoals={lifeGoals}
                        moneyGoals={moneyGoals || []}
                        currentTemplate={currentTemplate}
                        goalCounts={goalCounts}
                        isRoutineDrawerOpen={isRoutineDrawerOpen}
                        handleDragStart={handleDragStart}
                        toggleDailyGoal={toggleDailyGoal}
                        duplicateHabit={duplicateHabit}
                        openEditHabit={openEditHabit}
                        habits={habits}
                        setHabits={setHabits}
                        onCardClick={(habit) => setInfoHabitId(habit.id)}
                        habitBundles={habitBundles}
                        toggleBundleCompletion={toggleBundleCompletion}
                        openEditBundle={openEditBundle}
                        deleteBundle={confirmDeleteBundle}
                        openAddBundle={openAddBundle}
                        handleDragStartBundle={handleDragStartBundle}
                        isPublicView={isPublicView}
                        updateActiveRoutine={updateActiveRoutine}
                        activeRoutine={activeRoutine}
                        habitProgress={activeRoutine?.habitProgress || {}}
                    />
                )
            )}
{calendarSubTab === 'milestones' && (
    <MilestonesView
        effectiveDate={effectiveDate}
        isCalendarTab={isCalendarTab || false}
        allGoals={allGoals}
        currentMilestones={currentMilestones}
        milestoneDates={milestoneDates}
        isPublicView={isPublicView}
        isMilestonePublic={milestoneIsPublic}
        milestoneSearchQuery={milestoneSearchQuery}
        setMilestoneSearchQuery={setMilestoneSearchQuery}
        setSelectedDate={setSelectedTargetDate}
        openEditMilestone={milestoneEditor.openEdit}
        setEditingMilestoneIdx={milestoneEditor.setEditing}
        setMilestoneForm={milestoneEditor.setForm}
        setShowMilestoneModal={milestoneEditor.setIsOpen}
        showAllMilestones={showAllMilestones}
        setShowAllMilestones={setShowAllMilestones}
    />
)}
{calendarSubTab === 'timelog' && (
    <TimelogView
        timelogDate={timelogDate}
        dayLabel={isCalendarTab ? formatHeaderDate(timelogDate) : `Today, ${formatHeaderDate(timelogDate)}`}
        allGoals={allGoals}
        isPublicView={!!isPublicView}
    />
)}

        </div>

        {/* BOTTOM METRICS: Habit Insights */}
        <div className="pane-footer">
            <div style={{
                display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)'
            }}>
                {(() => {
                    if (calendarSubTab === 'timelog') {
                        return (<>
                            <Clock size={14} color="var(--accent)"/>
                            <span>Logged: {formatDuration(dayTime.totalMinutes)} ({dayTime.entries.length} {dayTime.entries.length === 1 ? 'entry' : 'entries'})</span>
                        </>);
                    }
                    if (calendarSubTab === 'milestones') {
                        const count = milestoneDates.length;
                        return (<>
                            <Target size={14} color="var(--accent)"/>
                            <span>Total Milestones : {count}</span>
                        </>);
                    }

                    if (habitViewMode === 'pie') {
                        const safeTemplates = templates || [];
                        const hasAnyDayMapping = Object.values(dayMapping || {}).some(val =>
                            Boolean(val && safeTemplates.some(t => t.id === val))
                        );
                        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                        const scopedHabits = (habits || []).filter(visibleIn(isPublicView));

                        const weeklyAllocatedCount = scopedHabits.filter(h => {
                            let habitMins = 0;
                            days.forEach((dayName, idx) => {
                                const short = dayName.slice(0, 3);
                                let tId = dayMapping?.[dayName] || dayMapping?.[dayName.toLowerCase()] || dayMapping?.[short] || dayMapping?.[idx] || dayMapping?.[String(idx)];
                                if (!tId && !hasAnyDayMapping) {
                                    tId = activeTemplateId || safeTemplates[0]?.id;
                                }
                                const t = safeTemplates.find(temp => temp.id === tId);
                                if (t && t.blocks) {
                                    t.blocks.forEach((b: any) => {
                                        if (b.habitId === h.id) {
                                            habitMins += (b.duration || 0);
                                        }
                                    });
                                }
                            });
                            return habitMins > 0;
                        }).length;

                        return (<>
                            <PieChartIcon size={14} color="var(--accent)"/>
                            <span>Allocated Habits (Week) : {weeklyAllocatedCount} / {scopedHabits.length}</span>
                        </>);
                    }

                    let allocatedCount = 0;
                    const scopedHabits = (habits || []).filter(visibleIn(isPublicView)).filter(g =>
                        habitOnTemplate(g, scheduleRoutine, currentTemplateId)
                    );
                    if (currentTemplate && currentTemplate.blocks) {
                        allocatedCount = scopedHabits.filter(h => currentTemplate.blocks.some((b: any) => b.name === h.name)).length;
                    }
                    return (<>
                        <Activity size={14} color="var(--accent)"/>
                        <span>Allocated Habits : {allocatedCount} / {scopedHabits.length}</span>
                    </>);
                })()}
            </div>

            {calendarSubTab === 'mark_goals' && (
                <button
                    type="button"
                    onClick={() => setHabitViewMode(prev => prev === 'pie' ? 'list' : 'pie')}
                    className="see-pie-list-btn"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 10px',
                        fontSize: '12px',
                        fontWeight: 500,
                        color: habitViewMode === 'pie' ? 'var(--accent)' : 'var(--text-primary)',
                        background: habitViewMode === 'pie' ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'color-mix(in srgb, var(--ink) 5%, transparent)',
                        border: `1px solid ${habitViewMode === 'pie' ? 'var(--accent)' : 'var(--border)'}`,
                        borderRadius: '6px',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        flexShrink: 0
                    }}
                    title={habitViewMode === 'pie' ? "Switch to standard Habit list" : "Switch to weekly allocation Pie Chart"}
                >
                    {habitViewMode === 'pie' ? (
                        <>
                            <ListTodo size={14} color="var(--accent)" />
                            <span>See List</span>
                        </>
                    ) : (
                        <>
                            <PieChartIcon size={14} color="var(--accent)" />
                            <span>See Pie</span>
                        </>
                    )}
                </button>
            )}
        </div>
        </>
        )}


        <HabitFormModal
            isOpen={showHabitModal}
            onClose={() => setShowHabitModal(false)}
            editingHabitId={editingHabitId}
            form={habitForm}
            setForm={setHabitForm}
            onSave={saveHabit}
            onDelete={() => editingHabitId && confirmDeleteHabit(editingHabitId, habitForm.name)}
            templates={templates || []}
            routineGoals={routineGoals}
            lifeGoals={lifeGoals}
            moneyGoals={moneyGoals}
            routineStart={activeRoutine?.start}
            routineEnd={activeRoutine?.end}
        />

        <MilestoneFormModal editor={milestoneEditor} allGoals={allGoals} routineEnd={activeRoutine?.end}/>

        {infoHabit && (
            <HabitInfoModal
                habit={infoHabit}
                routineGoals={routineGoals}
                lifeGoals={lifeGoals}
                moneyGoals={moneyGoals}
                templates={templates || []}
                currentTemplate={currentTemplate}
                count={goalCounts[infoHabit.id] || 0}
                milestones={currentMilestones}
                activeRoutine={activeRoutine}
                updateActiveRoutine={updateActiveRoutine}
                onClose={() => setInfoHabitId(null)}
                onEdit={() => {
                    setInfoHabitId(null);
                    openEditHabit(infoHabit);
                }}
                onTagClick={t => {
                    setSearchQuery(`#${t}`);
                    setInfoHabitId(null);
                }}
            />
        )}

        {/* Bundle Modal */}
        {showBundleModal && (
            <BundleModal
                isOpen={showBundleModal}
                onClose={() => {
                    setShowBundleModal(false);
                    setEditingBundle(null);
                }}
                bundleToEdit={editingBundle}
                habits={habits || []}
                routineGoals={routineGoals}
                lifeGoals={lifeGoals}
                moneyGoals={moneyGoals}
                onSave={handleSaveBundle}
            />
        )}

        {/* Confirm Modal */}
    </aside>);
}
