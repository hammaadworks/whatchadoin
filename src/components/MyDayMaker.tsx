import { useState } from 'react';
import { CalendarDays, ChevronDown, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import Dropdown from './Dropdown';
import BaseModal from './BaseModal';
import type { Template } from '../types/routine';

export interface MyDayMakerProps {
    templates: Template[];
    activeTemplateId: string;
    setActiveTemplateId: (id: string) => void;
    activeTemplate?: Template | null;
    dayMapping: Record<string, string>;
    setDayMapping: (mapping: Record<string, string>) => void;
    days: string[];
    handleNewClick: () => void;
    setIsEditingTemplateName: (isEditing: boolean) => void;
    setEditingTemplateName: (name: string) => void;
    duplicateTemplate: () => void;
    deleteTemplate: () => void;
}

export default function MyDayMaker({
    templates,
    activeTemplateId,
    setActiveTemplateId,
    activeTemplate,
    dayMapping,
    setDayMapping,
    days,
    handleNewClick,
    setIsEditingTemplateName,
    setEditingTemplateName,
    duplicateTemplate,
    deleteTemplate
}: MyDayMakerProps) {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const todayName = new Date().toLocaleDateString('en-US', {weekday: 'long'});
    const [pickedDay, setPickedDay] = useState<string | null>(null);
    // The day on show: the one tapped, else today if it uses this template, else the first day that does.
    const daysOfActive = days.filter(d => dayMapping[d] === activeTemplateId);
    const shownDay = pickedDay && (dayMapping[pickedDay] === activeTemplateId || !templates.some((t: Template) => t.id === dayMapping[pickedDay]))
        ? pickedDay
        : daysOfActive.includes(todayName) ? todayName : daysOfActive[0] ?? null;
    const otherDays = shownDay ? daysOfActive.filter(d => d !== shownDay) : [];
    const templateName = (id?: string) => templates.find((t: Template) => t.id === id)?.name ?? 'Unscheduled';

    /** Viewing only: shows the day's template; never changes the weekly mapping. */
    const showDay = (day: string) => {
        setPickedDay(day);
        const id = dayMapping[day];
        if (id && templates.some((t: Template) => t.id === id)) setActiveTemplateId(id);
    };

    /** The one deliberate way to change which template a day uses. */
    const assignDay = (day: string, templateId: string) => {
        setDayMapping({...dayMapping, [day]: templateId});
        if (templateId) setActiveTemplateId(templateId);
        setPickedDay(day);
    };

    const activeDaysArray = days.filter(d => dayMapping[d] === activeTemplateId);

    let activeDaysStr = 'Not scheduled';
    if (activeDaysArray.length > 0) {
        const hasMon = activeDaysArray.includes('Monday');
        const hasTue = activeDaysArray.includes('Tuesday');
        const hasWed = activeDaysArray.includes('Wednesday');
        const hasThu = activeDaysArray.includes('Thursday');
        const hasFri = activeDaysArray.includes('Friday');
        const hasSat = activeDaysArray.includes('Saturday');
        const hasSun = activeDaysArray.includes('Sunday');

        const hasAllWeekdays = hasMon && hasTue && hasWed && hasThu && hasFri;
        const hasBothWeekends = hasSat && hasSun;

        if (activeDaysArray.length === 7) activeDaysStr = 'Everyday';
        else if (hasAllWeekdays && hasSat && !hasSun) activeDaysStr = 'Weekdays & Saturday';
        else if (hasAllWeekdays && !hasSat && !hasSun) activeDaysStr = 'Weekdays';
        else if (hasBothWeekends && !hasMon && !hasTue && !hasWed && !hasThu && !hasFri) activeDaysStr = 'Weekends';
        else if (hasBothWeekends && hasMon && !hasTue && !hasWed && !hasThu && !hasFri) activeDaysStr = 'Monday & Weekends';
        else activeDaysStr = activeDaysArray.map(d => d.substring(0, 3)).join(', ');
    }

    return (
        <>
            {/* Minimal Sticky Header */}
            <div
                className="myday-maker-sticky"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsModalOpen(true); } }}
                onClick={() => setIsModalOpen(true)}
            >
                <div className="myday-maker-badge">
                    <div className="myday-maker-top-row">
                        <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>Template:</span>
                        <span style={{ fontSize: '14px', fontWeight: 'bold', color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            {activeTemplate?.name || 'Select'}
                            <ChevronDown size={14} />
                        </span>
                    </div>
                    <div className="myday-maker-divider" />
                    <span className="myday-maker-days" style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: '500' }} title={`Weekly Schedule: ${activeDaysStr}`}>
                        {activeDaysStr}
                    </span>
                </div>
            </div>

            {/* Configuration Modal */}
            <BaseModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                title="Templates & Weekly Schedule"
            >
                <div style={{display: 'flex', flexDirection: 'column', gap: '20px'}}>

                    {/* Template Selection */}
                    <div>
                        <label style={{
                            display: 'block',
                            marginBottom: '8px',
                            fontSize: '13px',
                            color: 'var(--text-secondary)'
                        }}>Current Template</label>
                        <Dropdown
                            value={activeTemplateId}
                            onChange={(val) => { setPickedDay(null); setActiveTemplateId(String(val)); }}
                            options={templates.map((t: Template) => ({value: t.id, label: t.name}))}
                            placeholder="Select Template..."
                        />
                    </div>

                    {/* Weekly Schedule: tapping a day only shows it; reassigning is the explicit dropdown below */}
                    <div className="th-active-on" style={{
                        background: 'color-mix(in srgb, var(--ink) 6%, transparent)',
                        padding: '16px 12px',
                        borderRadius: '12px',
                        border: '1px solid color-mix(in srgb, var(--ink) 5%, transparent)',
                        width: '100%',
                        boxSizing: 'border-box',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '14px'
                    }}>
                        <div style={{display: 'flex', alignItems: 'center', gap: '6px'}}>
                            <CalendarDays size={16} color="var(--accent)"/>
                            <span style={{fontSize: '14px', color: 'var(--text-primary)', fontWeight: '600'}}>Weekly Schedule</span>
                        </div>
                        <div className="day-btn-container" role="tablist" aria-label="Days of the week"
                             style={{display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', justifyItems: 'center', alignItems: 'center', width: '100%', boxSizing: 'border-box'}}>
                            {days.map(day => {
                                const isSelected = day === shownDay;
                                const isUnscheduled = !templates.some((t: Template) => t.id === dayMapping[day]);
                                const isToday = day === todayName;
                                return (
                                    <button
                                        key={day}
                                        type="button"
                                        role="tab"
                                        aria-selected={isSelected}
                                        onClick={() => showDay(day)}
                                        className={`day-btn ${isSelected ? 'active' : ''}`}
                                        title={`${day}${isToday ? ' (today)' : ''}: ${isUnscheduled ? 'unscheduled' : templateName(dayMapping[day])}`}
                                        style={{
                                            position: 'relative',
                                            width: '38px',
                                            height: '38px',
                                            maxWidth: '100%',
                                            aspectRatio: '1 / 1',
                                            borderRadius: '50%',
                                            padding: 0,
                                            fontSize: '11px',
                                            fontWeight: isSelected ? '700' : '600',
                                            border: isSelected ? '1.5px solid var(--accent)' : isUnscheduled ? '1px dashed var(--panel-border)' : '1px solid var(--panel-border)',
                                            background: isSelected ? 'var(--accent)' : 'color-mix(in srgb, var(--ink) 5%, transparent)',
                                            color: isSelected ? 'var(--on-accent)' : 'var(--text-secondary)',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            flexShrink: 0
                                        }}
                                    >
                                        {day.substring(0, 3)}
                                        {isToday && <span aria-hidden="true" style={{position: 'absolute', bottom: '4px', width: '4px', height: '4px', borderRadius: '50%', background: isSelected ? 'var(--on-accent)' : 'var(--accent)'}}/>}
                                    </button>
                                );
                            })}
                        </div>
                        {shownDay && (
                            <div style={{width: '100%', textAlign: 'left'}}>
                                <label style={{display: 'block', marginBottom: '8px', fontSize: '13px', color: 'var(--text-secondary)'}}>
                                    {shownDay} uses
                                </label>
                                <Dropdown
                                    value={dayMapping[shownDay] || ''}
                                    onChange={(val) => assignDay(shownDay, String(val))}
                                    options={[{value: '', label: 'Unscheduled'}, ...templates.map((t: Template) => ({value: t.id, label: t.name}))]}
                                    placeholder="Assign a template..."
                                />
                                {otherDays.length > 0 && (
                                    <div style={{marginTop: '8px', fontSize: '11px', color: 'var(--text-secondary)'}}>
                                        Also used on {otherDays.map(d => d.substring(0, 3)).join(', ')}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Actions */}
                    <div>
                        <label style={{
                            display: 'block',
                            marginBottom: '8px',
                            fontSize: '13px',
                            color: 'var(--text-secondary)'
                        }}>Template Actions</label>
                        <div className="th-actions"
                             style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
                            <button className="secondary action-btn" onClick={() => {
                                setIsModalOpen(false);
                                setEditingTemplateName(activeTemplate?.name || '');
                                setIsEditingTemplateName(true);
                            }} disabled={!activeTemplateId} style={{padding: '10px', justifyContent: 'center'}}>
                                <Pencil size={16}/> <span style={{marginLeft: '8px'}}>Rename</span>
                            </button>
                            <button className="secondary action-btn" onClick={() => {
                                setIsModalOpen(false);
                                handleNewClick();
                            }} style={{padding: '10px', justifyContent: 'center'}}>
                                <Plus size={16}/> <span style={{marginLeft: '8px'}}>New</span>
                            </button>
                            <button className="secondary action-btn" onClick={() => {
                                setIsModalOpen(false);
                                duplicateTemplate();
                            }} disabled={!activeTemplateId} style={{padding: '10px', justifyContent: 'center'}}>
                                <Copy size={16}/> <span style={{marginLeft: '8px'}}>Duplicate</span>
                            </button>
                            <button className="secondary template-delete-btn action-btn" onClick={() => {
                                setIsModalOpen(false);
                                deleteTemplate();
                            }} disabled={!activeTemplateId} style={{
                                padding: '10px',
                                justifyContent: 'center',
                                color: 'var(--danger)',
                                borderColor: 'color-mix(in srgb, var(--danger) 30%, transparent)'
                            }}>
                                <Trash2 size={16}/> <span style={{marginLeft: '8px'}}>Delete</span>
                            </button>
                        </div>
                    </div>

                </div>
            </BaseModal>
        </>
    );
}
