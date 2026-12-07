import {useWebMCP} from 'use-webmcp-tool';
import {APP_TOOL_NAMES, executeAppTool} from '../../services/sharedTools';
import {toolAnnotations, toolDescription, toolSchema} from './toolDefinitions';

/** Registers one shared tool with the browser (WebMCP); the same code the MCP server and the in-app assistant run. */
function SharedTool({name}: {name: string}) {
    useWebMCP({
        name,
        description: toolDescription(name),
        inputSchema: toolSchema(name),
        execute: (inputs: Record<string, unknown>) => executeAppTool(name, inputs ?? {}),
        annotations: toolAnnotations(name)
    });
    return null;
}

/** Every tool in src/tools, registered once (Phase 4: tools written once, registered by one loop). */
export default function SharedToolRegistry() {
    return <>{APP_TOOL_NAMES.map(name => <SharedTool key={name} name={name}/>)}</>;
}
