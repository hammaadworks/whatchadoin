import {Check, Layers} from 'lucide-react';

interface TemplatePickerProps {
    templates: Array<{ id: string; name?: string }>;
    /** chosen template ids; [] or ['all'] = every template */
    value: string[];
    onChange: (ids: string[]) => void;
    /** what "every template" means here, e.g. "Every day of the routine" */
    allHint?: string;
}

/** "Which templates?" chips: All, or some. One control for habits and counters (D107), so both read the same. */
export default function TemplatePicker({templates, value, onChange, allHint = 'Shared across all templates'}: TemplatePickerProps) {
    const isAll = value.includes('all') || value.length === 0;
    const toggle = (id: string) => {
        if (isAll) return onChange([id]);
        const next = value.includes(id) ? value.filter(x => x !== id) : [...value, id];
        onChange(next.length ? next : ['all']);
    };
    return (
        <div>
            <div className="tpl-picker-head">
                <span className="form-label tpl-picker-label">Templates</span>
                <span className="tpl-picker-hint">{isAll ? allHint : `${value.length} template${value.length === 1 ? '' : 's'} selected`}</span>
            </div>
            <div className="tpl-picker">
                <button type="button" className="tpl-chip" data-on={isAll || undefined} aria-pressed={isAll} onClick={() => onChange(['all'])}>
                    <Layers size={13} aria-hidden="true"/><span>All Templates</span>
                </button>
                {templates.map(t => {
                    const on = !isAll && value.includes(t.id);
                    return (
                        <button type="button" key={t.id} className="tpl-chip" data-on={on || undefined} aria-pressed={on} onClick={() => toggle(t.id)}>
                            {on && <Check size={13} aria-hidden="true"/>}<span>{t.name || 'Untitled Template'}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
