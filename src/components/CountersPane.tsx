import {askConfirm} from './askConfirm';
import {randomPresetColor} from '../utils/colors';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAppState } from '../hooks/useAppState';
import {
    Plus,
    Target,
    Hash,
    ChevronDown
} from 'lucide-react';
import type { CounterItem } from '../types/counter';
import FocusClicker from './counters/FocusClicker';
import CounterRow, {type CounterRowActions} from './counters/CounterRow';
import CounterFormModal from './counters/CounterFormModal';
import {BacklogEditModal, ReasonModal, TargetChangeModal} from './counters/CounterModals';
import {PERIOD_WORD, type BacklogEdit, type CounterFormState, type ReasonEntry, type TargetChange} from './counters/counterPaneTypes';
import { parseCounterSteps, formatCounterSteps, counterStepsTotal, counterStepProgress, rebaseSteps, payStepsOwed } from '../utils/counterSteps';
import {startsPublicIn, visibleIn} from '../utils/publicItems';
import {counterInRoutine, counterOnTemplate, counterPeriodActive, counterRoutineIds} from '../utils/counterScope';
import {templateFor} from '../utils/templateDay';
import {placementLabel} from '../utils/dailyGist';
import SearchSortBar from './SearchSortBar';
import { moveItemRelativeTo } from '../hooks/useDragReorder';
import {todayYmd, weekStartFrom} from '../utils/localDate';
import {useTimeLogs} from '../hooks/useTimeLogs';
import {linkedMinutes} from '../utils/timeLog';
import {
    loadCounters,
    saveCounters,
    getTargetForDate,
    updateCounterTarget,
    recordCounterDelta,
    resetCounterDay,
    calculateCounterStats,
    rolledNow,
    measureOf,
    periodEnd,
    periodStart,
    winRule,
    withMeasure,
    withWinRule
} from '../utils/counterStore';

interface CountersPaneProps {
    isPublicView?: boolean;
    /** Opened from a "@Workout" chip in a habit description: open this counter's row and scroll to it. */
    focusCounter?: {id: string; n: number} | null;
}

