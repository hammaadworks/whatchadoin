import {Palette} from 'lucide-react';
import {colorName, PRESET_COLORS} from '../utils/colors';

interface ColorSwatchPickerProps {
    /** '#RRGGBB', or '' for "Auto" when `autoLabel` is given. */
    value: string;
    onChange: (hex: string) => void;
    /** Shows a first "Auto" choice that clears the colour (e.g. a habit inherits its goal's colour). */
    autoLabel?: string;
}

/** Preset swatches plus a custom colour well: the one colour picker for habits, goals and counters. */
export default function ColorSwatchPicker({value, onChange, autoLabel}: ColorSwatchPickerProps) {
    const current = (value || '').toLowerCase();
    const isCustom = !!current && !PRESET_COLORS.some(c => c.toLowerCase() === current);
    return (
        <div className="swatch-row" role="group" aria-label="Colour">
            {autoLabel && (
                <button type="button" className="swatch swatch-auto" aria-pressed={!current} onClick={() => onChange('')}
                        title={autoLabel}>Auto</button>
            )}
            {PRESET_COLORS.map(c => (
                <button key={c} type="button" className="swatch" style={{background: c}} aria-label={`Colour ${colorName(c)}`}
                        aria-pressed={current === c.toLowerCase()} onClick={() => onChange(c)}/>
            ))}
            <label className="swatch swatch-custom" data-selected={isCustom || undefined} style={isCustom ? {background: value} : undefined}
                   title="Custom colour">
                {!isCustom && <Palette size={13} aria-hidden="true"/>}
                <input type="color" aria-label="Custom colour" value={/^#[0-9a-f]{6}$/.test(current) ? current : '#808080'}
                       onChange={e => onChange(e.target.value.toUpperCase())}/>
            </label>
        </div>
    );
}
