import {dispatchAppEvent} from '../utils/events';
import {useState, useEffect, useRef} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {ArrowDownUp, Command, Ellipsis, Globe, ListChecks, Lock, Monitor, Moon, Send, Settings, Sparkles, Sun, Wallet} from 'lucide-react';
import RoutineSelector from './RoutineSelector';
import WebMCPVoiceMic from './WebMCPVoiceMic';
import {useCurrency} from '../hooks/useCurrency';
import {useSyncStatus} from '../hooks/useSyncStatus';
import {useTheme, type ThemeChoice} from '../hooks/useTheme';
import {loadDispatchData, calculateDailyMetrics} from '../utils/dispatchStore';
import {todayYmd} from '../utils/localDate';
import {TimerPill} from './timelog/HabitTimer';

interface Routine {
    id?: string;
    name?: string;
    start?: string;
    end?: string;

    [key: string]: any;
}

interface HeaderProps {
    activeRoutine: Routine | null;
    setRoutineModalView: Dispatch<SetStateAction<string>>;
    setShowRoutineModal: Dispatch<SetStateAction<boolean>>;
    setAiDockState: Dispatch<SetStateAction<'closed' | 'right'>>;
    walletTotal?: number;
    isPublicView: boolean;
    setIsPublicView: Dispatch<SetStateAction<boolean>>;
    onWalletClick?: () => void;
    activeCenterTab?: string;
    onOpenDispatch?: () => void;
    onOpenGist?: () => void;
}

