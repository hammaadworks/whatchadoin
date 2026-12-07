import {storageManager} from '../../services/storageManager';
import {shouldAskHowLong} from '../../tools/timelog';

/**
 * "How long?" after a tick (UX rule 1, never overwhelm): ticking stays one tap; a quiet row offers the planned length
 * first and fades after ~6 s. Ignoring it saves nothing. One offer at a time, shown under the habit that asked.
 */
type Offer = {habitId: string; name: string; from: string};
let offer: Offer | null = null;
const listeners = new Set<() => void>();
export const setOffer = (o: Offer | null) => { offer = o; listeners.forEach(fn => fn()); };
export const subscribeOffer = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Call right after a tick to done. `from` names the list that renders the row (e.g. 'habits', 'gist'). */
export function offerHowLong(habitId: string, name: string, date: string, from: string) {
    if (shouldAskHowLong(storageManager.getState(), habitId, date)) setOffer({habitId, name, from});
}
export const currentOffer = () => offer;
