import {Palette} from 'lucide-react';
import {useAppState} from '../hooks/useAppState';
import ColorSwatchPicker from './ColorSwatchPicker';
import {PRESET_COLORS} from '../utils/colors';

export interface ColourChoice {
    /** '' = not in an area */
    areaId: string;
    /** own colour ('' = Auto); ignored while in an area */
    color: string;
}

interface AreaPickerProps {
    value: ColourChoice;
    onChange: (next: ColourChoice) => void;
    /** Offers "Auto" (follow linked goals) first; habits have it, goals do not. */
    autoLabel?: string;
}

/**
 * Colour by life area (D83): Auto · Custom colour (the swatch picker, any colour) · the user's areas.
 * With no areas set up it is the plain swatch picker. Areas are edited in Settings → Life Areas.
 */
export default function AreaPicker({value, onChange, autoLabel}: AreaPickerProps) {
    const areas = useAppState(s => s.settings.lifeAreas) ?? [];
    const inArea = areas.some(a => a.id === value.areaId);
    if (!areas.length) return <ColorSwatchPicker value={value.color} autoLabel={autoLabel} onChange={color => onChange({areaId: '', color})}/>;
    const isAuto = !inArea && !value.color && !!autoLabel;
    const isOwn = !inArea && !isAuto;
    return (
        <div className="area-picker">
            <div className="area-chips" role="group" aria-label="Life area">
                {autoLabel && (
                    <button type="button" className="area-chip" aria-pressed={isAuto} title={autoLabel}
                            onClick={() => onChange({areaId: '', color: ''})}>Auto</button>
                )}
                {/* first after Auto, with an icon: "Own colour" at the end was missed (my ask 2026-12-21) */}
                <button type="button" className="area-chip area-chip-custom" aria-pressed={isOwn}
                        onClick={() => onChange({areaId: '', color: value.color || areas.find(a => a.id === value.areaId)?.color || PRESET_COLORS[0]})}>
                    {isOwn && value.color
                        ? <span className="area-dot" style={{background: value.color}} aria-hidden="true"/>
                        : <Palette size={14} aria-hidden="true"/>}
                    Custom colour
                </button>
                {areas.map(a => (
                    <button key={a.id} type="button" className="area-chip" aria-pressed={value.areaId === a.id}
                            onClick={() => onChange({areaId: a.id, color: ''})}>
                        <span className="area-dot" style={{background: a.color}} aria-hidden="true"/>{a.name}
                    </button>
                ))}
            </div>
            {isOwn && <ColorSwatchPicker value={value.color} onChange={color => onChange({areaId: '', color})}/>}
        </div>
    );
}
