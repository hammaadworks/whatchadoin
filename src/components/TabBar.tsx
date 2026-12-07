import type {CSSProperties, ReactNode} from 'react';
import type {LucideIcon} from 'lucide-react';

export interface TabItem<T extends string> {
    id: T;
    label: string;
    icon?: LucideIcon;
}

interface TabBarProps<T extends string> {
    tabs: ReadonlyArray<TabItem<T>>;
    active: T;
    onSelect: (id: T) => void;
    className?: string;
    style?: CSSProperties;
    onClick?: () => void;
    /** Extra controls after the tabs (e.g. a collapse chevron). */
    children?: ReactNode;
    /** What the row switches, for screen readers (e.g. "Goal type"). */
    label?: string;
}

/**
 * The one row of tabs (goal panes, centre panes, habit sub-tabs). Plain buttons with aria-pressed in a labelled group:
 * the ARIA tab pattern also needs arrow keys and tabpanels, and half of it is worse than none (review 2026-12-07).
 */
export default function TabBar<T extends string>({tabs, active, onSelect, className, style, onClick, children, label}: TabBarProps<T>) {
    return (
        <div className={className ? `tabs ${className}` : 'tabs'} role="group" aria-label={label} style={style} onClick={onClick}>
            {tabs.map(({id, label, icon: Icon}) => (
                <button key={id} type="button" aria-pressed={active === id}
                        className={`tab${Icon ? ' tab-with-icon' : ''}${active === id ? ' active' : ''}`}
                        onClick={() => onSelect(id)}>
                    {Icon && <Icon size={16} aria-hidden="true"/>}{label}
                </button>
            ))}
            {children}
        </div>
    );
}
