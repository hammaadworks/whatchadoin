import {askConfirm} from './askConfirm';
import {randomPresetColor} from '../utils/colors';
import ColorSwatchPicker from './ColorSwatchPicker';
import {createPortal} from 'react-dom';
import {getAppRoot} from '../hooks/useContainerWidth';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAppState } from '../hooks/useAppState';
import {
    Plus,
    Minus,
    CheckCircle2,
    Target,
    Clock,
    Pencil,
    Trash2,
    X,
    Maximize2,
    RotateCcw,
    MessageSquare,
    Hash,
    Copy,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    MoreHorizontal,
    CalendarRange,
    Globe
} from 'lucide-react';
import type { CounterItem, CounterCadence, CounterMeasure } from '../types/counter';
import {CounterLogForm} from './CounterLog';
import {beatExplainer, beatLine, itemBarText, logLabel} from '../utils/counterCopy';
import ClipText from './ClipText';
import { parseCounterSteps, formatCounterSteps, counterStepsTotal, counterStepProgress, rebaseSteps, stepCarried, stepUnit, payStepsOwed } from '../utils/counterSteps';
import BaseModal from './BaseModal';
import TemplatePicker from './TemplatePicker';
import {PublicSwitch} from './PublicSwitch';
import {startsPublicIn, visibleIn} from '../utils/publicItems';
import {counterInRoutine, counterOnTemplate, counterPeriodActive, counterRoutineIds, counterStartsLater, isLifeCounter} from '../utils/counterScope';
import {templateFor} from '../utils/templateDay';
import {placementLabel} from '../utils/dailyGist';
import SearchSortBar from './SearchSortBar';
import OrderControls from './OrderControls';
import { moveItemRelativeTo } from '../hooks/useDragReorder';
import {formatDay, todayYmd, weekStartFrom} from '../utils/localDate';
import {WEEKDAY_NAMES} from '../tools/settings';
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
    beatStatus,
    carriesOver,
    itemValues,
    measureOf,
    periodEnd,
    periodStart,
    winRule,
    withMeasure,
    withWinRule,
    type WinRule
} from '../utils/counterStore';

interface CountersPaneProps {
    isPublicView?: boolean;
    /** Opened from a "@Workout" chip in a habit description: open this counter's row and scroll to it. */
    focusCounter?: {id: string; n: number} | null;
}

const PERIOD_NOUN: Record<CounterCadence, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', total: '' };
const CADENCE_LABEL: Partial<Record<CounterCadence, string>> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
const PERIOD_WORD: Partial<Record<CounterCadence, string>> = { daily: ' today', weekly: ' this week', monthly: ' this month', yearly: ' this year' };

