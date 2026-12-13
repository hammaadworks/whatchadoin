import {useState} from 'react';
import {Minus} from 'lucide-react';

/*
 * Shared by the Counters pane and the Daily Gist (his ask 2026-12-13): the Log box a best/latest counter uses instead
 * of +1 taps (an entry is one set or one weigh-in, not a tap). Its words live in utils/counterCopy.
 */

interface CounterLogFormProps {
    label: string;          // "Log a set"
    what: string;           // for screen readers: the counter or item name
    unit?: string;
    placeholder?: number;   // the usual entry (a step of 1 is the default, so no hint)
    last?: number;          // the latest entry, which the minus takes off
    onLog: (value: number) => void;
    showLabel?: boolean;
}

/** "Log a set: [ 8 ] reps [Log]", with a minus on the left that takes the latest entry off. */
export function CounterLogForm({label, what, unit, placeholder, last, onLog, showLabel = true}: CounterLogFormProps) {
    const [value, setValue] = useState('');
    const n = Number(value);
    const valid = value.trim() !== '' && Number.isFinite(n) && n > 0;
    return (
        <form className="counter-log" onSubmit={e => { e.preventDefault(); if (valid) { onLog(n); setValue(''); } }}>
            {/* destructive on the left (his rule) */}
            <button type="button" className="secondary counter-step-minus" disabled={last === undefined}
                    onClick={() => last !== undefined && onLog(-last)}
                    aria-label={last !== undefined ? `Take off the last entry (${last}) from ${what}` : `Nothing logged on ${what} yet`}
                    title={last !== undefined ? `Take off ${last}` : undefined}>
                <Minus size={14} aria-hidden="true"/>
            </button>
            <label className="counter-log-field">
                {showLabel && <span className="counter-log-label">{label}:</span>}
                <input type="number" inputMode="decimal" min="0" step="any" value={value} placeholder={placeholder && placeholder !== 1 ? String(placeholder) : ''}
                       aria-label={`${label} for ${what}${unit ? ` (${unit})` : ''}`} onChange={e => setValue(e.target.value)}/>
                {unit && <span className="counter-log-unit">{unit}</span>}
            </label>
            <button type="submit" className="primary counter-step-plus" disabled={!valid}>Log</button>
        </form>
    );
}
