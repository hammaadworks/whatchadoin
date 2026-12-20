import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {ChevronLeft, ChevronRight, Minus, Volume2, VolumeX, X} from 'lucide-react';
import ClipText from '../ClipText';
import {getAppRoot} from '../../hooks/useContainerWidth';
import {calculateCounterStats, winRule} from '../../utils/counterStore';
import {beatExplainer, beatLine} from '../../utils/counterCopy';
import {counterStepProgress, parseCounterSteps, stepUnit} from '../../utils/counterSteps';
import type {CounterItem} from '../../types/counter';
import {playTapSound, setTapSoundOn, tapSoundOn} from '../../utils/tapSound';

interface FocusClickerProps {
    /** The live counter (the parent passes it from the store, so MCP and assistant changes show at once). */
    counter: CounterItem;
    date: string;
    /** false: the period adds no target (D107) */
    periodActive: boolean;
    /** Any-order umbrellas: the item the clicker counts on */
    itemIndex: number;
    onItemChange: (index: number) => void;
    onDelta: (amount: number, itemIndex?: number) => void;
    onClose: () => void;
}

/** A swipe is a deliberate move; anything shorter is a tap. */
const SWIPE_PX = 56;
/** Hue turn per tap: near the golden angle, so neighbouring counts never share a colour. */
const HUE_STEP = 37;
const DONE_HUE = 158;
const OVER_HUE = 25;

/** The counter's colour as a hue, so its first screen is its own colour. */
function hueOf(hex: string | undefined): number {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '');
    if (!m) return 170;
    const [r, g, b] = m.slice(1).map(x => parseInt(x, 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return 220;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return Math.round(((h * 60) + 360) % 360);
}

/** Keeps the screen awake while counting (dhikr, reps); silently does nothing where the browser does not allow it. */
function useWakeLock() {
    useEffect(() => {
        type Sentinel = { release: () => Promise<void> };
        const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } };
        if (!nav.wakeLock) return;
        let lock: Sentinel | null = null;
        let gone = false;
        const take = () => {
            if (document.visibilityState !== 'visible') return;
            nav.wakeLock!.request('screen').then(l => {
                if (gone) void l.release();
                else lock = l;
            }, () => undefined);
        };
        take();
        document.addEventListener('visibilitychange', take);
        return () => {
            gone = true;
            document.removeEventListener('visibilitychange', take);
            void lock?.release().catch(() => undefined);
        };
    }, []);
}

/**
 * Full-screen clicker (my ask 2026-12-20, after Vivid Counter): the whole screen is the button. Tap anywhere to add,
 * swipe down to take one back, swipe sideways to change item. The colour turns with every count and settles on the
 * done colour once the target is met; the number rolls up or down so a tap is felt without looking.
 */
