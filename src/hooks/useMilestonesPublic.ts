import {useAppState} from './useAppState';
import type {PublicMilestones} from '../utils/publicItems';

/** The milestones' Public switches, live (any writer: milestone form, assistant, MCP file change). */
export const useMilestonesPublic = (): PublicMilestones => useAppState(s => s.milestonesPublic);
