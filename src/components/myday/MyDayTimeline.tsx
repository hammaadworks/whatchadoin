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
                                          onDrop
                                      }: MyDayTimelineProps) {
    const [expandedBundleIds, setExpandedBundleIds] = useState<Record<string, boolean>>({});
    const [dragHoverMins, setDragHoverMins] = useState<number | null>(null);

    const laidOutBlocks = getLayout(blocks, zoomLevel);
    const scale = buildTimelineScale(laidOutBlocks, zoomLevel, MIN_BLOCK_PX);

    // Open on what matters now: bring the current time about a third of the way down the pane.
    const timelineScrollRef = useRef<HTMLDivElement>(null);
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

    const getSnappedMinutes = (y: number) => {
        let mins = Math.floor(scale.minAt(y) / 15) * 15;
        if (mins < 0) return 0;
        if (mins > 1440 - 15) return 1440 - 15;
        return mins;
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setDragHoverMins(null);

        const gridEl = timelineGridRef.current || e.currentTarget;
        const rect = gridEl.getBoundingClientRect();
        const clientY = (typeof e.clientY === 'number' && e.clientY !== 0) ? e.clientY : ((e.nativeEvent as any)?.clientY ?? (e.nativeEvent as any)?.changedTouches?.[0]?.clientY ?? (e.nativeEvent as any)?.touches?.[0]?.clientY ?? 0);
        const y = clientY - rect.top;

        const startMinutes = getSnappedMinutes(y);
        onDrop(e.dataTransfer, startMinutes);
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const gridEl = timelineGridRef.current || e.currentTarget;
        const rect = gridEl.getBoundingClientRect();
        const clientY = (typeof e.clientY === 'number' && e.clientY !== 0) ? e.clientY : ((e.nativeEvent as any)?.clientY ?? (e.nativeEvent as any)?.changedTouches?.[0]?.clientY ?? (e.nativeEvent as any)?.touches?.[0]?.clientY ?? 0);
        const y = clientY - rect.top;
        let startMinutes = Math.floor(scale.minAt(y) / 15) * 15;
        if (startMinutes < 0) startMinutes = 0;
        if (startMinutes > 1440 - 15) startMinutes = 1440 - 15;
        setDragHoverMins(startMinutes);
    };

    useEffect(() => {
        const handleGlobalDragEnd = () => setDragHoverMins(null);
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

            {/* Hover Phantom Indicator */}
            {dragHoverMins !== null && (<div
                style={{
                    position: 'absolute',
                    top: `${scale.y(dragHoverMins)}px`,
                    left: '10px',
                    right: '20px',
                    height: `${Math.max(scale.y(dragHoverMins + 30) - scale.y(dragHoverMins), MIN_BLOCK_PX)}px`,
                    background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
                    border: '2px dashed var(--accent)',
                    borderRadius: '6px',
                    zIndex: 20,
                    pointerEvents: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '0 12px'
                }}
            >
                <span style={{
                    fontSize: '13px', fontWeight: 'bold', color: 'var(--accent)'
                }}>Drop to schedule at {formatTime(dragHoverMins)}</span>
            </div>)}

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
                    data-crowded={!isExpanded && (block.width ?? 100) < 60 ? 'true' : undefined}
                    draggable={!isMasked}
                    onDragStart={isMasked ? undefined : (e) => {
                        e.dataTransfer.setData('source', 'timeline');
                        e.dataTransfer.setData('blockId', block.originalId || block.id);
                        e.dataTransfer.effectAllowed = 'move';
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
                        padding: (block.duration <= 30 && !isExpanded) ? '2px 30px 2px 6px' : '6px 30px 6px 8px',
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
                                flex: (block.duration <= 30 && !isExpanded) ? 1 : 'none',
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
