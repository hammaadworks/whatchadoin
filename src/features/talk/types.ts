/** One interface, two live providers (Gemini Live first, OpenAI Realtime next). Each owns its audio in and out. */
export interface TalkToolCall { id: string; name: string; args: Record<string, unknown> }

export interface TalkEvents {
    /** `final` = this piece of the turn is complete (user: a finished utterance; model: the turn ended). */
    onTranscript(role: 'user' | 'model', text: string, final: boolean): void;
    /** The user began a new turn (after the model spoke): the spoken-yes check counts only turns after a question. */
    onUserTurnStart(): void;
    /** Runs the tools; resolves with what the model reads back for each call (same order). */
    onToolCalls(calls: TalkToolCall[]): Promise<string[]>;
    onLevel(who: 'user' | 'model', level: number): void;
    onStatus(status: 'connecting' | 'listening' | 'speaking' | 'closed', detail?: string): void;
    onError(message: string): void;
}

export interface TalkSession {
    stop(): Promise<void>;
    setMuted(muted: boolean): void;
    /** Stop the voice now (the user tapped instead of speaking over it). */
    interrupt(): void;
    /** Says something to the model as the user, in text (the on-screen Yes / No). */
    sendText(text: string): void;
}

export interface TalkStartOptions {
    apiKey: string;
    model: string;
    instructions: string;
    /** Already in the provider's shape (features/talk/schema). */
    tools: unknown[];
    events: TalkEvents;
    /** Made during the tap that opened Talk, so audio may play on iPhone. */
    audioContext?: AudioContext;
}

export type TalkProvider = 'gemini' | 'openai';