/** A small set of choice cards (a radiogroup): bold name and a plain hint. Stacked = one per line. */
function ChoiceCards<T extends string>({label, value, options, onChange, stacked, hideLabel}: {
    label: string; value: T; options: [T, string, string][]; onChange: (v: T) => void; stacked?: boolean; hideLabel?: boolean;
}) {
    return (
        <div>
            {!hideLabel && <span className="form-label form-label--tight form-label--bold">{label}</span>}
            <div role="radiogroup" aria-label={label} className={`choice-cards${stacked ? ' is-stacked' : ''}`}>
                {options.map(([val, name, hint]) => (
                    <button key={val} type="button" role="radio" aria-checked={value === val}
                            className={`choice-card ${value === val ? 'primary' : 'secondary'}`}
                            onClick={() => onChange(val)}>
                        <strong>{name}</strong>
                        <span className="choice-card-hint">{hint}</span>
                    </button>
                ))}
            </div>
        </div>
    );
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
    const [counterForm, setCounterForm] = useState<{
        name: string;
        cadence: CounterCadence;
        targetCount: number;
        currentCount: number;
        unit: string;
        step: number;
        quickSteps: string;
        color: string;
        notes: string;
        steps: string;
        stepOrder: 'order' | 'any';
        /** what counts as winning: reach a target, stay under a limit, beat my last one */
        aim: WinRule;
        /** how entries count: add up, keep my best, keep my latest */
        measure: CounterMeasure;
        backlog: number;
        isPublic: boolean;
        /** D107: [] = life counter */
        routineIds: string[];
        /** the active routine's chosen templates; [] = every day */
        templateIds: string[];
        /** "Starts on" (YYYY-MM-DD): days before it add no target; '' = every day */
        startDate: string;
    }>({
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
    const [targetChangeModal, setTargetChangeModal] = useState<{
        counter: CounterItem;
        prevTarget: number;
        newTarget: number;
        scope: 'from_today' | 'all';
    } | null>(null);

    // Modal state for directly editing/adjusting Backlog
    const [backlogEditModal, setBacklogEditModal] = useState<{
        counter: CounterItem;
        currentBacklog: number;
        newBacklog: number;
    } | null>(null);

    // Log with Reason ("When & Why") modal
    const [reasonModal, setReasonModal] = useState<{
        counter: CounterItem;
        amount: number;
        why: string;
    } | null>(null);

    // Focus Fullscreen Clicker state
    const [focusClickerCounter, setFocusClickerCounter] = useState<CounterItem | null>(null);
    // Any-order umbrellas: the item the clicker counts on
    const [focusItem, setFocusItem] = useState(0);
    /** Opens the clicker; any-order umbrellas land on `itemIndex`, else the first item not done. */
    const openFocusClicker = (counter: CounterItem, itemIndex?: number) => {
        const prog = counter.stepOrder === 'any' ? counterStepProgress(counter, counter.todayCount || 0) : null;
        setFocusItem(itemIndex ?? (prog && !prog.allDone ? prog.index : 0));
        setFocusClickerCounter(counter);
    };
    // Any-order item whose extra tools (+N, own amount, full screen) are open: `${counterId}:${index}`
    const [itemTools, setItemTools] = useState<string | null>(null);
    const [itemAmount, setItemAmount] = useState('');
    // Escape closes the clicker wherever focus is (the overlay may not hold focus on open).
    useEffect(() => {
        if (!focusClickerCounter) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFocusClickerCounter(null); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [focusClickerCounter]);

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
        // If focus clicker is open for this counter, update it
        if (focusClickerCounter && focusClickerCounter.id === counter.id) {
            const updatedActive = updated.find(c => c.id === counter.id);
            if (updatedActive) setFocusClickerCounter(updatedActive);
        }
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

    /** One counter row; `placement` = it sits in the Other templates fold (D88), not reorderable there. */
    const renderCounterRow = (counter: CounterItem, idx: number, list: CounterItem[], placement?: string) => {
                            const stats = calculateCounterStats(counter, selectedDate, periodActive(counter, selectedDate));
                            const hexColor = counter.color || '#00F5D4';
                            const startsOn = counterStartsLater(counter, selectedDate);
                            const isOpen = openCounterId === counter.id;
                            const isHistoryOpen = isOpen && historyOpenId === counter.id;
                            const unit = counter.unit || 'reps';
                            const step = counter.step || 1;
                            const hasTarget = stats.todayTarget > 0;
                            const cadenceLabel = CADENCE_LABEL[counter.cadence] ?? null;
                            const periodWord = PERIOD_WORD[counter.cadence] ?? '';
                            // his ask 2026-12-13: beat my last one (a bar instead of a target), best/latest entries (a Log box)
                            const rule = winRule(counter);
                            const beat = rule === 'beat';
                            const measure = measureOf(counter);
                            const logs = measure !== 'total';
                            const beatInfo = beat ? beatStatus(counter) : null;
                            const moreId = `counter-more-${counter.id}`;
                            const steps = parseCounterSteps(counter.steps);
                            const hasSteps = steps.length > 0;
                            const stepProg = hasSteps ? counterStepProgress(counter, stats.todayCount) : null;
                            const nextStep = stepProg && !stepProg.allDone ? stepProg.name : null;
                            const hasStepCounts = steps.some(s => s.target > 1);
                            const anyOrder = hasSteps && counter.stepOrder === 'any';
                            const values = hasSteps && (logs || beat) ? itemValues(counter) : null;
                            // Any-order items are counted per item for today only
                            const isToday = selectedDate === todayYmd() || counter.cadence !== 'daily';

                            return (
                                <div
                                    key={counter.id}
                                    data-counter-id={counter.id}
                                    className={`counter-row${stats.isMet ? ' is-met' : ''}${rule === 'under' ? ' is-negative' : ''}${isOpen ? ' is-open' : ''}`}
                                    style={{ '--counter-color': hexColor } as React.CSSProperties}
                                >
                                    <div className="counter-row-main">
                                        <OrderControls
                                            canMoveUp={idx > 0}
                                            canMoveDown={idx < list.length - 1}
                                            onMoveUp={() => handleMoveCounterUp(counter, idx)}
                                            onMoveDown={() => handleMoveCounterDown(counter, idx)}
                                            disabled={isReorderDisabled || !!placement}
                                        />

                                        {/* Tapping the row opens the occasional controls in place */}
                                        <button
                                            type="button"
                                            className="counter-row-toggle"
                                            aria-expanded={isOpen}
                                            aria-controls={moreId}
                                            onClick={(e) => {
                                                const row = e.currentTarget.closest('.counter-row');
                                                setOpenCounterId(isOpen ? null : counter.id);
                                                setHistoryOpenId(null);
                                                if (!isOpen && row) {
                                                    requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
                                                }
                                            }}
                                        >
                                            <span className="counter-row-title">
                                                <span className="counter-row-dot" aria-hidden="true" />
                                                <span className="counter-row-name">{counter.name}</span>
                                                {rule === 'under' && <span className="counter-row-limit">Limit</span>}
                                                {/* one chip, so a narrow pane keeps the name: "Weekly · best · beat last" */}
                                                {(cadenceLabel || beat || logs) && (
                                                    <span className="counter-row-cadence">
                                                        {[cadenceLabel, logs ? measure : null, beat ? 'beat last' : null].filter(Boolean).join(' · ')}
                                                    </span>
                                                )}
                                                {placement && <span className="placement-chip" title={`Planned on ${placement}; a count here is an extra`}>{placement}</span>}
                                                {startsOn && <span className="placement-chip" title="No target before its start day; a count before it is an extra">Starts {formatDay(startsOn, selectedDate)}</span>}
                                                <span className="habit-facts">
                                                    {[
                                                        {on: !isLifeCounter(counter), Icon: CalendarRange, yes: `Routine counter: only in ${routines.filter(r => counterRoutineIds(counter).includes(r.id)).map(r => r.name).join(', ')}`, no: 'Life counter: every day, in every routine'},
                                                        {on: !!counter.isPublic, Icon: Globe, yes: 'Public: shown in Public view', no: 'Private'},
                                                    ].map(({on, Icon, yes, no}) => (
                                                        <span key={no} className="habit-fact" data-on={on ? 'true' : undefined} role="img" aria-label={on ? yes.split(':')[0] : no} title={on ? yes : no}>
                                                            <Icon size={11}/>
                                                        </span>
                                                    ))}
                                                </span>
                                                <span className="counter-row-value">
                                                    {stats.isMet && (hasTarget || beat) && <CheckCircle2 size={13} aria-label={beat ? 'Beat the last one' : 'Target met'} />}
                                                    {/* items of a beat or best counter each have their own value; the line below says how many beat their bar */}
                                                    {!(hasSteps && values) && <><strong>{stats.todayCount}</strong>{hasTarget ? ` / ${stats.todayTarget}` : ''} {unit}</>}
                                                    {timedMinutes(counter, selectedDate) > 0 && (
                                                        <span className="counter-linked" title="Time ranges linked in the Timelog (not added to the count)">
                                                            {' '}· {timedMinutes(counter, selectedDate)} min timed
                                                        </span>
                                                    )}
                                                </span>
                                            </span>
                                            {beat && <span className="counter-row-next counter-beat-line">{beatLine(counter)}</span>}
                                            {hasSteps && !beat && (
                                                <span className={`counter-row-next${nextStep ? '' : ' is-done'}`}>
                                                    {anyOrder && stepProg
                                                        ? (stepProg.allDone
                                                            ? <>All {steps.length} done{periodWord}</>
                                                            : <><strong className="counter-row-next-fixed">{stepProg.finished} of {steps.length}</strong> done<span className="counter-row-next-of counter-row-next-rest">next: <ClipText text={nextStep!} still/> {stepProg.done}/{stepProg.target}</span></>)
                                                        : stepProg && nextStep
                                                        ? <>
                                                            <strong><ClipText text={nextStep} still/></strong>
                                                            {stepProg.target > 1 && <span className="counter-row-next-count">{stepProg.done} / {stepProg.target}</span>}
                                                            <span className="counter-row-next-of">step {stepProg.index + 1} of {steps.length}</span>
                                                        </>
                                                        : <>All {steps.length} done{periodWord}</>}
                                                </span>
                                            )}
                                            {(hasTarget || (beatInfo?.bar && !hasSteps)) && (
                                                <span className="counter-row-bar" aria-hidden="true">
                                                    <span style={{ width: `${Math.min(100, stats.percentage)}%` }} />
                                                </span>
                                            )}
                                        </button>

                                        {anyOrder ? (
                                        <button
                                            type="button"
                                            className="counter-step-btn"
                                            onClick={() => setOpenCounterId(isOpen ? null : counter.id)}
                                            aria-expanded={isOpen}
                                            aria-controls={moreId}
                                            aria-label={isOpen ? `Close ${counter.name} items` : `Open ${counter.name} items to count them`}
                                        >
                                            <ChevronDown size={18} aria-hidden="true" style={{ transform: isOpen ? 'rotate(180deg)' : undefined, transition: 'transform var(--dur-fast) var(--ease-out)' }} />
                                        </button>
                                        ) : logs ? (
                                        // a best/latest entry is a number to type (a set, a weigh-in), so this opens the Log box
                                        <button
                                            type="button"
                                            className="counter-step-btn"
                                            onClick={() => { setOpenCounterId(counter.id); setHistoryOpenId(null); }}
                                            aria-expanded={isOpen}
                                            aria-controls={moreId}
                                            aria-label={`Log ${counter.name}`}
                                        >
                                            Log
                                        </button>
                                        ) : (
                                        <button
                                            type="button"
                                            className="counter-step-btn"
                                            onClick={() => handleDelta(counter, step)}
                                            aria-label={nextStep ? `Add ${step} to ${nextStep}` : `Add ${step} ${unit} to ${counter.name}`}
                                        >
                                            {hasSteps && !hasStepCounts ? <CheckCircle2 size={18} aria-hidden="true" /> : <>+{step}</>}
                                        </button>
                                        )}
                                    </div>

                                    {isOpen && (
                                        <div className="counter-row-more" id={moreId}>
                                            {/* Status, target and pacing */}
                                            <div className="counter-more-facts">
                                                {beat ? (
                                                    <span>
                                                        <strong className={beatInfo!.met ? 'counter-more-met' : undefined}>{beatInfo!.met ? 'Beaten' : beatInfo!.first ? 'Setting your bar' : 'Not beaten yet'}</strong>
                                                        {' · '}{beatExplainer(counter.cadence)}
                                                    </span>
                                                ) : (<>
                                                <span>
                                                    {measure === 'best' ? 'Best' : measure === 'latest' ? 'Latest' : 'Logged'}{' '}
                                                    {counter.cadence === 'total'
                                                        ? 'so far'
                                                        : counter.cadence === 'daily'
                                                            ? `on ${formatDay(selectedDate)}`
                                                            : periodWord.trim()}
                                                    {hasTarget && (stats.isMet
                                                        ? <> · <strong className="counter-more-met">{rule === 'under' ? 'under the limit' : 'target met'}</strong></>
                                                        : rule === 'under'
                                                            ? <> · <strong>{Math.round((stats.todayCount - stats.todayTarget) * 10000) / 10000}</strong> over</>
                                                            : <> · <strong>{stats.remainingToday}</strong> to go ({stats.percentage}%)</>)}
                                                </span>
                                                <span className="counter-more-fact">
                                                    {rule === 'under' ? 'Limit' : 'Target'}{counter.cadence === 'total' ? '' : ` per ${PERIOD_NOUN[counter.cadence]}`}: <strong>{stats.todayTarget}</strong> {unit}
                                                    {counter.cadence !== 'daily' && stats.dailyPace ? <> (~{stats.dailyPace}/day)</> : null}
                                                    <button type="button" className="counter-link" onClick={() => handleOpenChangeTarget(counter)}>
                                                        Change
                                                    </button>
                                                </span>
                                                </>)}
                                                {logs && !hasSteps && (counter.entries?.length || 0) > 0 && (
                                                    <span className="counter-more-fact">Entries: {counter.entries!.join(', ')}</span>
                                                )}
                                                {counter.cadence !== 'total' && carriesOver(counter) && (
                                                    <span className="counter-more-fact">
                                                        Carried over:{' '}
                                                        <strong style={{ color: stats.backlog > 0 ? 'var(--due)' : 'var(--accent)' }}>
                                                            {stats.backlog > 0 ? `+${stats.backlog}` : stats.backlog}
                                                        </strong>
                                                        <button type="button" className="counter-link" onClick={() => handleOpenEditBacklog(counter)}>
                                                            Adjust
                                                        </button>
                                                    </span>
                                                )}
                                                {counter.notes && <span className="counter-more-notes">{counter.notes}</span>}
                                            </div>

                                            {hasSteps && (
                                                <ol className="counter-steps" aria-label={`${counter.name} steps`}>
                                                    {steps.map((s, i) => {
                                                        const did = stepProg?.perStep[i] ?? 0;
                                                        // a beat item is done when it beat its own bar; a best/latest item shows its own value
                                                        const own = values ? values[i] ?? 0 : did;
                                                        const bi = beatInfo?.items?.[i];
                                                        const isDone = bi ? bi.beaten : did >= s.target;
                                                        const carried = stepCarried(s, did);
                                                        const state = isDone ? 'is-done' : !beat && i === stepProg?.index ? 'is-next' : '';
                                                        const lastEntry = s.entries?.[s.entries.length - 1];
                                                        const ownUnit = s.unit ? ` ${s.unit}` : ''; // an item's own unit (Dead hang: sec); the counter's is implied
                                                        const toolsKey = `${counter.id}:${i}`;
                                                        const toolsOpen = anyOrder && isToday && itemTools === toolsKey;
                                                        const itemStep = s.step || 1;
                                                        const amount = Number(itemAmount);
                                                        const addAmount = () => {
                                                            if (!Number.isFinite(amount) || amount === 0) return;
                                                            handleDelta(counter, amount, i);
                                                            setItemAmount('');
                                                        };
                                                        return (
                                                            <li key={`${i}-${s.name}`} className={`counter-step ${state}${toolsOpen ? ' has-tools' : ''}${logs && isToday ? ' has-log' : ''}`}>
                                                                <span className="counter-step-mark" aria-hidden="true">
                                                                    {isDone ? <CheckCircle2 size={14} /> : i + 1}
                                                                </span>
                                                                <span className="counter-step-label"><ClipText text={s.name}/></span>
                                                                {values
                                                                    ? <span className="counter-step-count">
                                                                        {logs ? `${measure} ${own}` : own}{!bi && s.target > 1 ? ` / ${s.target}` : ''}{ownUnit}
                                                                        {bi && itemBarText(bi.bar, bi.record, bi.newRecord)}
                                                                    </span>
                                                                    : s.target > 1 && <span className="counter-step-count">{did} / {s.target}{ownUnit}{carried > 0 && <> · {carried} carried over</>}</span>}
                                                                {isDone && <span className="sr-only">{bi ? ' (beat its bar)' : ' (done)'}</span>}
                                                                {logs && isToday && (
                                                                    <CounterLogForm label={logLabel(counter)} what={s.name} unit={stepUnit(s, unit)} placeholder={s.step || counter.step}
                                                                                    last={lastEntry} onLog={v => handleDelta(counter, v, i)} showLabel={false}/>
                                                                )}
                                                                {!logs && anyOrder && isToday && (
                                                                    <span className="counter-step-actions">
                                                                        <button type="button" className="secondary counter-step-minus" disabled={did <= 0}
                                                                            onClick={() => handleDelta(counter, -itemStep, i)}
                                                                            aria-label={`Minus ${itemStep} ${s.name}`}>
                                                                            <Minus size={14} aria-hidden="true" />
                                                                        </button>
                                                                        <button type="button" className="secondary counter-step-plus"
                                                                            onClick={() => handleDelta(counter, itemStep, i)}
                                                                            aria-label={`Add ${itemStep} ${s.name}`}>
                                                                            +{itemStep}
                                                                        </button>
                                                                        <button type="button" className="secondary counter-step-minus"
                                                                            aria-expanded={toolsOpen}
                                                                            aria-label={`More for ${s.name}: add any amount, full screen`}
                                                                            onClick={() => { setItemTools(toolsOpen ? null : toolsKey); setItemAmount(''); }}>
                                                                            <MoreHorizontal size={16} aria-hidden="true" />
                                                                        </button>
                                                                    </span>
                                                                )}
                                                                {toolsOpen && (
                                                                    <span className="counter-step-tools">
                                                                        {(counter.quickSteps || [1, 5, 10]).filter(q => q !== itemStep).map(q => (
                                                                            <button key={q} type="button" className="secondary counter-step-plus"
                                                                                onClick={() => handleDelta(counter, q, i)}
                                                                                aria-label={`Add ${q} ${s.name}`}>
                                                                                +{q}
                                                                            </button>
                                                                        ))}
                                                                        <form className="counter-step-amount" onSubmit={e => { e.preventDefault(); addAmount(); }}>
                                                                            <input type="number" inputMode="decimal" step="any" value={itemAmount} placeholder="Amount"
                                                                                aria-label={`Amount to add to ${s.name} (negative takes off)`}
                                                                                onChange={e => setItemAmount(e.target.value)} />
                                                                            <button type="submit" className="primary counter-step-plus" disabled={!Number.isFinite(amount) || amount === 0}>Add</button>
                                                                        </form>
                                                                        <button type="button" className="secondary counter-step-plus counter-step-focus"
                                                                            onClick={() => openFocusClicker(counter, i)}
                                                                            aria-label={`Full screen for ${s.name}`}>
                                                                            <Maximize2 size={14} aria-hidden="true" /> Full screen
                                                                        </button>
                                                                    </span>
                                                                )}
                                                            </li>
                                                        );
                                                    })}
                                                </ol>
                                            )}

                                            {/* A best/latest counter logs one entry at a time: "Log a set: [ 8 ] reps" */}
                                            {logs && !hasSteps && (
                                                <CounterLogForm label={logLabel(counter)} what={counter.name} unit={unit} placeholder={counter.step}
                                                                last={counter.entries?.[counter.entries.length - 1]} onLog={v => handleDelta(counter, v)}/>
                                            )}
                                            {/* Quick play controls (any-order umbrellas count on each item instead) */}
                                            {!anyOrder && !logs && <div className="counter-btn-row">
                                                <button
                                                    type="button"
                                                    className="secondary counter-icon-step"
                                                    onClick={() => handleDelta(counter, -step)}
                                                    disabled={stats.todayCount <= 0}
                                                    title={`Minus ${step}`}
                                                    aria-label={`Minus ${step}`}
                                                >
                                                    <Minus size={15} />
                                                </button>
                                                {/* Steps of 1 move one named step at a time, so no +5/+10 jumps there */}
                                                {(!hasSteps || hasStepCounts) && (counter.quickSteps || [1, 5, 10]).map(qs => (
                                                    <button
                                                        key={qs}
                                                        type="button"
                                                        className="secondary counter-quick-step"
                                                        onClick={() => handleDelta(counter, qs)}
                                                    >
                                                        +{qs}
                                                    </button>
                                                ))}
                                                <button
                                                    type="button"
                                                    className="secondary counter-icon-step counter-reason-btn"
                                                    onClick={() => handleOpenReasonModal(counter, step)}
                                                    title="Add with a reason (when and why)"
                                                    aria-label="Add with a reason"
                                                >
                                                    <MessageSquare size={15} />
                                                </button>
                                            </div>}

                                            {/* Occasional actions */}
                                            <div className="counter-more-actions">
                                                <button
                                                    type="button"
                                                    className="counter-link counter-logs-btn"
                                                    aria-expanded={isHistoryOpen}
                                                    onClick={() => setHistoryOpenId(isHistoryOpen ? null : counter.id)}
                                                >
                                                    <Clock size={13} />
                                                    {stats.events.length} {stats.events.length === 1 ? 'log' : 'logs'}{periodWord}
                                                    <ChevronDown size={13} className={isHistoryOpen ? 'is-flipped' : ''} />
                                                </button>
                                                <span className="counter-more-icons">
                                                    {/* the clicker taps +N; a best/latest entry is typed in the Log box instead */}
                                                    {!logs && <button type="button" className="icon-btn" aria-label="Focus fullscreen clicker" title="Focus clicker" onClick={() => openFocusClicker(counter)}>
                                                        <Maximize2 size={15} />
                                                    </button>}
                                                    <button
                                                        type="button"
                                                        className="icon-btn"
                                                        aria-label={counter.cadence === 'total' ? 'Reset count to 0' : 'Reset period count to 0'}
                                                        title={counter.cadence === 'total' ? 'Reset count to 0' : 'Reset period count to 0'}
                                                        onClick={() => handleResetDay(counter)}
                                                    >
                                                        <RotateCcw size={15} />
                                                    </button>
                                                    <button type="button" className="icon-btn" aria-label="Duplicate counter" title="Duplicate" onClick={() => handleDuplicateCounter(counter)}>
                                                        <Copy size={15} />
                                                    </button>
                                                    <button type="button" className="icon-btn" aria-label="Edit counter" title="Edit" onClick={() => handleOpenEditCounter(counter)}>
                                                        <Pencil size={15} />
                                                    </button>
                                                    <button type="button" className="icon-btn counter-delete-btn" aria-label="Delete counter" title="Delete" onClick={() => handleDeleteCounter(counter.id)}>
                                                        <Trash2 size={15} />
                                                    </button>
                                                </span>
                                            </div>

                                            {isHistoryOpen && (
                                                <div className="counter-history">
                                                    {stats.events.length === 0 ? (
                                                        <span className="counter-history-empty">
                                                            {counter.cadence === 'total' ? 'No entries recorded yet.' : counter.cadence === 'daily' ? 'No entries recorded for this date.' : `No entries recorded${periodWord}.`}
                                                        </span>
                                                    ) : (
                                                        stats.events.map(ev => (
                                                            <div key={ev.id} className="counter-history-item">
                                                                <span className="counter-history-time">{ev.timeStr}</span>
                                                                <strong style={{ color: ev.amount >= 0 ? 'var(--accent)' : 'var(--danger)' }}>
                                                                    {ev.amount >= 0 ? `+${ev.amount}` : ev.amount}
                                                                </strong>
                                                                {ev.why && <span className="counter-history-why">"{ev.why}"</span>}
                                                            </div>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
    };

    /** Items that keep their own value (best/latest) or bar (beat): no "x count" per item */
    const ownItems = counterForm.measure !== 'total' || counterForm.aim === 'beat';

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

            {/* Modal 1: Add / Edit Counter Definition */}
            <BaseModal
                isOpen={showCounterModal}
                onClose={() => setShowCounterModal(false)}
                maxWidth="460px"
                bodyClassName="modal-body-fixed-footer"
                title={editingCounter ? 'Edit Counter' : 'New Counter'}
            >
                <form onSubmit={handleSaveCounterForm} className="modal-form-layout">
                    <div className="modal-form-content">
                        <div>
                            <label className="form-label form-label--tight form-label--bold">
                                Name *
                            </label>
                            <input
                                type="text"
                                value={counterForm.name}
                                onChange={e => setCounterForm(prev => ({ ...prev, name: e.target.value }))}
                                placeholder="e.g. Pushups, SubhanAllah, Instagram Doomscroll"
                                required
                                style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                            />
                        </div>

                        {/* Three plain questions answer every counter (his ask 2026-12-13): the aim, how entries count, when it starts fresh */}
                        <ChoiceCards label="What's the aim?" value={counterForm.aim} stacked
                                     options={[['reach', 'Reach a target', 'e.g. 100 SubhanAllah a day'], ['under', 'Stay under a limit', 'e.g. under 30 min of scrolling'], ['beat', 'Beat my last one', beatExplainer(counterForm.cadence === 'total' ? 'weekly' : counterForm.cadence).replace(/\.$/, '')]]}
                                     // "Never" has no last one to beat, so a beat counter starts fresh every week unless chosen otherwise
                                     onChange={aim => setCounterForm(prev => ({ ...prev, aim, cadence: aim === 'beat' && prev.cadence === 'total' ? 'weekly' : prev.cadence }))}/>
                        <ChoiceCards label="How should entries count?" value={counterForm.measure} stacked
                                     options={[['total', 'Add them up', 'every tap adds to the total'], ['best', 'Keep my best', 'only your best single entry counts, like most push-ups in one set'], ['latest', 'Keep my latest', 'the last entry counts, like your weight']]}
                                     onChange={measure => setCounterForm(prev => ({ ...prev, measure }))}/>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <div>
                                <label htmlFor="counter-cadence" className="form-label form-label--tight form-label--bold">
                                    Starts fresh every
                                </label>
                                <select
                                    id="counter-cadence"
                                    value={counterForm.cadence}
                                    onChange={e => setCounterForm(prev => ({ ...prev, cadence: e.target.value as CounterCadence }))}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                >
                                    <option value="daily">Day</option>
                                    <option value="weekly">Week (from {WEEKDAY_NAMES[weekStart]})</option>
                                    <option value="monthly">Month</option>
                                    <option value="yearly">Year</option>
                                    <option value="total" disabled={counterForm.aim === 'beat'}>Never</option>
                                </select>
                            </div>

                            {counterForm.aim === 'beat' ? (
                                <p className="counter-form-explainer">
                                    No fixed target. {beatExplainer(counterForm.cadence)}
                                </p>
                            ) : (
                            <div>
                                <label htmlFor="counter-target" className="form-label form-label--tight form-label--bold">
                                    {counterForm.aim === 'under' ? 'Limit' : 'Target'}{counterForm.cadence === 'total' ? '' : ` per ${PERIOD_NOUN[counterForm.cadence]}`}
                                </label>
                                <input
                                    id="counter-target"
                                    type="number"
                                    min="0.0001"
                                    step="any"
                                    value={counterStepsTotal(counterForm.steps) || counterForm.targetCount}
                                    disabled={parseCounterSteps(counterForm.steps).length > 0}
                                    title={parseCounterSteps(counterForm.steps).length > 0 ? 'The sum of the step counts' : undefined}
                                    onChange={e => setCounterForm(prev => ({ ...prev, targetCount: Number(e.target.value) || 0 }))}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                />
                            </div>
                            )}
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <div>
                                <label className="form-label form-label--tight form-label--bold">
                                    Unit Label
                                </label>
                                <input
                                    type="text"
                                    value={counterForm.unit}
                                    onChange={e => setCounterForm(prev => ({ ...prev, unit: e.target.value }))}
                                    placeholder="reps, zikr, glasses, km, hours"
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                />
                            </div>

                            <div>
                                <label className="form-label form-label--tight form-label--bold" title={counterForm.measure === 'total' ? undefined : 'Shown in the Log box as a hint'}>
                                    {counterForm.measure === 'total' ? 'Default Step' : 'Usual entry'}
                                </label>
                                <input
                                    type="number"
                                    min="0.0001"
                                    step="any"
                                    value={counterForm.step}
                                    onChange={e => {
                                        const val = parseFloat(e.target.value);
                                        setCounterForm(prev => ({ ...prev, step: !isNaN(val) ? val : 0 }));
                                    }}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                />
                            </div>
                        </div>

                        {/* best/latest counters log one entry at a time (a Log box), so no quick +N buttons */}
                        {counterForm.measure === 'total' && <div>
                            <label className="form-label form-label--tight form-label--bold">
                                Quick Step Buttons (comma separated)
                            </label>
                            <input
                                type="text"
                                value={counterForm.quickSteps}
                                onChange={e => setCounterForm(prev => ({ ...prev, quickSteps: e.target.value }))}
                                placeholder="1, 5, 10, 25, 33"
                                style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                            />
                        </div>}

                        <div>
                            <label className="form-label form-label--bold">
                                Accent Color
                            </label>
                            <ColorSwatchPicker value={counterForm.color || ''} onChange={color => setCounterForm(prev => ({ ...prev, color }))}/>
                        </div>

                        <div>
                            <label htmlFor="counter-steps-input" className="form-label form-label--tight form-label--bold">
                                {ownItems ? 'Items (optional, one per line)' : 'Steps in order (optional, one per line, count after x)'}
                            </label>
                            <textarea
                                id="counter-steps-input"
                                value={counterForm.steps}
                                onChange={e => setCounterForm(prev => ({ ...prev, steps: e.target.value }))}
                                placeholder={ownItems ? 'e.g.\nPush-ups\nPull-ups\nDead hang [sec]' : 'e.g.\nSubhanAllah x33\nAlhamdulillah x33\nAllahu Akbar x34'}
                                rows={parseCounterSteps(counterForm.steps).length > 3 ? 6 : 3}
                                style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px', resize: 'vertical', fontFamily: 'inherit' }}
                            />
                            {parseCounterSteps(counterForm.steps).length > 0 && (
                                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
                                    {ownItems
                                        ? <>{parseCounterSteps(counterForm.steps).length} items, each with its own {counterForm.measure === 'latest' ? 'latest entry' : counterForm.measure === 'best' ? 'best' : 'count'}{counterForm.aim === 'beat' ? ' and its own bar to beat' : ''}.</>
                                        : <>{parseCounterSteps(counterForm.steps).length} items, {counterStepsTotal(counterForm.steps)} in total. Add +N for an item's tap size (Pushups x52 +4).</>}
                                    {' '}End a line with [unit] for an item's own unit (Dead hang x30 [sec]).
                                </span>
                            )}
                            {parseCounterSteps(counterForm.steps).length > 0 && counterForm.measure === 'total' && (
                                <ChoiceCards label="How items are counted" value={counterForm.stepOrder} hideLabel
                                             options={[['order', 'In order', 'Finish one, then the next (dhikr)'], ['any', 'Any order', 'Count each item on its own (workout)']]}
                                             onChange={stepOrder => setCounterForm(prev => ({ ...prev, stepOrder }))}/>
                            )}
                        </div>

                        <div>
                            <label className="form-label form-label--tight form-label--bold">
                                Notes / Intention (optional)
                            </label>
                            <input
                                type="text"
                                value={counterForm.notes}
                                onChange={e => setCounterForm(prev => ({ ...prev, notes: e.target.value }))}
                                placeholder="e.g. Set of 25 morning, noon, and night"
                                style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                            />
                        </div>

                        {counterForm.cadence === 'total' && counterForm.measure === 'total' ? (
                            <div style={{
                                background: 'color-mix(in srgb, var(--ink) 3%, transparent)',
                                padding: '12px',
                                borderRadius: '10px',
                                border: '1px solid var(--panel-border)'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                    <label style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)' }}>
                                        Current Count ({counterForm.unit || 'reps'})
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setCounterForm(prev => ({ ...prev, currentCount: 0 }))}
                                        style={{
                                            background: 'transparent',
                                            border: 'none',
                                            color: 'var(--accent)',
                                            fontSize: '11px',
                                            cursor: 'pointer',
                                            padding: 0,
                                            fontWeight: '600',
                                            textDecoration: 'underline'
                                        }}
                                    >
                                        Reset to 0
                                    </button>
                                </div>
                                <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={counterForm.currentCount}
                                    onChange={e => setCounterForm(prev => ({ ...prev, currentCount: Math.max(0, Number(e.target.value) || 0) }))}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                />
                                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: 1.3 }}>
                                    Current count towards target. Tap step buttons on the card or adjust the count directly here.
                                </div>
                            </div>
                        ) : editingCounter && counterForm.cadence !== 'total' && carriesOver({ beatLast: counterForm.aim === 'beat' || undefined, measure: counterForm.measure }) && (
                            <div style={{
                                background: 'color-mix(in srgb, var(--ink) 3%, transparent)',
                                padding: '12px',
                                borderRadius: '10px',
                                border: '1px solid var(--panel-border)'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                    <label style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)' }}>
                                        Carried over ({counterForm.unit || 'reps'})
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setCounterForm(prev => ({ ...prev, backlog: 0 }))}
                                        style={{
                                            background: 'transparent',
                                            border: 'none',
                                            color: 'var(--accent)',
                                            fontSize: '11px',
                                            cursor: 'pointer',
                                            padding: 0,
                                            fontWeight: '600',
                                            textDecoration: 'underline'
                                        }}
                                    >
                                        Reset to 0
                                    </button>
                                </div>
                                <input
                                    type="number"
                                    step="any"
                                    value={counterForm.backlog}
                                    onChange={e => setCounterForm(prev => ({ ...prev, backlog: Number(e.target.value) || 0 }))}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                />
                                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: 1.3 }}>
                                    What past days left undone (today's target is not in it). Adjust it for counts you did but forgot to log.
                                </div>
                            </div>
                        )}

                        {counterForm.cadence !== 'total' && (
                            <div>
                                <label className="form-label form-label--tight form-label--bold" htmlFor="counter-start">Starts on</label>
                                <input id="counter-start" type="date" value={counterForm.startDate}
                                       onChange={e => setCounterForm(prev => ({...prev, startDate: e.target.value}))}
                                       style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}/>
                                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: 1.3 }}>
                                    Days before it add no target and carry nothing over. What is already carried over stays (Reset to 0 clears it). Empty = every day.
                                </div>
                            </div>
                        )}

                        {/* D107: like memos, a counter belongs to life or to routines; like habits, to some templates */}
                        <div>
                            <span className="form-label form-label--tight form-label--bold">Belongs to</span>
                            <div className="tpl-picker">
                                <button type="button" className="tpl-chip" data-on={counterForm.routineIds.length === 0 || undefined} aria-pressed={counterForm.routineIds.length === 0}
                                        onClick={() => setCounterForm(prev => ({...prev, routineIds: [], templateIds: []}))}
                                        title="Every day, in every routine">
                                    Life
                                </button>
                                {routines.filter(r => !r.archivedAt || counterForm.routineIds.includes(r.id)).map(r => {
                                    const on = counterForm.routineIds.includes(r.id);
                                    return (
                                        <button type="button" key={r.id} className="tpl-chip" data-on={on || undefined} aria-pressed={on}
                                                onClick={() => setCounterForm(prev => ({...prev, routineIds: on ? prev.routineIds.filter(x => x !== r.id) : [...prev.routineIds, r.id]}))}
                                                title={`Shows and adds its target only while ${r.name} is active`}>
                                            <CalendarRange size={13} aria-hidden="true"/>{r.name}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        {activeRoutine && counterForm.routineIds.includes(activeRoutine.id) && (
                            <TemplatePicker templates={activeRoutine.templates || []} value={counterForm.templateIds}
                                            allHint="Every day of the routine"
                                            onChange={ids => setCounterForm(prev => ({...prev, templateIds: ids.filter(id => id !== 'all')}))}/>
                        )}
                        <PublicSwitch checked={counterForm.isPublic} onChange={isPublic => setCounterForm(prev => ({...prev, isPublic}))} what="counter"/>
                    </div>

                    <div className="modal-form-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        {editingCounter ? (
                            <button
                                type="button"
                                className="secondary"
                                onClick={() => {
                                    handleDuplicateCounter(editingCounter);
                                    setShowCounterModal(false);
                                }}
                                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                                title="Create a copy of this counter"
                            >
                                <Copy size={14} />
                                <span>Duplicate</span>
                            </button>
                        ) : <div />}
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <button type="button" className="secondary" onClick={() => setShowCounterModal(false)}>
                                Cancel
                            </button>
                            <button type="submit" className="primary" style={{ padding: '8px 18px', borderRadius: '8px' }}>
                                {editingCounter ? 'Update Counter' : 'Create Counter'}
                            </button>
                        </div>
                    </div>
                </form>
            </BaseModal>

            {/* Modal 2: Target Scope Change Prompt */}
            <BaseModal
                isOpen={!!targetChangeModal}
                onClose={() => setTargetChangeModal(null)}
                maxWidth="440px"
                bodyClassName="modal-body-fixed-footer"
                title={targetChangeModal ? `Change Target for "${targetChangeModal.counter.name}"` : ''}
            >
                {targetChangeModal && (
                    <div className="modal-form-layout">
                        <div className="modal-form-content">
                            {/* 1. Show Previous Target */}
                            <div style={{
                                background: 'color-mix(in srgb, var(--ink) 4%, transparent)',
                                borderRadius: '10px',
                                padding: '12px 14px',
                                border: '1px solid var(--panel-border)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center'
                            }}>
                                <div>
                                    <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-secondary)', fontWeight: '700', letterSpacing: '0.5px' }}>
                                        Previous Target
                                    </span>
                                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                        {targetChangeModal.counter.cadence === 'total' ? 'Current Goal' : `Active for ${formatDay(selectedDate)}`}
                                    </div>
                                </div>
                                <div style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-strong)' }}>
                                    {targetChangeModal.prevTarget} <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-secondary)' }}>{targetChangeModal.counter.unit || 'reps'}</span>
                                </div>
                            </div>

                            {/* 2. Accept New Target */}
                            <div>
                                <label className="form-label form-label--bold">
                                    New Target ({targetChangeModal.counter.unit || 'reps'}) *
                                </label>
                                <input
                                    type="number"
                                    min="0.0001"
                                    step="any"
                                    value={targetChangeModal.newTarget}
                                    onChange={e => setTargetChangeModal(prev => prev ? { ...prev, newTarget: Number(e.target.value) || 0 } : null)}
                                    autoFocus
                                    style={{
                                        width: '100%',
                                        padding: '10px 14px',
                                        borderRadius: '8px',
                                        fontSize: '18px',
                                        fontWeight: '800',
                                        background: 'color-mix(in srgb, var(--ink) 12%, transparent)',
                                        border: '1px solid var(--panel-border)',
                                        color: 'var(--accent)'
                                    }}
                                />
                            </div>

                            {/* 3. Ask whether to set from today or change for all (Only for date-bound counters) */}
                            {targetChangeModal.counter.cadence === 'total' ? (
                                <div style={{
                                    background: 'rgba(0, 245, 212, 0.08)',
                                    border: '1px solid rgba(0, 245, 212, 0.25)',
                                    borderRadius: '10px',
                                    padding: '12px',
                                    fontSize: '12px',
                                    color: 'var(--text-secondary)',
                                    lineHeight: 1.4
                                }}>
                                    <strong style={{ color: 'var(--text-strong)', display: 'block', marginBottom: '2px' }}>Plain Counter (No date bound)</strong>
                                    This counter has no carry-over or historical dates. Applying will directly update the target to {targetChangeModal.newTarget} {targetChangeModal.counter.unit || 'reps'}.
                                </div>
                            ) : (
                                <div>
                                    <label className="form-label form-label--loose form-label--bold">
                                        Target Application Scope
                                    </label>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                        {/* Option 1: DEFAULT - Set from today */}
                                        <label style={{
                                            display: 'flex',
                                            alignItems: 'flex-start',
                                            gap: '10px',
                                            padding: '12px',
                                            borderRadius: '10px',
                                            background: targetChangeModal.scope === 'from_today' ? 'rgba(0, 245, 212, 0.1)' : 'color-mix(in srgb, var(--ink) 3%, transparent)',
                                            border: `1px solid ${targetChangeModal.scope === 'from_today' ? 'var(--accent)' : 'var(--panel-border)'}`,
                                            cursor: 'pointer'
                                        }}>
                                            <input
                                                type="radio"
                                                name="targetScope"
                                                checked={targetChangeModal.scope === 'from_today'}
                                                onChange={() => setTargetChangeModal(prev => prev ? { ...prev, scope: 'from_today' } : null)}
                                                style={{ marginTop: '3px' }}
                                            />
                                            <div>
                                                <div style={{ fontWeight: '700', fontSize: '13px', color: 'var(--text-strong)' }}>
                                                    Set this target from today (Default) ⭐
                                                </div>
                                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', lineHeight: 1.4 }}>
                                                    Preserves previous target ({targetChangeModal.prevTarget}) for historical dates; applies {targetChangeModal.newTarget} from {formatDay(selectedDate)} onwards.
                                                </div>
                                            </div>
                                        </label>

                                        {/* Option 2: Change for all */}
                                        <label style={{
                                            display: 'flex',
                                            alignItems: 'flex-start',
                                            gap: '10px',
                                            padding: '12px',
                                            borderRadius: '10px',
                                            background: targetChangeModal.scope === 'all' ? 'rgba(0, 245, 212, 0.1)' : 'color-mix(in srgb, var(--ink) 3%, transparent)',
                                            border: `1px solid ${targetChangeModal.scope === 'all' ? 'var(--accent)' : 'var(--panel-border)'}`,
                                            cursor: 'pointer'
                                        }}>
                                            <input
                                                type="radio"
                                                name="targetScope"
                                                checked={targetChangeModal.scope === 'all'}
                                                onChange={() => setTargetChangeModal(prev => prev ? { ...prev, scope: 'all' } : null)}
                                                style={{ marginTop: '3px' }}
                                            />
                                            <div>
                                                <div style={{ fontWeight: '700', fontSize: '13px', color: 'var(--text-strong)' }}>
                                                    Change for all dates
                                                </div>
                                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', lineHeight: 1.4 }}>
                                                    Retroactively updates target to {targetChangeModal.newTarget} across all past, present, and future dates.
                                                </div>
                                            </div>
                                        </label>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="modal-form-actions" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="secondary" onClick={() => setTargetChangeModal(null)}>
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="primary"
                                onClick={handleConfirmTargetChange}
                                style={{ padding: '8px 20px', borderRadius: '8px', fontWeight: '700' }}
                            >
                                Apply Target
                            </button>
                        </div>
                    </div>
                )}
            </BaseModal>

            {/* Modal 3: Direct Backlog Edit Modal */}
            <BaseModal
                isOpen={!!backlogEditModal}
                onClose={() => setBacklogEditModal(null)}
                maxWidth="440px"
                bodyClassName="modal-body-fixed-footer"
                title={backlogEditModal ? `Edit carried over for "${backlogEditModal.counter.name}"` : ''}
            >
                {backlogEditModal && (
                    <form onSubmit={handleSaveBacklogEdit} className="modal-form-layout">
                        <div className="modal-form-content">
                            {/* Current Live Backlog Display */}
                            <div style={{
                                background: 'color-mix(in srgb, var(--ink) 4%, transparent)',
                                borderRadius: '10px',
                                padding: '12px 14px',
                                border: '1px solid var(--panel-border)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center'
                            }}>
                                <div>
                                    <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-secondary)', fontWeight: '700', letterSpacing: '0.5px' }}>
                                        Carried over now
                                    </span>
                                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                        {backlogEditModal.currentBacklog > 0 ? 'Catching up' : (backlogEditModal.currentBacklog === 0 ? 'On track' : 'Ahead of target')}
                                    </div>
                                </div>
                                <div style={{
                                    fontSize: '18px',
                                    fontWeight: '800',
                                    color: backlogEditModal.currentBacklog > 0 ? 'var(--due)' : (backlogEditModal.currentBacklog === 0 ? 'var(--accent)' : '#00F5D4')
                                }}>
                                    {backlogEditModal.currentBacklog > 0 ? `+${backlogEditModal.currentBacklog}` : backlogEditModal.currentBacklog} <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-secondary)' }}>{backlogEditModal.counter.unit || 'reps'}</span>
                                </div>
                            </div>

                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                    <label style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)' }}>
                                        New Backlog ({backlogEditModal.counter.unit || 'reps'}) *
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setBacklogEditModal(prev => prev ? { ...prev, newBacklog: 0 } : null)}
                                        style={{
                                            background: 'transparent',
                                            border: 'none',
                                            color: 'var(--accent)',
                                            fontSize: '11px',
                                            cursor: 'pointer',
                                            padding: 0,
                                            fontWeight: '600',
                                            textDecoration: 'underline'
                                        }}
                                    >
                                        Set to 0 (clear carried over)
                                    </button>
                                </div>
                                <input
                                    type="number"
                                    value={backlogEditModal.newBacklog}
                                    onChange={e => setBacklogEditModal(prev => prev ? { ...prev, newBacklog: Number(e.target.value) || 0 } : null)}
                                    autoFocus
                                    style={{
                                        width: '100%',
                                        padding: '10px 14px',
                                        borderRadius: '8px',
                                        fontSize: '18px',
                                        fontWeight: '800',
                                        background: 'color-mix(in srgb, var(--ink) 12%, transparent)',
                                        border: '1px solid var(--panel-border)',
                                        color: 'var(--text-strong)'
                                    }}
                                />
                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '6px', lineHeight: 1.4 }}>
                                    Tip: If you completed reps in the past that you forgot to log, decrease this number (e.g. by subtracting the done amount) or set it to 0.
                                </div>
                            </div>

                            {/* Quick delta adjustment pills */}
                            <div>
                                <label style={{ fontSize: '11px', fontWeight: '600', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                                    Quick Adjust (e.g. forgot to log reps):
                                </label>
                                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                    {(backlogEditModal.counter.quickSteps || [1, 5, 10, 25]).map(step => (
                                        <button
                                            key={`sub-${step}`}
                                            type="button"
                                            className="secondary"
                                            onClick={() => setBacklogEditModal(prev => prev ? { ...prev, newBacklog: prev.newBacklog - step } : null)}
                                            style={{
                                                padding: '6px 10px',
                                                borderRadius: '6px',
                                                fontSize: '12px',
                                                fontWeight: '600',
                                                background: 'color-mix(in srgb, var(--ink) 5%, transparent)'
                                            }}
                                            title={`Logged ${step} previously`}
                                        >
                                            -{step} {backlogEditModal.counter.unit || 'reps'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="modal-form-actions" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="secondary" onClick={() => setBacklogEditModal(null)}>
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="primary"
                                style={{ padding: '8px 20px', borderRadius: '8px', fontWeight: '700' }}
                            >
                                Save carried over
                            </button>
                        </div>
                    </form>
                )}
            </BaseModal>

            {/* Modal 4: Log with Reason (When & Why) */}
            <BaseModal
                isOpen={!!reasonModal}
                onClose={() => setReasonModal(null)}
                maxWidth="380px"
                bodyClassName="modal-body-fixed-footer"
                title={reasonModal ? `Log ${reasonModal.counter.name}` : ''}
            >
                {reasonModal && (
                    <form onSubmit={handleSaveReasonDelta} className="modal-form-layout">
                        <div className="modal-form-content">
                            <div>
                                <label className="form-label form-label--tight form-label--bold">
                                    Amount to add
                                </label>
                                <input
                                    type="number"
                                    value={reasonModal.amount}
                                    onChange={e => setReasonModal(prev => prev ? { ...prev, amount: Number(e.target.value) || 1 } : null)}
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                    required
                                />
                            </div>

                            <div>
                                <label className="form-label form-label--tight form-label--bold">
                                    Why / Trigger Reason (optional)
                                </label>
                                <input
                                    type="text"
                                    value={reasonModal.why}
                                    onChange={e => setReasonModal(prev => prev ? { ...prev, why: e.target.value } : null)}
                                    placeholder="e.g. Bored waiting for build, Tired after lunch"
                                    autoFocus
                                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                />
                            </div>

                            {/* Preset Reason Quick Chips */}
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {['Bored', 'Procrastinating', 'Tired', 'Habit', 'Stressed'].map(reason => (
                                    <button
                                        key={reason}
                                        type="button"
                                        onClick={() => setReasonModal(prev => prev ? { ...prev, why: reason } : null)}
                                        style={{
                                            padding: '4px 8px',
                                            fontSize: '11px',
                                            borderRadius: '6px',
                                            background: 'color-mix(in srgb, var(--ink) 6%, transparent)',
                                            border: '1px solid var(--panel-border)',
                                            color: 'var(--text-secondary)',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        {reason}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="modal-form-actions" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="secondary" onClick={() => setReasonModal(null)}>
                                Cancel
                            </button>
                            <button type="submit" className="primary" style={{ padding: '8px 18px', borderRadius: '8px' }}>
                                Record Entry
                            </button>
                        </div>
                    </form>
                )}
            </BaseModal>

            {/* Modal 4: Fullscreen Focus Clicker */}
            {focusClickerCounter && (() => {
                const stats = calculateCounterStats(focusClickerCounter, selectedDate, periodActive(focusClickerCounter, selectedDate));
                const hexColor = focusClickerCounter.color || '#00F5D4';
                const focusSteps = parseCounterSteps(focusClickerCounter.steps);
                const focusProg = focusSteps.length ? counterStepProgress(focusClickerCounter, stats.todayCount) : null;
                const showStep = !!focusProg && !focusProg.allDone;
                // Any-order umbrellas count on one chosen item (switch with prev/next); in-order ones follow the current step
                const anyFocus = focusClickerCounter.stepOrder === 'any' && focusSteps.length > 0;
                const fi = Math.min(Math.max(0, focusItem), focusSteps.length - 1);
                const item = anyFocus ? focusSteps[fi]! : null;
                const itemDid = item ? focusProg!.perStep[fi] ?? 0 : 0;
                const tapSize = item ? item.step || 1 : focusClickerCounter.step || 1;
                const tap = (n: number) => (item ? handleDelta(focusClickerCounter, n, fi) : handleDelta(focusClickerCounter, n));
                const switchItem = (by: number) => setFocusItem((fi + by + focusSteps.length) % focusSteps.length);
                const focusBeat = winRule(focusClickerCounter) === 'beat';

                // Portalled to the app root (like BaseModal) so its scrim covers the header, tab bar and + button.
                return createPortal(
                    <div
                        className="modal-overlay"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`${focusClickerCounter.name} clicker`}
                        onClick={() => setFocusClickerCounter(null)}
                        style={{
                            zIndex: 1200,
                            background: 'color-mix(in srgb, var(--ink) 34%, transparent)',
                            backdropFilter: 'blur(8px)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '16px'
                        }}
                    >
                        <div
                            onClick={e => e.stopPropagation()}
                            style={{
                                width: '100%',
                                maxWidth: '420px',
                                background: 'var(--panel-bg)',
                                borderRadius: '24px',
                                border: '1px solid var(--panel-border)',
                                padding: '24px',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: '20px',
                                textAlign: 'center',
                                boxShadow: '0 20px 40px rgba(0,0,0,0.5)'
                            }}
                        >
                            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{
                                    fontSize: '12px',
                                    fontWeight: '700',
                                    color: hexColor,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.5px'
                                }}>
                                    {focusClickerCounter.cadence === 'total' ? 'Plain Counter' : `${focusClickerCounter.cadence} Clicker`}
                                </span>
                                <button type="button" className="icon-btn" aria-label="Close clicker" autoFocus onClick={() => setFocusClickerCounter(null)}>
                                    <X size={20} />
                                </button>
                            </div>

                            <div className="focus-item-head">
                                {item && focusSteps.length > 1 && (
                                    <button type="button" className="icon-btn" aria-label="Previous item" onClick={() => switchItem(-1)}>
                                        <ChevronLeft size={22} aria-hidden="true" />
                                    </button>
                                )}
                                <div className="focus-item-title">
                                    <h2 style={{ margin: '0 0 4px', fontSize: '22px', fontWeight: '800', color: 'var(--text-strong)' }} aria-live="polite">
                                        <ClipText text={item ? item.name : showStep ? focusProg!.name! : focusClickerCounter.name} max={item || showStep ? 20 : 60}/>
                                    </h2>
                                    <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                                        {item
                                            ? `${focusClickerCounter.name} · item ${fi + 1} of ${focusSteps.length}`
                                            : showStep
                                            ? `${focusClickerCounter.name} · step ${focusProg!.index + 1} of ${focusSteps.length}`
                                            : focusBeat ? beatLine(focusClickerCounter) : `Target: ${stats.todayTarget} ${focusClickerCounter.unit || 'reps'}`}
                                    </span>
                                </div>
                                {item && focusSteps.length > 1 && (
                                    <button type="button" className="icon-btn" aria-label="Next item" onClick={() => switchItem(1)}>
                                        <ChevronRight size={22} aria-hidden="true" />
                                    </button>
                                )}
                            </div>

                            {/* Huge Tap Surface */}
                            <button
                                onClick={() => tap(tapSize)}
                                aria-label={item ? `Add ${tapSize} ${item.name}` : `Add ${tapSize}`}
                                style={{
                                    width: '200px',
                                    height: '200px',
                                    borderRadius: '50%',
                                    background: (item ? itemDid >= item.target : stats.isMet)
                                        ? 'radial-gradient(circle, var(--accent) 0%, #059669 100%)'
                                        : `radial-gradient(circle, ${hexColor} 0%, rgba(0,0,0,0.6) 100%)`,
                                    border: '4px solid color-mix(in srgb, var(--ink) 20%, transparent)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: 'var(--on-accent)',
                                    cursor: 'pointer',
                                    boxShadow: `0 0 30px ${stats.isMet ? 'color-mix(in srgb, var(--accent) 40%, transparent)' : hexColor + '55'}`,
                                    transition: 'transform 0.1s ease',
                                    userSelect: 'none',
                                    WebkitUserSelect: 'none',
                                    touchAction: 'manipulation'
                                }}
                                onMouseDown={e => (e.currentTarget.style.transform = 'scale(0.96)')}
                                onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
                                onTouchStart={e => (e.currentTarget.style.transform = 'scale(0.96)')}
                                onTouchEnd={e => (e.currentTarget.style.transform = 'scale(1)')}
                                onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                                onTouchCancel={e => (e.currentTarget.style.transform = 'scale(1)')}
                            >
                                <span style={{ fontSize: '48px', fontWeight: '900', lineHeight: 1 }} aria-live="polite">
                                    {item ? itemDid : showStep ? focusProg!.done : stats.todayCount}
                                </span>
                                {(item ? item.target > 1 : showStep && focusProg!.target > 1) && (
                                    <span style={{ fontSize: '15px', fontWeight: '700', marginTop: '2px', opacity: 0.85 }}>/ {item ? item.target : focusProg!.target}</span>
                                )}
                                <span style={{ fontSize: '13px', fontWeight: '700', marginTop: '6px' }}>
                                    TAP (+{tapSize})
                                </span>
                            </button>

                            {/* Sub Status */}
                            <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                                {item ? (
                                    <span>
                                        {itemDid >= item.target
                                            ? <strong style={{ color: 'var(--accent)' }}><ClipText text={item.name}/> done</strong>
                                            : <>{Math.round((item.target - itemDid) * 10000) / 10000} {stepUnit(item, focusClickerCounter.unit || 'reps')} to go</>}
                                        {' · '}{stats.todayCount} / {stats.todayTarget} in total
                                    </span>
                                ) : focusBeat ? (
                                    <span style={stats.isMet ? { color: 'var(--accent)', fontWeight: '700' } : undefined}>
                                        {stats.isMet ? 'Beat your last one!' : beatExplainer(focusClickerCounter.cadence)}
                                    </span>
                                ) : stats.isMet ? (
                                    <span style={{ color: 'var(--accent)', fontWeight: '700' }}>
                                        🎉 Target Met! ({stats.todayCount} / {stats.todayTarget})
                                    </span>
                                ) : showStep ? (
                                    <span>
                                        {focusSteps[focusProg!.index + 1] ? <>Then: <strong>{focusSteps[focusProg!.index + 1]!.name}</strong> · </> : null}
                                        {stats.todayCount} / {stats.todayTarget} in total
                                    </span>
                                ) : (
                                    <span>
                                        {stats.remainingToday} {focusClickerCounter.unit || 'reps'} remaining{focusClickerCounter.cadence === 'total' ? '' : ' today'}
                                    </span>
                                )}
                            </div>

                            {/* Quick Step Buttons */}
                            <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
                                <button
                                    className="secondary"
                                    onClick={() => tap(-tapSize)}
                                    disabled={item ? itemDid <= 0 : stats.todayCount <= 0}
                                    style={{ flex: 1, padding: '10px', borderRadius: '10px' }}
                                >
                                    -{tapSize}
                                </button>
                                {(focusClickerCounter.quickSteps || [1, 5, 10]).map(step => (
                                    <button
                                        key={step}
                                        className="primary"
                                        onClick={() => tap(step)}
                                        style={{
                                            flex: 1,
                                            padding: '10px',
                                            borderRadius: '10px',
                                            fontWeight: '700'
                                        }}
                                    >
                                        +{step}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>,
                    getAppRoot() ?? document.body
                );
            })()}
        </div>
    );
}