export default function FocusClicker({counter, date, periodActive, itemIndex, onItemChange, onDelta, onClose}: FocusClickerProps) {
    useWakeLock();
    const stats = calculateCounterStats(counter, date, periodActive);
    const steps = parseCounterSteps(counter.steps);
    const prog = steps.length ? counterStepProgress(counter, stats.todayCount) : null;
    const showStep = !!prog && !prog.allDone;
    // any-order umbrellas count on one chosen item; in-order ones follow the current step
    const anyOrder = counter.stepOrder === 'any' && steps.length > 0;
    const fi = Math.min(Math.max(0, itemIndex), steps.length - 1);
    const item = anyOrder ? steps[fi]! : null;
    const itemDid = item ? prog!.perStep[fi] ?? 0 : 0;
    const tapSize = item ? item.step || 1 : counter.step || 1;
    const beat = winRule(counter) === 'beat';
    const value = item ? itemDid : showStep ? prog!.done : stats.todayCount;
    const target = item ? item.target : showStep ? prog!.target : stats.todayTarget;
    // a stay-under counter (isNegative) is "met" while under its limit: that is no finish line, so no done screen
    const limit = !item && !!counter.isNegative;
    const met = item ? itemDid >= item.target : stats.isMet && !limit;
    const shownStep = item ?? (showStep ? steps[prog!.index] : undefined);
    const unit = shownStep ? stepUnit(shownStep, counter.unit || 'reps') : counter.unit || 'reps';
    // take back what was counted: an item its own count, else today's (an in-order step shows 0 right after the last one ended)
    const canTakeBack = item ? itemDid > 0 : stats.todayCount > 0;

    const tappedAt = useRef(0); // the met chime answers a tap here, never an MCP or sync change
    const add = (n: number) => {
        onDelta(n, item ? fi : undefined); // the count first: a sound problem never costs a tap
        tappedAt.current = Date.now();
        playTapSound(n > 0 ? 'add' : 'back');
    };
    const [sound, setSound] = useState(tapSoundOn);
    const toggleSound = () => { setTapSoundOn(!sound); setSound(!sound); };
    const switchItem = (by: number) => {
        if (item && steps.length > 1) onItemChange((fi + by + steps.length) % steps.length);
    };

    // the number rolls: the old one leaves the way the count went, the new one arrives from the other side
    const [roll, setRoll] = useState<{ from: number; dir: 'up' | 'down'; key: number } | null>(null);
    // the direction comes from the real count, not the shown number (a step ending shows 33 -> 0 on an add)
    const last = useRef({value, total: stats.todayCount, fi});
    useEffect(() => {
        const was = last.current;
        last.current = {value, total: stats.todayCount, fi};
        if (value === was.value) return;
        if (fi !== was.fi) { setRoll(null); return; } // switching item is not a count
        const dir = stats.todayCount >= was.total ? 'up' : 'down';
        setRoll(r => ({from: was.value, dir, key: (r?.key ?? 0) + 1}));
    }, [value, stats.todayCount, fi]);

    // a short glow the moment the target is met
    const [cheer, setCheer] = useState(false);
    const wasMet = useRef({met, fi});
    useEffect(() => {
        const was = wasMet.current;
        wasMet.current = {met, fi};
        if (met && !was.met && fi === was.fi) { // switching to a finished item is no win
            setCheer(true);
            if (Date.now() - tappedAt.current < 1500) playTapSound('met');
            const t = window.setTimeout(() => setCheer(false), 900);
            return () => { window.clearTimeout(t); setCheer(false); }; // never stuck on, so the next win glows again
        }
    }, [met, fi]);

    const [touched, setTouched] = useState(false);
    // no wrap: the hue only grows, so it always turns forward; met settles on the nearest turn of the done green
    const turning = hueOf(counter.color) + Math.round(stats.todayCount / tapSize) * HUE_STEP;
    const settle = (to: number) => turning - ((((turning - to) % 360) + 540) % 360 - 180);
    // met: the done green; over a stay-under limit: a warm warning red; else the turning colour
    const hue = met ? settle(DONE_HUE) : limit && value > target ? settle(OVER_HUE) : turning;

    // keys: Space/Enter/↑ add, ↓/Backspace take back, ←/→ change item, Esc closes
    const keys = useRef({add, switchItem, onClose, tapSize, canTakeBack});
    keys.current = {add, switchItem, onClose, tapSize, canTakeBack};
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const k = keys.current;
            if (e.metaKey || e.ctrlKey || e.altKey) return; // zoom and app shortcuts stay theirs
            const t = e.target as HTMLElement | null;
            if (t && t !== document.body && !t.closest?.('.fc')) return; // typing in another field is never a count
            if (e.repeat && ['ArrowUp', 'ArrowDown', ' ', 'Enter', '+', '-', 'Backspace'].includes(e.key)) { e.preventDefault(); return; } // a held key is one count
            const onControl = (e.target as HTMLElement | null)?.closest?.('.fc-bar button');
            if (e.key === 'Escape') k.onClose();
            else if (e.key === 'ArrowUp' || e.key === '+' || ((e.key === ' ' || e.key === 'Enter') && !onControl)) k.add(k.tapSize);
            else if ((e.key === 'ArrowDown' || e.key === 'Backspace' || e.key === '-') && k.canTakeBack) k.add(-k.tapSize);
            else if (e.key === 'ArrowLeft') k.switchItem(-1);
            else if (e.key === 'ArrowRight') k.switchItem(1);
            else return;
            e.preventDefault();
            setTouched(true);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // pointer: a tap adds, a swipe down takes back, a sideways swipe changes item
    const start = useRef<{ x: number; y: number; id: number } | null>(null);
    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0 || !e.isPrimary) return; // a second finger resting on the screen neither counts nor cancels
        start.current = {x: e.clientX, y: e.clientY, id: e.pointerId};
        e.currentTarget.setPointerCapture?.(e.pointerId); // a swipe that leaves the screen edge still lands
    };
    const onPointerUp = (e: React.PointerEvent) => {
        const s = start.current;
        start.current = null;
        if (!s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        setTouched(true);
        if (Math.abs(dy) >= SWIPE_PX && Math.abs(dy) > Math.abs(dx)) {
            if (dy > 0 && canTakeBack) add(-tapSize);
            else if (dy < 0) add(tapSize);
        } else if (Math.abs(dx) >= SWIPE_PX) {
            switchItem(dx < 0 ? 1 : -1);
        } else {
            add(tapSize);
        }
    };

    const title = item ? item.name : showStep ? prog!.name! : counter.name;
    const subtitle = item
        ? `${counter.name} · item ${fi + 1} of ${steps.length}`
        : showStep ? `${counter.name} · step ${prog!.index + 1} of ${steps.length}`
            : beat ? beatLine(counter) : null;
    const gap = Math.round(Math.abs(target - value) * 10000) / 10000;
    const status = limit
        ? (value > target ? `${gap} ${unit} over the limit` : `${gap} ${unit} left under the limit`)
        : met ? (beat && !item ? 'Beat your last one' : `${item ? item.name : 'Target'} met`)
            : beat && !item ? beatExplainer(counter.cadence)
                : `${gap} ${unit} to go`;
    const total = (item || showStep) ? `${stats.todayCount} / ${stats.todayTarget} in total` : null;
    const next = showStep ? steps[prog!.index + 1] : undefined;

    return createPortal(
        <div className={`fc ${met ? 'is-met' : ''} ${cheer ? 'is-cheer' : ''} ${limit && value > target ? 'is-over' : ''}`} role="dialog" aria-modal="true" aria-label={`${counter.name} clicker`}
             style={{'--fc-h': hue} as React.CSSProperties}>
            {/* the whole screen is the button; Space/Enter on it add too */}
            <button type="button" className="fc-surface" autoFocus aria-label={`Add ${tapSize} to ${title}. Swipe down to take back.`}
                    onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => { start.current = null; }}
                    onClick={e => { if (e.detail === 0) e.preventDefault(); }} onContextMenu={e => e.preventDefault()}>
                <span className="fc-count" aria-hidden="true">
                    {roll && roll.from !== value && (
                        <span key={`out-${roll.key}`} className={`fc-num fc-out-${roll.dir}`}>{roll.from}</span>
                    )}
                    <span key={`in-${roll?.key ?? 0}`} className={`fc-num ${roll ? `fc-in-${roll.dir}` : ''}`}>{value}</span>
                </span>
                {target > 0 && !beat && <span className="fc-target" aria-hidden="true">{limit ? 'limit' : 'of'} {target} {unit}</span>}
            </button>

            <header className="fc-bar fc-top">
                <button type="button" className="fc-icon" aria-label="Close clicker" onClick={onClose}><X size={22}/></button>
                <div className="fc-title">
                    <h2><ClipText text={title} max={item || showStep ? 24 : 48}/></h2>
                    {subtitle && <p>{subtitle}</p>}
                </div>
                <span className="fc-items">
                    {item && steps.length > 1 && <>
                        <button type="button" className="fc-icon" aria-label="Previous item" onClick={() => switchItem(-1)}><ChevronLeft size={22}/></button>
                        <button type="button" className="fc-icon" aria-label="Next item" onClick={() => switchItem(1)}><ChevronRight size={22}/></button>
                    </>}
                    <button type="button" className="fc-icon" aria-pressed={sound} aria-label={sound ? 'Tap sound on' : 'Tap sound off'}
                            title={sound ? 'Tap sound on (this device)' : 'Tap sound off (this device)'} onClick={toggleSound}>
                        {sound ? <Volume2 size={20}/> : <VolumeX size={20}/>}
                    </button>
                </span>
            </header>

            <footer className="fc-bar fc-bottom">
                <p className="fc-status" aria-live="polite">
                    <span className="sr-only">{value}{target > 0 && !beat ? ` of ${target}` : ''}. </span>
                    {status}{total ? ` · ${total}` : ''}
                    {next && !met && <> · then <strong><ClipText text={next.name} max={20}/></strong></>}
                </p>
                <div className="fc-steps">
                    <button type="button" className="fc-pill" disabled={!canTakeBack} onClick={() => add(-tapSize)} aria-label={`Take back ${tapSize}`}>
                        <Minus size={16} aria-hidden="true"/>{tapSize}
                    </button>
                    {(counter.quickSteps || [5, 10]).filter(n => n !== tapSize).map(n => (
                        <button key={n} type="button" className="fc-pill" onClick={() => add(n)} aria-label={`Add ${n}`}>+{n}</button>
                    ))}
                </div>
                {!touched && <p className="fc-hint" aria-hidden="true">Tap anywhere to add {tapSize} · swipe down to take back{item && steps.length > 1 ? ' · swipe sideways for the next item' : ''}</p>}
            </footer>
        </div>,
        getAppRoot() ?? document.body
    );
}
