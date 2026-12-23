import {useEffect, useRef, useState} from 'react';
import {Mic, MicOff, PhoneOff} from 'lucide-react';
import {loadAIConfig} from '../../services/aiConfigStore';
import {storageManager} from '../../services/storageManager';
import {getAgentVault} from '../../services/agentVault';
import {dispatchAppEvent} from '../../utils/events';
import {todayYmd} from '../../utils/localDate';
import {useWakeLock} from '../../hooks/useWakeLock';
import {AI_TOOL_DEFINITIONS} from '../ai/toolDefinitions';
import {agentToolDefinitions} from '../ai/agentTools';
import {plannerSummary, systemPrompt} from '../ai/agentContext';
import {createToolRunner} from '../ai/aiToolRunner';
import {loadTurnContext} from '../ai/turnContext';
import {rescanGoals} from '../ai/goalRescan';
import {friendlyError} from '../ai/friendlyError';
import {MicError, tapAudioContext} from './audio';
import {AttemptContexts, endTalkIfPublicNow, makeToolHandler} from './talkSession';
import {createYesGate} from './yesGate';
import {pickTalkProfile} from './talkProfile';
import {toGeminiDeclarations, toOpenAIRealtimeTools} from './schema';
import type {TalkSession} from './types';

interface Props {
    executeTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    isPublicView: boolean;
    onClose: () => void;
    /** Made in the Talk tap (iPhone lets audio start only from a tap); this view closes it when the talk ends. */
    audioContext: AudioContext | null;
}

interface Line { id: number; who: 'user' | 'model' | 'action'; text: string; ok?: boolean; live?: boolean }
type Status = 'connecting' | 'listening' | 'speaking' | 'closed';

const STATUS_TEXT: Record<Status, string> = {connecting: 'Connecting…', listening: 'Listening', speaking: 'Speaking', closed: 'Ended'};

/**
 * Talk mode (D123): a live spoken conversation with whatchadoin_ai on the user's own Gemini or OpenAI key. It calls the
 * same tools as chat (one runner), with Public Mode, Safe/Direct mode and the private-memo switch; deletes need a
 * spoken yes; counting along is batched; every change has an Undo in the toast. The screen stays awake while talking.
 */
