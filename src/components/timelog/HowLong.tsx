import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Ellipsis, X} from 'lucide-react';
import {storageManager} from '../../services/storageManager';
import {runTimeTool} from '../../hooks/useTimeLogs';
import {habitPlannedVsActual, shouldAskHowLong} from '../../tools/timelog';
import {howLongChoices, rangeEndingAt} from '../../utils/timeLog';
import {formatDuration} from '../../utils';
import {toast} from '../../utils/toast';

/**
 * "How long?" after a tick (UX rule 1, never overwhelm): ticking stays one tap; a quiet row offers the planned length
 * first and fades after ~6 s. Ignoring it saves nothing. One offer at a time, shown under the habit that asked.
 */
type Offer = {habitId: string; name: string; from: string};
let offer: Offer | null = null;
const listeners = new Set<() => void>();
const setOffer = (o: Offer | null) => { offer = o; listeners.forEach(fn => fn()); };
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Call right after a tick to done. `from` names the list that renders the row (e.g. 'habits', 'gist'). */
export function offerHowLong(habitId: string, name: string, date: string, from: string) {
    if (shouldAskHowLong(storageManager.getState(), habitId, date)) setOffer({habitId, name, from});
}

const FADE_MS = 6000;

export function HowLongRow({habitId, from}: {habitId: string; from: string}) {
    const current = useSyncExternalStore(subscribe, () => offer);
    const [custom, setCustom] = useState('');
    const [typing, setTyping] = useState(false);
    const [held, setHeld] = useState(false);
    const rowRef = useRef<HTMLDivElement>(null);
    const mine = current?.habitId === habitId && current.from === from;

    useEffect(() => {
        if (!mine || held || typing) return;
        const t = setTimeout(() => setOffer(null), FADE_MS);
        return () => clearTimeout(t);
    }, [mine, held, typing]);
    useEffect(() => {
        if (mine) rowRef.current?.scrollIntoView({block: 'nearest', behavior: 'smooth'}); // a ticked habit may re-sort down the list
        else { setTyping(false); setCustom(''); }
    }, [mine]);

    if (!mine) return null;
    const planned = habitPlannedVsActual(storageManager.getState(), habitId).plannedMinutes;
    const save = (minutes: number) => {
        if (!(minutes > 0 && minutes < 24 * 60)) return;
        const out = runTimeTool('add_timelog', {...rangeEndingAt(new Date(), minutes), habitId});
        setOffer(null);
        if (out?.success) toast(`Logged ${formatDuration(minutes)} for ${current!.name}.`);
    };

    return (
        <div ref={rowRef} className="howlong" role="group" aria-label={`How long did ${current!.name} take?`}
             onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
             onFocus={() => setHeld(true)} onBlur={e => { if (!rowRef.current?.contains(e.relatedTarget as Node)) setHeld(false); }}>
            <span className="howlong-q">How long?</span>
            {typing ? (
                <form className="howlong-custom" onSubmit={e => { e.preventDefault(); save(Number(custom)); }}>
                    <input type="number" inputMode="numeric" min={1} max={1439} value={custom} autoFocus
                           aria-label="Minutes" placeholder="min" onChange={e => setCustom(e.target.value)}/>
                    <button type="submit" className="howlong-chip" disabled={!(Number(custom) > 0)}>Save</button>
                </form>
            ) : (<>
                {howLongChoices(planned).map((m, i) => (
                    <button key={m} type="button" className={`howlong-chip${i === 0 && planned ? ' is-planned' : ''}`}
                            onClick={() => save(m)} title={i === 0 && planned ? 'Planned length' : undefined}>
                        {formatDuration(m)}
                    </button>
                ))}
                <button type="button" className="howlong-chip" aria-label="Other length" onClick={() => setTyping(true)}><Ellipsis size={14}/></button>
            </>)}
            <button type="button" className="howlong-skip" aria-label="Skip" onClick={() => setOffer(null)}><X size={14}/></button>
        </div>
    );
}