export default function Header({
    activeRoutine,
    setRoutineModalView,
    setShowRoutineModal,
    setAiDockState,
    walletTotal,
    onWalletClick,
    isPublicView,
    setIsPublicView,
    activeCenterTab,
    onOpenDispatch,
    onOpenGist
}: HeaderProps) {
    const {formatCurrency, currencySymbol} = useCurrency();
    const syncState = useSyncStatus();
    const {choice: themeChoice, setChoice: setThemeChoice} = useTheme();
    const [menuOpen, setMenuOpen] = useState(false);
    const [reorder, setReorder] = useState(false);
    const headerRef = useRef<HTMLElement>(null);

    useEffect(() => {
        const root = headerRef.current?.closest('.layout');
        if (!root) return;
        if (reorder) root.setAttribute('data-reorder', '');
        else root.removeAttribute('data-reorder');
    }, [reorder]);

    useEffect(() => {
        if (!menuOpen) return;
        const onDown = (e: PointerEvent) => {
            if (headerRef.current && !headerRef.current.contains(e.target as Node)) setMenuOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setMenuOpen(false);
                headerRef.current?.querySelector<HTMLElement>('.header-menu-btn')?.focus();
            }
        };
        document.addEventListener('pointerdown', onDown);
        window.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            window.removeEventListener('keydown', onKey);
        };
    }, [menuOpen]);

    const [dispatchMetrics, setDispatchMetrics] = useState(() => {
        return calculateDailyMetrics(loadDispatchData(), todayYmd());
    });

    useEffect(() => {
        const updateMetrics = () => {
            const next = calculateDailyMetrics(loadDispatchData(), todayYmd());
            setDispatchMetrics(prev => {
                if (
                    prev.completed === next.completed &&
                    prev.total === next.total &&
                    prev.remaining === next.remaining &&
                    prev.isAllComplete === next.isAllComplete
                ) {
                    return prev;
                }
                return next;
            });
        };
        window.addEventListener('whatchadoin_dispatch_updated', updateMetrics);
        return () => {
            window.removeEventListener('whatchadoin_dispatch_updated', updateMetrics);
        };
    }, []);

    const getLogoTooltip = () => {
        if (syncState.status === 'error') {
            return `Cloud Sync Error: ${syncState.lastError || 'Failed to sync'} (Click to fix in Settings)`;
        }
        if (syncState.status === 'syncing') {
            return 'Cloud Sync: Syncing with GitHub Gist...';
        }
        if (syncState.status === 'pending') {
            return 'Cloud Sync: Unsaved changes (Syncing soon...)';
        }
        if (syncState.status === 'idle') {
            const timeStr = syncState.lastSyncedAt ? ` (${new Date(syncState.lastSyncedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
            })})` : '';
            return `Cloud Sync: Synced${timeStr} (Click to open settings)`;
        }
        return 'whatchadoin';
    };

    const money = (n: number) => formatCurrency(n, {
        minimumFractionDigits: 0,
        maximumFractionDigits: n % 1 === 0 ? 0 : 2
    });

    const syncChip = syncState.status === 'error'
        ? {label: 'Not saved', tone: 'error'}
        : syncState.status === 'syncing'
            ? {label: 'Syncing', tone: 'busy'}
            : syncState.status === 'pending'
                ? {label: 'Saving', tone: 'busy'}
                : null;

    const themes: { id: ThemeChoice; label: string; Icon: typeof Sun }[] = [
        {id: 'system', label: 'Auto', Icon: Monitor},
        {id: 'light', label: 'Light', Icon: Sun},
        {id: 'dark', label: 'Dark', Icon: Moon}
    ];

    // The everyday actions. Wide: inline in the header. Narrow: the top of the ⋯ menu.
    const primaryActions = () => (
        <>
            {onOpenGist && (
                <button
                    type="button"
                    className="header-action header-gist-btn"
                    onClick={() => {
                        setMenuOpen(false);
                        onOpenGist();
                    }}
                    title="Daily Gist: tick everything for today"
                    aria-label="Daily Gist"
                >
                    <ListChecks size={16}/>
                    <span className="header-btn-text">Daily Gist</span>
                </button>
            )}
            <button
                type="button"
                className="header-action"
                onClick={() => {
                    setMenuOpen(false);
                    setAiDockState(prev => (prev === 'closed' ? 'right' : 'closed'));
                }}
                title="Open the AI assistant (add your key in Settings → AI)"
                aria-label="Assistant"
            >
                <Sparkles size={16}/>
                <span className="header-btn-text">Assistant</span>
            </button>

            {walletTotal !== undefined && (
                <button
                    type="button"
                    className="header-action header-wallet-btn header-secondary-action"
                    onClick={() => {
                        setMenuOpen(false);
                        onWalletClick?.();
                    }}
                    title={`Wallet goal: ${money(walletTotal)}`}
                    aria-label={`Wallet goal ${money(walletTotal)}`}
                >
                    <Wallet size={16}/>
                    <span className="header-btn-text">Wallet goal</span>
                    <span className="header-action-value header-wallet-amount-full">{money(walletTotal)}</span>
                    <span className="header-action-value header-wallet-amount-compact">
                        {/* ₹ reads in lakh/crore ("₹10.6Cr"), other currencies in K/M */}
                        {walletTotal >= 10000
                            ? `${currencySymbol}${new Intl.NumberFormat(currencySymbol === '₹' ? 'en-IN' : 'en', {notation: 'compact', maximumFractionDigits: 1}).format(walletTotal)}`
                            : money(walletTotal)}
                    </span>
                </button>
            )}

            <button
                type="button"
                className="header-action header-privacy-btn header-secondary-action"
                onClick={() => setIsPublicView(prev => !prev)}
                aria-pressed={isPublicView}
                title={isPublicView ? 'Public mode: private items are hidden' : 'Private mode: showing everything'}
                aria-label={isPublicView ? 'Public mode, private items hidden' : 'Private mode, showing everything'}
            >
                {isPublicView ? <Globe size={16}/> : <Lock size={16}/>}
                <span className="header-btn-text">{isPublicView ? 'Public mode' : 'Private mode'}</span>
                <span className="header-action-value header-action-hint">{isPublicView ? 'private hidden' : 'all shown'}</span>
            </button>
        </>
    );

    return (
        <header className="header hv2" ref={headerRef}>
            <div className="header-left-group">
                <button
                    type="button"
                    className="header-logo"
                    onClick={() => {
                        dispatchAppEvent('open_global_settings', 'sync');
                    }}
                    title={getLogoTooltip()}
                    aria-label="Open settings"
                >
                    <span className="header-logo-icon">
                        <Command size={16} strokeWidth={2.25}/>
                    </span>
                    <span className="header-wordmark">whatchadoin</span>
                </button>
                {syncChip && (
                    <span className={`sync-chip sync-chip-${syncChip.tone}`} role="status"
                          title={syncState.lastError || undefined}>
                        <span className="sync-chip-dot"/>
                        <span className="sync-chip-text">{syncChip.label}</span>
                    </span>
                )}
                <TimerPill isPublicView={isPublicView}/>
            </div>

            <div className="header-center-wrapper">
                <RoutineSelector
                    activeRoutine={activeRoutine}
                    setRoutineModalView={setRoutineModalView}
                    setShowRoutineModal={setShowRoutineModal}
                />
            </div>

            <div className="header-primary-actions" role="group" aria-label="Main actions">
                {primaryActions()}
            </div>

            <button
                type="button"
                className="header-menu-btn"
                aria-label="Menu"
                aria-expanded={menuOpen}
                aria-controls="header-controls"
                onClick={() => setMenuOpen(o => !o)}
            >
                <Ellipsis size={22}/>
            </button>

            <div id="header-controls" className={`header-controls ${menuOpen ? 'open' : ''}`} role="group" aria-label="Tools and settings">
                <div className="header-menu-primary">
                    {primaryActions()}
                </div>

                <button
                    type="button"
                    className={`header-action ${activeCenterTab === 'dispatch' ? 'active' : ''}`}
                    onClick={() => {
                        setMenuOpen(false);
                        onOpenDispatch?.();
                    }}
                    title={`Content Dispatch: ${dispatchMetrics.completed}/${dispatchMetrics.total} completed (${dispatchMetrics.remaining} left today)`}
                >
                    <Send size={16}/>
                    <span className="header-btn-text">Dispatch</span>
                    <span className="header-action-value">{dispatchMetrics.completed}/{dispatchMetrics.total}</span>
                </button>

                <button
                    type="button"
                    className={`header-action header-reorder-btn ${reorder ? 'active' : ''}`}
                    aria-pressed={reorder}
                    onClick={() => setReorder(r => !r)}
                    title="Show up/down arrows on list rows"
                >
                    <ArrowDownUp size={16}/>
                    <span className="header-btn-text">Reorder lists</span>
                    <span className="header-action-value header-action-hint">{reorder ? 'on' : 'off'}</span>
                </button>

                <WebMCPVoiceMic className="header-action"/>

                <button
                    type="button"
                    className="header-action"
                    onClick={() => {
                        setMenuOpen(false);
                        dispatchAppEvent('open_global_settings', 'sync');
                    }}
                >
                    <Settings size={16}/>
                    <span className="header-btn-text">Settings</span>
                </button>

                <div className="theme-switch" role="group" aria-label="Theme">
                    <span className="theme-switch-label">Theme</span>
                    <span className="theme-switch-options">
                        {themes.map(({id, label, Icon}) => (
                            <button
                                key={id}
                                type="button"
                                aria-pressed={themeChoice === id}
                                aria-label={`${label} theme`}
                                title={`${label} theme`}
                                className={`theme-opt ${themeChoice === id ? 'active' : ''}`}
                                onClick={() => setThemeChoice(id)}
                            >
                                <Icon size={15}/>
                                <span className="theme-opt-text">{label}</span>
                            </button>
                        ))}
                    </span>
                </div>
            </div>
        </header>
    );
}
