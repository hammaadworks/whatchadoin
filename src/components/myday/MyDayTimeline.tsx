import * as React from 'react';
import {useEffect, useRef, useState} from 'react';
import {X, ChevronDown, ChevronUp, Check, Package} from 'lucide-react';
import type {Habit, TemplateBlock} from '../../types/routine';
import {isPublicItem} from '../../utils/publicItems';
import {buildTimelineScale} from '../../utils/timelineScale';
import {readableInk} from '../../utils/colors';
import {BlockTimeInputs} from './BlockTimeInputs';
import {getLayout, MIN_BLOCK_PX} from './layout';
import {formatRange, formatTime} from './timeFormat';
import {dispatchAppEvent} from '../../utils/events';

/** A transparent drag image: while moving a block, the drop marker is the only preview (it shows the real landing spot). */
const EMPTY_DRAG_IMAGE = typeof Image !== 'undefined' ? Object.assign(new Image(), {src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}) : null;

/** Same range as the zoom buttons (MyDay). */
const PINCH_MIN = 0.5;
const PINCH_MAX = 3;

export interface MyDayTimelineProps {
    /** The active template's blocks (none when no template is active). */
    blocks: TemplateBlock[];
    zoomLevel: number;
    currentTimeMins: number;
    isPublicView?: boolean;
    habits: Habit[];
    /** Now / past / done read only for today's own template (another day's template has no "now"). */
    isTodayTemplate: boolean;
    todayLog: Record<string, unknown>;
    onUpdateBlockTime: (blockId: string, newStartTime: number, newDuration: number) => void;
    onDeleteBlock: (blockId: string) => void;
    /** A drop on the grid, already snapped to a 15-minute start. */
    onDrop: (dataTransfer: DataTransfer, startMinutes: number) => void;
    /** Pinch (two fingers, or a trackpad pinch) sets the zoom: spread to zoom in, pinch to zoom out. */
    onZoomChange?: (zoom: number) => void;
}

