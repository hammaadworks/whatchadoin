import Toast from './components/Toast';
import {useA11yEnhancer} from './hooks/useA11yEnhancer';
import {getContainerWidth} from './hooks/useContainerWidth';
import * as React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';
import MyDay from './components/MyDay';
import ConfirmModal from './components/ConfirmModal';
import {saveSyncConfig, normalizeRemotePayload, granularUnionMerge} from './sync';
import {storageManager} from './services/storageManager';
import {AI_CONFIG_EVENT, loadAIConfig, peekAIConfig, saveAIConfig, type AIConfig} from './services/aiConfigStore';
import {BookOpen, Calendar, ChevronDown, Clock, Hash, ListTodo, PanelLeftClose, PanelLeftOpen, Star, TrendingUp} from 'lucide-react';
import './index.css';
import MobileTabBar from './components/MobileTabBar';
import QuotesWidget from './components/QuotesWidget';
import PaneSkeleton from './components/PaneSkeleton';
import Header from './components/Header';
import {sanitizeAllStorage} from './utils';
import {getVaultMemos, requestMemoOpen} from './services/vaultMemos';
import {useWebMCPIntegration} from './hooks/useWebMCPIntegration';
import type {CalendarSubTab} from './types/ui';
import {addAppEventListener} from './utils/events';

function safeLazy<T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) {
    return React.lazy(async () => {
        try {
            return await factory();
        } catch (err) {
            console.warn('Dynamic chunk load failed, retrying once...', err);
            await new Promise(r => setTimeout(r, 200));
            return await factory();
        }
    });
}


class TabErrorBoundary extends React.Component<{ tabName: string; children: React.ReactNode }, {
    hasError: boolean; error: Error | null
}> {
    constructor(props: any) {
        super(props);
        this.state = {hasError: false, error: null};
    }

    static getDerivedStateFromError(error: Error) {
        return {hasError: true, error};
    }

    componentDidCatch(error: Error, info: any) {
        console.error(`Error loading tab ${this.props.tabName}:`, error, info);
    }

    render() {
        if (this.state.hasError) {
            return (<div style={{
                padding: '32px 24px',
                textAlign: 'center',
                background: 'var(--panel-bg)',
                borderRadius: '12px',
                border: '1px solid var(--panel-border)',
                margin: '20px'
            }}>
                <h3 style={{color: 'var(--danger)', marginBottom: '8px'}}>Failed to load {this.props.tabName}</h3>
                <p style={{color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '16px'}}>
                    {this.state.error?.message || 'A network or cache error occurred while loading this view.'}
                </p>
                <button
                    className="primary"
                    onClick={() => window.location.reload()}
                    style={{padding: '8px 18px', borderRadius: '6px', fontWeight: 'bold'}}
                >
                    Reload Page
                </button>
            </div>);
        }
        return this.props.children;
    }
}

const RoutineGoalPane = safeLazy(() => import('./components/RoutineGoalPane'));

const MemoPane = safeLazy(() => import('./components/MemoPane'));
const CoinsPane = safeLazy(() => import('./components/CoinsPane'));
const CalendarPane = safeLazy(() => import('./components/CalendarPane'));
const TasksPane = safeLazy(() => import('./components/TasksPane'));

const LifePane = safeLazy(() => import('./components/LifePane'));
const HabitsPane = safeLazy(() => import('./components/HabitsPane'));
const MoneyPane = safeLazy(() => import('./components/MoneyPane'));
const AIAgentApp = safeLazy(() => import('./components/AIAgentApp'));
const CountersPane = safeLazy(() => import('./components/CountersPane'));

const WalletModal = safeLazy(() => import('./components/WalletModal'));
const RoutineModal = safeLazy(() => import('./components/RoutineModal'));
const SettingsModal = safeLazy(() => import('./components/SettingsModal'));
const DispatchPane = safeLazy(() => import('./components/dispatch/DispatchPane'));
const DailyGist = safeLazy(() => import('./components/DailyGist'));

