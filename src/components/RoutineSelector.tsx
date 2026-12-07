import {ChevronDown} from 'lucide-react';

interface Routine {
    name?: string;
    start?: string;
    end?: string;

    [key: string]: any;
}

interface RoutineSelectorProps {
    activeRoutine: Routine | null | undefined;
    setRoutineModalView: (view: 'list' | 'edit') => void;
    setShowRoutineModal: (show: boolean) => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parse(dateStr: string | null | undefined): Date | null {
    if (!dateStr) return null;
    const d = new Date(`${dateStr}T00:00:00`);
    return isNaN(d.getTime()) ? null : d;
}

/** "7–31 Dec", "28 Dec – 3 Jan", "7 Dec '26 – 3 Jan '27": as short as the two dates allow. */
export function formatRange(startStr?: string, endStr?: string): string {
    const a = parse(startStr), b = parse(endStr);
    if (!a || !b) return '';
    const yy = (d: Date) => `'${String(d.getFullYear()).slice(-2)}`;
    if (a.getFullYear() !== b.getFullYear()) return `${a.getDate()} ${MONTHS[a.getMonth()]} ${yy(a)} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${yy(b)}`;
    if (a.getMonth() !== b.getMonth()) return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
    return `${a.getDate()}–${b.getDate()} ${MONTHS[a.getMonth()]}`;
}

/** Routine switcher: one pill, the name first and its date range quietly beside it (dropped on the narrowest phones). */
export default function RoutineSelector({activeRoutine, setRoutineModalView, setShowRoutineModal}: RoutineSelectorProps) {
    const range = formatRange(activeRoutine?.start, activeRoutine?.end);
    return (
        <div className="routine-selector">
            <button
                type="button"
                className="routine-pill"
                onClick={() => {
                    setRoutineModalView('list');
                    setShowRoutineModal(true);
                }}
                title={range ? `${activeRoutine?.name}: ${range}. Switch or manage routines` : 'Switch or manage routines'}
            >
                <span className="routine-pill-name">{activeRoutine?.name || 'Select routine'}</span>
                {range && <span className="routine-pill-range">{range}</span>}
                <ChevronDown size={15} aria-hidden="true"/>
            </button>
        </div>
    );
}