export default function TalkView({executeTool, isPublicView, onClose, audioContext}: Props) {
    useWakeLock();
    const [status, setStatus] = useState<Status>('connecting');
    const [problem, setProblem] = useState<{text: string; needsKey?: boolean} | null>(null);
    const [lines, setLines] = useState<Line[]>([]);
    const [muted, setMuted] = useState(false);
    const [level, setLevel] = useState(0);
    const [name, setName] = useState('whatchadoin_ai');
    const [attempt, setAttempt] = useState(0);
    const [question, setQuestion] = useState<string | null>(null);
    const session = useRef<TalkSession | null>(null);
    const answerRef = useRef<(yes: boolean) => void>(() => {});
    // one context per attempt: the Talk tap's, then one made in each "Try again" tap (talkSession.AttemptContexts)
    const contexts = useRef(new AttemptContexts(audioContext));
    useEffect(() => () => contexts.current.dispose(), []);
    // Public Mode is read at every tool call; the session was told what it may see when it started
    const publicRef = useRef(isPublicView);
    publicRef.current = isPublicView;
    const startedPublic = useRef<boolean | null>(null);
    const nextId = useRef(1);
    const listRef = useRef<HTMLDivElement>(null);
    const execRef = useRef(executeTool);
    execRef.current = executeTool;

    useEffect(() => { listRef.current?.scrollTo({top: listRef.current.scrollHeight}); }, [lines]);

    /** Ends the talk when Public Mode is on now but was off when it started (talkSession.endTalkIfPublicNow). */
    const endPublicTalk = () => endTalkIfPublicNow(session.current, startedPublic.current, publicRef.current, line => {
        session.current = null;
        startedPublic.current = null;
        setQuestion(null);
        setProblem({text: line});
        setStatus('closed');
    });

    useEffect(() => {
        let cancelled = false;
        // a context no session took (no key, mic blocked, a failed start) is closed here; iOS allows only a few
        const {ctx, close: closeCtx} = contexts.current.take();
        const levels = {user: 0, model: 0};
        const say = (who: Line['who'], text: string, final: boolean) => setLines(prev => {
            const last = prev[prev.length - 1];
            if (last && last.who === who && last.live) return [...prev.slice(0, -1), {...last, text, live: !final}];
            return [...prev, {id: nextId.current++, who, text, live: !final}];
        });
        (async () => {
            setProblem(null);
            setStatus('connecting');
            if (typeof navigator !== 'undefined' && navigator.onLine === false) { closeCtx(); setProblem({text: 'No connection. Talk needs the internet.'}); setStatus('closed'); return; }
            const cfg = await loadAIConfig();
            const choice = pickTalkProfile(cfg);
            if ('problem' in choice) { closeCtx(); setProblem({text: choice.problem, needsKey: choice.needsKey}); setStatus('closed'); return; }
            const {settings, instructions, insightsTarget} = await loadTurnContext();
            setName(settings.name);
            const vault = !!getAgentVault();
            const gate = createYesGate(q => { if (!cancelled) setQuestion(q); });
            answerRef.current = (yes: boolean) => {
                gate.answer(yes);
                setQuestion(null);
                session.current?.sendText(yes ? 'Yes, go ahead.' : 'No, do not do it.');
            };
            const publicAtStart = publicRef.current;
            const runner = createToolRunner({
                executeTool: (n, a) => execRef.current(n, a), publicMode: () => publicRef.current, settings,
                needsYes: gate.check,
                rescanGoals: ({confirm}) => rescanGoals({profile: choice.profile, settings, publicMode: publicRef.current, confirmLarge: async () => confirm}),
            });
            const tools = [...AI_TOOL_DEFINITIONS, ...agentToolDefinitions(vault)];
            const instructionsText = systemPrompt({settings, instructions, vault, insightsTarget, talk: true,
                summary: plannerSummary(storageManager.getState(), todayYmd(), publicAtStart)});
            const events = {
                onUserTurnStart: () => gate.userTurnBegan(),
                onTranscript: (role: 'user' | 'model', text: string, final: boolean) => {
                    if (role === 'user' && final) gate.heard(text);
                    if (text.trim()) say(role, text.trim(), final);
                },
                onToolCalls: makeToolHandler(runner, () => storageManager.getState().counters,
                    out => setLines(prev => [...prev, {id: nextId.current++, who: 'action', text: out.label, ok: out.ok}])),
                onLevel: (who: 'user' | 'model', l: number) => { levels[who] = l; setLevel(Math.max(levels.user, levels.model)); },
                onStatus: (s: Status, detail?: string) => { if (!cancelled) setStatus(s); if (detail) say('action', detail, true); },
                onError: (message: string) => { if (!cancelled) setProblem({text: message}); },
            };
            const start = choice.provider === 'gemini'
                ? (await import('./geminiLive')).startGeminiLive
                : (await import('./openaiRealtime')).startOpenAIRealtime;
            const s = await start({
                apiKey: choice.profile.apiKey, model: choice.model, instructions: instructionsText, events,
                tools: choice.provider === 'gemini' ? toGeminiDeclarations(tools) : toOpenAIRealtimeTools(tools),
                audioContext: ctx ?? undefined,
            });
            if (cancelled) { await s.stop(); return; }
            session.current = s;
            startedPublic.current = publicAtStart;
            // Public Mode may have been switched on while it was connecting: the prompt above still names private items
            endPublicTalk();
        })().catch((err: unknown) => {
            closeCtx(); // the adapter cleaned up its own parts; the context may never have reached it
            if (cancelled) return;
            setProblem({text: err instanceof MicError ? err.message : friendlyError(String((err as Error)?.message || err))});
            setStatus('closed');
        });
        return () => {
            cancelled = true;
            void session.current?.stop();
            session.current = null;
            startedPublic.current = null;
            closeCtx();
        };
    }, [attempt]);

    // Public Mode switched ON mid-talk: the model was told about private items when it started and could say them out
    // loud, so the talk ends with one plain line (a restart needs a tap for iPhone audio). Switched OFF: it goes on; the
    // runner reads Public Mode at every call.
    useEffect(() => { endPublicTalk(); }, [isPublicView]);

    const end = () => { void session.current?.stop(); onClose(); };
    const toggleMute = () => { const m = !muted; setMuted(m); session.current?.setMuted(m); };
    const live = status === 'listening' || status === 'speaking';

    return (<div className="wai-talk" role="dialog" aria-modal="true" aria-label={`Talk with ${name}`}>
        <div className="wai-talk-head">
            <span className="wai-talk-title">Talking with {name}</span>
            <span className={`wai-talk-status is-${status}`} role="status">{problem ? 'Stopped' : muted && live ? 'Muted' : STATUS_TEXT[status]}</span>
        </div>
        <button type="button" className={`wai-talk-ring is-${status}`} onClick={() => session.current?.interrupt()} disabled={status !== 'speaking'}
                aria-label="Stop the voice" title="Tap to stop the voice (or just speak)"
                style={{'--level': String(muted ? 0 : level)} as React.CSSProperties}>
            <span aria-hidden="true"/>
        </button>
        {problem && <div className="wai-talk-problem" role="alert">
            <p>{problem.text}</p>
            <div className="wai-talk-problem-actions">
                {problem.needsKey
                    ? <button type="button" className="wai-primary" onClick={() => { onClose(); dispatchAppEvent('wcd:ai-dock', 'closed'); dispatchAppEvent('open_global_settings', 'ai'); }}>Add key</button>
                    : <button type="button" className="wai-primary" onClick={() => { contexts.current.fromTap(tapAudioContext()); setAttempt(a => a + 1); }}>Try again</button>}
            </div>
        </div>}
        {question && <div className="wai-talk-ask" role="alertdialog" aria-label={question}>
            <p>{question}</p>
            <div className="wai-talk-ask-actions">
                <button type="button" className="wai-talk-no" onClick={() => answerRef.current(false)}>No</button>
                <button type="button" className="wai-talk-yes" onClick={() => answerRef.current(true)}>Yes</button>
            </div>
        </div>}
        <div className="wai-talk-lines" ref={listRef} aria-live="polite">
            {lines.length === 0 && !problem && <p className="wai-talk-hint">Say “mark Fajr done”, “read me the steps of my workout”, or “count with me on push-ups”.</p>}
            {lines.map(l => <div key={l.id} className={`wai-talk-line is-${l.who} ${l.ok === false ? 'is-error' : ''}`}>{l.text}</div>)}
        </div>
        <div className="wai-talk-bar">
            <button type="button" className="wai-talk-mute" onClick={toggleMute} aria-pressed={muted} disabled={!live}>
                {muted ? <MicOff size={22}/> : <Mic size={22}/>}<span>{muted ? 'Unmute' : 'Mute'}</span>
            </button>
            <button type="button" className="wai-talk-end" onClick={end}><PhoneOff size={22}/><span>End</span></button>
        </div>
    </div>);
}
