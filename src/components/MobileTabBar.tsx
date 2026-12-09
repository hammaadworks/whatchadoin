import type {AppEventType} from '../types/events';
import {dispatchAppEvent} from '../utils/events';
import {useEffect, useRef, useState} from 'react';
import {BookOpen, Calendar, Clock, Ellipsis, Hash, ListTodo, LucideRepeat, Plus, Sparkles, Star, TrendingUp} from 'lucide-react';
import type {CalendarSubTab} from '../types/ui';

/** The FAB only fires its own add-something events (all detail-free). */
type FabEvent = Extract<AppEventType, `fab:${string}`>;

interface MobileTabBarProps {
    activeTab: string;
    onTabChange: (tabId: string) => void;
    showFab?: boolean;
    isRoutineDrawerOpen?: boolean;
    setIsRoutineDrawerOpen?: (open: boolean) => void;
    activeLeftTab?: string;
    setCalendarSubTab?: (tab: CalendarSubTab) => void;
}

const PRIMARY_TABS = [
    {id: 'myday', icon: Clock, label: 'My Day'},
    {id: 'goals', icon: Star, label: 'Goals'},
    {id: 'tasks', icon: ListTodo, label: 'Tasks'},
    {id: 'calendar', icon: Calendar, label: 'Calendar'}
];

const MORE_TABS = [
    {id: 'counters', icon: Hash, label: 'Counters', hint: 'Daily counts and targets'},
    {id: 'coins', icon: TrendingUp, label: 'Coins', hint: 'Earnings and the month so far'},
    {id: 'memo', icon: BookOpen, label: 'Memo', hint: 'Notes you come back to'}
];

const FAB_EVENTS: Record<string, FabEvent> = {
    tasks: 'fab:add-task',
    coins: 'fab:add-coins',
    counters: 'fab:add-counter',
    memo: 'fab:add-memo',
    myday: 'fab:add-myday',
    calendar: 'fab:add-habits'
};

const FAB_LABELS: Record<string, string> = {
    goals: 'Add goal',
    tasks: 'Add task',
    coins: 'Log earnings',
    counters: 'Add counter',
    memo: 'Add memo',
    myday: 'Add block'
};

export default function MobileTabBar({
                                         activeTab,
                                         onTabChange,
                                         showFab,
                                         isRoutineDrawerOpen,
                                         setIsRoutineDrawerOpen,
                                         activeLeftTab,
                                         setCalendarSubTab
                                     }: MobileTabBarProps) {
    const [moreOpen, setMoreOpen] = useState(false);
    const moreBtnRef = useRef<HTMLButtonElement>(null);
    const moreActive = MORE_TABS.some(t => t.id === activeTab);

    useEffect(() => {
        if (!moreOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setMoreOpen(false);
                moreBtnRef.current?.focus();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [moreOpen]);

    const handleFabClick = () => {
        if (isRoutineDrawerOpen) {
            dispatchAppEvent('fab:add-habits');
            return;
        }
        if (activeTab === 'goals') {
            const ev: FabEvent = activeLeftTab === 'routine' ? 'fab:add-routine-goal' : activeLeftTab === 'money' ? 'fab:add-money' : 'fab:add-life-goal';
            dispatchAppEvent(ev);
            return;
        }
        const ev = FAB_EVENTS[activeTab];
        if (ev) dispatchAppEvent(ev);
    };

    const handleHabitsDrawerClick = () => {
        if (!isRoutineDrawerOpen) {
            if (activeTab === 'goals' || activeTab === 'myday') {
                setCalendarSubTab?.('mark_goals');
            } else if (activeTab === 'tasks' || activeTab === 'coins' || activeTab === 'counters') {
                setCalendarSubTab?.('timelog');
            } else if (activeTab === 'memo') {
                setCalendarSubTab?.('milestones');
            }
        }
        setIsRoutineDrawerOpen?.(!isRoutineDrawerOpen);
    };

    return (<>
        {showFab && activeTab !== 'calendar' && activeTab !== 'tasks' && (
            <button
                className={`tab-btn-fab${isRoutineDrawerOpen ? ' is-over-drawer' : ''}`}
                aria-label={isRoutineDrawerOpen ? 'Add habit' : FAB_LABELS[activeTab] || 'Add'}
                onClick={handleFabClick}
            >
                <Plus className="fab-icon" strokeWidth={2.25}/>
            </button>
        )}

        {moreOpen && (<>
            <div className="more-scrim" onClick={() => setMoreOpen(false)}/>
            <div className="more-sheet" role="menu" aria-label="More">
                {MORE_TABS.map(tab => {
                    const Icon = tab.icon;
                    return (<button
                        key={tab.id}
                        role="menuitem"
                        className={`more-item ${activeTab === tab.id ? 'active' : ''}`}
                        onClick={() => {
                            setMoreOpen(false);
                            onTabChange(tab.id);
                        }}
                    >
                        <Icon size={22} strokeWidth={1.75}/>
                        <span className="more-item-text">
                            <span className="more-item-title">{tab.label}</span>
                            <span className="more-item-hint">{tab.hint}</span>
                        </span>
                    </button>);
                })}
                <button
                    role="menuitem"
                    className="more-item"
                    onClick={() => {
                        setMoreOpen(false);
                        handleHabitsDrawerClick();
                    }}
                >
                    <LucideRepeat size={22} strokeWidth={1.75}/>
                    <span className="more-item-text">
                        <span className="more-item-title">Habits</span>
                        <span className="more-item-hint">Mark and review today's habits</span>
                    </span>
                </button>
                <button
                    role="menuitem"
                    className="more-item"
                    onClick={() => {
                        setMoreOpen(false);
                        dispatchAppEvent('wcd:ai-dock', 'bottom');
                    }}
                >
                    <Sparkles size={22} strokeWidth={1.75}/>
                    <span className="more-item-text">
                        <span className="more-item-title">Assistant</span>
                        <span className="more-item-hint">Ask AI to plan or change things for you</span>
                    </span>
                </button>
            </div>
        </>)}

        <nav className="mobile-tab-bar" aria-label="Sections">
            {PRIMARY_TABS.map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (<button
                    key={tab.id}
                    className={`tab-btn ${isActive ? 'active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                        setMoreOpen(false);
                        onTabChange(tab.id);
                    }}
                >
                    <Icon size={22} strokeWidth={isActive ? 2.25 : 1.75}/>
                    <span>{tab.label}</span>
                </button>);
            })}
            <button
                ref={moreBtnRef}
                className={`tab-btn ${moreActive ? 'active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen(o => !o)}
            >
                <Ellipsis size={22} strokeWidth={moreActive ? 2.25 : 1.75}/>
                <span>{moreActive ? MORE_TABS.find(t => t.id === activeTab)?.label : 'More'}</span>
            </button>
        </nav>
    </>);
}
