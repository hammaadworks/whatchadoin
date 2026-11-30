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

function formatHeaderDate(dateStr: string | null | undefined): string | null {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return `${d.getDate()} ${MONTHS[d.getMonth()]} '${d.getFullYear().toString().slice(-2)}`;
}

/** Routine switcher: the name is the control; the date range is secondary and drops away in a narrow pane. */
export default function RoutineSelector({activeRoutine, setRoutineModalView, setShowRoutineModal}: RoutineSelectorProps) {
    const start = formatHeaderDate(activeRoutine?.start);
    const end = formatHeaderDate(activeRoutine?.end);
    return (
        <div className="routine-selector">
            <span className="routine-date routine-date-start">{start || ''}</span>
            <button
                type="button"
                className="routine-pill"
                onClick={() => {
                    setRoutineModalView('list');
                    setShowRoutineModal(true);
                }}
                title={start && end ? `${start} to ${end}. Switch or manage routines` : 'Switch or manage routines'}
            >
                <span className="routine-pill-name">{activeRoutine?.name || 'Select routine'}</span>
                <ChevronDown size={15} aria-hidden="true"/>
            </button>
            <span className="routine-date routine-date-end">{end || ''}</span>
        </div>
    );
}
