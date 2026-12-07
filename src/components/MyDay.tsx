import * as React from 'react';
import {useEffect, useRef, useState} from 'react';
import {Clock, Target, X, ZoomIn, ZoomOut, Package, ChevronDown, ChevronUp, Check} from 'lucide-react';
import ConfirmModal from './ConfirmModal';
import BaseModal from './BaseModal';
import MyDayMaker from './MyDayMaker';
import type {TemplateBlock} from '../types/routine';

import {bundleSubBlocks, getGoalColor, parseDuration} from '../utils';
import {storageManager} from '../services/storageManager';
import {buildTimelineScale} from '../utils/timelineScale';
import {readableInk} from '../utils/colors';

const cleanBlockName = (name?: string) => (name || '').replace(/^\[(.*)\]$/, '$1').trim() || 'Untitled';

const formatTime = (minutes: number) => {
    const h = Math.floor(minutes / 60);
    const m = (minutes % 60).toString().padStart(2, '0');
    const ampm = h >= 12 && h < 24 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return `${displayH}:${m} ${ampm}`;
};

/** "4:30 – 5:00 PM": the meridiem once when both ends share it, so names keep their room on narrow screens. */
const formatRange = (start: number, end: number) => {
    const a = formatTime(start), b = formatTime(end);
    return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
};

const formatTime24 = (minutes: number) => {
    const h = Math.floor(minutes / 60).toString().padStart(2, '0');
    const m = (minutes % 60).toString().padStart(2, '0');
    return `${h}:${m}`;
};

const parseTime = (timeStr: string, referenceMins?: number): number | null => {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const raw = timeStr.trim().toLowerCase();
    if (!raw) return null;

    const hasPM = raw.includes('pm') || raw.includes('p');
    const hasAM = raw.includes('am') || raw.includes('a');

    // Remove letters and whitespace to extract numeric time parts
    const clean = raw.replace(/[apm\s]/g, '');
    if (!clean) return null;

    let h = 0;
    let m = 0;

    if (clean.includes(':')) {
        const parts = clean.split(':');
        if (parts[0] === undefined || parts[1] === undefined) return null;
        h = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
    } else if (clean.includes('.')) {
        const parts = clean.split('.');
        if (parts[0] === undefined || parts[1] === undefined) return null;
        h = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
    } else if (clean.length === 3 || clean.length === 4) {
        // Handle military / compact time like "930", "1030", "1100"
        const splitIdx = clean.length === 3 ? 1 : 2;
        const candidateH = parseInt(clean.slice(0, splitIdx), 10);
        const candidateM = parseInt(clean.slice(splitIdx), 10);
        if (!isNaN(candidateH) && !isNaN(candidateM) && candidateM >= 0 && candidateM <= 59 && candidateH <= 24) {
            h = candidateH;
            m = candidateM;
        } else {
            h = parseInt(clean, 10);
            m = referenceMins !== undefined ? (referenceMins % 60) : 0;
        }
    } else {
        h = parseInt(clean, 10);
        // If minutes were not entered (e.g. user just typed or changed the hour "11" or "9"),
        // preserve the existing minutes from referenceMins instead of wiping them out
        m = referenceMins !== undefined ? (referenceMins % 60) : 0;
    }

    if (isNaN(h) || isNaN(m)) return null;
    if (m < 0 || m > 59) return null;

    if (hasPM) {
        if (h < 12) h += 12;
    } else if (hasAM) {
        if (h === 12) h = 0;
    } else if (referenceMins !== undefined) {
        // If AM/PM wasn't explicitly typed, check context of reference time (e.g. block is PM)
        const refH = Math.floor(referenceMins / 60);
        if (refH >= 12 && refH < 24) {
            if (h < 12) h += 12;
        } else if (refH === 0 && h === 12) {
            h = 0;
        }
    }

    if (h < 0 || h > 24) return null;
    if (h === 24) h = 0;

    return h * 60 + m;
};

interface BlockTimeInputsProps {
    block: any;
    onUpdate: (blockId: string, newStartTime: number, newDuration: number) => void;
}

const BlockTimeInputs: React.FC<BlockTimeInputsProps> = ({block, onUpdate}) => {
    const actualStart = block.actualStartTime ?? block.startTime;
    const actualDuration = block.actualDuration ?? block.duration;

    const [startVal, setStartVal] = useState(formatTime(actualStart));
    const [endVal, setEndVal] = useState(formatTime((actualStart + actualDuration) % 1440));
    const isEditingRef = React.useRef(false);
    const hiddenPickerStartRef = React.useRef<HTMLInputElement>(null);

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

    return (<div
        className="time-block-meta no-drag"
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
        <Clock
            size={11}
            color="currentColor"
            style={{cursor: 'pointer', flexShrink: 0, opacity: 0.85}}
            onClick={(e) => {
                e.stopPropagation();
                if (hiddenPickerStartRef.current && (hiddenPickerStartRef.current as any).showPicker) {
                    try {
                        (hiddenPickerStartRef.current as any).showPicker();
                    } catch {
                    }
                }
            }}
        />
        {/* Hidden native time picker input for Clock icon trigger */}
        <input
            ref={hiddenPickerStartRef}
            type="time"
            value={formatTime24(actualStart)}
            onChange={(e) => {
                handleCommitStart(e.target.value);
            }}
            aria-hidden="true"
            style={{
                position: 'absolute', opacity: 0, pointerEvents: 'none', width: 0, height: 0
            }}
            tabIndex={-1}
        />
        <input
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
                width: '70px',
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
                    width: '70px',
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
                width: '70px',
                textAlign: 'center',
                boxSizing: 'border-box',
                flexShrink: 0
            }}
            title="Edit end time (e.g. 11pm, 12am, 23:00). Arrow keys adjust hour."
        />
        )}
    </div>);
};

