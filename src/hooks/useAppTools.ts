import {useCallback} from 'react';
import {executeAppTool, isAppTool} from '../services/sharedTools';
import {resolveToolName} from '../tools';

/** The app's screen controls: the one tool that is UI only (navigate_app). Every other tool lives in src/tools. */
export interface AppNavigation {
    setActiveCenterTab: (tab: string) => void;
    setActiveLeftTab: (tab: string) => void;
    setMobileTab: (tab: string) => void;
    setIsLeftPaneExpanded?: (open: boolean) => void;
}

interface NavigateInputs { centerTab?: string; leftTab?: string }

/**
 * The app's tool runner: `executeTool` runs any tool by name (whatchadoin_ai calls it directly), and `navigate` is the
 * one UI-only tool (navigate_app), also handed to the browser's WebMCP registry (features/ai/SharedToolRegistry).
 */
export function useAppTools({setActiveCenterTab, setActiveLeftTab, setMobileTab, setIsLeftPaneExpanded}: AppNavigation) {
    const handleNavigate = useCallback(async ({centerTab, leftTab}: NavigateInputs) => {
        if (centerTab) {
            const target = centerTab === 'timeline' ? 'myday' : centerTab;
            setActiveCenterTab(target);
            setMobileTab(target);
        }
        if (leftTab) {
            setActiveLeftTab(leftTab);
            setIsLeftPaneExpanded?.(true);
            if (!centerTab) setMobileTab(leftTab === 'habits' ? 'habits' : 'goals');
        }
        return {success: true, message: `Navigated to ${centerTab || 'current'} / ${leftTab || 'current'}`};
    }, [setActiveCenterTab, setActiveLeftTab, setMobileTab, setIsLeftPaneExpanded]);

    /** Runs any tool by name (aliases the assistant invents resolve first). */
    const executeTool = useCallback(async (tool: string, args: Record<string, unknown> = {}) => {
        const name = resolveToolName(tool);
        if (isAppTool(name)) return executeAppTool(name, args);
        if (name === 'navigate_app') return handleNavigate(args as NavigateInputs);
        throw new Error(`Unknown tool: ${tool}`);
    }, [handleNavigate]);

    return {executeTool, navigate: handleNavigate as (inputs: Record<string, unknown>) => Promise<unknown>};
}
