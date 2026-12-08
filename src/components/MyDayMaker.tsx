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
    const offDayTemplates = templates.filter((t: Template) => !days.some(d => dayMapping[d] === t.id));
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

                    {/* One week row: each day shows its template; tapping a day opens it (the day decides the template on show) */}
                    <section className="week-schedule" aria-labelledby="week-schedule-title">
                        <div className="week-schedule-head">
                            <CalendarDays size={16} color="var(--accent)" aria-hidden="true"/>
                            <span id="week-schedule-title">Weekly Schedule</span>
                        </div>
                        <div className="week-grid" role="group" aria-label="Days of the week">
                            {days.map(day => {
                                const tplId = dayMapping[day];
                                const isUnscheduled = !templates.some((t: Template) => t.id === tplId);
                                const isToday = day === todayName;
                                return (
                                    <button
                                        key={day}
                                        type="button"
                                        aria-pressed={day === shownDay}
                                        onClick={() => showDay(day)}
                                        className="week-day"
                                        data-shown={day === shownDay ? 'true' : undefined}
                                        data-same={day !== shownDay && !isUnscheduled && tplId === activeTemplateId ? 'true' : undefined}
                                        data-unscheduled={isUnscheduled ? 'true' : undefined}
                                        title={`${day}${isToday ? ' (today)' : ''}: ${templateName(tplId)}`}
                                    >
                                        <span className="week-day-name">{day.substring(0, 3)}</span>
                                        <span className="week-day-tpl">{isUnscheduled ? '—' : templateName(tplId)}</span>
                                        {isToday && <span className="week-day-today" aria-label="today"/>}
                                    </button>
                                );
                            })}
                        </div>
                        {shownDay && (
                            <div className="week-assign">
                                <label>{shownDay} uses</label>
                                <Dropdown
                                    value={dayMapping[shownDay] || ''}
                                    onChange={(val) => assignDay(shownDay, String(val))}
                                    options={[{value: '', label: 'Unscheduled'}, ...templates.map((t: Template) => ({value: t.id, label: t.name}))]}
                                    placeholder="Assign a template..."
                                />
                            </div>
                        )}
                        {offDayTemplates.length > 0 && (
                            <div className="week-offday">
                                <span>Not on any day</span>
                                <div className="week-offday-list">
                                    {offDayTemplates.map((t: Template) => (
                                        <button key={t.id} type="button" className="week-offday-chip"
                                                aria-pressed={t.id === activeTemplateId && !shownDay}
                                                onClick={() => { setPickedDay(null); setActiveTemplateId(t.id); }}>
                                            {t.name}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Actions */}
                    <div>
                        <label style={{
                            display: 'block',
                            marginBottom: '8px',
                            fontSize: '13px',
                            color: 'var(--text-secondary)'
                        }}>{activeTemplate?.name ? `Template: ${activeTemplate.name}` : 'Template'}</label>
                        <div className="th-actions"
                             style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
                            <button className="secondary action-btn template-action-btn" onClick={() => {
                                setIsModalOpen(false);
                                setEditingTemplateName(activeTemplate?.name || '');
                                setIsEditingTemplateName(true);
                            }} disabled={!activeTemplateId}>
                                <Pencil size={16}/> <span style={{marginLeft: '8px'}}>Rename</span>
                            </button>
                            <button className="secondary action-btn template-action-btn" onClick={() => {
                                setIsModalOpen(false);
                                handleNewClick();
                            }}>
                                <Plus size={16}/> <span style={{marginLeft: '8px'}}>New</span>
                            </button>
                            <button className="secondary action-btn template-action-btn" onClick={() => {
                                setIsModalOpen(false);
                                duplicateTemplate();
                            }} disabled={!activeTemplateId}>
                                <Copy size={16}/> <span style={{marginLeft: '8px'}}>Duplicate</span>
                            </button>
                            <button className="secondary template-delete-btn action-btn template-action-btn" onClick={() => {
                                setIsModalOpen(false);
                                deleteTemplate();
                            }} disabled={!activeTemplateId}>
                                <Trash2 size={16}/> <span style={{marginLeft: '8px'}}>Delete</span>
                            </button>
                        </div>
                    </div>

                </div>
            </BaseModal>
        </>
    );
}