const calculateNextStartTime = (blocks: TemplateBlock[]) => {
    let startMinutes;
    if (blocks.length > 0) {
        const lastBlock = blocks.reduce((prev, current) => (prev.startTime + prev.duration > current.startTime + current.duration) ? prev : current);
        startMinutes = lastBlock.startTime + lastBlock.duration;
        startMinutes = Math.ceil(startMinutes / 15) * 15;
    } else {
        const now = new Date();
        startMinutes = Math.floor((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
    }
    if (startMinutes > 1440 - 15) startMinutes = 1440 - 15;
    return startMinutes;
};

export interface LaidOutBlock extends TemplateBlock {
    originalId?: string;
    actualStartTime?: number;
    actualDuration?: number;
    isWrapFirst?: boolean;
    isWrapSecond?: boolean;
    colIndex?: number;
    width?: number;
    left?: number;
}

/** Shortest a block is ever drawn, in px; also used for overlap so short blocks never draw over their neighbours. */
const MIN_BLOCK_PX = 32; // one readable line: title + time (D60 elastic scale)

function getLayout(blocks: TemplateBlock[], zoom = 1): LaidOutBlock[] {
    if (!blocks || blocks.length === 0) return [];

    const processedBlocks: LaidOutBlock[] = [];
    blocks.forEach(b => {
        if (b.startTime + b.duration > 1440) {
            processedBlocks.push({
                ...b,
                originalId: b.id,
                duration: 1440 - b.startTime,
                actualStartTime: b.startTime,
                actualDuration: b.duration,
                isWrapFirst: true
            });
            processedBlocks.push({
                ...b,
                id: b.id + '_wrap',
                originalId: b.id,
                startTime: 0,
                duration: b.startTime + b.duration - 1440,
                actualStartTime: b.startTime,
                actualDuration: b.duration,
                isWrapSecond: true
            });
        } else {
            processedBlocks.push({...b, originalId: b.id, actualStartTime: b.startTime, actualDuration: b.duration});
        }
    });

    const sorted = [...processedBlocks].sort((a, b) => a.startTime - b.startTime || b.duration - a.duration);
    // The elastic scale (utils/timelineScale) gives every block its minimum height inside its own minutes,
    // so columns are needed only for blocks that really overlap in time; touching blocks stack.
    void zoom;
    const drawnEnd = (b: LaidOutBlock) => b.startTime + b.duration;
    const groups: LaidOutBlock[][] = [];
    let currentGroup: LaidOutBlock[] = [];
    let currentGroupEnd = 0;

    sorted.forEach(block => {
        if (currentGroup.length === 0) {
            currentGroup.push(block);
            currentGroupEnd = drawnEnd(block);
        } else if (block.startTime < currentGroupEnd) {
            currentGroup.push(block);
            currentGroupEnd = Math.max(currentGroupEnd, drawnEnd(block));
        } else {
            groups.push(currentGroup);
            currentGroup = [block];
            currentGroupEnd = drawnEnd(block);
        }
    });
    if (currentGroup.length > 0) groups.push(currentGroup);

    const laidOutBlocks: LaidOutBlock[] = [];
    groups.forEach(group => {
        const columns: LaidOutBlock[][] = [];
        group.forEach(block => {
            let placed = false;
            for (let i = 0; i < columns.length; i++) {
                const col = columns[i];
                if (!col) continue;
                const lastBlock = col[col.length - 1];
                if (!lastBlock || drawnEnd(lastBlock) <= block.startTime) {
                    col.push(block);
                    block.colIndex = i;
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                block.colIndex = columns.length;
                columns.push([block]);
            }
        });

        const numCols = columns.length;
        group.forEach(block => {
            block.width = 100 / numCols;
            block.left = (block.colIndex || 0) * block.width;
            laidOutBlocks.push(block);
        });
    });

    return laidOutBlocks;
}


export interface Habit {
    id: string;
    name: string;
    time?: string;
    color?: string;
    routineGoalId?: string;
    isPublic?: boolean;

    [key: string]: any;
}

export interface Block {
    id: string;
    originalId?: string;
    name: string;
    startTime: number;
    duration: number;
    actualStartTime?: number;
    actualDuration?: number;
    color?: string;
    routineGoalId?: string;
    isWrapFirst?: boolean;
    isWrapSecond?: boolean;
    colIndex?: number;
    width?: number;
    left?: number;
    isPublic?: boolean;

    [key: string]: any;
}

export interface Template {
    id: string;
    name: string;
    blocks: Block[];
}

export interface MyDayProps {
    isPublicView?: boolean;
    templates: Template[];
    setTemplates: React.Dispatch<React.SetStateAction<Template[]>>;
    activeTemplateId: string;
    setActiveTemplateId: React.Dispatch<React.SetStateAction<string>>;
    dayMapping: Record<string, string>;
    setDayMapping: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    updateActiveRoutine?: (updates: Partial<{
        templates: Template[], activeTemplateId: string, dayMapping: Record<string, string>, habits: Habit[]
    }>) => void;
    habits: Habit[];
    routineGoals?: any[];
    lifeGoals?: any[];
    activeRoutine?: any;
}


export default function MyDay({
                                  isPublicView,
                                  templates,
                                  setTemplates,
                                  activeTemplateId,
                                  setActiveTemplateId,
                                  dayMapping,
                                  setDayMapping,
                                  updateActiveRoutine,
                                  habits,
                                  routineGoals = [],
                                  lifeGoals = [],
                                  activeRoutine
                              }: MyDayProps) {
    const [newTemplateName, setNewTemplateName] = useState('');
    const [expandedBundleIds, setExpandedBundleIds] = useState<Record<string, boolean>>({});
    // Inline editing for blocks now, no block modal needed

    // Track scroll position of timeline container
    const [dragHoverMins, setDragHoverMins] = useState<number | null>(null);
    const [isEditingTemplateName, setIsEditingTemplateName] = useState(false);
    const [editingTemplateName, setEditingTemplateName] = useState('');
    const [showNewTemplateModal, setShowNewTemplateModal] = useState(false);
    const [confirmConfig, setConfirmConfig] = useState<any>(null);
    const [showMobileGoals, setShowMobileGoals] = useState(false);

    const [zoomLevel, setZoomLevel] = useState(1);
    const [currentTimeMins, setCurrentTimeMins] = useState(() => {
        const now = new Date();
        return now.getHours() * 60 + now.getMinutes();
    });

    useEffect(() => {
        const interval = setInterval(() => {
            const now = new Date();
            setCurrentTimeMins(now.getHours() * 60 + now.getMinutes());
        }, 60000);
        return () => clearInterval(interval);
    }, []);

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

    const handleZoomIn = () => {
        setZoomLevel(prev => Math.min(prev + 0.25, 3));
    };

    const handleZoomOut = () => {
        setZoomLevel(prev => Math.max(prev - 0.25, 0.5));
    };

    const activeTemplate = templates.find((t: Template) => t.id === activeTemplateId);
    const laidOutBlocks = activeTemplate ? getLayout(activeTemplate.blocks, zoomLevel) : [];
    const scale = buildTimelineScale(laidOutBlocks, zoomLevel, MIN_BLOCK_PX);
    // Now / past / done read only for today's own template (another day's template has no "now").
    const todayDate = new Date();
    const todayKey = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;
    const isTodayTemplate = !!activeTemplate && (activeRoutine as any)?.dayMapping?.[todayDate.toLocaleDateString('en-US', {weekday: 'long'})] === activeTemplate.id;
    const todayLog: Record<string, unknown> = (activeRoutine as any)?.dailyLogs?.[todayKey] || {};
    const todayName = new Date().toLocaleDateString('en-US', {weekday: 'long'});
    const nowNext = (() => {
        if (!activeTemplate || dayMapping?.[todayName] !== activeTemplateId) return null;
        const blocks = [...(activeTemplate.blocks || [])]
            .filter((b: any) => (b.duration || 0) > 0)
            .sort((a: any, b: any) => (a.startTime ?? 0) - (b.startTime ?? 0));
        const current = blocks.find((b: any) => (b.startTime ?? 0) <= currentTimeMins && currentTimeMins < (b.startTime ?? 0) + b.duration);
        const next = blocks.find((b: any) => (b.startTime ?? 0) > currentTimeMins);
        if (!current && !next && blocks.length === 0) return null;
        return {current, next};
    })();
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

    // Open on today's template (and switch again when the date rolls over). Picking another template is a
    // preview: it holds until the next open or the next day, so a past preview never hides today's plan.
    // Waits for the first file read, or the file's older choice would overwrite the snap.
    const todaysTemplateId = dayMapping?.[todayName];
    const snappedDay = useRef<string | null>(null);
    const [fileReady, setFileReady] = useState(false);
    useEffect(() => { let live = true; storageManager.fileReady.then(() => { if (live) setFileReady(true); }); return () => { live = false; }; }, []);
    useEffect(() => {
        if (!fileReady || !todaysTemplateId || snappedDay.current === todayName) return;
        snappedDay.current = todayName;
        if (todaysTemplateId !== activeTemplateId && templates.some((t: Template) => t.id === todaysTemplateId)) setActiveTemplateId(todaysTemplateId);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- only on open and on a new day, never on a manual preview
    }, [fileReady, todayName, todaysTemplateId]);

    const createAndSetTemplate = (newTemplate: Template) => {
        const newId = newTemplate.id;
        const updates: any = {};
        updates.templates = [...templates, newTemplate];

        // Assign unassigned days to the newly created/duplicated template
        const updatedMapping = {...dayMapping};
        let mappingChanged = false;
        days.forEach(day => {
            if (!updatedMapping[day] || updatedMapping[day] === '') {
                updatedMapping[day] = newId;
                mappingChanged = true;
            }
        });
        if (mappingChanged) {
            updates.dayMapping = updatedMapping;
        }

        updates.activeTemplateId = newId;

        if (updateActiveRoutine) {
            updateActiveRoutine(updates);
        } else {
            setTemplates(updates.templates);
            if (updates.dayMapping) setDayMapping(updates.dayMapping);
            setActiveTemplateId(updates.activeTemplateId);
        }
    };

    const addTemplate = (e: React.SyntheticEvent) => {
        e.preventDefault();
        if (!newTemplateName.trim()) return;
        const cleanName = newTemplateName.trim();
        createAndSetTemplate({id: Date.now().toString(), name: cleanName, blocks: []});
        setNewTemplateName('');
    };

    useEffect(() => {
        const handleFab = () => setShowMobileGoals(prev => !prev);

        const handleMobileAdd = (e: Event) => {
            const customEvent = e as CustomEvent;
            const habit = customEvent.detail;
            if (!activeTemplateId) return;

            const duration = parseDuration(habit.time || '30m');
            let startMinutes = 0;

            setTemplates(currentTemplates => {
                const updatedTemplates = currentTemplates.map((t: Template) => {
                    if (t.id === activeTemplateId) {
                        let newBlocks = [...t.blocks];
                        startMinutes = calculateNextStartTime(newBlocks);

                        newBlocks.push({
                            id: Date.now().toString(),
                            name: habit.name,
                            startTime: startMinutes,
                            duration: duration,
                            color: habit.color || 'var(--accent)',
                            routineGoalId: habit.id || ''
                        });
                        return {...t, blocks: newBlocks};
                    }
                    return t;
                });

                if (updateActiveRoutine) {
                    updateActiveRoutine({templates: updatedTemplates});
                }

                return updatedTemplates;
            });

            // Close the routine drawer
            window.dispatchEvent(new CustomEvent('close-routine-drawer'));
        };

        window.addEventListener('fab:add-myday', handleFab);
        window.addEventListener('myday-add-habit-mobile', handleMobileAdd);
        return () => {
            window.removeEventListener('fab:add-myday', handleFab);
            window.removeEventListener('myday-add-habit-mobile', handleMobileAdd);
        };
    }, [activeTemplateId, templates, updateActiveRoutine, setTemplates]);

    const handleNewClick = () => {
        setShowNewTemplateModal(true);
    };

    const saveTemplateName = (e: React.SyntheticEvent) => {
        e.preventDefault();
        if (!editingTemplateName.trim()) {
            setIsEditingTemplateName(false);
            return;
        }
        const cleanName = editingTemplateName.trim();
        const updatedTemplates = templates.map((t: Template) => t.id === activeTemplateId ? {
            ...t, name: cleanName
        } : t);
        if (updateActiveRoutine) {
            updateActiveRoutine({templates: updatedTemplates});
        } else {
            setTemplates(updatedTemplates);
        }
        setIsEditingTemplateName(false);
    };

    const duplicateTemplate = () => {
        if (!activeTemplate) return;
        createAndSetTemplate({...activeTemplate, id: Date.now().toString(), name: `${activeTemplate.name} (Copy)`});
    };

    const deleteTemplate = () => {
        setConfirmConfig({
            title: 'Delete Template',
            message: `do you wanna delete ${activeTemplate?.name}?`,
            isDanger: true,
            onConfirm: () => {
                const newTemplates = templates.filter((t: Template) => t.id !== activeTemplateId);

                let finalTemplates;
                let newActiveId;

                if (newTemplates.length === 0) {
                    newActiveId = Date.now().toString();
                    finalTemplates = [{id: newActiveId, name: 'Vanilla whatchadoin', blocks: []}];
                } else {
                    finalTemplates = newTemplates;
                    newActiveId = newTemplates[0]!.id;
                }

                const updates: any = {};
                updates.templates = finalTemplates;
                updates.activeTemplateId = newActiveId;

                // Remove references in dayMapping
                const updatedMapping = {...dayMapping};
                let mappingChanged = false;
                Object.keys(updatedMapping).forEach(day => {
                    if (updatedMapping[day] === activeTemplateId) {
                        updatedMapping[day] = newTemplates.length === 0 ? newActiveId : '';
                        mappingChanged = true;
                    }
                });
                if (mappingChanged) {
                    updates.dayMapping = updatedMapping;
                }

                // Clean up habits pointing to the deleted template
                if (habits && habits.length > 0) {
                    const updatedHabits = habits.map(h => {
                        const curTIds = Array.isArray(h.templateIds) && h.templateIds.length > 0
                            ? h.templateIds
                            : (h.templateId ? [h.templateId] : ['all']);

                        if (curTIds.includes(activeTemplateId)) {
                            const filteredTIds = curTIds.filter(id => id !== activeTemplateId);
                            const nextTIds = filteredTIds.length > 0 ? filteredTIds : ['all'];
                            return {
                                ...h,
                                templateIds: nextTIds,
                                templateId: nextTIds[0] || 'all'
                            };
                        }
                        return h;
                    });
                    updates.habits = updatedHabits;
                }

                if (updateActiveRoutine) {
                    updateActiveRoutine(updates);
                } else {
                    setTemplates(updates.templates);
                    setActiveTemplateId(updates.activeTemplateId);
                    if (updates.dayMapping) setDayMapping(updates.dayMapping);
                }
                setConfirmConfig(null);
            },
            onCancel: () => setConfirmConfig(null)
        });
    };

    const timelineGridRef = React.useRef<HTMLDivElement>(null);

    const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    };

    const updateBlockTime = (blockId: string, newStartTime: number, newDuration: number) => {
        let updatedTemplates = templates.map((t: Template) => {
            if (t.id === activeTemplateId) {
                return {
                    ...t, blocks: t.blocks.map((b: Block) => b.id === blockId ? {
                        ...b, startTime: newStartTime, duration: newDuration
                    } : b)
                };
            }
            return t;
        });

        if (updateActiveRoutine) {
            updateActiveRoutine({templates: updatedTemplates});
        } else {
            setTemplates(updatedTemplates);
        }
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
        setShowMobileGoals(false);
        if (!activeTemplateId) return;

        const gridEl = timelineGridRef.current || e.currentTarget;
        const rect = gridEl.getBoundingClientRect();
        const clientY = (typeof e.clientY === 'number' && e.clientY !== 0) ? e.clientY : ((e.nativeEvent as any)?.clientY ?? (e.nativeEvent as any)?.changedTouches?.[0]?.clientY ?? (e.nativeEvent as any)?.touches?.[0]?.clientY ?? 0);
        const y = clientY - rect.top;

        const startMinutes = getSnappedMinutes(y);

        const source = e.dataTransfer.getData('source');

        let updatedTemplates = templates.map((t: Template) => {
            if (t.id === activeTemplateId) {
                let newBlocks = [...t.blocks];
                if (source === 'sidebar') {
                    const task = e.dataTransfer.getData('task');
                    const timeStr = e.dataTransfer.getData('time');
                    const color = e.dataTransfer.getData('color');
                    const routineGoalId = e.dataTransfer.getData('routineGoalId');
                    const duration = parseDuration(timeStr);

                    const linkedHabit = habits?.find((h: any) => h.id === routineGoalId);
                    const isPublicBlock = (e.dataTransfer.getData('isPublic') === 'true') || linkedHabit?.isPublic || task.includes('[public]');

                    newBlocks.push({
                        id: Date.now().toString(),
                        name: task,
                        startTime: startMinutes,
                        duration: duration,
                        color: color,
                        routineGoalId: routineGoalId,
                        isPublic: isPublicBlock
                    });
                } else if (source === 'bundle') {
                    const rawPayload = e.dataTransfer.getData('bundlePayload');
                    if (rawPayload) {
                        try {
                            const bundleData = JSON.parse(rawPayload);
                            const {subBlocks, duration: totalDuration} = bundleSubBlocks(bundleData);
                            const isPublicBlock = e.dataTransfer.getData('isPublic') === 'true';

                            newBlocks.push({
                                id: Date.now().toString(),
                                name: bundleData.name,
                                startTime: startMinutes,
                                duration: totalDuration,
                                color: bundleData.color || subBlocks[0]?.color || 'var(--accent)',
                                isBundle: true,
                                bundleId: bundleData.id,
                                subBlocks: subBlocks,
                                isPublic: isPublicBlock
                            });
                        } catch (err) {
                            console.error('Failed to parse bundle drop', err);
                        }
                    }
                } else if (source === 'timeline') {
                    const blockId = e.dataTransfer.getData('blockId');
                    const blockIndex = newBlocks.findIndex(b => b.id === blockId);
                    if (blockIndex !== -1 && newBlocks[blockIndex]) {
                        newBlocks[blockIndex] = {...newBlocks[blockIndex]!, startTime: startMinutes};
                    }
                }
                return {...t, blocks: newBlocks};
            }
            return t;
        });

        if (updateActiveRoutine) {
            updateActiveRoutine({templates: updatedTemplates});
        } else {
            setTemplates(updatedTemplates);
        }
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


    const deleteBlock = (id: string) => {
        let updatedTemplates = templates.map((t: Template) => {
            if (t.id === activeTemplateId) {
                return {...t, blocks: t.blocks.filter((b: Block) => b.id !== id)};
            }
            return t;
        });

        if (updateActiveRoutine) {
            updateActiveRoutine({templates: updatedTemplates});
        } else {
            setTemplates(updatedTemplates);
        }
    };

    const sortedMobileGoals = (habits || []).filter((h: any) => !isPublicView || h.isPublic || (h.name || '').includes('[public]'));


    return (<div className="timeline-inner"
                 style={{
                     position: 'relative',
                     flex: 1,
                     width: '100%',
                     display: 'flex',
                     flexDirection: 'column',
                     minWidth: 0,
                     minHeight: 0
                 }}>
        <MyDayMaker
            templates={templates}
            activeTemplateId={activeTemplateId}
            setActiveTemplateId={setActiveTemplateId}
            activeTemplate={activeTemplate}
            dayMapping={dayMapping}
            setDayMapping={setDayMapping}
            days={days}
            handleNewClick={handleNewClick}
            setIsEditingTemplateName={setIsEditingTemplateName}
            setEditingTemplateName={setEditingTemplateName}
            duplicateTemplate={duplicateTemplate}
            deleteTemplate={deleteTemplate}
        />

        {nowNext && (
            <div className="now-card" aria-live="polite">
                <div className="now-card-main">
                    <span className="now-card-label">{nowNext.current ? 'Now' : 'Free now'}</span>
                    <span className="now-card-title">{nowNext.current ? cleanBlockName(nowNext.current.name) : (nowNext.next ? 'Nothing scheduled' : 'Day complete')}</span>
                </div>
                <div className="now-card-sub">
                    {nowNext.current && <span>until {formatTime(nowNext.current.startTime + nowNext.current.duration)}</span>}
                    {nowNext.next && <span>Next: {cleanBlockName(nowNext.next.name)} at {formatTime(nowNext.next.startTime)}</span>}
                </div>
            </div>
        )}

        <div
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
                            const hasPublicSubs = subBlocks.some((s: any) => s.isPublic || (s.name || '').includes('[public]'));
                            isMasked = !hasPublicSubs && subBlocks.length > 0;
                        } else {
                            const linkedHabit = habits?.find((h: any) => h.id === block.routineGoalId);
                            const isBlockPublic = (block as any).isPublic || block.name?.includes('[public]') || linkedHabit?.isPublic || (linkedHabit?.name || '').includes('[public]');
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
                    const isDone = isTodayTemplate && !isBundleBlock && (todayLog[String(block.routineGoalId)] === true || !!todayLog[`instance_${block.originalId || block.id}`]);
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

                                <BlockTimeInputs block={block} onUpdate={updateBlockTime}/>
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
                                        if (isPublicView && !sub.isPublic && !(sub.name || '').includes('[public]')) {
                                            return null;
                                        }
                                        const subStart = block.startTime + (sub.startTimeOffset || 0);
                                        const subEnd = subStart + (sub.duration || 0);
                                        const isSubCompleted = activeRoutine?.dailyLogs?.[todayKey]?.[sub.habitId] || false;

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
                                    deleteBlock(block.originalId || block.id);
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
        </div>


        {/* Footer */}
        <div className="pane-footer">
            <div style={{
                display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap'
            }}>
                <Clock size={14} color="var(--accent)" style={{flexShrink: 0}}/>
                {(() => {
                    let unallocatedMins = 24 * 60;
                    if (activeTemplate && activeTemplate.blocks) {
                        const intervals = (activeTemplate.blocks || []).map((b: any) => [b.startTime ?? 0, (b.startTime ?? 0) + (b.duration || 0)]);
                        intervals.sort((a: number[], b: number[]) => (a[0] || 0) - (b[0] || 0));
                        let allocated = 0;
                        let currentStart = -1;
                        let currentEnd = -1;
                        for (const [start, end] of intervals as [number, number][]) {
                            if (currentEnd < start) {
                                if (currentStart !== -1) {
                                    allocated += currentEnd - currentStart;
                                }
                                currentStart = start;
                                currentEnd = end;
                            } else {
                                currentEnd = Math.max(currentEnd, end);
                            }
                        }
                        if (currentStart !== -1) {
                            allocated += currentEnd - currentStart;
                        }
                        unallocatedMins -= allocated;
                    }
                    const h = Math.floor(unallocatedMins / 60);
                    const m = unallocatedMins % 60;
                    return `Free Time: ${h}h ${m}m`;
                })()}
            </div>

            {/* Zoom Controls */}
            <div style={{
                display: 'flex', alignItems: 'center', gap: '4px'
            }}>
                <button className="hit-44"
                    onClick={handleZoomOut}
                    title="Zoom Out"
                    style={{
                        background: 'transparent',
                        border: 'none',
                        borderRadius: '50%',
                        padding: '2px',
                        color: 'var(--text-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        transition: 'all 0.2s'
                    }}
                    onMouseEnter={e => {
                        e.currentTarget.style.color = 'var(--accent)';
                        e.currentTarget.style.background = 'color-mix(in srgb, var(--ink) 5%, transparent)';
                    }}
                    onMouseLeave={e => {
                        e.currentTarget.style.color = 'var(--text-secondary)';
                        e.currentTarget.style.background = 'transparent';
                    }}
                >
                    <ZoomOut size={16}/>
                </button>

                <div style={{
                    color: 'var(--text-secondary)',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    textAlign: 'center',
                    minWidth: '40px',
                    pointerEvents: 'none',
                    userSelect: 'none'
                }}>
                    {Math.round(zoomLevel * 100)}%
                </div>

                <button className="hit-44"
                    onClick={handleZoomIn}
                    title="Zoom In"
                    style={{
                        background: 'transparent',
                        border: 'none',
                        borderRadius: '50%',
                        padding: '2px',
                        color: 'var(--text-secondary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        transition: 'all 0.2s'
                    }}
                    onMouseEnter={e => {
                        e.currentTarget.style.color = 'var(--accent)';
                        e.currentTarget.style.background = 'color-mix(in srgb, var(--ink) 5%, transparent)';
                    }}
                    onMouseLeave={e => {
                        e.currentTarget.style.color = 'var(--text-secondary)';
                        e.currentTarget.style.background = 'transparent';
                    }}
                >
                    <ZoomIn size={16}/>
                </button>
            </div>
        </div>

        {/* Habits Drawer (Mobile Goals) */}
        {showMobileGoals && (<div
            className="mobile-drawer-overlay hide-on-desktop"
            onClick={() => setShowMobileGoals(false)}
        />)}
        <div className={`panel pane right-pane hide-on-desktop ${showMobileGoals ? 'drawer-open' : ''}`}
             style={{display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden', minHeight: 0}}>
            <div className="panel-header" style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '16px 24px',
                borderBottom: '1px solid var(--panel-border)'
            }}>
                <h2 style={{margin: 0, display: 'flex', alignItems: 'center', gap: '8px'}}>
                    <Target size={18} color="var(--accent)"/>
                    Habits
                </h2>
                <button
                    type="button"
                    aria-label="Close"
                    className="icon-btn"
                    onClick={() => setShowMobileGoals(false)}
                    style={{padding: '8px', background: 'var(--panel-border)', borderRadius: '50%'}}
                >
                    <X size={18}/>
                </button>
            </div>

            <div style={{
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
                padding: '24px',
                paddingTop: '16px',
                overflowY: 'auto'
            }}>
                <p style={{margin: 0, marginBottom: '16px', fontSize: '12px', color: 'var(--text-secondary)'}}>
                    Tap to add to schedule, or drag if on desktop.
                </p>
                <div className="mobile-goals-grid">
                    {/* Habit Bundles */}
                    {(activeRoutine?.habitBundles || []).map((bundle: any) => {
                        const totalDur = (bundle.items || []).reduce((acc: number, item: any) => acc + (Number(item.duration) || 0), 0);
                        const bundleColor = bundle.color || (bundle.items && bundle.items[0]?.color) || 'var(--accent)';
                        return (
                            <div
                                key={bundle.id}
                                draggable
                                onDragStart={(e) => {
                                    e.dataTransfer.setData('source', 'bundle');
                                    e.dataTransfer.setData('bundlePayload', JSON.stringify(bundle));
                                    e.dataTransfer.setData('task', bundle.name);
                                    e.dataTransfer.setData('time', `${totalDur}m`);
                                    e.dataTransfer.setData('color', bundleColor);
                                    e.dataTransfer.setData('isPublic', 'true');
                                    setTimeout(() => setShowMobileGoals(false), 0);
                                }}
                                onClick={() => {
                                    if (!activeTemplateId) return;
                                    let updatedTemplates = templates.map((t: Template) => {
                                        if (t.id === activeTemplateId) {
                                            let newBlocks = [...t.blocks];
                                            const startMinutes = calculateNextStartTime(newBlocks);
                                            const {subBlocks} = bundleSubBlocks(bundle);

                                            newBlocks.push({
                                                id: Date.now().toString(),
                                                name: bundle.name,
                                                startTime: startMinutes,
                                                duration: totalDur,
                                                color: bundleColor,
                                                isBundle: true,
                                                bundleId: bundle.id,
                                                subBlocks: subBlocks,
                                                isPublic: true
                                            });
                                            return { ...t, blocks: newBlocks };
                                        }
                                        return t;
                                    });
                                    if (updateActiveRoutine) {
                                        updateActiveRoutine({ templates: updatedTemplates });
                                    } else {
                                        setTemplates(updatedTemplates);
                                    }
                                    setShowMobileGoals(false);
                                }}
                                style={{
                                    background: 'color-mix(in srgb, var(--accent) 8%, transparent)',
                                    padding: '8px 12px',
                                    borderRadius: '8px',
                                    border: `1px solid color-mix(in srgb, ${bundleColor} 50%, transparent)`,
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    width: '100%',
                                    boxSizing: 'border-box'
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <Package size={14} style={{ color: bundleColor }} />
                                    <span style={{ fontWeight: 600 }}>{bundle.name}</span>
                                </div>
                                <span style={{ fontSize: '11px', color: 'var(--accent)', fontWeight: 600 }}>
                                    {totalDur}m ({(bundle.items || []).length} habits)
                                </span>
                            </div>
                        );
                    })}

                    {sortedMobileGoals.length === 0 && (activeRoutine?.habitBundles || []).length === 0 ? (<div style={{
                        color: 'var(--text-secondary)',
                        fontSize: '12px',
                        textAlign: 'center',
                        width: '100%',
                        padding: '24px 0'
                    }}>
                        No goals/habits found.
                    </div>) : (sortedMobileGoals.map(habit => {
                        const habitColor = getGoalColor(habit, routineGoals, lifeGoals)[0] || 'var(--accent)';
                        return (<div
                            key={habit.id}
                            draggable
                            onDragStart={(e) => {
                                e.dataTransfer.setData('source', 'sidebar');
                                e.dataTransfer.setData('task', habit.name);
                                e.dataTransfer.setData('time', habit.time || '30m');
                                e.dataTransfer.setData('color', habitColor);
                                e.dataTransfer.setData('routineGoalId', habit.id);
                                e.dataTransfer.setData('isPublic', (habit.isPublic || (habit.name || '').includes('[public]')) ? 'true' : 'false');
                                setTimeout(() => setShowMobileGoals(false), 0);
                            }}
                            onClick={() => {
                                if (!activeTemplateId) return;

                                // Tap to add logic for mobile (and desktop as shortcut)
                                const duration = parseDuration(habit.time || '30m');

                                let updatedTemplates = templates.map((t: Template) => {
                                    if (t.id === activeTemplateId) {
                                        let newBlocks = [...t.blocks];
                                        const startMinutes = calculateNextStartTime(newBlocks);

                                        newBlocks.push({
                                            id: Date.now().toString(),
                                            name: habit.name,
                                            startTime: startMinutes,
                                            duration: duration,
                                            color: habitColor,
                                            routineGoalId: habit.routineGoalId || habit.id,
                                            isPublic: habit.isPublic || (habit.name || '').includes('[public]')
                                        });
                                        return {...t, blocks: newBlocks};
                                    }
                                    return t;
                                });

                                if (updateActiveRoutine) {
                                    updateActiveRoutine({templates: updatedTemplates});
                                } else {
                                    setTemplates(updatedTemplates);
                                }
                                setShowMobileGoals(false);
                            }}
                            style={{
                                background: 'color-mix(in srgb, var(--ink) 5%, transparent)',
                                padding: '8px 12px',
                                borderRadius: '8px',
                                border: `1px solid color-mix(in srgb, ${habitColor} 50%, transparent)`,
                                cursor: 'pointer',
                                fontSize: '12px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                width: '100%',
                                boxSizing: 'border-box'
                            }}
                        >
                            <span style={{
                                flex: 1, wordBreak: 'break-word', whiteSpace: 'pre-wrap', lineHeight: 1.4
                            }}>{habit.name}</span>
                            <span style={{
                                color: 'var(--text-secondary)', fontSize: '10px', flexShrink: 0
                            }}>({habit.time || '30m'})</span>
                        </div>);
                    }))}
                </div>
            </div>
        </div>

        {/* Rename Modal */}
        <BaseModal
            isOpen={isEditingTemplateName}
            onClose={() => setIsEditingTemplateName(false)}
            title="Rename Template"
        >
            <form onSubmit={saveTemplateName}>
                <input name="auto_field_16" type="text" value={editingTemplateName}
                       onChange={e => setEditingTemplateName(e.target.value)}
                       style={{width: '100%', marginBottom: '16px'}}
                       autoFocus/>
                <div style={{display: 'flex', gap: '8px'}}>
                    <button type="submit" style={{flex: 1, color: 'var(--on-accent)'}}>Save</button>
                    <button type="button" className="secondary" onClick={() => setIsEditingTemplateName(false)}
                            style={{flex: 1}}>Cancel
                    </button>
                </div>
            </form>
        </BaseModal>

        {/* New Template Modal */}
        <BaseModal
            isOpen={showNewTemplateModal}
            onClose={() => setShowNewTemplateModal(false)}
            title="Create New Schedule"
        >
            <form onSubmit={(e) => {
                addTemplate(e);
                setShowNewTemplateModal(false);
            }}>
                <input name="auto_field_17" type="text" value={newTemplateName}
                       onChange={e => setNewTemplateName(e.target.value)}
                       placeholder="e.g. Vacation Day"
                       style={{width: '100%', marginBottom: '16px'}}
                       autoFocus/>
                <div style={{display: 'flex', gap: '8px'}}>
                    <button type="submit" style={{flex: 1, color: 'var(--on-accent)'}} disabled={!newTemplateName.trim()}>Create
                    </button>
                    <button type="button" className="secondary" onClick={() => setShowNewTemplateModal(false)}
                            style={{flex: 1}}>Cancel
                    </button>
                </div>
            </form>
        </BaseModal>

        {/* Confirm Modal */}
        {confirmConfig && (<ConfirmModal
            onCancel={confirmConfig.onCancel}
            onConfirm={confirmConfig.onConfirm}
            title={confirmConfig.title}
            message={confirmConfig.message}
            isDanger={confirmConfig.isDanger}
            confirmText={confirmConfig.confirmText}
        />)}
    </div>);
}