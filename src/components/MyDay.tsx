import {TimerButton} from './timelog/HabitTimer';
import {isPublicItem, visibleIn} from '../utils/publicItems';
import {ymdLocal} from '../utils/localDate';
import * as React from 'react';
import {useEffect, useRef, useState} from 'react';
import {Clock, Target, X, ZoomIn, ZoomOut, Package} from 'lucide-react';
import BaseModal from './BaseModal';
import MyDayMaker from './MyDayMaker';
import MyDayTimeline from './myday/MyDayTimeline';
import {formatTime} from './myday/timeFormat';
import type {RoutineUpdate, Template} from './myday/types';
import type {Habit} from '../types/routine';

import {getGoalColor} from '../utils';
import {storageManager} from '../services/storageManager';
import {DAYS_OF_WEEK} from '../utils/time';
import {useTemplateActions} from '../hooks/useTemplateActions';

const cleanBlockName = (name?: string) => (name || '').replace(/^\[(.*)\]$/, '$1').trim() || 'Untitled';

const days: string[] = [...DAYS_OF_WEEK];

export interface MyDayProps {
    isPublicView?: boolean;
    templates: Template[];
    setTemplates: React.Dispatch<React.SetStateAction<Template[]>>;
    activeTemplateId: string;
    setActiveTemplateId: React.Dispatch<React.SetStateAction<string>>;
    dayMapping: Record<string, string>;
    setDayMapping: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    updateActiveRoutine?: (updates: RoutineUpdate) => void;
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
    // Inline editing for blocks now, no block modal needed
    const [isEditingTemplateName, setIsEditingTemplateName] = useState(false);
    const [editingTemplateName, setEditingTemplateName] = useState('');
    const [showNewTemplateModal, setShowNewTemplateModal] = useState(false);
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

    const handleZoomIn = () => {
        setZoomLevel(prev => Math.min(prev + 0.25, 3));
    };

    const handleZoomOut = () => {
        setZoomLevel(prev => Math.max(prev - 0.25, 0.5));
    };

    const activeTemplate = templates.find((t: Template) => t.id === activeTemplateId);
    // Now / past / done read only for today's own template (another day's template has no "now").
    const todayDate = new Date();
    const todayKey = ymdLocal(todayDate);
    const isTodayTemplate = !!activeTemplate && (activeRoutine as any)?.dayMapping?.[todayDate.toLocaleDateString('en-US', {weekday: 'long'})] === activeTemplate.id;
    const todayLog: Record<string, unknown> = (activeRoutine as any)?.dailyLogs?.[todayKey] || {};
    const todayName = new Date().toLocaleDateString('en-US', {weekday: 'long'});
    const nowNext = (() => {
        if (!activeTemplate || dayMapping?.[todayName] !== activeTemplateId) return null;
        const blocks = [...(activeTemplate.blocks || [])]
            .filter((b: any) => (b.duration || 0) > 0 && visibleIn(isPublicView)(b))
            .sort((a: any, b: any) => (a.startTime ?? 0) - (b.startTime ?? 0));
        const current = blocks.find((b: any) => (b.startTime ?? 0) <= currentTimeMins && currentTimeMins < (b.startTime ?? 0) + b.duration);
        const next = blocks.find((b: any) => (b.startTime ?? 0) > currentTimeMins);
        if (!current && !next && blocks.length === 0) return null;
        return {current, next};
    })();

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

    const {createTemplate, renameTemplate, duplicateTemplate, deleteTemplate, updateBlockTime, deleteBlock, dropBlock, addHabitBlock, addBundleBlock} = useTemplateActions({
        templates, setTemplates, activeTemplateId, setActiveTemplateId, activeTemplate, dayMapping, setDayMapping, updateActiveRoutine, habits
    });

    const addTemplate = (e: React.SyntheticEvent) => {
        e.preventDefault();
        if (!newTemplateName.trim()) return;
        const cleanName = newTemplateName.trim();
        createTemplate(cleanName);
        setNewTemplateName('');
    };

    useEffect(() => {
        const handleFab = () => setShowMobileGoals(prev => !prev);


        window.addEventListener('fab:add-myday', handleFab);
        return () => {
            window.removeEventListener('fab:add-myday', handleFab);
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
        renameTemplate(editingTemplateName.trim());
        setIsEditingTemplateName(false);
    };

    const handleTimelineDrop = (dataTransfer: DataTransfer, startMinutes: number) => {
        setShowMobileGoals(false);
        if (!activeTemplateId) return;
        dropBlock(dataTransfer, startMinutes);
    };

    const sortedMobileGoals = (habits || []).filter(visibleIn(isPublicView));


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
                    {nowNext.current?.habitId && !todayLog[nowNext.current.habitId] &&
                        <TimerButton habitId={nowNext.current.habitId} name={cleanBlockName(nowNext.current.name)}/>}
                </div>
                <div className="now-card-sub">
                    {nowNext.current && <span>until {formatTime(nowNext.current.startTime + nowNext.current.duration)}</span>}
                    {nowNext.next && <span>Next: {cleanBlockName(nowNext.next.name)} at {formatTime(nowNext.next.startTime)}</span>}
                </div>
            </div>
        )}

        <MyDayTimeline
            blocks={activeTemplate ? activeTemplate.blocks : []}
            zoomLevel={zoomLevel}
            currentTimeMins={currentTimeMins}
            isPublicView={isPublicView}
            habits={habits}
            isTodayTemplate={isTodayTemplate}
            todayLog={todayLog}
            onUpdateBlockTime={updateBlockTime}
            onDeleteBlock={deleteBlock}
            onDrop={handleTimelineDrop}
        />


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
        <div className={`panel pane right-pane hide-on-desktop myday-goals-pane ${showMobileGoals ? 'drawer-open' : ''}`}>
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
                                    addBundleBlock(bundle, totalDur, bundleColor);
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
                                e.dataTransfer.setData('habitId', habit.id);
                                e.dataTransfer.setData('isPublic', (isPublicItem(habit)) ? 'true' : 'false');
                                setTimeout(() => setShowMobileGoals(false), 0);
                            }}
                            onClick={() => {
                                if (!activeTemplateId) return;
                                addHabitBlock(habit);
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
    </div>);
}