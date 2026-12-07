import {useEffect, useState} from 'react';
import {storageManager} from '../services/storageManager';
import type {PublicMilestones} from '../utils/publicItems';

/** The milestones' Public switches, live (any writer: milestone form, assistant, MCP file change). */
export function useMilestonesPublic(): PublicMilestones {
    const [map, setMap] = useState(() => storageManager.getState().milestonesPublic);
    useEffect(() => storageManager.subscribe(s => setMap(s.milestonesPublic)), []);
    return map;
}
