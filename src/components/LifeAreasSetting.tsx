import {useState} from 'react';
import {Plus, X} from 'lucide-react';
import {useAppState} from '../hooks/useAppState';
import {runTool} from '../services/sharedTools';
import ColorSwatchPicker from './ColorSwatchPicker';
import {PRESET_COLORS} from '../utils/colors';
import {toast} from '../utils/toast';
import {STARTER_AREAS, type LifeArea} from '../utils/lifeAreas';
import {confirmThen} from './askConfirm';

/**
 * Settings → Life Areas (D83): the user's own areas, any name and any colour. Same shared tools as the assistant and
 * the MCP (set_life_area, delete_life_area), so a rename or recolour follows the one rule everywhere.
 */
export default function LifeAreasSetting() {
    const areas = useAppState(s => s.settings.lifeAreas) ?? [];
    const [open, setOpen] = useState<string | null>(null); // area whose colour picker is showing

    const add = () => {
        const used = new Set(areas.map(a => a.color.toUpperCase()));
        const color = PRESET_COLORS.find(c => !used.has(c)) ?? PRESET_COLORS[areas.length % PRESET_COLORS.length]!;
        let name = 'New area', n = 2;
        while (areas.some(a => a.name.toLowerCase() === name.toLowerCase())) name = `New area ${n++}`;
        const out = runTool('set_life_area', {name, color});
        const id = (out?.area as LifeArea | undefined)?.id;
        if (id) requestAnimationFrame(() => document.getElementById(`area-name-${id}`)?.focus());
    };

    const remove = (a: LifeArea) => confirmThen({
        title: `Remove ${a.name}?`,
        message: 'Its habits and goals keep this colour as their own; only the area goes.',
        confirmText: 'Remove',
        onConfirm: () => { const out = runTool('delete_life_area', {id: a.id}); if (out?.message) toast(out.message); }
    });

    return (
        <div style={{display: 'flex', flexDirection: 'column', gap: '10px'}}>
            <span>
                <span style={{display: 'block', fontWeight: 600, color: 'var(--text-primary)'}}>Life Areas</span>
                <span style={{fontSize: '0.85rem', color: 'var(--text-secondary)'}}>
                    Group habits and goals by what matters to you, each with its own colour. Recolour an area and everything in it follows.
                </span>
            </span>
            <div className="areas-list">
                {areas.map(a => (
                    <div key={a.id}>
                        <div className="area-row">
                            <button type="button" className="area-swatch" style={{background: a.color}}
                                    aria-label={`Colour of ${a.name}`} aria-expanded={open === a.id}
                                    onClick={() => setOpen(open === a.id ? null : a.id)}/>
                            <AreaName area={a}/>
                            <button type="button" className="area-remove" aria-label={`Remove ${a.name}`}
                                    onClick={() => remove(a)}>
                                <X size={16}/>
                            </button>
                        </div>
                        {open === a.id && (
                            <div style={{padding: '10px 0 4px 40px'}}>
                                <ColorSwatchPicker value={a.color} onChange={color => runTool('set_life_area', {id: a.id, color})}/>
                            </div>
                        )}
                    </div>
                ))}
            </div>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
                <button type="button" className="secondary" onClick={add}
                        style={{display: 'inline-flex', alignItems: 'center', gap: '6px'}}>
                    <Plus size={16}/> Add area
                </button>
                {!areas.length && (
                    <button type="button" className="secondary" onClick={() => runTool('add_suggested_life_areas')}
                            title={STARTER_AREAS.map(a => a.name).join(', ')}>
                        Use suggested areas
                    </button>
                )}
            </div>
        </div>
    );
}

/** The name saves on blur or Enter; a refused name (empty, duplicate) snaps back with a toast. */
function AreaName({area}: {area: LifeArea}) {
    const [draft, setDraft] = useState(area.name);
    const [seen, setSeen] = useState(area.name);
    if (seen !== area.name) { setSeen(area.name); setDraft(area.name); } // renamed elsewhere (assistant, MCP)
    const save = () => {
        if (draft.trim() === area.name) return setDraft(area.name);
        if (!runTool('set_life_area', {id: area.id, newName: draft})) setDraft(area.name);
    };
    return (
        <input id={`area-name-${area.id}`} type="text" value={draft} aria-label="Area name" maxLength={40}
               onChange={e => setDraft(e.target.value)} onBlur={save}
               onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}/>
    );
}
