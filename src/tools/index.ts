/** Every tool written once (pure `(state, inputs, ctx) => {state?, result}`), run by the MCP server and the app alike. */
import { timelogTools } from './timelog.ts';
import { lifeAreaTools } from './lifeAreas.ts';

export const sharedTools = { ...timelogTools, ...lifeAreaTools };
export type SharedToolName = keyof typeof sharedTools;
export const isSharedTool = (name: string): name is SharedToolName => Object.hasOwn(sharedTools, name);
