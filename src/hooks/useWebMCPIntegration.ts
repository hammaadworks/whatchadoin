import {useCallback} from 'react';
import {useWebMCP} from 'use-webmcp-tool';
import {toolAnnotations, toolDescription, toolSchema} from '../features/ai/toolDefinitions';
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
 * The app's side of the tool contract: registers navigate_app (UI only) and returns `executeTool`, which the in-app
 * assistant uses for every tool. Shared tools are registered with the browser by SharedToolRegistry.
 */
export function useWebMCPIntegration({setActiveCenterTab, setActiveLeftTab, setMobileTab, setIsLeftPaneExpanded}: AppNavigation) {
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

    useWebMCP({
        name: 'navigate_app',
        description: toolDescription('navigate_app'),
        inputSchema: toolSchema('navigate_app'),
        execute: handleNavigate,
        annotations: toolAnnotations('navigate_app')
    });

    /** Runs any tool by name (aliases the assistant invents resolve first). */
    const executeTool = useCallback(async (tool: string, args: Record<string, unknown> = {}) => {
        const name = resolveToolName(tool);
        if (isAppTool(name)) return executeAppTool(name, args);
        if (name === 'navigate_app') return handleNavigate(args as NavigateInputs);
        throw new Error(`Unknown tool: ${tool}`);
    }, [handleNavigate]);

    return {executeTool};
}
