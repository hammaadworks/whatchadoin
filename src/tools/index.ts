/** Every tool written once (pure `(state, inputs, ctx) => {state?, result}`), run by the MCP server and the app alike. */
import { timelogTools } from './timelog.ts';
import { lifeAreaTools } from './lifeAreas.ts';
import { taskTools } from './tasks.ts';
import { coinTools } from './coins.ts';
import { counterTools } from './counters.ts';
import { quoteTools } from './quotes.ts';
import { settingsTools } from './settings.ts';
import { milestoneTools } from './milestones.ts';
import { bundleTools } from './bundles.ts';
import { goalTools } from './goals.ts';
import { habitTools } from './habits.ts';
import { routineTools } from './routines.ts';
import { scheduleTools } from './schedule.ts';
import { readTools } from './reads.ts';
import { progressTools } from './progress.ts';
import type { SharedTool } from './common.ts';

const all = { ...timelogTools, ...lifeAreaTools, ...taskTools, ...coinTools, ...counterTools, ...quoteTools, ...settingsTools, ...milestoneTools, ...bundleTools, ...goalTools, ...habitTools, ...routineTools, ...scheduleTools, ...readTools, ...progressTools };
export const sharedTools: Record<keyof typeof all, SharedTool> = all;
export type SharedToolName = keyof typeof sharedTools;
export const isSharedTool = (name: string): name is SharedToolName => Object.hasOwn(sharedTools, name);

/** Names the in-app assistant sometimes uses for a shared tool (the contract lists only the canonical names). */
const ALIASES: Record<string, string> = {
    complete_quick_task: 'toggle_quick_task', mark_task_complete: 'toggle_quick_task', todo_mark_complete: 'toggle_quick_task',
    complete_todo: 'toggle_quick_task', mark_todo_complete: 'toggle_quick_task',
    query_lagging: 'read_lagging', what_is_lagging: 'read_lagging', check_lagging: 'read_lagging',
    fill_habit: 'auto_fill_habit', backfill_habit: 'auto_fill_habit', log_progress: 'log_partial_progress', partial_log: 'log_partial_progress',
    remove_quick_task: 'delete_quick_task', log_time: 'add_timelog', remove_coins_entry: 'delete_coins_entry',
    update_memo: 'edit_memo', remove_memo: 'delete_memo',
    increment_counter: 'update_counter', decrement_counter: 'update_counter', create_counter: 'add_counter',
    rename_counter: 'edit_counter', update_counter_settings: 'edit_counter', remove_counter: 'delete_counter',
    remove_quote: 'delete_quote', update_quote: 'edit_quote', save_quote: 'add_quote', read_quote: 'quote_of_the_day', todays_quote: 'quote_of_the_day',
    add_quote_collection: 'set_quote_collection', create_quote_collection: 'set_quote_collection', rename_quote_collection: 'set_quote_collection', remove_quote_collection: 'delete_quote_collection',
    add_milestone: 'set_milestone', remove_milestone: 'delete_milestone', complete_habit_bundle: 'toggle_habit_bundle',
    complete_goal: 'toggle_goal', mark_goal_complete: 'toggle_goal', update_goal: 'edit_goal', remove_goal: 'delete_goal',
    update_habit: 'edit_habit', remove_habit: 'delete_habit', log_habit: 'toggle_habit_log', check_habit: 'toggle_habit_log',
    update_routine: 'edit_routine', remove_routine: 'delete_routine',
    read_app_state: 'read_state',
    remove_template: 'delete_template', schedule_habit_on_day: 'schedule_myday_block', move_scheduled_habit: 'move_block', delete_scheduled_habit_block: 'delete_myday_block'
};
export const resolveToolName = (name: string): string => ALIASES[name] ?? name;
