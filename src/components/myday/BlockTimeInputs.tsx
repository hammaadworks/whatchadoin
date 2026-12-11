import * as React from 'react';
import {useEffect, useState} from 'react';
import {Clock} from 'lucide-react';
import type {LaidOutBlock} from './layout';
import {formatRange, formatTime, formatTime24, parseTime} from './timeFormat';

interface BlockTimeInputsProps {
    block: LaidOutBlock;
    onUpdate: (blockId: string, newStartTime: number, newDuration: number) => void;
}

export const BlockTimeInputs: React.FC<BlockTimeInputsProps> = ({block, onUpdate}) => {
    const actualStart = block.actualStartTime ?? block.startTime;
    const actualDuration = block.actualDuration ?? block.duration;

    const [startVal, setStartVal] = useState(formatTime(actualStart));
    const [endVal, setEndVal] = useState(formatTime((actualStart + actualDuration) % 1440));
    const isEditingRef = React.useRef(false);
    const hiddenPickerStartRef = React.useRef<HTMLInputElement>(null);
    // Phones force fields to 16px (no iOS zoom), so the inline boxes came out bigger than every other block's time and
    // clipped ("12:50 PN"). On touch the time reads like any block's; a tap opens the boxes, leaving them closes them.
    const [coarse] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
    const [open, setOpen] = useState(false);
    const startInputRef = React.useRef<HTMLInputElement>(null);
    const pickedStartRef = React.useRef<string | null>(null);
    useEffect(() => { if (open) startInputRef.current?.focus(); }, [open]);

    useEffect(() => {
        if (!isEditingRef.current) {
            setStartVal(formatTime(actualStart));
            setEndVal(formatTime((actualStart + actualDuration) % 1440));
        }
    }, [actualStart, actualDuration]);

    const handleCommitStart = (newStartStr: string) => {
        isEditingRef.current = false;
        const sMins = parseTime(newStartStr, actualStart);
        if (sMins === null) {
            setStartVal(formatTime(actualStart));
            return;
        }

        // Maintain duration when shifting start time
        const currentDur = actualDuration;
        const newEndMins = (sMins + currentDur) % 1440;
        setStartVal(formatTime(sMins));
        setEndVal(formatTime(newEndMins));

        if (sMins !== actualStart) {
            onUpdate(block.originalId || block.id, sMins, currentDur);
        }
    };

    const handleCommitEnd = (newEndStr: string) => {
        isEditingRef.current = false;
        const currentStartMins = parseTime(startVal, actualStart) ?? actualStart;
        const currentEndMins = (currentStartMins + actualDuration) % 1440;
        const eMins = parseTime(newEndStr, currentEndMins);

        if (eMins === null) {
            setEndVal(formatTime((currentStartMins + actualDuration) % 1440));
            return;
        }

        let newDuration = eMins - currentStartMins;

        if (newDuration <= 0) {
            // Check for overnight wrap (e.g. 11:00 PM to 12:00 AM midnight or 1:00 AM)
            if (currentStartMins >= 12 * 60 && eMins <= 12 * 60) {
                newDuration = (1440 - currentStartMins) + eMins;
            } else {
                newDuration = 15;
            }
        }

        if (newDuration > 1440) newDuration = 1440;

        const committedEndMins = (currentStartMins + newDuration) % 1440;
        setStartVal(formatTime(currentStartMins));
        setEndVal(formatTime(committedEndMins));

        if (currentStartMins !== actualStart || newDuration !== actualDuration) {
            onUpdate(block.originalId || block.id, currentStartMins, newDuration);
        }
    };

    const stop = (e: React.SyntheticEvent) => e.stopPropagation();
    if (coarse && !open) return (<button
        type="button"
        className="time-block-time-btn no-drag"
        draggable={false}
        onMouseDown={stop}
        onTouchStart={stop}
        onPointerDown={stop}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        aria-label={`Edit time, ${formatRange(actualStart, (actualStart + actualDuration) % 1440)}`}
    >
        {formatRange(actualStart, (actualStart + actualDuration) % 1440)}
    </button>);

    return (<div
        className="time-block-meta no-drag"
        onBlur={(e) => { if (coarse && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
        draggable={false}
        onDragStart={(e) => {
            e.stopPropagation();
            e.preventDefault();
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
            color: 'inherit', // the block's ink, readable on its solid colour
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '3px',
            flexShrink: 0,
            cursor: 'default',
            userSelect: 'none',
            position: 'relative'
        }}
    >
        {/* Clock: a native time picker. iOS only opens its wheel when a real time field is tapped (showPicker on a
            hidden field does nothing there), so the field sits invisibly over the icon; desktop opens it via showPicker. */}
        <span style={{position: 'relative', display: 'inline-flex', flexShrink: 0, cursor: 'pointer'}}>
            <Clock size={11} color="currentColor" style={{opacity: 0.85}} aria-hidden="true"/>
            <input
                ref={hiddenPickerStartRef}
                type="time"
                aria-label="Pick start time"
                title="Pick start time"
                value={formatTime24(actualStart)}
                onClick={(e) => {
                    e.stopPropagation();
                    try { (e.currentTarget as any).showPicker?.(); } catch { /* the tap itself opens it on phones */ }
                }}
                onChange={(e) => {
                    // the iOS wheel fires a change per spin: on touch save once, when the picker closes
                    if (coarse) pickedStartRef.current = e.target.value;
                    else handleCommitStart(e.target.value);
                }}
                onBlur={() => {
                    const v = pickedStartRef.current;
                    pickedStartRef.current = null;
                    if (v) handleCommitStart(v);
                }}
                style={{position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: '32px', height: '32px', minWidth: 0, minHeight: 0, maxWidth: 'none', opacity: 0, cursor: 'pointer', padding: 0, margin: 0, border: 0}}
            />
        </span>
        <input
            ref={startInputRef}
            name={`start_time_${block.id}`}
            aria-label="Start time"
            type="text"
            value={startVal}
            draggable={false}
            onDragStart={(e) => {
                e.stopPropagation();
                e.preventDefault();
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onFocus={() => {
                isEditingRef.current = true;
            }}
            onChange={(e) => {
                setStartVal(e.target.value);
            }}
            onBlur={(e) => {
                handleCommitStart(e.target.value);
            }}
            onKeyDown={(e) => {
                if (e.key === 'Enter') {
                    (e.target as HTMLInputElement).blur();
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const cur = parseTime(startVal, actualStart) ?? actualStart;
                    const step = e.shiftKey ? 15 : 60;
                    const next = (cur + step) % 1440;
                    setStartVal(formatTime(next));
                    setEndVal(formatTime((next + actualDuration) % 1440));
                    onUpdate(block.originalId || block.id, next, actualDuration);
                } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const cur = parseTime(startVal, actualStart) ?? actualStart;
                    const step = e.shiftKey ? 15 : 60;
                    const prev = (cur - step + 1440) % 1440;
                    setStartVal(formatTime(prev));
                    setEndVal(formatTime((prev + actualDuration) % 1440));
                    onUpdate(block.originalId || block.id, prev, actualDuration);
                }
            }}
            style={{
                background: 'color-mix(in srgb, currentColor 12%, transparent)',
                border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
                borderRadius: '4px',
                color: 'inherit',
                fontSize: '12px',
                fontFamily: 'inherit',
                padding: '2px 2px',
                minHeight: '24px',
                outline: 'none',
                cursor: 'text',
                width: coarse ? '90px' : '70px',
                textAlign: 'center',
                boxSizing: 'border-box',
                flexShrink: 0
            }}
            title="Edit start time (e.g. 11pm, 10:30am, 23:00). Arrow keys adjust hour."
        />
        <span aria-hidden="true" style={{opacity: 0.7}}>-</span>
        {block.isBundle ? (
            <span
                style={{
                    background: 'color-mix(in srgb, currentColor 12%, transparent)',
                    border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
                    borderRadius: '4px',
                    color: 'inherit',
                    fontSize: '12px',
                    fontFamily: 'inherit',
                    padding: '2px 4px',
                    minHeight: '24px',
                    width: coarse ? '90px' : '70px',
                    textAlign: 'center',
                    boxSizing: 'border-box',
                    flexShrink: 0,
                    cursor: 'default'
                }}
                title={`Bundle duration is strictly set to ${actualDuration}m by its habits`}
            >
                {endVal}
            </span>
        ) : (
            <input
                name={`end_time_${block.id}`}
                aria-label="End time"
                type="text"
                value={endVal}
                draggable={false}
                onDragStart={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                }}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onFocus={() => {
                    isEditingRef.current = true;
                }}
                onChange={(e) => {
                    setEndVal(e.target.value);
                }}
                onBlur={(e) => {
                    handleCommitEnd(e.target.value);
                }}
            onKeyDown={(e) => {
                if (e.key === 'Enter') {
                    (e.target as HTMLInputElement).blur();
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const currentStartMins = parseTime(startVal, actualStart) ?? actualStart;
                    const currentEndMins = parseTime(endVal, (currentStartMins + actualDuration) % 1440) ?? ((currentStartMins + actualDuration) % 1440);
                    const step = e.shiftKey ? 15 : 60;
                    const nextEnd = (currentEndMins + step) % 1440;
                    let newDur = nextEnd - currentStartMins;
                    if (newDur <= 0) newDur = (1440 - currentStartMins) + nextEnd;
                    if (newDur > 1440) newDur = 1440;
                    setEndVal(formatTime((currentStartMins + newDur) % 1440));
                    onUpdate(block.originalId || block.id, currentStartMins, newDur);
                } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const currentStartMins = parseTime(startVal, actualStart) ?? actualStart;
                    const currentEndMins = parseTime(endVal, (currentStartMins + actualDuration) % 1440) ?? ((currentStartMins + actualDuration) % 1440);
                    const step = e.shiftKey ? 15 : 60;
                    const prevEnd = (currentEndMins - step + 1440) % 1440;
                    let newDur = prevEnd - currentStartMins;
                    if (newDur <= 0 && currentStartMins >= 12 * 60) newDur = (1440 - currentStartMins) + prevEnd;
                    if (newDur < 15) newDur = 15;
                    setEndVal(formatTime((currentStartMins + newDur) % 1440));
                    onUpdate(block.originalId || block.id, currentStartMins, newDur);
                }
            }}
            style={{
                background: 'color-mix(in srgb, currentColor 12%, transparent)',
                border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
                borderRadius: '4px',
                color: 'inherit',
                fontSize: '12px',
                fontFamily: 'inherit',
                letterSpacing: '-0.2px',
                padding: '2px 2px',
                minHeight: '24px',
                outline: 'none',
                cursor: 'text',
                width: coarse ? '90px' : '70px',
                textAlign: 'center',
                boxSizing: 'border-box',
                flexShrink: 0
            }}
            title="Edit end time (e.g. 11pm, 12am, 23:00). Arrow keys adjust hour."
        />
        )}
    </div>);
};
