import {useWebMCP} from 'use-webmcp-tool';
import {APP_TOOL_NAMES, executeAppTool} from '../../services/sharedTools';
import {toolAnnotations, toolDescription, toolSchema} from './toolDefinitions';

type Execute = (inputs: Record<string, unknown>) => Promise<unknown>;

/** Registers one tool with the browser (WebMCP); descriptions and schemas from the one tool contract (D76b). */
function BrowserTool({name, execute}: {name: string; execute: Execute}) {
    useWebMCP({
        name,
        description: toolDescription(name),
        inputSchema: toolSchema(name),
        execute: (inputs: Record<string, unknown>) => execute(inputs ?? {}),
        annotations: toolAnnotations(name)
    });
    return null;
}

/**
 * Every tool, registered with the browser's own `navigator.modelContext` (WebMCP) so a browser agent can drive the
 * web app. Loaded lazily by App, and only when the browser has WebMCP and the app is not inside Obsidian (D14, D124):
 * the shared tools by one loop, plus navigate_app (the one UI-only tool, run by useAppTools).
 */
export default function SharedToolRegistry({navigate}: {navigate: Execute}) {
    return <>
        <BrowserTool name="navigate_app" execute={navigate}/>
        {APP_TOOL_NAMES.map(name => <BrowserTool key={name} name={name} execute={inputs => executeAppTool(name, inputs)}/>)}
    </>;
}

