import type { ToastDetail } from '../utils/toast';

/**
 * Every in-app window event and its `detail`. Dispatch only through `dispatchAppEvent` (utils/events), so a misspelt
 * name is a type error: 2026-12-07 the Money FAB fired 'fab:add-money' against a declared 'fab:add-money-goal', the
 * assistant's dispatch tools fired 'whatchadoin_content_dispatch_updated' that nothing heard.
 */
export interface AppEventMap {
    whatchadoin_currency_updated: string;
    whatchadoin_quick_tasks_updated: void;
    whatchadoin_counters_updated: void;
    whatchadoin_coins_updated: void;
    whatchadoin_memos_updated: void;
    whatchadoin_milestones_updated: Record<string, string>;
    whatchadoin_open_memo: void;
    ai_config_updated: unknown;
    /** whatchadoin_ai behaviour settings changed (services/agentSettings). */
    whatchadoin_agent_settings: unknown;
    'app:toast': ToastDetail;
    'close-routine-drawer': void;
    'open-wallet-view': void;
    /** Which Settings tab to open ('sync', 'ai'). */
    open_global_settings: string;
    /** Where the assistant dock goes ('bottom', 'closed', ...). */
    'wcd:ai-dock': string;
    'navigate-to-milestone': { date: string; name?: string };
    /** Habit id whose info window opens (double tap on a My Day block, his ask 2026-12-10). */
    'open-habit-info': string;
    /** Counter id to open in Counters (a bare "@Workout" chip in a habit description, his ask 2026-12-10). */
    'open-counter': string;
    'fab:add-habits': void;
    'fab:add-myday': void;
    'fab:add-task': void;
    'fab:add-routine-goal': void;
    'fab:add-life-goal': void;
    'fab:add-money': void;
    'fab:add-coins': void;
    'fab:add-counter': void;
    'fab:add-memo': void;
}

export type AppEventType = keyof AppEventMap;