export default function App() {
    useA11yEnhancer();
    const lastStoreRef = useRef<{
        routines?: any[];
        lifeGoals?: any[];
        moneyGoals?: any[];
        milestones?: Record<string, string>;
        activeRoutineId?: string;
    }>({
        routines: storageManager.getRoutines(),
        lifeGoals: storageManager.getGoals().life,
        moneyGoals: storageManager.getGoals().money,
        milestones: storageManager.getMilestones(),
        activeRoutineId: storageManager.getState().activeRoutineId
    });
    const [routines, setRoutines] = useState<any[]>(() => storageManager.getRoutines());
    const [lifeGoals, setLifeGoals] = useState<any[]>(() => storageManager.getGoals().life);
    const [moneyGoals, setMoneyGoals] = useState<any[]>(() => storageManager.getGoals().money);
    const [activeRoutineId, setActiveRoutineId] = useState<string>(() => storageManager.getState().activeRoutineId);
    const [milestones, setMilestones] = useState<Record<string, string>>(() => storageManager.getMilestones());

    useEffect(() => {
        if (lastStoreRef.current.milestones === milestones) return;
        storageManager.updateMilestones(milestones);
    }, [milestones]);

    useEffect(() => {
        const handleMilestonesUpdate = (e: any) => {
            if (e.detail) {
                setMilestones(e.detail);
            } else {
                setMilestones(storageManager.getMilestones());
            }
        };
        window.addEventListener('whatchadoin_milestones_updated', handleMilestonesUpdate);
        return () => {
            window.removeEventListener('whatchadoin_milestones_updated', handleMilestonesUpdate);
        };
    }, []);

    useEffect(() => {
        const unsub = storageManager.subscribe((st) => {
            lastStoreRef.current = {
                routines: st.routines,
                lifeGoals: st.goals.life,
                moneyGoals: st.goals.money,
                milestones: st.milestones,
                activeRoutineId: st.activeRoutineId
            };
            setRoutines(st.routines);
            setActiveRoutineId(st.activeRoutineId);
            setLifeGoals(st.goals.life);
            setMoneyGoals(st.goals.money);
            setMilestones(st.milestones);
            // A file pulled later may still carry an old keyed aiConfig: adopt it once (no-op if settings exist).
            const legacyAI = storageManager.takeLegacyAIConfig();
            if (legacyAI) void loadAIConfig(legacyAI).then(setAiConfigState);
        });

        return () => {
            unsub();
        };
    }, []);

    const [activeCenterTab, setActiveCenterTab] = useState<string>('myday');
    const [mobileTab, setMobileTab] = useState<string>('myday'); // 'tasks' | 'goals' | 'myday' | 'calendar' | 'memo' | 'coins' | 'counters'
    const [activeLeftTab, setActiveLeftTab] = useState<string>('life');
    const [calendarSubTab, setCalendarSubTab] = useState<CalendarSubTab>('mark_goals');
    const [selectedTargetDate, setSelectedTargetDate] = useState<string | null>(null);
    const [isMobileCalendarOpen, setIsMobileCalendarOpen] = useState<boolean>(true);
    const [isMobileHabitsOpen, setIsMobileHabitsOpen] = useState<boolean>(true);

    const formatMobileCalendarDate = (dateStr: string | null) => {
        if (!dateStr) return '';
        try {
            const [y, m, d] = dateStr.split('-').map(Number);
            if (!y || !m || !d) return dateStr;
            const date = new Date(y, m - 1, d);
            return date.toLocaleDateString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric'
            });
        } catch {
            return dateStr;
        }
    };

    const skipDefaultSubTabRef = useRef(false);

    useEffect(() => {
        if (skipDefaultSubTabRef.current) {
            skipDefaultSubTabRef.current = false;
            return;
        }
        if (activeCenterTab === 'tasks' || activeCenterTab === 'coins') {
            setCalendarSubTab('timelog');
        } else if (activeCenterTab === 'memo') {
            setCalendarSubTab('milestones');
        } else if (activeCenterTab === 'myday' || activeCenterTab === 'calendar') {
            setCalendarSubTab('mark_goals');
        }
    }, [activeCenterTab]);

    useEffect(() => {
        const unsubscribe = addAppEventListener<{ date: string; name?: string }>('navigate-to-milestone', (e) => {
            const date = e.detail?.date;
            if (!date) return;

            skipDefaultSubTabRef.current = true;
            setActiveCenterTab('calendar');
            setMobileTab('calendar');
            setCalendarSubTab('milestones');
            setSelectedTargetDate(date);
            setIsMobileCalendarOpen(false);
            setIsMobileHabitsOpen(true);

            // Fly scroll & highlight animation with retries until element mounted
            const targetIds = [`milestone-block-${date}`, `calendar-day-${date}`];
            let attempts = 0;
            const interval = setInterval(() => {
                attempts++;
                let foundAny = false;
                targetIds.forEach(id => {
                    const el = document.getElementById(id);
                    if (el) {
                        foundAny = true;
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        el.classList.remove('milestone-fly-highlight');
                        void el.offsetWidth;
                        el.classList.add('milestone-fly-highlight');
                        setTimeout(() => {
                            el.classList.remove('milestone-fly-highlight');
                        }, 3200);
                    }
                });
                if (foundAny || attempts >= 8) {
                    clearInterval(interval);
                }
            }, 120);
        });

        return unsubscribe;
    }, []);
    const [habitFilterRoutineGoalId, setHabitFilterRoutineGoalId] = useState<string | null>(null);
    const [habitFilterLifeGoalId, setHabitFilterLifeGoalId] = useState<string | null>(null);
    const [showRoutineModal, setShowRoutineModal] = useState<boolean>(false);
    const [routineModalView, setRoutineModalView] = useState<'list' | 'edit'>('list'); // 'list' | 'edit'
    const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
    const [confirmConfig, setConfirmConfig] = useState<any>(null);
    const [isMidPaneExpanded, setIsMidPaneExpanded] = useState<boolean>(true);
    const [isPublicView, setIsPublicView] = useState(false);
    const [isLeftPaneExpanded, setIsLeftPaneExpanded] = useState<boolean>(false);
    const [isLeftPaneCollapsed, setIsLeftPaneCollapsed] = useState<boolean>(false);
    const [isRightPaneCollapsed, setIsRightPaneCollapsed] = useState<boolean>(false);
    const [isRightPaneExpanded, setIsRightPaneExpanded] = useState<boolean>(false);
    const [isRoutineDrawerOpen, setIsRoutineDrawerOpen] = useState<boolean>(false);
    const [isWalletModalOpen, setIsWalletModalOpen] = useState<boolean>(false);
    const [isGistOpen, setIsGistOpen] = useState<boolean>(false);
    const [aiDockState, setAiDockState] = useState<string>('closed'); // 'closed', 'right', 'bottom', 'popped_out'

    useEffect(() => {
        const handleResize = () => {
            if (getContainerWidth() < 1180) {
                setIsLeftPaneCollapsed(false);
                setIsRightPaneCollapsed(false);
                setIsRightPaneExpanded(false);
            }
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        sanitizeAllStorage();
    }, []);

    // Plugin mode: "Back to Memo" on a memo note brings the user here, on that memo.
    useEffect(() => {
        const vault = getVaultMemos();
        if (!vault) return;
        const open = (path: string) => {
            setActiveCenterTab('memo');
            setMobileTab('memo');
            requestMemoOpen(path);
        };
        void vault.takeOpen().then((p) => { if (p) open(p); }, () => {});
        return vault.onOpen(open);
    }, []);

    useEffect(() => {
        if (isRoutineDrawerOpen) {
            document.body.style.overflow = 'hidden';
            document.documentElement.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
            document.documentElement.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
            document.documentElement.style.overflow = '';
        };
    }, [isRoutineDrawerOpen]);

    // The habits drawer is a slide-over on narrow screens: give it dialog semantics, Esc, and focus in/out.
    useEffect(() => {
        if (!isRoutineDrawerOpen) return;
        const opener = document.activeElement as HTMLElement | null;
        const raf = window.setTimeout(() => {
            const drawer = document.querySelector<HTMLElement>('.right-pane.drawer-open');
            if (!drawer) return;
            drawer.setAttribute('role', 'dialog');
            drawer.setAttribute('aria-modal', 'true');
            drawer.setAttribute('aria-label', 'Habits');
            drawer.tabIndex = -1;
            (drawer.querySelector<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])') ?? drawer).focus({preventScroll: true});
        }, 80);
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsRoutineDrawerOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.clearTimeout(raf);
            window.removeEventListener('keydown', onKey);
            const drawer = document.querySelector<HTMLElement>('.right-pane');
            drawer?.removeAttribute('role');
            drawer?.removeAttribute('aria-modal');
            drawer?.removeAttribute('aria-label');
            const target = opener && document.contains(opener) && opener !== document.body ? opener : document.querySelector<HTMLElement>('.mobile-tab-bar .tab-btn');
            target?.focus({preventScroll: true});
        };
    }, [isRoutineDrawerOpen]);

    useEffect(() => {
        const closeDrawer = () => setIsRoutineDrawerOpen(false);
        window.addEventListener('close-routine-drawer', closeDrawer);
        return () => window.removeEventListener('close-routine-drawer', closeDrawer);
    }, []);


    const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
    const [settingsTab, setSettingsTab] = useState<string>('sync'); // 'sync' | 'ai'
    // AI profiles (with keys) live outside routine.json: plugin settings or this browser (see aiConfigStore).
    const [aiConfig, setAiConfigState] = useState<AIConfig>(() => peekAIConfig());
    const setAiConfig = (next: AIConfig) => {
        setAiConfigState(next);
        void saveAIConfig(next);
    };
    useEffect(() => {
        // Adopts a config left in an old routine.json once, then the storage manager blanks its keys.
        void loadAIConfig(storageManager.takeLegacyAIConfig()).then(setAiConfigState);
        const onUpdate = (e: Event) => setAiConfigState((e as CustomEvent<AIConfig>).detail);
        window.addEventListener(AI_CONFIG_EVENT, onUpdate);
        return () => window.removeEventListener(AI_CONFIG_EVENT, onUpdate);
    }, []);

    useEffect(() => {
        const handleOpenSettings = (e: any) => {
            setSettingsTab(e.detail || 'sync');
            setShowSettingsModal(true);
        };
        window.addEventListener('open_global_settings', handleOpenSettings);
        return () => window.removeEventListener('open_global_settings', handleOpenSettings);
    }, []);
    const [syncForm, setSyncForm] = useState({
        token: localStorage.getItem('whatchadoin_gist_token') || '',
        id: localStorage.getItem('whatchadoin_gist_id') || '',
        filename: localStorage.getItem('whatchadoin_gist_filename') || 'whatchadoin_data.json'
    });
    const fileInputRef = useRef<any>(null);

    useEffect(() => {
        const onDock = (e: Event) => {
            const pos = (e as CustomEvent<string>).detail;
            if (pos === 'closed' || pos === 'right' || pos === 'bottom' || pos === 'popped_out') setAiDockState(pos);
        };
        window.addEventListener('wcd:ai-dock', onDock);
        return () => window.removeEventListener('wcd:ai-dock', onDock);
    }, []);

    useEffect(() => {
        if (aiDockState === 'popped_out') {
            window.open('/ai', 'whatchadoinAIAgent', 'width=450,height=800,menubar=no,toolbar=no,location=no,status=no');
        }
    }, [aiDockState]);

    useEffect(() => {
        if (lastStoreRef.current.lifeGoals === lifeGoals) return;
        storageManager.updateLifeGoals(lifeGoals);
    }, [lifeGoals]);

    useEffect(() => {
        if (lastStoreRef.current.moneyGoals === moneyGoals) return;
        storageManager.updateMoneyGoals(moneyGoals);
    }, [moneyGoals]);

    useEffect(() => {
        if (lastStoreRef.current.routines === routines) return;
        storageManager.updateRoutines(routines);
    }, [routines]);

    useEffect(() => {
        if (routines.length > 0 && !routines.some(r => r.id === activeRoutineId)) {
            setActiveRoutineId(routines[0].id);
        }
    }, [routines, activeRoutineId]);

    useEffect(() => {
        if (lastStoreRef.current.activeRoutineId === activeRoutineId) return;
        storageManager.setActiveRoutineId(activeRoutineId);
    }, [activeRoutineId]);

    const activeRoutine = routines.find(v => v.id === activeRoutineId) || routines[0];

    const updateActiveRoutine = useCallback((updates: Record<string, any>) => {
        setRoutines(prev => {
            const currentActive = prev.find(v => v.id === activeRoutineId) || prev[0];
            const targetId = currentActive?.id || activeRoutineId;
            return prev.map((v: any) => {
                if (v.id === targetId || String(v.id) === String(targetId)) {
                    let newUpdates: Record<string, any> = {};
                    for (let key in updates) {
                        if (typeof updates[key] === 'function') {
                            newUpdates[key] = updates[key](v[key]);
                        } else {
                            newUpdates[key] = updates[key];
                        }
                    }
                    return {...v, ...newUpdates};
                }
                return v;
            });
        });
    }, [activeRoutineId]);

    /** Changes the active routine from its latest value (several quick taps never overwrite each other). */
    const updateRoutineWith = useCallback((fn: (r: any) => Record<string, any>) => {
        setRoutines(prev => {
            const target = (prev.find(v => v.id === activeRoutineId) || prev[0])?.id;
            return prev.map(v => (v.id === target ? {...v, ...fn(v)} : v));
        });
    }, [activeRoutineId]);

    /** Daily Gist "Log earnings": open the Coins tab and its entry form (the same one the + button opens). */
    const openCoinsEntry = useCallback(() => {
        setIsGistOpen(false);
        setActiveCenterTab('coins');
        setMobileTab('coins');
        let tries = 0;
        const timer = setInterval(() => {
            window.dispatchEvent(new CustomEvent('fab:add-coins'));
            if (document.getElementById('stream-amt-0') || ++tries >= 20) clearInterval(timer);
        }, 150);
    }, []);

    const {executeTool} = useWebMCPIntegration({
        setLifeGoals,
        setMoneyGoals,
        setRoutines,
        setActiveRoutineId,
        updateActiveRoutine,
        activeRoutine,
        routines,
        setActiveCenterTab,
        setActiveLeftTab,
        setMobileTab,
        setIsLeftPaneExpanded,
        lifeGoals,
        moneyGoals
    });

    const stateRef = useRef({
        activeRoutine, routines, lifeGoals, moneyGoals, activeCenterTab, activeLeftTab
    });
    useEffect(() => {
        stateRef.current = { activeRoutine, routines, lifeGoals, moneyGoals, activeCenterTab, activeLeftTab };
    }, [activeRoutine, routines, lifeGoals, moneyGoals, activeCenterTab, activeLeftTab]);

    const executeToolRef = useRef(executeTool);
    useEffect(() => { executeToolRef.current = executeTool; }, [executeTool]);

    useEffect(() => {
        const channel = new BroadcastChannel('whatchadoin_ai_channel');

        const broadcastState = () => {
            const coinsEntries = JSON.parse(localStorage.getItem('whatchadoin_coins_entries') || '[]');
            const coinsTargets = JSON.parse(localStorage.getItem('whatchadoin_coins_targets') || '{}');
            const quickTasks = JSON.parse(localStorage.getItem('whatchadoin_quick_tasks') || '[]');
            const counters = JSON.parse(localStorage.getItem('whatchadoin_counters') || '[]');
            const s = stateRef.current;
            const appState = {
                activeRoutine: s.activeRoutine,
                routines: s.routines,
                lifeGoals: s.lifeGoals,
                moneyGoals: s.moneyGoals,
                quickTasks,
                coins: {entries: coinsEntries, targets: coinsTargets},
                counters,
                activeCenterTab: s.activeCenterTab,
                activeLeftTab: s.activeLeftTab
            };
            channel.postMessage({type: 'STATE_UPDATE', payload: appState});
        };

        broadcastState();

        channel.onmessage = async (event) => {
            const data = event.data;
            if (data.type === 'PING') {
                broadcastState();
            } else if (data.type === 'DOCK_COMMAND') {
                setAiDockState(data.payload);
            } else if (data.type === 'TOOL_EXECUTION') {
                const {tool, args, callId} = data;
                try {
                    const result = await executeToolRef.current(tool, args || {});
                    channel.postMessage({
                        type: 'TOOL_RESULT', callId, status: 'success', result, message: (result as any)?.message
                    });
                } catch (err: any) {
                    channel.postMessage({type: 'TOOL_RESULT', callId, status: 'error', error: err.message});
                }
            }
        };

        return () => channel.close();
    }, []); // Run only once on mount
    const setRoutineGoals = (goals: any[]) => updateActiveRoutine({routineGoals: goals});
    const setHabits = (goals: any[]) => updateActiveRoutine({habits: goals});
    const setTemplates = (templates: any[]) => updateActiveRoutine({templates: templates});
    const setActiveTemplateId = (id: string) => updateActiveRoutine({activeTemplateId: id});
    const setDayMapping = (mapping: any) => updateActiveRoutine({dayMapping: mapping});

    const toggleDailyGoal = (dateStr: string, goalId: string) => {
        const currentLogs = activeRoutine.dailyLogs || {};
        const dayLog = currentLogs[dateStr] || {};
        const isCompleted = dayLog[goalId] || false;

        updateActiveRoutine({
            dailyLogs: {
                ...currentLogs, [dateStr]: {
                    ...dayLog, [goalId]: !isCompleted
                }
            }
        });
    };


    const exportAllData = () => {
        const currentState = storageManager.getState();
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(currentState, null, 2));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", `whatchadoin_os_full_backup_${Date.now()}.json`);
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
    };

    const importRoutine = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event: any) => {
            try {
                const rawContent = event.target.result.toString();
                const importedState = normalizeRemotePayload(rawContent);

                setConfirmConfig({
                    title: 'Import & Merge Backup',
                    message: 'This will merge the imported routines, memos, goals, counters, and tasks with your existing data. Existing items will be preserved and new items will be added. Do you want to proceed?',
                    isDanger: false,
                    onConfirm: () => {
                        const current = storageManager.getState();
                        const merged = granularUnionMerge(current, importedState);
                        storageManager.setState(merged, true);

                        setRoutines(merged.routines);
                        setActiveRoutineId(merged.activeRoutineId);
                        setLifeGoals(merged.goals.life);
                        setMoneyGoals(merged.goals.money);
                        setMilestones(merged.milestones);

                        setShowRoutineModal(false);
                        setShowSettingsModal(false);
                        setConfirmConfig(null);
                    },
                    onCancel: () => setConfirmConfig(null)
                });
            } catch (err: any) {
                console.error('Failed to import backup', err);
                setConfirmConfig({
                    title: 'Import Failed',
                    message: 'The selected file is not a valid whatchadoin backup JSON file: ' + (err?.message || 'Invalid format'),
                    isDanger: true,
                    onConfirm: () => setConfirmConfig(null),
                    onCancel: null
                });
            }
        };
        reader.readAsText(file);
        e.target.value = '';
    };

    const routineGoals = activeRoutine.routineGoals || [];
    let habits = activeRoutine.habits || [];
    if (!Array.isArray(habits)) {
        habits = [...(habits.daily || []), ...(habits.weekly || [])];
    }
    const templates = activeRoutine.templates || [];
    const activeTemplateId = activeRoutine.activeTemplateId || '';
    const dayMapping = activeRoutine.dayMapping || {};

    const allWalletGoals = [...(Array.isArray(lifeGoals) ? lifeGoals : []).map((g: any) => ({
        ...g, category: 'Life', type: 'life'
    })), ...(Array.isArray(routineGoals) ? routineGoals : []).map((g: any) => ({
        ...g, category: 'Routine', type: 'routine'
    })), ...(Array.isArray(moneyGoals) ? moneyGoals : []).map((g: any) => ({
        ...g, category: 'Money', type: 'money'
    }))].filter((g: any) => typeof g.cost === 'number' && g.cost > 0).sort((a: any, b: any) => b.cost - a.cost);

    const visibleWalletGoals = isPublicView ? allWalletGoals.filter((g: any) => g.isPublic || (g.name || '').includes('[public]')) : allWalletGoals;
    const walletTotal = allWalletGoals.filter(g => !g.completed).reduce((sum, g) => sum + (g.cost || 0), 0);
    const headerWalletTotal = visibleWalletGoals.filter(g => !g.completed).reduce((sum, g) => sum + (g.cost || 0), 0);

    return (<div className={`layout dock-${aiDockState} mobile-layout-${mobileTab}`}>

        {isWalletModalOpen && (<React.Suspense fallback={null}>
            <WalletModal
                isOpen={isWalletModalOpen}
                onClose={() => setIsWalletModalOpen(false)}
                allGoals={visibleWalletGoals}
            />
        </React.Suspense>)}

        {/* Main App Container */}
        <div className="main-app-wrapper">
            <Header
                activeRoutine={activeRoutine}
                setRoutineModalView={setRoutineModalView as any}
                setShowRoutineModal={setShowRoutineModal}
                setAiDockState={setAiDockState as any}
                walletTotal={headerWalletTotal}
                isPublicView={isPublicView}
                setIsPublicView={setIsPublicView}
                activeCenterTab={activeCenterTab}
                onWalletClick={() => {
                    setActiveLeftTab('money');
                    setMobileTab('goals');
                    setIsLeftPaneExpanded(true);
                    setTimeout(() => {
                        window.dispatchEvent(new CustomEvent('open-wallet-view'));
                    }, 10);
                }}
                onOpenGist={() => setIsGistOpen(true)}
                onOpenDispatch={() => {
                    setActiveCenterTab(prev => prev === 'dispatch' ? 'tasks' : 'dispatch');
                    setMobileTab('myday');
                }}
            />

            <main className={`main-content mobile-tab-${mobileTab} ${isLeftPaneCollapsed ? 'pc-left-collapsed' : ''} ${isRightPaneCollapsed ? 'pc-right-collapsed' : ''} ${isRightPaneExpanded ? 'pc-right-expanded' : ''}`}>
                <h1 className="sr-only">whatchadoin: your day, goals and habits</h1>
                <aside className={`panel pane left-pane ${isLeftPaneExpanded ? '' : 'mobile-collapsed'} ${isLeftPaneCollapsed ? 'pc-collapsed' : ''}`}
                       style={{display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden', minHeight: 0}}>
                    {isLeftPaneCollapsed ? (
                        <div
                            className="pc-collapsed-rail"
                            onClick={() => setIsLeftPaneCollapsed(false)}
                            title="Expand Goals (Click to expand)"
                            role="button"
                            tabIndex={0}
                        >
                            <button
                                type="button"
                                className="pc-rail-expand-btn"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsLeftPaneCollapsed(false);
                                }}
                                title="Expand Goals"
                                aria-label="Expand Goals"
                            >
                                <PanelLeftOpen size={16} />
                            </button>
                            <div className="pc-rail-badge">
                                <Star size={16} color="var(--accent)"/>
                            </div>
                            <span className="pc-rail-title">Goals</span>
                        </div>
                    ) : (
                        <>
                            <div className="panel-header" onClick={() => setIsLeftPaneExpanded(!isLeftPaneExpanded)}
                                 style={{
                                     display: 'flex',
                                     justifyContent: 'space-between',
                                     alignItems: 'center',
                                     padding: '12px 16px',
                                     cursor: 'pointer',
                                     borderBottom: '1px solid var(--panel-border)'
                                 }}>
                                <h2 style={{margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 600, color: 'var(--text-strong)'}}>
                                    <Star size={18} color="var(--accent)"/> Goals
                                </h2>
                                <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                                    <button className="accordion-icon icon-btn" style={{padding: '4px'}}>
                                        <ChevronDown size={16} style={{
                                            transform: isLeftPaneExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                            transition: 'transform 0.2s'
                                        }}/>
                                    </button>
                                    <button
                                        type="button"
                                        className="pc-pane-toggle-btn icon-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsLeftPaneCollapsed(true);
                                        }}
                                        title="Collapse Goals pane"
                                        aria-label="Collapse Goals pane"
                                    >
                                        <PanelLeftClose size={16} />
                                    </button>
                                </div>
                            </div>
                    <div style={{
                        display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden', minHeight: 0
                    }}>
                        {(() => {
                            const headerTabs = (<div className="tabs" style={{
                                marginBottom: '16px',
                                borderBottom: '1px solid var(--panel-border)',
                                background: 'transparent'
                            }}>
                                <button
                                    className={`tab ${activeLeftTab === 'life' ? 'active' : ''}`}
                                    onClick={() => setActiveLeftTab('life')}
                                >
                                    Life
                                </button>
                                <button
                                    className={`tab ${activeLeftTab === 'routine' ? 'active' : ''}`}
                                    onClick={() => setActiveLeftTab('routine')}
                                >
                                    Routine
                                </button>
                                <button
                                    className={`tab ${activeLeftTab === 'money' ? 'active' : ''}`}
                                    onClick={() => setActiveLeftTab('money')}
                                >
                                    Money
                                </button>
                            </div>);

                            if (activeLeftTab === 'routine') {
                                return (<React.Suspense
                                    fallback={<PaneSkeleton/>}>
                                    <RoutineGoalPane isPublicView={isPublicView}
                                                     routineGoals={routineGoals}
                                                     setRoutineGoals={setRoutineGoals as any}
                                                     habits={habits} setHabits={setHabits as any}
                                                     templates={templates} setTemplates={setTemplates as any}
                                                     activeTemplateId={activeTemplateId}
                                                     onRoutineGoalBadgeClick={(id) => setHabitFilterRoutineGoalId(id)}
                                                     lifeGoals={lifeGoals}
                                                     setLifeGoals={setLifeGoals}
                                                     moneyGoals={moneyGoals}
                                                     setMoneyGoals={setMoneyGoals as any}
                                                     setActiveLeftTab={setActiveLeftTab}
                                                     headerTabs={headerTabs}
                                                     milestones={milestones}
                                    />
                                </React.Suspense>);
                            }
                            if (activeLeftTab === 'money') {
                                return (<React.Suspense
                                    fallback={<PaneSkeleton/>}>
                                    <MoneyPane isPublicView={isPublicView}
                                               moneyGoals={moneyGoals} setMoneyGoals={setMoneyGoals as any}
                                               habits={habits}
                                               headerTabs={headerTabs}
                                               allWalletGoals={allWalletGoals}
                                               lifeGoals={lifeGoals}
                                               routineGoals={routineGoals}
                                               setLifeGoals={setLifeGoals}
                                               setRoutineGoals={setRoutineGoals as any}
                                               setActiveLeftTab={setActiveLeftTab}
                                               milestones={milestones}
                                               onNavigateToCoins={() => {
                                                   setActiveCenterTab('coins');
                                                   setMobileTab('coins');
                                               }}
                                    />
                                </React.Suspense>);
                            }
                            return (<React.Suspense
                                fallback={<PaneSkeleton/>}>
                                <LifePane isPublicView={isPublicView}
                                          lifeGoals={lifeGoals} setLifeGoals={setLifeGoals}
                                          routineGoals={routineGoals} setRoutineGoals={setRoutineGoals as any}
                                          moneyGoals={moneyGoals} setMoneyGoals={setMoneyGoals as any}
                                          habits={habits} setHabits={setHabits as any}
                                          onLifeGoalBadgeClick={(id) => setHabitFilterLifeGoalId(id)}
                                          setActiveLeftTab={setActiveLeftTab}
                                          headerTabs={headerTabs}
                                          milestones={milestones}
                                />
                            </React.Suspense>);
                        })()}
                    </div>
                        </>
                    )}
                </aside>

                <div className={`myday-area timeline-area ${mobileTab === 'calendar' ? (isMobileCalendarOpen ? 'mobile-calendar-open' : 'mobile-calendar-collapsed') : (isMidPaneExpanded ? '' : 'mobile-collapsed')}`} style={{
                    display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0, padding: 0
                }}>
                    {mobileTab === 'calendar' && (
                        <div
                            className="mobile-calendar-accordion-header"
                            onClick={() => setIsMobileCalendarOpen(!isMobileCalendarOpen)}
                            role="button"
                            tabIndex={0}
                            aria-expanded={isMobileCalendarOpen}
                        >
                            <div style={{display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0}}>
                                <Calendar size={18} color="var(--accent)" style={{flexShrink: 0}} />
                                <span style={{fontWeight: 600, fontSize: '15px', color: 'var(--text-strong)'}}>Calendar</span>
                                {selectedTargetDate && (
                                    <span className="mobile-calendar-date-badge">
                                        {formatMobileCalendarDate(selectedTargetDate)}
                                    </span>
                                )}
                            </div>
                            <button
                                type="button"
                                className="mobile-accordion-toggle-btn accordion-icon"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsMobileCalendarOpen(!isMobileCalendarOpen);
                                }}
                                aria-label={isMobileCalendarOpen ? 'Collapse calendar' : 'Expand calendar'}
                            >
                                <ChevronDown
                                    size={18}
                                    color="var(--accent)"
                                    style={{
                                        transform: isMobileCalendarOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                                        transition: 'transform 0.25s ease'
                                    }}
                                />
                            </button>
                        </div>
                    )}
                    <div className="tabs hide-on-mobile" onClick={() => setIsMidPaneExpanded(!isMidPaneExpanded)}
                         style={{
                             cursor: 'pointer',
                             marginBottom: '0',
                             borderBottom: '1px solid var(--panel-border)',
                             background: 'var(--panel-bg)',
                             position: 'sticky',
                             top: 0,
                             zIndex: 90
                         }}>
                        <button
                            className={`tab ${activeCenterTab === 'tasks' ? 'active' : ''}`} title="Tasks"
                            onClick={() => {
                                setActiveCenterTab('tasks');
                                setMobileTab('tasks');
                            }}
                            style={{display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center'}}
                        >
                            <ListTodo size={16}/> Tasks
                        </button>
                        <button
                            className={`tab ${activeCenterTab === 'myday' ? 'active' : ''}`} title="My Day"
                            onClick={() => {
                                setActiveCenterTab('myday');
                                setMobileTab('myday');
                            }}
                            style={{display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center'}}
                        >
                            <Clock size={16}/> My Day
                        </button>
                        <button
                            className={`tab ${activeCenterTab === 'calendar' ? 'active' : ''}`} title="Calendar"
                            onClick={() => {
                                setActiveCenterTab('calendar');
                                setMobileTab('calendar');
                            }}
                            style={{display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center'}}
                        >
                            <Calendar size={16}/> Calendar
                        </button>
                        <button
                            className={`tab ${activeCenterTab === 'coins' ? 'active' : ''}`} title="Coins"
                            onClick={() => {
                                setActiveCenterTab('coins');
                                setMobileTab('coins');
                            }}
                            style={{display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center'}}
                        >
                            <TrendingUp size={16}/> Coins
                        </button>
                        <button
                            className={`tab ${activeCenterTab === 'memo' ? 'active' : ''}`} title="Memo"
                            onClick={() => {
                                setActiveCenterTab('memo');
                                setMobileTab('memo');
                            }}
                            style={{display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center'}}
                        >
                            <BookOpen size={16}/> Memo
                        </button>
                        <button
                            className={`tab ${activeCenterTab === 'counters' ? 'active' : ''}`} title="Counters"
                            onClick={() => {
                                setActiveCenterTab('counters');
                                setMobileTab('counters');
                            }}
                            style={{display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center'}}
                        >
                            <Hash size={16}/> Counters
                        </button>
                        <button className="accordion-icon icon-btn" style={{marginLeft: 'auto', padding: '4px'}}>
                            <ChevronDown size={16} style={{
                                transform: isMidPaneExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                transition: 'transform 0.2s'
                            }}/>
                        </button>
                    </div>

                    <div className="mid-pane-content"
                         style={{flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0}}>
                        <TabErrorBoundary tabName={activeCenterTab}>
                            {activeCenterTab === 'dispatch' ? (
                                <React.Suspense fallback={<PaneSkeleton/>}>
                                    <DispatchPane />
                                </React.Suspense>
                            ) : activeCenterTab === 'counters' ? (
                                <React.Suspense fallback={<PaneSkeleton/>}>
                                    <CountersPane isPublicView={isPublicView} />
                                </React.Suspense>
                            ) : activeCenterTab === 'myday' ? (<MyDay
                                isPublicView={isPublicView}
                                templates={templates}
                                setTemplates={setTemplates as any}
                                activeTemplateId={activeTemplateId}
                                setActiveTemplateId={setActiveTemplateId as any}
                                dayMapping={dayMapping}
                                setDayMapping={setDayMapping}
                                updateActiveRoutine={updateActiveRoutine}
                                habits={habits}
                                routineGoals={routineGoals}
                                lifeGoals={lifeGoals}
                                activeRoutine={activeRoutine}
                            />) : activeCenterTab === 'memo' ? (<React.Suspense
                                fallback={<PaneSkeleton/>}><MemoPane isPublicView={isPublicView}
                                                               key={activeRoutineId}
                                                               routineGoals={routineGoals}
                                                               habits={habits}
                                                               lifeGoals={lifeGoals}
                                                               moneyGoals={moneyGoals}
                                                               activeRoutineId={activeRoutineId}
                            /></React.Suspense>) : activeCenterTab === 'tasks' ? (<React.Suspense
                                fallback={<PaneSkeleton/>}><TasksPane
                                isPublicView={isPublicView}/></React.Suspense>) : activeCenterTab === 'coins' ? (
                                <React.Suspense
                                    fallback={<PaneSkeleton/>}><CoinsPane
                                    isPublicView={isPublicView}
                                    walletTotal={isPublicView ? headerWalletTotal : walletTotal}
                                    walletGoals={isPublicView ? visibleWalletGoals : allWalletGoals}
                                    onNavigateToMoneyGoals={() => {
                                        setMobileTab('goals');
                                        setActiveLeftTab('money');
                                        setIsLeftPaneExpanded(true);
                                    }}/></React.Suspense>) : (<React.Suspense
                                fallback={<PaneSkeleton/>}><CalendarPane isPublicView={isPublicView}
                                                                     activeRoutine={activeRoutine}
                                                                     calendarSubTab={calendarSubTab}
                                                                     setCalendarSubTab={setCalendarSubTab}
                                                                     routineGoals={routineGoals}
                                                                     lifeGoals={lifeGoals}
                                                                     moneyGoals={moneyGoals}
                                                                     selectedTargetDate={selectedTargetDate}
                                                                     setSelectedTargetDate={setSelectedTargetDate}
                                                                     habits={habits}
                                                                     templates={templates}
                                                                     dayMapping={dayMapping}
                                                                     milestones={milestones}
                                                                     onDateSelect={(_dateStr) => {
                                                                         if (mobileTab === 'calendar') {
                                                                             setIsMobileCalendarOpen(false);
                                                                             setIsMobileHabitsOpen(true);
                                                                         }
                                                                     }}
                            /></React.Suspense>)}
                        </TabErrorBoundary>
                    </div>
                </div>
                {isRoutineDrawerOpen && (<div
                    className="mobile-drawer-overlay"
                    onClick={() => setIsRoutineDrawerOpen(false)}
                />)}
                <React.Suspense fallback={null}>
                    <HabitsPane isPublicView={isPublicView}
                                habits={habits} setHabits={setHabits as any}
                                templates={templates} setTemplates={setTemplates as any}
                                routineGoals={routineGoals} lifeGoals={lifeGoals} moneyGoals={moneyGoals}
                                activeTemplateId={activeTemplateId}
                                habitFilterRoutineGoalId={habitFilterRoutineGoalId}
                                setHabitFilterRoutineGoalId={setHabitFilterRoutineGoalId}
                                habitFilterLifeGoalId={habitFilterLifeGoalId}
                                setHabitFilterLifeGoalId={setHabitFilterLifeGoalId}
                                selectedTargetDate={activeCenterTab === 'calendar' ? selectedTargetDate : null}
                                setSelectedTargetDate={setSelectedTargetDate}
                                dailyLogs={activeRoutine.dailyLogs || {}}
                                toggleDailyGoal={toggleDailyGoal}
                                dayMapping={dayMapping}
                                isCalendarTab={activeCenterTab === 'calendar'}
                                activeRoutine={activeRoutine}
                                calendarSubTab={calendarSubTab}
                                setCalendarSubTab={setCalendarSubTab}
                                setSubTab={setCalendarSubTab}
                                updateActiveRoutine={updateActiveRoutine}
                                isRoutineDrawerOpen={isRoutineDrawerOpen}
                                setIsRoutineDrawerOpen={setIsRoutineDrawerOpen}
                                milestones={milestones}
                                setMilestones={setMilestones}
                                isMobileAccordionOpen={mobileTab === 'calendar' ? isMobileHabitsOpen : undefined}
                                onToggleMobileAccordion={mobileTab === 'calendar' ? () => setIsMobileHabitsOpen(!isMobileHabitsOpen) : undefined}
                                isPcCollapsed={isRightPaneCollapsed}
                                onTogglePcCollapse={() => {
                                    setIsRightPaneCollapsed(prev => {
                                        if (!prev) setIsRightPaneExpanded(false);
                                        return !prev;
                                    });
                                }}
                                isPcExpanded={isRightPaneExpanded}
                                onTogglePcExpand={() => {
                                    setIsRightPaneExpanded(prev => {
                                        if (!prev) setIsRightPaneCollapsed(false);
                                        return !prev;
                                    });
                                }}
                    />
                </React.Suspense>
            </main>

            <Toast/>

            {/* Mobile Tab Bar */}
            <MobileTabBar
                activeTab={mobileTab}
                onTabChange={(tab) => {
                    setMobileTab(tab);
                    if (tab === 'goals') {
                        setActiveLeftTab('life');
                        setIsLeftPaneExpanded(true);
                        setIsRoutineDrawerOpen(false);
                    }
                    if (tab === 'myday') {
                        setActiveCenterTab('myday');
                        setIsRoutineDrawerOpen(false);
                    }
                    if (tab === 'calendar') {
                        setActiveCenterTab('calendar');
                        setIsRoutineDrawerOpen(false);
                        const d = new Date();
                        const y = d.getFullYear();
                        const m = String(d.getMonth() + 1).padStart(2, '0');
                        const day = String(d.getDate()).padStart(2, '0');
                        setSelectedTargetDate(`${y}-${m}-${day}`);
                    }
                    if (tab === 'memo') {
                        setActiveCenterTab('memo');
                        setIsRoutineDrawerOpen(false);
                    }
                    if (tab === 'tasks') {
                        setActiveCenterTab('tasks');
                        setIsRoutineDrawerOpen(false);
                    }
                    if (tab === 'coins') {
                        setActiveCenterTab('coins');
                        setIsRoutineDrawerOpen(false);
                    }
                    if (tab === 'counters') {
                        setActiveCenterTab('counters');
                        setIsRoutineDrawerOpen(false);
                    }
                }}
                showFab={mobileTab !== 'calendar'}
                isRoutineDrawerOpen={isRoutineDrawerOpen}
                setIsRoutineDrawerOpen={setIsRoutineDrawerOpen}
                activeLeftTab={activeLeftTab}
                setCalendarSubTab={setCalendarSubTab}
            />


            {isGistOpen && activeRoutine && (<React.Suspense fallback={null}>
                <DailyGist
                    routine={activeRoutine}
                    updateRoutineWith={updateRoutineWith}
                    onClose={() => setIsGistOpen(false)}
                    onLogEarnings={openCoinsEntry}
                />
            </React.Suspense>)}

            {/* Routine Modal */}
            {showRoutineModal && (<React.Suspense fallback={null}>
                <RoutineModal
                    showRoutineModal={showRoutineModal}
                    setShowRoutineModal={setShowRoutineModal}
                    routineModalView={routineModalView}
                    setRoutineModalView={setRoutineModalView}
                    routines={routines}
                    setRoutines={setRoutines}
                    activeRoutineId={activeRoutineId}
                    setActiveRoutineId={setActiveRoutineId}
                    editingRoutineId={editingRoutineId}
                    setEditingRoutineId={setEditingRoutineId}
                    activeRoutine={activeRoutine}
                    lifeGoals={lifeGoals}
                    setConfirmConfig={setConfirmConfig}
                />
            </React.Suspense>)}

            {/* Confirm Modal */}
            {confirmConfig && (<ConfirmModal
                title={confirmConfig.title}
                message={confirmConfig.message}
                isDanger={confirmConfig.isDanger}
                onConfirm={confirmConfig.onConfirm}
                onCancel={confirmConfig.onCancel}
                cancelText={confirmConfig.onCancel ? "Cancel" : undefined}
                confirmText={confirmConfig.onCancel ? "Confirm" : "OK"}
            />)}

            {showSettingsModal && (<React.Suspense fallback={null}>
                <SettingsModal
                    showSettingsModal={showSettingsModal}
                    setShowSettingsModal={setShowSettingsModal}
                    settingsTab={settingsTab}
                    setSettingsTab={setSettingsTab}
                    syncForm={syncForm}
                    setSyncForm={setSyncForm}
                    saveSyncConfig={saveSyncConfig}
                    aiConfig={aiConfig}
                    setAiConfig={setAiConfig}
                    exportAllData={exportAllData}
                    fileInputRef={fileInputRef as any}
                />
            </React.Suspense>)}

            {/* Footer to convey end of scroll */}
            <footer className="app-footer" style={{
                textAlign: 'center',
                padding: '12px 0 0 0',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
            }}>
                <QuotesWidget/>
                <div>Made with <span style={{color: 'var(--accent)'}}>♥</span> by
                    whatchadoin &copy; {new Date().getFullYear()}</div>

            </footer>
        </div>
        {/* End Main App Container */}

        {/* Docked AI Agent */}

        {aiDockState === 'right' && (<div className="ai-dock-container ai-dock-right" style={{
            width: '400px', borderLeft: '1px solid var(--panel-border)', flexShrink: 0, height: '100%'
        }}>
            <React.Suspense
                fallback={<div style={{padding: '20px', color: 'var(--text-secondary)'}}>Loading Assistant...</div>}>
                <AIAgentApp isDocked={true}/>
            </React.Suspense>
        </div>)}
        {aiDockState === 'bottom' && (<div className="ai-dock-container ai-dock-bottom" style={{
            height: '400px', borderTop: '1px solid var(--panel-border)', flexShrink: 0, width: '100%'
        }}>
            <React.Suspense
                fallback={<div style={{padding: '20px', color: 'var(--text-secondary)'}}>Loading Assistant...</div>}>
                <AIAgentApp isDocked={true}/>
            </React.Suspense>
        </div>)}

        <input name="auto_field_1" type="file" ref={fileInputRef} accept=".json" style={{display: 'none'}}
               onChange={importRoutine}/>
    </div>);
}
