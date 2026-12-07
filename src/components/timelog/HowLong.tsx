import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {currentOffer, setOffer, subscribeOffer} from './howLongOffer';
import {Ellipsis, X} from 'lucide-react';
import {storageManager} from '../../services/storageManager';
import {runTool} from '../../services/sharedTools';
import {plannedMinutes} from '../../tools/timelog';
import {howLongChoices, rangeEndingAt, type TimeEntry} from '../../utils/timeLog';
import {formatDuration, formatTime12h} from '../../utils';
import {toast} from '../../utils/toast';

/** The row under the habit that asked (see howLongOffer.ts); fades after FADE_MS unless held. */
const FADE_MS = 6000;

export function HowLongRow({habitId, from}: {habitId: string; from: string}) {
    const current = useSyncExternalStore(subscribeOffer, currentOffer);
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
    const planned = plannedMinutes(storageManager.getState(), habitId);
    const save = (minutes: number) => {
        if (!(minutes > 0 && minutes < 24 * 60)) return;
        const out = runTool('add_timelog', {...rangeEndingAt(new Date(), minutes), habitId});
        setOffer(null);
        const entry = out?.entry as TimeEntry | undefined;
        if (entry) toast(`Logged ${formatDuration(minutes)} for ${current!.name} (${formatTime12h(entry.start)}–${formatTime12h(entry.end)}).`);
    };

    return (
        <div ref={rowRef} className="howlong" role="group" aria-label={`How long did ${current!.name} take?`}
             onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
             onFocus={() => setHeld(true)} onBlur={e => { if (!rowRef.current?.contains(e.relatedTarget as Node)) setHeld(false); }}>
            <span className="howlong-q">How long? <span className="howlong-hint">ending now</span></span>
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
