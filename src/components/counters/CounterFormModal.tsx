import type React from 'react';
import {CalendarRange, Copy} from 'lucide-react';
import type {CounterCadence, CounterItem} from '../../types/counter';
import type {Routine} from '../../types/routine';
import BaseModal from '../BaseModal';
import ColorSwatchPicker from '../ColorSwatchPicker';
import TemplatePicker from '../TemplatePicker';
import {PublicSwitch} from '../PublicSwitch';
import {beatExplainer} from '../../utils/counterCopy';
import {parseCounterSteps, counterStepsTotal} from '../../utils/counterSteps';
import {carriesOver} from '../../utils/counterStore';
import {WEEKDAY_NAMES} from '../../tools/settings';
import ChoiceCards from './ChoiceCards';
import {PERIOD_NOUN, type CounterFormState} from './counterPaneTypes';

interface CounterFormModalProps {
    isOpen: boolean;
    /** null = a new counter */
    editingCounter: CounterItem | null;
    counterForm: CounterFormState;
    setCounterForm: React.Dispatch<React.SetStateAction<CounterFormState>>;
    onSubmit: (e: React.FormEvent) => void;
    onClose: () => void;
    onDuplicate: (counter: CounterItem) => void;
    routines: Routine[];
    activeRoutine: Routine | undefined;
    /** "Week starts on" (D114), named in the Week option */
    weekStart: number;
}

/** Modal 1: Add / Edit Counter Definition. */
export default function CounterFormModal({isOpen, editingCounter, counterForm, setCounterForm, onSubmit, onClose, onDuplicate, routines, activeRoutine, weekStart}: CounterFormModalProps) {
    /** Items that keep their own value (best/latest) or bar (beat): no "x count" per item */
    const ownItems = counterForm.measure !== 'total' || counterForm.aim === 'beat';

    return (
        <BaseModal
            isOpen={isOpen}
            onClose={onClose}
            maxWidth="460px"
            bodyClassName="modal-body-fixed-footer"
            title={editingCounter ? 'Edit Counter' : 'New Counter'}
        >
            <form onSubmit={onSubmit} className="modal-form-layout">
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
                                {' '}End a line with [unit] for an item's own unit (Dead hang x30 [sec]), and with a link for its demo (Pull-ups x10 https://…).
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
                                onDuplicate(editingCounter);
                                onClose();
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                            title="Create a copy of this counter"
                        >
                            <Copy size={14} />
                            <span>Duplicate</span>
                        </button>
                    ) : <div />}
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <button type="button" className="secondary" onClick={onClose}>
                            Cancel
                        </button>
                        <button type="submit" className="primary" style={{ padding: '8px 18px', borderRadius: '8px' }}>
                            {editingCounter ? 'Update Counter' : 'Create Counter'}
                        </button>
                    </div>
                </div>
            </form>
        </BaseModal>
    );
}
