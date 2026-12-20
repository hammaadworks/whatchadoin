import type React from 'react';
import {
    Minus,
    CheckCircle2,
    Clock,
    Pencil,
    Trash2,
    Maximize2,
    RotateCcw,
    MessageSquare,
    Copy,
    ChevronDown,
    MoreHorizontal,
    CalendarRange,
    Globe,
    PlayCircle
} from 'lucide-react';
import type {CounterItem} from '../../types/counter';
import type {Routine} from '../../types/routine';
import {CounterLogForm} from '../CounterLog';
import ClipText from '../ClipText';
import OrderControls from '../OrderControls';
import {beatExplainer, beatLine, itemBarText, logLabel} from '../../utils/counterCopy';
import {parseCounterSteps, counterStepProgress, stepCarried, stepUnit} from '../../utils/counterSteps';
import {counterRoutineIds, counterStartsLater, isLifeCounter} from '../../utils/counterScope';
import {formatDay, todayYmd} from '../../utils/localDate';
import {calculateCounterStats, beatStatus, carriesOver, itemValues, measureOf, winRule} from '../../utils/counterStore';
import {CADENCE_LABEL, PERIOD_NOUN, PERIOD_WORD} from './counterPaneTypes';

/** What a row can do; the pane owns the state and the store writes. */
export interface CounterRowActions {
    handleMoveCounterUp: (counter: CounterItem, idx: number) => void;
    handleMoveCounterDown: (counter: CounterItem, idx: number) => void;
    setOpenCounterId: (id: string | null) => void;
    setHistoryOpenId: (id: string | null) => void;
    setItemTools: (key: string | null) => void;
    setItemAmount: (amount: string) => void;
    handleDelta: (counter: CounterItem, amount: number, itemIndex?: number) => void;
    openFocusClicker: (counter: CounterItem, itemIndex?: number) => void;
    handleOpenChangeTarget: (counter: CounterItem) => void;
    handleOpenEditBacklog: (counter: CounterItem) => void;
    handleOpenReasonModal: (counter: CounterItem, amount?: number) => void;
    handleResetDay: (counter: CounterItem) => void;
    handleDuplicateCounter: (counter: CounterItem) => void;
    handleOpenEditCounter: (counter: CounterItem) => void;
    handleDeleteCounter: (counterId: string) => void;
}

interface CounterRowProps {
    counter: CounterItem;
    idx: number;
    list: CounterItem[];
    /** it sits in the Other templates fold (D88), not reorderable there */
    placement?: string;
    selectedDate: string;
    routines: Routine[];
    openCounterId: string | null;
    historyOpenId: string | null;
    /** Any-order item whose extra tools are open: `${counterId}:${index}` */
    itemTools: string | null;
    itemAmount: string;
    isReorderDisabled: boolean;
    periodActive: (c: CounterItem, date: string) => boolean;
    timedMinutes: (c: CounterItem, date: string) => number;
    actions: CounterRowActions;
}

/** One counter row; `placement` = it sits in the Other templates fold (D88), not reorderable there. */
export default function CounterRow({counter, idx, list, placement, selectedDate, routines, openCounterId, historyOpenId, itemTools, itemAmount, isReorderDisabled, periodActive, timedMinutes, actions}: CounterRowProps) {
    const {handleMoveCounterUp, handleMoveCounterDown, setOpenCounterId, setHistoryOpenId, setItemTools, setItemAmount, handleDelta, openFocusClicker,
        handleOpenChangeTarget, handleOpenEditBacklog, handleOpenReasonModal, handleResetDay, handleDuplicateCounter, handleOpenEditCounter, handleDeleteCounter} = actions;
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
                                        <span className="counter-step-label">
                                            <ClipText text={s.name}/>
                                            {/* the demo sits right after the name, so it reads as "watch this one" (my ask 2026-12-18) */}
                                            {s.link && (
                                                <a className="counter-step-demo" href={s.link} target="_blank" rel="noopener noreferrer"
                                                   aria-label={`Demo of ${s.name}`} title={`Demo of ${s.name}`}>
                                                    <PlayCircle size={16} aria-hidden="true"/>
                                                </a>
                                            )}
                                        </span>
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
}