export default function CountersPane({ isPublicView, focusCounter }: CountersPaneProps) {
    const timeLogs = useTimeLogs();
    /** Minutes of Timelog ranges linked to this counter in the shown period (shown beside the count, never added to it). */
    const timedMinutes = (c: CounterItem, date: string) => {
        const list = isPublicView ? timeLogs.filter(e => e.isPublic) : timeLogs;
        if (c.cadence === 'total') return linkedMinutes(list, c.id, '0000-00-00', '9999-99-99');
        return linkedMinutes(list, c.id, periodStart(c.cadence, date), periodEnd(c.cadence, date));
    };
    const [selectedDate, setSelectedDate] = useState<string>(todayYmd);
    // D107: life counters show in every routine; a routine counter only while its routine is active
    const routines = useAppState(st => st.routines);
    const activeRoutineId = useAppState(st => st.activeRoutineId);
    const activeRoutine = routines.find(r => r.id === activeRoutineId) ?? routines[0];
    /** Does this counter's period on `date` carry a target? (a routine counter off its days: no, counts are extras) */
    const periodActive = useCallback((c: CounterItem, date: string) => counterPeriodActive(c, routines, date), [routines]);
    const [counters, setCounters] = useState<CounterItem[]>(loadCounters);
    // "Week starts on" (D114): weekly counters follow it; re-read them when it changes
    const weekStart = weekStartFrom(useAppState(st => st.settings.weekStart));

    // Search and sort states matching Goals/Habits
    const [searchQuery, setSearchQuery] = useState('');
    const [sortByName, setSortByName] = useState(false);

    // Modal state for Add / Edit Counter definition
    const [showCounterModal, setShowCounterModal] = useState(false);
    const [editingCounter, setEditingCounter] = useState<CounterItem | null>(null);
    const [counterForm, setCounterForm] = useState<CounterFormState>({
        name: '',
        cadence: 'daily',
        targetCount: 100,
        currentCount: 0,
        unit: 'reps',
        step: 1,
        quickSteps: '1, 5, 10, 25',
        color: '#00F5D4',
        notes: '',
        steps: '',
        stepOrder: 'order',
        aim: 'reach',
        measure: 'total',
        backlog: 0,
        isPublic: false,
        routineIds: [],
        templateIds: [],
        startDate: ''
    });

    // Modal state for changing Target with scope prompt
    const [targetChangeModal, setTargetChangeModal] = useState<TargetChange | null>(null);

    // Modal state for directly editing/adjusting Backlog
    const [backlogEditModal, setBacklogEditModal] = useState<BacklogEdit | null>(null);

    // Log with Reason ("When & Why") modal
    const [reasonModal, setReasonModal] = useState<ReasonEntry | null>(null);

    // Focus Fullscreen Clicker state
    const [focusClickerId, setFocusClickerId] = useState<string | null>(null);
    // Any-order umbrellas: the item the clicker counts on
    const [focusItem, setFocusItem] = useState(0);
    /** Opens the clicker; any-order umbrellas land on `itemIndex`, else the first item not done. */
    const openFocusClicker = (counter: CounterItem, itemIndex?: number) => {
        const prog = counter.stepOrder === 'any' ? counterStepProgress(counter, counter.todayCount || 0) : null;
        setFocusItem(itemIndex ?? (prog && !prog.allDone ? prog.index : 0));
        setFocusClickerId(counter.id);
    };
    const clickerCounter = focusClickerId ? counters.find(c => c.id === focusClickerId) ?? null : null;
    // Any-order item whose extra tools (+N, own amount, full screen) are open: `${counterId}:${index}`
    const [itemTools, setItemTools] = useState<string | null>(null);
    const [itemAmount, setItemAmount] = useState('');

    // One row open at a time (its occasional controls), and that row's log history
    const [openCounterId, setOpenCounterId] = useState<string | null>(null);
    const [historyOpenId, setHistoryOpenId] = useState<string | null>(null);
    useEffect(() => {
        if (!focusCounter) return;
        setOpenCounterId(focusCounter.id);
        setHistoryOpenId(null);
        // the pane may still be loading its list: try for about a second
        let tries = 0;
        const timer = setInterval(() => {
            const row = document.querySelector(`[data-counter-id="${CSS.escape(focusCounter.id)}"]`);
            if (row) row.scrollIntoView({block: 'center', behavior: 'smooth'});
            if (row || ++tries >= 10) clearInterval(timer);
        }, 100);
        return () => clearInterval(timer);
    }, [focusCounter]);

    // follows the store: this tab, the assistant, the MCP (file) and the Gist all change counters
    const storedCounters = useAppState(st => st.counters);
    useEffect(() => setCounters(loadCounters()), [storedCounters, weekStart]);

    useEffect(() => {
        // the latest handler (it reads Public Mode and the active routine), not the one from the first render
        const handleFabAdd = () => openAddRef.current('life');
        window.addEventListener('fab:add-counter', handleFabAdd);
        return () => window.removeEventListener('fab:add-counter', handleFabAdd);
    }, []);

    // Midnight rollover timer: checks every 30 seconds so at 12:00 AM counts reset and backlog updates seamlessly
    useEffect(() => {
        const interval = setInterval(() => {
            const today = todayYmd();
            setSelectedDate(current => {
                if (current !== today) {
                    return today;
                }
                return current;
            });
            setCounters(loadCounters());
        }, 30000);

        return () => clearInterval(interval);
    }, []);

    // Trigger haptic feedback if available
    const triggerHaptic = () => {
        if (typeof window !== 'undefined' && 'navigator' in window && navigator.vibrate) {
            try {
                navigator.vibrate(20);
            } catch {
                // Ignore vibration errors
            }
        }
    };

    // Increment / Decrement
    const handleDelta = (counter: CounterItem, amount: number, itemIndex?: number) => {
        triggerHaptic();
        const updated = recordCounterDelta(counters, counter.id, amount, undefined, itemIndex);
        setCounters(updated);
    };

    // Open Reason Modal
    const handleOpenReasonModal = (counter: CounterItem, amount = 1) => {
        setReasonModal({ counter, amount, why: '' });
    };

    const handleSaveReasonDelta = (e: React.FormEvent) => {
        e.preventDefault();
        if (!reasonModal) return;
        triggerHaptic();
        const updated = recordCounterDelta(
            counters,
            reasonModal.counter.id,
            reasonModal.amount,
            reasonModal.why
        );
        setCounters(updated);
        setReasonModal(null);
    };

    // Reset Day
    const handleResetDay = async (counter: CounterItem) => {
        const msg = counter.cadence === 'total'
            ? `Reset ${counter.name} count to 0?`
            : `Reset ${counter.name} count to 0 for${PERIOD_WORD[counter.cadence] ?? ' today'}?`;
        if (await askConfirm({title: 'Reset counter', message: msg, confirmText: 'Reset'})) {
            const updated = resetCounterDay(counters, counter.id);
            setCounters(updated);
        }
    };

    // Delete Counter
    const handleDeleteCounter = async (counterId: string) => {
        if (await askConfirm({title: 'Delete counter', message: 'Delete this counter and its history? This cannot be undone.', confirmText: 'Delete'})) {
            const filtered = counters.filter(c => c.id !== counterId);
            setCounters(filtered);
            saveCounters(filtered);
        }
    };

    // Duplicate Counter
    const handleDuplicateCounter = (counter: CounterItem) => {
        const today = todayYmd();
        const duplicated: CounterItem = {
            ...counter,
            id: `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: `${counter.name} (Copy)`,
            createdAt: Date.now(),
            todayCount: 0,
            backlog: 0,
            lastActiveDate: today,
            todayEvents: [],
            pastDaysCount: 0,
            pastTotalDid: 0
        };
        const updated = [...counters, duplicated];
        setCounters(updated);
        saveCounters(updated);
    };

    // Open Counter Create / Edit Modal
    const handleOpenAddCounter = (scope: 'life' | 'routine' = 'life') => {
        setEditingCounter(null);
        setCounterForm({
            name: '',
            cadence: 'daily',
            targetCount: 100,
            currentCount: 0,
            unit: 'reps',
            step: 1,
            quickSteps: '1, 5, 10, 25',
            color: randomPresetColor(),
            notes: '',
            steps: '',
            stepOrder: 'order',
            aim: 'reach',
            measure: 'total',
            backlog: 0,
            isPublic: startsPublicIn('counter', isPublicView),
            routineIds: scope === 'routine' && activeRoutine ? [activeRoutine.id] : [],
            templateIds: [],
            startDate: todayYmd()
        });
        setShowCounterModal(true);
    };

    const openAddRef = useRef(handleOpenAddCounter);
    openAddRef.current = handleOpenAddCounter;

    const handleOpenEditCounter = (counter: CounterItem) => {
        setEditingCounter(counter);
        setCounterForm({
            name: counter.name,
            cadence: counter.cadence,
            targetCount: counter.cadence === 'total' ? counter.targetCount : getTargetForDate(counter, selectedDate),
            currentCount: counter.todayCount || 0,
            unit: counter.unit || 'reps',
            step: counter.step !== undefined && counter.step > 0 ? counter.step : 1,
            quickSteps: (counter.quickSteps || [1, 5, 10]).join(', '),
            color: counter.color || '#00F5D4',
            notes: counter.notes || '',
            steps: formatCounterSteps(counter.steps),
            stepOrder: counter.stepOrder === 'any' ? 'any' : 'order',
            aim: winRule(counter),
            measure: measureOf(counter),
            backlog: counter.backlog || 0,
            isPublic: !!counter.isPublic,
            routineIds: counterRoutineIds(counter),
            templateIds: (counter.templateIds || []).filter(id => (activeRoutine?.templates || []).some(t => t.id === id)),
            startDate: counter.startDate || ''
        });
        setShowCounterModal(true);
    };

    /**
     * The form's scope and Public switch on a counter. Templates of other routines the counter also serves are kept;
     * the active routine's are replaced by the form's. Empty fields are dropped (absent = life / every day).
     */
    const withFormScope = (c: CounterItem): CounterItem => {
        const own = new Set((activeRoutine?.templates || []).map(t => t.id));
        const mine = new Set(counterForm.routineIds.flatMap(id => (routines.find(r => r.id === id)?.templates || []).map(t => t.id)));
        const kept = (c.templateIds || []).filter(id => !own.has(id));
        const chosen = counterForm.routineIds.includes(activeRoutine?.id ?? '') ? counterForm.templateIds.filter(id => id !== 'all') : [];
        const templateIds = [...new Set([...kept, ...chosen])].filter(id => mine.has(id));
        const out: CounterItem = {...c, isPublic: counterForm.isPublic, routineIds: counterForm.routineIds, templateIds, startDate: counterForm.startDate};
        if (!out.routineIds!.length) delete out.routineIds;
        if (!out.templateIds!.length) delete out.templateIds;
        // never-reset counters have no start day; '' = cleared, kept (not deleted) so a sync merge cannot bring an old date back
        if (out.cadence === 'total') delete out.startDate;
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(out.startDate || '')) { if (c.startDate !== undefined) out.startDate = ''; else delete out.startDate; }
        return out;
    };

    const handleSaveCounterForm = (e: React.FormEvent) => {
        e.preventDefault();
        if (!counterForm.name.trim()) return;

        const parsedQuickSteps = counterForm.quickSteps
            .split(',')
            .map(s => Number(s.trim()))
            .filter(n => !isNaN(n) && n > 0);

        // Named steps ("Alhamdulillah x100"): taps fill each step in turn, so the target is the sum of the step counts.
        const parsedSteps = parseCounterSteps(counterForm.steps);
        const hasSteps = parsedSteps.length > 0;
        const beat = counterForm.aim === 'beat';
        // best/latest items each keep their own entries, so they are counted one by one
        const orderField = hasSteps && (counterForm.stepOrder === 'any' || counterForm.measure !== 'total') ? 'any' as const : undefined;
        /** The aim and how entries count, applied last (a measure switch keeps this period: a count becomes one entry). */
        const withKind = (c: CounterItem) => withWinRule(withMeasure(c, counterForm.measure), counterForm.aim);
        // Editing keeps today's progress per item (any order) or as a running total (in order)
        const rebased = editingCounter && hasSteps ? rebaseSteps(rolledNow(editingCounter), parsedSteps, orderField, false) : null; // the text shows every item's unit
        // A backlog changed in the form moves what the items owe by the same amount, so the umbrella stays their sum
        const stepsField = hasSteps ? (rebased ? payStepsOwed(rebased.steps, (editingCounter!.backlog || 0) - (Number(counterForm.backlog) || 0)) : parsedSteps) : undefined;
        const validatedStep = Number(counterForm.step) > 0 ? Number(counterForm.step) : 1;
        // a beat counter has no fixed target: its bar is its last period
        const validatedTarget = beat ? 0 : hasSteps ? counterStepsTotal(parsedSteps) : Number(counterForm.targetCount) > 0 ? Number(counterForm.targetCount) : 1;

        if (editingCounter) {
            const isTotal = counterForm.cadence === 'total';
            const wasTotal = editingCounter.cadence === 'total';
            const oldTarget = wasTotal ? editingCounter.targetCount : getTargetForDate(editingCounter, selectedDate);
            const targetChanged = validatedTarget !== oldTarget;

            if (!isTotal && !wasTotal && targetChanged && !beat && winRule(editingCounter) !== 'beat') {
                // If target changed on date-bound counter, prompt user with Target Scope Modal
                const baseUpdated: CounterItem = withKind(withFormScope({
                    ...editingCounter,
                    name: counterForm.name.trim(),
                    cadence: counterForm.cadence,
                    unit: counterForm.unit.trim() || undefined,
                    step: validatedStep,
                    quickSteps: parsedQuickSteps.length > 0 ? parsedQuickSteps : [1, 5, 10],
                    color: counterForm.color,
                    notes: counterForm.notes.trim() || undefined,
                    steps: stepsField,
                    stepOrder: orderField,
                    backlog: Number(counterForm.backlog) || 0,
                    ...(rebased ? { todayCount: rebased.todayCount, lastActiveDate: todayYmd() } : {})
                }));
                setShowCounterModal(false);
                setTargetChangeModal({
                    counter: baseUpdated,
                    prevTarget: oldTarget,
                    newTarget: validatedTarget,
                    scope: 'from_today' // Default: Set from today!
                });
                return;
            }

            // Target not changed, direct update
            const updated = counters.map(c => {
                if (c.id === editingCounter.id) {
                    return withKind(withFormScope({
                        ...c,
                        name: counterForm.name.trim(),
                        cadence: counterForm.cadence,
                        // a beat counter keeps its old target untouched (never shown), so switching back restores it
                        targetCount: beat ? c.targetCount : validatedTarget,
                        targetHistory: isTotal ? [] : (c.targetHistory || []),
                        unit: counterForm.unit.trim() || undefined,
                        step: validatedStep,
                        quickSteps: parsedQuickSteps.length > 0 ? parsedQuickSteps : [1, 5, 10],
                        color: counterForm.color,
                        notes: counterForm.notes.trim() || undefined,
                        steps: stepsField,
                        stepOrder: orderField,
                        todayCount: rebased ? rebased.todayCount : isTotal ? (Number(counterForm.currentCount) || 0) : c.todayCount,
                        backlog: isTotal ? 0 : (Number(counterForm.backlog) || 0)
                    }));
                }
                return c;
            });
            setCounters(updated);
            saveCounters(updated);
        } else {
            // New counter
            const isTotal = counterForm.cadence === 'total';
            const todayStr = todayYmd();
            const newCounter: CounterItem = withKind(withFormScope({
                id: `cnt-${Date.now()}`,
                name: counterForm.name.trim(),
                cadence: counterForm.cadence,
                targetCount: validatedTarget,
                unit: counterForm.unit.trim() || undefined,
                step: validatedStep,
                quickSteps: parsedQuickSteps.length > 0 ? parsedQuickSteps : [1, 5, 10],
                color: counterForm.color,
                notes: counterForm.notes.trim() || undefined,
                steps: stepsField,
                stepOrder: orderField,
                createdAt: Date.now(),
                startDate: todayStr,
                backlog: isTotal ? 0 : (Number(counterForm.backlog) || 0),
                todayCount: isTotal ? (Number(counterForm.currentCount) || 0) : 0,
                lastActiveDate: todayStr,
                pastDaysCount: 0,
                pastTotalDid: 0,
                todayEvents: []
            }));
            const updated = [...counters, newCounter];
            setCounters(updated);
            saveCounters(updated);
        }

        setShowCounterModal(false);
    };

    // Open Target Change Modal directly
    const handleOpenChangeTarget = (counter: CounterItem) => {
        const prevTarget = counter.cadence === 'total' ? counter.targetCount : getTargetForDate(counter, selectedDate);
        setTargetChangeModal({
            counter,
            prevTarget,
            newTarget: prevTarget,
            scope: 'from_today'
        });
    };

    // Confirm Target Scope Change
    const handleConfirmTargetChange = () => {
        if (!targetChangeModal) return;
        const { counter, newTarget, scope } = targetChangeModal;

        // Apply any updated metadata first
        const baseList = counters.map(c => c.id === counter.id ? counter : c);

        const updated = updateCounterTarget(
            baseList,
            counter.id,
            newTarget,
            scope,
            selectedDate
        );

        setCounters(updated);
        setTargetChangeModal(null);
    };

    // Open Backlog Edit Modal directly from the card
    const handleOpenEditBacklog = (counter: CounterItem) => {
        const stats = calculateCounterStats(counter, selectedDate, periodActive(counter, selectedDate));
        setBacklogEditModal({
            counter,
            currentBacklog: stats.backlog,
            newBacklog: stats.backlog
        });
    };

    // Save Backlog Edit: adjusts stored counter.backlog so live backlog matches user's desired value
    const handleSaveBacklogEdit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!backlogEditModal) return;
        const { counter, newBacklog } = backlogEditModal;
        const stats = calculateCounterStats(counter, selectedDate, periodActive(counter, selectedDate));
        const difference = Number(newBacklog) - stats.backlog;
        const currentStored = counter.backlog || 0;
        const adjustedStored = currentStored + difference;

        const updated = counters.map(c => {
            if (c.id === counter.id) {
                return {
                    ...c,
                    backlog: adjustedStored,
                    ...(c.steps?.length ? { steps: payStepsOwed(c.steps, -difference) } : {})
                };
            }
            return c;
        });

        setCounters(updated);
        saveCounters(updated);
        setBacklogEditModal(null);
    };

    // Derive filtered and sorted counters matching Goals / Habits design
    const isReorderDisabled = Boolean(searchQuery.trim()) || sortByName;

    // D107 + Public Mode: what this routine shows (life counters, its own routine counters), public ones in Public Mode
    const visibleCounters = useMemo(() => counters.filter(visibleIn(isPublicView)).filter(c => counterInRoutine(c, activeRoutine?.id)),
        [counters, isPublicView, activeRoutine?.id]);
    const shownTemplateId = activeRoutine ? templateFor(activeRoutine, selectedDate)?.id : undefined;
    const onShownDay = useCallback((c: CounterItem) => !activeRoutine || counterOnTemplate(c, activeRoutine, shownTemplateId), [activeRoutine, shownTemplateId]);

    const displayedCounters = useMemo(() => {
        let list = visibleCounters.filter(c => {
            const query = searchQuery.trim().toLowerCase();
            if (!query) return true;
            const nameMatch = (c.name || '').toLowerCase().includes(query);
            const notesMatch = (c.notes || '').toLowerCase().includes(query);
            return nameMatch || notesMatch;
        });
        // D88: counters planned on other templates sit in the fold below; a search lists every counter
        if (!searchQuery.trim()) list = list.filter(onShownDay);

        if (sortByName) {
            list = [...list].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        }

        return list;
    }, [visibleCounters, searchQuery, sortByName, onShownDay]);

    /** D88/D107: this routine's counters planned on other templates, each with its placement chip. */
    const otherCounters = useMemo(() => searchQuery.trim() || !activeRoutine ? [] : visibleCounters.filter(c => !onShownDay(c))
        .map(c => ({counter: c, placement: placementLabel(activeRoutine, tid => counterOnTemplate(c, activeRoutine, tid))})),
        [visibleCounters, searchQuery, activeRoutine, onShownDay]);

    // Handlers for counter reordering
    const handleMoveCounterUp = (counter: CounterItem, idx: number) => {
        if (idx <= 0) return;
        const target = displayedCounters[idx - 1];
        const reordered = moveItemRelativeTo(counters, counter, target, 'before');
        setCounters(reordered);
        saveCounters(reordered);
    };

    const handleMoveCounterDown = (counter: CounterItem, idx: number) => {
        if (idx >= displayedCounters.length - 1) return;
        const target = displayedCounters[idx + 1];
        const reordered = moveItemRelativeTo(counters, counter, target, 'after');
        setCounters(reordered);
        saveCounters(reordered);
    };

    // Calculate Summary stats across all counters for selectedDate
    const overallSummary = useMemo(() => {
        let metCount = 0;
        // only counters with a target on this day (a routine counter off its days has none, so it is neither met nor missed)
        const withTarget = displayedCounters.filter(c => periodActive(c, selectedDate));
        let totalCount = withTarget.length;

        withTarget.forEach(c => {
            const stats = calculateCounterStats(c, selectedDate, true);
            if (stats.isMet) metCount++;
        });

        return { metCount, totalCount };
    }, [displayedCounters, selectedDate, periodActive]);

    const rowActions: CounterRowActions = {
        handleMoveCounterUp, handleMoveCounterDown, setOpenCounterId, setHistoryOpenId, setItemTools, setItemAmount, handleDelta, openFocusClicker,
        handleOpenChangeTarget, handleOpenEditBacklog, handleOpenReasonModal, handleResetDay, handleDuplicateCounter, handleOpenEditCounter, handleDeleteCounter
    };
    /** One counter row; `placement` = it sits in the Other templates fold (D88), not reorderable there. */
    const renderCounterRow = (counter: CounterItem, idx: number, list: CounterItem[], placement?: string) => (
        <CounterRow key={counter.id} counter={counter} idx={idx} list={list} placement={placement} selectedDate={selectedDate} routines={routines}
                    openCounterId={openCounterId} historyOpenId={historyOpenId} itemTools={itemTools} itemAmount={itemAmount}
                    isReorderDisabled={isReorderDisabled} periodActive={periodActive} timedMinutes={timedMinutes} actions={rowActions}/>
    );

    return (
        <div className="counters-pane">
            {/* Top Toolbar: SearchSortBar + Summary + Add Button */}
            <div className="counters-toolbar">
                {/* Left: Search & Alphabetical Sort Bar */}
                <div style={{ flex: 1, minWidth: '220px', maxWidth: '460px' }}>
                    <SearchSortBar
                        searchQuery={searchQuery}
                        setSearchQuery={setSearchQuery}
                        sortByName={sortByName}
                        setSortByName={setSortByName}
                        placeholder="Search counters..."
                        isFilterActive={false}
                    />
                </div>

                {/* Right: Summary pill + Add Counter */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '10px', marginLeft: 'auto', minWidth: 0, maxWidth: '100%' }}>
                    {displayedCounters.length > 0 && (
                        <div style={{
                            fontSize: '12px',
                            fontWeight: '600',
                            padding: '6px 12px',
                            borderRadius: '20px',
                            background: overallSummary.metCount === overallSummary.totalCount && overallSummary.totalCount > 0
                                ? 'color-mix(in srgb, var(--accent) 15%, transparent)'
                                : 'color-mix(in srgb, var(--ink) 5%, transparent)',
                            color: overallSummary.metCount === overallSummary.totalCount && overallSummary.totalCount > 0
                                ? 'var(--accent)'
                                : 'var(--text-secondary)',
                            border: '1px solid var(--panel-border)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            whiteSpace: 'nowrap'
                        }}>
                            <Target size={14} color="var(--accent)" />
                            <span>{overallSummary.metCount} of {overallSummary.totalCount} Targets Met</span>
                        </div>
                    )}

                    <button
                        className="primary counters-add-btn"
                        onClick={() => handleOpenAddCounter('life')}
                        title="A life counter: every day, in every routine"
                    >
                        <Plus size={16} />
                        <span>Life counter</span>
                    </button>
                    {activeRoutine && (
                        <button
                            className="secondary counters-add-btn"
                            onClick={() => handleOpenAddCounter('routine')}
                            title={`A routine counter: only in ${activeRoutine.name}`}
                        >
                            <Plus size={16} />
                            <span>Routine counter</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Main Content Area */}
            <div className="counters-body">
                {counters.length === 0 ? (
                    <div style={{
                        textAlign: 'center',
                        padding: '48px 20px',
                        color: 'var(--text-secondary)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '12px'
                    }}>
                        <Hash size={42} color="var(--accent)" style={{ opacity: 0.6 }} />
                        <h3 style={{ margin: 0, color: 'var(--text-strong)' }}>No Counters Yet</h3>
                        <p style={{ maxWidth: '400px', fontSize: '13px', lineHeight: 1.5 }}>
                            Track daily/weekly routines where what you miss carries over, or plain counters that count up to a target without dates or carry-over.
                        </p>
                        <button className="primary" onClick={() => handleOpenAddCounter('life')} style={{ padding: '8px 18px', borderRadius: '8px' }}>
                            <Plus size={16} /> Create Your First Counter
                        </button>
                    </div>
                ) : displayedCounters.length === 0 && otherCounters.length === 0 ? (
                    <div style={{
                        textAlign: 'center',
                        padding: '40px 20px',
                        color: 'var(--text-secondary)'
                    }}>
                        {searchQuery.trim() ? <>No counters match your search &ldquo;{searchQuery}&rdquo;.</> : isPublicView ? 'No public counters here.' : `No counters in ${activeRoutine?.name || 'this routine'}.`}
                    </div>
                ) : (
                    <div className="counters-list">
                        {displayedCounters.map((counter, idx) => renderCounterRow(counter, idx, displayedCounters))}
                        {otherCounters.length > 0 && (
                            <details className="hairline-fold">
                                <summary>
                                    <span>Other templates · {otherCounters.length}</span>
                                    <ChevronDown size={14} className="routine-archive-chev" aria-hidden="true" />
                                </summary>
                                <div className="hairline-fold-body counters-list">
                                    {otherCounters.map(({counter, placement}, idx) => renderCounterRow(counter, idx, otherCounters.map(o => o.counter), placement))}
                                </div>
                            </details>
                        )}
                    </div>
                )}
            </div>

            <CounterFormModal isOpen={showCounterModal} editingCounter={editingCounter} counterForm={counterForm} setCounterForm={setCounterForm}
                              onSubmit={handleSaveCounterForm} onClose={() => setShowCounterModal(false)} onDuplicate={handleDuplicateCounter}
                              routines={routines} activeRoutine={activeRoutine} weekStart={weekStart}/>

            <TargetChangeModal targetChangeModal={targetChangeModal} setTargetChangeModal={setTargetChangeModal} selectedDate={selectedDate} onConfirm={handleConfirmTargetChange}/>

            <BacklogEditModal backlogEditModal={backlogEditModal} setBacklogEditModal={setBacklogEditModal} onSubmit={handleSaveBacklogEdit}/>

            <ReasonModal reasonModal={reasonModal} setReasonModal={setReasonModal} onSubmit={handleSaveReasonDelta}/>

            {/* Full-screen clicker: follows the live counter, so changes from the MCP or the assistant show at once */}
            {clickerCounter && (
                <FocusClicker counter={clickerCounter} date={selectedDate} periodActive={periodActive(clickerCounter, selectedDate)}
                              itemIndex={focusItem} onItemChange={setFocusItem}
                              onDelta={(n, i) => handleDelta(clickerCounter, n, i)} onClose={() => setFocusClickerId(null)}/>
            )}
        </div>
    );
}