/** The day's timeline: hour grid, now line, drag/drop surface and the laid-out blocks. */
export default function MyDayTimeline({
                                          blocks,
                                          zoomLevel,
                                          currentTimeMins,
                                          isPublicView,
                                          habits,
                                          isTodayTemplate,
                                          todayLog,
                                          onUpdateBlockTime,
                                          onDeleteBlock,
                                          onDrop,
                                          onZoomChange
                                      }: MyDayTimelineProps) {
    const [expandedBundleIds, setExpandedBundleIds] = useState<Record<string, boolean>>({});
    const [dragHoverMins, setDragHoverMins] = useState<number | null>(null);
    /** The block being moved: where it was grabbed (minutes below its start), its length and look. Null for drags from the habit list. */
    const [moving, setMovingState] = useState<{id: string; grabMins: number; duration: number; name: string; color?: string} | null>(null);
    // The handlers read the ref: a dragend can re-render before the drop handler runs, and state would read null there.
    const movingRef = useRef(moving);
    const setMoving = (m: typeof moving) => { movingRef.current = m; setMovingState(m); };
    const lastTap = useRef<{id: string; at: number; x: number; y: number} | null>(null);

    const laidOutBlocks = getLayout(blocks, zoomLevel);
    const scale = buildTimelineScale(laidOutBlocks, zoomLevel, MIN_BLOCK_PX);

    // Open on what matters now: bring the current time about a third of the way down the pane.
    const timelineScrollRef = useRef<HTMLDivElement>(null);

    // Pinch to zoom the timeline (his ask 2026-12-11). The page itself never zooms (viewport locked, iOS), so the
    // gesture is ours: two fingers on the timeline, or ctrl+wheel (what a Mac trackpad pinch sends). The time under
    // the fingers stays under them.
    const zoomRef = useRef(zoomLevel);
    zoomRef.current = zoomLevel;
    const onZoomRef = useRef(onZoomChange);
    onZoomRef.current = onZoomChange;
    useEffect(() => {
        const el = timelineScrollRef.current;
        if (!el) return;
        const apply = (next: number, clientY: number) => {
            const z = Math.round(Math.min(PINCH_MAX, Math.max(PINCH_MIN, next)) * 20) / 20;
            const prev = zoomRef.current;
            if (!onZoomRef.current || z === prev) return;
            const y = clientY - el.getBoundingClientRect().top;
            const anchor = (el.scrollTop + y) / prev;
            zoomRef.current = z;
            onZoomRef.current(z);
            requestAnimationFrame(() => { el.scrollTop = anchor * z - y; });
        };
        let pinch: {dist: number; zoom: number} | null = null;
        const dist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
        const midY = (t: TouchList) => (t[0]!.clientY + t[1]!.clientY) / 2;
        const onStart = (e: TouchEvent) => {
            if (e.touches.length !== 2) return;
            pinch = {dist: dist(e.touches) || 1, zoom: zoomRef.current};
            e.stopPropagation(); // a second finger is a pinch, never the start of a block drag
        };
        const onMove = (e: TouchEvent) => {
            if (!pinch || e.touches.length !== 2) return;
            e.preventDefault();
            // no stopPropagation: the block under the first finger must see this move, or its pending hold-to-drag
            // (mobile-drag-drop, 150 ms) is never cancelled and a drag starts mid-pinch
            apply(pinch.zoom * (dist(e.touches) / pinch.dist), midY(e.touches));
        };
        const onEnd = (e: TouchEvent) => { if (e.touches.length < 2) pinch = null; };
        const onWheel = (e: WheelEvent) => {
            if (!e.ctrlKey) return;
            e.preventDefault();
            apply(zoomRef.current * Math.exp(-e.deltaY / 100), e.clientY);
        };
        el.addEventListener('touchstart', onStart, {capture: true, passive: true});
        el.addEventListener('touchmove', onMove, {capture: true, passive: false});
        el.addEventListener('touchend', onEnd, {capture: true});
        el.addEventListener('touchcancel', onEnd, {capture: true});
        el.addEventListener('wheel', onWheel, {passive: false});
        return () => {
            el.removeEventListener('touchstart', onStart, {capture: true});
            el.removeEventListener('touchmove', onMove, {capture: true});
            el.removeEventListener('touchend', onEnd, {capture: true});
            el.removeEventListener('touchcancel', onEnd, {capture: true});
            el.removeEventListener('wheel', onWheel);
        };
    }, []);
    const hasAutoScrolled = useRef(false);
    useEffect(() => {
        const el = timelineScrollRef.current;
        if (!el || hasAutoScrolled.current) return;
        hasAutoScrolled.current = true;
        const target = scale.y(currentTimeMins) + 12 - el.clientHeight / 3;
        el.scrollTop = Math.max(0, target);
    }, [currentTimeMins, zoomLevel]);

    const timelineGridRef = React.useRef<HTMLDivElement>(null);

    const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    };

    /** The block's new start: the cursor minus where the block was grabbed, so it lands where its top edge is shown. */
    const getSnappedMinutes = (y: number) => {
        const mins = Math.round((scale.minAt(y) - (movingRef.current?.grabMins ?? 0)) / 15) * 15;
        return Math.min(Math.max(mins, 0), 1440 - 15);
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation(); // the grid and the scroll box both listen: handle one drop once
        setDragHoverMins(null);

        const gridEl = timelineGridRef.current || e.currentTarget;
        const rect = gridEl.getBoundingClientRect();
        const clientY = (typeof e.clientY === 'number' && e.clientY !== 0) ? e.clientY : ((e.nativeEvent as any)?.clientY ?? (e.nativeEvent as any)?.changedTouches?.[0]?.clientY ?? (e.nativeEvent as any)?.touches?.[0]?.clientY ?? 0);
        const y = clientY - rect.top;

        const startMinutes = getSnappedMinutes(y);
        setMoving(null);
        onDrop(e.dataTransfer, startMinutes);
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const gridEl = timelineGridRef.current || e.currentTarget;
        const rect = gridEl.getBoundingClientRect();
        const clientY = (typeof e.clientY === 'number' && e.clientY !== 0) ? e.clientY : ((e.nativeEvent as any)?.clientY ?? (e.nativeEvent as any)?.changedTouches?.[0]?.clientY ?? (e.nativeEvent as any)?.touches?.[0]?.clientY ?? 0);
        const y = clientY - rect.top;
        setDragHoverMins(getSnappedMinutes(y));
    };

    useEffect(() => {
        // after the drop handler, which still needs the grab point
        const handleGlobalDragEnd = () => setTimeout(() => { setDragHoverMins(null); setMoving(null); }, 0);
        window.addEventListener('dragend', handleGlobalDragEnd);
        window.addEventListener('touchend', handleGlobalDragEnd); // Catch touch ends too for polyfill safety
        return () => {
            window.removeEventListener('dragend', handleGlobalDragEnd);
            window.removeEventListener('touchend', handleGlobalDragEnd);
        };
    }, []);

    return (<div
        ref={timelineScrollRef}
        className="timeline-scroll"
        tabIndex={0}
        role="region"
        aria-label="Day timeline"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
    >
        <div
            ref={timelineGridRef}
            className="timeline-grid"
            data-dragging={dragHoverMins !== null ? "true" : undefined}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragEnter={handleDragEnter}
            style={{'--zoom': zoomLevel, minHeight: `${scale.height}px`} as React.CSSProperties}
        >
            {/* Hours Grid (12 AM to 11 PM) */}
            {Array.from({length: 24}).map((_, idx) => {
                const i = idx;
                const isNoon = i === 12;
                const displayTime = i === 0 ? '12 AM' : i < 12 ? `${i} AM` : i === 12 ? '12 PM' : `${i - 12} PM`;
                return (<div key={i} className="time-slot" style={{height: `${scale.y(i * 60 + 60) - scale.y(i * 60)}px`}}>
                    <div className="time-label" style={{
                        fontWeight: isNoon ? 'bold' : 'normal',
                        color: isNoon ? 'var(--accent)' : 'var(--text-secondary)'
                    }}>
                        {displayTime}
                    </div>
                    {/* Day split into 4-hour quarters (4, 8, 12, 16, 20): quiet neutral dashes, noon a little stronger.
                        No colour or glow, so they never read as a status or an event. */}
                    {i % 4 === 0 && i !== 0 && (<div aria-hidden="true" style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        height: '1px',
                        backgroundImage: `linear-gradient(to right, color-mix(in srgb, var(--ink) ${isNoon ? 28 : 16}%, transparent) 40%, transparent 40%)`,
                        backgroundSize: '10px 1px',
                        backgroundRepeat: 'repeat-x',
                        zIndex: 1
                    }}/>)}
                    {/* Subtle 30m grid line */}
                    <div style={{
                        position: 'absolute',
                        top: `${scale.y(i * 60 + 30) - scale.y(i * 60)}px`,
                        left: 0,
                        right: 0,
                        borderBottom: '1px dotted color-mix(in srgb, var(--ink) 3%, transparent)'
                    }}/>
                </div>);
            })}

            {/* Current Time Indicator */}
            {currentTimeMins >= 0 && currentTimeMins <= 1440 && (<div
                style={{
                    position: 'absolute',
                    top: `${scale.y(currentTimeMins)}px`,
                    left: '-60px',
                    right: 0,
                    borderBottom: '2px solid var(--accent)',
                    zIndex: 15,
                    pointerEvents: 'none'
                }}
            >
                <div style={{
                    position: 'absolute',
                    left: 0,
                    top: '-4px',
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: 'var(--accent)'
                }}/>
                <div style={{
                    position: 'absolute',
                    left: '12px',
                    top: '-8px',
                    fontSize: '10px',
                    fontWeight: 'bold',
                    color: 'var(--on-accent)',
                    background: 'var(--accent)',
                    padding: '1px 4px',
                    borderRadius: '4px',
                    boxShadow: '0 2px 4px rgba(0,0,0,0.3)',
                    whiteSpace: 'nowrap'
                }}>
                    {formatTime(currentTimeMins)}
                </div>
            </div>)}

            {/* Drop marker: the moved block at its real length, exactly where it will land */}
            {dragHoverMins !== null && (() => {
                const dur = moving?.duration || 30;
                const top = scale.y(dragHoverMins);
                const tint = moving?.color || 'var(--accent)';
                return (<div
                    className="drop-marker"
                    style={{
                        position: 'absolute',
                        top: `${top}px`,
                        left: '10px',
                        right: '20px',
                        height: `${Math.max(scale.y(dragHoverMins + dur) - top, MIN_BLOCK_PX)}px`,
                        background: `color-mix(in srgb, ${tint} 55%, var(--bg))`,
                        border: '2px dashed var(--accent)',
                        borderTop: '3px solid var(--accent)',
                        borderRadius: '4px',
                        zIndex: 50, // above blocks, even a hovered one that opened up (z 40)
                        pointerEvents: 'none',
                        display: 'flex',
                        alignItems: 'flex-start',
                        padding: '2px 8px',
                        boxShadow: '0 8px 24px rgb(0 0 0 / 0.35)'
                    }}
                >
                    <span style={{
                        fontSize: '12px', fontWeight: 700, color: 'var(--on-accent)', background: 'var(--accent)', padding: '1px 8px', borderRadius: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%'
                    }}>{moving ? `${moving.name} · ` : ''}{formatRange(dragHoverMins, dragHoverMins + dur)}</span>
                </div>);
            })()}

            {/* Overlapping GCal-style Blocks */}
            {laidOutBlocks.map(block => {
                const hex = block.color || 'var(--text-strong)';
                const isBundleBlock = !!block.isBundle;
                const subBlocks = block.subBlocks || [];
                const isExpanded = isBundleBlock && !!expandedBundleIds[block.originalId || block.id];

                let isMasked = false;
                if (isPublicView) {
                    if (isBundleBlock) {
                        const hasPublicSubs = subBlocks.some(isPublicItem);
                        isMasked = !hasPublicSubs && subBlocks.length > 0;
                    } else {
                        const linkedHabit = habits?.find((h: any) => h.id === block.habitId);
                        const isBlockPublic = isPublicItem(block) || isPublicItem(linkedHabit);
                        isMasked = !isBlockPublic;
                    }
                }

                // A bundle's fill shows each member's share of the time, top to bottom, in its own colour.
                let bundleFill: string | undefined = undefined;
                if (isBundleBlock && subBlocks.length > 1) {
                    const totalDur = block.duration || 1;
                    let accum = 0;
                    const stops: string[] = [];
                    subBlocks.forEach((sub: any) => {
                        const subColor = sub.color || 'var(--accent)';
                        const startPct = ((accum / totalDur) * 100).toFixed(1);
                        accum += (sub.duration || 0);
                        const endPct = ((accum / totalDur) * 100).toFixed(1);
                        stops.push(`${subColor} ${startPct}% ${endPct}%`);
                    });
                    bundleFill = `linear-gradient(to bottom, ${stops.join(', ')})`;
                }

                // Solid blocks in the habit's own colour, ink picked for contrast (no tint, no "now" glow; past blocks grey a little, see data-past).
                const ink = readableInk(block.color);
                const isDone = isTodayTemplate && !isBundleBlock && (todayLog[String(block.habitId)] === true || !!todayLog[`instance_${block.originalId || block.id}`]);
                // Once the clock passes a block's end it greys a little (his ask 2026-12-07); colour still reads.
                const isPast = isTodayTemplate && block.startTime + block.duration <= currentTimeMins;
                const blockTop = scale.y(block.startTime);
                const blockPx = scale.y(block.startTime + block.duration) - blockTop;
                const minH = isExpanded ? Math.max(blockPx, 60 + subBlocks.length * 24) : blockPx;

                return (<div
                    key={block.id}
                    className={`time-block ${isBundleBlock ? 'bundle-container-block' : ''}`}
                    tabIndex={0}
                    role="group"
                    aria-label={isMasked ? 'Private block' : `${block.name}, ${formatTime(block.startTime)}`}
                    data-compact={!isExpanded && (blockPx < 56 || (block.width ?? 100) < 60) ? 'true' : undefined}
                    data-done={isDone ? 'true' : undefined}
                    data-past={isPast ? 'true' : undefined}
                    data-moving={moving?.id === block.id ? 'true' : undefined}
                    data-crowded={!isExpanded && (block.width ?? 100) < 60 ? 'true' : undefined}
                    draggable={!isMasked}
                    onPointerUp={isMasked || isBundleBlock || !block.habitId ? undefined : (e) => {
                        // Double tap (phone) or double click (PC) opens the habit's info; own timing because iOS
                        // web views don't fire dblclick reliably. Taps on the block's own controls don't count.
                        if ((e.target as HTMLElement).closest('button, input, select, textarea, .no-drag')) return;
                        const last = lastTap.current;
                        const now = e.timeStamp;
                        if (last && last.id === block.id && now - last.at < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24) {
                            lastTap.current = null;
                            dispatchAppEvent('open-habit-info', String(block.habitId));
                        } else lastTap.current = {id: block.id, at: now, x: e.clientX, y: e.clientY};
                    }}
                    onDragStart={isMasked ? undefined : (e) => {
                        e.dataTransfer.setData('source', 'timeline');
                        e.dataTransfer.setData('blockId', block.originalId || block.id);
                        e.dataTransfer.effectAllowed = 'move';
                        const grabMins = scale.minAt(blockTop + (e.clientY - e.currentTarget.getBoundingClientRect().top)) - block.startTime;
                        setMoving({id: block.id, grabMins: Math.max(0, grabMins), duration: block.duration, name: block.name, color: block.color});
                        if (EMPTY_DRAG_IMAGE) e.dataTransfer.setDragImage(EMPTY_DRAG_IMAGE, 0, 0);
                    }}
                    style={{
                        top: `${blockTop}px`,
                        height: isExpanded ? 'auto' : `${blockPx - 2}px`, // 2px air between stacked blocks
                        minHeight: `${minH}px`,
                        left: `calc(10px + ${block.left}%)`,
                        width: `calc(${block.width}% - 14px)`,
                        backgroundColor: hex,
                        backgroundImage: bundleFill,
                        color: ink,
                        border: `1px solid color-mix(in srgb, ${hex} 75%, #000)`,
                        boxShadow: isExpanded ? '0 10px 28px rgba(0,0,0,0.45)' : undefined, // CSS owns rest + hover elevation
                        position: 'absolute',
                        padding: (block.duration <= 30 && !isExpanded) ? '2px 30px 2px 6px' : '2px 30px 6px 6px', // same top-left as short blocks: title and time line up on every block
                        borderRadius: '4px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        justifyContent: 'flex-start',
                        gap: '4px',
                        touchAction: 'pan-y',
                        opacity: block.isWrapSecond && !isPast ? 0.9 : undefined, // past opacity lives in CSS (data-past)
                        zIndex: isExpanded ? 35 : (block.colIndex || 1)
                    }}
                >
                    {!isMasked && (<>
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            width: '100%',
                            gap: '6px',
                            flexWrap: (block.duration <= 30 && !isExpanded) ? 'nowrap' : 'wrap',
                            minWidth: 0
                        }}>
                            <div className="time-block-title" style={{
                                color: 'inherit',
                                fontWeight: '600',
                                fontSize: '13px',
                                marginBottom: '0',
                                paddingRight: '4px',
                                whiteSpace: (block.duration <= 30 && !isExpanded) ? 'nowrap' : 'normal',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                flex: 1, // every block: title takes the row, so the time sits at the right edge (same place on short and tall blocks)
                                minWidth: 0
                            }}>
                                {isBundleBlock && <Package size={13} style={{ flexShrink: 0 }} />}
                                {isDone && <Check size={13} strokeWidth={3} aria-label="done" style={{ flexShrink: 0 }} />}
                                <span style={{overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0}}>{isBundleBlock ? `[${block.name}]` : block.name}</span>
                            </div>

                            <span className="time-block-range">
                                {formatRange(block.startTime, (block.startTime + block.duration) % 1440)}
                            </span>

                            {/* Accordion toggle for bundle */}
                            {isBundleBlock && subBlocks.length > 0 && (
                                <button
                                    type="button"
                                    className="no-drag"
                                    draggable={false}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onTouchStart={(e) => e.stopPropagation()}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const bId = block.originalId || block.id;
                                        setExpandedBundleIds(prev => ({
                                            ...prev,
                                            [bId]: !prev[bId]
                                        }));
                                    }}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '3px',
                                        background: `color-mix(in srgb, currentColor ${isExpanded ? 22 : 12}%, transparent)`,
                                        border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
                                        borderRadius: '12px',
                                        padding: '2px 8px',
                                        minHeight: '24px',
                                        fontSize: '12px',
                                        color: 'inherit',
                                        cursor: 'pointer',
                                        fontWeight: 600,
                                        transition: 'all 0.15s ease',
                                        flexShrink: 0
                                    }}
                                    title={isExpanded ? "Collapse habits list" : "Show habits in bundle"}
                                >
                                    {isExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                                    <span>{isExpanded ? 'Hide' : `${subBlocks.length} habits`}</span>
                                </button>
                            )}

                            <BlockTimeInputs block={block} onUpdate={onUpdateBlockTime}/>
                        </div>

                        {/* YouTube Comments-Style Accordion Reveal */}
                        {isBundleBlock && isExpanded && (
                            <div
                                className="no-drag"
                                onMouseDown={(e) => e.stopPropagation()}
                                onTouchStart={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                style={{
                                    marginTop: '4px',
                                    padding: '6px',
                                    borderRadius: '4px',
                                    background: 'var(--surface)', // theme text inside stays readable on the solid fill
                                    color: 'var(--text-primary)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    width: '100%',
                                    cursor: 'default',
                                    userSelect: 'none'
                                }}
                            >
                                {subBlocks.map((sub: any, sIdx: number) => {
                                    if (isPublicView && !isPublicItem(sub)) {
                                        return null;
                                    }
                                    const subStart = block.startTime + (sub.startTimeOffset || 0);
                                    const subEnd = subStart + (sub.duration || 0);
                                    const isSubCompleted = !!todayLog[sub.habitId];

                                    return (
                                        <div
                                            key={sub.id || sIdx}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px',
                                                fontSize: '11px',
                                                color: 'var(--text-secondary)',
                                                padding: '2px 0'
                                            }}
                                        >
                                            <span style={{ opacity: 0.5, fontSize: '10px', fontFamily: 'monospace' }}>↳</span>
                                            <span
                                                style={{
                                                    width: '6px',
                                                    height: '6px',
                                                    borderRadius: '50%',
                                                    background: sub.color || hex,
                                                    flexShrink: 0
                                                }}
                                            />
                                            <span
                                                style={{
                                                    color: isSubCompleted ? 'var(--text-secondary)' : 'var(--text-primary)',
                                                    fontWeight: 500,
                                                    textDecoration: isSubCompleted ? 'line-through' : 'none',
                                                    flex: 1,
                                                    whiteSpace: 'nowrap',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis'
                                                }}
                                            >
                                                {sub.name}
                                            </span>
                                            <span style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>
                                                {sub.duration}m ({formatTime(subStart)} - {formatTime(subEnd)})
                                            </span>
                                            {isSubCompleted && (
                                                <Check size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        <button
                            className="no-drag"
                            aria-label="Delete time block"
                            draggable={false}
                            onDragStart={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            onTouchStart={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                                e.stopPropagation();
                                onDeleteBlock(block.originalId || block.id);
                            }}
                            style={{
                                position: 'absolute',
                                top: '2px',
                                right: '2px',
                                background: 'transparent',
                                border: 'none',
                                color: 'inherit',
                                cursor: 'pointer',
                                width: '24px',
                                height: '24px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: 0
                            }}
                        >
                            <X size={16}/>
                        </button>
                    </>)}
                </div>);
            })}
        </div>
    </div>);
}
